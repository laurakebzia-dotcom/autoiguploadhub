import { BotConfig, GeneratedFile } from '../types/bot';

function sanitizePosixPath(input: string): string {
  const cleaned = input.trim().replace(/[^A-Za-z0-9/_-]/g, '');
  if (!cleaned.startsWith('/')) {
    return '/opt/tikgram-bot';
  }
  return cleaned.replace(/\/+$/, '') || '/opt/tikgram-bot';
}

function escapeEnvValue(value: string): string {
  return value.replace(/\r?\n/g, ' ').replace(/"/g, '\\"');
}

export function buildEnvContent(config: BotConfig, includeToken: boolean): string {
  const safeToken = includeToken ? escapeEnvValue(config.telegramBotToken.trim()) : '';
  const safeAdmins = escapeEnvValue(
    config.adminUserIds
      .split(',')
      .map((s) => s.trim())
      .filter((s) => /^\d+$/.test(s))
      .join(',')
  );
  const safeProfile = escapeEnvValue(config.tiktokProfileUrl.trim());
  const safeCaption = escapeEnvValue(config.caption.trim() || '#fyp #viral #hijab');
  const safeUserAgent = escapeEnvValue(
    config.userAgent.trim() ||
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
  );

  return `# Konfigurasi TikGram VPS Bot
# Jangan pernah commit file .env asli ke Git atau membagikannya ke orang lain.

# Token dari @BotFather
TELEGRAM_BOT_TOKEN="${safeToken}"

# ID angka Telegram yang diizinkan mengontrol bot (pisahkan dengan koma jika lebih dari 1)
# Cara cek ID: kirim /myid ke bot atau gunakan @userinfobot
ALLOWED_ADMIN_IDS="${safeAdmins}"

# Link profile TikTok default (bisa diubah kapan saja lewat Telegram /setprofile)
TIKTOK_PROFILE_URL="${safeProfile}"

# Caption Instagram default (bisa diubah lewat Telegram /setcaption)
DEFAULT_CAPTION="${safeCaption}"

# Pengaturan loop & penyimpanan VPS
DELAY_SECONDS="${Math.max(10, Math.min(3600, Math.floor(config.delaySeconds || 60)))}"
MAX_RETRIES="${Math.max(1, Math.min(5, Math.floor(config.maxRetries || 2)))}"
MAX_VIDEOS_PER_RUN="${Math.max(0, Math.min(1000, Math.floor(config.maxVideosPerRun || 0)))}"
HEADLESS="${config.headless ? 'true' : 'false'}"
AUTO_DELETE_AFTER_UPLOAD="${config.autoDelete ? 'true' : 'false'}"
UPLOAD_MODE="${config.uploadMode === 'post_only' ? 'post_only' : 'reels_or_post'}"
SEND_ERROR_SCREENSHOT="${config.includeErrorScreenshot ? 'true' : 'false'}"
SKIP_EXISTING="${config.skipExisting ? 'true' : 'false'}"

# User-Agent browser Chromium
USER_AGENT="${safeUserAgent}"
`;
}

export function generateVpsBotFiles(config: BotConfig): GeneratedFile[] {
  const installDir = sanitizePosixPath(config.vpsInstallPath);

  const configPy = `import logging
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
STATE_FILE = DATA_DIR / "state.json"
BOT_LOG_FILE = LOGS_DIR / "bot.log"
ERROR_LOG_FILE = LOGS_DIR / "errors.log"
ERROR_SCREENSHOT_FILE = LOGS_DIR / "last_error.png"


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

DELAY_SECONDS = _parse_int("DELAY_SECONDS", 60, 10, 3600)
MAX_RETRIES = _parse_int("MAX_RETRIES", 2, 1, 5)
MAX_VIDEOS_PER_RUN = _parse_int("MAX_VIDEOS_PER_RUN", 0, 0, 1000)
HEADLESS = _parse_bool("HEADLESS", True)
AUTO_DELETE_AFTER_UPLOAD = _parse_bool("AUTO_DELETE_AFTER_UPLOAD", True)
UPLOAD_MODE = os.getenv("UPLOAD_MODE", "reels_or_post").strip()
SEND_ERROR_SCREENSHOT = _parse_bool("SEND_ERROR_SCREENSHOT", True)
SKIP_EXISTING = _parse_bool("SKIP_EXISTING", True)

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
`;

  const storagePy = `import json
import logging
import os
import shutil
import tempfile
import threading
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from config import (
    COOKIES_FILE,
    DEFAULT_CAPTION,
    DEFAULT_TIKTOK_PROFILE,
    DELAY_SECONDS,
    STATE_FILE,
    TEMP_DIR,
)

logger = logging.getLogger("tikgram.storage")
_lock = threading.Lock()


def _default_state() -> dict[str, Any]:
    return {
        "tiktok_profile_url": DEFAULT_TIKTOK_PROFILE,
        "caption": DEFAULT_CAPTION,
        "delay_seconds": DELAY_SECONDS,
        "uploaded_ids": [],
        "failed_items": [],
        "last_scan_total": 0,
        "last_scan_at": None,
        "last_upload_at": None,
        "total_success": 0,
        "total_failed": 0,
    }


def _atomic_write_json(target: Path, payload: Any, mode: int | None = None) -> None:
    target.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp_name = tempfile.mkstemp(dir=str(target.parent), suffix=".tmp")
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as handle:
            json.dump(payload, handle, ensure_ascii=False, indent=2)
        os.replace(tmp_name, target)
        if mode is not None:
            try:
                os.chmod(target, mode)
            except OSError:
                pass
    except Exception:
        if os.path.exists(tmp_name):
            os.unlink(tmp_name)
        raise


def load_state() -> dict[str, Any]:
    with _lock:
        if not STATE_FILE.exists():
            return _default_state()
        try:
            data = json.loads(STATE_FILE.read_text(encoding="utf-8"))
            merged = _default_state()
            merged.update({k: v for k, v in data.items() if k in merged})
            return merged
        except Exception as exc:
            logger.error("Gagal membaca state.json: %s", exc)
            return _default_state()


def update_state(**changes: Any) -> dict[str, Any]:
    with _lock:
        state = _default_state()
        if STATE_FILE.exists():
            try:
                existing = json.loads(STATE_FILE.read_text(encoding="utf-8"))
                state.update({k: v for k, v in existing.items() if k in state})
            except Exception:
                pass
        state.update(changes)
        _atomic_write_json(STATE_FILE, state, mode=0o600)
        return state


def mark_uploaded(video_id: str) -> None:
    with _lock:
        state = _default_state()
        if STATE_FILE.exists():
            try:
                state.update(json.loads(STATE_FILE.read_text(encoding="utf-8")))
            except Exception:
                pass
        uploaded: list[str] = state.get("uploaded_ids", [])
        if video_id not in uploaded:
            uploaded.append(video_id)
        state["uploaded_ids"] = uploaded
        state["total_success"] = int(state.get("total_success", 0)) + 1
        state["last_upload_at"] = datetime.now(timezone.utc).isoformat()
        _atomic_write_json(STATE_FILE, state, mode=0o600)


def record_failure(video_id: str, video_url: str, reason: str) -> None:
    with _lock:
        state = _default_state()
        if STATE_FILE.exists():
            try:
                state.update(json.loads(STATE_FILE.read_text(encoding="utf-8")))
            except Exception:
                pass
        failed: list[dict[str, Any]] = state.get("failed_items", [])
        failed.append(
            {
                "id": video_id,
                "url": video_url,
                "reason": reason[:400],
                "at": datetime.now(timezone.utc).isoformat(),
            }
        )
        # Simpan maksimal 50 riwayat error terakhir
        state["failed_items"] = failed[-50:]
        state["total_failed"] = int(state.get("total_failed", 0)) + 1
        _atomic_write_json(STATE_FILE, state, mode=0o600)


def _normalize_samesite(raw: Any) -> str:
    val = str(raw or "").strip().lower()
    if val == "strict":
        return "Strict"
    if val in ("none", "no_restriction"):
        return "None"
    return "Lax"


def _parse_expiry(raw: Any) -> int:
    try:
        num = int(float(raw))
        return num if num > 0 else -1
    except (TypeError, ValueError):
        return -1


def _is_instagram_domain(domain: str) -> bool:
    clean = domain.strip().lower().lstrip(".")
    return clean == "instagram.com" or clean.endswith(".instagram.com")


def parse_and_save_cookies(raw_text: str) -> tuple[bool, str, int]:
    """Parse JSON (Cookie-Editor/EditThisCookie) atau Netscape cookies.txt lalu simpan untuk Playwright."""
    text = raw_text.strip()
    if not text:
        return False, "Isi cookies kosong.", 0

    parsed: list[dict[str, Any]] = []
    if text.startswith("[") or text.startswith("{"):
        try:
            data = json.loads(text)
            items = data if isinstance(data, list) else data.get("cookies", [])
        except json.JSONDecodeError as exc:
            return False, f"Format JSON tidak valid: {exc.msg}", 0

        for item in items:
            if not isinstance(item, dict):
                continue
            name = str(item.get("name", "")).strip()
            domain = str(item.get("domain", ".instagram.com")).strip()
            if not name or not _is_instagram_domain(domain):
                continue
            same_site = _normalize_samesite(item.get("sameSite"))
            secure = bool(item.get("secure", same_site == "None"))
            parsed.append(
                {
                    "name": name,
                    "value": str(item.get("value", "")),
                    "domain": domain,
                    "path": str(item.get("path") or "/"),
                    "expires": _parse_expiry(item.get("expirationDate", item.get("expires"))),
                    "httpOnly": bool(item.get("httpOnly", False)),
                    "secure": secure,
                    "sameSite": same_site,
                }
            )
    elif "\\t" in text:
        for line in text.splitlines():
            stripped = line.strip()
            if not stripped:
                continue
            if stripped.startswith("#") and not stripped.startswith("#HttpOnly_"):
                continue
            http_only = False
            if stripped.startswith("#HttpOnly_"):
                http_only = True
                stripped = stripped[len("#HttpOnly_") :]
            parts = stripped.split("\\t")
            if len(parts) < 7:
                continue
            domain, _, path, secure_str, expires_str, name, value = parts[:7]
            if not name or not _is_instagram_domain(domain):
                continue
            parsed.append(
                {
                    "name": name.strip(),
                    "value": value.strip(),
                    "domain": domain.strip(),
                    "path": (path or "/").strip(),
                    "expires": _parse_expiry(expires_str),
                    "httpOnly": http_only,
                    "secure": secure_str.strip().upper() == "TRUE",
                    "sameSite": "Lax",
                }
            )
    else:
        return False, "Format tidak dikenali. Kirim JSON array atau file cookies.txt (Netscape).", 0

    if not parsed:
        return False, "Tidak ditemukan cookie domain instagram.com.", 0

    names = {c["name"] for c in parsed}
    if "sessionid" not in names:
        return False, "Cookie wajib 'sessionid' tidak ditemukan. Pastikan sudah login Instagram sebelum export.", 0

    _atomic_write_json(COOKIES_FILE, parsed, mode=0o600)
    logger.info("Cookies Instagram tersimpan (%d cookie valid).", len(parsed))
    return True, "Cookies Instagram berhasil divalidasi & disimpan.", len(parsed)


def load_cookies() -> list[dict[str, Any]]:
    if not COOKIES_FILE.exists():
        return []
    return json.loads(COOKIES_FILE.read_text(encoding="utf-8"))


def safe_delete_video(file_path: Path | None) -> bool:
    """Hapus video hanya jika path berada di dalam folder TEMP_DIR."""
    if file_path is None:
        return False
    try:
        resolved_base = TEMP_DIR.resolve()
        resolved_target = file_path.resolve()
        if resolved_base not in resolved_target.parents:
            logger.error("Ditolak menghapus file di luar TEMP_DIR: %s", resolved_target)
            return False
        if resolved_target.exists():
            resolved_target.unlink()
            logger.info("File video dihapus dari penyimpanan: %s", resolved_target.name)
            return True
    except Exception as exc:
        logger.error("Gagal menghapus file video %s: %s", file_path, exc)
    return False


def clear_temp_videos() -> int:
    removed = 0
    for item in TEMP_DIR.glob("*"):
        if item.is_file():
            if safe_delete_video(item):
                removed += 1
    return removed


def get_disk_summary() -> dict[str, float]:
    usage = shutil.disk_usage(TEMP_DIR)
    temp_bytes = sum(f.stat().st_size for f in TEMP_DIR.glob("*") if f.is_file())
    return {
        "free_gb": round(usage.free / (1024**3), 2),
        "total_gb": round(usage.total / (1024**3), 2),
        "temp_mb": round(temp_bytes / (1024**2), 2),
    }


def tail_file(path: Path, lines: int = 30) -> str:
    if not path.exists():
        return "(Belum ada log)"
    try:
        content = path.read_text(encoding="utf-8", errors="replace").splitlines()
        if not content:
            return "(Log kosong)"
        return "\\n".join(content[-lines:])
    except Exception as exc:
        return f"Gagal membaca log: {exc}"
`;

  const tiktokPy = `import logging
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
`;

  const igPy = `import asyncio
import logging
from pathlib import Path

from playwright.async_api import Page, TimeoutError as PlaywrightTimeoutError, async_playwright

from config import ERROR_SCREENSHOT_FILE, HEADLESS, UPLOAD_MODE, USER_AGENT
from storage import load_cookies

logger = logging.getLogger("tikgram.instagram")


async def _dismiss_popups(page: Page) -> None:
    """Tutup popup umum Instagram (Save Info, Notifications, Cookie banner, Reels OK)."""
    labels = [
        "Not now",
        "Not Now",
        "Nanti saja",
        "Lain kali",
        "Allow all cookies",
        "Accept All",
        "Decline optional cookies",
        "OK",
        "Oke",
    ]
    for label in labels:
        try:
            btn = page.get_by_role("button", name=label, exact=True).first
            if await btn.is_visible(timeout=1200):
                await btn.click()
                await page.wait_for_timeout(500)
        except Exception:
            continue


async def _click_first_visible(page: Page, selectors: list[str], timeout_ms: int = 8000) -> bool:
    for selector in selectors:
        try:
            loc = page.locator(selector).first
            if await loc.is_visible(timeout=timeout_ms):
                await loc.click()
                return True
        except Exception:
            continue
    return False


async def _assert_logged_in(page: Page) -> None:
    if "/accounts/login" in page.url or "/challenge" in page.url:
        raise RuntimeError(
            "Cookies Instagram tidak valid atau terkena checkpoint login. Export ulang cookies terbaru."
        )
    login_input = page.locator('input[name="username"]').first
    try:
        if await login_input.is_visible(timeout=2000):
            raise RuntimeError("Instagram meminta login ulang. Perbarui cookies melalui /setcookies.")
    except PlaywrightTimeoutError:
        pass


async def _save_error_screenshot(page: Page) -> None:
    try:
        await page.screenshot(path=str(ERROR_SCREENSHOT_FILE), full_page=False)
        logger.info("Screenshot error disimpan di %s", ERROR_SCREENSHOT_FILE)
    except Exception as exc:
        logger.warning("Gagal menyimpan screenshot error: %s", exc)


async def upload_video_to_instagram(video_path: Path, caption: str) -> None:
    """Upload 1 file video ke Instagram menggunakan Chromium Playwright & login cookies."""
    if not video_path.exists():
        raise FileNotFoundError(f"Video tidak ditemukan: {video_path}")

    cookies = load_cookies()
    if not cookies:
        raise RuntimeError("Cookies Instagram belum diatur. Gunakan perintah /setcookies di Telegram.")

    logger.info("Membuka Chromium Playwright untuk upload %s ...", video_path.name)

    async with async_playwright() as p:
        browser = await p.chromium.launch(
            headless=HEADLESS,
            args=[
                "--no-sandbox",
                "--disable-setuid-sandbox",
                "--disable-dev-shm-usage",
                "--disable-gpu",
                "--disable-blink-features=AutomationControlled",
                "--window-size=1280,900",
            ],
        )

        context = await browser.new_context(
            viewport={"width": 1280, "height": 900},
            user_agent=USER_AGENT,
            locale="en-US",
        )

        try:
            await context.add_cookies(cookies)
            page = await context.new_page()
            page.set_default_timeout(20000)

            await page.goto("https://www.instagram.com/", wait_until="domcontentloaded", timeout=60000)
            await page.wait_for_timeout(3500)
            await _assert_logged_in(page)
            await _dismiss_popups(page)

            # 1. Klik tombol Create / New post / Buat
            opened = await _click_first_visible(
                page,
                [
                    'svg[aria-label="New post"]',
                    'svg[aria-label="Postingan baru"]',
                    'a:has(svg[aria-label="New post"])',
                    'span:text-is("Create")',
                    'span:text-is("Buat")',
                    '[aria-label="Create"]',
                ],
                timeout_ms=10000,
            )
            if not opened:
                raise RuntimeError("Tombol 'Create / New post' tidak ditemukan di halaman Instagram.")
            await page.wait_for_timeout(1500)

            # Jika muncul submenu (Post / Live video / Ad), pilih Post
            await _click_first_visible(
                page,
                [
                    'span:text-is("Post")',
                    'span:text-is("Postingan")',
                    'div[role="menuitem"]:has-text("Post")',
                ],
                timeout_ms=2500,
            )
            await page.wait_for_timeout(1200)

            # 2. Attach file video MP4 ke input[type="file"]
            file_input = page.locator('input[type="file"]').first
            await file_input.wait_for(state="attached", timeout=15000)
            await file_input.set_input_files(str(video_path))
            logger.info("File video dikirim ke dialog upload Instagram.")
            await page.wait_for_timeout(3500)

            # Popup "Video posts are now shared as reels"
            await _dismiss_popups(page)

            # Opsional: coba ubah rasio crop ke Original / 9:16 jika tersedia
            if UPLOAD_MODE == "reels_or_post":
                try:
                    crop_btn = page.locator('button:has(svg[aria-label="Select crop"])').first
                    if await crop_btn.is_visible(timeout=2000):
                        await crop_btn.click()
                        await page.wait_for_timeout(600)
                        await _click_first_visible(
                            page,
                            ['span:text-is("Original")', 'span:text-is("9:16")', 'span:text-is("Asli")'],
                            timeout_ms=2000,
                        )
                        await page.wait_for_timeout(600)
                except Exception:
                    pass

            # 3. Klik Next pertama (Crop)
            next_1 = await _click_first_visible(
                page,
                [
                    'div[role="dialog"] button:has-text("Next")',
                    'div[role="dialog"] div[role="button"]:text-is("Next")',
                    'div[role="dialog"] button:has-text("Selanjutnya")',
                    'div[role="dialog"] div[role="button"]:text-is("Selanjutnya")',
                ],
                timeout_ms=15000,
            )
            if not next_1:
                raise RuntimeError("Tombol 'Next' tahap crop tidak ditemukan.")
            await page.wait_for_timeout(2000)

            # 4. Klik Next kedua (Filter / Cover / Edit)
            next_2 = await _click_first_visible(
                page,
                [
                    'div[role="dialog"] button:has-text("Next")',
                    'div[role="dialog"] div[role="button"]:text-is("Next")',
                    'div[role="dialog"] button:has-text("Selanjutnya")',
                    'div[role="dialog"] div[role="button"]:text-is("Selanjutnya")',
                ],
                timeout_ms=15000,
            )
            if not next_2:
                raise RuntimeError("Tombol 'Next' tahap edit tidak ditemukan.")
            await page.wait_for_timeout(2500)

            # 5. Isi caption (#fyp #viral #hijab)
            caption_box = None
            for selector in [
                'div[aria-label="Write a caption..."]',
                'div[aria-label="Tulis keterangan..."]',
                'div[role="textbox"][contenteditable="true"]',
                'textarea[aria-label="Write a caption..."]',
            ]:
                loc = page.locator(selector).first
                try:
                    if await loc.is_visible(timeout=4000):
                        caption_box = loc
                        break
                except Exception:
                    continue

            if caption_box is None:
                raise RuntimeError("Kolom caption Instagram tidak ditemukan.")

            await caption_box.click()
            await page.wait_for_timeout(400)
            await page.keyboard.insert_text(caption)
            await page.wait_for_timeout(1000)
            logger.info("Caption terisi: %s", caption)

            # 6. Klik tombol Share / Bagikan
            shared = await _click_first_visible(
                page,
                [
                    'div[role="dialog"] div[role="button"]:text-is("Share")',
                    'div[role="dialog"] button:has-text("Share")',
                    'div[role="dialog"] div[role="button"]:text-is("Bagikan")',
                    'div[role="dialog"] button:has-text("Bagikan")',
                ],
                timeout_ms=10000,
            )
            if not shared:
                raise RuntimeError("Tombol 'Share / Bagikan' tidak ditemukan.")

            logger.info("Menunggu konfirmasi upload selesai dari Instagram ...")

            # 7. Tunggu indikator sukses (maks 180 detik)
            success_patterns = [
                'text="Your reel has been shared."',
                'text="Your post has been shared."',
                'text="Reel shared"',
                'text="Post shared"',
                'text="Reel Anda telah dibagikan."',
                'text="Postingan Anda telah dibagikan."',
                'img[alt="Animated checkmark"]',
            ]
            confirmed = False
            for _ in range(90):
                for pat in success_patterns:
                    try:
                        if await page.locator(pat).first.is_visible(timeout=400):
                            confirmed = True
                            break
                    except Exception:
                        continue
                if confirmed:
                    break
                # Cek jika muncul pesan error upload
                try:
                    err_loc = page.locator('text="Your post could not be shared"').first
                    if await err_loc.is_visible(timeout=200):
                        raise RuntimeError("Instagram menolak video: 'Your post could not be shared'.")
                except PlaywrightTimeoutError:
                    pass
                await asyncio.sleep(2)

            if not confirmed:
                raise RuntimeError("Timeout menunggu konfirmasi upload Instagram (180 detik).")

            logger.info("Video berhasil terupload ke Instagram!")
        except Exception:
            if "page" in locals():
                await _save_error_screenshot(page)
            raise
        finally:
            await context.close()
            await browser.close()
`;

  const botPy = `import asyncio
import html
import logging
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from telegram import InlineKeyboardButton, InlineKeyboardMarkup, Update
from telegram.ext import (
    Application,
    CallbackQueryHandler,
    CommandHandler,
    ContextTypes,
    MessageHandler,
    filters,
)

from config import (
    ALLOWED_ADMIN_IDS,
    AUTO_DELETE_AFTER_UPLOAD,
    BOT_LOG_FILE,
    COOKIES_FILE,
    ERROR_LOG_FILE,
    ERROR_SCREENSHOT_FILE,
    MAX_RETRIES,
    MAX_VIDEOS_PER_RUN,
    SEND_ERROR_SCREENSHOT,
    SKIP_EXISTING,
    TELEGRAM_BOT_TOKEN,
    setup_logging,
)
from instagram_uploader import upload_video_to_instagram
from storage import (
    clear_temp_videos,
    get_disk_summary,
    load_state,
    mark_uploaded,
    parse_and_save_cookies,
    record_failure,
    safe_delete_video,
    tail_file,
    update_state,
)
from tiktok_service import download_single_video, scan_profile_videos, validate_tiktok_profile_url

logger = setup_logging()

# Status worker runtime di memori
worker_task: asyncio.Task[None] | None = None
stop_event = asyncio.Event()
runtime_info: dict[str, Any] = {
    "running": False,
    "phase": "idle",
    "current_index": 0,
    "total_in_run": 0,
    "current_video_id": None,
    "session_success": 0,
    "session_failed": 0,
}

# Mode input menunggu balasan pesan dari admin
pending_input: dict[int, str] = {}


def is_authorized(update: Update) -> bool:
    user = update.effective_user
    if user is None:
        return False
    if not ALLOWED_ADMIN_IDS:
        logger.warning(
            "ALLOWED_ADMIN_IDS kosong. User ID=%s (%s) mengakses bot.",
            user.id,
            user.username or "-",
        )
        return False
    return user.id in ALLOWED_ADMIN_IDS


async def reject_unauthorized(update: Update) -> None:
    user = update.effective_user
    uid = user.id if user else "unknown"
    msg = (
        "Akses ditolak.\\n"
        f"ID Telegram kamu: <code>{uid}</code>\\n"
        "Tambahkan ID ini ke <code>ALLOWED_ADMIN_IDS</code> di file .env VPS lalu restart bot."
    )
    if update.message:
        await update.message.reply_html(msg)
    elif update.callback_query:
        await update.callback_query.answer("Akses ditolak.", show_alert=True)
        if update.callback_query.message:
            await update.callback_query.message.reply_html(msg)


def main_keyboard() -> InlineKeyboardMarkup:
    return InlineKeyboardMarkup(
        [
            [
                InlineKeyboardButton("Input Cookies", callback_data="act_cookies"),
                InlineKeyboardButton("Link TikTok", callback_data="act_profile"),
            ],
            [
                InlineKeyboardButton("Scan Video", callback_data="act_scan"),
                InlineKeyboardButton("Ubah Caption", callback_data="act_caption"),
            ],
            [
                InlineKeyboardButton("Start Loop", callback_data="act_run"),
                InlineKeyboardButton("Stop Bot", callback_data="act_stop"),
            ],
            [
                InlineKeyboardButton("Report Status", callback_data="act_report"),
                InlineKeyboardButton("Error Logs", callback_data="act_errors"),
            ],
            [
                InlineKeyboardButton("Log Aktivitas", callback_data="act_logs"),
            ],
        ]
    )


def format_report_text() -> str:
    state = load_state()
    disk = get_disk_summary()
    cookies_ready = "Tersedia" if COOKIES_FILE.exists() else "Belum diatur"
    status_label = "Berjalan" if runtime_info["running"] else "Berhenti"
    uploaded_count = len(state.get("uploaded_ids", []))
    total_scan = int(state.get("last_scan_total", 0))
    remaining = max(0, total_scan - uploaded_count)

    return (
        "<b>Report TikGram VPS Bot</b>\\n"
        f"Status: <b>{status_label}</b> ({html.escape(str(runtime_info['phase']))})\\n"
        f"Cookies IG: {cookies_ready}\\n"
        f"Profile TikTok: {html.escape(str(state.get('tiktok_profile_url') or '-'))}\\n"
        f"Caption: <code>{html.escape(str(state.get('caption')))}</code>\\n"
        f"Jeda Upload: {state.get('delay_seconds')} detik\\n\\n"
        f"Total Video (Scan terakhir): <b>{total_scan}</b>\\n"
        f"Sudah Terupload: <b>{uploaded_count}</b>\\n"
        f"Sisa Antrian: <b>{remaining}</b>\\n"
        f"Sukses (total): {state.get('total_success', 0)} | Gagal (total): {state.get('total_failed', 0)}\\n"
        f"Sesi Ini: +{runtime_info['session_success']} sukses / {runtime_info['session_failed']} gagal\\n\\n"
        f"Sisa Disk VPS: <b>{disk['free_gb']} GB</b> / {disk['total_gb']} GB\\n"
        f"Ukuran Folder Temp: <b>{disk['temp_mb']} MB</b>"
    )


async def send_status_message(app: Application, chat_id: int, text: str) -> None:
    try:
        await app.bot.send_message(chat_id=chat_id, text=text, parse_mode="HTML")
    except Exception as exc:
        logger.warning("Gagal kirim pesan Telegram: %s", exc)


async def send_error_screenshot_if_any(app: Application, chat_id: int, caption: str) -> None:
    if not SEND_ERROR_SCREENSHOT or not ERROR_SCREENSHOT_FILE.exists():
        return
    try:
        with ERROR_SCREENSHOT_FILE.open("rb") as photo:
            await app.bot.send_photo(chat_id=chat_id, photo=photo, caption=caption[:900])
    except Exception as exc:
        logger.warning("Gagal kirim screenshot error: %s", exc)


async def run_automation_loop(app: Application, chat_id: int) -> None:
    state = load_state()
    profile_url = state.get("tiktok_profile_url", "").strip()
    caption = state.get("caption", "#fyp #viral #hijab").strip() or "#fyp #viral #hijab"
    delay_seconds = int(state.get("delay_seconds", 60))

    runtime_info.update(
        {
            "running": True,
            "phase": "scanning",
            "current_index": 0,
            "total_in_run": 0,
            "current_video_id": None,
            "session_success": 0,
            "session_failed": 0,
        }
    )

    try:
        await send_status_message(
            app,
            chat_id,
            f"Memindai profile TikTok:\\n<code>{profile_url}</code>\\nMohon tunggu...",
        )
        videos = await asyncio.to_thread(scan_profile_videos, profile_url)
        update_state(
            last_scan_total=len(videos),
            last_scan_at=datetime.now(timezone.utc).isoformat(),
        )

        if not videos:
            await send_status_message(app, chat_id, "Tidak ada video ditemukan pada profile tersebut.")
            return

        uploaded_ids = set(load_state().get("uploaded_ids", []))
        queue = [v for v in videos if not SKIP_EXISTING or v["id"] not in uploaded_ids]
        if MAX_VIDEOS_PER_RUN > 0:
            queue = queue[:MAX_VIDEOS_PER_RUN]

        if not queue:
            await send_status_message(
                app,
                chat_id,
                f"Semua <b>{len(videos)}</b> video sudah pernah terupload. Gunakan /reset jika ingin mengulang dari awal.",
            )
            return

        runtime_info["total_in_run"] = len(queue)
        await send_status_message(
            app,
            chat_id,
            f"Ditemukan <b>{len(videos)}</b> video total.\\n"
            f"Akan memproses <b>{len(queue)}</b> video (1 per siklus → upload IG → hapus file).\\n"
            f"Caption: <code>{caption}</code>",
        )

        for idx, video in enumerate(queue, start=1):
            if stop_event.is_set():
                await send_status_message(app, chat_id, "Bot dihentikan atas permintaan admin.")
                break

            vid_id = video["id"]
            vid_url = video["url"]
            runtime_info["current_index"] = idx
            runtime_info["current_video_id"] = vid_id

            success = False
            last_error = ""

            for attempt in range(1, MAX_RETRIES + 1):
                if stop_event.is_set():
                    break
                video_path: Path | None = None
                try:
                    runtime_info["phase"] = f"download ({idx}/{len(queue)})"
                    video_path, size_mb = await asyncio.to_thread(download_single_video, vid_url, vid_id)

                    runtime_info["phase"] = f"upload IG ({idx}/{len(queue)})"
                    await upload_video_to_instagram(video_path, caption)

                    mark_uploaded(vid_id)
                    deleted = False
                    if AUTO_DELETE_AFTER_UPLOAD:
                        deleted = safe_delete_video(video_path)
                        video_path = None

                    runtime_info["session_success"] += 1
                    success = True
                    disk = get_disk_summary()
                    await send_status_message(
                        app,
                        chat_id,
                        f"[{idx}/{len(queue)}] Upload berhasil\\n"
                        f"ID TikTok: <code>{vid_id}</code> ({size_mb} MB)\\n"
                        f"File temp dihapus: {'Ya' if deleted else 'Tidak'}\\n"
                        f"Sisa disk: {disk['free_gb']} GB",
                    )
                    break
                except Exception as exc:
                    last_error = str(exc)
                    logger.error("Percobaan %d/%d gagal untuk ID=%s: %s", attempt, MAX_RETRIES, vid_id, exc)
                    if AUTO_DELETE_AFTER_UPLOAD and video_path is not None:
                        safe_delete_video(video_path)
                    if attempt < MAX_RETRIES and not stop_event.is_set():
                        await asyncio.sleep(10)

            if not success and not stop_event.is_set():
                runtime_info["session_failed"] += 1
                record_failure(vid_id, vid_url, last_error)
                await send_status_message(
                    app,
                    chat_id,
                    f"[{idx}/{len(queue)}] Gagal upload ID <code>{html.escape(str(vid_id))}</code>\\n"
                    f"Error: <code>{html.escape(last_error[:300])}</code>",
                )
                await send_error_screenshot_if_any(app, chat_id, f"Error screenshot video {vid_id}")

            # Jeda antar upload sebelum video berikutnya
            if idx < len(queue) and not stop_event.is_set():
                runtime_info["phase"] = f"jeda {delay_seconds}d"
                for _ in range(delay_seconds):
                    if stop_event.is_set():
                        break
                    await asyncio.sleep(1)

        clear_temp_videos()
        await send_status_message(
            app,
            chat_id,
            "<b>Siklus Loop Selesai</b>\\n"
            f"Sukses sesi ini: <b>{runtime_info['session_success']}</b>\\n"
            f"Gagal sesi ini: <b>{runtime_info['session_failed']}</b>\\n"
            "Folder penyimpanan sementara sudah dibersihkan.",
        )
    except Exception as exc:
        logger.exception("Kesalahan fatal pada worker loop: %s", exc)
        await send_status_message(
            app,
            chat_id,
            f"Terjadi error pada loop utama:\\n<code>{str(exc)[:400]}</code>\\n"
            "Gunakan /errors untuk melihat detail.",
        )
    finally:
        runtime_info["running"] = False
        runtime_info["phase"] = "idle"
        runtime_info["current_video_id"] = None
        stop_event.clear()


async def cmd_start(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
    if not is_authorized(update):
        await reject_unauthorized(update)
        return
    await update.message.reply_html(
        "<b>TikGram VPS Bot</b>\\n"
        "Alur otomatis: Scan TikTok → Download 1 video → Upload IG (Playwright + Cookies) → Hapus video → Loop.\\n\\n"
        "Pilih tombol di bawah atau ketik perintah:\\n"
        "/setcookies · /setprofile · /setcaption · /setdelay · /scan · /run · /stop · /report · /logs · /errors · /reset",
        reply_markup=main_keyboard(),
    )


async def cmd_myid(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
    user = update.effective_user
    if user:
        await update.message.reply_html(f"ID Telegram kamu: <code>{user.id}</code>")


async def cmd_setcookies(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
    if not is_authorized(update):
        await reject_unauthorized(update)
        return
    uid = update.effective_user.id
    pending_input[uid] = "cookies"
    await update.message.reply_html(
        "Kirimkan cookies Instagram sekarang:\\n"
        "• Paste teks <b>JSON</b> (Cookie-Editor / EditThisCookie), atau\\n"
        "• Upload file <code>.json</code> / <code>.txt</code> (format Netscape).\\n"
        "Ketik /cancel untuk membatalkan."
    )


async def cmd_setprofile(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
    if not is_authorized(update):
        await reject_unauthorized(update)
        return
    if not context.args:
        pending_input[update.effective_user.id] = "profile"
        await update.message.reply_html(
            "Kirim link profile TikTok (contoh: <code>https://www.tiktok.com/@username</code>)."
        )
        return
    raw_url = " ".join(context.args)
    ok, result, username = validate_tiktok_profile_url(raw_url)
    if not ok:
        await update.message.reply_html(f"Link tidak valid: {result}")
        return
    update_state(tiktok_profile_url=result)
    await update.message.reply_html(f"Link profile TikTok disimpan: <code>{result}</code> (@{username})")


async def cmd_setcaption(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
    if not is_authorized(update):
        await reject_unauthorized(update)
        return
    if not context.args:
        pending_input[update.effective_user.id] = "caption"
        await update.message.reply_html("Kirim caption baru untuk upload Instagram (contoh: <code>#fyp #viral #hijab</code>).")
        return
    caption = " ".join(context.args).strip()
    update_state(caption=caption)
    await update.message.reply_html(f"Caption diperbarui:\\n<code>{caption}</code>")


async def cmd_setdelay(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
    if not is_authorized(update):
        await reject_unauthorized(update)
        return
    if not context.args or not context.args[0].isdigit():
        await update.message.reply_html("Gunakan: <code>/setdelay 60</code> (rentang 10 - 3600 detik).")
        return
    delay = max(10, min(3600, int(context.args[0])))
    update_state(delay_seconds=delay)
    await update.message.reply_html(f"Jeda antar upload diatur ke <b>{delay} detik</b>.")


async def cmd_scan(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
    if not is_authorized(update):
        await reject_unauthorized(update)
        return
    chat_id = update.effective_chat.id
    state = load_state()
    profile_url = state.get("tiktok_profile_url", "").strip()
    if not profile_url:
        await context.bot.send_message(chat_id, "Profile TikTok belum diatur. Gunakan /setprofile dulu.")
        return

    await context.bot.send_message(chat_id, f"Memindai video pada {profile_url} ...")
    try:
        videos = await asyncio.to_thread(scan_profile_videos, profile_url)
        uploaded = set(state.get("uploaded_ids", []))
        remaining = sum(1 for v in videos if v["id"] not in uploaded)
        update_state(
            last_scan_total=len(videos),
            last_scan_at=datetime.now(timezone.utc).isoformat(),
        )
        await context.bot.send_message(
            chat_id,
            f"<b>Hasil Scan TikTok</b>\\n"
            f"Total Video: <b>{len(videos)}</b>\\n"
            f"Sudah Terupload: <b>{len(videos) - remaining}</b>\\n"
            f"Belum Terupload: <b>{remaining}</b>",
            parse_mode="HTML",
        )
    except Exception as exc:
        logger.error("Scan gagal: %s", exc)
        await context.bot.send_message(chat_id, f"Scan gagal: {exc}")


async def cmd_run(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
    global worker_task
    if not is_authorized(update):
        await reject_unauthorized(update)
        return
    chat_id = update.effective_chat.id

    if runtime_info["running"]:
        await context.bot.send_message(chat_id, "Bot sedang berjalan. Gunakan /stop untuk menghentikan.")
        return
    if not COOKIES_FILE.exists():
        await context.bot.send_message(chat_id, "Cookies Instagram belum ada. Kirim dulu lewat /setcookies.")
        return
    state = load_state()
    if not state.get("tiktok_profile_url"):
        await context.bot.send_message(chat_id, "Link profile TikTok belum diatur. Kirim lewat /setprofile.")
        return

    stop_event.clear()
    worker_task = asyncio.create_task(run_automation_loop(context.application, chat_id))
    await context.bot.send_message(chat_id, "Loop otomatis dimulai. Gunakan /report untuk memantau progres.")


async def cmd_stop(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
    if not is_authorized(update):
        await reject_unauthorized(update)
        return
    if not runtime_info["running"]:
        await update.effective_chat.send_message("Bot saat ini sedang berhenti.")
        return
    stop_event.set()
    await update.effective_chat.send_message("Perintah berhenti diterima. Menunggu proses aktif selesai...")


async def cmd_report(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
    if not is_authorized(update):
        await reject_unauthorized(update)
        return
    await update.effective_chat.send_message(format_report_text(), parse_mode="HTML")


async def cmd_logs(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
    if not is_authorized(update):
        await reject_unauthorized(update)
        return
    text = html.escape(tail_file(BOT_LOG_FILE, 30)[-3500:])
    await update.effective_chat.send_message(f"<b>30 Baris Log Terbaru</b>\\n<pre>{text}</pre>", parse_mode="HTML")


async def cmd_errors(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
    if not is_authorized(update):
        await reject_unauthorized(update)
        return
    text = html.escape(tail_file(ERROR_LOG_FILE, 25)[-3500:])
    await update.effective_chat.send_message(f"<b>Error Logs Terbaru</b>\\n<pre>{text}</pre>", parse_mode="HTML")
    if SEND_ERROR_SCREENSHOT and ERROR_SCREENSHOT_FILE.exists():
        await send_error_screenshot_if_any(
            context.application,
            update.effective_chat.id,
            "Screenshot terakhir saat terjadi error Playwright.",
        )


async def cmd_reset(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
    if not is_authorized(update):
        await reject_unauthorized(update)
        return
    if context.args and context.args[0].lower() == "confirm":
        update_state(uploaded_ids=[], failed_items=[], total_success=0, total_failed=0)
        removed = clear_temp_videos()
        await update.message.reply_html(
            f"Riwayat upload berhasil direset dan {removed} file temp dibersihkan."
        )
        return
    await update.message.reply_html(
        "Untuk mereset riwayat video terupload, ketik:\\n<code>/reset confirm</code>"
    )


async def cmd_cancel(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
    if update.effective_user:
        pending_input.pop(update.effective_user.id, None)
    await update.message.reply_text("Input dibatalkan.")


async def handle_callback(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
    if not is_authorized(update):
        await reject_unauthorized(update)
        return
    query = update.callback_query
    await query.answer()
    action = query.data
    uid = update.effective_user.id

    if action == "act_cookies":
        pending_input[uid] = "cookies"
        await query.message.reply_html(
            "Silakan paste teks cookies JSON / Netscape atau upload file <code>.json</code> / <code>.txt</code>."
        )
    elif action == "act_profile":
        pending_input[uid] = "profile"
        await query.message.reply_html("Kirim link profile TikTok (<code>https://www.tiktok.com/@username</code>).")
    elif action == "act_caption":
        pending_input[uid] = "caption"
        await query.message.reply_html("Kirim caption baru (contoh: <code>#fyp #viral #hijab</code>).")
    elif action == "act_scan":
        await cmd_scan(update, context)
    elif action == "act_run":
        await cmd_run(update, context)
    elif action == "act_stop":
        await cmd_stop(update, context)
    elif action == "act_report":
        await cmd_report(update, context)
    elif action == "act_errors":
        await cmd_errors(update, context)
    elif action == "act_logs":
        await cmd_logs(update, context)


async def handle_text_input(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
    if not is_authorized(update):
        return
    uid = update.effective_user.id
    mode = pending_input.get(uid)
    if not mode or not update.message or not update.message.text:
        return

    text = update.message.text.strip()
    if mode == "cookies":
        ok, msg, count = parse_and_save_cookies(text)
        pending_input.pop(uid, None)
        await update.message.reply_html(f"{msg} (Cookie IG tersimpan: <b>{count}</b>)" if ok else f"Gagal: {msg}")
    elif mode == "profile":
        ok, result, username = validate_tiktok_profile_url(text)
        if not ok:
            await update.message.reply_html(f"Link tidak valid: {result}")
            return
        pending_input.pop(uid, None)
        update_state(tiktok_profile_url=result)
        await update.message.reply_html(f"Link profile TikTok tersimpan: <code>{result}</code> (@{username})")
    elif mode == "caption":
        pending_input.pop(uid, None)
        update_state(caption=text)
        await update.message.reply_html(f"Caption tersimpan:\\n<code>{text}</code>")


async def handle_document(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
    if not is_authorized(update):
        await reject_unauthorized(update)
        return
    doc = update.message.document
    if not doc:
        return
    if doc.file_size and doc.file_size > 1_000_000:
        await update.message.reply_text("Ukuran file terlalu besar (maks 1 MB).")
        return

    file = await doc.get_file()
    data = await file.download_as_bytearray()
    raw_text = data.decode("utf-8", errors="replace")

    ok, msg, count = parse_and_save_cookies(raw_text)
    pending_input.pop(update.effective_user.id, None)
    await update.message.reply_html(f"{msg} (Cookie IG tersimpan: <b>{count}</b>)" if ok else f"Gagal: {msg}")


def main() -> None:
    if not TELEGRAM_BOT_TOKEN:
        raise SystemExit("TELEGRAM_BOT_TOKEN belum diisi pada file .env.")

    app = Application.builder().token(TELEGRAM_BOT_TOKEN).build()
    app.add_handler(CommandHandler("start", cmd_start))
    app.add_handler(CommandHandler("myid", cmd_myid))
    app.add_handler(CommandHandler("setcookies", cmd_setcookies))
    app.add_handler(CommandHandler("setprofile", cmd_setprofile))
    app.add_handler(CommandHandler("setcaption", cmd_setcaption))
    app.add_handler(CommandHandler("setdelay", cmd_setdelay))
    app.add_handler(CommandHandler("scan", cmd_scan))
    app.add_handler(CommandHandler("run", cmd_run))
    app.add_handler(CommandHandler("stop", cmd_stop))
    app.add_handler(CommandHandler("report", cmd_report))
    app.add_handler(CommandHandler("logs", cmd_logs))
    app.add_handler(CommandHandler("errors", cmd_errors))
    app.add_handler(CommandHandler("reset", cmd_reset))
    app.add_handler(CommandHandler("cancel", cmd_cancel))

    app.add_handler(CallbackQueryHandler(handle_callback))
    app.add_handler(MessageHandler(filters.Document.ALL, handle_document))
    app.add_handler(MessageHandler(filters.TEXT & ~filters.COMMAND, handle_text_input))

    logger.info("TikGram VPS Bot siap menerima perintah Telegram...")
    app.run_polling(drop_pending_updates=True)


if __name__ == "__main__":
    main()
`;

  const requirementsTxt = `python-telegram-bot>=21.6,<23.0
playwright>=1.49.0
yt-dlp>=2025.1.15
python-dotenv>=1.0.1
`;

  const setupSh = `#!/usr/bin/env bash
set -euo pipefail

APP_DIR="${installDir}"
echo "=== Setup TikGram VPS Bot di \${APP_DIR} ==="

sudo apt-get update -y
sudo apt-get install -y python3 python3-venv python3-pip ffmpeg curl

mkdir -p "\${APP_DIR}"
cp -r ./* "\${APP_DIR}/"
[ -f .env.example ] && cp -n .env.example "\${APP_DIR}/.env.example" || true
cd "\${APP_DIR}"

python3 -m venv .venv
source .venv/bin/activate
pip install --upgrade pip
pip install -r requirements.txt

# Install Chromium & system dependencies untuk Playwright di VPS
playwright install chromium
playwright install-deps chromium

mkdir -p data temp_videos logs
chmod 700 data logs

if [ ! -f .env ]; then
  cp .env.example .env
  chmod 600 .env
  echo ""
  echo "PENTING: Edit file \${APP_DIR}/.env dan isi TELEGRAM_BOT_TOKEN serta ALLOWED_ADMIN_IDS:"
  echo "  nano \${APP_DIR}/.env"
fi

echo ""
echo "Instalasi selesai. Untuk menjalankan secara manual:"
echo "  cd \${APP_DIR} && source .venv/bin/activate && python bot.py"
echo ""
echo "Untuk mengaktifkan sebagai background service (auto-restart):"
echo "  sudo cp \${APP_DIR}/tt2ig-bot.service /etc/systemd/system/tt2ig-bot.service"
echo "  sudo systemctl daemon-reload"
echo "  sudo systemctl enable --now tt2ig-bot"
echo "  sudo journalctl -u tt2ig-bot -f"
`;

  const systemdUnit = `[Unit]
Description=TikGram VPS Auto Upload Bot (TikTok to Instagram)
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
WorkingDirectory=${installDir}
ExecStart=${installDir}/.venv/bin/python ${installDir}/bot.py
Restart=always
RestartSec=10
EnvironmentFile=${installDir}/.env
StandardOutput=journal
StandardError=journal

# Pembatasan memori agar VPS tetap stabil saat menjalankan Chromium
MemoryMax=1200M

[Install]
WantedBy=multi-user.target
`;

  const envExample = buildEnvContent(config, false);

  const readmeMd = `# TikGram VPS Bot (TikTok → Instagram via Playwright)

Bot VPS otomatis berbasis Python untuk:
1. Scan link profile TikTok dan menghitung jumlah seluruh video.
2. Download **1 video** per siklus agar hemat disk VPS.
3. Upload ke Instagram menggunakan **Chromium Playwright** dan **login cookies**.
4. Caption otomatis (default: \`${config.caption || '#fyp #viral #hijab'}\`).
5. Menghapus file video dari penyimpanan VPS setelah berhasil terupload.
6. Loop terus sampai semua video terupload dengan kontrol penuh lewat **Bot Telegram**.

## Daftar File
- \`bot.py\` — Kontroler Telegram Bot & loop otomatis
- \`tiktok_service.py\` — Scan profile & download 1 video (yt-dlp)
- \`instagram_uploader.py\` — Upload video ke Instagram (Playwright Chromium)
- \`storage.py\` — Penyimpanan state anti-duplikat, validasi cookies, auto-hapus aman
- \`config.py\` — Pembaca \`.env\` dan konfigurasi log berputar (\`logs/bot.log\`, \`logs/errors.log\`)
- \`requirements.txt\` — Dependensi Python
- \`setup_vps.sh\` — Script instalasi otomatis Ubuntu/Debian VPS
- \`tt2ig-bot.service\` — Service systemd agar bot jalan 24 jam & auto-restart
- \`.env.example\` — Template konfigurasi rahasia

## Cara Deploy di VPS Ubuntu/Debian

1. Upload seluruh file project ke VPS (misalnya ke \`~/tikgram-src\`).
2. Jalankan installer otomatis:
   \`\`\`bash
   chmod +x setup_vps.sh
   ./setup_vps.sh
   \`\`\`
3. Edit file \`.env\` di \`${installDir}/.env\`:
   \`\`\`bash
   nano ${installDir}/.env
   \`\`\`
   Isi:
   - \`TELEGRAM_BOT_TOKEN\` (dari @BotFather)
   - \`ALLOWED_ADMIN_IDS\` (ID angka akun Telegram kamu — kirim \`/myid\` ke bot untuk mengecek)
4. Jalankan sebagai service 24 jam:
   \`\`\`bash
   sudo cp ${installDir}/tt2ig-bot.service /etc/systemd/system/tt2ig-bot.service
   sudo systemctl daemon-reload
   sudo systemctl enable --now tt2ig-bot
   \`\`\`

## Cara Menggunakan Lewat Telegram
1. Buka bot kamu di Telegram lalu kirim \`/start\`.
2. Tekan **Input Cookies** (atau \`/setcookies\`), lalu paste JSON dari ekstensi **Cookie-Editor** / **EditThisCookie** atau upload file \`.json\` / \`.txt\`.
3. Tekan **Link TikTok** (atau \`/setprofile https://www.tiktok.com/@username\`).
4. Tekan **Scan Video** untuk mengecek jumlah total video.
5. Tekan **Start Loop** (atau \`/run\`) untuk menjalankan bot otomatis.
6. Pantau dengan **Report Status** (\`/report\`), **Log Aktivitas** (\`/logs\`), dan **Error Logs** (\`/errors\`).

## Catatan Keamanan
- Simpan token bot dan cookies Instagram hanya di file \`.env\` dan \`data/ig_cookies.json\` di VPS (\`chmod 600\`).
- Jangan bagikan token bot di chat publik. Jika pernah dibagikan, regenerate token baru lewat **@BotFather** (\`/revoke\`).
`;

  return [
    {
      path: 'bot.py',
      language: 'python',
      title: 'Telegram Bot & Loop Controller',
      description: 'Mengatur perintah Telegram, tombol inline, input cookies, scan, start/stop loop, report, dan error logs.',
      content: botPy,
    },
    {
      path: 'instagram_uploader.py',
      language: 'python',
      title: 'Playwright Chromium Uploader',
      description: 'Login Instagram dengan cookies, upload video, isi caption, tunggu konfirmasi sukses, dan simpan screenshot error.',
      content: igPy,
    },
    {
      path: 'tiktok_service.py',
      language: 'python',
      title: 'TikTok Scanner & Downloader',
      description: 'Validasi URL profil, hitung total video lewat yt-dlp, dan download 1 MP4 per siklus.',
      content: tiktokPy,
    },
    {
      path: 'storage.py',
      language: 'python',
      title: 'State, Cookies & Safe Auto-Delete',
      description: 'Simpan riwayat upload anti-duplikat, validasi cookies JSON/Netscape, dan hapus file video dengan batas direktori aman.',
      content: storagePy,
    },
    {
      path: 'config.py',
      language: 'python',
      title: 'Konfigurasi & Rotating Logger',
      description: 'Memuat variabel .env dan mengatur penulisan log aktivitas serta error logs.',
      content: configPy,
    },
    {
      path: 'requirements.txt',
      language: 'text',
      title: 'Dependensi Python',
      description: 'Daftar package Python yang dibutuhkan di VPS.',
      content: requirementsTxt,
    },
    {
      path: 'setup_vps.sh',
      language: 'bash',
      title: 'Script Installer VPS',
      description: 'Instalasi otomatis Python venv, Playwright Chromium, ffmpeg, dan folder runtime di Ubuntu/Debian.',
      content: setupSh,
    },
    {
      path: 'tt2ig-bot.service',
      language: 'ini',
      title: 'Systemd Service',
      description: 'Menjalankan bot 24/7 di background dengan auto-restart dan batas memori.',
      content: systemdUnit,
    },
    {
      path: '.env.example',
      language: 'text',
      title: 'Template Environment (.env)',
      description: 'Placeholder aman tanpa token hardcoded untuk diedit di VPS.',
      content: envExample,
    },
    {
      path: 'README.md',
      language: 'markdown',
      title: 'Panduan Deploy',
      description: 'Dokumentasi instalasi VPS dan perintah bot Telegram.',
      content: readmeMd,
    },
  ];
}
