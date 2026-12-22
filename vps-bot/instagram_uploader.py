import asyncio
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
