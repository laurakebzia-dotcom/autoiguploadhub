import argparse
import asyncio
import html
import logging
import signal
from collections.abc import Awaitable, Callable
from pathlib import Path
from typing import Any

import httpx

from config import (
    ALLOWED_ADMIN_IDS,
    AUTO_DELETE_AFTER_UPLOAD,
    DEFAULT_CAPTION,
    DELAY_SECONDS,
    MAX_SCAN_PER_PROFILE,
    MAX_VIDEOS_PER_RUN,
    PIPELINE_POLL_INTERVAL,
    SKIP_EXISTING,
    TELEGRAM_BOT_TOKEN,
    TIKTOK_PROFILE_URLS,
    setup_logging,
)
from downloader import (
    PipelineStore,
    build_reels_caption,
    ensure_local_video,
    scan_profiles_to_store,
)
from storage import get_disk_summary, load_state, mark_uploaded, safe_delete_video
from uploader import resolve_upload_backend, upload_video

logger = logging.getLogger("tikgram.main")

NotifyCallback = Callable[[str], Awaitable[None]]


async def _send_telegram_alert(text: str) -> None:
    """Kirim notifikasi opsional ke admin Telegram jika token & ALLOWED_ADMIN_IDS diatur."""
    if not TELEGRAM_BOT_TOKEN or not ALLOWED_ADMIN_IDS:
        return
    url = f"https://api.telegram.org/bot{TELEGRAM_BOT_TOKEN}/sendMessage"
    async with httpx.AsyncClient(timeout=15.0) as client:
        for chat_id in ALLOWED_ADMIN_IDS:
            try:
                await client.post(
                    url,
                    json={"chat_id": chat_id, "text": text, "parse_mode": "HTML"},
                )
            except Exception as exc:
                logger.warning("Gagal kirim notifikasi Telegram ke %s: %s", chat_id, exc)


async def _interruptible_sleep(seconds: float, stop_event: asyncio.Event | None) -> None:
    if seconds <= 0:
        return
    if stop_event is None:
        await asyncio.sleep(seconds)
        return
    loop = asyncio.get_running_loop()
    end_time = loop.time() + seconds
    while not stop_event.is_set():
        remaining = end_time - loop.time()
        if remaining <= 0:
            break
        await asyncio.sleep(min(1.0, remaining))


async def run_pipeline_once(
    profile_urls: list[str] | None = None,
    stop_event: asyncio.Event | None = None,
    notify: NotifyCallback | None = None,
) -> dict[str, Any]:
    """Jalankan 1 siklus penuh tanpa konfirmasi manual: scan -> download -> normalize/wm -> upload -> cleanup."""
    store = PipelineStore()
    state = load_state()

    urls = list(profile_urls or TIKTOK_PROFILE_URLS)
    if not urls and state.get("tiktok_profile_url"):
        urls = [str(state["tiktok_profile_url"]).strip()]

    caption_tags = str(state.get("caption") or DEFAULT_CAPTION).strip() or DEFAULT_CAPTION
    backend = resolve_upload_backend()

    async def emit(msg: str) -> None:
        if notify is not None:
            await notify(msg)

    if not urls:
        msg = "Tidak ada profil TikTok dikonfigurasi. Isi TIKTOK_PROFILE_URLS pada .env."
        logger.error(msg)
        await emit(html.escape(msg))
        return {"ok": False, "reason": msg, "success": 0, "failed": 0}

    logger.info(
        "Memulai pipeline otomatis (%d profil, uploader=%s, jeda=%dd, auto_delete=%s)",
        len(urls),
        backend,
        DELAY_SECONDS,
        AUTO_DELETE_AFTER_UPLOAD,
    )
    await emit(
        "<b>Pipeline Otomatis Dimulai</b>\n"
        f"Profil: <b>{len(urls)}</b>\n"
        f"Uploader: <code>{html.escape(backend)}</code>\n"
        f"Jeda upload: <b>{DELAY_SECONDS} detik</b>"
    )

    scan_stats = await scan_profiles_to_store(urls, store, max_per_profile=MAX_SCAN_PER_PROFILE)
    queue = store.list_queue(skip_existing=SKIP_EXISTING, limit=MAX_VIDEOS_PER_RUN)

    logger.info(
        "Scan selesai: %d profil ok, %d video ditemukan (%d baru). Antrian aktif: %d",
        scan_stats["profiles_ok"],
        scan_stats["discovered"],
        scan_stats["new_added"],
        len(queue),
    )

    if not queue:
        summary = store.summary()
        await emit(
            "Tidak ada video baru / gagal yang perlu diproses.\n"
            f"SQLite: {summary['uploaded']} uploaded · {summary['failed']} failed · {summary['pending']} pending"
        )
        return {"ok": True, "scan": scan_stats, "success": 0, "failed": 0, "summary": summary}

    success_count = 0
    failed_count = 0

    for idx, record in enumerate(queue, start=1):
        if stop_event is not None and stop_event.is_set():
            logger.info("Pipeline dihentikan atas sinyal berhenti.")
            await emit("Pipeline dihentikan atas permintaan admin.")
            break

        video_path: Path | None = None
        try:
            video_path, size_mb = await ensure_local_video(record, store, default_caption=caption_tags)
            caption = build_reels_caption(record, caption_tags)
            logger.info(
                "[%d/%d] Upload @%s ID=%s (%.2f MB) via %s ...",
                idx,
                len(queue),
                record.author,
                record.id,
                size_mb,
                backend,
            )
            result = await upload_video(video_path, caption, record.id)

            confirmed_ok = (
                result.success
                and bool(result.publish_id)
                and (result.http_status is not None and 200 <= result.http_status < 300)
            )
            if confirmed_ok:
                deleted = False
                if AUTO_DELETE_AFTER_UPLOAD:
                    deleted = safe_delete_video(video_path)
                store.mark_uploaded(record.id, str(result.publish_id), clear_path=deleted)
                mark_uploaded(record.id)
                success_count += 1
                disk = get_disk_summary()
                logger.info(
                    "[%d/%d] SUKSES ID=%s publish_id=%s HTTP=%s deleted=%s",
                    idx,
                    len(queue),
                    record.id,
                    result.publish_id,
                    result.http_status,
                    deleted,
                )
                await emit(
                    f"[{idx}/{len(queue)}] <b>Upload Reels Sukses</b>\n"
                    f"Author: @{html.escape(record.author)} | ID: <code>{html.escape(record.id)}</code>\n"
                    f"Backend: <code>{html.escape(result.backend)}</code> | Publish ID: <code>{html.escape(str(result.publish_id))}</code>\n"
                    f"File dihapus: {'Ya' if deleted else 'Tidak'} | Sisa disk: {disk['free_gb']} GB"
                )
            else:
                err_msg = result.error or f"Upload tidak terkonfirmasi (HTTP={result.http_status}, publish_id={result.publish_id})"
                store.mark_failed(record.id, err_msg, local_path=video_path)
                failed_count += 1
                logger.error(
                    "[%d/%d] GAGAL ID=%s (file DISIMPAN untuk retry): %s",
                    idx,
                    len(queue),
                    record.id,
                    err_msg,
                )
                await emit(
                    f"[{idx}/{len(queue)}] <b>Upload Gagal</b> (file disimpan untuk retry)\n"
                    f"Author: @{html.escape(record.author)} | ID: <code>{html.escape(record.id)}</code>\n"
                    f"Error: <code>{html.escape(err_msg[:320])}</code>"
                )
        except Exception as exc:
            err_msg = str(exc)
            store.mark_failed(record.id, err_msg, local_path=video_path)
            failed_count += 1
            logger.error(
                "[%d/%d] EXCEPTION ID=%s (file DISIMPAN bila sudah terunduh): %s",
                idx,
                len(queue),
                record.id,
                err_msg,
            )
            await emit(
                f"[{idx}/{len(queue)}] <b>Error Pipeline</b>\n"
                f"Author: @{html.escape(record.author)} | ID: <code>{html.escape(record.id)}</code>\n"
                f"Error: <code>{html.escape(err_msg[:320])}</code>"
            )

        # Jeda tepat DELAY_SECONDS (default 20 detik) antar proses upload
        if idx < len(queue) and (stop_event is None or not stop_event.is_set()):
            logger.info("Menunggu jeda tepat %d detik sebelum upload berikutnya ...", DELAY_SECONDS)
            await _interruptible_sleep(float(DELAY_SECONDS), stop_event)

    summary = store.summary()
    logger.info(
        "Siklus pipeline selesai: +%d sukses, %d gagal | Total DB=%s",
        success_count,
        failed_count,
        summary,
    )
    await emit(
        "<b>Siklus Pipeline Selesai</b>\n"
        f"Sukses sesi ini: <b>{success_count}</b> | Gagal: <b>{failed_count}</b>\n"
        f"SQLite: {summary['uploaded']} uploaded · {summary['failed']} failed · {summary['pending']} pending"
    )
    return {
        "ok": True,
        "scan": scan_stats,
        "success": success_count,
        "failed": failed_count,
        "summary": summary,
    }


async def run_pipeline_loop(stop_event: asyncio.Event | None = None) -> None:
    event = stop_event or asyncio.Event()
    while not event.is_set():
        await run_pipeline_once(stop_event=event, notify=_send_telegram_alert)
        if event.is_set():
            break
        logger.info("Menunggu %d detik sebelum scan profil berikutnya ...", PIPELINE_POLL_INTERVAL)
        await _interruptible_sleep(float(PIPELINE_POLL_INTERVAL), event)


def print_status() -> None:
    store = PipelineStore()
    summary = store.summary()
    disk = get_disk_summary()
    print("=== Status TikGram Pipeline (SQLite) ===")
    print(f"DB File   : {store.db_path}")
    print(f"Uploader  : {resolve_upload_backend()}")
    print(f"Profiles  : {len(TIKTOK_PROFILE_URLS)} ({', '.join(TIKTOK_PROFILE_URLS) or '-'})")
    print(f"Delay     : {DELAY_SECONDS} detik")
    print(
        f"Videos    : total={summary['total']} | pending={summary['pending']} | "
        f"downloaded={summary['downloaded']} | uploaded={summary['uploaded']} | failed={summary['failed']}"
    )
    print(f"Disk VPS  : {disk['free_gb']} GB free / {disk['total_gb']} GB | temp={disk['temp_mb']} MB")


def main() -> None:
    setup_logging()
    parser = argparse.ArgumentParser(description="TikGram End-to-End TikTok -> Instagram Reels Pipeline")
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--once", action="store_true", help="Jalankan 1 siklus penuh lalu keluar (default).")
    mode.add_argument("--loop", action="store_true", help="Jalankan terus menerus dengan interval poll env.")
    mode.add_argument("--status", action="store_true", help="Tampilkan ringkasan database SQLite.")
    mode.add_argument("--bot", action="store_true", help="Jalankan Telegram Bot controller (+ /vnc & /pipeline).")
    args = parser.parse_args()

    if args.status:
        print_status()
        return

    if args.bot:
        from bot import main as bot_main

        bot_main()
        return

    stop_event = asyncio.Event()

    async def _runner() -> None:
        loop = asyncio.get_running_loop()
        for sig in (signal.SIGINT, signal.SIGTERM):
            try:
                loop.add_signal_handler(sig, stop_event.set)
            except (NotImplementedError, RuntimeError):
                pass
        if args.loop:
            await run_pipeline_loop(stop_event=stop_event)
        else:
            await run_pipeline_once(stop_event=stop_event, notify=_send_telegram_alert)

    asyncio.run(_runner())


if __name__ == "__main__":
    main()
