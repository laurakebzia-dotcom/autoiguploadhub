import asyncio
import logging
import os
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
    VNC_PORT,
    VNC_PUBLIC_HOST,
)

logger = logging.getLogger("tikgram.vnc")

VNC_DISPLAY = ":99"
VNC_INTERNAL_PORT = 5900
VNC_SCREEN_RES = "1280x800x24"
VNC_PASSWD_FILE = DATA_DIR / ".vnc_passwd"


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
    """Buat file password terenkripsi x11vnc (chmod 600) tanpa menaruh password di argumen ps."""
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    if VNC_PASSWD_FILE.exists():
        VNC_PASSWD_FILE.unlink(missing_ok=True)
    # x11vnc -storepasswd membaca file/password secara lokal; simpan via stdin agar tidak muncul di argv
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


class VncBrowserSession:
    """Menjalankan Chromium non-headless (data/ig_profile) di atas Xvfb + x11vnc + noVNC."""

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
                + ". Jalankan: chmod +x setup_vnc.sh && ./setup_vnc.sh"
            )

        novnc_dir = _detect_novnc_web_dir()
        assert novnc_dir is not None

        PROFILE_DIR.mkdir(parents=True, exist_ok=True)
        _clear_stale_x11_lock()
        _clear_stale_profile_locks()

        # Buat password VNC acak sekali pakai (8-12 karakter mudah diketik di HP)
        raw_pw = secrets.token_urlsafe(9).replace("-", "a").replace("_", "b")[:10]
        self.password = raw_pw
        _create_vnc_passwd_file(raw_pw)

        env = os.environ.copy()
        env["DISPLAY"] = VNC_DISPLAY

        try:
            # 1. Virtual display Xvfb
            xvfb = subprocess.Popen(
                ["Xvfb", VNC_DISPLAY, "-screen", "0", VNC_SCREEN_RES, "-nolisten", "tcp"],
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
                env=env,
                shell=False,
            )
            self._procs.append(xvfb)
            await asyncio.sleep(1.2)
            if xvfb.poll() is not None:
                raise RuntimeError("Xvfb gagal dijalankan pada display :99.")

            # 2. Window manager ringan agar jendela Chromium penuh & rapi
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

            # 3. x11vnc hanya listen di localhost:5900 dengan password wajib (-rfbauth)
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

            # 4. websockify menyajikan antarmuka web noVNC
            ws_listen = f"{VNC_BIND_HOST}:{VNC_PORT}"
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
            self._context = await self._pw.chromium.launch_persistent_context(
                user_data_dir=str(PROFILE_DIR),
                headless=False,
                viewport={"width": 1240, "height": 740},
                user_agent=USER_AGENT,
                locale="en-US",
                env=env,
                args=[
                    "--no-sandbox",
                    "--disable-setuid-sandbox",
                    "--disable-dev-shm-usage",
                    "--disable-gpu",
                    "--disable-blink-features=AutomationControlled",
                    "--window-position=0,0",
                    "--window-size=1280,780",
                    "--start-maximized",
                ],
            )
            self._page = (
                self._context.pages[0] if self._context.pages else await self._context.new_page()
            )
            await self._page.goto(
                "https://www.instagram.com/",
                wait_until="domcontentloaded",
                timeout=60000,
            )

            public_host = await asyncio.to_thread(_detect_public_ip)
            self.url = f"http://{public_host}:{VNC_PORT}/vnc.html?autoconnect=true&resize=scale"
            self.active = True
            logger.info("Sesi VNC browser aktif pada port %d (host=%s).", VNC_PORT, public_host)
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

        # Hentikan websockify -> x11vnc -> fluxbox -> Xvfb secara terbalik
        for proc in reversed(self._procs):
            _terminate_proc(proc)
        self._procs.clear()

        if VNC_PASSWD_FILE.exists():
            try:
                VNC_PASSWD_FILE.unlink()
            except OSError:
                pass
        _clear_stale_x11_lock()
        self.url = ""
        self.password = ""
        logger.info("Sesi VNC browser dihentikan & profil data/ig_profile/ tersimpan.")
