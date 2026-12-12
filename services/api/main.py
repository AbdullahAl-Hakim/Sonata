from __future__ import annotations

import asyncio
import time
from typing import Any

import httpx
import yt_dlp
from fastapi import FastAPI, HTTPException, Query, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from ytmusicapi import YTMusic

app = FastAPI(title="Sonata Music API", version="0.1.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)

ytmusic = YTMusic()

# In-memory cache for resolved stream URLs: video_id -> (expires_at, stream_info)
STREAM_CACHE: dict[str, tuple[float, dict[str, Any]]] = {}
STREAM_TTL_SECONDS = 60 * 30  # 30 minutes


def _pick_thumbnail(thumbnails: list[dict[str, Any]] | None) -> str:
    if not thumbnails:
        return ""
    # Pick highest resolution thumbnail available
    best = max(thumbnails, key=lambda t: t.get("width", 0))
    return str(best.get("url", ""))


def _normalize_track(item: dict[str, Any]) -> dict[str, Any] | None:
    video_id = item.get("videoId")
    if not video_id:
        return None

    raw_artists = item.get("artists") or []
    artists = [
        a.get("name", "").strip()
        for a in raw_artists
        if isinstance(a, dict) and a.get("name")
    ]

    album_obj = item.get("album")
    album_name = album_obj.get("name") if isinstance(album_obj, dict) else None
    album_id = album_obj.get("id") if isinstance(album_obj, dict) else None

    return {
        "videoId": video_id,
        "title": item.get("title") or "Untitled",
        "artists": artists,
        "album": album_name,
        "albumId": album_id,
        "duration": item.get("duration"),
        "durationSeconds": item.get("duration_seconds"),
        "thumbnail": _pick_thumbnail(item.get("thumbnails")),
    }


def _normalize_album(item: dict[str, Any]) -> dict[str, Any] | None:
    browse_id = item.get("browseId")
    if not browse_id:
        return None

    raw_artists = item.get("artists") or []
    artists = [
        a.get("name", "").strip()
        for a in raw_artists
        if isinstance(a, dict) and a.get("name")
    ]

    return {
        "browseId": browse_id,
        "title": item.get("title") or "Untitled Album",
        "artists": artists,
        "year": item.get("year"),
        "type": item.get("type") or "Album",
        "thumbnail": _pick_thumbnail(item.get("thumbnails")),
    }


def _extract_stream_sync(video_id: str) -> dict[str, Any]:
    now = time.time()
    cached = STREAM_CACHE.get(video_id)
    if cached and cached[0] > now:
        return cached[1]

    url = f"https://music.youtube.com/watch?v={video_id}"
    ydl_opts: dict[str, Any] = {
        "format": "bestaudio[ext=m4a]/bestaudio/best",
        "quiet": True,
        "no_warnings": True,
        "noplaylist": True,
        "skip_download": True,
    }

    with yt_dlp.YoutubeDL(ydl_opts) as ydl:
        info = ydl.extract_info(url, download=False)

    if not info or not info.get("url"):
        raise RuntimeError("Tidak bisa mengekstrak URL audio dari YouTube Music")

    ext = info.get("ext") or "m4a"
    mime_map = {
        "m4a": "audio/mp4",
        "mp4": "audio/mp4",
        "webm": "audio/webm",
        "opus": "audio/ogg",
        "mp3": "audio/mpeg",
    }

    stream_info = {
        "videoId": video_id,
        "title": info.get("title") or "Untitled",
        "audioUrl": info["url"],
        "mimeType": mime_map.get(ext, "audio/mp4"),
        "durationSeconds": info.get("duration"),
        "httpHeaders": info.get("http_headers") or {},
    }

    STREAM_CACHE[video_id] = (now + STREAM_TTL_SECONDS, stream_info)
    return stream_info


@app.get("/api/health")
async def health() -> dict[str, str]:
    return {"status": "ok"}


@app.get("/api/search")
async def search_songs(
    q: str = Query(..., min_length=1, description="Kata kunci pencarian lagu"),
    limit: int = Query(20, ge=1, le=50),
) -> dict[str, Any]:
    try:
        raw_results = await asyncio.to_thread(
            ytmusic.search, q, filter="songs", limit=limit
        )
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Gagal mencari lagu: {exc}") from exc

    tracks = [t for item in raw_results if (t := _normalize_track(item)) is not None]
    return {"query": q, "tracks": tracks[:limit]}


@app.get("/api/search/albums")
async def search_albums(
    q: str = Query(..., min_length=1, description="Kata kunci pencarian album"),
    limit: int = Query(16, ge=1, le=40),
) -> dict[str, Any]:
    try:
        raw_results = await asyncio.to_thread(
            ytmusic.search, q, filter="albums", limit=limit
        )
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Gagal mencari album: {exc}") from exc

    albums = [a for item in raw_results if (a := _normalize_album(item)) is not None]
    return {"query": q, "albums": albums[:limit]}


@app.get("/api/album/{browse_id}")
async def get_album_detail(browse_id: str) -> dict[str, Any]:
    try:
        raw = await asyncio.to_thread(ytmusic.get_album, browse_id)
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Gagal mengambil detail album: {exc}") from exc

    album_thumb = _pick_thumbnail(raw.get("thumbnails"))
    album_title = raw.get("title") or "Untitled Album"
    raw_artists = raw.get("artists") or []
    album_artists = [
        a.get("name", "").strip()
        for a in raw_artists
        if isinstance(a, dict) and a.get("name")
    ]

    tracks: list[dict[str, Any]] = []
    for item in raw.get("tracks") or []:
        t = _normalize_track(item)
        if not t:
            continue
        if not t["thumbnail"]:
            t["thumbnail"] = album_thumb
        if not t["album"]:
            t["album"] = album_title
        if not t["albumId"]:
            t["albumId"] = browse_id
        if not t["artists"]:
            t["artists"] = album_artists
        tracks.append(t)

    return {
        "browseId": browse_id,
        "title": album_title,
        "artists": album_artists,
        "year": raw.get("year"),
        "type": raw.get("type") or "Album",
        "description": raw.get("description"),
        "trackCount": raw.get("trackCount") or len(tracks),
        "duration": raw.get("duration"),
        "thumbnail": album_thumb,
        "tracks": tracks,
    }


@app.get("/api/charts")
async def get_charts(
    country: str = Query("ID", min_length=2, max_length=2),
) -> dict[str, Any]:
    try:
        charts = await asyncio.to_thread(ytmusic.get_charts, country=country.upper())
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Gagal mengambil charts: {exc}") from exc

    items: list[dict[str, Any]] = []
    playlist_id: str | None = None

    for section in ("songs", "videos", "trending"):
        block = charts.get(section)
        candidates: list[dict[str, Any]] = []
        if isinstance(block, list):
            candidates = block
        elif isinstance(block, dict) and isinstance(block.get("items"), list):
            candidates = block["items"]

        for entry in candidates:
            if entry.get("videoId"):
                items.append(entry)
            elif not playlist_id and entry.get("playlistId"):
                playlist_id = str(entry["playlistId"])

        if len(items) >= 20:
            break

    if not items and playlist_id:
        try:
            pl = await asyncio.to_thread(ytmusic.get_playlist, playlist_id, limit=20)
            if isinstance(pl, dict) and isinstance(pl.get("tracks"), list):
                items.extend(pl["tracks"])
        except Exception:
            pass

    if not items:
        items = await asyncio.to_thread(
            ytmusic.search, "top hits indonesia", filter="songs", limit=20
        )

    seen: set[str] = set()
    tracks: list[dict[str, Any]] = []
    for item in items:
        normalized = _normalize_track(item)
        if normalized and normalized["videoId"] not in seen:
            seen.add(normalized["videoId"])
            tracks.append(normalized)
        if len(tracks) >= 20:
            break

    return {"country": country.upper(), "tracks": tracks}


@app.get("/api/recommendations")
async def get_recommendations(
    seeds: str = Query("", description="Daftar videoId dipisah koma dari lagu yang sering diputar"),
    limit: int = Query(20, ge=1, le=40),
) -> dict[str, Any]:
    seed_ids = [s.strip() for s in seeds.split(",") if s.strip()][:3]
    seen: set[str] = set(seed_ids)
    tracks: list[dict[str, Any]] = []

    if seed_ids:
        async def fetch_radio(vid: str) -> list[dict[str, Any]]:
            try:
                watch = await asyncio.to_thread(
                    ytmusic.get_watch_playlist, videoId=vid, radio=True, limit=15
                )
                return watch.get("tracks") or []
            except Exception:
                return []

        radio_lists = await asyncio.gather(*(fetch_radio(vid) for vid in seed_ids))

        # Interleave results from each seed so recommendations stay diverse
        max_len = max((len(lst) for lst in radio_lists), default=0)
        for idx in range(max_len):
            for lst in radio_lists:
                if idx >= len(lst):
                    continue
                normalized = _normalize_track(lst[idx])
                if normalized and normalized["videoId"] not in seen:
                    seen.add(normalized["videoId"])
                    tracks.append(normalized)
                if len(tracks) >= limit:
                    break
            if len(tracks) >= limit:
                break

    if not tracks:
        fallback = await asyncio.to_thread(
            ytmusic.search, "jpop anime hits", filter="songs", limit=limit
        )
        for item in fallback:
            normalized = _normalize_track(item)
            if normalized and normalized["videoId"] not in seen:
                seen.add(normalized["videoId"])
                tracks.append(normalized)

    return {"seeds": seed_ids, "tracks": tracks[:limit]}


@app.get("/api/lyrics/{video_id}")
async def get_lyrics(video_id: str) -> dict[str, Any]:
    try:
        watch = await asyncio.to_thread(ytmusic.get_watch_playlist, videoId=video_id)
        lyrics_browse_id = watch.get("lyrics")
        if not lyrics_browse_id:
            return {"videoId": video_id, "lyrics": None, "source": None}
        lyrics_data = await asyncio.to_thread(ytmusic.get_lyrics, lyrics_browse_id)
        return {
            "videoId": video_id,
            "lyrics": lyrics_data.get("lyrics") if isinstance(lyrics_data, dict) else None,
            "source": lyrics_data.get("source") if isinstance(lyrics_data, dict) else None,
        }
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Gagal mengambil lirik: {exc}") from exc


@app.get("/api/stream/{video_id}")
async def get_stream_info(video_id: str) -> dict[str, Any]:
    try:
        info = await asyncio.to_thread(_extract_stream_sync, video_id)
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Gagal ekstrak stream: {exc}") from exc

    return {
        "videoId": info["videoId"],
        "title": info["title"],
        "audioUrl": info["audioUrl"],
        "mimeType": info["mimeType"],
        "durationSeconds": info["durationSeconds"],
    }


@app.get("/api/audio/{video_id}")
async def proxy_audio(video_id: str, request: Request) -> StreamingResponse:
    """
    Proxy audio bytes with HTTP Range support so Web (<audio>) seeking
    and Android playback work cleanly without CORS issues.
    """
    try:
        info = await asyncio.to_thread(_extract_stream_sync, video_id)
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Gagal ekstrak audio: {exc}") from exc

    upstream_headers = dict(info.get("httpHeaders") or {})
    range_header = request.headers.get("range")
    if range_header:
        upstream_headers["Range"] = range_header

    client = httpx.AsyncClient(follow_redirects=True, timeout=30.0)
    req = client.build_request("GET", info["audioUrl"], headers=upstream_headers)
    upstream = await client.send(req, stream=True)

    if upstream.status_code >= 400:
        await upstream.aclose()
        await client.aclose()
        # Invalidate cache in case signed URL expired
        STREAM_CACHE.pop(video_id, None)
        raise HTTPException(
            status_code=502,
            detail=f"Upstream audio gagal ({upstream.status_code})",
        )

    response_headers: dict[str, str] = {
        "Accept-Ranges": "bytes",
        "Cache-Control": "no-store",
    }
    for header_name in ("Content-Length", "Content-Range"):
        val = upstream.headers.get(header_name)
        if val:
            response_headers[header_name] = val

    content_type = upstream.headers.get("Content-Type") or info["mimeType"]

    async def stream_bytes():
        try:
            async for chunk in upstream.aiter_bytes(chunk_size=64 * 1024):
                yield chunk
        finally:
            await upstream.aclose()
            await client.aclose()

    return StreamingResponse(
        stream_bytes(),
        status_code=upstream.status_code,
        media_type=content_type,
        headers=response_headers,
    )
