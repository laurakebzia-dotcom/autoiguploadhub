import json
import logging
import re
import subprocess
from pathlib import Path
from typing import Any
from urllib.parse import urlparse

import yt_dlp

from config import TEMP_DIR, USER_AGENT

logger = logging.getLogger("tikgram.tiktok")

ALLOWED_HOSTS = {"tiktok.com", "www.tiktok.com", "m.tiktok.com"}
PROFILE_PATH_RE = re.compile(r"^/@([A-Za-z0-9_.]{2,32})/?$")
SAFE_ID_RE = re.compile(r"[^A-Za-z0-9_-]")

FONT_CANDIDATES = [
    "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
    "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf",
    "/usr/share/fonts/truetype/freefont/FreeSansBold.ttf",
    "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
]


def validate_tiktok_profile_url(raw_url: str) -> tuple[bool, str, str]:
    """Validasi URL profil TikTok. Mengembalikan (valid, normalized_url_atau_pesan, username)."""
    text = raw_url.strip()
    if not text:
        return False, "Link profile TikTok tidak boleh kosong.", ""
    if not text.startswith(("http://", "https://")):
        text = "https://" + text

    parsed = urlparse(text)
    if parsed.scheme not in ("http", "https"):
        return False, "Skema URL harus https:// atau http://.", ""

    host = (parsed.hostname or "").lower()
    if host not in ALLOWED_HOSTS:
        return False, "Domain harus tiktok.com (contoh: https://www.tiktok.com/@username).", ""

    match = PROFILE_PATH_RE.match(parsed.path)
    if not match:
        return False, "Gunakan format link profile: https://www.tiktok.com/@username", ""

    username = match.group(1)
    return True, f"https://www.tiktok.com/@{username}", username


def scan_profile_videos(profile_url: str) -> list[dict[str, Any]]:
    """Scan link profile TikTok dan ambil daftar seluruh video tanpa mendownload."""
    ok, normalized, username = validate_tiktok_profile_url(profile_url)
    if not ok:
        raise ValueError(normalized)

    logger.info("Memulai scan profile TikTok @%s ...", username)
    ydl_opts: dict[str, Any] = {
        "quiet": True,
        "no_warnings": True,
        "extract_flat": True,
        "skip_download": True,
        "ignoreerrors": True,
        "http_headers": {"User-Agent": USER_AGENT},
    }

    videos: list[dict[str, Any]] = []
    with yt_dlp.YoutubeDL(ydl_opts) as ydl:
        info = ydl.extract_info(normalized, download=False)

    if not info:
        raise RuntimeError("Tidak berhasil mengambil data profile TikTok. Pastikan akun publik & tidak terblokir.")

    entries = info.get("entries") or []
    for entry in entries:
        if not entry:
            continue
        vid_id = str(entry.get("id") or "").strip()
        if not vid_id:
            continue
        vid_url = entry.get("url") or f"https://www.tiktok.com/@{username}/video/{vid_id}"
        if not str(vid_url).startswith("http"):
            vid_url = f"https://www.tiktok.com/@{username}/video/{vid_id}"
        videos.append(
            {
                "id": vid_id,
                "url": str(vid_url),
                "title": str(entry.get("title") or vid_id)[:80],
                "duration": entry.get("duration"),
            }
        )

    logger.info("Scan selesai untuk @%s: ditemukan %d video.", username, len(videos))
    return videos


def download_single_video(video_url: str, video_id: str) -> tuple[Path, float]:
    """Download 1 video TikTok ke TEMP_DIR dalam format MP4 siap upload Instagram."""
    parsed = urlparse(video_url)
    if parsed.scheme not in ("http", "https") or (parsed.hostname or "").lower() not in (
        ALLOWED_HOSTS | {"vm.tiktok.com", "vt.tiktok.com"}
    ):
        raise ValueError("URL video TikTok tidak valid.")

    safe_id = SAFE_ID_RE.sub("", video_id)[:40] or "video"
    output_template = str(TEMP_DIR / f"{safe_id}.%(ext)s")

    ydl_opts: dict[str, Any] = {
        "quiet": True,
        "no_warnings": True,
        "outtmpl": output_template,
        "format": "bv*[ext=mp4][vcodec^=avc1]+ba[ext=m4a]/b[ext=mp4]/bv*+ba/b",
        "merge_output_format": "mp4",
        "retries": 3,
        "fragment_retries": 3,
        "http_headers": {"User-Agent": USER_AGENT},
    }

    logger.info("Downloading video TikTok ID=%s ...", safe_id)
    with yt_dlp.YoutubeDL(ydl_opts) as ydl:
        ydl.download([video_url])

    expected_mp4 = TEMP_DIR / f"{safe_id}.mp4"
    if not expected_mp4.exists():
        matches = list(TEMP_DIR.glob(f"{safe_id}.*"))
        if not matches:
            raise FileNotFoundError(f"File video hasil download tidak ditemukan untuk ID={safe_id}")
        expected_mp4 = matches[0]

    size_mb = round(expected_mp4.stat().st_size / (1024 * 1024), 2)
    if size_mb <= 0.01:
        expected_mp4.unlink(missing_ok=True)
        raise RuntimeError(f"File video hasil download kosong/korup (ID={safe_id}).")

    logger.info("Download selesai: %s (%.2f MB)", expected_mp4.name, size_mb)
    return expected_mp4, size_mb


def _escape_drawtext(text: str) -> str:
    """Escape karakter khusus untuk filter drawtext FFmpeg."""
    return (
        text.replace("\\", "\\\\")
        .replace(":", "\\:")
        .replace("'", "\\'")
        .replace("%", "\\%")
        .replace("[", "\\[")
        .replace("]", "\\]")
    )


def _find_font_file() -> str | None:
    for candidate in FONT_CANDIDATES:
        if Path(candidate).exists():
            return candidate
    return None


def _probe_video_width(video_path: Path) -> int:
    try:
        proc = subprocess.run(
            [
                "ffprobe",
                "-v",
                "error",
                "-select_streams",
                "v:0",
                "-show_entries",
                "stream=width",
                "-of",
                "json",
                str(video_path),
            ],
            capture_output=True,
            text=True,
            timeout=15,
            shell=False,
        )
        data = json.loads(proc.stdout or "{}")
        streams = data.get("streams") or []
        if streams and streams[0].get("width"):
            return int(streams[0]["width"])
    except Exception:
        pass
    return 720


def apply_watermark(video_path: Path, watermark_text: str, opacity: float = 0.30) -> tuple[Path, float]:
    """Tambahkan watermark teks transparan tepat di tengah video menggunakan FFmpeg (shell=False)."""
    clean_text = watermark_text.strip()
    if not clean_text:
        size_mb = round(video_path.stat().st_size / (1024 * 1024), 2)
        return video_path, size_mb

    safe_opacity = max(0.05, min(1.0, float(opacity)))
    width = _probe_video_width(video_path)
    # Ukuran font proporsional agar jelas & rapi di 720p maupun 1080p
    font_size = max(24, min(68, int(width * 0.055)))
    escaped_text = _escape_drawtext(clean_text)

    font_file = _find_font_file()
    font_option = f"fontfile={_escape_drawtext(font_file)}:" if font_file else ""
    drawtext_filter = (
        f"drawtext={font_option}"
        f"text='{escaped_text}':"
        f"fontcolor=white@{safe_opacity:.2f}:"
        f"shadowcolor=black@{min(0.45, safe_opacity):.2f}:shadowx=2:shadowy=2:"
        f"fontsize={font_size}:"
        f"x=(w-text_w)/2:y=(h-text_h)/2"
    )

    out_path = video_path.with_name(f"{video_path.stem}_wm.mp4")
    cmd = [
        "ffmpeg",
        "-y",
        "-i",
        str(video_path),
        "-vf",
        drawtext_filter,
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
        "-movflags",
        "+faststart",
        str(out_path),
    ]

    logger.info(
        "Menambahkan watermark tengah '%s' (opasitas %d%%, font %dpx) ...",
        clean_text,
        int(round(safe_opacity * 100)),
        font_size,
    )
    proc = subprocess.run(cmd, capture_output=True, text=True, timeout=300, shell=False)
    if proc.returncode != 0 or not out_path.exists():
        err_tail = (proc.stderr or "")[-400:]
        out_path.unlink(missing_ok=True)
        raise RuntimeError(f"FFmpeg watermark gagal: {err_tail}")

    # Hapus video asli tanpa watermark agar hemat disk VPS
    try:
        resolved_base = TEMP_DIR.resolve()
        if resolved_base in video_path.resolve().parents:
            video_path.unlink(missing_ok=True)
    except Exception:
        pass

    size_mb = round(out_path.stat().st_size / (1024 * 1024), 2)
    logger.info("Watermark selesai: %s (%.2f MB)", out_path.name, size_mb)
    return out_path, size_mb
