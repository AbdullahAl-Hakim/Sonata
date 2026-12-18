use std::collections::HashMap;
use std::net::{SocketAddr, UdpSocket};
use std::path::PathBuf;
use std::sync::Arc;
use std::time::{SystemTime, UNIX_EPOCH};

use axum::body::Body;
use axum::extract::ws::{Message, WebSocket, WebSocketUpgrade};
use axum::extract::{Query, State};
use axum::http::{header, HeaderMap, HeaderValue, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::routing::get;
use axum::{Json, Router};
use futures_util::{SinkExt, StreamExt};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tokio::fs;
use tokio::net::TcpListener;
use tokio::sync::{mpsc, RwLock};
use tower_http::cors::{Any, CorsLayer};

pub const DEFAULT_CONNECT_PORT: u16 = 17890;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ConnectConfig {
    pub device_id: String,
    pub token: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ConnectInfo {
    pub host: String,
    pub port: u16,
    pub token: String,
    pub device_id: String,
    pub pairing_code: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct DeviceEntry {
    device_id: String,
    name: String,
    platform: String,
    is_active_player: bool,
}

struct ConnectedClient {
    info: DeviceEntry,
    tx: mpsc::UnboundedSender<String>,
}

struct HubState {
    token: String,
    clients: RwLock<HashMap<String, ConnectedClient>>,
    active_player_id: RwLock<Option<String>>,
    last_playback: RwLock<Option<String>>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct WsConnectParams {
    token: String,
    device_id: String,
    name: Option<String>,
    platform: Option<String>,
}

fn generate_token(len: usize) -> String {
    const CHARS: &[u8] = b"ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(123456789);
    let mut state = (nanos as u64) ^ (std::process::id() as u64).wrapping_mul(0x9E37_79B9_7F4A_7C15);
    let mut out = String::with_capacity(len);
    for _ in 0..len {
        state = state
            .wrapping_mul(6364136223846793005)
            .wrapping_add(1442695040888963407);
        let idx = ((state >> 33) as usize) % CHARS.len();
        out.push(CHARS[idx] as char);
    }
    out
}

pub fn detect_lan_ip() -> String {
    if let Ok(socket) = UdpSocket::bind("0.0.0.0:0") {
        if socket.connect("1.1.1.1:80").is_ok() {
            if let Ok(local_addr) = socket.local_addr() {
                let ip = local_addr.ip();
                if !ip.is_loopback() {
                    return ip.to_string();
                }
            }
        }
    }
    "127.0.0.1".to_string()
}

async fn load_or_create_config(app_data_dir: &PathBuf) -> Result<ConnectConfig, String> {
    fs::create_dir_all(app_data_dir)
        .await
        .map_err(|e| format!("Gagal membuat folder config connect: {e}"))?;
    let path = app_data_dir.join("connect.json");
    if path.exists() {
        if let Ok(raw) = fs::read_to_string(&path).await {
            if let Ok(cfg) = serde_json::from_str::<ConnectConfig>(&raw) {
                if !cfg.device_id.is_empty() && !cfg.token.is_empty() {
                    return Ok(cfg);
                }
            }
        }
    }

    let cfg = ConnectConfig {
        device_id: format!("desktop-{}", generate_token(8).to_lowercase()),
        token: generate_token(10),
    };
    let json = serde_json::to_string_pretty(&cfg)
        .map_err(|e| format!("Gagal serialize connect.json: {e}"))?;
    fs::write(&path, json)
        .await
        .map_err(|e| format!("Gagal menulis connect.json: {e}"))?;
    Ok(cfg)
}

pub async fn start_connect_hub(app_data_dir: PathBuf) -> Result<ConnectInfo, String> {
    let cfg = load_or_create_config(&app_data_dir).await?;
    let hub = Arc::new(HubState {
        token: cfg.token.clone(),
        clients: RwLock::new(HashMap::new()),
        active_player_id: RwLock::new(Some(cfg.device_id.clone())),
        last_playback: RwLock::new(None),
    });

    let cors = CorsLayer::new()
        .allow_origin(Any)
        .allow_methods(Any)
        .allow_headers(Any);

    let app = Router::new()
        .route("/api/connect/ping", get(ping))
        .route("/api/connect/silent", get(silent_wav))
        .route("/ws/connect", get(ws_handler))
        .layer(cors)
        .with_state(hub);

    let listener = match TcpListener::bind(SocketAddr::from(([0, 0, 0, 0], DEFAULT_CONNECT_PORT)))
        .await
    {
        Ok(l) => l,
        Err(_) => TcpListener::bind(SocketAddr::from(([0, 0, 0, 0], 0)))
            .await
            .map_err(|e| format!("Gagal bind Sonata Connect hub: {e}"))?,
    };

    let port = listener
        .local_addr()
        .map_err(|e| format!("Gagal membaca port Sonata Connect: {e}"))?
        .port();

    tokio::spawn(async move {
        if let Err(e) = axum::serve(listener, app).await {
            eprintln!("Sonata Connect hub error: {e}");
        }
    });

    let host = detect_lan_ip();
    let pairing_code = format!("sonata://{host}:{port}?token={}", cfg.token);

    Ok(ConnectInfo {
        host,
        port,
        token: cfg.token,
        device_id: cfg.device_id,
        pairing_code,
    })
}

async fn ping() -> impl IntoResponse {
    Json(json!({ "status": "ok", "service": "sonata-connect" }))
}

#[derive(Deserialize)]
struct SilentParams {
    duration: Option<u32>,
    token: String,
}

fn build_wav_header(data_len: u32, sample_rate: u32) -> [u8; 44] {
    let mut h = [0u8; 44];
    let file_size = 36u32.saturating_add(data_len);
    h[0..4].copy_from_slice(b"RIFF");
    h[4..8].copy_from_slice(&file_size.to_le_bytes());
    h[8..12].copy_from_slice(b"WAVE");
    h[12..16].copy_from_slice(b"fmt ");
    h[16..20].copy_from_slice(&16u32.to_le_bytes()); // PCM chunk size
    h[20..22].copy_from_slice(&1u16.to_le_bytes()); // PCM format
    h[22..24].copy_from_slice(&1u16.to_le_bytes()); // 1 channel (mono)
    h[24..28].copy_from_slice(&sample_rate.to_le_bytes());
    h[28..32].copy_from_slice(&sample_rate.to_le_bytes()); // byte rate (8-bit mono)
    h[32..34].copy_from_slice(&1u16.to_le_bytes()); // block align
    h[34..36].copy_from_slice(&8u16.to_le_bytes()); // 8 bits per sample
    h[36..40].copy_from_slice(b"data");
    h[40..44].copy_from_slice(&data_len.to_le_bytes());
    h
}

async fn silent_wav(
    State(hub): State<Arc<HubState>>,
    Query(params): Query<SilentParams>,
    req_headers: HeaderMap,
) -> Response {
    if params.token != hub.token {
        return (StatusCode::UNAUTHORIZED, "Invalid token").into_response();
    }

    let sample_rate: u32 = 8000;
    let duration_sec = params.duration.unwrap_or(180).clamp(1, 7200);
    let data_len: u32 = duration_sec.saturating_mul(sample_rate);
    let total_len: u64 = 44 + (data_len as u64);
    let wav_hdr = build_wav_header(data_len, sample_rate);

    let range_str = req_headers
        .get(header::RANGE)
        .and_then(|v| v.to_str().ok());

    let (status, start, end) = if let Some(r) = range_str.and_then(|s| s.strip_prefix("bytes=")) {
        let mut parts = r.split('-');
        let s = parts
            .next()
            .and_then(|v| v.trim().parse::<u64>().ok())
            .unwrap_or(0)
            .min(total_len - 1);
        let e = parts
            .next()
            .and_then(|v| v.trim().parse::<u64>().ok())
            .unwrap_or(total_len - 1)
            .min(total_len - 1);
        if s <= e {
            (StatusCode::PARTIAL_CONTENT, s, e)
        } else {
            (StatusCode::OK, 0, total_len - 1)
        }
    } else {
        (StatusCode::OK, 0, total_len - 1)
    };

    let len = (end - start + 1) as usize;
    let mut out = vec![0x80u8; len]; // 0x80 = silence in 8-bit unsigned PCM
    if start < 44 {
        let hdr_start = start as usize;
        let hdr_copy = (44 - hdr_start).min(len);
        out[..hdr_copy].copy_from_slice(&wav_hdr[hdr_start..hdr_start + hdr_copy]);
    }

    let mut builder = Response::builder()
        .status(status)
        .header(header::CONTENT_TYPE, HeaderValue::from_static("audio/wav"))
        .header(header::ACCEPT_RANGES, HeaderValue::from_static("bytes"))
        .header(header::CONTENT_LENGTH, len.to_string());

    if status == StatusCode::PARTIAL_CONTENT {
        builder = builder.header(
            header::CONTENT_RANGE,
            format!("bytes {start}-{end}/{total_len}"),
        );
    }

    builder
        .body(Body::from(out))
        .unwrap_or_else(|_| (StatusCode::INTERNAL_SERVER_ERROR, "Body error").into_response())
}

async fn ws_handler(
    ws: WebSocketUpgrade,
    State(hub): State<Arc<HubState>>,
    Query(params): Query<WsConnectParams>,
) -> Response {
    if params.token != hub.token {
        return (
            StatusCode::UNAUTHORIZED,
            Json(json!({ "detail": "Token pairing tidak valid" })),
        )
            .into_response();
    }

    let device_id = params.device_id.trim().to_string();
    if device_id.is_empty() {
        return (
            StatusCode::BAD_REQUEST,
            Json(json!({ "detail": "deviceId wajib diisi" })),
        )
            .into_response();
    }

    let name = params
        .name
        .filter(|n| !n.trim().is_empty())
        .unwrap_or_else(|| "Sonata Device".to_string());
    let platform = params
        .platform
        .filter(|p| p == "desktop" || p == "mobile")
        .unwrap_or_else(|| "mobile".to_string());

    ws.on_upgrade(move |socket| handle_socket(socket, hub, device_id, name, platform))
}

async fn broadcast_devices(hub: &Arc<HubState>) {
    let active_id = hub.active_player_id.read().await.clone();
    let clients = hub.clients.read().await;
    let devices: Vec<DeviceEntry> = clients
        .values()
        .map(|c| DeviceEntry {
            device_id: c.info.device_id.clone(),
            name: c.info.name.clone(),
            platform: c.info.platform.clone(),
            is_active_player: active_id.as_deref() == Some(c.info.device_id.as_str()),
        })
        .collect();

    let payload = json!({
        "type": "devices",
        "devices": devices,
        "activePlayerId": active_id
    })
    .to_string();

    for c in clients.values() {
        let _ = c.tx.send(payload.clone());
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct EqualizerState {
    available: bool,
    bands: [i32; 10],
    preset: String,
    pending: bool,
}

impl EqualizerState {
    fn unavailable() -> Self {
        Self {
            available: false,
            bands: [0; 10],
            preset: "Flat".to_string(),
            pending: false,
        }
    }
}

fn find_equalizer_script() -> Option<PathBuf> {
    #[cfg(not(target_os = "linux"))]
    {
        return None;
    }

    #[cfg(target_os = "linux")]
    {
        if let Ok(custom) = std::env::var("SONATA_EQ_SCRIPT") {
            let p = PathBuf::from(custom);
            if p.is_file() {
                return Some(p);
            }
        }
        let data_home = std::env::var("XDG_DATA_HOME")
            .ok()
            .filter(|v| !v.trim().is_empty())
            .map(PathBuf::from)
            .or_else(|| {
                std::env::var("HOME")
                    .ok()
                    .map(|h| PathBuf::from(h).join(".local/share"))
            })?;
        let candidate = data_home.join("serpantinum/src/quickshell/media/equalizer.sh");
        if candidate.is_file() {
            Some(candidate)
        } else {
            None
        }
    }
}

async fn read_equalizer_state() -> EqualizerState {
    let Some(script) = find_equalizer_script() else {
        return EqualizerState::unavailable();
    };
    let output = match tokio::process::Command::new("bash")
        .arg(&script)
        .arg("get")
        .output()
        .await
    {
        Ok(out) if out.status.success() => out,
        _ => return EqualizerState::unavailable(),
    };

    let raw = String::from_utf8_lossy(&output.stdout);
    let Ok(val) = serde_json::from_str::<Value>(raw.trim()) else {
        return EqualizerState {
            available: true,
            bands: [0; 10],
            preset: "Flat".to_string(),
            pending: false,
        };
    };

    let mut bands = [0i32; 10];
    for i in 0..10 {
        let key = format!("b{}", i + 1);
        let parsed = match val.get(&key) {
            Some(Value::Number(n)) => n.as_f64().map(|f| f.round() as i32),
            Some(Value::String(s)) => s.trim().parse::<f64>().ok().map(|f| f.round() as i32),
            _ => None,
        };
        bands[i] = parsed.unwrap_or(0).clamp(-12, 12);
    }

    let preset = val
        .get("preset")
        .and_then(|v| v.as_str())
        .unwrap_or("Flat")
        .to_string();
    let pending = val
        .get("pending")
        .and_then(|v| v.as_bool())
        .unwrap_or(false);

    EqualizerState {
        available: true,
        bands,
        preset,
        pending,
    }
}

async fn run_equalizer_cmd(args: &[&str]) -> bool {
    let Some(script) = find_equalizer_script() else {
        return false;
    };
    let mut cmd = tokio::process::Command::new("bash");
    cmd.arg(&script);
    for a in args {
        cmd.arg(a);
    }
    matches!(cmd.status().await, Ok(s) if s.success())
}

async fn broadcast_equalizer_state(hub: &Arc<HubState>) {
    let state = read_equalizer_state().await;
    let payload = json!({
        "type": "eq_state",
        "state": state,
    })
    .to_string();
    let clients = hub.clients.read().await;
    for c in clients.values() {
        let _ = c.tx.send(payload.clone());
    }
}

async fn handle_socket(
    socket: WebSocket,
    hub: Arc<HubState>,
    device_id: String,
    name: String,
    platform: String,
) {
    let (mut ws_tx, mut ws_rx) = socket.split();
    let (tx, mut rx) = mpsc::unbounded_channel::<String>();

    {
        let mut active = hub.active_player_id.write().await;
        if active.is_none() {
            *active = Some(device_id.clone());
        }
    }

    {
        let mut clients = hub.clients.write().await;
        // Evict stale duplicate connections with same deviceId or legacy default mobile-sonata ID
        clients.retain(|id, existing| {
            id != &device_id
                && !(platform == "mobile"
                    && existing.info.platform == "mobile"
                    && existing.info.name == name)
        });
        clients.insert(
            device_id.clone(),
            ConnectedClient {
                info: DeviceEntry {
                    device_id: device_id.clone(),
                    name,
                    platform,
                    is_active_player: false,
                },
                tx: tx.clone(),
            },
        );
    }

    let send_task = tokio::spawn(async move {
        while let Some(msg) = rx.recv().await {
            if ws_tx.send(Message::Text(msg.into())).await.is_err() {
                break;
            }
        }
    });

    broadcast_devices(&hub).await;

    // Send latest playback snapshot to newly connected client
    if let Some(last) = hub.last_playback.read().await.clone() {
        let _ = tx.send(last);
    }

    // Send current laptop Equalizer state to newly connected client
    let initial_eq = read_equalizer_state().await;
    let _ = tx.send(
        json!({
            "type": "eq_state",
            "state": initial_eq,
        })
        .to_string(),
    );

    while let Some(Ok(msg)) = ws_rx.next().await {
        let text = match msg {
            Message::Text(t) => t.to_string(),
            Message::Close(_) => break,
            _ => continue,
        };

        let Ok(parsed) = serde_json::from_str::<Value>(&text) else {
            continue;
        };
        let msg_type = parsed.get("type").and_then(|v| v.as_str()).unwrap_or("");

        match msg_type {
            "set_active_player" => {
                if let Some(new_id) = parsed.get("deviceId").and_then(|v| v.as_str()) {
                    {
                        let mut active = hub.active_player_id.write().await;
                        *active = Some(new_id.to_string());
                    }
                    broadcast_devices(&hub).await;
                }
            }
            "kick_device" => {
                if let Some(target_id) = parsed.get("deviceId").and_then(|v| v.as_str()) {
                    {
                        let mut clients = hub.clients.write().await;
                        clients.remove(target_id);
                        let mut active = hub.active_player_id.write().await;
                        if active.as_deref() == Some(target_id) {
                            *active = clients.keys().next().cloned();
                        }
                    }
                    broadcast_devices(&hub).await;
                }
            }
            "playback_state" => {
                {
                    let mut last = hub.last_playback.write().await;
                    *last = Some(text.clone());
                }
                let clients = hub.clients.read().await;
                for (id, client) in clients.iter() {
                    if id != &device_id {
                        let _ = client.tx.send(text.clone());
                    }
                }
            }
            "command" => {
                let target_id = parsed
                    .get("targetDeviceId")
                    .and_then(|v| v.as_str())
                    .map(|s| s.to_string());
                let active_id = hub.active_player_id.read().await.clone();
                let dest = target_id.or(active_id);

                let clients = hub.clients.read().await;
                if let Some(ref dest_id) = dest {
                    if let Some(client) = clients.get(dest_id) {
                        let _ = client.tx.send(text.clone());
                    }
                } else {
                    for (id, client) in clients.iter() {
                        if id != &device_id {
                            let _ = client.tx.send(text.clone());
                        }
                    }
                }
            }
            "library_sync" => {
                let clients = hub.clients.read().await;
                for (id, client) in clients.iter() {
                    if id != &device_id {
                        let _ = client.tx.send(text.clone());
                    }
                }
            }
            "eq_get" => {
                let state = read_equalizer_state().await;
                let _ = tx.send(
                    json!({
                        "type": "eq_state",
                        "state": state,
                    })
                    .to_string(),
                );
            }
            "eq_set_band" => {
                let band = parsed
                    .get("band")
                    .and_then(|v| v.as_i64())
                    .unwrap_or(0);
                let value = parsed
                    .get("value")
                    .and_then(|v| v.as_f64())
                    .map(|f| f.round() as i32)
                    .unwrap_or(0)
                    .clamp(-12, 12);
                let apply_now = parsed
                    .get("apply")
                    .and_then(|v| v.as_bool())
                    .unwrap_or(true);
                if (1..=10).contains(&band) {
                    let b_str = band.to_string();
                    let v_str = value.to_string();
                    if run_equalizer_cmd(&["set_band", &b_str, &v_str]).await && apply_now {
                        let _ = run_equalizer_cmd(&["apply"]).await;
                    }
                    broadcast_equalizer_state(&hub).await;
                }
            }
            "eq_apply" => {
                let _ = run_equalizer_cmd(&["apply"]).await;
                broadcast_equalizer_state(&hub).await;
            }
            "eq_preset" => {
                if let Some(preset) = parsed.get("preset").and_then(|v| v.as_str()) {
                    const ALLOWED: &[&str] = &[
                        "Flat", "Bass", "Treble", "Vocal", "Pop", "Rock", "Jazz", "Classic",
                    ];
                    if ALLOWED.contains(&preset) {
                        let _ = run_equalizer_cmd(&["preset", preset]).await;
                        broadcast_equalizer_state(&hub).await;
                    }
                }
            }
            _ => {}
        }
    }

    {
        let mut clients = hub.clients.write().await;
        clients.remove(&device_id);
        let mut active = hub.active_player_id.write().await;
        if active.as_deref() == Some(device_id.as_str()) {
            *active = clients.keys().next().cloned();
        }
    }

    broadcast_devices(&hub).await;
    send_task.abort();
}
