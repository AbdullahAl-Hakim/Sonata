import type {
  AlbumDetail,
  AlbumSearchResponse,
  ArtistDetail,
  ArtistSearchResponse,
  ChartsResponse,
  LyricsResponse,
  OfflineListResponse,
  OfflineTrackEntry,
  RecommendationsResponse,
  SearchResponse,
  ShortsFeedResponse,
  StreamInfo,
  Track,
  VideoMatchResponse,
} from './types';

export class MusicApiClient {
  private readonly baseUrl: string;

  constructor(baseUrl: string) {
    this.baseUrl = baseUrl.replace(/\/+$/, '');
  }

  private async getJson<T>(path: string, signal?: AbortSignal): Promise<T> {
    const res = await fetch(`${this.baseUrl}${path}`, { signal });
    if (!res.ok) {
      const detail = await res.text().catch(() => res.statusText);
      throw new Error(`API error (${res.status}): ${detail}`);
    }
    return (await res.json()) as T;
  }

  async health(signal?: AbortSignal): Promise<{ status: string }> {
    return this.getJson<{ status: string }>('/api/health', signal);
  }

  async searchSongs(
    query: string,
    limit = 20,
    signal?: AbortSignal,
  ): Promise<SearchResponse> {
    const params = new URLSearchParams({
      q: query,
      limit: String(limit),
    });
    return this.getJson<SearchResponse>(`/api/search?${params.toString()}`, signal);
  }

  async searchAlbums(
    query: string,
    limit = 16,
    signal?: AbortSignal,
  ): Promise<AlbumSearchResponse> {
    const params = new URLSearchParams({
      q: query,
      limit: String(limit),
    });
    return this.getJson<AlbumSearchResponse>(
      `/api/search/albums?${params.toString()}`,
      signal,
    );
  }

  async getAlbum(browseId: string, signal?: AbortSignal): Promise<AlbumDetail> {
    return this.getJson<AlbumDetail>(
      `/api/album/${encodeURIComponent(browseId)}`,
      signal,
    );
  }

  async getCharts(country = 'ID', signal?: AbortSignal): Promise<ChartsResponse> {
    const params = new URLSearchParams({ country });
    return this.getJson<ChartsResponse>(`/api/charts?${params.toString()}`, signal);
  }

  async getRecommendations(
    seeds: string[],
    limit = 18,
    signal?: AbortSignal,
  ): Promise<RecommendationsResponse> {
    const params = new URLSearchParams({
      seeds: seeds.join(','),
      limit: String(limit),
    });
    return this.getJson<RecommendationsResponse>(
      `/api/recommendations?${params.toString()}`,
      signal,
    );
  }

  async getLyrics(videoId: string, signal?: AbortSignal): Promise<LyricsResponse> {
    return this.getJson<LyricsResponse>(
      `/api/lyrics/${encodeURIComponent(videoId)}`,
      signal,
    );
  }

  async getStreamInfo(videoId: string, signal?: AbortSignal): Promise<StreamInfo> {
    return this.getJson<StreamInfo>(
      `/api/stream/${encodeURIComponent(videoId)}`,
      signal,
    );
  }

  /**
   * Proxied audio endpoint with HTTP Range support so seeking works
   * cleanly on both Web (<audio>) and Android without CORS issues.
   */
  getAudioUrl(videoId: string): string {
    return `${this.baseUrl}/api/audio/${encodeURIComponent(videoId)}`;
  }

  /**
   * Fast Range-proxied audio endpoint for Shorts clips (instant start without
   * waiting to download the full track).
   */
  getShortsAudioUrl(videoId: string): string {
    return `${this.baseUrl}/api/shorts-audio/${encodeURIComponent(videoId)}`;
  }

  /**
   * Proxied video-only H.264 MP4 endpoint with HTTP Range support
   * for Shorts feed and Now Playing Video/Canvas modes.
   */
  getVideoUrl(videoId: string): string {
    return `${this.baseUrl}/api/video/${encodeURIComponent(videoId)}`;
  }

  async getShortsFeed(
    seeds: string[] = [],
    limit = 20,
    genre = 'foryou',
    excludeIds: string[] = [],
    signal?: AbortSignal,
  ): Promise<ShortsFeedResponse> {
    const params = new URLSearchParams({
      limit: String(limit),
      genre,
    });
    if (seeds.length > 0) {
      params.set('seeds', seeds.join(','));
    }
    if (excludeIds.length > 0) {
      params.set('exclude', excludeIds.slice(-60).join(','));
    }
    return this.getJson<ShortsFeedResponse>(`/api/shorts?${params.toString()}`, signal);
  }

  async matchMusicVideo(
    videoId: string,
    title: string,
    artist: string,
    signal?: AbortSignal,
  ): Promise<VideoMatchResponse> {
    const params = new URLSearchParams({
      videoId,
      title,
      artist,
    });
    return this.getJson<VideoMatchResponse>(
      `/api/video-match?${params.toString()}`,
      signal,
    );
  }

  async searchArtists(
    query: string,
    limit = 8,
    signal?: AbortSignal,
  ): Promise<ArtistSearchResponse> {
    const params = new URLSearchParams({
      q: query,
      limit: String(limit),
    });
    return this.getJson<ArtistSearchResponse>(
      `/api/search/artists?${params.toString()}`,
      signal,
    );
  }

  async getArtist(browseId: string, signal?: AbortSignal): Promise<ArtistDetail> {
    return this.getJson<ArtistDetail>(
      `/api/artist/${encodeURIComponent(browseId)}`,
      signal,
    );
  }

  async getArtistByName(name: string, signal?: AbortSignal): Promise<ArtistDetail> {
    const params = new URLSearchParams({ name });
    return this.getJson<ArtistDetail>(
      `/api/artist-by-name?${params.toString()}`,
      signal,
    );
  }

  async listOfflineTracks(signal?: AbortSignal): Promise<OfflineListResponse> {
    return this.getJson<OfflineListResponse>('/api/offline', signal);
  }

  async downloadOfflineTrack(track: Track): Promise<OfflineTrackEntry> {
    const res = await fetch(`${this.baseUrl}/api/offline/download`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(track),
    });
    if (!res.ok) {
      const detail = await res.text().catch(() => res.statusText);
      throw new Error(`Offline download error (${res.status}): ${detail}`);
    }
    return (await res.json()) as OfflineTrackEntry;
  }

  async deleteOfflineTrack(videoId: string): Promise<void> {
    const res = await fetch(
      `${this.baseUrl}/api/offline/${encodeURIComponent(videoId)}`,
      { method: 'DELETE' },
    );
    if (!res.ok) {
      const detail = await res.text().catch(() => res.statusText);
      throw new Error(`Offline delete error (${res.status}): ${detail}`);
    }
  }

  getOfflineAudioUrl(videoId: string): string {
    return `${this.baseUrl}/api/offline/audio/${encodeURIComponent(videoId)}`;
  }
}

export function formatArtists(artists: string[]): string {
  return artists.length > 0 ? artists.join(', ') : 'Unknown Artist';
}

export function formatSeconds(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const total = Math.floor(seconds);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}
