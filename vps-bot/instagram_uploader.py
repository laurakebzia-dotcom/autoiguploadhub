import asyncio
import logging
import re
import shutil
from pathlib import Path

from playwright.async_api import (
    BrowserContext,
    Page,
    Playwright,
    TimeoutError as PlaywrightTimeoutError,
    async_playwright,
)

from config import (
    ERROR_SCREENSHOT_FILE,
    HEADLESS,
    LOGIN_SCREENSHOT_FILE,
    PROFILE_DIR,
    UPLOAD_MODE,
    USE_PERSISTENT_PROFILE,
    USER_AGENT,
)
from storage import load_cookies

logger = logging.getLogger("tikgram.instagram")

CREATE_NAME_RE = re.compile(
    r"^(post|create|new\s*post|create\s*post|buat|postingan|postingan\s*baru|buat\s*postingan|unggah|upload)$",
    re.IGNORECASE,
)

CHROMIUM_ARGS = [
    "--no-sandbox",
    "--disable-setuid-sandbox",
    "--disable-dev-shm-usage",
    "--disable-gpu",
    "--disable-blink-features=AutomationControlled",
    "--window-size=1480,900",
]


def has_saved_browser_profile() -> bool:
    """Cek apakah folder profil Chromium permanen sudah memiliki sesi tersimpan."""
    if not PROFILE_DIR.exists():
        return False
    markers = [
        PROFILE_DIR / "Default" / "Cookies",
        PROFILE_DIR / "Default" / "Network" / "Cookies",
        PROFILE_DIR / "Default" / "Preferences",
    ]
    return any(m.exists() for m in markers)


def clear_browser_profile() -> None:
    """Hapus folder profil Chromium permanen (untuk logout / ganti akun)."""
    if PROFILE_DIR.exists():
        shutil.rmtree(PROFILE_DIR, ignore_errors=True)
        logger.info("Profil browser Chromium dihapus: %s", PROFILE_DIR)


def _clear_stale_singleton_lock() -> None:
    """Bersihkan file lock sisa jika sebelumnya container/VPS restart mendadak."""
    for name in ("SingletonLock", "SingletonSocket", "SingletonCookie"):
        target = PROFILE_DIR / name
        if target.exists() or target.is_symlink():
            try:
                target.unlink()
            except OSError:
                pass


async def _dismiss_popups(page: Page, save_login_info: bool = False) -> None:
    """Tutup popup umum Instagram (Save Info, Notifications, Cookie banner, Reels OK)."""
    if save_login_info:
        for label in ("Save info", "Save Info", "Simpan info"):
            try:
                btn = page.get_by_role("button", name=label, exact=True).first
                if await btn.is_visible(timeout=1000):
                    await btn.click()
                    await page.wait_for_timeout(600)
                    break
            except Exception:
                continue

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
            if await btn.is_visible(timeout=900):
                await btn.click()
                await page.wait_for_timeout(400)
        except Exception:
            continue


async def _click_first_visible(page: Page, selectors: list[str], timeout_ms: int = 5000) -> bool:
    for selector in selectors:
        try:
            loc = page.locator(selector).first
            if await loc.is_visible(timeout=timeout_ms):
                await loc.click()
                return True
        except Exception:
            continue
    return False


async def _is_logged_in_page(page: Page) -> bool:
    """Return True jika halaman saat ini sudah login (bukan halaman login/2FA/challenge)."""
    url = (page.url or "").lower()
    if any(part in url for part in ("/accounts/login", "/challenge", "/two_factor", "/auth_platform")):
        return False
    try:
        if await page.locator('input[name="username"]').first.is_visible(timeout=1200):
            return False
    except Exception:
        pass
    try:
        if await page.locator('input[name="password"]').first.is_visible(timeout=800):
            return False
    except Exception:
        pass
    # Pastikan elemen navigasi Instagram sudah muncul
    for sel in (
        'svg[aria-label="Home"]',
        'svg[aria-label="Beranda"]',
        'svg[aria-label="Post"]',
        'svg[aria-label="New post"]',
        'svg[aria-label="Create"]',
        'a[href="/"]',
    ):
        try:
            if await page.locator(sel).first.is_visible(timeout=1200):
                return True
        except Exception:
            continue
    return False


async def _find_code_input(page: Page):
    selectors = [
        'input[name="verificationCode"]',
        'input[name="security_code"]',
        'input[autocomplete="one-time-code"]',
        'input[aria-label*="code" i]',
        'input[aria-label*="kode" i]',
        'input[placeholder*="code" i]',
        'input[placeholder*="kode" i]',
        'input[type="tel"]',
        'input[type="number"]',
    ]
    for sel in selectors:
        loc = page.locator(sel).first
        try:
            if await loc.is_visible(timeout=800):
                return loc
        except Exception:
            continue
    return None


async def _read_login_error_text(page: Page) -> str:
    selectors = [
        '[role="alert"]',
        '#slfErrorAlert',
        'p[data-testid="login-error-message"]',
    ]
    for sel in selectors:
        try:
            loc = page.locator(sel).first
            if await loc.is_visible(timeout=600):
                txt = (await loc.inner_text()).strip()
                if txt:
                    return txt[:250]
        except Exception:
            continue
    return ""


async def _save_login_screenshot(page: Page) -> Path | None:
    try:
        LOGIN_SCREENSHOT_FILE.parent.mkdir(parents=True, exist_ok=True)
        await page.screenshot(path=str(LOGIN_SCREENSHOT_FILE), full_page=False)
        return LOGIN_SCREENSHOT_FILE
    except Exception as exc:
        logger.warning("Gagal menyimpan screenshot login: %s", exc)
        return None


class BrowserLoginSession:
    """Sesi login interaktif Instagram langsung di Chromium Playwright (tersimpan di data/ig_profile)."""

    def __init__(self) -> None:
        self._pw: Playwright | None = None
        self._context: BrowserContext | None = None
        self._page: Page | None = None
        self.active = False

    async def start(self) -> tuple[str, str, Path | None]:
        PROFILE_DIR.mkdir(parents=True, exist_ok=True)
        _clear_stale_singleton_lock()

        self._pw = await async_playwright().start()
        self._context = await self._pw.chromium.launch_persistent_context(
            user_data_dir=str(PROFILE_DIR),
            headless=HEADLESS,
            viewport={"width": 1480, "height": 900},
            user_agent=USER_AGENT,
            locale="en-US",
            args=CHROMIUM_ARGS,
        )
        self._page = (
            self._context.pages[0] if self._context.pages else await self._context.new_page()
        )
        self._page.set_default_timeout(20000)
        self.active = True

        # Cek apakah profil permanen sudah login
        await self._page.goto("https://www.instagram.com/", wait_until="domcontentloaded", timeout=60000)
        await self._page.wait_for_timeout(4000)
        await _dismiss_popups(self._page)

        if await _is_logged_in_page(self._page):
            shot = await _save_login_screenshot(self._page)
            return (
                "logged_in",
                "Profil browser sudah dalam keadaan login! Sesi siap digunakan untuk /run.",
                shot,
            )

        # Buka halaman login Instagram
        await self._page.goto(
            "https://www.instagram.com/accounts/login/",
            wait_until="domcontentloaded",
            timeout=60000,
        )
        await self._page.wait_for_timeout(3500)
        await _dismiss_popups(self._page)

        shot = await _save_login_screenshot(self._page)
        return (
            "need_username",
            "Browser Chromium terbuka di halaman login Instagram.\nKirimkan Username / Email Instagram Anda sekarang.",
            shot,
        )

    async def enter_username(self, username: str) -> tuple[bool, str, Path | None]:
        if not self._page:
            return False, "Sesi login tidak aktif. Jalankan /login ulang.", None
        try:
            user_input = self._page.locator('input[name="username"]').first
            await user_input.wait_for(state="visible", timeout=10000)
            await user_input.click()
            await user_input.fill(username.strip())
            await self._page.wait_for_timeout(400)
            shot = await _save_login_screenshot(self._page)
            return (
                True,
                "Username terisi.\nSekarang kirimkan Password Instagram Anda.\n(Pesan password akan langsung dihapus dari chat setelah diterima dan tidak disimpan ke log.)",
                shot,
            )
        except Exception as exc:
            shot = await _save_login_screenshot(self._page)
            return False, f"Kolom username tidak ditemukan: {exc}", shot

    async def _evaluate_after_auth(self) -> tuple[str, str, Path | None]:
        assert self._page is not None
        page = self._page
        await _dismiss_popups(page, save_login_info=True)

        if await _is_logged_in_page(page):
            await page.wait_for_timeout(1500)
            shot = await _save_login_screenshot(page)
            return (
                "logged_in",
                "Login browser berhasil! Sesi tersimpan permanen di data/ig_profile/.\nSekarang Anda bisa langsung menjalankan /run.",
                shot,
            )

        code_input = await _find_code_input(page)
        if code_input is not None:
            shot = await _save_login_screenshot(page)
            return (
                "need_code",
                "Instagram meminta kode verifikasi / 2FA.\nKirimkan kode angka tersebut sekarang, atau ketik /cek jika sudah menyetujui di HP.",
                shot,
            )

        url = (page.url or "").lower()
        if any(k in url for k in ("/challenge", "/two_factor", "/auth_platform", "checkpoint")):
            shot = await _save_login_screenshot(page)
            return (
                "pending_challenge",
                "Instagram menampilkan layar verifikasi / konfirmasi keamanan.\nSelesaikan di aplikasi Instagram HP Anda, lalu ketik /cek untuk mengambil screenshot terbaru (atau kirim kode jika diminta).",
                shot,
            )

        err_text = await _read_login_error_text(page)
        shot = await _save_login_screenshot(page)
        if err_text:
            return (
                "error",
                f"Login belum berhasil: {err_text}\nKetik /login untuk mencoba ulang atau /cancel.",
                shot,
            )

        return (
            "pending_challenge",
            "Status login belum pasti. Cek screenshot di atas.\nJika diminta kode, kirim kodenya; jika disetujui di HP, ketik /cek; atau ketik /cancel untuk keluar.",
            shot,
        )

    async def submit_password(self, password: str) -> tuple[str, str, Path | None]:
        if not self._page:
            return "error", "Sesi login tidak aktif. Jalankan /login ulang.", None
        page = self._page
        try:
            pw_input = page.locator('input[name="password"]').first
            await pw_input.wait_for(state="visible", timeout=10000)
            await pw_input.click()
            await pw_input.fill(password)
            await page.wait_for_timeout(400)

            clicked = await _click_first_visible(
                page,
                [
                    'button[type="submit"]',
                    'div[role="button"]:text-is("Log in")',
                    'div[role="button"]:text-is("Masuk")',
                    'button:has-text("Log in")',
                    'button:has-text("Masuk")',
                ],
                timeout_ms=5000,
            )
            if not clicked:
                await pw_input.press("Enter")

            await page.wait_for_timeout(6000)
            return await self._evaluate_after_auth()
        except Exception as exc:
            shot = await _save_login_screenshot(page)
            return "error", f"Gagal mengisi password / menekan login: {exc}", shot

    async def submit_code(self, code: str) -> tuple[str, str, Path | None]:
        if not self._page:
            return "error", "Sesi login tidak aktif. Jalankan /login ulang.", None
        page = self._page
        try:
            code_input = await _find_code_input(page)
            if code_input is None:
                shot = await _save_login_screenshot(page)
                return (
                    "pending_challenge",
                    "Kolom kode tidak ditemukan saat ini. Lihat screenshot dan ketik /cek untuk memperbarui layar.",
                    shot,
                )
            await code_input.click()
            await code_input.fill(code.strip())
            await page.wait_for_timeout(400)

            clicked = await _click_first_visible(
                page,
                [
                    'button:has-text("Confirm")',
                    'button:has-text("Konfirmasi")',
                    'button:has-text("Continue")',
                    'button:has-text("Lanjutkan")',
                    'button:has-text("Submit")',
                    'button:has-text("Kirim")',
                    'button[type="submit"]',
                ],
                timeout_ms=4000,
            )
            if not clicked:
                await code_input.press("Enter")

            await page.wait_for_timeout(6000)
            return await self._evaluate_after_auth()
        except Exception as exc:
            shot = await _save_login_screenshot(page)
            return "error", f"Gagal mengirim kode verifikasi: {exc}", shot

    async def check_status(self) -> tuple[str, str, Path | None]:
        if not self._page:
            return "error", "Tidak ada sesi login aktif.", None
        await self._page.wait_for_timeout(1500)
        return await self._evaluate_after_auth()

    async def close(self) -> None:
        self.active = False
        try:
            if self._context:
                await self._context.close()
        except Exception:
            pass
        try:
            if self._pw:
                await self._pw.stop()
        except Exception:
            pass
        self._context = None
        self._page = None
        self._pw = None
        logger.info("Sesi login browser ditutup dengan aman.")


async def _is_upload_modal_open(page: Page) -> bool:
    """Cek apakah modal upload 'Create new post' sudah terbuka."""
    try:
        if await page.locator('input[type="file"]').count() > 0:
            return True
    except Exception:
        pass

    text_checks = [
        "Select from computer",
        "Pilih dari komputer",
        "Drag photos and videos here",
        "Seret foto dan video ke sini",
        "Create new post",
        "Buat postingan baru",
    ]
    for txt in text_checks:
        try:
            if await page.get_by_text(txt, exact=False).first.is_visible(timeout=500):
                return True
        except Exception:
            continue
    return False


async def _is_upload_ui_visible(page: Page) -> bool:
    """Cek apakah modal upload atau menu dropdown Post sudah muncul setelah klik tombol sidebar."""
    if await _is_upload_modal_open(page):
        return True
    menu_checks = [
        'div[role="menuitem"]:has-text("Post")',
        'div[role="menuitem"]:has-text("Postingan")',
        'div[role="menu"] span:text-is("Post")',
        'div[role="menu"] span:text-is("Postingan")',
    ]
    for sel in menu_checks:
        try:
            if await page.locator(sel).first.is_visible(timeout=400):
                return True
        except Exception:
            continue
    return False


async def _dump_nav_labels(page: Page) -> str:
    """Ambil daftar aria-label, title SVG, dan teks di sidebar kiri untuk diagnostik."""
    try:
        labels = await page.evaluate(
            """() => {
                const items = [];
                const seen = new Set();
                const els = document.querySelectorAll('a, button, div[role="button"], svg[aria-label]');
                for (const el of els) {
                    const rect = el.getBoundingClientRect();
                    if (rect.width === 0 || rect.height === 0 || rect.left > 280) continue;
                    const aria = el.getAttribute('aria-label') || '';
                    const svg = el.querySelector('svg[aria-label]');
                    const svgAria = svg ? (svg.getAttribute('aria-label') || '') : '';
                    const title = el.querySelector('svg title');
                    const titleText = title ? (title.textContent || '').trim() : '';
                    const txt = (el.innerText || '').trim().replace(/\\s+/g, ' ').slice(0, 30);
                    const label = [aria, svgAria, titleText, txt].filter(Boolean).join(' / ');
                    if (label && !seen.has(label)) {
                        seen.add(label);
                        items.push(label);
                    }
                }
                return items.slice(0, 20);
            }"""
        )
        return ", ".join(labels) if labels else "(kosong)"
    except Exception:
        return "(gagal membaca sidebar)"


async def _open_create_dialog(page: Page) -> None:
    """Cari dan klik tombol Post / Create / New post pada berbagai variasi UI Instagram Web."""
    if await _is_upload_ui_visible(page):
        return

    explicit_selectors = [
        'a:has(svg[aria-label="Post"])',
        'div[role="button"]:has(svg[aria-label="Post"])',
        'svg[aria-label="Post"]',
        'a:has(svg[aria-label="Postingan"])',
        'svg[aria-label="Postingan"]',
        'svg[aria-label="New post"]',
        'svg[aria-label="New Post"]',
        'svg[aria-label="Create"]',
        'svg[aria-label="Create post"]',
        'svg[aria-label="Postingan baru"]',
        'svg[aria-label="Buat"]',
        'svg[aria-label="Buat postingan"]',
        'a:has(svg[aria-label="New post"])',
        'a:has(svg[aria-label="Create"])',
        'a:has(svg[aria-label="Postingan baru"])',
        'a:has(svg[aria-label="Buat"])',
        'div[role="button"]:has(svg[aria-label="New post"])',
        'div[role="button"]:has(svg[aria-label="Create"])',
        'div[role="button"]:has(svg[aria-label="Postingan baru"])',
        'div[role="button"]:has(svg[aria-label="Buat"])',
        '[aria-label="Post"]',
        '[aria-label="New post"]',
        '[aria-label="Create"]',
        '[aria-label="Postingan baru"]',
        '[aria-label="Buat"]',
        'span:text-is("Post")',
        'span:text-is("Create")',
        'span:text-is("Buat")',
        'span:text-is("New post")',
        'span:text-is("Postingan baru")',
    ]

    for selector in explicit_selectors:
        try:
            loc = page.locator(selector).first
            if await loc.is_visible(timeout=1000):
                await loc.click()
                await page.wait_for_timeout(1800)
                if await _is_upload_ui_visible(page):
                    logger.info("Tombol Create/Post ditemukan lewat selector: %s", selector)
                    return
        except Exception:
            continue

    for role in ("link", "button"):
        try:
            loc = page.get_by_role(role, name=CREATE_NAME_RE).first
            if await loc.is_visible(timeout=1200):
                await loc.click()
                await page.wait_for_timeout(1800)
                if await _is_upload_ui_visible(page):
                    logger.info("Tombol Create/Post ditemukan lewat role=%s", role)
                    return
        except Exception:
            continue

    try:
        clicked_title = await page.evaluate(
            """() => {
                const titles = Array.from(document.querySelectorAll('svg title'));
                for (const t of titles) {
                    const txt = (t.textContent || '').trim().toLowerCase();
                    if (['post', 'create', 'new post', 'create post', 'buat', 'postingan baru'].includes(txt)) {
                        const target = t.closest('a, button, div[role="button"], span');
                        if (target) {
                            target.click();
                            return txt;
                        }
                    }
                }
                return null;
            }"""
        )
        if clicked_title:
            await page.wait_for_timeout(1800)
            if await _is_upload_ui_visible(page):
                logger.info("Tombol Create/Post ditemukan lewat SVG title: %s", clicked_title)
                return
    except Exception:
        pass

    try:
        coords = await page.evaluate(
            """() => {
                const clickables = Array.from(document.querySelectorAll('a, button, div[role="button"]'))
                    .map((el) => ({ el, rect: el.getBoundingClientRect() }))
                    .filter(({ rect }) => rect.width >= 20 && rect.height >= 20 && rect.left < 240 && rect.top > 80);

                const avatarItem = clickables.find(({ el, rect }) =>
                    rect.top > 220 && rect.top < 620 && el.querySelector('img')
                );
                if (!avatarItem) return null;

                const candidates = clickables
                    .filter(({ rect }) => rect.top > avatarItem.rect.bottom + 10 && rect.top < window.innerHeight - 90)
                    .sort((a, b) => a.rect.top - b.rect.top);

                if (!candidates.length) return null;
                const target = candidates[0].rect;
                return { x: target.left + target.width / 2, y: target.top + target.height / 2 };
            }"""
        )
        if coords:
            logger.info("Mencoba klik ikon Create pada posisi rail kiri Creator (%.0f, %.0f)", coords["x"], coords["y"])
            await page.mouse.click(coords["x"], coords["y"])
            await page.wait_for_timeout(2500)
            if await _is_upload_ui_visible(page):
                logger.info("Tombol Create berhasil dibuka lewat fallback posisi Creator rail.")
                return
    except Exception as exc:
        logger.warning("Fallback posisi Creator rail gagal: %s", exc)

    discovered = await _dump_nav_labels(page)
    raise RuntimeError(
        f"Tombol 'Create / New post' tidak ditemukan di halaman Instagram. "
        f"Label sidebar terdeteksi: {discovered[:450]}"
    )


async def _assert_logged_in(page: Page) -> None:
    if "/accounts/login" in page.url or "/challenge" in page.url or "/two_factor" in page.url:
        raise RuntimeError(
            "Sesi Instagram belum login atau terkena checkpoint. Gunakan /login (browser) atau /setcookies di Telegram."
        )
    login_input = page.locator('input[name="username"]').first
    try:
        if await login_input.is_visible(timeout=2000):
            raise RuntimeError(
                "Instagram meminta login ulang. Jalankan /login di Telegram atau perbarui cookies melalui /setcookies."
            )
    except PlaywrightTimeoutError:
        pass


async def _save_error_screenshot(page: Page) -> None:
    try:
        await page.screenshot(path=str(ERROR_SCREENSHOT_FILE), full_page=False)
        logger.info("Screenshot error disimpan di %s", ERROR_SCREENSHOT_FILE)
    except Exception as exc:
        logger.warning("Gagal menyimpan screenshot error: %s", exc)


async def _attach_video_file(page: Page, video_path: Path) -> None:
    """Masukkan file video MP4 ke input[type=file] atau lewat tombol Select from computer."""
    file_input = page.locator('input[type="file"]').first
    try:
        await file_input.wait_for(state="attached", timeout=8000)
        await file_input.set_input_files(str(video_path))
        logger.info("File video dikirim langsung ke input[type=file].")
        return
    except Exception:
        pass

    for label in ("Select from computer", "Pilih dari komputer", "Select From Computer"):
        try:
            btn = page.get_by_role("button", name=label).first
            if await btn.is_visible(timeout=3000):
                async with page.expect_file_chooser(timeout=10000) as fc_info:
                    await btn.click()
                chooser = await fc_info.value
                await chooser.set_files(str(video_path))
                logger.info("File video dikirim lewat file chooser (%s).", label)
                return
        except Exception:
            continue

    raise RuntimeError("Kolom upload file video tidak muncul setelah membuka dialog Create.")


async def upload_video_to_instagram(video_path: Path, caption: str) -> None:
    """Upload 1 file video ke Instagram memakai profil browser Chromium permanen (atau fallback cookies)."""
    if not video_path.exists():
        raise FileNotFoundError(f"Video tidak ditemukan: {video_path}")

    cookies = load_cookies()
    use_profile = USE_PERSISTENT_PROFILE
    if not use_profile and not cookies:
        raise RuntimeError(
            "Belum ada sesi Instagram. Jalankan /login (browser langsung) atau /setcookies di Telegram."
        )

    logger.info(
        "Membuka Chromium Playwright (%s) untuk upload %s ...",
        "profil permanen" if use_profile else "cookies",
        video_path.name,
    )

    async with async_playwright() as p:
        browser = None
        if use_profile:
            PROFILE_DIR.mkdir(parents=True, exist_ok=True)
            _clear_stale_singleton_lock()
            context = await p.chromium.launch_persistent_context(
                user_data_dir=str(PROFILE_DIR),
                headless=HEADLESS,
                viewport={"width": 1480, "height": 900},
                user_agent=USER_AGENT,
                locale="en-US",
                args=CHROMIUM_ARGS,
            )
            page = context.pages[0] if context.pages else await context.new_page()
            # Jika profil baru belum punya sesi tetapi cookies tersedia, muat cookies ke konteks
            if not has_saved_browser_profile() and cookies:
                await context.add_cookies(cookies)
        else:
            browser = await p.chromium.launch(headless=HEADLESS, args=CHROMIUM_ARGS)
            context = await browser.new_context(
                viewport={"width": 1480, "height": 900},
                user_agent=USER_AGENT,
                locale="en-US",
            )
            await context.add_cookies(cookies)
            page = await context.new_page()

        try:
            page.set_default_timeout(20000)
            await page.goto("https://www.instagram.com/", wait_until="domcontentloaded", timeout=60000)
            await page.wait_for_timeout(4500)

            # Fallback otomatis: jika profil permanen belum login namun ig_cookies.json tersedia
            if use_profile and cookies and not await _is_logged_in_page(page):
                logger.info("Profil browser belum login, mencoba fallback ig_cookies.json ...")
                await context.add_cookies(cookies)
                await page.goto("https://www.instagram.com/", wait_until="domcontentloaded", timeout=60000)
                await page.wait_for_timeout(4000)

            await _assert_logged_in(page)
            await _dismiss_popups(page)

            # 1. Buka dialog Create / Post
            await _open_create_dialog(page)
            await page.wait_for_timeout(1500)

            if not await _is_upload_modal_open(page):
                await _click_first_visible(
                    page,
                    [
                        'div[role="menuitem"]:has-text("Post")',
                        'div[role="menuitem"]:has-text("Postingan")',
                        'div[role="menu"] span:text-is("Post")',
                        'div[role="menu"] span:text-is("Postingan")',
                    ],
                    timeout_ms=3000,
                )
                await page.wait_for_timeout(2000)

            # 2. Attach file video MP4
            await _attach_video_file(page, video_path)
            await page.wait_for_timeout(4500)
            await _dismiss_popups(page)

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
            next_selectors = [
                'div[role="dialog"] button:has-text("Next")',
                'div[role="dialog"] div[role="button"]:text-is("Next")',
                'div[role="dialog"] button:has-text("Selanjutnya")',
                'div[role="dialog"] div[role="button"]:text-is("Selanjutnya")',
                'div[role="button"]:text-is("Next")',
                'button:has-text("Next")',
                'div[role="button"]:text-is("Selanjutnya")',
                'button:has-text("Selanjutnya")',
            ]
            next_1 = await _click_first_visible(page, next_selectors, timeout_ms=10000)
            if not next_1:
                raise RuntimeError("Tombol 'Next' tahap crop tidak ditemukan.")
            await page.wait_for_timeout(2500)

            # 4. Klik Next kedua (Filter / Cover / Edit)
            next_2 = await _click_first_visible(page, next_selectors, timeout_ms=10000)
            if not next_2:
                raise RuntimeError("Tombol 'Next' tahap edit tidak ditemukan.")
            await page.wait_for_timeout(2500)

            # 5. Isi caption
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
                    'div[role="button"]:text-is("Share")',
                    'button:has-text("Share")',
                    'div[role="button"]:text-is("Bagikan")',
                    'button:has-text("Bagikan")',
                ],
                timeout_ms=10000,
            )
            if not shared:
                raise RuntimeError("Tombol 'Share / Bagikan' tidak ditemukan.")

            logger.info("Menunggu konfirmasi upload selesai dari Instagram ...")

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
            await _save_error_screenshot(page)
            raise
        finally:
            await context.close()
            if browser is not None:
                await browser.close()
