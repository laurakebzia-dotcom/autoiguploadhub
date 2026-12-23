import asyncio
import logging
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Any
from urllib.parse import quote

import httpx

from config import (
    IG_GRAPH_ACCESS_TOKEN,
    IG_GRAPH_API_VERSION,
    IG_GRAPH_BASE_URL,
    IG_USER_ID,
    MAX_RETRIES,
    PUBLIC_VIDEO_BASE_URL,
    RETRY_BACKOFF_BASE,
    UPLOAD_BACKEND,
)
from instagram_uploader import upload_video_to_instagram

logger = logging.getLogger("tikgram.uploader")

# Kode error sementara / rate-limit Meta Graph API yang aman di-retry
TRANSIENT_GRAPH_CODES = {1, 2, 4, 17, 32, 341, 613, 2207001, 2207032, 2207051}


@dataclass
class UploadResult:
    success: bool
    backend: str
    publish_id: str | None = None
    http_status: int | None = None
    error: str | None = None


def _is_graph_api_configured() -> bool:
    return bool(IG_GRAPH_ACCESS_TOKEN and IG_USER_ID)


def resolve_upload_backend() -> str:
    choice = (UPLOAD_BACKEND or "auto").strip().lower()
    if choice == "graph_api":
        return "graph_api"
    if choice == "playwright":
        return "playwright"
    return "graph_api" if _is_graph_api_configured() else "playwright"


def _extract_graph_error(resp: httpx.Response) -> tuple[int | None, str]:
    try:
        payload = resp.json()
        err = payload.get("error") or {}
        code = err.get("code")
        msg = str(err.get("message") or resp.text[:300])
        return (int(code) if code is not None else None), msg
    except Exception:
        return None, (resp.text or f"HTTP {resp.status_code}")[:300]


def _should_retry_status(status_code: int, graph_code: int | None) -> bool:
    if status_code == 429 or status_code >= 500:
        return True
    if graph_code is not None and graph_code in TRANSIENT_GRAPH_CODES:
        return True
    return False


async def _graph_request_with_retry(
    client: httpx.AsyncClient,
    method: str,
    url: str,
    **kwargs: Any,
) -> httpx.Response:
    last_exc: Exception | None = None
    for attempt in range(1, MAX_RETRIES + 1):
        try:
            resp = await client.request(method, url, **kwargs)
            if 200 <= resp.status_code < 300:
                return resp

            graph_code, err_msg = _extract_graph_error(resp)
            if attempt < MAX_RETRIES and _should_retry_status(resp.status_code, graph_code):
                wait_sec = RETRY_BACKOFF_BASE * (2 ** (attempt - 1))
                logger.warning(
                    "Graph API transient error (%s, code=%s): %s. Retry %d/%d dalam %.1fd ...",
                    resp.status_code,
                    graph_code,
                    err_msg,
                    attempt,
                    MAX_RETRIES,
                    wait_sec,
                )
                await asyncio.sleep(wait_sec)
                continue

            raise RuntimeError(f"Graph API HTTP {resp.status_code} (code={graph_code}): {err_msg}")
        except (httpx.TimeoutException, httpx.TransportError) as exc:
            last_exc = exc
            if attempt < MAX_RETRIES:
                wait_sec = RETRY_BACKOFF_BASE * (2 ** (attempt - 1))
                logger.warning(
                    "Koneksi Graph API gagal (%s). Retry %d/%d dalam %.1fd ...",
                    exc,
                    attempt,
                    MAX_RETRIES,
                    wait_sec,
                )
                await asyncio.sleep(wait_sec)
                continue
            raise RuntimeError(f"Koneksi Meta Graph API gagal setelah {MAX_RETRIES} percobaan: {exc}") from exc

    raise RuntimeError(f"Request Meta Graph API gagal: {last_exc}")


async def _wait_for_container_ready(
    client: httpx.AsyncClient,
    container_id: str,
    timeout_seconds: int = 240,
) -> None:
    url = f"{IG_GRAPH_BASE_URL}/{IG_GRAPH_API_VERSION}/{container_id}"
    deadline = asyncio.get_running_loop().time() + timeout_seconds
    while asyncio.get_running_loop().time() < deadline:
        resp = await _graph_request_with_retry(
            client,
            "GET",
            url,
            params={
                "fields": "status_code,status",
                "access_token": IG_GRAPH_ACCESS_TOKEN,
            },
        )
        data = resp.json()
        status_code = str(data.get("status_code") or "").upper()
        if status_code == "FINISHED":
            return
        if status_code in ("ERROR", "EXPIRED"):
            raise RuntimeError(
                f"Container Reels gagal diproses ({status_code}): {data.get('status') or ''}"
            )
        await asyncio.sleep(5)
    raise RuntimeError(f"Timeout menunggu container Reels {container_id} siap dipublikasikan.")


async def upload_via_graph_api(video_path: Path, caption: str) -> UploadResult:
    """Publish video lokal ke Instagram Reels lewat Meta Graph API resmi."""
    if not _is_graph_api_configured():
        return UploadResult(
            success=False,
            backend="graph_api",
            error="IG_GRAPH_ACCESS_TOKEN atau IG_USER_ID belum diisi pada .env.",
        )

    create_url = f"{IG_GRAPH_BASE_URL}/{IG_GRAPH_API_VERSION}/{IG_USER_ID}/media"
    publish_url = f"{IG_GRAPH_BASE_URL}/{IG_GRAPH_API_VERSION}/{IG_USER_ID}/media_publish"
    file_size = video_path.stat().st_size

    async with httpx.AsyncClient(timeout=httpx.Timeout(180.0, connect=20.0)) as client:
        if PUBLIC_VIDEO_BASE_URL:
            public_url = f"{PUBLIC_VIDEO_BASE_URL}/{quote(video_path.name)}"
            logger.info("Membuat container Reels via PUBLIC_VIDEO_BASE_URL: %s", video_path.name)
            create_resp = await _graph_request_with_retry(
                client,
                "POST",
                create_url,
                data={
                    "media_type": "REELS",
                    "video_url": public_url,
                    "caption": caption,
                    "share_to_feed": "true",
                    "access_token": IG_GRAPH_ACCESS_TOKEN,
                },
            )
            container_id = str(create_resp.json().get("id") or "").strip()
            if not container_id:
                raise RuntimeError("Meta Graph API tidak mengembalikan container ID.")
        else:
            # Jalur Resumable Upload resmi Meta Graph API (tidak perlu hosting video publik)
            logger.info("Membuat container Reels resumable untuk %s (%d bytes) ...", video_path.name, file_size)
            create_resp = await _graph_request_with_retry(
                client,
                "POST",
                create_url,
                data={
                    "media_type": "REELS",
                    "upload_type": "resumable",
                    "caption": caption,
                    "share_to_feed": "true",
                    "access_token": IG_GRAPH_ACCESS_TOKEN,
                },
            )
            create_data = create_resp.json()
            container_id = str(create_data.get("id") or "").strip()
            upload_uri = str(create_data.get("uri") or "").strip()
            if not container_id or not upload_uri:
                raise RuntimeError(
                    "Meta Graph API tidak mengembalikan container ID / resumable upload URI."
                )

            video_bytes = await asyncio.to_thread(video_path.read_bytes)
            await _graph_request_with_retry(
                client,
                "POST",
                upload_uri,
                headers={
                    "Authorization": f"OAuth {IG_GRAPH_ACCESS_TOKEN}",
                    "offset": "0",
                    "file_size": str(file_size),
                    "Content-Type": "application/octet-stream",
                },
                content=video_bytes,
            )

        await _wait_for_container_ready(client, container_id)

        pub_resp = await _graph_request_with_retry(
            client,
            "POST",
            publish_url,
            data={
                "creation_id": container_id,
                "access_token": IG_GRAPH_ACCESS_TOKEN,
            },
        )
        publish_id = str(pub_resp.json().get("id") or "").strip()
        if not publish_id or not (200 <= pub_resp.status_code < 300):
            raise RuntimeError(
                f"Publish Reels tidak terkonfirmasi (HTTP {pub_resp.status_code}, id='{publish_id}')."
            )

        logger.info("Reels berhasil dipublish via Meta Graph API (publish_id=%s).", publish_id)
        return UploadResult(
            success=True,
            backend="graph_api",
            publish_id=publish_id,
            http_status=pub_resp.status_code,
        )


async def upload_via_playwright(video_path: Path, caption: str, video_id: str) -> UploadResult:
    """Fallback/mode browser menggunakan sesi login VNC (data/ig_profile/) atau cookies."""
    last_error = ""
    for attempt in range(1, MAX_RETRIES + 1):
        try:
            await upload_video_to_instagram(video_path, caption)
            ts = datetime.now(timezone.utc).strftime("%Y%m%d%H%M%S")
            return UploadResult(
                success=True,
                backend="playwright",
                publish_id=f"pw_{ts}_{video_id}",
                http_status=200,
            )
        except Exception as exc:
            last_error = str(exc)
            if attempt < MAX_RETRIES:
                wait_sec = RETRY_BACKOFF_BASE * (2 ** (attempt - 1))
                logger.warning(
                    "Upload Playwright gagal (percobaan %d/%d): %s. Retry dalam %.1fd ...",
                    attempt,
                    MAX_RETRIES,
                    exc,
                    wait_sec,
                )
                await asyncio.sleep(wait_sec)
    return UploadResult(
        success=False,
        backend="playwright",
        error=last_error,
    )


async def upload_video(video_path: Path, caption: str, video_id: str) -> UploadResult:
    """Pilih jalur upload: prioritaskan Meta Graph API bila terkonfigurasi, fallback ke sesi VNC Playwright."""
    backend = resolve_upload_backend()
    if backend == "graph_api":
        try:
            return await upload_via_graph_api(video_path, caption)
        except Exception as exc:
            return UploadResult(success=False, backend="graph_api", error=str(exc))
    return await upload_via_playwright(video_path, caption, video_id)
