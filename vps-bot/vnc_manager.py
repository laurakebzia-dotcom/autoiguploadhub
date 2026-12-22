import asyncio
import logging
import os
import re
import secrets
import shutil
import subprocess
import urllib.request
from pathlib import Path

from playwright.async_api import BrowserContext, Page, Playwright, async_playwright

from config import (
    DATA_DIR,
    PROFILE_DIR,
    USER_AGENT,
    VNC_BIND_HOST,
    VNC_IDLE_TIMEOUT,
    VNC_MOBILE_MODE,
    VNC_PORT,
    VNC_PUBLIC_HOST,
)

logger = logging.getLogger("tikgram.vnc")

VNC_DISPLAY = ":99"
VNC_INTERNAL_PORT = 5900
VNC_PASSWD_FILE = DATA_DIR / ".vnc_passwd"
TRYCLOUDFLARE_RE = re.compile(r"https://[a-z0-9-]+\.trycloudflare\.com", re.IGNORECASE)

MOBILE_USER_AGENT = (
    "Mozilla/5.0 (Linux; Android 14; Pixel 8) "
    "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36"
)


def _detect_novnc_web_dir() -> str | None:
    for candidate in ("/usr/share/novnc", "/usr/share/novnc/utils", "/opt/novnc"):
        path = Path(candidate)
        if (path / "vnc.html").exists():
            return str(path)
    return None


def _detect_public_ip() -> str:
    configured = VNC_PUBLIC_HOST.strip()
    if configured:
        return configured
    if VNC_BIND_HOST in ("127.0.0.1", "localhost"):
        return "127.0.0.1"
    try:
        req = urllib.request.Request("https://api.ipify.org", method="GET")
        with urllib.request.urlopen(req, timeout=4) as resp:
            ip = resp.read().decode("utf-8", errors="ignore").strip()
            if ip:
                return ip
    except Exception:
        pass
    return "IP_VPS_ANDA"


def _missing_binaries() -> list[str]:
    required = ["Xvfb", "x11vnc", "websockify"]
    missing = [name for name in required if shutil.which(name) is None]
    if _detect_novnc_web_dir() is None:
        missing.append("novnc (/usr/share/novnc)")
    return missing


def _clear_stale_x11_lock() -> None:
    display_num = VNC_DISPLAY.lstrip(":")
    for lock_path in (Path(f"/tmp/.X{display_num}-lock"), Path(f"/tmp/.X11-unix/X{display_num}")):
        if lock_path.exists():
            try:
                lock_path.unlink()
            except OSError:
                pass


def _clear_stale_profile_locks() -> None:
    for name in ("SingletonLock", "SingletonSocket", "SingletonCookie"):
        target = PROFILE_DIR / name
        if target.exists() or target.is_symlink():
            try:
                target.unlink()
            except OSError:
                pass


def _create_vnc_passwd_file(password: str) -> None:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    if VNC_PASSWD_FILE.exists():
        VNC_PASSWD_FILE.unlink(missing_ok=True)
    proc = subprocess.run(
        ["x11vnc", "-storepasswd", password, str(VNC_PASSWD_FILE)],
        capture_output=True,
        text=True,
        timeout=10,
        shell=False,
    )
    if proc.returncode != 0 or not VNC_PASSWD_FILE.exists():
        raise RuntimeError(f"Gagal membuat password VNC: {(proc.stderr or '')[:200]}")
    try:
        os.chmod(VNC_PASSWD_FILE, 0o600)
    except OSError:
        pass


def _terminate_proc(proc: subprocess.Popen | None) -> None:
    if proc is None:
        return
    try:
        if proc.poll() is None:
            proc.terminate()
            try:
                proc.wait(timeout=4)
            except subprocess.TimeoutExpired:
                proc.kill()
    except Exception:
        pass


def _start_cloudflared_tunnel(port: int) -> tuple[subprocess.Popen, str] | tuple[None, None]:
    """Buat link HTTPS sementara otomatis via Cloudflare Quick Tunnel (tanpa buka port firewall)."""
    cf_bin = shutil.which("cloudflared")
    if not cf_bin:
        return None, None

    log_path = DATA_DIR / ".cloudflared.log"
    log_path.unlink(missing_ok=True)
    log_file = log_path.open("w+", encoding="utf-8")

    proc = subprocess.Popen(
        [
            cf_bin,
            "tunnel",
            "--protocol",
            "http2",
            "--url",
            f"http://127.0.0.1:{port}",
            "--no-autoupdate",
        ],
        stdout=log_file,
        stderr=subprocess.STDOUT,
        shell=False,
    )
    log_file.close()

    # Tunggu URL *.trycloudflare.com muncul lalu cek koneksi edge Cloudflare (maks 22 detik)
    import time

    deadline = time.monotonic() + 22.0
    found_url: str | None = None
    while time.monotonic() < deadline:
        if proc.poll() is not None:
            break
        try:
            content = log_path.read_text(encoding="utf-8", errors="ignore")
            match = TRYCLOUDFLARE_RE.search(content)
            if match:
                found_url = match.group(0)
                if "Registered tunnel connection" in content:
                    time.sleep(2.0)
                    return proc, found_url
        except OSError:
            pass
        time.sleep(0.6)

    if found_url and proc.poll() is None:
        time.sleep(3.0)
        return proc, found_url

    _terminate_proc(proc)
    return None, None


class VncBrowserSession:
    """Menjalankan Chromium non-headless (data/ig_profile) di atas Xvfb + x11vnc + noVNC (+ HTTPS tunnel opsional)."""

    def __init__(self) -> None:
        self._procs: list[subprocess.Popen] = []
        self._pw: Playwright | None = None
        self._context: BrowserContext | None = None
        self._page: Page | None = None
        self.active = False
        self.url: str = ""
        self.password: str = ""
        self.timeout_seconds: int = VNC_IDLE_TIMEOUT

    async def start(self) -> tuple[str, str]:
        missing = _missing_binaries()
        if missing:
            raise RuntimeError(
                "Paket VNC belum terpasang di VPS: "
                + ", ".join(missing)
                + ". Jalankan: chmod +x vps-bot/setup_vnc.sh && ./vps-bot/setup_vnc.sh"
            )

        novnc_dir = _detect_novnc_web_dir()
        assert novnc_dir is not None

        PROFILE_DIR.mkdir(parents=True, exist_ok=True)
        _clear_stale_x11_lock()
        _clear_stale_profile_locks()

        raw_pw = secrets.token_urlsafe(9).replace("-", "a").replace("_", "b")[:10]
        self.password = raw_pw
        _create_vnc_passwd_file(raw_pw)

        env = os.environ.copy()
        env["DISPLAY"] = VNC_DISPLAY

        has_cloudflared = shutil.which("cloudflared") is not None
        ws_bind_host = "127.0.0.1" if has_cloudflared else VNC_BIND_HOST

        if VNC_MOBILE_MODE:
            screen_w, screen_h = 430, 820
            win_w, win_h = 430, 820
            vp_w, vp_h = 412, 760
            ua = MOBILE_USER_AGENT
        else:
            screen_w, screen_h = 1280, 800
            win_w, win_h = 1280, 780
            vp_w, vp_h = 1240, 740
            ua = USER_AGENT
        screen_res = f"{screen_w}x{screen_h}x24"

        try:
            # 1. Virtual display Xvfb (portrait mobile default agar pas di layar HP)
            xvfb = subprocess.Popen(
                ["Xvfb", VNC_DISPLAY, "-screen", "0", screen_res, "-nolisten", "tcp"],
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
                env=env,
                shell=False,
            )
            self._procs.append(xvfb)
            await asyncio.sleep(1.2)
            if xvfb.poll() is not None:
                raise RuntimeError("Xvfb gagal dijalankan pada display :99.")

            # 2. Window manager ringan
            if shutil.which("fluxbox"):
                wm = subprocess.Popen(
                    ["fluxbox"],
                    stdout=subprocess.DEVNULL,
                    stderr=subprocess.DEVNULL,
                    env=env,
                    shell=False,
                )
                self._procs.append(wm)
                await asyncio.sleep(0.6)

            # 3. x11vnc hanya listen di localhost:5900 dengan password wajib
            x11vnc = subprocess.Popen(
                [
                    "x11vnc",
                    "-display",
                    VNC_DISPLAY,
                    "-rfbport",
                    str(VNC_INTERNAL_PORT),
                    "-localhost",
                    "-forever",
                    "-shared",
                    "-noxdamage",
                    "-rfbauth",
                    str(VNC_PASSWD_FILE),
                ],
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
                env=env,
                shell=False,
            )
            self._procs.append(x11vnc)
            await asyncio.sleep(1.0)
            if x11vnc.poll() is not None:
                raise RuntimeError("x11vnc gagal dijalankan di localhost:5900.")

            # 4. websockify menyajikan noVNC
            ws_listen = f"{ws_bind_host}:{VNC_PORT}"
            websockify = subprocess.Popen(
                [
                    "websockify",
                    "--web",
                    novnc_dir,
                    ws_listen,
                    f"127.0.0.1:{VNC_INTERNAL_PORT}",
                ],
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
                env=env,
                shell=False,
            )
            self._procs.append(websockify)
            await asyncio.sleep(1.0)
            if websockify.poll() is not None:
                raise RuntimeError(
                    f"websockify gagal bind ke {ws_listen}. Pastikan port {VNC_PORT} belum dipakai."
                )

            # 5. Luncurkan Chromium asli (non-headless) dengan profil permanen data/ig_profile
            self._pw = await async_playwright().start()
            context_kwargs: dict = {
                "user_data_dir": str(PROFILE_DIR),
                "headless": False,
                "viewport": {"width": vp_w, "height": vp_h},
                "user_agent": ua,
                "locale": "en-US",
                "env": env,
                "args": [
                    "--no-sandbox",
                    "--disable-setuid-sandbox",
                    "--disable-dev-shm-usage",
                    "--disable-gpu",
                    "--disable-blink-features=AutomationControlled",
                    "--window-position=0,0",
                    f"--window-size={win_w},{win_h}",
                ],
            }
            if VNC_MOBILE_MODE:
                context_kwargs["is_mobile"] = True
                context_kwargs["has_touch"] = True
                context_kwargs["device_scale_factor"] = 1
            else:
                context_kwargs["args"].append("--start-maximized")

            self._context = await self._pw.chromium.launch_persistent_context(**context_kwargs)
            self._page = (
                self._context.pages[0] if self._context.pages else await self._context.new_page()
            )
            await self._page.goto(
                "https://www.instagram.com/accounts/login/",
                wait_until="domcontentloaded",
                timeout=60000,
            )

            # 6. Gunakan HTTPS Cloudflare Quick Tunnel otomatis jika cloudflared terpasang
            tunnel_url = None
            if has_cloudflared:
                cf_proc, tunnel_url = await asyncio.to_thread(_start_cloudflared_tunnel, VNC_PORT)
                if cf_proc is not None and tunnel_url:
                    self._procs.append(cf_proc)

            # Gunakan vnc_lite.html pada mode mobile agar tanpa panel samping lebar & penuh di layar HP
            page_file = "vnc_lite.html" if (VNC_MOBILE_MODE and (Path(novnc_dir) / "vnc_lite.html").exists()) else "vnc.html"
            query = "autoconnect=true&scale=true&path=websockify" if page_file == "vnc_lite.html" else "autoconnect=true&resize=scale&path=websockify"

            if tunnel_url:
                self.url = f"{tunnel_url}/{page_file}?{query}"
                logger.info("Sesi VNC HTTPS (%s) aktif lewat Cloudflare Tunnel: %s", "mobile" if VNC_MOBILE_MODE else "desktop", tunnel_url)
            else:
                public_host = await asyncio.to_thread(_detect_public_ip)
                self.url = f"http://{public_host}:{VNC_PORT}/{page_file}?{query}"
                logger.info("Sesi VNC HTTP (%s) aktif pada port %d (host=%s).", "mobile" if VNC_MOBILE_MODE else "desktop", VNC_PORT, public_host)

            self.active = True
            return self.url, self.password
        except Exception:
            await self.stop()
            raise

    async def stop(self) -> None:
        self.active = False
        try:
            if self._context is not None:
                await self._context.close()
        except Exception:
            pass
        try:
            if self._pw is not None:
                await self._pw.stop()
        except Exception:
            pass
        self._context = None
        self._page = None
        self._pw = None

        for proc in reversed(self._procs):
            _terminate_proc(proc)
        self._procs.clear()

        for tmp_file in (VNC_PASSWD_FILE, DATA_DIR / ".cloudflared.log"):
            if tmp_file.exists():
                try:
                    tmp_file.unlink()
                except OSError:
                    pass
        _clear_stale_x11_lock()
        self.url = ""
        self.password = ""
        logger.info("Sesi VNC browser dihentikan & profil data/ig_profile/ tersimpan.")
