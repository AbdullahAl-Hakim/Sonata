use std::collections::HashMap;
use std::net::SocketAddr;
use std::path::PathBuf;
use std::sync::Arc;

use axum::body::Body;
use axum::extract::{Path, Query, State};
use axum::http::{header, HeaderMap, HeaderValue, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::routing::{delete, get, post};
use axum::{Json, Router};
use futures_util::stream::{self, StreamExt};
use serde::Deserialize;
use serde_json::json;
use tokio::fs::File;
use tokio::io::{AsyncReadExt, AsyncSeekExt};
use tokio::net::TcpListener;
use tokio::sync::Mutex;
use tower_http::cors::{Any, CorsLayer};

use crate::innertube::{InnerTubeClient, StreamInfo, Track};
use crate::offline::OfflineManager;

#[derive(Clone)]
struct AppState {
    client: InnerTubeClient,
    offline: OfflineManager,
    cache_dir: PathBuf,
    inflight: Arc<Mutex<HashMap<String, Arc<Mutex<()>>>>>,
}

#[derive(Deserialize)]
struct SearchParams {
    q: String,
    limit: Option<usize>,
}

#[derive(Deserialize)]
struct ArtistByNameParams {
    name: String,
}

#[derive(Deserialize)]
struct ChartsParams {
    country: Option<String>,
}

#[derive(Deserialize)]
struct RecommendationsParams {
    seeds: Option<String>,
    limit: Option<usize>,
    genre: Option<String>,
    exclude: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct VideoMatchParams {
    video_id: String,
    title: String,
    artist: Option<String>,
}

pub async fn start_local_server(app_data_dir: PathBuf) -> Result<u16, String> {
    let offline = OfflineManager::new(app_data_dir.clone()).await?;
    let cache_dir = app_data_dir.join("stream_cache");
    let _ = tokio::fs::create_dir_all(&cache_dir).await;
    let state = AppState {
        client: InnerTubeClient::new(),
        offline,
        cache_dir,
        inflight: Arc::new(Mutex::new(HashMap::new())),
    };

    let cors = CorsLayer::new()
        .allow_origin(Any)
        .allow_methods(Any)
        .allow_headers(Any);

    let app = Router::new()
        .route("/api/health", get(health))
        .route("/api/search", get(search_songs))
        .route("/api/search/albums", get(search_albums))
        .route("/api/search/artists", get(search_artists))
        .route("/api/album/{browse_id}", get(get_album))
        .route("/api/artist/{browse_id}", get(get_artist))
        .route("/api/artist-by-name", get(get_artist_by_name))
        .route("/api/charts", get(get_charts))
        .route("/api/recommendations", get(get_recommendations))
        .route("/api/shorts", get(get_shorts))
        .route("/api/video-match", get(match_music_video))
        .route("/api/lyrics/{video_id}", get(get_lyrics))
        .route("/api/stream/{video_id}", get(get_stream_info))
        .route("/api/audio/{video_id}", get(proxy_audio))
        .route("/api/shorts-audio/{video_id}", get(proxy_shorts_audio))
        .route("/api/video/{video_id}", get(proxy_video))
        .route("/api/offline", get(list_offline))
        .route("/api/offline/download", post(download_offline))
        .route("/api/offline/{video_id}", delete(delete_offline))
        .route("/api/offline/audio/{video_id}", get(serve_offline_audio))
        .layer(cors)
        .with_state(state);

    let addr = SocketAddr::from(([127, 0, 0, 1], 0));
    let listener = TcpListener::bind(addr)
        .await
        .map_err(|e| format!("Failed to bind local API server: {e}"))?;
    let port = listener
        .local_addr()
        .map_err(|e| format!("Failed to read local server addr: {e}"))?
        .port();

    tokio::spawn(async move {
        if let Err(e) = axum::serve(listener, app).await {
            eprintln!("Local Sonata API server error: {e}");
        }
    });

    Ok(port)
}

async fn health() -> impl IntoResponse {
    Json(json!({ "status": "ok", "engine": "sonata-rust-standalone" }))
}

async fn search_songs(
    State(state): State<AppState>,
    Query(params): Query<SearchParams>,
) -> Response {
    let limit = params.limit.unwrap_or(20).clamp(1, 50);
    match state.client.search_songs(&params.q, limit).await {
        Ok(res) => Json(res).into_response(),
        Err(err) => (StatusCode::BAD_GATEWAY, Json(json!({ "detail": err }))).into_response(),
    }
}

async fn search_albums(
    State(state): State<AppState>,
    Query(params): Query<SearchParams>,
) -> Response {
    let limit = params.limit.unwrap_or(16).clamp(1, 40);
    match state.client.search_albums(&params.q, limit).await {
        Ok(res) => Json(res).into_response(),
        Err(err) => (StatusCode::BAD_GATEWAY, Json(json!({ "detail": err }))).into_response(),
    }
}

async fn search_artists(
    State(state): State<AppState>,
    Query(params): Query<SearchParams>,
) -> Response {
    let limit = params.limit.unwrap_or(8).clamp(1, 30);
    match state.client.search_artists(&params.q, limit).await {
        Ok(res) => Json(res).into_response(),
        Err(err) => (StatusCode::BAD_GATEWAY, Json(json!({ "detail": err }))).into_response(),
    }
}

async fn get_album(State(state): State<AppState>, Path(browse_id): Path<String>) -> Response {
    match state.client.get_album(&browse_id).await {
        Ok(res) => Json(res).into_response(),
        Err(err) => (StatusCode::BAD_GATEWAY, Json(json!({ "detail": err }))).into_response(),
    }
}

async fn get_artist(State(state): State<AppState>, Path(browse_id): Path<String>) -> Response {
    match state.client.get_artist(&browse_id).await {
        Ok(res) => Json(res).into_response(),
        Err(err) => (StatusCode::BAD_GATEWAY, Json(json!({ "detail": err }))).into_response(),
    }
}

async fn get_artist_by_name(
    State(state): State<AppState>,
    Query(params): Query<ArtistByNameParams>,
) -> Response {
    match state.client.get_artist_by_name(&params.name).await {
        Ok(res) => Json(res).into_response(),
        Err(err) => (StatusCode::BAD_GATEWAY, Json(json!({ "detail": err }))).into_response(),
    }
}

async fn get_charts(
    State(state): State<AppState>,
    Query(params): Query<ChartsParams>,
) -> Response {
    let country = params.country.unwrap_or_else(|| "ID".to_string());
    match state.client.get_charts(&country).await {
        Ok(res) => Json(res).into_response(),
        Err(err) => (StatusCode::BAD_GATEWAY, Json(json!({ "detail": err }))).into_response(),
    }
}

async fn get_recommendations(
    State(state): State<AppState>,
    Query(params): Query<RecommendationsParams>,
) -> Response {
    let limit = params.limit.unwrap_or(18).clamp(1, 40);
    let seeds: Vec<String> = params
        .seeds
        .unwrap_or_default()
        .split(',')
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .collect();

    match state.client.get_recommendations(seeds, limit).await {
        Ok(res) => Json(res).into_response(),
        Err(err) => (StatusCode::BAD_GATEWAY, Json(json!({ "detail": err }))).into_response(),
    }
}

async fn get_lyrics(State(state): State<AppState>, Path(video_id): Path<String>) -> Response {
    let res = state.client.get_lyrics(&video_id).await;
    Json(res).into_response()
}

async fn get_shorts(
    State(state): State<AppState>,
    Query(params): Query<RecommendationsParams>,
) -> Response {
    let limit = params.limit.unwrap_or(20).clamp(1, 40);
    let seeds: Vec<String> = params
        .seeds
        .unwrap_or_default()
        .split(',')
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .collect();

    let exclude_ids: Vec<String> = params
        .exclude
        .unwrap_or_default()
        .split(',')
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .collect();

    match state
        .client
        .get_shorts_feed(seeds, limit, params.genre.as_deref(), exclude_ids)
        .await
    {
        Ok(res) => Json(res).into_response(),
        Err(err) => (StatusCode::BAD_GATEWAY, Json(json!({ "detail": err }))).into_response(),
    }
}

async fn match_music_video(
    State(state): State<AppState>,
    Query(params): Query<VideoMatchParams>,
) -> Response {
    let res = state
        .client
        .match_music_video(
            &params.video_id,
            &params.title,
            params.artist.as_deref().unwrap_or(""),
        )
        .await;
    Json(res).into_response()
}

const VIDEO_CHUNK_CAP: u64 = 1_572_864; // 1.5 MB per Range response for fast unthrottled video start
const SHORTS_AUDIO_CHUNK_CAP: u64 = 524_288; // 512 KB per Range response for instant Shorts audio start

async fn proxy_shorts_audio(
    State(state): State<AppState>,
    Path(video_id): Path<String>,
    req_headers: HeaderMap,
) -> Response {
    // Fast path: if already cached locally, serve from disk immediately
    let safe_id = sanitize_cache_id(&video_id);
    let cache_path = state.cache_dir.join(format!("{safe_id}.m4a"));
    if cache_path.exists() {
        return serve_local_audio_file(cache_path, "audio/mp4", &req_headers).await;
    }

    let mut stream = match state.client.resolve_audio_stream(&video_id).await {
        Ok(s) => s,
        Err(err) => {
            return (StatusCode::BAD_GATEWAY, Json(json!({ "detail": err }))).into_response()
        }
    };

    let range_hdr = req_headers
        .get(header::RANGE)
        .and_then(|v| v.to_str().ok())
        .map(|s| s.to_string());

    let effective_range = if let Some(ref r) = range_hdr {
        if let Some(spec) = r.strip_prefix("bytes=") {
            let mut parts = spec.split('-');
            let start = parts
                .next()
                .and_then(|v| v.parse::<u64>().ok())
                .unwrap_or(0);
            let req_end = parts.next().and_then(|v| v.parse::<u64>().ok());
            let mut end = req_end.unwrap_or_else(|| start.saturating_add(SHORTS_AUDIO_CHUNK_CAP - 1));
            if end.saturating_sub(start) >= SHORTS_AUDIO_CHUNK_CAP {
                end = start.saturating_add(SHORTS_AUDIO_CHUNK_CAP - 1);
            }
            if let Some(total) = stream.content_length.filter(|&t| t > 0) {
                end = end.min(total - 1);
            }
            format!("bytes={start}-{end}")
        } else {
            format!("bytes=0-{}", SHORTS_AUDIO_CHUNK_CAP - 1)
        }
    } else {
        let end = stream
            .content_length
            .filter(|&t| t > 0)
            .map(|t| (t - 1).min(SHORTS_AUDIO_CHUNK_CAP - 1))
            .unwrap_or(SHORTS_AUDIO_CHUNK_CAP - 1);
        format!("bytes=0-{end}")
    };

    let mut upstream = fetch_upstream(
        &state.client,
        &stream.audio_url,
        &stream.user_agent,
        Some(&effective_range),
    )
    .await;

    let needs_retry = match &upstream {
        Ok(resp) => resp.status() == StatusCode::FORBIDDEN || resp.status() == StatusCode::GONE,
        Err(_) => true,
    };

    if needs_retry {
        state.client.invalidate_stream(&video_id).await;
        if let Ok(fresh) = state.client.resolve_audio_stream(&video_id).await {
            stream = fresh;
            upstream = fetch_upstream(
                &state.client,
                &stream.audio_url,
                &stream.user_agent,
                Some(&effective_range),
            )
            .await;
        }
    }

    let resp = match upstream {
        Ok(r) if r.status().is_success() || r.status() == StatusCode::PARTIAL_CONTENT => r,
        Ok(r) => {
            return (
                StatusCode::BAD_GATEWAY,
                Json(json!({ "detail": format!("Shorts audio upstream HTTP {}", r.status()) })),
            )
                .into_response()
        }
        Err(err) => {
            return (StatusCode::BAD_GATEWAY, Json(json!({ "detail": err }))).into_response()
        }
    };

    let status = if range_hdr.is_some() || resp.status() == StatusCode::PARTIAL_CONTENT {
        StatusCode::PARTIAL_CONTENT
    } else {
        StatusCode::OK
    };

    let content_range = resp
        .headers()
        .get(header::CONTENT_RANGE)
        .and_then(|v| v.to_str().ok())
        .map(|s| s.to_string());

    let bytes = match resp.bytes().await {
        Ok(b) => b,
        Err(err) => {
            return (
                StatusCode::BAD_GATEWAY,
                Json(json!({ "detail": format!("Shorts audio read error: {err}") })),
            )
                .into_response()
        }
    };

    let mut builder = Response::builder()
        .status(status)
        .header(header::ACCEPT_RANGES, HeaderValue::from_static("bytes"))
        .header(header::CONTENT_LENGTH, bytes.len().to_string());

    if let Ok(hv) = HeaderValue::from_str(&stream.mime_type) {
        builder = builder.header(header::CONTENT_TYPE, hv);
    }
    if let Some(cr) = content_range {
        if let Ok(hv) = HeaderValue::from_str(&cr) {
            builder = builder.header(header::CONTENT_RANGE, hv);
        }
    }

    builder
        .body(Body::from(bytes))
        .unwrap_or_else(|_| (StatusCode::INTERNAL_SERVER_ERROR, "Body error").into_response())
}

async fn proxy_video(
    State(state): State<AppState>,
    Path(video_id): Path<String>,
    req_headers: HeaderMap,
) -> Response {
    let mut stream = match state.client.resolve_video_stream(&video_id).await {
        Ok(s) => s,
        Err(err) => {
            return (StatusCode::BAD_GATEWAY, Json(json!({ "detail": err }))).into_response()
        }
    };

    let range_hdr = req_headers
        .get(header::RANGE)
        .and_then(|v| v.to_str().ok())
        .map(|s| s.to_string());

    let effective_range = if let Some(ref r) = range_hdr {
        if let Some(spec) = r.strip_prefix("bytes=") {
            let mut parts = spec.split('-');
            let start = parts
                .next()
                .and_then(|v| v.parse::<u64>().ok())
                .unwrap_or(0);
            let req_end = parts.next().and_then(|v| v.parse::<u64>().ok());
            let mut end = req_end.unwrap_or_else(|| start.saturating_add(VIDEO_CHUNK_CAP - 1));
            if end.saturating_sub(start) >= VIDEO_CHUNK_CAP {
                end = start.saturating_add(VIDEO_CHUNK_CAP - 1);
            }
            if let Some(total) = stream.content_length.filter(|&t| t > 0) {
                end = end.min(total - 1);
            }
            format!("bytes={start}-{end}")
        } else {
            format!("bytes=0-{}", VIDEO_CHUNK_CAP - 1)
        }
    } else {
        let end = stream
            .content_length
            .filter(|&t| t > 0)
            .map(|t| (t - 1).min(VIDEO_CHUNK_CAP - 1))
            .unwrap_or(VIDEO_CHUNK_CAP - 1);
        format!("bytes=0-{end}")
    };

    let mut upstream = fetch_upstream(
        &state.client,
        &stream.video_url,
        &stream.user_agent,
        Some(&effective_range),
    )
    .await;

    let needs_retry = match &upstream {
        Ok(resp) => resp.status() == StatusCode::FORBIDDEN || resp.status() == StatusCode::GONE,
        Err(_) => true,
    };

    if needs_retry {
        state.client.invalidate_video_stream(&video_id).await;
        if let Ok(fresh) = state.client.resolve_video_stream(&video_id).await {
            stream = fresh;
            upstream = fetch_upstream(
                &state.client,
                &stream.video_url,
                &stream.user_agent,
                Some(&effective_range),
            )
            .await;
        }
    }

    let resp = match upstream {
        Ok(r) if r.status().is_success() || r.status() == StatusCode::PARTIAL_CONTENT => r,
        Ok(r) => {
            return (
                StatusCode::BAD_GATEWAY,
                Json(json!({ "detail": format!("Video upstream HTTP {}", r.status()) })),
            )
                .into_response()
        }
        Err(err) => {
            return (StatusCode::BAD_GATEWAY, Json(json!({ "detail": err }))).into_response()
        }
    };

    let status = if range_hdr.is_some() || resp.status() == StatusCode::PARTIAL_CONTENT {
        StatusCode::PARTIAL_CONTENT
    } else {
        StatusCode::OK
    };

    let content_range = resp
        .headers()
        .get(header::CONTENT_RANGE)
        .and_then(|v| v.to_str().ok())
        .map(|s| s.to_string());

    let bytes = match resp.bytes().await {
        Ok(b) => b,
        Err(err) => {
            return (
                StatusCode::BAD_GATEWAY,
                Json(json!({ "detail": format!("Video read error: {err}") })),
            )
                .into_response()
        }
    };

    let mut builder = Response::builder()
        .status(status)
        .header(header::ACCEPT_RANGES, HeaderValue::from_static("bytes"))
        .header(header::CONTENT_TYPE, HeaderValue::from_static("video/mp4"))
        .header(header::CONTENT_LENGTH, bytes.len().to_string());

    if let Some(cr) = content_range {
        if let Ok(hv) = HeaderValue::from_str(&cr) {
            builder = builder.header(header::CONTENT_RANGE, hv);
        }
    }

    builder
        .body(Body::from(bytes))
        .unwrap_or_else(|_| (StatusCode::INTERNAL_SERVER_ERROR, "Body error").into_response())
}

async fn get_stream_info(State(state): State<AppState>, Path(video_id): Path<String>) -> Response {
    match state.client.resolve_audio_stream(&video_id).await {
        Ok(stream) => Json(StreamInfo {
            video_id,
            title: stream.title,
            audio_url: stream.audio_url,
            mime_type: stream.mime_type,
            duration_seconds: stream.duration_seconds,
        })
        .into_response(),
        Err(err) => (StatusCode::BAD_GATEWAY, Json(json!({ "detail": err }))).into_response(),
    }
}

async fn list_offline(State(state): State<AppState>) -> Response {
    Json(state.offline.list().await).into_response()
}

async fn download_offline(
    State(state): State<AppState>,
    Json(track): Json<Track>,
) -> Response {
    match state.offline.download(&state.client, track).await {
        Ok(entry) => Json(entry).into_response(),
        Err(err) => (StatusCode::BAD_GATEWAY, Json(json!({ "detail": err }))).into_response(),
    }
}

async fn delete_offline(
    State(state): State<AppState>,
    Path(video_id): Path<String>,
) -> Response {
    match state.offline.delete(&video_id).await {
        Ok(()) => StatusCode::NO_CONTENT.into_response(),
        Err(err) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "detail": err })),
        )
            .into_response(),
    }
}

async fn serve_offline_audio(
    State(state): State<AppState>,
    Path(video_id): Path<String>,
    req_headers: HeaderMap,
) -> Response {
    let Some(entry) = state.offline.get_entry(&video_id).await else {
        return (
            StatusCode::NOT_FOUND,
            Json(json!({ "detail": "File offline tidak ditemukan" })),
        )
            .into_response();
    };
    serve_local_audio_file(
        state.offline.audio_file_path(&video_id),
        &entry.mime_type,
        &req_headers,
    )
    .await
}

async fn serve_local_audio_file(
    path: PathBuf,
    mime_type: &str,
    req_headers: &HeaderMap,
) -> Response {
    let Ok(mut file) = File::open(&path).await else {
        return (
            StatusCode::NOT_FOUND,
            Json(json!({ "detail": "File audio offline tidak ditemukan" })),
        )
            .into_response();
    };

    let Ok(meta) = file.metadata().await else {
        return (StatusCode::INTERNAL_SERVER_ERROR, "Metadata error").into_response();
    };
    let total_len = meta.len();
    if total_len == 0 {
        return (StatusCode::NO_CONTENT).into_response();
    }

    let range_str = req_headers
        .get(header::RANGE)
        .and_then(|v| v.to_str().ok());

    let (status, start, end) = if let Some(r) = range_str.and_then(|s| s.strip_prefix("bytes=")) {
        let mut parts = r.split('-');
        let s = parts
            .next()
            .and_then(|v| v.parse::<u64>().ok())
            .unwrap_or(0);
        let e = parts
            .next()
            .and_then(|v| v.parse::<u64>().ok())
            .unwrap_or(total_len - 1)
            .min(total_len - 1);
        if s <= e && s < total_len {
            (StatusCode::PARTIAL_CONTENT, s, e)
        } else {
            (StatusCode::OK, 0, total_len - 1)
        }
    } else {
        (StatusCode::OK, 0, total_len - 1)
    };

    let chunk_len = (end - start + 1) as usize;
    if file.seek(std::io::SeekFrom::Start(start)).await.is_err() {
        return (StatusCode::INTERNAL_SERVER_ERROR, "Seek error").into_response();
    }

    let mut buf = vec![0u8; chunk_len];
    if file.read_exact(&mut buf).await.is_err() {
        return (StatusCode::INTERNAL_SERVER_ERROR, "Read error").into_response();
    }

    let mut builder = Response::builder()
        .status(status)
        .header(header::ACCEPT_RANGES, HeaderValue::from_static("bytes"))
        .header(header::CONTENT_LENGTH, chunk_len.to_string());

    if let Ok(hv) = HeaderValue::from_str(mime_type) {
        builder = builder.header(header::CONTENT_TYPE, hv);
    }
    if status == StatusCode::PARTIAL_CONTENT {
        builder = builder.header(
            header::CONTENT_RANGE,
            format!("bytes {start}-{end}/{total_len}"),
        );
    }

    builder
        .body(Body::from(buf))
        .unwrap_or_else(|_| (StatusCode::INTERNAL_SERVER_ERROR, "Body error").into_response())
}

const CHUNK_SIZE: u64 = 512 * 1024; // 512 KB per YouTube range request (unthrottled)

fn sanitize_cache_id(video_id: &str) -> String {
    video_id
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '_')
        .collect()
}

fn parse_total_from_content_range(cr: &str) -> Option<u64> {
    cr.split('/').nth(1)?.trim().parse::<u64>().ok()
}

pub(crate) async fn download_parallel_chunks(
    client: &InnerTubeClient,
    url: &str,
    user_agent: &str,
    total_len: u64,
) -> Result<Vec<u8>, String> {
    let mut ranges: Vec<(usize, u64, u64)> = Vec::new();
    let mut start: u64 = 0;
    let mut idx: usize = 0;
    while start < total_len {
        let end = start.saturating_add(CHUNK_SIZE - 1).min(total_len - 1);
        ranges.push((idx, start, end));
        start = end + 1;
        idx += 1;
    }

    let num_chunks = ranges.len();
    let results: Vec<Result<(usize, Vec<u8>), String>> = stream::iter(ranges)
        .map(|(i, s, e)| {
            let client = client.clone();
            let url = url.to_string();
            let ua = user_agent.to_string();
            async move {
                let hdr = format!("bytes={s}-{e}");
                let resp = fetch_upstream(&client, &url, &ua, Some(&hdr)).await?;
                if !resp.status().is_success() && resp.status() != StatusCode::PARTIAL_CONTENT {
                    return Err(format!("Upstream HTTP {}", resp.status()));
                }
                let b = resp
                    .bytes()
                    .await
                    .map_err(|err| format!("Chunk read error: {err}"))?;
                Ok((i, b.to_vec()))
            }
        })
        .buffer_unordered(6)
        .collect()
        .await;

    let mut ordered: Vec<Option<Vec<u8>>> = vec![None; num_chunks];
    for res in results {
        let (i, chunk) = res?;
        ordered[i] = Some(chunk);
    }

    let mut full = Vec::with_capacity(total_len as usize);
    for chunk in ordered.into_iter().flatten() {
        full.extend_from_slice(&chunk);
    }
    Ok(full)
}

async fn proxy_audio(
    State(state): State<AppState>,
    Path(video_id): Path<String>,
    req_headers: HeaderMap,
) -> Response {
    // 1. Serve directly from disk if track is downloaded offline
    if let Some(entry) = state.offline.get_entry(&video_id).await {
        let path = state.offline.audio_file_path(&video_id);
        if path.exists() {
            return serve_local_audio_file(path, &entry.mime_type, &req_headers).await;
        }
    }

    let safe_id = sanitize_cache_id(&video_id);
    let cache_path = state.cache_dir.join(format!("{safe_id}.m4a"));

    // 2. Fast path: already in local stream cache -> instant exact Range serving!
    if cache_path.exists() {
        return serve_local_audio_file(cache_path, "audio/mp4", &req_headers).await;
    }

    // Serialize concurrent requests for the same video_id so we only download once
    let lock = {
        let mut map = state.inflight.lock().await;
        map.entry(video_id.clone())
            .or_insert_with(|| Arc::new(Mutex::new(())))
            .clone()
    };
    let _guard = lock.lock().await;

    // Re-check cache after acquiring lock
    if cache_path.exists() {
        return serve_local_audio_file(cache_path, "audio/mp4", &req_headers).await;
    }

    // 3. Resolve stream URL & download in parallel 512 KB chunks (~1.2s for a full song!)
    let mut stream = match state.client.resolve_audio_stream(&video_id).await {
        Ok(s) => s,
        Err(err) => {
            return (StatusCode::BAD_GATEWAY, Json(json!({ "detail": err }))).into_response()
        }
    };

    // Determine total_len (with 403/410 retry if cached stream URL expired)
    let mut total_len = stream.content_length.unwrap_or(0);
    if total_len == 0 {
        if let Ok(probe) = fetch_upstream(
            &state.client,
            &stream.audio_url,
            &stream.user_agent,
            Some("bytes=0-0"),
        )
        .await
        {
            if probe.status() == StatusCode::FORBIDDEN || probe.status() == StatusCode::GONE {
                state.client.invalidate_stream(&video_id).await;
                if let Ok(fresh) = state.client.resolve_audio_stream(&video_id).await {
                    stream = fresh;
                    total_len = stream.content_length.unwrap_or(0);
                }
            } else {
                total_len = probe
                    .headers()
                    .get(header::CONTENT_RANGE)
                    .and_then(|v| v.to_str().ok())
                    .and_then(parse_total_from_content_range)
                    .unwrap_or(0);
            }
        }
    }

    let mut downloaded = if total_len > 0 {
        download_parallel_chunks(&state.client, &stream.audio_url, &stream.user_agent, total_len)
            .await
    } else {
        Err("Ukuran audio tidak diketahui".to_string())
    };

    // Retry once with freshly resolved stream if parallel download hit 403/410
    if downloaded.is_err() {
        state.client.invalidate_stream(&video_id).await;
        if let Ok(fresh) = state.client.resolve_audio_stream(&video_id).await {
            stream = fresh;
            if let Some(len) = stream.content_length.filter(|&l| l > 0) {
                downloaded = download_parallel_chunks(
                    &state.client,
                    &stream.audio_url,
                    &stream.user_agent,
                    len,
                )
                .await;
            }
        }
    }

    let bytes = match downloaded {
        Ok(b) if !b.is_empty() => b,
        Ok(_) => {
            return (
                StatusCode::BAD_GATEWAY,
                Json(json!({ "detail": "Audio kosong dari YouTube" })),
            )
                .into_response()
        }
        Err(err) => {
            return (StatusCode::BAD_GATEWAY, Json(json!({ "detail": err }))).into_response()
        }
    };

    let tmp_path = state.cache_dir.join(format!("{safe_id}.tmp"));
    if tokio::fs::write(&tmp_path, &bytes).await.is_ok() {
        let _ = tokio::fs::rename(&tmp_path, &cache_path).await;
        return serve_local_audio_file(cache_path, &stream.mime_type, &req_headers).await;
    }

    let mut builder = Response::builder()
        .status(StatusCode::OK)
        .header(header::ACCEPT_RANGES, HeaderValue::from_static("bytes"))
        .header(header::CONTENT_LENGTH, bytes.len().to_string());
    if let Ok(hv) = HeaderValue::from_str(&stream.mime_type) {
        builder = builder.header(header::CONTENT_TYPE, hv);
    }
    builder
        .body(Body::from(bytes))
        .unwrap_or_else(|_| (StatusCode::INTERNAL_SERVER_ERROR, "Body error").into_response())
}

async fn fetch_upstream(
    client: &InnerTubeClient,
    url: &str,
    user_agent: &str,
    range: Option<&str>,
) -> Result<reqwest::Response, String> {
    let mut req = client
        .http_client()
        .get(url)
        .header(header::USER_AGENT, user_agent);
    if let Some(r) = range {
        req = req.header(header::RANGE, r);
    }
    req.send()
        .await
        .map_err(|e| format!("Audio proxy error: {e}"))
}
