import json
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
    WATERMARK_ENABLED,
    WATERMARK_OPACITY,
    WATERMARK_TEXT,
)

logger = logging.getLogger("tikgram.storage")
_lock = threading.Lock()


def _default_state() -> dict[str, Any]:
    return {
        "tiktok_profile_url": DEFAULT_TIKTOK_PROFILE,
        "caption": DEFAULT_CAPTION,
        "watermark_enabled": WATERMARK_ENABLED,
        "watermark_text": WATERMARK_TEXT,
        "watermark_opacity": WATERMARK_OPACITY,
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
    elif "\t" in text:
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
            parts = stripped.split("\t")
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
        return "\n".join(content[-lines:])
    except Exception as exc:
        return f"Gagal membaca log: {exc}"
