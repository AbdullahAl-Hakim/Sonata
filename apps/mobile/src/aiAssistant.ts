import TextRecognition, {
  TextRecognitionScript,
  type TextLine,
} from '@react-native-ml-kit/text-recognition';
import type { Track } from '@music-app/shared';
import type { StandaloneMusicClient } from './innertube';

export type AiMusicAction =
  | 'create_playlist'
  | 'add_to_playlist'
  | 'play_queue'
  | 'search_only';

export interface AiSuggestedSong {
  title: string;
  artist: string;
}

export interface AiMusicResult {
  action: AiMusicAction;
  playlistName?: string;
  reply: string;
  songs: AiSuggestedSong[];
  /** Directly resolved tracks (used for text recommendation mode) */
  resolvedTracks?: Track[];
  /** Raw OCR preview if extracted from an image */
  ocrRawLineCount?: number;
}

export interface LocalAiRequestInput {
  api: StandaloneMusicClient;
  prompt: string;
  imageUri?: string | null;
  existingPlaylists: string[];
  onProgress?: (status: string) => void;
}

interface PositionedLine {
  text: string;
  top: number;
  left: number;
  height: number;
}

const NOISE_EXACT = new Set([
  'play',
  'shuffle',
  'pause',
  'download',
  'downloaded',
  'home',
  'search',
  'explore',
  'samples',
  'library',
  'your library',
  'playlist',
  'public playlist',
  'private playlist',
  'liked songs',
  'lagu yang disukai',
  'beranda',
  'cari',
  'koleksi',
  'acak',
  'putar',
  'unduh',
  'tambahkan',
  'tambah lagu',
  'add songs',
  'add to playlist',
  'find in playlist',
  'cari di playlist',
  'sort',
  'filter',
  'urutkan',
  'edit',
  'share',
  'bagikan',
  'follow',
  'following',
  'mengikuti',
  'ikuti',
  'subscribe',
  'up next',
  'lyrics',
  'lirik',
  'related',
  'terkait',
  'song',
  'songs',
  'video',
  'album',
  'artist',
  'artists',
  'explicit',
  'e',
  'hd',
  'hq',
  '4g',
  '5g',
  'lte',
  'wi-fi',
  'wifi',
  'volte',
  'spotify',
  'youtube music',
  'apple music',
  'sonata',
  'made for you',
  'dibuat untuk anda',
  'recommended',
  'rekomendasi',
]);

function isNoiseLine(raw: string): boolean {
  const s = raw.trim();
  if (!s) return true;
  const lower = s.toLowerCase();

  if (NOISE_EXACT.has(lower)) return true;

  // Single non-CJK punctuation / symbol / single latin char
  if (s.length <= 1 && !/[\u3040-\u30ff\u4e00-\u9faf]/.test(s)) return true;

  // Status bar clock or track duration (e.g. 18:09, 3:45, 04:12, 1:02:33)
  if (/^\d{1,2}[:.]\d{2}(?::\d{2})?$/.test(s)) return true;

  // Pure numbers / track index (e.g. "1", "02", "#3")
  if (/^#?\d{1,3}[.)]?$/.test(s)) return true;

  // Battery / network / speed indicators
  if (/^\d{1,3}%$/.test(s)) return true;
  if (/^\d+(\.\d+)?\s*(kb|mb|gb|b)\/s$/i.test(s)) return true;

  // Playlist stats lines (e.g. "24 songs • 1 hr 20 min", "12 lagu • 45 mnt", "1.2M views")
  if (
    /^\d+[\d.,]*\s*(songs?|tracks?|lagu|likes?|suka|saves?|views?|ditonton|plays?|followers?|pengikut|subscribers?|jam|menit|mnt|hr|min|sec)\b/i.test(
      lower,
    )
  ) {
    return true;
  }

  // Mostly symbols/dots
  if (/^[\s•·\-_=+|:;,.!?/\\()[\]{}<>*~`'"]+$/.test(s)) return true;

  return false;
}

function cleanTrackText(raw: string): string {
  return raw
    .replace(/^#?\d{1,2}[.)]\s+/, '') // leading list numbering "1. " or "01) "
    .replace(/^[•·\-–—*]\s+/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function cleanArtistText(raw: string): string {
  let s = raw
    .replace(/^(?:E|EXPLICIT|LYRICS|VIDEO|SONG)\s*[•·|]?\s*/i, '')
    .replace(/\s*[•·|]\s*\d{1,2}:\d{2}.*$/, '') // trailing "• 3:45"
    .replace(/\s*\d{1,2}:\d{2}\s*$/, '') // trailing "3:45"
    .trim();

  // In YouTube Music / Spotify rows, artist line may be "Artist • Album Name" or "Artist • 12M plays"
  if (s.includes('•') || s.includes('·')) {
    const parts = s
      .split(/[•·]/)
      .map((p) => p.trim())
      .filter(Boolean);
    if (parts.length > 0) {
      // Skip leading "Song" / "Video" tag if present
      const first = parts[0].toLowerCase();
      if (
        (first === 'song' || first === 'video' || first === 'lagu') &&
        parts.length > 1
      ) {
        s = parts[1];
      } else {
        s = parts[0];
      }
    }
  }
  return s.trim();
}

function trySplitInlinePair(line: string): AiSuggestedSong | null {
  // Match "Title - Artist" or "Title — Artist" or "Title – Artist" or "Title by Artist"
  const dashMatch = line.match(/^(.+?)\s+[-–—|]\s+(.+)$/);
  if (dashMatch) {
    const left = cleanTrackText(dashMatch[1]);
    const right = cleanArtistText(dashMatch[2]);
    if (left.length >= 2 && right.length >= 2) {
      return { title: left, artist: right };
    }
  }
  const byMatch = line.match(/^(.+?)\s+(?:by|oleh)\s+(.+)$/i);
  if (byMatch) {
    const left = cleanTrackText(byMatch[1]);
    const right = cleanArtistText(byMatch[2]);
    if (left.length >= 2 && right.length >= 2) {
      return { title: left, artist: right };
    }
  }
  return null;
}

async function recognizeImageLines(imageUri: string): Promise<PositionedLine[]> {
  let result;
  try {
    // Japanese ML Kit recognizer handles both Japanese (Kanji/Kana) AND Latin scripts
    result = await TextRecognition.recognize(
      imageUri,
      TextRecognitionScript.JAPANESE,
    );
  } catch {
    result = await TextRecognition.recognize(
      imageUri,
      TextRecognitionScript.LATIN,
    );
  }

  const lines: PositionedLine[] = [];
  for (const block of result.blocks ?? []) {
    for (const line of block.lines ?? []) {
      const text = (line.text ?? '').trim();
      if (!text) continue;
      const frame = (line as TextLine).frame ?? block.frame;
      lines.push({
        text,
        top: frame?.top ?? 0,
        left: frame?.left ?? 0,
        height: frame?.height ?? 24,
      });
    }
  }

  // Sort top-to-bottom; lines on roughly the same horizontal row sorted left-to-right
  lines.sort((a, b) => {
    const yDiff = a.top - b.top;
    if (Math.abs(yDiff) > Math.min(a.height, b.height) * 0.55) {
      return yDiff;
    }
    return a.left - b.left;
  });

  // Merge fragments that sit on the exact same row (e.g. badge + artist)
  const merged: PositionedLine[] = [];
  for (const item of lines) {
    const prev = merged[merged.length - 1];
    if (
      prev &&
      Math.abs(item.top - prev.top) <= Math.min(prev.height, item.height) * 0.45
    ) {
      // Ignore trailing duration on the right side of the same row
      if (/^\d{1,2}:\d{2}$/.test(item.text)) continue;
      prev.text = `${prev.text} ${item.text}`.trim();
    } else {
      merged.push({ ...item });
    }
  }

  return merged;
}

function parseOcrLinesToSongs(lines: PositionedLine[]): AiSuggestedSong[] {
  const useful = lines.filter((l) => !isNoiseLine(l.text));
  if (useful.length === 0) return [];

  const songs: AiSuggestedSong[] = [];
  const seenKeys = new Set<string>();

  const pushSong = (title: string, artist: string) => {
    const cleanTitle = cleanTrackText(title);
    const cleanArtist = cleanArtistText(artist);
    if (!cleanTitle || cleanTitle.length < 2) return;
    const key = `${cleanTitle.toLowerCase()}|${cleanArtist.toLowerCase()}`;
    if (seenKeys.has(key)) return;
    seenKeys.add(key);
    songs.push({ title: cleanTitle, artist: cleanArtist });
  };

  let i = 0;
  while (i < useful.length && songs.length < 30) {
    const curr = useful[i];
    const inlinePair = trySplitInlinePair(curr.text);
    if (inlinePair) {
      pushSong(inlinePair.title, inlinePair.artist);
      i += 1;
      continue;
    }

    const next = useful[i + 1];
    if (next && !trySplitInlinePair(next.text)) {
      const verticalGap = next.top - (curr.top + curr.height);
      const maxPairGap = Math.max(curr.height * 1.45, 32);
      const horizontalAligned = Math.abs(next.left - curr.left) <= 120;

      // In standard music apps (Spotify / YT Music / Apple Music), artist is directly under title
      if (verticalGap >= -6 && verticalGap <= maxPairGap && horizontalAligned) {
        pushSong(curr.text, next.text);
        i += 2;
        continue;
      }
    }

    pushSong(curr.text, '');
    i += 1;
  }

  return songs;
}

interface ParsedIntent {
  action: AiMusicAction;
  count: number;
  playlistName?: string;
  topic: string;
}

function parseLocalIntent(
  rawPrompt: string,
  hasImage: boolean,
  existingPlaylists: string[],
): ParsedIntent {
  const prompt = rawPrompt.trim();
  const lower = prompt.toLowerCase();

  // 1. Detect requested count (e.g. "15 lagu", "20 songs")
  let count = 12;
  const countMatch = lower.match(/\b(\d{1,2})\s*(?:lagu|songs?|tracks?|judul)\b/i);
  if (countMatch) {
    const n = parseInt(countMatch[1], 10);
    if (Number.isFinite(n)) {
      count = Math.max(3, Math.min(25, n));
    }
  }

  // 2. Detect existing playlist match
  let matchedPlaylist: string | undefined;
  for (const name of existingPlaylists) {
    if (name.trim() && lower.includes(name.trim().toLowerCase())) {
      matchedPlaylist = name;
      break;
    }
  }

  // 3. Detect action
  let action: AiMusicAction;
  if (
    matchedPlaylist &&
    /(tambah|masukin|masukkan|add|simpan|ke playlist)/i.test(lower)
  ) {
    action = 'add_to_playlist';
  } else if (/(buat|bikin|create|simpan jadi)\s*(?:kan|in)?\s*playlist/i.test(lower)) {
    action = 'create_playlist';
  } else if (/(putar|play|antrean|antrian|queue)/i.test(lower)) {
    action = 'play_queue';
  } else if (hasImage) {
    action = 'create_playlist';
  } else {
    action = 'search_only';
  }

  // 4. Clean topic for search / playlist naming
  let topic = prompt
    .replace(/\b\d{1,2}\s*(?:lagu|songs?|tracks?|judul)\b/gi, ' ')
    .replace(
      /\b(tolong|coba|dong|ya|please|pls|carikan|cariin|cari|rekomendasi|rekomendasikan|kasih|buatkan|buatin|buat|bikinin|bikin|create|masukin|masukkan|tambahkan|tambah|add|putar|putarkan|play|simpan|playlist|baru|daftar|lagu|musik|music|songs?|tracks?|yang|enak|didengar|bagus|terbaik|untuk|ke|di|dari|gambar|foto|screenshot|ss|ini|antrean|antrian|queue)\b/gi,
      ' ',
    )
    .replace(/["'“”]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  // 5. Infer playlistName
  let playlistName = matchedPlaylist;
  if (!playlistName) {
    const quoted = prompt.match(/["'“]([^"'”]{2,40})["'”]/);
    if (quoted) {
      playlistName = quoted[1].trim();
    } else if (topic) {
      const titled = topic
        .split(' ')
        .map((w) => (w ? w[0].toUpperCase() + w.slice(1) : ''))
        .join(' ');
      playlistName = `Playlist ${titled}`;
    } else {
      playlistName = hasImage ? 'Playlist dari Gambar' : 'Playlist Sonata';
    }
  }

  return { action, count, playlistName, topic };
}

function buildSearchQueriesForTopic(topic: string): string[] {
  const clean = topic.trim();
  if (!clean) {
    return ['popular hits songs', 'lagu populer indonesia'];
  }
  const lower = clean.toLowerCase();

  // Enhance common short genre/mood queries so YouTube Music returns strong tracks
  const presets: Array<[RegExp, string[]]> = [
    [/\b(j-?pop|jepang|japan)\b/i, [`${clean} hits`, 'J-Pop popular songs']],
    [/\b(k-?pop|korea)\b/i, [`${clean} hits`, 'K-Pop popular songs']],
    [/\b(anime|ost|anisong)\b/i, [`${clean} opening hits`, 'best anime songs']],
    [/\b(city\s*pop)\b/i, ['Japanese city pop hits', 'city pop classics']],
    [/\b(galau|sedih|sad)\b/i, [`lagu ${clean} populer`, `${clean} hits`]],
    [/\b(santai|chill|malam|relax|tidur)\b/i, [`lagu ${clean}`, `${clean} chill music`]],
    [/\b(indo|indonesia)\b/i, [`lagu ${clean} populer`, 'pop indonesia hits']],
    [/\b(lofi|lo-fi)\b/i, ['lofi hip hop chill beats', 'lofi study music']],
    [/\b(rock|metal|punk)\b/i, [`${clean} hits`, `best ${clean} songs`]],
    [/\b(jazz|acoustic|akustik)\b/i, [`${clean} songs`, `${clean} hits`]],
    [/\b(upbeat|semangat|workout|gym|lari)\b/i, [`${clean} hits`, `${clean} music`]],
  ];

  for (const [pattern, queries] of presets) {
    if (pattern.test(lower)) {
      return Array.from(new Set([clean, ...queries]));
    }
  }

  return [clean, `${clean} hits`];
}

export async function runLocalSonataAi(
  input: LocalAiRequestInput,
): Promise<AiMusicResult> {
  const { api, prompt, imageUri, existingPlaylists, onProgress } = input;
  const intent = parseLocalIntent(prompt, Boolean(imageUri), existingPlaylists);

  // MODE 1: Image OCR (Screenshot Playlist -> Extract Songs -> Match in YouTube Music)
  if (imageUri) {
    onProgress?.('Membaca teks dari gambar secara lokal...');
    const rawLines = await recognizeImageLines(imageUri);
    const extractedSongs = parseOcrLinesToSongs(rawLines);

    if (extractedSongs.length === 0) {
      throw new Error(
        'Tidak ada judul lagu yang terbaca dari gambar. Pastikan screenshot jelas dan berisi teks daftar lagu.',
      );
    }

    const found: Track[] = [];
    const seen = new Set<string>();
    const total = extractedSongs.length;

    for (let i = 0; i < total; i++) {
      const s = extractedSongs[i];
      onProgress?.(`Mencocokkan lagu ${i + 1}/${total} di YouTube Music...`);
      const q = s.artist ? `${s.title} ${s.artist}` : s.title;
      try {
        const searchRes = await api.searchSongs(q, 2);
        const best = searchRes.tracks[0];
        if (best && !seen.has(best.videoId)) {
          seen.add(best.videoId);
          found.push(best);
        }
      } catch {
        // skip single failed lookup
      }
    }

    return {
      action: intent.action,
      playlistName: intent.playlistName || 'Playlist dari Gambar',
      reply:
        found.length > 0
          ? `Berhasil membaca ${extractedSongs.length} baris lagu dari gambar dan menemukan ${found.length} lagu di Sonata.`
          : `Membaca ${extractedSongs.length} teks dari gambar, tetapi belum ada lagu yang cocok. Coba crop area daftar lagunya saja.`,
      songs: extractedSongs,
      resolvedTracks: found,
      ocrRawLineCount: rawLines.length,
    };
  }

  // MODE 2: Text Recommendation / Smart Search (YouTube Music Search + Recommendations)
  onProgress?.('Mencari rekomendasi lagu di YouTube Music...');
  const queries = buildSearchQueriesForTopic(intent.topic);
  const collected: Track[] = [];
  const seen = new Set<string>();

  for (const q of queries) {
    if (collected.length >= intent.count) break;
    try {
      const res = await api.searchSongs(q, Math.min(25, intent.count + 5));
      for (const tr of res.tracks) {
        if (!seen.has(tr.videoId)) {
          seen.add(tr.videoId);
          collected.push(tr);
        }
      }
    } catch {
      // try next query
    }
  }

  // Enrich with YouTube Music Radio recommendations if we still need more tracks
  if (collected.length > 0 && collected.length < intent.count) {
    onProgress?.('Menambahkan rekomendasi lagu serupa...');
    try {
      const seeds = collected.slice(0, 3).map((t) => t.videoId);
      const rec = await api.getRecommendations(seeds, intent.count);
      for (const tr of rec.tracks) {
        if (!seen.has(tr.videoId)) {
          seen.add(tr.videoId);
          collected.push(tr);
        }
      }
    } catch {
      // ignore enrichment error
    }
  }

  const finalTracks = collected.slice(0, intent.count);
  const songs: AiSuggestedSong[] = finalTracks.map((tr) => ({
    title: tr.title,
    artist: tr.artists.join(', '),
  }));

  const label = intent.topic || 'pilihan populer';
  return {
    action: intent.action,
    playlistName: intent.playlistName,
    reply:
      finalTracks.length > 0
        ? `Menemukan ${finalTracks.length} rekomendasi lagu untuk "${label}".`
        : `Belum menemukan lagu untuk "${label}". Coba kata kunci genre atau artis lain.`,
    songs,
    resolvedTracks: finalTracks,
  };
}
