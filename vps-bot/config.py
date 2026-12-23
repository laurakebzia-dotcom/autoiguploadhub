import logging
import os
from logging.handlers import RotatingFileHandler
from pathlib import Path
from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent
load_dotenv(BASE_DIR / ".env")

DATA_DIR = BASE_DIR / "data"
TEMP_DIR = BASE_DIR / "temp_videos"
LOGS_DIR = BASE_DIR / "logs"

for folder in (DATA_DIR, TEMP_DIR, LOGS_DIR):
    folder.mkdir(parents=True, exist_ok=True)

COOKIES_FILE = DATA_DIR / "ig_cookies.json"
PROFILE_DIR = DATA_DIR / "ig_profile"
STATE_FILE = DATA_DIR / "state.json"
SQLITE_DB_FILE = DATA_DIR / "pipeline.db"
BOT_LOG_FILE = LOGS_DIR / "bot.log"
ERROR_LOG_FILE = LOGS_DIR / "errors.log"
ERROR_SCREENSHOT_FILE = LOGS_DIR / "last_error.png"
LOGIN_SCREENSHOT_FILE = LOGS_DIR / "login_step.png"


def _parse_bool(name: str, default: bool) -> bool:
    raw = os.getenv(name)
    if raw is None:
        return default
    return raw.strip().lower() in ("1", "true", "yes", "on")


def _parse_int(name: str, default: int, minimum: int, maximum: int) -> int:
    try:
        val = int(os.getenv(name, str(default)).strip())
        return max(minimum, min(maximum, val))
    except ValueError:
        return default


def _parse_float(name: str, default: float, minimum: float, maximum: float) -> float:
    try:
        val = float(os.getenv(name, str(default)).strip())
        return max(minimum, min(maximum, val))
    except ValueError:
        return default


def _parse_admin_ids(raw: str) -> set[int]:
    ids: set[int] = set()
    for part in raw.split(","):
        cleaned = part.strip()
        if cleaned.isdigit():
            ids.add(int(cleaned))
    return ids


def _parse_profile_urls(raw_multi: str, raw_single: str) -> list[str]:
    urls: list[str] = []
    seen: set[str] = set()
    for chunk in raw_multi.replace("\n", ",").split(","):
        item = chunk.strip()
        if item and item not in seen:
            urls.append(item)
            seen.add(item)
    single = raw_single.strip()
    if single and single not in seen:
        urls.append(single)
    return urls


TELEGRAM_BOT_TOKEN = os.getenv("TELEGRAM_BOT_TOKEN", "").strip()
ALLOWED_ADMIN_IDS = _parse_admin_ids(os.getenv("ALLOWED_ADMIN_IDS", ""))
DEFAULT_TIKTOK_PROFILE = os.getenv("TIKTOK_PROFILE_URL", "").strip()
TIKTOK_PROFILE_URLS = _parse_profile_urls(
    os.getenv("TIKTOK_PROFILE_URLS", ""),
    DEFAULT_TIKTOK_PROFILE,
)
DEFAULT_CAPTION = os.getenv("DEFAULT_CAPTION", "#fyp #viral #hijab").strip() or "#fyp #viral #hijab"

# Downloader & processing
DOWNLOAD_BACKEND = os.getenv("DOWNLOAD_BACKEND", "yt_dlp").strip().lower() or "yt_dlp"
MAX_SCAN_PER_PROFILE = _parse_int("MAX_SCAN_PER_PROFILE", 30, 1, 500)
FFMPEG_NORMALIZE_9_16 = _parse_bool("FFMPEG_NORMALIZE_9_16", False)
WATERMARK_ENABLED = _parse_bool("WATERMARK_ENABLED", True)
WATERMARK_TEXT = os.getenv("WATERMARK_TEXT", "tele@cari_pcr_online").strip()
WATERMARK_OPACITY = _parse_float("WATERMARK_OPACITY", 0.30, 0.05, 1.0)

# Rate limit, retry, & cleanup
DELAY_SECONDS = _parse_int("DELAY_SECONDS", 20, 5, 3600)
PIPELINE_POLL_INTERVAL = _parse_int("PIPELINE_POLL_INTERVAL", 900, 60, 86400)
MAX_RETRIES = _parse_int("MAX_RETRIES", 3, 1, 6)
RETRY_BACKOFF_BASE = _parse_float("RETRY_BACKOFF_BASE", 5.0, 1.0, 60.0)
MAX_VIDEOS_PER_RUN = _parse_int("MAX_VIDEOS_PER_RUN", 0, 0, 1000)
AUTO_DELETE_AFTER_UPLOAD = _parse_bool("AUTO_DELETE_AFTER_UPLOAD", True)
SKIP_EXISTING = _parse_bool("SKIP_EXISTING", True)

# Uploader Instagram (graph_api | playwright | auto)
UPLOAD_BACKEND = os.getenv("UPLOAD_BACKEND", "auto").strip().lower() or "auto"
UPLOAD_MODE = os.getenv("UPLOAD_MODE", "reels_or_post").strip()
IG_GRAPH_API_VERSION = os.getenv("IG_GRAPH_API_VERSION", "v21.0").strip() or "v21.0"
IG_GRAPH_ACCESS_TOKEN = os.getenv("IG_GRAPH_ACCESS_TOKEN", "").strip()
IG_USER_ID = os.getenv("IG_USER_ID", "").strip()
IG_GRAPH_BASE_URL = os.getenv("IG_GRAPH_BASE_URL", "https://graph.facebook.com").strip().rstrip("/")
PUBLIC_VIDEO_BASE_URL = os.getenv("PUBLIC_VIDEO_BASE_URL", "").strip().rstrip("/")

# Browser Playwright / sesi VNC
HEADLESS = _parse_bool("HEADLESS", True)
USE_PERSISTENT_PROFILE = _parse_bool("USE_PERSISTENT_PROFILE", True)
SEND_ERROR_SCREENSHOT = _parse_bool("SEND_ERROR_SCREENSHOT", True)

# Konfigurasi noVNC browser login (/vnc)
VNC_BIND_HOST = os.getenv("VNC_BIND_HOST", "0.0.0.0").strip() or "0.0.0.0"
VNC_PUBLIC_HOST = os.getenv("VNC_PUBLIC_HOST", "").strip()
VNC_PORT = _parse_int("VNC_PORT", 6080, 1024, 65535)
VNC_IDLE_TIMEOUT = _parse_int("VNC_IDLE_TIMEOUT", 900, 120, 3600)
VNC_MOBILE_MODE = _parse_bool("VNC_MOBILE_MODE", True)

USER_AGENT = os.getenv(
    "USER_AGENT",
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
    "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
).strip()


def setup_logging() -> logging.Logger:
    formatter = logging.Formatter(
        "%(asctime)s [%(levelname)s] %(name)s: %(message)s",
        datefmt="%Y-%m-%d %H:%M:%S",
    )

    root = logging.getLogger("tikgram")
    root.setLevel(logging.INFO)
    root.handlers.clear()

    info_handler = RotatingFileHandler(
        BOT_LOG_FILE, maxBytes=2_000_000, backupCount=3, encoding="utf-8"
    )
    info_handler.setLevel(logging.INFO)
    info_handler.setFormatter(formatter)

    err_handler = RotatingFileHandler(
        ERROR_LOG_FILE, maxBytes=2_000_000, backupCount=3, encoding="utf-8"
    )
    err_handler.setLevel(logging.ERROR)
    err_handler.setFormatter(formatter)

    console_handler = logging.StreamHandler()
    console_handler.setLevel(logging.INFO)
    console_handler.setFormatter(formatter)

    root.addHandler(info_handler)
    root.addHandler(err_handler)
    root.addHandler(console_handler)
    return root
