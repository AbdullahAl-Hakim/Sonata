export interface Track {
  videoId: string;
  title: string;
  artists: string[];
  album?: string | null;
  albumId?: string | null;
  duration?: string | null;
  durationSeconds?: number | null;
  thumbnail: string;
}

export interface AlbumSummary {
  browseId: string;
  title: string;
  artists: string[];
  year?: string | null;
  type?: string | null;
  thumbnail: string;
}

export interface AlbumDetail {
  browseId: string;
  title: string;
  artists: string[];
  year?: string | null;
  type?: string | null;
  description?: string | null;
  trackCount?: number | null;
  duration?: string | null;
  thumbnail: string;
  tracks: Track[];
}

export interface SearchResponse {
  query: string;
  tracks: Track[];
}

export interface AlbumSearchResponse {
  query: string;
  albums: AlbumSummary[];
}

export interface ChartsResponse {
  country: string;
  tracks: Track[];
}

export interface RecommendationsResponse {
  seeds: string[];
  tracks: Track[];
}

export interface LyricsResponse {
  videoId: string;
  lyrics: string | null;
  source?: string | null;
}

export interface StreamInfo {
  videoId: string;
  title: string;
  audioUrl: string;
  mimeType: string;
  durationSeconds?: number | null;
}

export interface ArtistSummary {
  browseId: string;
  name: string;
  subscribers?: string | null;
  thumbnail: string;
}

export interface ArtistDetail {
  browseId: string;
  name: string;
  subscribers?: string | null;
  description?: string | null;
  thumbnail: string;
  topTracks: Track[];
  albums: AlbumSummary[];
}

export interface ArtistSearchResponse {
  query: string;
  artists: ArtistSummary[];
}

export interface OfflineTrackEntry {
  track: Track;
  sizeBytes: number;
  downloadedAt: number;
  mimeType: string;
}

export interface OfflineListResponse {
  tracks: OfflineTrackEntry[];
}

export interface ShortClip extends Track {
  clipStartSeconds: number;
  clipDurationSeconds: number;
  viewsText?: string | null;
}

export interface ShortsFeedResponse {
  clips: ShortClip[];
}

export interface VideoMatchResponse {
  sourceVideoId: string;
  matchedVideoId: string | null;
  title?: string | null;
  durationSeconds?: number | null;
  hasVideo: boolean;
}

export type ShortsGenreId =
  | 'foryou'
  | 'indo'
  | 'pop'
  | 'hiphop'
  | 'rnb'
  | 'rock'
  | 'indie'
  | 'kpop'
  | 'jpop'
  | 'edm'
  | 'lofi'
  | 'acoustic';

export interface ShortsGenreOption {
  id: ShortsGenreId;
  label: string;
}

export const SHORTS_GENRES: ShortsGenreOption[] = [
  { id: 'foryou', label: 'Untukmu' },
  { id: 'indo', label: 'Indo' },
  { id: 'pop', label: 'Pop' },
  { id: 'hiphop', label: 'Hip-Hop' },
  { id: 'rnb', label: 'R&B' },
  { id: 'rock', label: 'Rock' },
  { id: 'indie', label: 'Indie' },
  { id: 'kpop', label: 'K-Pop' },
  { id: 'jpop', label: 'J-Pop' },
  { id: 'edm', label: 'EDM' },
  { id: 'lofi', label: 'Jazz & Lo-Fi' },
  { id: 'acoustic', label: 'Galau' },
];
