use std::collections::{HashMap, HashSet};
use std::sync::{Arc, OnceLock};
use std::time::{Duration, Instant};

use regex::Regex;
use reqwest::Client;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tokio::sync::RwLock;

const YTM_BASE: &str = "https://music.youtube.com/youtubei/v1";
const PLAYER_URL: &str = "https://www.youtube.com/youtubei/v1/player?prettyPrint=false";
const VISITOR_URL: &str = "https://www.youtube.com/youtubei/v1/visitor_id?prettyPrint=false";

const WEB_REMIX_UA: &str = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const VISIONOS_UA: &str = "Mozilla/5.0 (Macintosh; Intel Mac OS X 15_7_3) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15";
const IOS_UA: &str = "com.google.ios.youtube/20.10.4 (iPhone16,2; U; CPU iOS 18_3_2 like Mac OS X;)";

const STREAM_CACHE_TTL: Duration = Duration::from_secs(25 * 60);
const VISITOR_CACHE_TTL: Duration = Duration::from_secs(60 * 60);

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Track {
    pub video_id: String,
    pub title: String,
    pub artists: Vec<String>,
    pub album: Option<String>,
    pub album_id: Option<String>,
    pub duration: Option<String>,
    pub duration_seconds: Option<u64>,
    pub thumbnail: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AlbumSummary {
    pub browse_id: String,
    pub title: String,
    pub artists: Vec<String>,
    pub year: Option<String>,
    #[serde(rename = "type")]
    pub album_type: Option<String>,
    pub thumbnail: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AlbumDetail {
    pub browse_id: String,
    pub title: String,
    pub artists: Vec<String>,
    pub year: Option<String>,
    #[serde(rename = "type")]
    pub album_type: Option<String>,
    pub description: Option<String>,
    pub track_count: Option<usize>,
    pub duration: Option<String>,
    pub thumbnail: String,
    pub tracks: Vec<Track>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchResponse {
    pub query: String,
    pub tracks: Vec<Track>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AlbumSearchResponse {
    pub query: String,
    pub albums: Vec<AlbumSummary>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ChartsResponse {
    pub country: String,
    pub tracks: Vec<Track>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RecommendationsResponse {
    pub seeds: Vec<String>,
    pub tracks: Vec<Track>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LyricsResponse {
    pub video_id: String,
    pub lyrics: Option<String>,
    pub source: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StreamInfo {
    pub video_id: String,
    pub title: String,
    pub audio_url: String,
    pub mime_type: String,
    pub duration_seconds: Option<u64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ArtistSummary {
    pub browse_id: String,
    pub name: String,
    pub subscribers: Option<String>,
    pub thumbnail: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ArtistDetail {
    pub browse_id: String,
    pub name: String,
    pub subscribers: Option<String>,
    pub description: Option<String>,
    pub thumbnail: String,
    pub top_tracks: Vec<Track>,
    pub albums: Vec<AlbumSummary>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ArtistSearchResponse {
    pub query: String,
    pub artists: Vec<ArtistSummary>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ShortClip {
    #[serde(flatten)]
    pub track: Track,
    pub clip_start_seconds: u64,
    pub clip_duration_seconds: u64,
    pub views_text: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ShortsFeedResponse {
    pub clips: Vec<ShortClip>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VideoMatchResponse {
    pub source_video_id: String,
    pub matched_video_id: Option<String>,
    pub title: Option<String>,
    pub duration_seconds: Option<u64>,
    pub has_video: bool,
}

#[derive(Debug, Clone)]
pub struct ResolvedStream {
    pub title: String,
    pub audio_url: String,
    pub mime_type: String,
    pub duration_seconds: Option<u64>,
    pub content_length: Option<u64>,
    pub user_agent: String,
    pub expires_at: Instant,
}

#[derive(Debug, Clone)]
pub struct ResolvedVideoStream {
    pub video_url: String,
    pub duration_seconds: Option<u64>,
    pub content_length: Option<u64>,
    pub width: u64,
    pub height: u64,
    pub user_agent: String,
    pub expires_at: Instant,
}

struct CachedVisitor {
    value: String,
    expires_at: Instant,
}

#[derive(Clone)]
pub struct InnerTubeClient {
    http: Client,
    visitor_cache: Arc<RwLock<Option<CachedVisitor>>>,
    stream_cache: Arc<RwLock<HashMap<String, ResolvedStream>>>,
    video_cache: Arc<RwLock<HashMap<String, ResolvedVideoStream>>>,
    video_match_cache: Arc<RwLock<HashMap<String, VideoMatchResponse>>>,
}

fn duration_regex() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| Regex::new(r"^\d{1,2}:\d{2}(:\d{2})?$").unwrap())
}

fn year_regex() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| Regex::new(r"^(19|20)\d{2}$").unwrap())
}

fn parse_duration_seconds(duration: &str) -> Option<u64> {
    let parts: Vec<u64> = duration
        .split(':')
        .map(|p| p.trim().parse::<u64>().ok())
        .collect::<Option<Vec<_>>>()?;
    match parts.as_slice() {
        [m, s] => Some(m * 60 + s),
        [h, m, s] => Some(h * 3600 + m * 60 + s),
        _ => None,
    }
}

fn pick_best_thumb(thumbnails: Option<&Value>) -> String {
    let Some(arr) = thumbnails.and_then(|v| v.as_array()) else {
        return String::new();
    };
    arr.iter()
        .max_by_key(|t| t.get("width").and_then(|w| w.as_u64()).unwrap_or(0))
        .and_then(|t| t.get("url"))
        .and_then(|u| u.as_str())
        .unwrap_or("")
        .to_string()
}

fn get_runs_text(obj: Option<&Value>) -> String {
    let Some(val) = obj else {
        return String::new();
    };
    if let Some(s) = val.as_str() {
        return s.to_string();
    }
    if let Some(s) = val.get("simpleText").and_then(|v| v.as_str()) {
        return s.to_string();
    }
    if let Some(runs) = val.get("runs").and_then(|v| v.as_array()) {
        let mut out = String::new();
        for run in runs {
            if let Some(t) = run.get("text").and_then(|v| v.as_str()) {
                out.push_str(t);
            }
        }
        return out;
    }
    String::new()
}

fn collect_by_key<'a>(root: &'a Value, target_key: &str, out: &mut Vec<&'a Value>) {
    match root {
        Value::Object(map) => {
            for (k, v) in map {
                if k == target_key {
                    out.push(v);
                } else {
                    collect_by_key(v, target_key, out);
                }
            }
        }
        Value::Array(arr) => {
            for item in arr {
                collect_by_key(item, target_key, out);
            }
        }
        _ => {}
    }
}

struct ParsedMeta {
    title: String,
    artists: Vec<String>,
    album: Option<String>,
    album_id: Option<String>,
    duration: Option<String>,
    year: Option<String>,
}

fn parse_flex_columns(renderer: &Value) -> ParsedMeta {
    let cols = renderer
        .get("flexColumns")
        .and_then(|v| v.as_array())
        .map(|a| a.as_slice())
        .unwrap_or(&[]);

    let title = cols
        .first()
        .and_then(|c| c.pointer("/musicResponsiveListItemFlexColumnRenderer/text"))
        .map(|t| get_runs_text(Some(t)))
        .unwrap_or_default();

    let sub_runs = cols
        .get(1)
        .and_then(|c| c.pointer("/musicResponsiveListItemFlexColumnRenderer/text/runs"))
        .and_then(|v| v.as_array())
        .map(|a| a.as_slice())
        .unwrap_or(&[]);

    let mut artists = Vec::new();
    let mut album: Option<String> = None;
    let mut album_id: Option<String> = None;
    let mut duration: Option<String> = None;
    let mut year: Option<String> = None;

    for run in sub_runs {
        let text = run
            .get("text")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .trim();
        if text.is_empty() || matches!(text, "•" | "," | "&") {
            continue;
        }

        let browse_id = run
            .pointer("/navigationEndpoint/browseEndpoint/browseId")
            .and_then(|v| v.as_str());
        let page_type = run
            .pointer("/navigationEndpoint/browseEndpoint/browseEndpointContextSupportedConfigs/browseEndpointContextMusicConfig/pageType")
            .and_then(|v| v.as_str());

        if page_type == Some("MUSIC_PAGE_TYPE_ALBUM")
            || browse_id.is_some_and(|b| b.starts_with("MPREb_"))
        {
            album = Some(text.to_string());
            album_id = browse_id.map(|s| s.to_string());
        } else if page_type == Some("MUSIC_PAGE_TYPE_ARTIST")
            || browse_id.is_some_and(|b| b.starts_with("UC"))
        {
            artists.push(text.to_string());
        } else if duration_regex().is_match(text) {
            duration = Some(text.to_string());
        } else if year_regex().is_match(text) {
            year = Some(text.to_string());
        } else if artists.is_empty() && !matches!(text, "Song" | "Video" | "Album" | "Single" | "EP")
        {
            artists.push(text.to_string());
        }
    }

    if let Some(fixed_cols) = renderer.get("fixedColumns").and_then(|v| v.as_array()) {
        for fc in fixed_cols {
            let txt = get_runs_text(fc.pointer("/musicResponsiveListItemFixedColumnRenderer/text"));
            let txt = txt.trim();
            if duration_regex().is_match(txt) {
                duration = Some(txt.to_string());
            }
        }
    }

    ParsedMeta {
        title,
        artists,
        album,
        album_id,
        duration,
        year,
    }
}

fn extract_video_id(renderer: &Value) -> Option<String> {
    if let Some(id) = renderer
        .pointer("/playlistItemData/videoId")
        .and_then(|v| v.as_str())
    {
        if !id.is_empty() {
            return Some(id.to_string());
        }
    }
    if let Some(id) = renderer
        .pointer("/overlay/musicItemThumbnailOverlayRenderer/content/musicPlayButtonRenderer/playNavigationEndpoint/watchEndpoint/videoId")
        .and_then(|v| v.as_str())
    {
        if !id.is_empty() {
            return Some(id.to_string());
        }
    }
    if let Some(id) = renderer
        .pointer("/flexColumns/0/musicResponsiveListItemFlexColumnRenderer/text/runs/0/navigationEndpoint/watchEndpoint/videoId")
        .and_then(|v| v.as_str())
    {
        if !id.is_empty() {
            return Some(id.to_string());
        }
    }
    None
}

impl InnerTubeClient {
    pub fn new() -> Self {
        let http = Client::builder()
            .connect_timeout(Duration::from_secs(15))
            .build()
            .expect("failed to build reqwest client");

        Self {
            http,
            visitor_cache: Arc::new(RwLock::new(None)),
            stream_cache: Arc::new(RwLock::new(HashMap::new())),
            video_cache: Arc::new(RwLock::new(HashMap::new())),
            video_match_cache: Arc::new(RwLock::new(HashMap::new())),
        }
    }

    pub fn http_client(&self) -> &Client {
        &self.http
    }

    async fn ytm_post(&self, endpoint: &str, mut payload: Value) -> Result<Value, String> {
        let context = json!({
            "client": {
                "clientName": "WEB_REMIX",
                "clientVersion": "1.20250101.01.00",
                "hl": "en",
                "gl": "ID"
            }
        });

        if let Some(map) = payload.as_object_mut() {
            map.insert("context".to_string(), context);
        }

        let url = format!("{YTM_BASE}/{endpoint}?prettyPrint=false");
        let res = self
            .http
            .post(&url)
            .header("Content-Type", "application/json")
            .header("Origin", "https://music.youtube.com")
            .header("Referer", "https://music.youtube.com/")
            .header("User-Agent", WEB_REMIX_UA)
            .json(&payload)
            .send()
            .await
            .map_err(|e| format!("Network error: {e}"))?;

        if !res.status().is_success() {
            return Err(format!("YouTube Music error ({})", res.status()));
        }

        res.json::<Value>()
            .await
            .map_err(|e| format!("Invalid JSON from YouTube Music: {e}"))
    }

    pub async fn search_songs(&self, query: &str, limit: usize) -> Result<SearchResponse, String> {
        let data = self
            .ytm_post(
                "search",
                json!({
                    "query": query,
                    "params": "EgWKAQIIAWoKEAkQBRAKEAMQBA%3D%3D"
                }),
            )
            .await?;

        let mut renderers = Vec::new();
        collect_by_key(&data, "musicResponsiveListItemRenderer", &mut renderers);

        let mut seen = HashSet::new();
        let mut tracks = Vec::new();

        for r in renderers {
            let Some(video_id) = extract_video_id(r) else {
                continue;
            };
            if !seen.insert(video_id.clone()) {
                continue;
            }

            let meta = parse_flex_columns(r);
            let thumbnail = pick_best_thumb(
                r.pointer("/thumbnail/musicThumbnailRenderer/thumbnail/thumbnails"),
            );
            let duration_seconds = meta.duration.as_deref().and_then(parse_duration_seconds);

            tracks.push(Track {
                video_id,
                title: if meta.title.is_empty() {
                    "Untitled".to_string()
                } else {
                    meta.title
                },
                artists: meta.artists,
                album: meta.album,
                album_id: meta.album_id,
                duration: meta.duration,
                duration_seconds,
                thumbnail,
            });

            if tracks.len() >= limit {
                break;
            }
        }

        Ok(SearchResponse {
            query: query.to_string(),
            tracks,
        })
    }

    pub async fn search_albums(
        &self,
        query: &str,
        limit: usize,
    ) -> Result<AlbumSearchResponse, String> {
        let data = self
            .ytm_post(
                "search",
                json!({
                    "query": query,
                    "params": "EgWKAQIYAWoKEAkQBRAKEAMQBA%3D%3D"
                }),
            )
            .await?;

        let mut renderers = Vec::new();
        collect_by_key(&data, "musicResponsiveListItemRenderer", &mut renderers);

        let mut seen = HashSet::new();
        let mut albums = Vec::new();

        for r in renderers {
            let Some(browse_id) = r
                .pointer("/navigationEndpoint/browseEndpoint/browseId")
                .and_then(|v| v.as_str())
                .filter(|s| !s.is_empty())
            else {
                continue;
            };
            if !seen.insert(browse_id.to_string()) {
                continue;
            }

            let meta = parse_flex_columns(r);
            let thumbnail = pick_best_thumb(
                r.pointer("/thumbnail/musicThumbnailRenderer/thumbnail/thumbnails"),
            );

            albums.push(AlbumSummary {
                browse_id: browse_id.to_string(),
                title: if meta.title.is_empty() {
                    "Untitled Album".to_string()
                } else {
                    meta.title
                },
                artists: meta.artists,
                year: meta.year,
                album_type: Some("Album".to_string()),
                thumbnail,
            });

            if albums.len() >= limit {
                break;
            }
        }

        Ok(AlbumSearchResponse {
            query: query.to_string(),
            albums,
        })
    }

    pub async fn get_album(&self, browse_id: &str) -> Result<AlbumDetail, String> {
        let data = self
            .ytm_post("browse", json!({ "browseId": browse_id }))
            .await?;

        let mut resp_headers = Vec::new();
        collect_by_key(&data, "musicResponsiveHeaderRenderer", &mut resp_headers);
        let mut detail_headers = Vec::new();
        collect_by_key(&data, "musicDetailHeaderRenderer", &mut detail_headers);

        let header = resp_headers
            .first()
            .copied()
            .or_else(|| detail_headers.first().copied());

        let title = header
            .and_then(|h| h.get("title"))
            .map(|t| get_runs_text(Some(t)))
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| "Untitled Album".to_string());

        let thumbnail = header
            .map(|h| {
                let t1 = pick_best_thumb(
                    h.pointer("/thumbnail/musicThumbnailRenderer/thumbnail/thumbnails"),
                );
                if !t1.is_empty() {
                    t1
                } else {
                    pick_best_thumb(
                        h.pointer("/thumbnail/croppedSquareThumbnailRenderer/thumbnail/thumbnails"),
                    )
                }
            })
            .unwrap_or_default();

        let description = header
            .and_then(|h| h.get("description"))
            .map(|d| get_runs_text(Some(d)))
            .filter(|s| !s.trim().is_empty());

        let mut artists = Vec::new();
        let mut year: Option<String> = None;

        if let Some(h) = header {
            let mut combined_runs = Vec::new();
            if let Some(r) = h
                .pointer("/straplineTextOne/runs")
                .and_then(|v| v.as_array())
            {
                combined_runs.extend(r.iter());
            }
            if let Some(r) = h.pointer("/subtitle/runs").and_then(|v| v.as_array()) {
                combined_runs.extend(r.iter());
            }

            for run in combined_runs {
                let text = run
                    .get("text")
                    .and_then(|v| v.as_str())
                    .unwrap_or("")
                    .trim();
                if text.is_empty() || matches!(text, "•" | ",") {
                    continue;
                }
                if year_regex().is_match(text) {
                    year = Some(text.to_string());
                } else if !matches!(text, "Album" | "Single" | "EP")
                    && !artists.iter().any(|a| a == text)
                    && artists.len() < 3
                {
                    artists.push(text.to_string());
                }
            }
        }

        let mut renderers = Vec::new();
        collect_by_key(&data, "musicResponsiveListItemRenderer", &mut renderers);

        let mut seen = HashSet::new();
        let mut tracks = Vec::new();

        for r in renderers {
            let Some(video_id) = extract_video_id(r) else {
                continue;
            };
            if !seen.insert(video_id.clone()) {
                continue;
            }

            let meta = parse_flex_columns(r);
            let thumb_candidate = pick_best_thumb(
                r.pointer("/thumbnail/musicThumbnailRenderer/thumbnail/thumbnails"),
            );
            let thumb = if thumb_candidate.is_empty() {
                thumbnail.clone()
            } else {
                thumb_candidate
            };
            let duration_seconds = meta.duration.as_deref().and_then(parse_duration_seconds);

            tracks.push(Track {
                video_id,
                title: if meta.title.is_empty() {
                    "Untitled".to_string()
                } else {
                    meta.title
                },
                artists: if meta.artists.is_empty() {
                    artists.clone()
                } else {
                    meta.artists
                },
                album: Some(title.clone()),
                album_id: Some(browse_id.to_string()),
                duration: meta.duration,
                duration_seconds,
                thumbnail: thumb,
            });
        }

        Ok(AlbumDetail {
            browse_id: browse_id.to_string(),
            title,
            artists,
            year,
            album_type: Some("Album".to_string()),
            description,
            track_count: Some(tracks.len()),
            duration: None,
            thumbnail,
            tracks,
        })
    }

    pub async fn search_artists(
        &self,
        query: &str,
        limit: usize,
    ) -> Result<ArtistSearchResponse, String> {
        let data = self
            .ytm_post(
                "search",
                json!({
                    "query": query,
                    "params": "EgWKAQIgAWoKEAkQBRAKEAMQBA%3D%3D"
                }),
            )
            .await?;

        let mut renderers = Vec::new();
        collect_by_key(&data, "musicResponsiveListItemRenderer", &mut renderers);

        let mut seen = HashSet::new();
        let mut artists = Vec::new();

        for r in renderers {
            let Some(browse_id) = r
                .pointer("/navigationEndpoint/browseEndpoint/browseId")
                .and_then(|v| v.as_str())
                .filter(|s| !s.is_empty())
            else {
                continue;
            };
            if !seen.insert(browse_id.to_string()) {
                continue;
            }

            let cols = r
                .get("flexColumns")
                .and_then(|v| v.as_array())
                .map(|a| a.as_slice())
                .unwrap_or(&[]);

            let name = cols
                .first()
                .and_then(|c| c.pointer("/musicResponsiveListItemFlexColumnRenderer/text"))
                .map(|t| get_runs_text(Some(t)))
                .unwrap_or_default()
                .trim()
                .to_string();
            if name.is_empty() {
                continue;
            }

            let sub_text = cols
                .get(1)
                .and_then(|c| c.pointer("/musicResponsiveListItemFlexColumnRenderer/text"))
                .map(|t| get_runs_text(Some(t)))
                .unwrap_or_default();
            let subscribers = sub_text
                .split('•')
                .map(|s| s.trim())
                .find(|s| !s.is_empty() && !s.eq_ignore_ascii_case("artist"))
                .map(|s| s.to_string());

            let thumbnail = pick_best_thumb(
                r.pointer("/thumbnail/musicThumbnailRenderer/thumbnail/thumbnails"),
            );

            artists.push(ArtistSummary {
                browse_id: browse_id.to_string(),
                name,
                subscribers,
                thumbnail,
            });

            if artists.len() >= limit {
                break;
            }
        }

        Ok(ArtistSearchResponse {
            query: query.to_string(),
            artists,
        })
    }

    pub async fn get_artist(&self, browse_id: &str) -> Result<ArtistDetail, String> {
        let data = self
            .ytm_post("browse", json!({ "browseId": browse_id }))
            .await?;

        let mut immersive = Vec::new();
        collect_by_key(&data, "musicImmersiveHeaderRenderer", &mut immersive);
        let mut visual = Vec::new();
        collect_by_key(&data, "musicVisualHeaderRenderer", &mut visual);
        let mut basic = Vec::new();
        collect_by_key(&data, "musicHeaderRenderer", &mut basic);

        let header = immersive
            .first()
            .copied()
            .or_else(|| visual.first().copied())
            .or_else(|| basic.first().copied());

        let name = header
            .and_then(|h| h.get("title"))
            .map(|t| get_runs_text(Some(t)))
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| "Artis".to_string());

        let description = header
            .and_then(|h| h.get("description"))
            .map(|d| get_runs_text(Some(d)))
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty());

        let subscribers = header
            .and_then(|h| {
                let s1 = get_runs_text(
                    h.pointer("/subscriptionButton/subscribeButtonRenderer/longSubscriberCountText"),
                );
                if !s1.trim().is_empty() {
                    Some(s1.trim().to_string())
                } else {
                    let s2 = get_runs_text(
                        h.pointer("/subscriptionButton/subscribeButtonRenderer/subscriberCountText"),
                    );
                    if !s2.trim().is_empty() {
                        Some(s2.trim().to_string())
                    } else {
                        None
                    }
                }
            });

        let thumbnail = header
            .map(|h| {
                let t1 = pick_best_thumb(
                    h.pointer("/thumbnail/musicThumbnailRenderer/thumbnail/thumbnails"),
                );
                if !t1.is_empty() {
                    t1
                } else {
                    pick_best_thumb(
                        h.pointer("/foregroundThumbnail/musicThumbnailRenderer/thumbnail/thumbnails"),
                    )
                }
            })
            .unwrap_or_default();

        let mut track_renderers = Vec::new();
        collect_by_key(&data, "musicResponsiveListItemRenderer", &mut track_renderers);
        let mut seen_tracks = HashSet::new();
        let mut top_tracks = Vec::new();

        for r in track_renderers {
            let Some(video_id) = extract_video_id(r) else {
                continue;
            };
            if !seen_tracks.insert(video_id.clone()) {
                continue;
            }
            let meta = parse_flex_columns(r);
            let thumb_candidate = pick_best_thumb(
                r.pointer("/thumbnail/musicThumbnailRenderer/thumbnail/thumbnails"),
            );
            let thumb = if thumb_candidate.is_empty() {
                thumbnail.clone()
            } else {
                thumb_candidate
            };
            let duration_seconds = meta.duration.as_deref().and_then(parse_duration_seconds);

            top_tracks.push(Track {
                video_id,
                title: if meta.title.is_empty() {
                    "Untitled".to_string()
                } else {
                    meta.title
                },
                artists: if meta.artists.is_empty() {
                    vec![name.clone()]
                } else {
                    meta.artists
                },
                album: meta.album,
                album_id: meta.album_id,
                duration: meta.duration,
                duration_seconds,
                thumbnail: thumb,
            });
            if top_tracks.len() >= 15 {
                break;
            }
        }

        let mut two_row_renderers = Vec::new();
        collect_by_key(&data, "musicTwoRowItemRenderer", &mut two_row_renderers);
        let mut seen_albums = HashSet::new();
        let mut albums = Vec::new();

        for r in two_row_renderers {
            let alb_browse_id = r
                .pointer("/navigationEndpoint/browseEndpoint/browseId")
                .or_else(|| r.pointer("/title/runs/0/navigationEndpoint/browseEndpoint/browseId"))
                .and_then(|v| v.as_str());
            let page_type = r
                .pointer("/navigationEndpoint/browseEndpoint/browseEndpointContextSupportedConfigs/browseEndpointContextMusicConfig/pageType")
                .and_then(|v| v.as_str());

            let Some(alb_id) = alb_browse_id else {
                continue;
            };
            let is_album =
                page_type == Some("MUSIC_PAGE_TYPE_ALBUM") || alb_id.starts_with("MPREb_");
            if !is_album || !seen_albums.insert(alb_id.to_string()) {
                continue;
            }

            let alb_title = get_runs_text(r.get("title")).trim().to_string();
            if alb_title.is_empty() {
                continue;
            }

            let mut year: Option<String> = None;
            let mut alb_type = "Album".to_string();
            if let Some(sub_runs) = r.pointer("/subtitle/runs").and_then(|v| v.as_array()) {
                for run in sub_runs {
                    let txt = run.get("text").and_then(|v| v.as_str()).unwrap_or("").trim();
                    if year_regex().is_match(txt) {
                        year = Some(txt.to_string());
                    } else if matches!(txt, "Album" | "Single" | "EP") {
                        alb_type = txt.to_string();
                    }
                }
            }

            let alb_thumb = pick_best_thumb(
                r.pointer("/thumbnailRenderer/musicThumbnailRenderer/thumbnail/thumbnails"),
            );

            albums.push(AlbumSummary {
                browse_id: alb_id.to_string(),
                title: alb_title,
                artists: vec![name.clone()],
                year,
                album_type: Some(alb_type),
                thumbnail: if alb_thumb.is_empty() {
                    thumbnail.clone()
                } else {
                    alb_thumb
                },
            });
            if albums.len() >= 16 {
                break;
            }
        }

        if top_tracks.len() < 3 {
            if let Ok(fb) = self.search_songs(&name, 15).await {
                if !fb.tracks.is_empty() {
                    top_tracks = fb.tracks;
                }
            }
        }
        if albums.is_empty() {
            if let Ok(fb) = self.search_albums(&name, 10).await {
                if !fb.albums.is_empty() {
                    albums = fb.albums;
                }
            }
        }

        let final_thumb = if !thumbnail.is_empty() {
            thumbnail
        } else if let Some(t) = top_tracks.first() {
            t.thumbnail.clone()
        } else if let Some(a) = albums.first() {
            a.thumbnail.clone()
        } else {
            String::new()
        };

        Ok(ArtistDetail {
            browse_id: browse_id.to_string(),
            name,
            subscribers,
            description,
            thumbnail: final_thumb,
            top_tracks,
            albums,
        })
    }

    pub async fn get_artist_by_name(&self, artist_name: &str) -> Result<ArtistDetail, String> {
        let clean = artist_name.trim();
        if clean.is_empty() {
            return Err("Nama artis tidak valid".to_string());
        }

        if let Ok(search_res) = self.search_artists(clean, 3).await {
            let exact = search_res
                .artists
                .iter()
                .find(|a| a.name.eq_ignore_ascii_case(clean))
                .or_else(|| search_res.artists.first());
            if let Some(artist) = exact {
                if let Ok(detail) = self.get_artist(&artist.browse_id).await {
                    return Ok(detail);
                }
            }
        }

        let songs = self
            .search_songs(clean, 15)
            .await
            .map(|r| r.tracks)
            .unwrap_or_default();
        let albums = self
            .search_albums(clean, 10)
            .await
            .map(|r| r.albums)
            .unwrap_or_default();

        let thumb = albums
            .first()
            .map(|a| a.thumbnail.clone())
            .or_else(|| songs.first().map(|t| t.thumbnail.clone()))
            .unwrap_or_default();

        Ok(ArtistDetail {
            browse_id: format!("search_{clean}"),
            name: clean.to_string(),
            subscribers: None,
            description: None,
            thumbnail: thumb,
            top_tracks: songs,
            albums,
        })
    }

    pub async fn get_charts(&self, country: &str) -> Result<ChartsResponse, String> {
        let query = if country.eq_ignore_ascii_case("ID") {
            "top hits indonesia"
        } else {
            "top hits global"
        };
        let search = self.search_songs(query, 20).await?;
        Ok(ChartsResponse {
            country: country.to_uppercase(),
            tracks: search.tracks,
        })
    }

    pub async fn get_recommendations(
        &self,
        seeds: Vec<String>,
        limit: usize,
    ) -> Result<RecommendationsResponse, String> {
        let clean_seeds: Vec<String> = seeds
            .into_iter()
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
            .take(3)
            .collect();

        let mut seen: HashSet<String> = clean_seeds.iter().cloned().collect();
        let mut tracks = Vec::new();

        if !clean_seeds.is_empty() {
            let mut lists: Vec<Vec<Track>> = Vec::new();
            for vid in &clean_seeds {
                let res = self
                    .ytm_post(
                        "next",
                        json!({
                            "videoId": vid,
                            "playlistId": format!("RDAMVM{vid}"),
                            "isAudioOnly": true
                        }),
                    )
                    .await;

                if let Ok(data) = res {
                    let mut items = Vec::new();
                    collect_by_key(&data, "playlistPanelVideoRenderer", &mut items);
                    let mut list = Vec::new();
                    for item in items {
                        let Some(id) = item
                            .get("videoId")
                            .and_then(|v| v.as_str())
                            .filter(|s| !s.is_empty())
                        else {
                            continue;
                        };
                        let title = get_runs_text(item.get("title"));
                        let long_byline = get_runs_text(item.get("longBylineText"));
                        let artist_name = long_byline
                            .split('•')
                            .next()
                            .unwrap_or("")
                            .trim()
                            .to_string();
                        let duration = {
                            let d = get_runs_text(item.get("lengthText"));
                            if d.is_empty() { None } else { Some(d) }
                        };
                        let duration_seconds =
                            duration.as_deref().and_then(parse_duration_seconds);
                        let thumbnail = pick_best_thumb(item.pointer("/thumbnail/thumbnails"));
                        list.push(Track {
                            video_id: id.to_string(),
                            title: if title.is_empty() {
                                "Untitled".to_string()
                            } else {
                                title
                            },
                            artists: if artist_name.is_empty() {
                                vec![]
                            } else {
                                vec![artist_name]
                            },
                            album: None,
                            album_id: None,
                            duration,
                            duration_seconds,
                            thumbnail,
                        });
                    }
                    lists.push(list);
                }
            }

            let max_len = lists.iter().map(|l| l.len()).max().unwrap_or(0);
            'outer: for i in 0..max_len {
                for list in &lists {
                    if let Some(tr) = list.get(i) {
                        if seen.insert(tr.video_id.clone()) {
                            tracks.push(tr.clone());
                            if tracks.len() >= limit {
                                break 'outer;
                            }
                        }
                    }
                }
            }
        }

        if tracks.is_empty() {
            let fallback = self.search_songs("jpop anime hits", limit).await?;
            return Ok(RecommendationsResponse {
                seeds: clean_seeds,
                tracks: fallback.tracks,
            });
        }

        Ok(RecommendationsResponse {
            seeds: clean_seeds,
            tracks,
        })
    }

    pub async fn get_lyrics(&self, video_id: &str) -> LyricsResponse {
        let next_data = match self
            .ytm_post("next", json!({ "videoId": video_id, "isAudioOnly": true }))
            .await
        {
            Ok(d) => d,
            Err(_) => {
                return LyricsResponse {
                    video_id: video_id.to_string(),
                    lyrics: None,
                    source: None,
                }
            }
        };

        let mut tabs = Vec::new();
        collect_by_key(&next_data, "tabRenderer", &mut tabs);

        let browse_id = tabs.into_iter().find_map(|t| {
            let title_is_lyrics = t
                .get("title")
                .and_then(|v| v.as_str())
                .is_some_and(|s| s.eq_ignore_ascii_case("lyrics"));
            let bid = t
                .pointer("/endpoint/browseEndpoint/browseId")
                .and_then(|v| v.as_str());
            if title_is_lyrics || bid.is_some_and(|b| b.starts_with("MPLYt")) {
                bid.map(|s| s.to_string())
            } else {
                None
            }
        });

        let Some(browse_id) = browse_id else {
            return LyricsResponse {
                video_id: video_id.to_string(),
                lyrics: None,
                source: None,
            };
        };

        let Ok(browse_data) = self
            .ytm_post("browse", json!({ "browseId": browse_id }))
            .await
        else {
            return LyricsResponse {
                video_id: video_id.to_string(),
                lyrics: None,
                source: None,
            };
        };

        let mut shelves = Vec::new();
        collect_by_key(&browse_data, "musicDescriptionShelfRenderer", &mut shelves);

        let lyrics = shelves
            .first()
            .map(|s| get_runs_text(s.get("description")))
            .filter(|s| !s.trim().is_empty());

        let source = shelves
            .first()
            .map(|s| get_runs_text(s.get("footer")))
            .filter(|s| !s.trim().is_empty());

        LyricsResponse {
            video_id: video_id.to_string(),
            lyrics,
            source,
        }
    }

    async fn get_visitor_data(&self) -> Option<String> {
        {
            let guard = self.visitor_cache.read().await;
            if let Some(cached) = guard.as_ref() {
                if cached.expires_at > Instant::now() {
                    return Some(cached.value.clone());
                }
            }
        }

        let res = self
            .http
            .post(VISITOR_URL)
            .header("Content-Type", "application/json")
            .header("User-Agent", VISIONOS_UA)
            .json(&json!({
                "context": {
                    "client": {
                        "clientName": "VISIONOS",
                        "clientVersion": "1.02",
                        "deviceMake": "Apple",
                        "deviceModel": "RealityDevice17,1",
                        "osName": "visionOS",
                        "osVersion": "26.5.23O471",
                        "hl": "en",
                        "gl": "ID"
                    }
                }
            }))
            .send()
            .await
            .ok()?;

        let json: Value = res.json().await.ok()?;
        let val = json
            .pointer("/responseContext/visitorData")
            .and_then(|v| v.as_str())?
            .to_string();

        if !val.is_empty() {
            let mut guard = self.visitor_cache.write().await;
            *guard = Some(CachedVisitor {
                value: val.clone(),
                expires_at: Instant::now() + VISITOR_CACHE_TTL,
            });
            return Some(val);
        }
        None
    }

    async fn try_resolve_with_client(
        &self,
        video_id: &str,
        client_obj: Value,
        user_agent: &str,
        extra_headers: &[(&str, &str)],
    ) -> Result<ResolvedStream, String> {
        let mut req = self
            .http
            .post(PLAYER_URL)
            .header("Content-Type", "application/json")
            .header("User-Agent", user_agent)
            .header("Origin", "https://www.youtube.com");

        for (k, v) in extra_headers {
            req = req.header(*k, *v);
        }

        let res = req
            .json(&json!({
                "context": { "client": client_obj },
                "videoId": video_id,
                "contentCheckOk": true,
                "racyCheckOk": true
            }))
            .send()
            .await
            .map_err(|e| format!("Gagal memuat stream audio: {e}"))?;

        if !res.status().is_success() {
            return Err(format!("Gagal memuat stream audio ({})", res.status()));
        }

        let json: Value = res
            .json()
            .await
            .map_err(|e| format!("Invalid player JSON: {e}"))?;

        let formats = json
            .pointer("/streamingData/adaptiveFormats")
            .and_then(|v| v.as_array())
            .cloned()
            .unwrap_or_default();

        // Prefer AAC audio/mp4 (mp4a) for broad WebKitGTK/GStreamer compatibility
        let pick_best = |pred: fn(&str) -> bool| -> Option<Value> {
            formats
                .iter()
                .filter(|f| {
                    f.get("mimeType")
                        .and_then(|m| m.as_str())
                        .is_some_and(pred)
                        && f.get("url")
                            .and_then(|u| u.as_str())
                            .is_some_and(|u| !u.is_empty())
                })
                .max_by_key(|f| f.get("bitrate").and_then(|b| b.as_u64()).unwrap_or(0))
                .cloned()
        };

        let chosen = pick_best(|m| m.starts_with("audio/mp4") && m.contains("mp4a"))
            .or_else(|| pick_best(|m| m.starts_with("audio/mp4")))
            .or_else(|| pick_best(|m| m.starts_with("audio/")));

        let Some(chosen) = chosen else {
            let reason = json
                .pointer("/playabilityStatus/reason")
                .and_then(|v| v.as_str())
                .unwrap_or("Audio stream tidak tersedia untuk lagu ini");
            return Err(reason.to_string());
        };

        let audio_url = chosen
            .get("url")
            .and_then(|u| u.as_str())
            .unwrap_or_default()
            .to_string();
        let raw_mime = chosen
            .get("mimeType")
            .and_then(|m| m.as_str())
            .unwrap_or("audio/mp4");
        let mime_type = raw_mime
            .split(';')
            .next()
            .unwrap_or("audio/mp4")
            .trim()
            .to_string();

        let title = json
            .pointer("/videoDetails/title")
            .and_then(|v| v.as_str())
            .unwrap_or("Untitled")
            .to_string();

        let duration_seconds = json
            .pointer("/videoDetails/lengthSeconds")
            .and_then(|v| v.as_str())
            .and_then(|s| s.parse::<u64>().ok());

        let content_length = chosen
            .get("contentLength")
            .and_then(|v| v.as_str())
            .and_then(|s| s.parse::<u64>().ok())
            .or_else(|| chosen.get("contentLength").and_then(|v| v.as_u64()));

        Ok(ResolvedStream {
            title,
            audio_url,
            mime_type,
            duration_seconds,
            content_length,
            user_agent: user_agent.to_string(),
            expires_at: Instant::now() + STREAM_CACHE_TTL,
        })
    }

    pub async fn resolve_audio_stream(&self, video_id: &str) -> Result<ResolvedStream, String> {
        {
            let guard = self.stream_cache.read().await;
            if let Some(cached) = guard.get(video_id) {
                if cached.expires_at > Instant::now() {
                    return Ok(cached.clone());
                }
            }
        }

        // Primary: VISIONOS with visitorData
        let visitor_data = self.get_visitor_data().await;
        let mut vision_client = json!({
            "clientName": "VISIONOS",
            "clientVersion": "1.02",
            "deviceMake": "Apple",
            "deviceModel": "RealityDevice17,1",
            "osName": "visionOS",
            "osVersion": "26.5.23O471",
            "hl": "en",
            "gl": "ID"
        });
        if let Some(ref vd) = visitor_data {
            vision_client["visitorData"] = Value::String(vd.clone());
        }

        let mut vision_headers: Vec<(&str, &str)> = vec![
            ("X-YouTube-Client-Name", "101"),
            ("X-YouTube-Client-Version", "1.02"),
        ];
        if let Some(ref vd) = visitor_data {
            vision_headers.push(("X-Goog-Visitor-Id", vd.as_str()));
        }

        let primary = self
            .try_resolve_with_client(video_id, vision_client, VISIONOS_UA, &vision_headers)
            .await;

        let resolved = match primary {
            Ok(stream) => stream,
            Err(_) => {
                // Fallback: IOS client
                let ios_client = json!({
                    "clientName": "IOS",
                    "clientVersion": "20.10.4",
                    "deviceMake": "Apple",
                    "deviceModel": "iPhone16,2",
                    "osName": "iPhone",
                    "osVersion": "18.3.2.22D82",
                    "hl": "en",
                    "gl": "ID"
                });
                self.try_resolve_with_client(
                    video_id,
                    ios_client,
                    IOS_UA,
                    &[
                        ("X-YouTube-Client-Name", "5"),
                        ("X-YouTube-Client-Version", "20.10.4"),
                    ],
                )
                .await?
            }
        };

        {
            let mut guard = self.stream_cache.write().await;
            guard.insert(video_id.to_string(), resolved.clone());
        }

        Ok(resolved)
    }

    pub async fn invalidate_stream(&self, video_id: &str) {
        let mut guard = self.stream_cache.write().await;
        guard.remove(video_id);
    }

    pub async fn invalidate_video_stream(&self, video_id: &str) {
        let mut guard = self.video_cache.write().await;
        guard.remove(video_id);
    }

    pub async fn search_videos(&self, query: &str, limit: usize) -> Result<Vec<Track>, String> {
        let data = self
            .ytm_post(
                "search",
                json!({
                    "query": query,
                    "params": "EgWKAQIQAWoKEAkQChAFEAMQBA%3D%3D"
                }),
            )
            .await?;

        let mut renderers = Vec::new();
        collect_by_key(&data, "musicResponsiveListItemRenderer", &mut renderers);

        let mut seen = HashSet::new();
        let mut tracks = Vec::new();

        for r in renderers {
            let Some(video_id) = extract_video_id(r) else {
                continue;
            };
            if !seen.insert(video_id.clone()) {
                continue;
            }

            let meta = parse_flex_columns(r);
            let thumbnail = pick_best_thumb(
                r.pointer("/thumbnail/musicThumbnailRenderer/thumbnail/thumbnails"),
            );
            let duration_seconds = meta.duration.as_deref().and_then(parse_duration_seconds);

            tracks.push(Track {
                video_id,
                title: if meta.title.is_empty() {
                    "Untitled".to_string()
                } else {
                    meta.title
                },
                artists: meta.artists,
                album: meta.album,
                album_id: meta.album_id,
                duration: meta.duration,
                duration_seconds,
                thumbnail,
            });

            if tracks.len() >= limit {
                break;
            }
        }

        Ok(tracks)
    }

    pub async fn get_shorts_feed(
        &self,
        seeds: Vec<String>,
        limit: usize,
        genre: Option<&str>,
        exclude_ids: Vec<String>,
    ) -> Result<ShortsFeedResponse, String> {
        let genre_key = genre.unwrap_or("foryou").trim().to_lowercase();
        let rand_seed = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.subsec_nanos() as usize ^ (d.as_secs() as usize))
            .unwrap_or(17);

        let mut pool: Vec<String> = match genre_key.as_str() {
            "indo" => vec![
                "Lagu Indonesia hits official music video".to_string(),
                "Pop Indonesia terbaru official music video".to_string(),
                "Musik Indo viral official music video".to_string(),
                "Band Indonesia legendaris official music video".to_string(),
                "Penyanyi Indonesia populer official MV".to_string(),
                "Indie Indonesia terbaru official music video".to_string(),
                "Lagu cinta Indonesia official music video".to_string(),
            ],
            "pop" => vec![
                "Top pop hits official music video".to_string(),
                "Global pop hits official music video 2025".to_string(),
                "Best pop songs official music video".to_string(),
                "Billboard pop official music video".to_string(),
                "Dance pop hits official music video".to_string(),
                "Synth pop official music video".to_string(),
            ],
            "hiphop" => vec![
                "Hip hop rap hits official music video".to_string(),
                "Trap hip hop official music video".to_string(),
                "Rap trending official music video".to_string(),
                "Old school hip hop official music video".to_string(),
                "Melodic rap official music video".to_string(),
                "Hip hop Indonesia official music video".to_string(),
            ],
            "rnb" => vec![
                "R&B soul hits official music video".to_string(),
                "Chill R&B official music video".to_string(),
                "Modern R&B official music video".to_string(),
                "Alternative R&B official music video".to_string(),
                "Smooth R&B ballad official music video".to_string(),
            ],
            "rock" => vec![
                "Rock hits official music video".to_string(),
                "Alternative rock official music video".to_string(),
                "Modern rock official music video".to_string(),
                "Pop punk rock official music video".to_string(),
                "Classic rock official music video".to_string(),
                "Rock Indonesia official music video".to_string(),
            ],
            "indie" => vec![
                "Indie pop hits official music video".to_string(),
                "Indie Indonesia official music video".to_string(),
                "Dream pop indie official music video".to_string(),
                "Bedroom pop indie official music video".to_string(),
                "Indie rock official music video".to_string(),
            ],
            "kpop" => vec![
                "K-Pop hits official music video".to_string(),
                "Kpop MV 2025 official music video".to_string(),
                "Best K-Pop official MV".to_string(),
                "K-Pop boy group official MV".to_string(),
                "K-Pop girl group official MV".to_string(),
                "K-R&B K-Indie official music video".to_string(),
            ],
            "jpop" => vec![
                "J-Pop hits official music video".to_string(),
                "Japanese pop anime song official music video".to_string(),
                "Jpop MV official music video".to_string(),
                "J-Rock official music video".to_string(),
                "City pop Japanese official music video".to_string(),
            ],
            "edm" => vec![
                "EDM electronic dance hits official music video".to_string(),
                "House electronic official music video".to_string(),
                "Festival EDM official music video".to_string(),
                "Future bass electronic official music video".to_string(),
                "Melodic techno house official music video".to_string(),
            ],
            "lofi" => vec![
                "Jazz soul chill official music video".to_string(),
                "Lo-fi chill hop official music video".to_string(),
                "Neo soul jazz official music video".to_string(),
                "Bossa nova chill official music video".to_string(),
                "City jazz pop official music video".to_string(),
            ],
            "acoustic" => vec![
                "Lagu galau Indonesia official music video".to_string(),
                "Acoustic ballad official music video".to_string(),
                "Sad pop acoustic official music video".to_string(),
                "Lagu sedih romantis Indonesia official music video".to_string(),
                "Piano ballad official music video".to_string(),
            ],
            _ => {
                let mut q: Vec<String> = seeds
                    .into_iter()
                    .map(|s| s.trim().to_string())
                    .filter(|s| !s.is_empty())
                    .map(|s| format!("{s} official music video"))
                    .collect();

                let defaults = [
                    "Indonesia hits official music video",
                    "Top pop official music video",
                    "Viral music video 2025",
                    "Indie hits official music video",
                    "R&B soul official music video",
                    "Alternative rock official music video",
                    "Lagu terbaru Indonesia official MV",
                    "Global hits official music video",
                    "K-Pop J-Pop hits official MV",
                ];
                for d in defaults {
                    q.push(d.to_string());
                }
                q
            }
        };

        // Shuffle query pool with current timestamp seed so every load/refresh picks different queries
        if pool.len() > 1 {
            let n = pool.len();
            for i in 0..n {
                let j = (i.wrapping_mul(13).wrapping_add(rand_seed)) % n;
                pool.swap(i, j);
            }
        }
        let queries: Vec<String> = pool.into_iter().take(4).collect();

        let mut seen: HashSet<String> = exclude_ids.into_iter().collect();
        let mut clips: Vec<ShortClip> = Vec::new();

        for q in queries {
            if let Ok(videos) = self.search_videos(&q, 10).await {
                for track in videos {
                    if !seen.insert(track.video_id.clone()) {
                        continue;
                    }
                    // Skip very short (<35s) or very long (>10m) videos like full concerts
                    if let Some(dur) = track.duration_seconds {
                        if dur < 35 || dur > 600 {
                            continue;
                        }
                    }
                    let total = track.duration_seconds.unwrap_or(180);
                    let clip_start = ((total as f64 * 0.30) as u64).clamp(20, 75);
                    let clip_duration = 25u64.min(total.saturating_sub(clip_start).max(15));
                    clips.push(ShortClip {
                        track,
                        clip_start_seconds: clip_start,
                        clip_duration_seconds: clip_duration,
                        views_text: None,
                    });
                    if clips.len() >= limit {
                        break;
                    }
                }
            }
            if clips.len() >= limit {
                break;
            }
        }

        // Light deterministic-ish interleave using current timestamp nanos so refreshes feel fresh
        let seed_rot = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.subsec_nanos() as usize)
            .unwrap_or(0);
        if clips.len() > 2 {
            let n = clips.len();
            for i in 0..n {
                let j = (i.wrapping_mul(7).wrapping_add(seed_rot)) % n;
                clips.swap(i, j);
            }
        }

        Ok(ShortsFeedResponse { clips })
    }

    pub async fn match_music_video(
        &self,
        video_id: &str,
        title: &str,
        artist: &str,
    ) -> VideoMatchResponse {
        {
            let guard = self.video_match_cache.read().await;
            if let Some(cached) = guard.get(video_id) {
                return cached.clone();
            }
        }

        // 1. Check if the track's own videoId already has a non-square real video (not static square Art Track)
        if let Ok(own) = self.resolve_video_stream(video_id).await {
            if own.width > 0 && own.height > 0 && own.width != own.height {
                let res = VideoMatchResponse {
                    source_video_id: video_id.to_string(),
                    matched_video_id: Some(video_id.to_string()),
                    title: Some(title.to_string()),
                    duration_seconds: own.duration_seconds,
                    has_video: true,
                };
                let mut guard = self.video_match_cache.write().await;
                guard.insert(video_id.to_string(), res.clone());
                return res;
            }
        }

        // 2. Otherwise search YouTube Music Videos for the official MV
        let clean_query = format!("{} {} official music video", title.trim(), artist.trim());
        let mut matched: Option<Track> = None;
        if let Ok(results) = self.search_videos(&clean_query, 4).await {
            let lower_title = title.to_lowercase();
            matched = results
                .iter()
                .find(|t| {
                    let lt = t.title.to_lowercase();
                    !lt.contains("reaction")
                        && !lt.contains("karaoke")
                        && !lt.contains("tutorial")
                        && (lt.contains(&lower_title)
                            || lower_title
                                .split_whitespace()
                                .take(2)
                                .any(|w| w.len() > 2 && lt.contains(w)))
                })
                .cloned()
                .or_else(|| results.into_iter().next());
        }

        let res = match matched {
            Some(m) => VideoMatchResponse {
                source_video_id: video_id.to_string(),
                matched_video_id: Some(m.video_id),
                title: Some(m.title),
                duration_seconds: m.duration_seconds,
                has_video: true,
            },
            None => VideoMatchResponse {
                source_video_id: video_id.to_string(),
                matched_video_id: None,
                title: None,
                duration_seconds: None,
                has_video: false,
            },
        };

        let mut guard = self.video_match_cache.write().await;
        guard.insert(video_id.to_string(), res.clone());
        res
    }

    async fn try_resolve_video_with_client(
        &self,
        video_id: &str,
        client_obj: Value,
        user_agent: &str,
        extra_headers: &[(&str, &str)],
    ) -> Result<ResolvedVideoStream, String> {
        let mut req = self
            .http
            .post(PLAYER_URL)
            .header("Content-Type", "application/json")
            .header("User-Agent", user_agent)
            .header("Origin", "https://www.youtube.com");

        for (k, v) in extra_headers {
            req = req.header(*k, *v);
        }

        let res = req
            .json(&json!({
                "context": { "client": client_obj },
                "videoId": video_id,
                "contentCheckOk": true,
                "racyCheckOk": true
            }))
            .send()
            .await
            .map_err(|e| format!("Gagal memuat stream video: {e}"))?;

        if !res.status().is_success() {
            return Err(format!("Gagal memuat stream video ({})", res.status()));
        }

        let json: Value = res
            .json()
            .await
            .map_err(|e| format!("Invalid player JSON: {e}"))?;

        let formats = json
            .pointer("/streamingData/adaptiveFormats")
            .and_then(|v| v.as_array())
            .cloned()
            .unwrap_or_default();

        // Prefer H.264 (avc1) video/mp4 up to 720p for smooth universal hardware decoding
        let avc_videos: Vec<&Value> = formats
            .iter()
            .filter(|f| {
                let mime = f.get("mimeType").and_then(|m| m.as_str()).unwrap_or("");
                let has_url = f
                    .get("url")
                    .and_then(|u| u.as_str())
                    .is_some_and(|u| !u.is_empty());
                has_url && mime.starts_with("video/mp4") && mime.contains("avc1")
            })
            .collect();

        // Prefer 480p (itag 135) first for ultra-fast Shorts startup & seeking, then 360p, then 720p
        let chosen = avc_videos
            .iter()
            .find(|f| f.get("height").and_then(|v| v.as_u64()) == Some(480))
            .copied()
            .or_else(|| {
                avc_videos
                    .iter()
                    .find(|f| f.get("height").and_then(|v| v.as_u64()) == Some(360))
                    .copied()
            })
            .or_else(|| {
                avc_videos
                    .iter()
                    .filter(|f| {
                        let h = f.get("height").and_then(|v| v.as_u64()).unwrap_or(0);
                        (360..=720).contains(&h)
                    })
                    .min_by_key(|f| f.get("height").and_then(|v| v.as_u64()).unwrap_or(9999))
                    .copied()
            })
            .or_else(|| {
                avc_videos
                    .iter()
                    .max_by_key(|f| f.get("height").and_then(|v| v.as_u64()).unwrap_or(0))
                    .copied()
            })
            .or_else(|| {
                formats.iter().find(|f| {
                    let mime = f.get("mimeType").and_then(|m| m.as_str()).unwrap_or("");
                    let has_url = f
                        .get("url")
                        .and_then(|u| u.as_str())
                        .is_some_and(|u| !u.is_empty());
                    has_url && mime.starts_with("video/mp4")
                })
            });

        let Some(chosen) = chosen else {
            let reason = json
                .pointer("/playabilityStatus/reason")
                .and_then(|v| v.as_str())
                .unwrap_or("Video stream tidak tersedia");
            return Err(reason.to_string());
        };

        let video_url = chosen
            .get("url")
            .and_then(|u| u.as_str())
            .unwrap_or_default()
            .to_string();
        let width = chosen.get("width").and_then(|v| v.as_u64()).unwrap_or(0);
        let height = chosen.get("height").and_then(|v| v.as_u64()).unwrap_or(0);
        let content_length = chosen
            .get("contentLength")
            .and_then(|v| v.as_str())
            .and_then(|s| s.parse::<u64>().ok())
            .or_else(|| chosen.get("contentLength").and_then(|v| v.as_u64()));
        let duration_seconds = json
            .pointer("/videoDetails/lengthSeconds")
            .and_then(|v| v.as_str())
            .and_then(|s| s.parse::<u64>().ok());

        Ok(ResolvedVideoStream {
            video_url,
            duration_seconds,
            content_length,
            width,
            height,
            user_agent: user_agent.to_string(),
            expires_at: Instant::now() + STREAM_CACHE_TTL,
        })
    }

    pub async fn resolve_video_stream(&self, video_id: &str) -> Result<ResolvedVideoStream, String> {
        {
            let guard = self.video_cache.read().await;
            if let Some(cached) = guard.get(video_id) {
                if cached.expires_at > Instant::now() {
                    return Ok(cached.clone());
                }
            }
        }

        let visitor_data = self.get_visitor_data().await;
        let mut vision_client = json!({
            "clientName": "VISIONOS",
            "clientVersion": "1.02",
            "deviceMake": "Apple",
            "deviceModel": "RealityDevice17,1",
            "osName": "visionOS",
            "osVersion": "26.5.23O471",
            "hl": "en",
            "gl": "ID"
        });
        if let Some(ref vd) = visitor_data {
            vision_client["visitorData"] = Value::String(vd.clone());
        }

        let mut vision_headers: Vec<(&str, &str)> = vec![
            ("X-YouTube-Client-Name", "101"),
            ("X-YouTube-Client-Version", "1.02"),
        ];
        if let Some(ref vd) = visitor_data {
            vision_headers.push(("X-Goog-Visitor-Id", vd.as_str()));
        }

        let primary = self
            .try_resolve_video_with_client(video_id, vision_client, VISIONOS_UA, &vision_headers)
            .await;

        let resolved = match primary {
            Ok(stream) => stream,
            Err(_) => {
                let ios_client = json!({
                    "clientName": "IOS",
                    "clientVersion": "20.10.4",
                    "deviceMake": "Apple",
                    "deviceModel": "iPhone16,2",
                    "osName": "iPhone",
                    "osVersion": "18.3.2.22D82",
                    "hl": "en",
                    "gl": "ID"
                });
                self.try_resolve_video_with_client(
                    video_id,
                    ios_client,
                    IOS_UA,
                    &[
                        ("X-YouTube-Client-Name", "5"),
                        ("X-YouTube-Client-Version", "20.10.4"),
                    ],
                )
                .await?
            }
        };

        {
            let mut guard = self.video_cache.write().await;
            guard.insert(video_id.to_string(), resolved.clone());
        }

        Ok(resolved)
    }
}
