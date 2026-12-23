import asyncio
import json
import logging
import sqlite3
import subprocess
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from config import (
    DOWNLOAD_BACKEND,
    FFMPEG_NORMALIZE_9_16,
    MAX_SCAN_PER_PROFILE,
    SQLITE_DB_FILE,
    TEMP_DIR,
    WATERMARK_ENABLED,
    WATERMARK_OPACITY,
    WATERMARK_TEXT,
)
from storage import safe_delete_video
from tiktok_service import (
    apply_watermark,
    download_single_video,
    scan_profile_videos,
    validate_tiktok_profile_url,
)

logger = logging.getLogger("tikgram.downloader")


@dataclass
class VideoRecord:
    id: str
    author: str
    caption: str
    url: str
    local_path: str | None
    status: str
    publish_id: str | None
    attempts: int
    last_error: str | None
    created_at: str
    updated_at: str


def _utc_now() -> str:
    return datetime.now(timezone.utc).isoformat()


class PipelineStore:
    """Penyimpanan metadata video berbasis SQLite (WAL) untuk mencegah duplikat dan mendukung retry."""

    def __init__(self, db_path: Path = SQLITE_DB_FILE) -> None:
        self.db_path = db_path
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        self._init_schema()

    def _connect(self) -> sqlite3.Connection:
        conn = sqlite3.connect(str(self.db_path), timeout=30.0)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA journal_mode=WAL;")
        conn.execute("PRAGMA busy_timeout=5000;")
        return conn

    def _init_schema(self) -> None:
        with self._connect() as conn:
            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS videos (
                    id TEXT PRIMARY KEY,
                    author TEXT NOT NULL,
                    caption TEXT NOT NULL DEFAULT '',
                    url TEXT NOT NULL,
                    local_path TEXT,
                    status TEXT NOT NULL DEFAULT 'pending',
                    publish_id TEXT,
                    attempts INTEGER NOT NULL DEFAULT 0,
                    last_error TEXT,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                )
                """
            )
            conn.execute("CREATE INDEX IF NOT EXISTS idx_videos_status ON videos(status)")
            conn.execute("CREATE INDEX IF NOT EXISTS idx_videos_author ON videos(author)")

    @staticmethod
    def _row_to_record(row: sqlite3.Row) -> VideoRecord:
        return VideoRecord(
            id=str(row["id"]),
            author=str(row["author"]),
            caption=str(row["caption"] or ""),
            url=str(row["url"]),
            local_path=str(row["local_path"]) if row["local_path"] else None,
            status=str(row["status"]),
            publish_id=str(row["publish_id"]) if row["publish_id"] else None,
            attempts=int(row["attempts"] or 0),
            last_error=str(row["last_error"]) if row["last_error"] else None,
            created_at=str(row["created_at"]),
            updated_at=str(row["updated_at"]),
        )

    def upsert_discovered(self, video_id: str, author: str, caption: str, url: str) -> bool:
        """Simpan video baru jika belum ada. Return True jika baru ditambahkan."""
        now = _utc_now()
        with self._connect() as conn:
            cur = conn.execute(
                """
                INSERT OR IGNORE INTO videos
                    (id, author, caption, url, status, attempts, created_at, updated_at)
                VALUES (?, ?, ?, ?, 'pending', 0, ?, ?)
                """,
                (video_id, author, caption, url, now, now),
            )
            return cur.rowcount > 0

    def get_video(self, video_id: str) -> VideoRecord | None:
        with self._connect() as conn:
            row = conn.execute("SELECT * FROM videos WHERE id = ?", (video_id,)).fetchone()
            return self._row_to_record(row) if row else None

    def list_queue(self, skip_existing: bool = True, limit: int = 0) -> list[VideoRecord]:
        """Ambil antrian: prioritaskan file lokal gagal/downloaded untuk retry, lalu pending."""
        statuses = ("failed", "downloaded", "pending") if skip_existing else ("failed", "downloaded", "pending", "uploaded")
        placeholders = ",".join("?" for _ in statuses)
        sql = f"""
            SELECT * FROM videos
            WHERE status IN ({placeholders})
            ORDER BY
                CASE status
                    WHEN 'downloaded' THEN 0
                    WHEN 'failed' THEN 1
                    WHEN 'pending' THEN 2
                    ELSE 3
                END,
                updated_at ASC
        """
        params: list[Any] = list(statuses)
        if limit > 0:
            sql += " LIMIT ?"
            params.append(int(limit))
        with self._connect() as conn:
            rows = conn.execute(sql, params).fetchall()
            return [self._row_to_record(r) for r in rows]

    def mark_downloaded(self, video_id: str, local_path: Path) -> None:
        with self._connect() as conn:
            conn.execute(
                """
                UPDATE videos
                SET local_path = ?, status = 'downloaded', updated_at = ?
                WHERE id = ?
                """,
                (str(local_path), _utc_now(), video_id),
            )

    def mark_uploaded(self, video_id: str, publish_id: str, clear_path: bool = True) -> None:
        with self._connect() as conn:
            if clear_path:
                conn.execute(
                    """
                    UPDATE videos
                    SET status = 'uploaded', publish_id = ?, local_path = NULL,
                        last_error = NULL, updated_at = ?
                    WHERE id = ?
                    """,
                    (publish_id, _utc_now(), video_id),
                )
            else:
                conn.execute(
                    """
                    UPDATE videos
                    SET status = 'uploaded', publish_id = ?, last_error = NULL, updated_at = ?
                    WHERE id = ?
                    """,
                    (publish_id, _utc_now(), video_id),
                )

    def mark_failed(self, video_id: str, error_message: str, local_path: Path | None = None) -> None:
        with self._connect() as conn:
            if local_path is not None:
                conn.execute(
                    """
                    UPDATE videos
                    SET status = 'failed', local_path = ?, attempts = attempts + 1,
                        last_error = ?, updated_at = ?
                    WHERE id = ?
                    """,
                    (str(local_path), error_message[:500], _utc_now(), video_id),
                )
            else:
                conn.execute(
                    """
                    UPDATE videos
                    SET status = 'failed', attempts = attempts + 1,
                        last_error = ?, updated_at = ?
                    WHERE id = ?
                    """,
                    (error_message[:500], _utc_now(), video_id),
                )

    def summary(self) -> dict[str, int]:
        counts = {"total": 0, "pending": 0, "downloaded": 0, "uploaded": 0, "failed": 0}
        with self._connect() as conn:
            rows = conn.execute(
                "SELECT status, COUNT(*) AS cnt FROM videos GROUP BY status"
            ).fetchall()
            for row in rows:
                status = str(row["status"])
                cnt = int(row["cnt"])
                counts["total"] += cnt
                if status in counts:
                    counts[status] = cnt
        return counts


def _probe_media_info(video_path: Path) -> dict[str, Any]:
    """Ambil metadata codec/resolusi video & audio lewat ffprobe."""
    try:
        proc = subprocess.run(
            [
                "ffprobe",
                "-v",
                "error",
                "-show_entries",
                "stream=codec_type,codec_name,width,height,pix_fmt",
                "-of",
                "json",
                str(video_path),
            ],
            capture_output=True,
            text=True,
            timeout=20,
            shell=False,
        )
        data = json.loads(proc.stdout or "{}")
        streams = data.get("streams") or []
        video_stream = next((s for s in streams if s.get("codec_type") == "video"), {})
        audio_stream = next((s for s in streams if s.get("codec_type") == "audio"), {})
        return {
            "vcodec": str(video_stream.get("codec_name") or "").lower(),
            "acodec": str(audio_stream.get("codec_name") or "").lower(),
            "pix_fmt": str(video_stream.get("pix_fmt") or "").lower(),
            "width": int(video_stream.get("width") or 0),
            "height": int(video_stream.get("height") or 0),
            "has_audio": bool(audio_stream),
        }
    except Exception as exc:
        logger.warning("ffprobe gagal membaca %s: %s", video_path.name, exc)
        return {}


def normalize_video_9_16(video_path: Path) -> tuple[Path, float]:
    """Normalisasi video ke MP4 H.264/AAC 9:16 (1080x1920) bila format belum sesuai Reels."""
    info = _probe_media_info(video_path)
    if info:
        width = info.get("width", 0)
        height = info.get("height", 0)
        ratio_ok = height > 0 and abs((width / height) - (9 / 16)) < 0.03
        codecs_ok = (
            info.get("vcodec") == "h264"
            and info.get("pix_fmt") == "yuv420p"
            and (not info.get("has_audio") or info.get("acodec") == "aac")
        )
        if ratio_ok and codecs_ok and width <= 1080 and height <= 1920:
            size_mb = round(video_path.stat().st_size / (1024 * 1024), 2)
            logger.info("Video %s sudah sesuai H.264/AAC 9:16, lewati transcode.", video_path.name)
            return video_path, size_mb

    out_path = video_path.with_name(f"{video_path.stem}_916.mp4")
    vf = "scale=1080:1920:force_original_aspect_ratio=decrease,pad=1080:1920:(ow-iw)/2:(oh-ih)/2:black,setsar=1"
    cmd = [
        "ffmpeg",
        "-y",
        "-i",
        str(video_path),
        "-vf",
        vf,
        "-c:v",
        "libx264",
        "-preset",
        "veryfast",
        "-crf",
        "23",
        "-pix_fmt",
        "yuv420p",
        "-c:a",
        "aac",
        "-b:a",
        "128k",
        "-ar",
        "44100",
        "-movflags",
        "+faststart",
        str(out_path),
    ]
    logger.info("Normalisasi FFmpeg H.264/AAC 9:16 untuk %s ...", video_path.name)
    proc = subprocess.run(cmd, capture_output=True, text=True, timeout=360, shell=False)
    if proc.returncode != 0 or not out_path.exists():
        out_path.unlink(missing_ok=True)
        err_tail = (proc.stderr or "")[-400:]
        raise RuntimeError(f"FFmpeg normalisasi 9:16 gagal: {err_tail}")

    if video_path != out_path:
        safe_delete_video(video_path)

    size_mb = round(out_path.stat().st_size / (1024 * 1024), 2)
    logger.info("Normalisasi 9:16 selesai: %s (%.2f MB)", out_path.name, size_mb)
    return out_path, size_mb


async def scan_profiles_to_store(
    profile_urls: list[str],
    store: PipelineStore,
    max_per_profile: int = MAX_SCAN_PER_PROFILE,
) -> dict[str, int]:
    """Scan beberapa profil TikTok dan simpan metadata video terbaru ke SQLite."""
    if DOWNLOAD_BACKEND != "yt_dlp":
        logger.warning("DOWNLOAD_BACKEND='%s' belum diimplementasikan khusus, memakai yt_dlp.", DOWNLOAD_BACKEND)

    stats = {"profiles_ok": 0, "profiles_failed": 0, "discovered": 0, "new_added": 0}
    for raw_url in profile_urls:
        ok, normalized, username = validate_tiktok_profile_url(raw_url)
        if not ok:
            logger.error("URL profil TikTok dilewati (%s): %s", raw_url, normalized)
            stats["profiles_failed"] += 1
            continue
        try:
            videos = await asyncio.to_thread(scan_profile_videos, normalized)
            if max_per_profile > 0:
                videos = videos[:max_per_profile]
            stats["profiles_ok"] += 1
            stats["discovered"] += len(videos)
            for item in videos:
                vid_id = str(item.get("id") or "").strip()
                if not vid_id:
                    continue
                vid_url = str(item.get("url") or "").strip()
                caption = str(item.get("title") or "").strip()
                if store.upsert_discovered(vid_id, username, caption, vid_url):
                    stats["new_added"] += 1
            logger.info("Profil @%s selesai discan: %d video dicek.", username, len(videos))
        except Exception as exc:
            stats["profiles_failed"] += 1
            logger.error("Gagal scan profil @%s (%s): %s", username, normalized, exc)
    return stats


async def ensure_local_video(
    record: VideoRecord,
    store: PipelineStore,
    default_caption: str = "",
) -> tuple[Path, float]:
    """Pastikan video tersedia lokal (pakai ulang file gagal bila masih ada agar tidak download ulang)."""
    if record.local_path:
        candidate = Path(record.local_path)
        try:
            if candidate.exists() and TEMP_DIR.resolve() in candidate.resolve().parents:
                size_mb = round(candidate.stat().st_size / (1024 * 1024), 2)
                if size_mb > 0.01:
                    logger.info("Memakai ulang file lokal untuk retry ID=%s: %s", record.id, candidate.name)
                    return candidate, size_mb
        except OSError:
            pass

    video_path, size_mb = await asyncio.to_thread(download_single_video, record.url, record.id)

    if FFMPEG_NORMALIZE_9_16:
        video_path, size_mb = await asyncio.to_thread(normalize_video_9_16, video_path)

    if WATERMARK_ENABLED and WATERMARK_TEXT.strip():
        video_path, size_mb = await asyncio.to_thread(
            apply_watermark, video_path, WATERMARK_TEXT, WATERMARK_OPACITY
        )

    store.mark_downloaded(record.id, video_path)
    return video_path, size_mb


def build_reels_caption(record: VideoRecord, default_caption: str) -> str:
    base = (record.caption or "").strip()
    tags = default_caption.strip()
    if base and tags and tags not in base:
        combined = f"{base}\n\n{tags}"
    else:
        combined = base or tags or "#fyp #viral"
    # Batas aman caption Instagram Reels: 2200 karakter
    return combined[:2190]
