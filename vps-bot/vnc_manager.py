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

MOBILE_VNC_HTML = r"""<!doctype html>
<html lang="id">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no, interactive-widget=resizes-content" />
  <title>TikGram VNC Mobile</title>
  <style>
    * { box-sizing: border-box; -webkit-tap-highlight-color: transparent; }
    html, body {
      margin: 0; padding: 0; width: 100%; height: 100dvh;
      overflow: hidden; background: #09090b; color: #f4f4f5;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    }
    .app { display: flex; flex-direction: column; width: 100%; height: 100dvh; }
    .topbar {
      display: flex; align-items: center; justify-content: space-between;
      gap: 8px; padding: 6px 10px; background: #18181b; border-bottom: 1px solid #27272a;
      font-size: 12px; flex-shrink: 0;
    }
    .status-wrap { display: flex; align-items: center; gap: 6px; min-width: 0; }
    .dot { width: 8px; height: 8px; border-radius: 999px; background: #f59e0b; flex-shrink: 0; }
    .dot.ok { background: #10b981; }
    .dot.err { background: #ef4444; }
    .status-text { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; color: #d4d4d8; }
    .top-actions { display: flex; gap: 6px; flex-shrink: 0; }
    .mini-btn {
      background: #27272a; color: #f4f4f5; border: 1px solid #3f3f46;
      border-radius: 6px; padding: 4px 8px; font-size: 11px; font-weight: 600;
    }
    .mini-btn:active { background: #3f3f46; }
    .screen-wrap {
      position: relative; flex: 1; min-height: 0; width: 100%;
      background: #000; display: flex; align-items: center; justify-content: center;
      overflow: hidden; touch-action: none;
    }
    #screen { width: 100%; height: 100%; display: flex; align-items: center; justify-content: center; }
    .overlay {
      position: absolute; inset: 0; display: flex; align-items: center; justify-content: center;
      padding: 16px; background: rgba(9, 9, 11, 0.92); z-index: 20;
    }
    .overlay.hidden { display: none; }
    .card {
      width: 100%; max-width: 340px; background: #18181b; border: 1px solid #27272a;
      border-radius: 12px; padding: 18px;
    }
    .card h2 { margin: 0 0 6px; font-size: 16px; }
    .card p { margin: 0 0 12px; font-size: 13px; color: #a1a1aa; line-height: 1.4; }
    .err-msg { color: #fca5a5; font-size: 12px; margin-bottom: 10px; display: none; }
    .err-msg.show { display: block; }
    .pass-input {
      width: 100%; padding: 11px 12px; border-radius: 8px; border: 1px solid #3f3f46;
      background: #09090b; color: #fff; font-size: 15px; margin-bottom: 10px; outline: none;
    }
    .pass-input:focus { border-color: #3b82f6; }
    .primary-btn {
      width: 100%; padding: 11px 14px; border-radius: 8px; border: 0;
      background: #2563eb; color: #fff; font-size: 14px; font-weight: 600;
    }
    .primary-btn:active { background: #1d4ed8; }
    .controls {
      flex-shrink: 0; background: #18181b; border-top: 1px solid #27272a;
      padding: 6px 8px calc(6px + env(safe-area-inset-bottom, 0px));
      display: flex; flex-direction: column; gap: 6px;
    }
    .quick-row {
      display: grid; grid-template-columns: repeat(6, 1fr); gap: 5px;
    }
    .qbtn {
      background: #27272a; color: #f4f4f5; border: 1px solid #3f3f46;
      border-radius: 7px; padding: 7px 2px; font-size: 11px; font-weight: 600;
      text-align: center;
    }
    .qbtn:active { background: #3f3f46; }
    .input-row { display: flex; gap: 6px; align-items: center; }
    .text-input {
      flex: 1; min-width: 0; padding: 9px 10px; border-radius: 8px;
      border: 1px solid #3f3f46; background: #09090b; color: #fff;
      font-size: 15px; outline: none;
    }
    .text-input:focus { border-color: #3b82f6; }
    .icon-btn {
      background: #27272a; color: #f4f4f5; border: 1px solid #3f3f46;
      border-radius: 8px; padding: 9px 10px; font-size: 13px; flex-shrink: 0;
    }
    .send-btn {
      background: #2563eb; color: #fff; border: 0; border-radius: 8px;
      padding: 9px 13px; font-size: 13px; font-weight: 700; flex-shrink: 0;
    }
    .send-btn:active { background: #1d4ed8; }
    .hint {
      font-size: 10px; color: #a1a1aa; text-align: center; line-height: 1.25;
    }
  </style>
</head>
<body>
  <div class="app">
    <div class="topbar">
      <div class="status-wrap">
        <span id="dot" class="dot"></span>
        <span id="status" class="status-text">Menghubungkan ke VNC...</span>
      </div>
      <div class="top-actions">
        <button id="fitBtn" class="mini-btn" type="button">Fit</button>
        <button id="reconnectBtn" class="mini-btn" type="button">↻</button>
      </div>
    </div>

    <div class="screen-wrap">
      <div id="screen"></div>

      <div id="passOverlay" class="overlay hidden">
        <form id="passForm" class="card">
          <h2>Login VNC Browser</h2>
          <p>Masukkan password VNC sementara yang dikirim bot di Telegram.</p>
          <div id="passErr" class="err-msg"></div>
          <input id="passInput" class="pass-input" type="password" placeholder="Password VNC" autocomplete="off" required />
          <button class="primary-btn" type="submit">Masuk</button>
        </form>
      </div>

      <div id="discOverlay" class="overlay hidden">
        <div class="card">
          <h2>Koneksi Terputus</h2>
          <p id="discMsg">Sesi VNC terputus atau sudah ditutup lewat /stopvnc.</p>
          <button id="retryBtn" class="primary-btn" type="button">Hubungkan Ulang</button>
        </div>
      </div>
    </div>

    <div class="controls">
      <div class="quick-row">
        <button id="keyTab" class="qbtn" type="button">Tab</button>
        <button id="keyCtrlA" class="qbtn" type="button">Pilih</button>
        <button id="keyBs" class="qbtn" type="button">Hapus</button>
        <button id="keyUp" class="qbtn" type="button">▲</button>
        <button id="keyDown" class="qbtn" type="button">▼</button>
        <button id="keyEnter" class="qbtn" type="button">Enter</button>
      </div>
      <form id="textForm" class="input-row">
        <input
          id="textInput"
          class="text-input"
          type="text"
          placeholder="Tap di sini untuk ketik / tempel..."
          autocomplete="off"
          autocorrect="off"
          autocapitalize="none"
          spellcheck="false"
          enterkeyhint="send"
        />
        <button id="maskBtn" class="icon-btn" type="button" title="Tampilkan/Sembunyikan">👁</button>
        <button class="send-btn" type="submit">Kirim</button>
      </form>
      <div class="hint">1) Tap kolom di layar Instagram &nbsp;·&nbsp; 2) Ketik/tempel di kotak bawah &nbsp;·&nbsp; 3) Tap <b>Kirim</b></div>
    </div>
  </div>

  <script type="module">
    import RFB from './core/rfb.js';

    const params = new URLSearchParams(window.location.search);
    const wsPath = (params.get('path') || 'websockify').replace(/^\/+/, '');
    const wsProto = window.location.protocol === 'https:' ? 'wss://' : 'ws://';
    const wsUrl = wsProto + window.location.host + '/' + wsPath;

    const screenEl = document.getElementById('screen');
    const dotEl = document.getElementById('dot');
    const statusEl = document.getElementById('status');
    const passOverlay = document.getElementById('passOverlay');
    const passForm = document.getElementById('passForm');
    const passInput = document.getElementById('passInput');
    const passErr = document.getElementById('passErr');
    const discOverlay = document.getElementById('discOverlay');
    const discMsg = document.getElementById('discMsg');
    const retryBtn = document.getElementById('retryBtn');
    const reconnectBtn = document.getElementById('reconnectBtn');
    const fitBtn = document.getElementById('fitBtn');
    const textForm = document.getElementById('textForm');
    const textInput = document.getElementById('textInput');
    const maskBtn = document.getElementById('maskBtn');

    let rfb = null;
    let isScaled = true;
    let lastError = '';
    let isSending = false;

    function setStatus(text, state) {
      statusEl.textContent = text;
      dotEl.className = 'dot' + (state === 'ok' ? ' ok' : state === 'err' ? ' err' : '');
    }

    function connect() {
      lastError = '';
      passErr.classList.remove('show');
      discOverlay.classList.add('hidden');
      passOverlay.classList.add('hidden');
      if (rfb) {
        try { rfb.disconnect(); } catch (_) {}
        rfb = null;
      }
      screenEl.innerHTML = '';
      setStatus('Menghubungkan ke VNC...', 'warn');

      rfb = new RFB(screenEl, wsUrl, { shared: true });
      rfb.scaleViewport = isScaled;
      rfb.resizeSession = false;
      rfb.background = '#000000';

      rfb.addEventListener('connect', () => {
        passOverlay.classList.add('hidden');
        discOverlay.classList.add('hidden');
        setStatus('Terhubung (mode mobile)', 'ok');
      });

      rfb.addEventListener('credentialsrequired', () => {
        setStatus('Masukkan password VNC', 'warn');
        passOverlay.classList.remove('hidden');
        setTimeout(() => passInput.focus(), 120);
      });

      rfb.addEventListener('securityfailure', (e) => {
        const reason = (e.detail && e.detail.reason) ? e.detail.reason : 'Password VNC salah.';
        lastError = reason;
        passErr.textContent = reason;
        passErr.classList.add('show');
        passInput.value = '';
        passOverlay.classList.remove('hidden');
        setStatus('Password ditolak', 'err');
      });

      rfb.addEventListener('disconnect', (e) => {
        const clean = e.detail && e.detail.clean;
        setStatus('Terputus', 'err');
        if (!passOverlay.classList.contains('hidden') && lastError) {
          return;
        }
        discMsg.textContent = lastError
          ? 'Gagal terhubung: ' + lastError
          : clean
            ? 'Sesi VNC ditutup. Jika belum selesai login, tekan Hubungkan Ulang.'
            : 'Koneksi VNC terputus. Tekan Hubungkan Ulang.';
        discOverlay.classList.remove('hidden');
      });
    }

    function sendKeysym(keysym, code = null) {
      if (!rfb) return;
      rfb.sendKey(keysym, code, true);
      rfb.sendKey(keysym, code, false);
    }

    function charToKeysym(ch) {
      if (ch === '\n' || ch === '\r') return 0xff0d;
      if (ch === '\t') return 0xff09;
      const cp = ch.codePointAt(0);
      if (cp >= 0x20 && cp <= 0x7e) return cp;
      if (cp >= 0x00a0 && cp <= 0x00ff) return cp;
      if (cp > 0xff) return 0x01000000 + cp;
      return 0;
    }

    async function sendText(value) {
      if (!rfb || !value || isSending) return;
      isSending = true;
      try {
        for (const ch of Array.from(value)) {
          const ks = charToKeysym(ch);
          if (ks) {
            rfb.sendKey(ks, null, true);
            rfb.sendKey(ks, null, false);
            await new Promise((r) => setTimeout(r, 12));
          }
        }
      } finally {
        isSending = false;
      }
    }

    passForm.addEventListener('submit', (e) => {
      e.preventDefault();
      if (!rfb) return;
      passErr.classList.remove('show');
      setStatus('Memverifikasi password...', 'warn');
      rfb.sendCredentials({ password: passInput.value });
    });

    textForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const val = textInput.value;
      if (!val) return;
      textInput.value = '';
      await sendText(val);
    });

    maskBtn.addEventListener('click', () => {
      const hidden = textInput.type === 'password';
      textInput.type = hidden ? 'text' : 'password';
      maskBtn.textContent = hidden ? '👁' : '🙈';
      textInput.focus();
    });

    document.getElementById('keyTab').addEventListener('click', () => sendKeysym(0xff09, 'Tab'));
    document.getElementById('keyBs').addEventListener('click', () => sendKeysym(0xff08, 'Backspace'));
    document.getElementById('keyEnter').addEventListener('click', () => sendKeysym(0xff0d, 'Enter'));
    document.getElementById('keyUp').addEventListener('click', () => sendKeysym(0xff55, 'PageUp'));
    document.getElementById('keyDown').addEventListener('click', () => sendKeysym(0xff56, 'PageDown'));
    document.getElementById('keyCtrlA').addEventListener('click', () => {
      if (!rfb) return;
      rfb.sendKey(0xffe3, 'ControlLeft', true);
      rfb.sendKey(0x0061, 'KeyA', true);
      rfb.sendKey(0x0061, 'KeyA', false);
      rfb.sendKey(0xffe3, 'ControlLeft', false);
    });

    fitBtn.addEventListener('click', () => {
      isScaled = !isScaled;
      if (rfb) rfb.scaleViewport = isScaled;
      fitBtn.textContent = isScaled ? 'Fit' : '1:1';
    });

    retryBtn.addEventListener('click', connect);
    reconnectBtn.addEventListener('click', connect);

    connect();
  </script>
</body>
</html>
"""


def _detect_novnc_web_dir() -> str | None:
    for candidate in ("/usr/share/novnc", "/usr/share/novnc/utils", "/opt/novnc"):
        path = Path(candidate)
        if (path / "vnc.html").exists():
            return str(path)
    return None


def _prepare_mobile_novnc_dir(novnc_dir: str) -> str:
    """Buat web root sementara berisi symlink aset noVNC + halaman mobile.html."""
    target = DATA_DIR / "novnc_web"
    target.mkdir(parents=True, exist_ok=True)
    src = Path(novnc_dir)
    for entry in src.iterdir():
        if entry.name == "mobile.html":
            continue
        link = target / entry.name
        if link.is_symlink() or link.exists():
            try:
                if link.is_symlink() or link.is_file():
                    link.unlink()
                else:
                    shutil.rmtree(link)
            except OSError:
                continue
        try:
            link.symlink_to(entry)
        except OSError:
            pass
    (target / "mobile.html").write_text(MOBILE_VNC_HTML, encoding="utf-8")
    return str(target)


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
            # >=520px agar tidak terkena batas lebar minimum Chromium di Linux (menghindari tampilan terpotong)
            screen_w, screen_h = 520, 920
            win_w, win_h = 520, 920
            vp_w, vp_h = 520, 920
            ua = MOBILE_USER_AGENT
        else:
            screen_w, screen_h = 1280, 800
            win_w, win_h = 1280, 780
            vp_w, vp_h = 1240, 740
            ua = USER_AGENT
        screen_res = f"{screen_w}x{screen_h}x24"

        use_mobile_page = VNC_MOBILE_MODE and (Path(novnc_dir) / "core" / "rfb.js").exists()
        web_root = _prepare_mobile_novnc_dir(novnc_dir) if use_mobile_page else novnc_dir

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

            # 2. Window manager ringan hanya pada mode desktop (mode mobile tanpa taskbar Workspace agar layar penuh)
            if not VNC_MOBILE_MODE and shutil.which("fluxbox"):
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

            # 4. websockify menyajikan noVNC (atau mobile.html dengan toolbar ketik/tempel)
            ws_listen = f"{ws_bind_host}:{VNC_PORT}"
            websockify = subprocess.Popen(
                [
                    "websockify",
                    "--web",
                    web_root,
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
            browser_args = [
                "--no-sandbox",
                "--disable-setuid-sandbox",
                "--disable-dev-shm-usage",
                "--disable-gpu",
                "--disable-blink-features=AutomationControlled",
                "--window-position=0,0",
                f"--window-size={win_w},{win_h}",
            ]
            context_kwargs: dict = {
                "user_data_dir": str(PROFILE_DIR),
                "headless": False,
                "viewport": {"width": vp_w, "height": vp_h},
                "user_agent": ua,
                "locale": "en-US",
                "env": env,
                "args": browser_args,
            }
            if VNC_MOBILE_MODE:
                context_kwargs["is_mobile"] = True
                context_kwargs["has_touch"] = True
                context_kwargs["device_scale_factor"] = 1
                browser_args.extend([
                    "--kiosk",
                    "--app=about:blank",
                ])
            else:
                browser_args.append("--start-maximized")

            self._context = await self._pw.chromium.launch_persistent_context(**context_kwargs)
            self._page = (
                self._context.pages[0] if self._context.pages else await self._context.new_page()
            )
            # Coba beranda instagram.com dulu (lebih jarang kena HTTP 4xx/429 dibanding /accounts/login/ langsung).
            # Jangan batalkan sesi VNC hanya karena status HTTP non-2xx agar admin tetap bisa cek/login manual.
            nav_targets = (
                ("https://www.instagram.com/", "domcontentloaded"),
                ("https://www.instagram.com/accounts/login/", "commit"),
            )
            nav_ok = False
            last_nav_err: Exception | None = None
            for target_url, wait_state in nav_targets:
                try:
                    await self._page.goto(target_url, wait_until=wait_state, timeout=45000)
                    nav_ok = True
                    break
                except Exception as exc:
                    last_nav_err = exc
                    logger.warning("Navigasi awal VNC ke %s gagal (%s), mencoba fallback...", target_url, exc)
                    await asyncio.sleep(1.5)
            if not nav_ok and last_nav_err is not None:
                logger.warning(
                    "Instagram mengembalikan error HTTP saat dibuka (%s). Sesi VNC tetap dibuka agar bisa dicek manual.",
                    last_nav_err,
                )

            # 6. Gunakan HTTPS Cloudflare Quick Tunnel otomatis jika cloudflared terpasang
            tunnel_url = None
            if has_cloudflared:
                cf_proc, tunnel_url = await asyncio.to_thread(_start_cloudflared_tunnel, VNC_PORT)
                if cf_proc is not None and tunnel_url:
                    self._procs.append(cf_proc)

            # Mode mobile memakai mobile.html (keyboard/paste bar + tombol Tab/Enter/Hapus)
            # Fallback ke vnc.html (memiliki tombol keyboard bawaan, bukan vnc_lite.html)
            if use_mobile_page:
                page_file = "mobile.html"
                query = "path=websockify"
            else:
                page_file = "vnc.html"
                query = "autoconnect=true&resize=scale&path=websockify"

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
