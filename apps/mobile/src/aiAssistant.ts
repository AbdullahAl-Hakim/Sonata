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
}

export interface AiRequestInput {
  apiKey: string;
  model?: string;
  prompt: string;
  imageBase64?: string | null;
  imageMimeType?: string | null;
  existingPlaylists: string[];
}

export interface GeminiModelInfo {
  id: string;
  displayName: string;
}

export const DEFAULT_GEMINI_MODEL = 'gemini-3.5-flash-lite';

export const PRESET_GEMINI_MODELS: GeminiModelInfo[] = [
  { id: 'gemini-3.5-flash-lite', displayName: 'Gemini 3.5 Flash Lite' },
  { id: 'gemini-2.5-flash-lite', displayName: 'Gemini 2.5 Flash Lite' },
  { id: 'gemini-2.5-pro', displayName: 'Gemini 2.5 Pro' },
];

const GEMINI_API_BASE = 'https://generativelanguage.googleapis.com/v1beta';

export async function fetchAvailableGeminiModels(
  apiKey: string,
): Promise<GeminiModelInfo[]> {
  const cleanKey = apiKey.trim();
  if (!cleanKey) {
    throw new Error('Masukkan Gemini API Key terlebih dahulu.');
  }

  const res = await fetch(
    `${GEMINI_API_BASE}/models?key=${encodeURIComponent(cleanKey)}`,
  );
  if (!res.ok) {
    let errMsg = `Gagal memuat daftar model (${res.status})`;
    try {
      const errJson = await res.json();
      if (errJson?.error?.message) errMsg = errJson.error.message;
    } catch {
      // ignore
    }
    throw new Error(errMsg);
  }

  const data = await res.json();
  const list: any[] = Array.isArray(data?.models) ? data.models : [];
  const result: GeminiModelInfo[] = [];

  for (const m of list) {
    const rawName = String(m?.name ?? '');
    const id = rawName.replace(/^models\//, '').trim();
    const methods: string[] = Array.isArray(m?.supportedGenerationMethods)
      ? m.supportedGenerationMethods
      : [];
    if (!id || !id.toLowerCase().includes('gemini')) continue;
    if (!methods.includes('generateContent')) continue;
    // Skip embedding / tts / image-only / robotics / computer-use specialized models
    if (/(embedding|tts|imagen|veo|robotics|computer-use)/i.test(id)) continue;

    result.push({
      id,
      displayName: String(m?.displayName || id),
    });
  }

  // Sort newest / flash models near top
  result.sort((a, b) => b.id.localeCompare(a.id));
  return result;
}

export async function runSonataAi(
  input: AiRequestInput,
): Promise<AiMusicResult> {
  const apiKey = input.apiKey.trim();
  if (!apiKey) {
    throw new Error(
      'Gemini API Key belum diatur. Masukkan API Key di Pengaturan terlebih dahulu.',
    );
  }

  const playlistListText =
    input.existingPlaylists.length > 0
      ? `Playlist yang sudah ada di Sonata milik user: ${input.existingPlaylists.map((p) => `"${p}"`).join(', ')}.`
      : 'User belum memiliki playlist pribadi di Sonata.';

  const systemInstruction = `Kamu adalah Sonata AI, asisten musik pintar di dalam aplikasi musik Sonata.
Tugasmu:
1. Jika user melampirkan gambar (misalnya screenshot playlist Spotify, Apple Music, YouTube, catatan lagu, atau IG Story), baca dan ekstrak SEMUA judul lagu beserta nama artis yang terlihat di gambar secara akurat (maksimal 30 lagu).
2. Jika user tidak melampirkan gambar, berikan rekomendasi lagu yang tepat sesuai permintaan user (default 10 lagu kecuali user menyebut jumlah lain, maksimal 25 lagu).
3. Pahami maksud perintah user untuk menentukan "action":
   - "create_playlist": jika user minta buat playlist baru (atau melampirkan screenshot playlist tanpa instruksi spesifik lain). Berikan "playlistName" yang sesuai (dari permintaan user atau nama playlist yang terlihat di gambar).
   - "add_to_playlist": jika user minta menambahkan ke playlist yang sudah ada. Isi "playlistName" persis seperti nama playlist yang ada.
   - "play_queue": jika user minta langsung putar atau masukkan ke antrean.
   - "search_only": jika user hanya minta carikan daftar lagu untuk dilihat dulu.
4. ${playlistListText}

WAJIB balas HANYA dalam format JSON valid dengan struktur persis ini:
{
  "action": "create_playlist" | "add_to_playlist" | "play_queue" | "search_only",
  "playlistName": "Nama Playlist (opsional)",
  "reply": "Penjelasan singkat ramah dalam Bahasa Indonesia",
  "songs": [
    { "title": "Judul Lagu", "artist": "Nama Artis" }
  ]
}`;

  const parts: Array<Record<string, any>> = [];
  if (input.imageBase64) {
    parts.push({
      inline_data: {
        mime_type: input.imageMimeType || 'image/jpeg',
        data: input.imageBase64,
      },
    });
  }

  const userPrompt =
    input.prompt.trim() ||
    (input.imageBase64
      ? 'Ekstrak semua lagu dari gambar ini dan buatkan playlist baru.'
      : 'Rekomendasikan 10 lagu populer yang enak didengar.');

  parts.push({ text: userPrompt });

  const modelId = (input.model || DEFAULT_GEMINI_MODEL)
    .replace(/^models\//, '')
    .trim();
  const endpoint = `${GEMINI_API_BASE}/models/${encodeURIComponent(modelId)}:generateContent`;

  const res = await fetch(`${endpoint}?key=${encodeURIComponent(apiKey)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      system_instruction: {
        parts: [{ text: systemInstruction }],
      },
      contents: [
        {
          role: 'user',
          parts,
        },
      ],
      generationConfig: {
        temperature: 0.3,
        responseMimeType: 'application/json',
      },
    }),
  });

  if (!res.ok) {
    let errMsg = `Gemini API error (${res.status})`;
    try {
      const errJson = await res.json();
      if (errJson?.error?.message) {
        errMsg = errJson.error.message;
      }
    } catch {
      // ignore
    }
    throw new Error(errMsg);
  }

  const data = await res.json();
  const rawText: string =
    data?.candidates?.[0]?.content?.parts?.[0]?.text ?? '';

  if (!rawText) {
    throw new Error('AI tidak mengembalikan jawaban. Coba ulangi.');
  }

  // Strip optional markdown code fences if present
  const cleaned = rawText
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  let parsed: any;
  try {
    parsed = JSON.parse(cleaned);
  } catch {
    throw new Error('Format jawaban AI tidak valid. Coba ulangi lagi.');
  }

  const validActions: AiMusicAction[] = [
    'create_playlist',
    'add_to_playlist',
    'play_queue',
    'search_only',
  ];
  const action: AiMusicAction = validActions.includes(parsed?.action)
    ? parsed.action
    : 'create_playlist';

  const songs: AiSuggestedSong[] = Array.isArray(parsed?.songs)
    ? parsed.songs
        .map((s: any) => ({
          title: String(s?.title ?? '').trim(),
          artist: String(s?.artist ?? '').trim(),
        }))
        .filter((s: AiSuggestedSong) => s.title.length > 0)
        .slice(0, 30)
    : [];

  return {
    action,
    playlistName:
      typeof parsed?.playlistName === 'string' && parsed.playlistName.trim()
        ? parsed.playlistName.trim()
        : undefined,
    reply:
      typeof parsed?.reply === 'string' && parsed.reply.trim()
        ? parsed.reply.trim()
        : `Berhasil menemukan ${songs.length} lagu.`,
    songs,
  };
}
