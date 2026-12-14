use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::Arc;
use std::time::{SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use tokio::fs;
use tokio::sync::RwLock;

use crate::innertube::{InnerTubeClient, Track};
use crate::server::download_parallel_chunks;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OfflineTrackEntry {
    pub track: Track,
    pub size_bytes: u64,
    pub downloaded_at: u64,
    pub mime_type: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OfflineListResponse {
    pub tracks: Vec<OfflineTrackEntry>,
}

#[derive(Clone)]
pub struct OfflineManager {
    base_dir: PathBuf,
    index: Arc<RwLock<HashMap<String, OfflineTrackEntry>>>,
}

fn sanitize_id(video_id: &str) -> String {
    video_id
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '_')
        .collect()
}

fn now_millis() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

impl OfflineManager {
    pub async fn new(app_data_dir: PathBuf) -> Result<Self, String> {
        let base_dir = app_data_dir.join("offline");
        fs::create_dir_all(&base_dir)
            .await
            .map_err(|e| format!("Gagal membuat folder offline: {e}"))?;

        let index_path = base_dir.join("index.json");
        let mut map: HashMap<String, OfflineTrackEntry> = if index_path.exists() {
            match fs::read_to_string(&index_path).await {
                Ok(raw) => serde_json::from_str(&raw).unwrap_or_default(),
                Err(_) => HashMap::new(),
            }
        } else {
            HashMap::new()
        };

        // Prune entries whose audio files no longer exist on disk
        let mut valid = HashMap::new();
        for (vid, entry) in map.drain() {
            let safe = sanitize_id(&vid);
            if base_dir.join(format!("{safe}.audio")).exists() {
                valid.insert(vid, entry);
            }
        }

        Ok(Self {
            base_dir,
            index: Arc::new(RwLock::new(valid)),
        })
    }

    async fn save_index(&self) -> Result<(), String> {
        let map = self.index.read().await;
        let json = serde_json::to_string_pretty(&*map)
            .map_err(|e| format!("Gagal serialize index offline: {e}"))?;
        fs::write(self.base_dir.join("index.json"), json)
            .await
            .map_err(|e| format!("Gagal menyimpan index offline: {e}"))
    }

    pub fn audio_file_path(&self, video_id: &str) -> PathBuf {
        let safe = sanitize_id(video_id);
        self.base_dir.join(format!("{safe}.audio"))
    }

    pub async fn list(&self) -> OfflineListResponse {
        let map = self.index.read().await;
        let mut tracks: Vec<OfflineTrackEntry> = map.values().cloned().collect();
        tracks.sort_by(|a, b| b.downloaded_at.cmp(&a.downloaded_at));
        OfflineListResponse { tracks }
    }

    pub async fn get_entry(&self, video_id: &str) -> Option<OfflineTrackEntry> {
        let map = self.index.read().await;
        map.get(video_id).cloned()
    }

    pub async fn download(
        &self,
        client: &InnerTubeClient,
        track: Track,
    ) -> Result<OfflineTrackEntry, String> {
        if let Some(existing) = self.get_entry(&track.video_id).await {
            if self.audio_file_path(&track.video_id).exists() {
                return Ok(existing);
            }
        }

        let path = self.audio_file_path(&track.video_id);
        let safe = sanitize_id(&track.video_id);

        // Instant copy if already cached in stream_cache from playback!
        if let Some(parent) = self.base_dir.parent() {
            let cached = parent.join("stream_cache").join(format!("{safe}.m4a"));
            if cached.exists() {
                if let Ok(meta) = fs::metadata(&cached).await {
                    if meta.len() > 0 && fs::copy(&cached, &path).await.is_ok() {
                        let entry = OfflineTrackEntry {
                            track: track.clone(),
                            size_bytes: meta.len(),
                            downloaded_at: now_millis(),
                            mime_type: "audio/mp4".to_string(),
                        };
                        {
                            let mut map = self.index.write().await;
                            map.insert(track.video_id.clone(), entry.clone());
                        }
                        self.save_index().await?;
                        return Ok(entry);
                    }
                }
            }
        }

        let mut stream = client.resolve_audio_stream(&track.video_id).await?;
        let mut downloaded = if let Some(len) = stream.content_length.filter(|&l| l > 0) {
            download_parallel_chunks(client, &stream.audio_url, &stream.user_agent, len).await
        } else {
            Err("Ukuran audio tidak diketahui".to_string())
        };

        // Retry once with fresh stream URL on 403/410
        if downloaded.is_err() {
            client.invalidate_stream(&track.video_id).await;
            if let Ok(fresh) = client.resolve_audio_stream(&track.video_id).await {
                stream = fresh;
                if let Some(len) = stream.content_length.filter(|&l| l > 0) {
                    downloaded =
                        download_parallel_chunks(client, &stream.audio_url, &stream.user_agent, len)
                            .await;
                }
            }
        }

        let bytes = downloaded?;
        if bytes.is_empty() {
            return Err("File audio kosong dari YouTube".to_string());
        }

        let tmp_path = path.with_extension("tmp");
        fs::write(&tmp_path, &bytes)
            .await
            .map_err(|e| format!("Gagal menulis file audio: {e}"))?;
        fs::rename(&tmp_path, &path)
            .await
            .map_err(|e| format!("Gagal menyimpan file audio: {e}"))?;

        let entry = OfflineTrackEntry {
            track: track.clone(),
            size_bytes: bytes.len() as u64,
            downloaded_at: now_millis(),
            mime_type: stream.mime_type,
        };

        {
            let mut map = self.index.write().await;
            map.insert(track.video_id.clone(), entry.clone());
        }
        self.save_index().await?;

        Ok(entry)
    }

    pub async fn delete(&self, video_id: &str) -> Result<(), String> {
        let path = self.audio_file_path(video_id);
        if path.exists() {
            let _ = fs::remove_file(&path).await;
        }
        {
            let mut map = self.index.write().await;
            map.remove(video_id);
        }
        self.save_index().await
    }
}
