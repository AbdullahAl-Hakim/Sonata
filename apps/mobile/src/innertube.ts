import type {
  AlbumDetail,
  AlbumSummary,
  ShortClip,
  Track,
  VideoMatchResponse,
} from '@music-app/shared';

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

const YTM_BASE = 'https://music.youtube.com/youtubei/v1';
const PLAYER_URL =
  'https://www.youtube.com/youtubei/v1/player?prettyPrint=false';
const VISITOR_URL =
  'https://www.youtube.com/youtubei/v1/visitor_id?prettyPrint=false';

const WEB_REMIX_HEADERS = {
  'Content-Type': 'application/json',
  Origin: 'https://music.youtube.com',
  Referer: 'https://music.youtube.com/',
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
};

const WEB_REMIX_CONTEXT = {
  client: {
    clientName: 'WEB_REMIX',
    clientVersion: '1.20250101.01.00',
    hl: 'en',
    gl: 'ID',
  },
};

const VISIONOS_UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 15_7_3) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15';

const VISIONOS_CLIENT = {
  clientName: 'VISIONOS',
  clientVersion: '1.02',
  deviceMake: 'Apple',
  deviceModel: 'RealityDevice17,1',
  osName: 'visionOS',
  osVersion: '26.5.23O471',
  hl: 'en',
  gl: 'ID',
};

let cachedVisitorData: { value: string; expiresAt: number } | null = null;

// In-memory stream URL cache (25 min TTL)
const streamCache = new Map<
  string,
  { expiresAt: number; url: string; headers: Record<string, string> }
>();

const videoStreamCache = new Map<
  string,
  {
    expiresAt: number;
    url: string;
    headers: Record<string, string>;
    width: number;
    height: number;
    durationSeconds: number;
  }
>();

const videoMatchCache = new Map<string, VideoMatchResponse>();

function pickBestThumb(thumbnails: any[] | undefined): string {
  if (!Array.isArray(thumbnails) || thumbnails.length === 0) return '';
  let best = thumbnails[0];
  for (const t of thumbnails) {
    if ((t?.width ?? 0) > (best?.width ?? 0)) best = t;
  }
  return String(best?.url ?? '');
}

function getRunsText(obj: any): string {
  if (!obj) return '';
  if (typeof obj === 'string') return obj;
  if (typeof obj.simpleText === 'string') return obj.simpleText;
  if (Array.isArray(obj.runs)) {
    return obj.runs.map((r: any) => r?.text ?? '').join('');
  }
  return '';
}

function collectByKey(root: any, targetKey: string, out: any[] = []): any[] {
  if (!root || typeof root !== 'object') return out;
  if (Array.isArray(root)) {
    for (const item of root) collectByKey(item, targetKey, out);
    return out;
  }
  for (const [k, v] of Object.entries(root)) {
    if (k === targetKey) out.push(v);
    else if (v && typeof v === 'object') collectByKey(v, targetKey, out);
  }
  return out;
}

function parseFlexColumns(renderer: any): {
  title: string;
  artists: string[];
  album?: string | null;
  albumId?: string | null;
  duration?: string | null;
  year?: string | null;
} {
  const cols = renderer?.flexColumns ?? [];
  const title = getRunsText(
    cols[0]?.musicResponsiveListItemFlexColumnRenderer?.text,
  );

  const subRuns: any[] =
    cols[1]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs ?? [];

  const artists: string[] = [];
  let album: string | null = null;
  let albumId: string | null = null;
  let duration: string | null = null;
  let year: string | null = null;

  for (const run of subRuns) {
    const text = String(run?.text ?? '').trim();
    if (!text || text === '•' || text === ',' || text === '&') continue;

    const browseId: string | undefined =
      run?.navigationEndpoint?.browseEndpoint?.browseId;
    const pageType: string | undefined =
      run?.navigationEndpoint?.browseEndpoint
        ?.browseEndpointContextSupportedConfigs
        ?.browseEndpointContextMusicConfig?.pageType;

    if (pageType === 'MUSIC_PAGE_TYPE_ALBUM' || browseId?.startsWith('MPREb_')) {
      album = text;
      albumId = browseId ?? null;
    } else if (
      pageType === 'MUSIC_PAGE_TYPE_ARTIST' ||
      browseId?.startsWith('UC')
    ) {
      artists.push(text);
    } else if (/^\d{1,2}:\d{2}(:\d{2})?$/.test(text)) {
      duration = text;
    } else if (/^(19|20)\d{2}$/.test(text)) {
      year = text;
    } else if (
      artists.length === 0 &&
      !['Song', 'Video', 'Album', 'Single', 'EP'].includes(text)
    ) {
      artists.push(text);
    }
  }

  // Also check fixedColumns for duration (used in Album detail tracklist)
  const fixedCols = renderer?.fixedColumns ?? [];
  for (const fc of fixedCols) {
    const txt = getRunsText(
      fc?.musicResponsiveListItemFixedColumnRenderer?.text,
    ).trim();
    if (/^\d{1,2}:\d{2}(:\d{2})?$/.test(txt)) {
      duration = txt;
    }
  }

  return { title, artists, album, albumId, duration, year };
}

function extractVideoId(renderer: any): string | null {
  const fromPlaylist = renderer?.playlistItemData?.videoId;
  if (typeof fromPlaylist === 'string' && fromPlaylist) return fromPlaylist;

  const fromOverlay =
    renderer?.overlay?.musicItemThumbnailOverlayRenderer?.content
      ?.musicPlayButtonRenderer?.playNavigationEndpoint?.watchEndpoint?.videoId;
  if (typeof fromOverlay === 'string' && fromOverlay) return fromOverlay;

  const fromCols =
    renderer?.flexColumns?.[0]?.musicResponsiveListItemFlexColumnRenderer?.text
      ?.runs?.[0]?.navigationEndpoint?.watchEndpoint?.videoId;
  if (typeof fromCols === 'string' && fromCols) return fromCols;

  return null;
}

async function ytmPost(endpoint: string, payload: Record<string, any>) {
  const res = await fetch(`${YTM_BASE}/${endpoint}?prettyPrint=false`, {
    method: 'POST',
    headers: WEB_REMIX_HEADERS,
    body: JSON.stringify({ context: WEB_REMIX_CONTEXT, ...payload }),
  });
  if (!res.ok) {
    throw new Error(`YouTube Music error (${res.status})`);
  }
  return res.json();
}

export class StandaloneMusicClient {
  async searchSongs(query: string, limit = 25): Promise<{ query: string; tracks: Track[] }> {
    const data = await ytmPost('search', {
      query,
      params: 'EgWKAQIIAWoKEAkQBRAKEAMQBA%3D%3D',
    });

    const renderers = collectByKey(data, 'musicResponsiveListItemRenderer');
    const seen = new Set<string>();
    const tracks: Track[] = [];

    for (const r of renderers) {
      const videoId = extractVideoId(r);
      if (!videoId || seen.has(videoId)) continue;
      seen.add(videoId);

      const meta = parseFlexColumns(r);
      const thumbnail = pickBestThumb(
        r?.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails,
      );

      tracks.push({
        videoId,
        title: meta.title || 'Untitled',
        artists: meta.artists,
        album: meta.album,
        albumId: meta.albumId,
        duration: meta.duration,
        thumbnail,
      });

      if (tracks.length >= limit) break;
    }

    return { query, tracks };
  }

  async searchAlbums(
    query: string,
    limit = 12,
  ): Promise<{ query: string; albums: AlbumSummary[] }> {
    const data = await ytmPost('search', {
      query,
      params: 'EgWKAQIYAWoKEAkQBRAKEAMQBA%3D%3D',
    });

    const renderers = collectByKey(data, 'musicResponsiveListItemRenderer');
    const seen = new Set<string>();
    const albums: AlbumSummary[] = [];

    for (const r of renderers) {
      const browseId: string | undefined =
        r?.navigationEndpoint?.browseEndpoint?.browseId;
      if (!browseId || seen.has(browseId)) continue;
      seen.add(browseId);

      const meta = parseFlexColumns(r);
      const thumbnail = pickBestThumb(
        r?.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails,
      );

      albums.push({
        browseId,
        title: meta.title || 'Untitled Album',
        artists: meta.artists,
        year: meta.year,
        type: 'Album',
        thumbnail,
      });

      if (albums.length >= limit) break;
    }

    return { query, albums };
  }

  async getAlbum(browseId: string): Promise<AlbumDetail> {
    const data = await ytmPost('browse', { browseId });

    const header =
      collectByKey(data, 'musicResponsiveHeaderRenderer')[0] ||
      collectByKey(data, 'musicDetailHeaderRenderer')[0] ||
      {};

    const title = getRunsText(header?.title) || 'Untitled Album';
    const thumbnail = pickBestThumb(
      header?.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails ||
        header?.thumbnail?.croppedSquareThumbnailRenderer?.thumbnail?.thumbnails,
    );

    const strapRuns: any[] =
      header?.straplineTextOne?.runs ?? header?.subtitle?.runs ?? [];
    const artists: string[] = [];
    let year: string | null = null;

    for (const run of [...strapRuns, ...(header?.subtitle?.runs ?? [])]) {
      const text = String(run?.text ?? '').trim();
      if (!text || text === '•' || text === ',') continue;
      if (/^(19|20)\d{2}$/.test(text)) {
        year = text;
      } else if (
        !['Album', 'Single', 'EP'].includes(text) &&
        !artists.includes(text) &&
        artists.length < 3
      ) {
        artists.push(text);
      }
    }

    const renderers = collectByKey(data, 'musicResponsiveListItemRenderer');
    const seen = new Set<string>();
    const tracks: Track[] = [];

    for (const r of renderers) {
      const videoId = extractVideoId(r);
      if (!videoId || seen.has(videoId)) continue;
      seen.add(videoId);

      const meta = parseFlexColumns(r);
      const thumb =
        pickBestThumb(
          r?.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails,
        ) || thumbnail;

      tracks.push({
        videoId,
        title: meta.title || 'Untitled',
        artists: meta.artists.length > 0 ? meta.artists : artists,
        album: title,
        albumId: browseId,
        duration: meta.duration,
        thumbnail: thumb,
      });
    }

    return {
      browseId,
      title,
      artists,
      year,
      type: 'Album',
      trackCount: tracks.length,
      thumbnail,
      tracks,
    };
  }

  async searchArtists(
    query: string,
    limit = 8,
  ): Promise<{ query: string; artists: ArtistSummary[] }> {
    const data = await ytmPost('search', {
      query,
      params: 'EgWKAQIgAWoKEAkQBRAKEAMQBA%3D%3D',
    });

    const renderers = collectByKey(data, 'musicResponsiveListItemRenderer');
    const seen = new Set<string>();
    const artists: ArtistSummary[] = [];

    for (const r of renderers) {
      const browseId: string | undefined =
        r?.navigationEndpoint?.browseEndpoint?.browseId;
      if (!browseId || seen.has(browseId)) continue;
      seen.add(browseId);

      const cols = r?.flexColumns ?? [];
      const name = getRunsText(
        cols[0]?.musicResponsiveListItemFlexColumnRenderer?.text,
      ).trim();
      if (!name) continue;

      const subText = getRunsText(
        cols[1]?.musicResponsiveListItemFlexColumnRenderer?.text,
      );
      const subParts = subText
        .split('•')
        .map((s) => s.trim())
        .filter((s) => s && !/^artist$/i.test(s));
      const subscribers = subParts[0] || null;

      const thumbnail = pickBestThumb(
        r?.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails,
      );

      artists.push({
        browseId,
        name,
        subscribers,
        thumbnail,
      });

      if (artists.length >= limit) break;
    }

    return { query, artists };
  }

  async getArtist(browseId: string): Promise<ArtistDetail> {
    const data = await ytmPost('browse', { browseId });

    const header =
      collectByKey(data, 'musicImmersiveHeaderRenderer')[0] ||
      collectByKey(data, 'musicVisualHeaderRenderer')[0] ||
      collectByKey(data, 'musicHeaderRenderer')[0] ||
      {};

    const name = getRunsText(header?.title).trim() || 'Artis';
    const description = getRunsText(header?.description).trim() || null;
    const subscribers =
      getRunsText(
        header?.subscriptionButton?.subscribeButtonRenderer
          ?.longSubscriberCountText,
      ).trim() ||
      getRunsText(
        header?.subscriptionButton?.subscribeButtonRenderer
          ?.subscriberCountText,
      ).trim() ||
      null;

    const thumbnail = pickBestThumb(
      header?.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails ||
        header?.foregroundThumbnail?.musicThumbnailRenderer?.thumbnail
          ?.thumbnails,
    );

    // Top tracks from musicResponsiveListItemRenderer
    const trackRenderers = collectByKey(data, 'musicResponsiveListItemRenderer');
    const seenTracks = new Set<string>();
    const topTracks: Track[] = [];

    for (const r of trackRenderers) {
      const videoId = extractVideoId(r);
      if (!videoId || seenTracks.has(videoId)) continue;
      seenTracks.add(videoId);

      const meta = parseFlexColumns(r);
      const thumb =
        pickBestThumb(
          r?.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails,
        ) || thumbnail;

      topTracks.push({
        videoId,
        title: meta.title || 'Untitled',
        artists: meta.artists.length > 0 ? meta.artists : [name],
        album: meta.album,
        albumId: meta.albumId,
        duration: meta.duration,
        thumbnail: thumb,
      });

      if (topTracks.length >= 15) break;
    }

    // Albums & Singles from musicTwoRowItemRenderer
    const twoRowRenderers = collectByKey(data, 'musicTwoRowItemRenderer');
    const seenAlbums = new Set<string>();
    const albums: AlbumSummary[] = [];

    for (const r of twoRowRenderers) {
      const albBrowseId: string | undefined =
        r?.navigationEndpoint?.browseEndpoint?.browseId ||
        r?.title?.runs?.[0]?.navigationEndpoint?.browseEndpoint?.browseId;
      const pageType: string | undefined =
        r?.navigationEndpoint?.browseEndpoint
          ?.browseEndpointContextSupportedConfigs
          ?.browseEndpointContextMusicConfig?.pageType;

      const isAlbum =
        pageType === 'MUSIC_PAGE_TYPE_ALBUM' ||
        Boolean(albBrowseId?.startsWith('MPREb_'));

      if (!albBrowseId || !isAlbum || seenAlbums.has(albBrowseId)) continue;
      seenAlbums.add(albBrowseId);

      const title = getRunsText(r?.title).trim();
      if (!title) continue;

      const subRuns: any[] = r?.subtitle?.runs ?? [];
      let year: string | null = null;
      let type = 'Album';
      for (const run of subRuns) {
        const txt = String(run?.text ?? '').trim();
        if (/^(19|20)\d{2}$/.test(txt)) year = txt;
        else if (['Album', 'Single', 'EP'].includes(txt)) type = txt;
      }

      const albThumb = pickBestThumb(
        r?.thumbnailRenderer?.musicThumbnailRenderer?.thumbnail?.thumbnails,
      );

      albums.push({
        browseId: albBrowseId,
        title,
        artists: [name],
        year,
        type,
        thumbnail: albThumb || thumbnail,
      });

      if (albums.length >= 16) break;
    }

    // Fallback if artist page has sparse songs/albums
    let finalTracks = topTracks;
    let finalAlbums = albums;
    if (finalTracks.length < 3 || finalAlbums.length === 0) {
      const [fallbackSongs, fallbackAlbums] = await Promise.all([
        finalTracks.length < 3
          ? this.searchSongs(name, 15).catch(() => ({ query: name, tracks: [] }))
          : Promise.resolve({ query: name, tracks: [] as Track[] }),
        finalAlbums.length === 0
          ? this.searchAlbums(name, 10).catch(() => ({ query: name, albums: [] }))
          : Promise.resolve({ query: name, albums: [] as AlbumSummary[] }),
      ]);
      if (finalTracks.length < 3 && fallbackSongs.tracks.length > 0) {
        finalTracks = fallbackSongs.tracks;
      }
      if (finalAlbums.length === 0 && fallbackAlbums.albums.length > 0) {
        finalAlbums = fallbackAlbums.albums;
      }
    }

    return {
      browseId,
      name,
      subscribers,
      description,
      thumbnail: thumbnail || finalTracks[0]?.thumbnail || finalAlbums[0]?.thumbnail || '',
      topTracks: finalTracks,
      albums: finalAlbums,
    };
  }

  async getArtistByName(artistName: string): Promise<ArtistDetail> {
    const clean = artistName.trim();
    if (!clean) {
      throw new Error('Nama artis tidak valid');
    }

    try {
      const searchRes = await this.searchArtists(clean, 3);
      const exact =
        searchRes.artists.find(
          (a) => a.name.toLowerCase() === clean.toLowerCase(),
        ) ?? searchRes.artists[0];
      if (exact?.browseId) {
        return await this.getArtist(exact.browseId);
      }
    } catch {
      // fallback below
    }

    const [songsRes, albumsRes] = await Promise.all([
      this.searchSongs(clean, 15).catch(() => ({ query: clean, tracks: [] })),
      this.searchAlbums(clean, 10).catch(() => ({ query: clean, albums: [] })),
    ]);

    return {
      browseId: `search_${clean}`,
      name: clean,
      subscribers: null,
      description: null,
      thumbnail:
        albumsRes.albums[0]?.thumbnail || songsRes.tracks[0]?.thumbnail || '',
      topTracks: songsRes.tracks,
      albums: albumsRes.albums,
    };
  }

  async getRecommendations(
    seedIds: string[],
    limit = 16,
  ): Promise<{ seeds: string[]; tracks: Track[] }> {
    const cleanSeeds = seedIds.filter(Boolean).slice(0, 3);
    const seen = new Set<string>(cleanSeeds);
    const tracks: Track[] = [];

    if (cleanSeeds.length > 0) {
      const lists = await Promise.all(
        cleanSeeds.map(async (vid) => {
          try {
            const data = await ytmPost('next', {
              videoId: vid,
              playlistId: `RDAMVM${vid}`,
              isAudioOnly: true,
            });
            const items = collectByKey(data, 'playlistPanelVideoRenderer');
            return items
              .map((item: any): Track | null => {
                const id = item?.videoId;
                if (!id) return null;
                const title = getRunsText(item?.title);
                const longByline = getRunsText(item?.longBylineText);
                const artistName = longByline.split('•')[0]?.trim() || '';
                const duration = getRunsText(item?.lengthText) || null;
                const thumbnail = pickBestThumb(item?.thumbnail?.thumbnails);
                return {
                  videoId: id,
                  title: title || 'Untitled',
                  artists: artistName ? [artistName] : [],
                  duration,
                  thumbnail,
                };
              })
              .filter((x): x is Track => x !== null);
          } catch {
            return [] as Track[];
          }
        }),
      );

      const maxLen = Math.max(...lists.map((l) => l.length), 0);
      for (let i = 0; i < maxLen; i++) {
        for (const list of lists) {
          const tr = list[i];
          if (!tr || seen.has(tr.videoId)) continue;
          seen.add(tr.videoId);
          tracks.push(tr);
          if (tracks.length >= limit) break;
        }
        if (tracks.length >= limit) break;
      }
    }

    if (tracks.length === 0) {
      const fallback = await this.searchSongs('jpop anime hits', limit);
      return { seeds: cleanSeeds, tracks: fallback.tracks };
    }

    return { seeds: cleanSeeds, tracks };
  }

  async getLyrics(videoId: string): Promise<{ videoId: string; lyrics: string | null }> {
    try {
      const nextData = await ytmPost('next', { videoId, isAudioOnly: true });
      const tabs = collectByKey(nextData, 'tabRenderer');
      const lyricsTab = tabs.find(
        (t: any) =>
          String(t?.title ?? '').toLowerCase() === 'lyrics' ||
          String(t?.endpoint?.browseEndpoint?.browseId ?? '').startsWith('MPLYt'),
      );
      const browseId = lyricsTab?.endpoint?.browseEndpoint?.browseId;
      if (!browseId) return { videoId, lyrics: null };

      const browseData = await ytmPost('browse', { browseId });
      const shelf = collectByKey(browseData, 'musicDescriptionShelfRenderer')[0];
      const lyricsText = getRunsText(shelf?.description) || null;
      return { videoId, lyrics: lyricsText };
    } catch {
      return { videoId, lyrics: null };
    }
  }

  private async getVisitorData(): Promise<string | undefined> {
    const now = Date.now();
    if (cachedVisitorData && cachedVisitorData.expiresAt > now) {
      return cachedVisitorData.value;
    }
    try {
      const res = await fetch(VISITOR_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'User-Agent': VISIONOS_UA,
        },
        body: JSON.stringify({
          context: { client: VISIONOS_CLIENT },
        }),
      });
      const json = await res.json();
      const val = json?.responseContext?.visitorData;
      if (typeof val === 'string' && val) {
        cachedVisitorData = { value: val, expiresAt: now + 60 * 60 * 1000 };
        return val;
      }
    } catch {
      // continue without visitorData
    }
    return undefined;
  }

  async resolveAudioStream(
    videoId: string,
  ): Promise<{ url: string; headers: Record<string, string> }> {
    const now = Date.now();
    const cached = streamCache.get(videoId);
    if (cached && cached.expiresAt > now) {
      return { url: cached.url, headers: cached.headers };
    }

    const visitorData = await this.getVisitorData();

    const res = await fetch(PLAYER_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': VISIONOS_UA,
        Origin: 'https://www.youtube.com',
        'X-YouTube-Client-Name': '101',
        'X-YouTube-Client-Version': '1.02',
        ...(visitorData ? { 'X-Goog-Visitor-Id': visitorData } : {}),
      },
      body: JSON.stringify({
        context: {
          client: {
            ...VISIONOS_CLIENT,
            ...(visitorData ? { visitorData } : {}),
          },
        },
        videoId,
        contentCheckOk: true,
        racyCheckOk: true,
      }),
    });

    if (!res.ok) {
      throw new Error(`Gagal memuat stream audio (${res.status})`);
    }

    const json = await res.json();
    const formats: any[] = json?.streamingData?.adaptiveFormats ?? [];

    // Prefer highest-bitrate audio/mp4 (M4A itag 140) for native Android ExoPlayer
    const mp4Audios = formats
      .filter(
        (f) =>
          typeof f?.mimeType === 'string' &&
          f.mimeType.startsWith('audio/mp4') &&
          f.url,
      )
      .sort((a, b) => (b.bitrate ?? 0) - (a.bitrate ?? 0));

    const anyAudios = formats
      .filter(
        (f) =>
          typeof f?.mimeType === 'string' &&
          f.mimeType.startsWith('audio/') &&
          f.url,
      )
      .sort((a, b) => (b.bitrate ?? 0) - (a.bitrate ?? 0));

    const chosen = mp4Audios[0] || anyAudios[0];
    if (!chosen?.url) {
      throw new Error(
        json?.playabilityStatus?.reason ||
          'Audio stream tidak tersedia untuk lagu ini',
      );
    }

    const headers = { 'User-Agent': VISIONOS_UA };
    streamCache.set(videoId, {
      expiresAt: now + 25 * 60 * 1000,
      url: chosen.url,
      headers,
    });

    return { url: chosen.url, headers };
  }

  async resolveVideoStream(videoId: string): Promise<{
    url: string;
    headers: Record<string, string>;
    width: number;
    height: number;
    durationSeconds: number;
  }> {
    const now = Date.now();
    const cached = videoStreamCache.get(videoId);
    if (cached && cached.expiresAt > now) {
      return {
        url: cached.url,
        headers: cached.headers,
        width: cached.width,
        height: cached.height,
        durationSeconds: cached.durationSeconds,
      };
    }

    const visitorData = await this.getVisitorData();

    const res = await fetch(PLAYER_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': VISIONOS_UA,
        Origin: 'https://www.youtube.com',
        'X-YouTube-Client-Name': '101',
        'X-YouTube-Client-Version': '1.02',
        ...(visitorData ? { 'X-Goog-Visitor-Id': visitorData } : {}),
      },
      body: JSON.stringify({
        context: {
          client: {
            ...VISIONOS_CLIENT,
            ...(visitorData ? { visitorData } : {}),
          },
        },
        videoId,
        contentCheckOk: true,
        racyCheckOk: true,
      }),
    });

    if (!res.ok) {
      throw new Error(`Gagal memuat stream video (${res.status})`);
    }

    const json = await res.json();
    const formats: any[] = json?.streamingData?.adaptiveFormats ?? [];
    const headers = { 'User-Agent': VISIONOS_UA };

    // Also opportunistic-cache audio stream from the same /player call so Shorts loads 2x faster
    const mp4Audios = formats
      .filter(
        (f) =>
          typeof f?.mimeType === 'string' &&
          f.mimeType.startsWith('audio/mp4') &&
          f.url,
      )
      .sort((a, b) => (b.bitrate ?? 0) - (a.bitrate ?? 0));
    if (mp4Audios[0]?.url) {
      streamCache.set(videoId, {
        expiresAt: now + 25 * 60 * 1000,
        url: mp4Audios[0].url,
        headers,
      });
    }

    // Prefer H.264 (avc1) video/mp4 360p-720p for smooth Android ExoPlayer decoding
    const avcVideos = formats.filter(
      (f) =>
        typeof f?.mimeType === 'string' &&
        f.mimeType.startsWith('video/mp4') &&
        f.mimeType.includes('avc1') &&
        f.url,
    );

    // Prefer 480p (itag 135) first for fast Shorts startup & seeking, then 360p, then 720p
    const p480 = avcVideos.find((f) => Number(f?.height ?? 0) === 480);
    const p360 = avcVideos.find((f) => Number(f?.height ?? 0) === 360);
    const midRes = avcVideos
      .filter((f) => {
        const h = Number(f?.height ?? 0);
        return h >= 360 && h <= 720;
      })
      .sort((a, b) => Number(a?.height ?? 0) - Number(b?.height ?? 0));

    const anyAvc = [...avcVideos].sort(
      (a, b) => Number(b?.height ?? 0) - Number(a?.height ?? 0),
    );
    const anyMp4 = formats.filter(
      (f) =>
        typeof f?.mimeType === 'string' &&
        f.mimeType.startsWith('video/mp4') &&
        f.url,
    );

    const chosen = p480 || p360 || midRes[0] || anyAvc[0] || anyMp4[0];
    if (!chosen?.url) {
      throw new Error(
        json?.playabilityStatus?.reason || 'Video stream tidak tersedia',
      );
    }

    const width = Number(chosen.width ?? 0);
    const height = Number(chosen.height ?? 0);
    const durationSeconds = Number(json?.videoDetails?.lengthSeconds ?? 0) || 180;

    videoStreamCache.set(videoId, {
      expiresAt: now + 25 * 60 * 1000,
      url: chosen.url,
      headers,
      width,
      height,
      durationSeconds,
    });

    return { url: chosen.url, headers, width, height, durationSeconds };
  }

  async searchVideos(query: string, limit = 10): Promise<Track[]> {
    const data = await ytmPost('search', {
      query,
      params: 'EgWKAQIQAWoKEAkQChAFEAMQBA%3D%3D',
    });

    const renderers = collectByKey(data, 'musicResponsiveListItemRenderer');
    const seen = new Set<string>();
    const tracks: Track[] = [];

    for (const r of renderers) {
      const videoId = extractVideoId(r);
      if (!videoId || seen.has(videoId)) continue;
      seen.add(videoId);

      const meta = parseFlexColumns(r);
      const thumbnail = pickBestThumb(
        r?.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails,
      );

      const parts = (meta.duration ?? '')
        .split(':')
        .map((p) => Number(p))
        .filter((n) => Number.isFinite(n));
      const durationSeconds =
        parts.length === 2
          ? parts[0] * 60 + parts[1]
          : parts.length === 3
            ? parts[0] * 3600 + parts[1] * 60 + parts[2]
            : null;

      tracks.push({
        videoId,
        title: meta.title || 'Untitled',
        artists: meta.artists,
        album: meta.album ?? null,
        albumId: meta.albumId ?? null,
        duration: meta.duration ?? null,
        durationSeconds,
        thumbnail,
      });

      if (tracks.length >= limit) break;
    }

    return tracks;
  }

  async getShortsFeed(
    seeds: string[] = [],
    limit = 18,
    genre = 'foryou',
    excludeIds: string[] = [],
  ): Promise<ShortClip[]> {
    const genreQueries: Record<string, string[]> = {
      indo: [
        'Lagu Indonesia hits official music video',
        'Pop Indonesia terbaru official music video',
        'Musik Indo viral official music video',
        'Band Indonesia legendaris official music video',
        'Penyanyi Indonesia populer official MV',
        'Indie Indonesia terbaru official music video',
        'Lagu cinta Indonesia official music video',
      ],
      pop: [
        'Top pop hits official music video',
        'Global pop hits official music video 2025',
        'Best pop songs official music video',
        'Billboard pop official music video',
        'Dance pop hits official music video',
        'Synth pop official music video',
      ],
      hiphop: [
        'Hip hop rap hits official music video',
        'Trap hip hop official music video',
        'Rap trending official music video',
        'Old school hip hop official music video',
        'Melodic rap official music video',
        'Hip hop Indonesia official music video',
      ],
      rnb: [
        'R&B soul hits official music video',
        'Chill R&B official music video',
        'Modern R&B official music video',
        'Alternative R&B official music video',
        'Smooth R&B ballad official music video',
      ],
      rock: [
        'Rock hits official music video',
        'Alternative rock official music video',
        'Modern rock official music video',
        'Pop punk rock official music video',
        'Classic rock official music video',
        'Rock Indonesia official music video',
      ],
      indie: [
        'Indie pop hits official music video',
        'Indie Indonesia official music video',
        'Dream pop indie official music video',
        'Bedroom pop indie official music video',
        'Indie rock official music video',
      ],
      kpop: [
        'K-Pop hits official music video',
        'Kpop MV 2025 official music video',
        'Best K-Pop official MV',
        'K-Pop boy group official MV',
        'K-Pop girl group official MV',
        'K-R&B K-Indie official music video',
      ],
      jpop: [
        'J-Pop hits official music video',
        'Japanese pop anime song official music video',
        'Jpop MV official music video',
        'J-Rock official music video',
        'City pop Japanese official music video',
      ],
      edm: [
        'EDM electronic dance hits official music video',
        'House electronic official music video',
        'Festival EDM official music video',
        'Future bass electronic official music video',
        'Melodic techno house official music video',
      ],
      lofi: [
        'Jazz soul chill official music video',
        'Lo-fi chill hop official music video',
        'Neo soul jazz official music video',
        'Bossa nova chill official music video',
        'City jazz pop official music video',
      ],
      acoustic: [
        'Lagu galau Indonesia official music video',
        'Acoustic ballad official music video',
        'Sad pop acoustic official music video',
        'Lagu sedih romantis Indonesia official music video',
        'Piano ballad official music video',
      ],
    };

    const pool: string[] = [];
    const customGenre = genreQueries[genre.toLowerCase()];
    if (customGenre) {
      pool.push(...customGenre);
    } else {
      for (const s of seeds) {
        const clean = s.trim();
        if (clean) {
          pool.push(`${clean} official music video`);
        }
      }
      pool.push(
        'Indonesia hits official music video',
        'Top pop official music video',
        'Viral music video 2025',
        'Indie hits official music video',
        'R&B soul official music video',
        'Alternative rock official music video',
        'Lagu terbaru Indonesia official MV',
        'Global hits official music video',
        'K-Pop J-Pop hits official MV',
      );
    }

    // Shuffle query pool so every refresh/load-more fetches fresh videos
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }
    const queries = pool.slice(0, 4);

    const batches = await Promise.all(
      queries.map((q) => this.searchVideos(q, 10).catch(() => [] as Track[])),
    );

    const seen = new Set<string>(excludeIds);
    const clips: ShortClip[] = [];

    for (const list of batches) {
      for (const track of list) {
        if (seen.has(track.videoId)) continue;
        seen.add(track.videoId);
        const dur = track.durationSeconds ?? 180;
        if (dur < 35 || dur > 600) continue;
        const clipStartSeconds = Math.max(20, Math.min(75, Math.floor(dur * 0.3)));
        const clipDurationSeconds = Math.min(
          25,
          Math.max(15, dur - clipStartSeconds),
        );
        clips.push({
          ...track,
          clipStartSeconds,
          clipDurationSeconds,
          viewsText: null,
        });
        if (clips.length >= limit) break;
      }
      if (clips.length >= limit) break;
    }

    // Fisher-Yates shuffle for fresh feed feel
    for (let i = clips.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [clips[i], clips[j]] = [clips[j], clips[i]];
    }

    return clips;
  }

  async matchMusicVideo(
    videoId: string,
    title: string,
    artist: string,
  ): Promise<VideoMatchResponse> {
    const cached = videoMatchCache.get(videoId);
    if (cached) return cached;

    try {
      const own = await this.resolveVideoStream(videoId);
      if (own.width > 0 && own.height > 0 && own.width !== own.height) {
        const res: VideoMatchResponse = {
          sourceVideoId: videoId,
          matchedVideoId: videoId,
          title,
          durationSeconds: own.durationSeconds,
          hasVideo: true,
        };
        videoMatchCache.set(videoId, res);
        return res;
      }
    } catch {
      // fall through to YTM video search
    }

    try {
      const results = await this.searchVideos(
        `${title.trim()} ${artist.trim()} official music video`,
        4,
      );
      const lowerTitle = title.toLowerCase();
      const matched =
        results.find((t) => {
          const lt = t.title.toLowerCase();
          return (
            !lt.includes('reaction') &&
            !lt.includes('karaoke') &&
            !lt.includes('tutorial') &&
            (lt.includes(lowerTitle) ||
              lowerTitle
                .split(/\s+/)
                .slice(0, 2)
                .some((w) => w.length > 2 && lt.includes(w)))
          );
        }) || results[0];

      const res: VideoMatchResponse = matched
        ? {
            sourceVideoId: videoId,
            matchedVideoId: matched.videoId,
            title: matched.title,
            durationSeconds: matched.durationSeconds ?? null,
            hasVideo: true,
          }
        : {
            sourceVideoId: videoId,
            matchedVideoId: null,
            title: null,
            durationSeconds: null,
            hasVideo: false,
          };
      videoMatchCache.set(videoId, res);
      return res;
    } catch {
      const res: VideoMatchResponse = {
        sourceVideoId: videoId,
        matchedVideoId: null,
        title: null,
        durationSeconds: null,
        hasVideo: false,
      };
      videoMatchCache.set(videoId, res);
      return res;
    }
  }
}
