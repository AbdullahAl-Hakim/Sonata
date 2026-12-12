import type { AlbumDetail, AlbumSummary, Track } from '@music-app/shared';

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
}
