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


TELEGRAM_BOT_TOKEN = os.getenv("TELEGRAM_BOT_TOKEN", "").strip()
ALLOWED_ADMIN_IDS = _parse_admin_ids(os.getenv("ALLOWED_ADMIN_IDS", ""))
DEFAULT_TIKTOK_PROFILE = os.getenv("TIKTOK_PROFILE_URL", "").strip()
DEFAULT_CAPTION = os.getenv("DEFAULT_CAPTION", "#fyp #viral #hijab").strip() or "#fyp #viral #hijab"

WATERMARK_ENABLED = _parse_bool("WATERMARK_ENABLED", True)
WATERMARK_TEXT = os.getenv("WATERMARK_TEXT", "tele@cari_pcr_online").strip()
WATERMARK_OPACITY = _parse_float("WATERMARK_OPACITY", 0.30, 0.05, 1.0)

DELAY_SECONDS = _parse_int("DELAY_SECONDS", 60, 10, 3600)
MAX_RETRIES = _parse_int("MAX_RETRIES", 2, 1, 5)
MAX_VIDEOS_PER_RUN = _parse_int("MAX_VIDEOS_PER_RUN", 0, 0, 1000)
HEADLESS = _parse_bool("HEADLESS", True)
USE_PERSISTENT_PROFILE = _parse_bool("USE_PERSISTENT_PROFILE", True)
AUTO_DELETE_AFTER_UPLOAD = _parse_bool("AUTO_DELETE_AFTER_UPLOAD", True)
UPLOAD_MODE = os.getenv("UPLOAD_MODE", "reels_or_post").strip()
SEND_ERROR_SCREENSHOT = _parse_bool("SEND_ERROR_SCREENSHOT", True)
SKIP_EXISTING = _parse_bool("SKIP_EXISTING", True)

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
