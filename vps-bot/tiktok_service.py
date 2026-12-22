import logging
import re
from pathlib import Path
from typing import Any
from urllib.parse import urlparse

import yt_dlp

from config import TEMP_DIR, USER_AGENT

logger = logging.getLogger("tikgram.tiktok")

ALLOWED_HOSTS = {"tiktok.com", "www.tiktok.com", "m.tiktok.com"}
PROFILE_PATH_RE = re.compile(r"^/@([A-Za-z0-9_.]{2,32})/?$")
SAFE_ID_RE = re.compile(r"[^A-Za-z0-9_-]")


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
