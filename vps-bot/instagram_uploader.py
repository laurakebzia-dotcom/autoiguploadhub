import asyncio
import logging
import re
from pathlib import Path

from playwright.async_api import Page, TimeoutError as PlaywrightTimeoutError, async_playwright

from config import ERROR_SCREENSHOT_FILE, HEADLESS, UPLOAD_MODE, USER_AGENT
from storage import load_cookies

logger = logging.getLogger("tikgram.instagram")

CREATE_NAME_RE = re.compile(
    r"^(post|create|new\s*post|create\s*post|buat|postingan|postingan\s*baru|buat\s*postingan|unggah|upload)$",
    re.IGNORECASE,
)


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
    """Cari dan klik tombol Create / New post pada berbagai variasi UI Instagram Web (termasuk UI 2026 Creator)."""
    if await _is_upload_ui_visible(page):
        return

    # 1. Selector eksplisit (prioritaskan 'Post' dari UI Instagram Creator 2026)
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

    # 2. Role-based accessible name regex
    for role in ("link", "button"):
        try:
            loc = page.get_by_role(role, name=CREATE_NAME_RE).first
            if await loc.is_visible(timeout=1200):
                await loc.click()
                await page.wait_for_timeout(1200)
                if await _is_upload_ui_visible(page):
                    logger.info("Tombol Create ditemukan lewat role=%s", role)
                    return
        except Exception:
            continue

    # 3. SVG <title> match di sidebar kiri
    try:
        clicked_title = await page.evaluate(
            """() => {
                const titles = Array.from(document.querySelectorAll('svg title'));
                for (const t of titles) {
                    const txt = (t.textContent || '').trim().toLowerCase();
                    if (['create', 'new post', 'create post', 'buat', 'postingan baru'].includes(txt)) {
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
            await page.wait_for_timeout(1200)
            if await _is_upload_ui_visible(page):
                logger.info("Tombol Create ditemukan lewat SVG title: %s", clicked_title)
                return
    except Exception:
        pass

    # 4. Fallback struktur UI Instagram 2026 Creator (ikon tepat di bawah avatar profil pada rail kiri)
    try:
        coords = await page.evaluate(
            """() => {
                const clickables = Array.from(document.querySelectorAll('a, button, div[role="button"]'))
                    .map((el) => ({ el, rect: el.getBoundingClientRect() }))
                    .filter(({ rect }) => rect.width >= 20 && rect.height >= 20 && rect.left < 240 && rect.top > 80);

                // Cari posisi Y avatar profil (biasanya berisi img di area tengah rail kiri)
                const avatarItem = clickables.find(({ el, rect }) =>
                    rect.top > 220 && rect.top < 620 && el.querySelector('img')
                );
                if (!avatarItem) return null;

                // Cari tombol ikon pertama DI BAWAH avatar profil (dengan jarak >= 35px, bukan hamburger menu paling bawah)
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

    # Fallback: klik tombol "Select from computer" / "Pilih dari komputer"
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
                "--window-size=1480,900",
            ],
        )

        # Viewport 1480px agar sidebar kiri Instagram melebar & menampilkan label teks "Create"
        context = await browser.new_context(
            viewport={"width": 1480, "height": 900},
            user_agent=USER_AGENT,
            locale="en-US",
        )

        try:
            await context.add_cookies(cookies)
            page = await context.new_page()
            page.set_default_timeout(20000)

            await page.goto("https://www.instagram.com/", wait_until="domcontentloaded", timeout=60000)
            await page.wait_for_timeout(4500)
            await _assert_logged_in(page)
            await _dismiss_popups(page)

            # 1. Buka dialog Create / Post
            await _open_create_dialog(page)
            await page.wait_for_timeout(1500)

            # Jika yang terbuka baru menu dropdown (bukan modal upload), klik menuitem Post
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

            # Tutup popup "Video posts are now shared as reels"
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
            if "page" in locals():
                await _save_error_screenshot(page)
            raise
        finally:
            await context.close()
            await browser.close()
