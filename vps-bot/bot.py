import asyncio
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
    TIKTOK_PROFILE_URLS,
    setup_logging,
)
from downloader import PipelineStore
from instagram_uploader import (
    BrowserLoginSession,
    clear_browser_profile,
    has_saved_browser_profile,
    upload_video_to_instagram,
)
from main import run_pipeline_once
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
from tiktok_service import (
    apply_watermark,
    download_single_video,
    scan_profile_videos,
    validate_tiktok_profile_url,
)
from uploader import resolve_upload_backend
from vnc_manager import VncBrowserSession

logger = setup_logging()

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

pending_input: dict[int, str] = {}
login_session: BrowserLoginSession | None = None
login_owner_id: int | None = None
login_timeout_task: asyncio.Task[None] | None = None
LOGIN_IDLE_TIMEOUT = 300
vnc_session: VncBrowserSession | None = None
vnc_timeout_task: asyncio.Task[None] | None = None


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
        "Akses ditolak.\n"
        f"ID Telegram kamu: <code>{uid}</code>\n"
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
                InlineKeyboardButton("Buka VNC Browser", callback_data="act_vnc"),
                InlineKeyboardButton("Tutup VNC", callback_data="act_stopvnc"),
            ],
            [
                InlineKeyboardButton("Login Browser", callback_data="act_login"),
                InlineKeyboardButton("Input Cookies", callback_data="act_cookies"),
            ],
            [
                InlineKeyboardButton("Link TikTok", callback_data="act_profile"),
                InlineKeyboardButton("Scan Video", callback_data="act_scan"),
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
                InlineKeyboardButton("Ubah Caption", callback_data="act_caption"),
                InlineKeyboardButton("Watermark", callback_data="act_watermark"),
            ],
            [
                InlineKeyboardButton("Pipeline 3 Akun", callback_data="act_pipeline"),
                InlineKeyboardButton("Status SQLite", callback_data="act_pstatus"),
            ],
            [
                InlineKeyboardButton("Cek Layar Login", callback_data="act_cek"),
                InlineKeyboardButton("Log Aktivitas", callback_data="act_logs"),
            ],
        ]
    )


def format_report_text() -> str:
    state = load_state()
    disk = get_disk_summary()
    cookies_ready = "Tersedia" if COOKIES_FILE.exists() else "Belum diatur"
    profile_ready = "Tersedia" if has_saved_browser_profile() else "Belum login"
    vnc_label = "Aktif" if (vnc_session is not None and vnc_session.active) else "Mati"
    status_label = "Berjalan" if runtime_info["running"] else "Berhenti"
    uploaded_count = len(state.get("uploaded_ids", []))
    total_scan = int(state.get("last_scan_total", 0))
    remaining = max(0, total_scan - uploaded_count)

    wm_enabled = bool(state.get("watermark_enabled", True))
    wm_text = str(state.get("watermark_text", "tele@cari_pcr_online") or "").strip()
    wm_pct = int(round(float(state.get("watermark_opacity", 0.30)) * 100))
    wm_label = f"{html.escape(wm_text)} ({wm_pct}%)" if (wm_enabled and wm_text) else "Nonaktif"

    return (
        "<b>Report TikGram VPS Bot</b>\n"
        f"Status: <b>{status_label}</b> ({html.escape(str(runtime_info['phase']))})\n"
        f"Profil Browser: {profile_ready}\n"
        f"VNC Browser: {vnc_label}\n"
        f"Cookies IG (cadangan): {cookies_ready}\n"
        f"Profile TikTok: {html.escape(str(state.get('tiktok_profile_url') or '-'))}\n"
        f"Caption: <code>{html.escape(str(state.get('caption')))}</code>\n"
        f"Watermark: <code>{wm_label}</code>\n"
        f"Jeda Upload: {state.get('delay_seconds')} detik\n\n"
        f"Total Video (Scan terakhir): <b>{total_scan}</b>\n"
        f"Sudah Terupload: <b>{uploaded_count}</b>\n"
        f"Sisa Antrian: <b>{remaining}</b>\n"
        f"Sukses (total): {state.get('total_success', 0)} | Gagal (total): {state.get('total_failed', 0)}\n"
        f"Sesi Ini: +{runtime_info['session_success']} sukses / {runtime_info['session_failed']} gagal\n\n"
        f"Sisa Disk VPS: <b>{disk['free_gb']} GB</b> / {disk['total_gb']} GB\n"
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


async def send_login_screenshot(
    app: Application, chat_id: int, shot_path: Path | None, caption: str
) -> None:
    if shot_path and shot_path.exists():
        try:
            with shot_path.open("rb") as photo:
                await app.bot.send_photo(chat_id=chat_id, photo=photo, caption=caption[:950])
            return
        except Exception as exc:
            logger.warning("Gagal kirim screenshot login: %s", exc)
    await send_status_message(app, chat_id, html.escape(caption))


async def close_login_session() -> None:
    global login_session, login_owner_id, login_timeout_task
    if login_timeout_task and not login_timeout_task.done():
        login_timeout_task.cancel()
    login_timeout_task = None
    if login_owner_id is not None:
        mode = pending_input.get(login_owner_id)
        if mode in ("login_username", "login_password", "login_code"):
            pending_input.pop(login_owner_id, None)
    session = login_session
    login_session = None
    login_owner_id = None
    if session is not None:
        await session.close()


async def _schedule_login_timeout(app: Application, chat_id: int) -> None:
    global login_timeout_task
    if login_timeout_task and not login_timeout_task.done():
        login_timeout_task.cancel()

    async def _worker() -> None:
        try:
            await asyncio.sleep(LOGIN_IDLE_TIMEOUT)
            if login_session is not None:
                await close_login_session()
                await send_status_message(
                    app,
                    chat_id,
                    "Sesi /login ditutup otomatis setelah 5 menit tidak aktif untuk menghemat RAM VPS.",
                )
        except asyncio.CancelledError:
            pass

    login_timeout_task = asyncio.create_task(_worker())


async def close_vnc_session() -> bool:
    global vnc_session, vnc_timeout_task
    if vnc_timeout_task and not vnc_timeout_task.done():
        vnc_timeout_task.cancel()
    vnc_timeout_task = None
    session = vnc_session
    vnc_session = None
    if session is None:
        return False
    await session.stop()
    return True


async def _schedule_vnc_timeout(app: Application, chat_id: int, seconds: int) -> None:
    global vnc_timeout_task
    if vnc_timeout_task and not vnc_timeout_task.done():
        vnc_timeout_task.cancel()

    async def _worker() -> None:
        try:
            await asyncio.sleep(seconds)
            if vnc_session is not None:
                await close_vnc_session()
                await send_status_message(
                    app,
                    chat_id,
                    "Sesi VNC ditutup otomatis setelah batas waktu habis untuk menjaga RAM dan keamanan VPS. Profil login sudah tersimpan.",
                )
        except asyncio.CancelledError:
            pass

    vnc_timeout_task = asyncio.create_task(_worker())


async def run_automation_loop(app: Application, chat_id: int) -> None:
    state = load_state()
    profile_url = state.get("tiktok_profile_url", "").strip()
    caption = state.get("caption", "#fyp #viral #hijab").strip() or "#fyp #viral #hijab"
    wm_enabled = bool(state.get("watermark_enabled", True))
    wm_text = str(state.get("watermark_text", "tele@cari_pcr_online") or "").strip()
    wm_opacity = float(state.get("watermark_opacity", 0.30))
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
            f"Memindai profile TikTok:\n<code>{html.escape(profile_url)}</code>\nMohon tunggu...",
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
            f"Ditemukan <b>{len(videos)}</b> video total.\n"
            f"Akan memproses <b>{len(queue)}</b> video (1 per siklus → upload IG → hapus file).\n"
            f"Caption: <code>{html.escape(caption)}</code>",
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

                    if wm_enabled and wm_text:
                        runtime_info["phase"] = f"watermark ({idx}/{len(queue)})"
                        video_path, size_mb = await asyncio.to_thread(
                            apply_watermark, video_path, wm_text, wm_opacity
                        )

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
                        f"[{idx}/{len(queue)}] Upload berhasil\n"
                        f"ID TikTok: <code>{html.escape(str(vid_id))}</code> ({size_mb} MB)\n"
                        f"File temp dihapus: {'Ya' if deleted else 'Tidak'}\n"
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
                    f"[{idx}/{len(queue)}] Gagal upload ID <code>{html.escape(str(vid_id))}</code>\n"
                    f"Error: <code>{html.escape(last_error[:300])}</code>",
                )
                await send_error_screenshot_if_any(app, chat_id, f"Error screenshot video {vid_id}")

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
            "<b>Siklus Loop Selesai</b>\n"
            f"Sukses sesi ini: <b>{runtime_info['session_success']}</b>\n"
            f"Gagal sesi ini: <b>{runtime_info['session_failed']}</b>\n"
            "Folder penyimpanan sementara sudah dibersihkan.",
        )
    except Exception as exc:
        logger.exception("Kesalahan fatal pada worker loop: %s", exc)
        await send_status_message(
            app,
            chat_id,
            f"Terjadi error pada loop utama:\n<code>{html.escape(str(exc)[:400])}</code>\n"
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
        "<b>TikGram VPS Bot</b>\n"
        "Alur otomatis: Scan TikTok → Download 1 video → Upload IG (Playwright + Cookies) → Hapus video → Loop.\n\n"
        "Pilih tombol di bawah atau ketik perintah:\n"
        "/vnc · /stopvnc · /pipeline · /pstatus · /login · /cek · /logout · /setcookies · /setprofile · /setcaption · /setwatermark · /setdelay · /scan · /run · /stop · /report · /logs · /errors · /reset",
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
        "Kirimkan cookies Instagram sekarang:\n"
        "• Paste teks <b>JSON</b> (Cookie-Editor / EditThisCookie), atau\n"
        "• Upload file <code>.json</code> / <code>.txt</code> (format Netscape).\n"
        "Ketik /cancel untuk membatalkan."
    )


async def cmd_login(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
    global login_session, login_owner_id
    if not is_authorized(update):
        await reject_unauthorized(update)
        return
    chat_id = update.effective_chat.id
    uid = update.effective_user.id

    if runtime_info["running"]:
        await context.bot.send_message(
            chat_id,
            "Bot upload sedang berjalan. Jalankan /stop dulu sebelum membuka sesi /login.",
        )
        return
    if vnc_session is not None:
        await context.bot.send_message(
            chat_id,
            "Sesi VNC browser masih aktif. Jalankan /stopvnc dulu sebelum memakai /login.",
        )
        return

    await close_login_session()
    await context.bot.send_message(
        chat_id,
        "Membuka browser Chromium di VPS untuk login Instagram... Mohon tunggu beberapa detik.",
    )

    session = BrowserLoginSession()
    try:
        state, msg, shot = await session.start()
    except Exception as exc:
        await session.close()
        logger.error("Gagal membuka browser login: %s", exc)
        await context.bot.send_message(chat_id, f"Gagal membuka browser login: {exc}")
        return

    if state == "logged_in":
        await send_login_screenshot(context.application, chat_id, shot, msg)
        await session.close()
        return

    login_session = session
    login_owner_id = uid
    pending_input[uid] = "login_username"
    await _schedule_login_timeout(context.application, chat_id)
    await send_login_screenshot(context.application, chat_id, shot, msg)


async def cmd_cek(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
    if not is_authorized(update):
        await reject_unauthorized(update)
        return
    chat_id = update.effective_chat.id
    if login_session is None:
        await context.bot.send_message(
            chat_id,
            "Tidak ada sesi /login aktif. Gunakan /login untuk membuka browser Instagram.",
        )
        return

    state, msg, shot = await login_session.check_status()
    await send_login_screenshot(context.application, chat_id, shot, msg)
    if state == "logged_in":
        await close_login_session()
    elif state == "need_code" and update.effective_user:
        pending_input[update.effective_user.id] = "login_code"
        await _schedule_login_timeout(context.application, chat_id)
    else:
        await _schedule_login_timeout(context.application, chat_id)


async def cmd_logout(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
    if not is_authorized(update):
        await reject_unauthorized(update)
        return
    if runtime_info["running"]:
        await update.message.reply_text("Hentikan loop (/stop) dulu sebelum menghapus profil browser.")
        return
    if context.args and context.args[0].lower() == "confirm":
        await close_login_session()
        clear_browser_profile()
        await update.message.reply_html(
            "Profil browser <code>data/ig_profile/</code> berhasil dihapus. Gunakan /login untuk login ulang."
        )
        return
    await update.message.reply_html(
        "Untuk menghapus sesi login browser Chromium tersimpan, ketik:\n<code>/logout confirm</code>"
    )


async def cmd_vnc(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
    global vnc_session
    if not is_authorized(update):
        await reject_unauthorized(update)
        return
    chat_id = update.effective_chat.id

    if runtime_info["running"]:
        await context.bot.send_message(
            chat_id,
            "Bot upload sedang berjalan. Jalankan /stop dulu sebelum membuka VNC browser.",
        )
        return

    if vnc_session is not None and vnc_session.active:
        minutes = max(1, vnc_session.timeout_seconds // 60)
        await context.bot.send_message(
            chat_id,
            "<b>VNC Browser sudah aktif!</b>\n"
            f"Link: {html.escape(vnc_session.url)}\n"
            f"Password sementara: <code>{html.escape(vnc_session.password)}</code>\n\n"
            f"Setelah selesai login Instagram, kirim <b>/stopvnc</b> (atau otomatis tutup dalam {minutes} menit).",
            parse_mode="HTML",
        )
        return

    await close_login_session()
    await context.bot.send_message(
        chat_id,
        "Menyiapkan browser Chromium VNC di VPS... Mohon tunggu sekitar 5 detik.",
    )

    session = VncBrowserSession()
    try:
        url, password = await session.start()
    except Exception as exc:
        await session.stop()
        logger.error("Gagal membuka VNC browser: %s", exc)
        await context.bot.send_message(
            chat_id,
            f"Gagal membuka VNC browser:\n<code>{html.escape(str(exc)[:450])}</code>",
            parse_mode="HTML",
        )
        return

    vnc_session = session
    minutes = max(1, session.timeout_seconds // 60)
    await _schedule_vnc_timeout(context.application, chat_id, session.timeout_seconds)
    await context.bot.send_message(
        chat_id,
        "<b>VNC Browser Siap Digunakan!</b>\n"
        f"Buka link ini di browser HP/laptop Anda:\n{html.escape(url)}\n\n"
        f"Password VNC sementara: <code>{html.escape(password)}</code>\n\n"
        "<b>Langkah:</b>\n"
        "1. Salin link di atas, buka di <b>Chrome</b>, lalu masukkan password.\n"
        "2. Tap kolom di layar Instagram, lalu ketik/tempel username, password, atau kode 2FA lewat <b>kotak input di bagian bawah</b> dan tap <b>Kirim</b> (tersedia tombol Tab, Hapus, Enter).\n"
        "3. Setelah beranda Instagram tampil, kirim <b>/stopvnc</b> agar sesi tersimpan permanen di <code>data/ig_profile/</code> dan siap dipakai <b>/run</b>.\n\n"
        f"<i>Otomatis ditutup dalam {minutes} menit untuk menjaga RAM dan keamanan VPS.</i>",
        parse_mode="HTML",
    )


async def cmd_stopvnc(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
    if not is_authorized(update):
        await reject_unauthorized(update)
        return
    chat_id = update.effective_chat.id
    closed = await close_vnc_session()
    if closed:
        await context.bot.send_message(
            chat_id,
            "VNC browser ditutup dan sesi login tersimpan di <code>data/ig_profile/</code>.\nSekarang Anda bisa menjalankan <b>/run</b>.",
            parse_mode="HTML",
        )
    else:
        await context.bot.send_message(chat_id, "VNC browser saat ini tidak sedang aktif.")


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
        await update.message.reply_html(f"Link tidak valid: {html.escape(result)}")
        return
    update_state(tiktok_profile_url=result)
    await update.message.reply_html(
        f"Link profile TikTok disimpan: <code>{html.escape(result)}</code> (@{html.escape(username)})"
    )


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
    await update.message.reply_html(f"Caption diperbarui:\n<code>{html.escape(caption)}</code>")


async def cmd_setwatermark(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
    if not is_authorized(update):
        await reject_unauthorized(update)
        return
    if not context.args:
        pending_input[update.effective_user.id] = "watermark"
        await update.message.reply_html(
            "Kirim teks watermark tengah video (contoh: <code>tele@cari_pcr_online</code>), atau ketik <code>off</code> untuk mematikan."
        )
        return
    raw = " ".join(context.args).strip()
    if raw.lower() in ("off", "none", "nonaktif"):
        update_state(watermark_enabled=False)
        await update.message.reply_html("Watermark video dinonaktifkan.")
    else:
        update_state(watermark_enabled=True, watermark_text=raw[:80])
        await update.message.reply_html(
            f"Watermark tengah diperbarui: <code>{html.escape(raw[:80])}</code> (30% transparan)."
        )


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
            f"<b>Hasil Scan TikTok</b>\n"
            f"Total Video: <b>{len(videos)}</b>\n"
            f"Sudah Terupload: <b>{len(videos) - remaining}</b>\n"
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
    if login_session is not None:
        await context.bot.send_message(
            chat_id,
            "Sesi /login browser masih terbuka. Selesaikan login atau ketik /cancel dulu sebelum menjalankan /run.",
        )
        return
    if vnc_session is not None:
        await context.bot.send_message(
            chat_id,
            "Sesi VNC browser masih aktif. Kirim /stopvnc dulu agar profil data/ig_profile/ tersimpan dan bisa dipakai /run.",
        )
        return
    if not has_saved_browser_profile() and not COOKIES_FILE.exists():
        await context.bot.send_message(
            chat_id,
            "Belum ada sesi Instagram. Jalankan /login (browser langsung) atau /setcookies dulu.",
        )
        return
    state = load_state()
    if not state.get("tiktok_profile_url"):
        await context.bot.send_message(chat_id, "Link profile TikTok belum diatur. Kirim lewat /setprofile.")
        return

    stop_event.clear()
    worker_task = asyncio.create_task(run_automation_loop(context.application, chat_id))
    await context.bot.send_message(chat_id, "Loop otomatis dimulai. Gunakan /report untuk memantau progres.")


async def _run_pipeline_task(app: Application, chat_id: int) -> None:
    runtime_info.update(
        {
            "running": True,
            "phase": "pipeline_sqlite",
            "current_index": 0,
            "total_in_run": 0,
            "current_video_id": None,
            "session_success": 0,
            "session_failed": 0,
        }
    )

    async def notify(msg: str) -> None:
        await send_status_message(app, chat_id, msg)

    try:
        res = await run_pipeline_once(
            profile_urls=TIKTOK_PROFILE_URLS or None,
            stop_event=stop_event,
            notify=notify,
        )
        runtime_info["session_success"] = int(res.get("success", 0))
        runtime_info["session_failed"] = int(res.get("failed", 0))
    except Exception as exc:
        logger.exception("Pipeline error: %s", exc)
        await send_status_message(app, chat_id, f"Error pipeline: <code>{html.escape(str(exc)[:400])}</code>")
    finally:
        runtime_info["running"] = False
        runtime_info["phase"] = "idle"
        runtime_info["current_video_id"] = None
        stop_event.clear()


async def cmd_pipeline(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
    global worker_task
    if not is_authorized(update):
        await reject_unauthorized(update)
        return
    chat_id = update.effective_chat.id
    if runtime_info["running"]:
        await context.bot.send_message(chat_id, "Pipeline/loop sedang berjalan. Gunakan /stop untuk menghentikan.")
        return
    if login_session is not None:
        await context.bot.send_message(chat_id, "Sesi /login masih terbuka. Ketik /cancel dulu.")
        return
    if vnc_session is not None:
        await context.bot.send_message(chat_id, "Sesi VNC masih aktif. Kirim /stopvnc dulu agar profil tersimpan.")
        return
    backend = resolve_upload_backend()
    if backend == "playwright" and not has_saved_browser_profile() and not COOKIES_FILE.exists():
        await context.bot.send_message(
            chat_id,
            "Belum ada sesi Instagram (Graph API juga belum diisi). Jalankan /vnc untuk login dulu.",
        )
        return
    stop_event.clear()
    worker_task = asyncio.create_task(_run_pipeline_task(context.application, chat_id))
    await context.bot.send_message(
        chat_id,
        f"Pipeline multi-profil dimulai (uploader: {backend}). Gunakan /pstatus atau /stop.",
    )


async def cmd_pstatus(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
    if not is_authorized(update):
        await reject_unauthorized(update)
        return
    store = PipelineStore()
    summary = store.summary()
    disk = get_disk_summary()
    profiles = "\n".join(f"• {html.escape(u)}" for u in TIKTOK_PROFILE_URLS) or "(belum diisi)"
    await update.effective_chat.send_message(
        "<b>Status Pipeline SQLite</b>\n"
        f"Uploader aktif: <code>{html.escape(resolve_upload_backend())}</code>\n"
        f"Status runner: <b>{'Berjalan' if runtime_info['running'] else 'Berhenti'}</b>\n"
        f"Total DB: <b>{summary['total']}</b>\n"
        f"Pending: <b>{summary['pending']}</b> | Downloaded: <b>{summary['downloaded']}</b>\n"
        f"Uploaded: <b>{summary['uploaded']}</b> | Failed (retry): <b>{summary['failed']}</b>\n"
        f"Disk VPS: <b>{disk['free_gb']} GB</b> / {disk['total_gb']} GB (temp: {disk['temp_mb']} MB)\n\n"
        f"<b>Profil TikTok:</b>\n{profiles}",
        parse_mode="HTML",
    )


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
    await update.effective_chat.send_message(f"<b>30 Baris Log Terbaru</b>\n<pre>{text}</pre>", parse_mode="HTML")


async def cmd_errors(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
    if not is_authorized(update):
        await reject_unauthorized(update)
        return
    text = html.escape(tail_file(ERROR_LOG_FILE, 25)[-3500:])
    await update.effective_chat.send_message(f"<b>Error Logs Terbaru</b>\n<pre>{text}</pre>", parse_mode="HTML")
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
        "Untuk mereset riwayat video terupload, ketik:\n<code>/reset confirm</code>"
    )


async def cmd_cancel(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
    if update.effective_user:
        pending_input.pop(update.effective_user.id, None)
    if login_session is not None:
        await close_login_session()
        await update.message.reply_text("Input dibatalkan dan browser /login ditutup.")
        return
    await update.message.reply_text("Input dibatalkan.")


async def handle_callback(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
    if not is_authorized(update):
        await reject_unauthorized(update)
        return
    query = update.callback_query
    await query.answer()
    action = query.data
    uid = update.effective_user.id

    if action == "act_vnc":
        await cmd_vnc(update, context)
    elif action == "act_stopvnc":
        await cmd_stopvnc(update, context)
    elif action == "act_login":
        await cmd_login(update, context)
    elif action == "act_cek":
        await cmd_cek(update, context)
    elif action == "act_cookies":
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
    elif action == "act_watermark":
        pending_input[uid] = "watermark"
        await query.message.reply_html(
            "Kirim teks watermark tengah video (contoh: <code>tele@cari_pcr_online</code>), atau ketik <code>off</code> untuk mematikan."
        )
    elif action == "act_scan":
        await cmd_scan(update, context)
    elif action == "act_run":
        await cmd_run(update, context)
    elif action == "act_pipeline":
        await cmd_pipeline(update, context)
    elif action == "act_pstatus":
        await cmd_pstatus(update, context)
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
    chat_id = update.effective_chat.id

    if mode == "login_username":
        if login_session is None:
            pending_input.pop(uid, None)
            await update.message.reply_text("Sesi /login sudah ditutup. Jalankan /login ulang.")
            return
        ok, msg, shot = await login_session.enter_username(text)
        await _schedule_login_timeout(context.application, chat_id)
        if ok:
            pending_input[uid] = "login_password"
        await send_login_screenshot(context.application, chat_id, shot, msg)
        return

    if mode == "login_password":
        # Hapus pesan password dari chat Telegram demi keamanan & jangan pernah dicatat ke log
        try:
            await update.message.delete()
        except Exception:
            pass
        if login_session is None:
            pending_input.pop(uid, None)
            await context.bot.send_message(chat_id, "Sesi /login sudah ditutup. Jalankan /login ulang.")
            return
        await context.bot.send_message(chat_id, "Password diterima (pesan dihapus). Mengirim login ke Instagram...")
        state, msg, shot = await login_session.submit_password(text)
        await send_login_screenshot(context.application, chat_id, shot, msg)
        if state == "logged_in":
            await close_login_session()
        elif state == "need_code":
            pending_input[uid] = "login_code"
            await _schedule_login_timeout(context.application, chat_id)
        elif state == "pending_challenge":
            pending_input[uid] = "login_code"
            await _schedule_login_timeout(context.application, chat_id)
        else:
            await close_login_session()
        return

    if mode == "login_code":
        if login_session is None:
            pending_input.pop(uid, None)
            await update.message.reply_text("Sesi /login sudah ditutup. Jalankan /login ulang.")
            return
        await context.bot.send_message(chat_id, "Mengirim kode verifikasi ke Instagram...")
        state, msg, shot = await login_session.submit_code(text)
        await send_login_screenshot(context.application, chat_id, shot, msg)
        if state == "logged_in":
            await close_login_session()
        elif state in ("need_code", "pending_challenge"):
            pending_input[uid] = "login_code"
            await _schedule_login_timeout(context.application, chat_id)
        else:
            await close_login_session()
        return

    if mode == "cookies":
        ok, msg, count = parse_and_save_cookies(text)
        pending_input.pop(uid, None)
        await update.message.reply_html(
            f"{html.escape(msg)} (Cookie IG tersimpan: <b>{count}</b>)" if ok else f"Gagal: {html.escape(msg)}"
        )
    elif mode == "profile":
        ok, result, username = validate_tiktok_profile_url(text)
        if not ok:
            await update.message.reply_html(f"Link tidak valid: {html.escape(result)}")
            return
        pending_input.pop(uid, None)
        update_state(tiktok_profile_url=result)
        await update.message.reply_html(
            f"Link profile TikTok tersimpan: <code>{html.escape(result)}</code> (@{html.escape(username)})"
        )
    elif mode == "caption":
        pending_input.pop(uid, None)
        update_state(caption=text)
        await update.message.reply_html(f"Caption tersimpan:\n<code>{html.escape(text)}</code>")
    elif mode == "watermark":
        pending_input.pop(uid, None)
        if text.lower() in ("off", "none", "nonaktif"):
            update_state(watermark_enabled=False)
            await update.message.reply_html("Watermark video dinonaktifkan.")
        else:
            update_state(watermark_enabled=True, watermark_text=text[:80])
            await update.message.reply_html(f"Watermark tersimpan: <code>{html.escape(text[:80])}</code>")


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
    await update.message.reply_html(
        f"{html.escape(msg)} (Cookie IG tersimpan: <b>{count}</b>)" if ok else f"Gagal: {html.escape(msg)}"
    )


async def on_error(update: object, context: ContextTypes.DEFAULT_TYPE) -> None:
    logger.error("Telegram handler error: %s", context.error, exc_info=context.error)


def main() -> None:
    if not TELEGRAM_BOT_TOKEN:
        raise SystemExit("TELEGRAM_BOT_TOKEN belum diisi pada file .env.")

    app = Application.builder().token(TELEGRAM_BOT_TOKEN).build()
    app.add_handler(CommandHandler("start", cmd_start))
    app.add_handler(CommandHandler("myid", cmd_myid))
    app.add_handler(CommandHandler("vnc", cmd_vnc))
    app.add_handler(CommandHandler("stopvnc", cmd_stopvnc))
    app.add_handler(CommandHandler("login", cmd_login))
    app.add_handler(CommandHandler("cek", cmd_cek))
    app.add_handler(CommandHandler("logout", cmd_logout))
    app.add_handler(CommandHandler("setcookies", cmd_setcookies))
    app.add_handler(CommandHandler("setprofile", cmd_setprofile))
    app.add_handler(CommandHandler("setcaption", cmd_setcaption))
    app.add_handler(CommandHandler("setwatermark", cmd_setwatermark))
    app.add_handler(CommandHandler("setdelay", cmd_setdelay))
    app.add_handler(CommandHandler("scan", cmd_scan))
    app.add_handler(CommandHandler("run", cmd_run))
    app.add_handler(CommandHandler("pipeline", cmd_pipeline))
    app.add_handler(CommandHandler("pstatus", cmd_pstatus))
    app.add_handler(CommandHandler("stop", cmd_stop))
    app.add_handler(CommandHandler("report", cmd_report))
    app.add_handler(CommandHandler("logs", cmd_logs))
    app.add_handler(CommandHandler("errors", cmd_errors))
    app.add_handler(CommandHandler("reset", cmd_reset))
    app.add_handler(CommandHandler("cancel", cmd_cancel))

    app.add_handler(CallbackQueryHandler(handle_callback))
    app.add_handler(MessageHandler(filters.Document.ALL, handle_document))
    app.add_handler(MessageHandler(filters.TEXT & ~filters.COMMAND, handle_text_input))
    app.add_error_handler(on_error)

    logger.info("TikGram VPS Bot siap menerima perintah Telegram...")
    app.run_polling(drop_pending_updates=True)


if __name__ == "__main__":
    main()
