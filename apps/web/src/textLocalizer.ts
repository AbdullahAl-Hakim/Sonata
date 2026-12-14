export type TextDisplayMode = 'original' | 'romaji' | 'id';

const CACHE_KEY = 'sonata_desktop_text_cache_v1';
const NON_LATIN_RE = /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uac00-\ud7af]/;

const KNOWN_ARTIST_ROMAJI: Record<string, string> = {
  '米津玄師': 'Kenshi Yonezu',
  'ずっと真夜中でいいのに。': 'ZUTOMAYO',
  'ずっと真夜中でいいのに': 'ZUTOMAYO',
  'ヨルシカ': 'Yorushika',
  'あいみょん': 'Aimyon',
  '優里': 'Yuuri',
  '藤井 風': 'Fujii Kaze',
  '藤井風': 'Fujii Kaze',
  '緑黄色社会': 'Ryokuoushoku Shakai',
  'Official髭男dism': 'Official HIGE DANdism',
  '宇多田ヒカル': 'Hikaru Utada',
  '宇多田 ヒカル': 'Hikaru Utada',
  '椎名林檎': 'Sheena Ringo',
  '東京事変': 'Tokyo Jihen',
  '星野源': 'Gen Hoshino',
  '星野 源': 'Gen Hoshino',
  '菅田将暉': 'Masaki Suda',
  '幾田りら': 'Lilas Ikuta',
  '大森元貴': 'Motoki Ohmori',
  'サカナクション': 'Sakanaction',
  'スピッツ': 'Spitz',
  '嵐': 'Arashi',
  '中島みゆき': 'Miyuki Nakajima',
  '松原みき': 'Miki Matsubara',
  '竹内まりや': 'Mariya Takeuchi',
  '山下達郎': 'Tatsuro Yamashita',
  '杏里': 'Anri',
  '坂本龍一': 'Ryuichi Sakamoto',
  '久石譲': 'Joe Hisaishi',
  '澤野弘之': 'Hiroyuki Sawano',
  '梶浦由記': 'Yuki Kajiura',
  '高橋洋子': 'Yoko Takahashi',
  '藍井エイル': 'Eir Aoi',
  '西川貴教': 'Takanori Nishikawa',
  '美波': 'Minami',
  'まふまふ': 'Mafumafu',
  'そらる': 'Soraru',
  '須田景凪': 'Keina Suda',
  'キタニタツヤ': 'Tatsuya Kitani',
  'なとり': 'natori',
  '羊文学': 'Hitsujibungaku',
  'マカロニえんぴつ': 'Macaroni Empitsu',
  'クリープハイプ': 'CreepHyp',
  'いきものがかり': 'Ikimonogakari',
  'ゆず': 'Yuzu',
  'ポルノグラフィティ': 'Porno Graffitti',
  'アジアン・カンフー・ジェネレーション': 'ASIAN KUNG-FU GENERATION',
  'バンプ・オブ・チキン': 'BUMP OF CHICKEN',
  'ラッドウィンプス': 'RADWIMPS',
  'ワンオクロック': 'ONE OK ROCK',
  'ミセスグリーンアップル': 'Mrs. GREEN APPLE',
  'キングヌー': 'King Gnu',
  'ヨアソビ': 'YOASOBI',
  'アド': 'Ado',
  'バウンディ': 'Vaundy',
  '防弾少年団': 'BTS',
  '방탄소년단': 'BTS',
  '아이유': 'IU',
  '블랙핑크': 'BLACKPINK',
  '트와이스': 'TWICE',
  '세븐틴': 'SEVENTEEN',
  '뉴진스': 'NewJeans',
  '에스파': 'aespa',
  '아이브': 'IVE',
  '르세라핌': 'LE SSERAFIM',
  '스트레이 키즈': 'Stray Kids',
  '태연': 'TAEYEON',
  '백현': 'BAEKHYUN',
};

const memCache = new Map<string, string>();
const inFlight = new Set<string>();
const listeners = new Set<() => void>();
let cacheLoaded = false;

function ensureCacheLoaded() {
  if (cacheLoaded) return;
  cacheLoaded = true;
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as Record<string, string>;
    for (const [k, v] of Object.entries(parsed)) {
      memCache.set(k, v);
    }
  } catch {
    // ignore
  }
}

function saveCache() {
  try {
    const entries = Array.from(memCache.entries()).slice(-600);
    localStorage.setItem(CACHE_KEY, JSON.stringify(Object.fromEntries(entries)));
  } catch {
    // ignore
  }
}

function notify() {
  listeners.forEach((fn) => fn());
}

export function subscribeTextLocalizer(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function capitalizeWords(input: string): string {
  return input
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/(^|\s)([a-z])/g, (_, sep, ch) => `${sep}${ch.toUpperCase()}`);
}

async function fetchLocalized(text: string, mode: 'romaji' | 'id') {
  const key = `${mode}::${text}`;
  if (memCache.has(key) || inFlight.has(key)) return;
  inFlight.add(key);

  try {
    const url =
      mode === 'romaji'
        ? `https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=en&dt=rm&q=${encodeURIComponent(text)}`
        : `https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=id&dt=t&q=${encodeURIComponent(text)}`;

    const res = await fetch(url);
    if (!res.ok) return;
    const data = (await res.json()) as unknown[];

    let result = '';
    if (mode === 'romaji') {
      const blocks = Array.isArray(data?.[0]) ? (data[0] as unknown[][]) : [];
      result = blocks
        .map((b) => (typeof b?.[3] === 'string' ? b[3] : typeof b?.[2] === 'string' ? b[2] : ''))
        .join(' ')
        .trim();
      if (result) result = capitalizeWords(result);
    } else {
      const blocks = Array.isArray(data?.[0]) ? (data[0] as unknown[][]) : [];
      result = blocks
        .map((b) => (typeof b?.[0] === 'string' ? b[0] : ''))
        .join('')
        .trim();
    }

    if (result && result !== text) {
      memCache.set(key, result);
      saveCache();
      notify();
    }
  } catch {
    // ignore network failure
  } finally {
    inFlight.delete(key);
  }
}

export function localizeText(text: string | null | undefined, mode: TextDisplayMode): string {
  const raw = (text ?? '').trim();
  if (!raw || mode === 'original') return raw;
  if (!NON_LATIN_RE.test(raw)) return raw;

  ensureCacheLoaded();

  const known = KNOWN_ARTIST_ROMAJI[raw];
  if (known) return known;

  const key = `${mode}::${raw}`;
  const cached = memCache.get(key);
  if (cached) return cached;

  void fetchLocalized(raw, mode);
  return raw;
}
