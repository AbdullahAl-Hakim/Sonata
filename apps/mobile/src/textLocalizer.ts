import AsyncStorage from '@react-native-async-storage/async-storage';

export type TextDisplayMode = 'original' | 'romaji' | 'id';

const CACHE_STORAGE_KEY = 'sonata_mobile_text_cache_v1';

// Detects Japanese (Hiragana, Katakana, Kanji), Korean (Hangul), or Chinese characters
const NON_LATIN_RE = /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uac00-\ud7af]/;

// Curated dictionary for iconic Japanese/Korean artists so their Latin names are instant & 100% accurate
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
  '宇多田 ヒカル': 'Hikaru Utada',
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
  '平井大': 'Dai Hirai',
  '清水翔太': 'Shota Shimizu',
  '西野カナ': 'Kana Nishino',
  '浜崎あゆみ': 'Ayumi Hamasaki',
  '安室奈美恵': 'Namie Amuro',
  '倉木麻衣': 'Mai Kuraki',
  '小田和正': 'Kazumasa Oda',
  '秦基博': 'Motohiro Hata',
  '森山直太朗': 'Naotaro Moriyama',
  '中島美嘉': 'Mika Nakashima',
  '絢香': 'Ayaka',
  '家入レオ': 'Leo Ieiri',
  '大塚愛': 'Ai Otsuka',
  'いきものがかり': 'Ikimonogakari',
  'ゆず': 'Yuzu',
  'コブクロ': 'Kobukuro',
  '桑田佳祐': 'Keisuke Kuwata',
  'サザンオールスターズ': 'Southern All Stars',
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
  'アイヴ': 'IVE',
  'ルセラフィム': 'LE SSERAFIM',
  'ニュージーンズ': 'NewJeans',
  'エスパ': 'aespa',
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
  '임영웅': 'Lim Young Woong',
  '잔나비': 'JANNABI',
  '악뮤': 'AKMU',
  '볼빨간사춘기': 'BOL4',
  '데이식스': 'DAY6',
};

type CacheMap = Record<string, string>;

class TextLocalizer {
  private cache: CacheMap = {};
  private inflight = new Set<string>();
  private listeners = new Set<() => void>();
  private persistTimer: ReturnType<typeof setTimeout> | null = null;
  private loaded = false;

  async init(): Promise<void> {
    if (this.loaded) return;
    this.loaded = true;
    try {
      const raw = await AsyncStorage.getItem(CACHE_STORAGE_KEY);
      if (raw) {
        this.cache = JSON.parse(raw) as CacheMap;
      }
    } catch {
      // ignore
    }
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit() {
    for (const l of this.listeners) {
      l();
    }
  }

  private schedulePersist() {
    if (this.persistTimer) clearTimeout(this.persistTimer);
    this.persistTimer = setTimeout(() => {
      // Keep cache bounded to 800 entries
      const keys = Object.keys(this.cache);
      if (keys.length > 800) {
        const trimmed: CacheMap = {};
        for (const k of keys.slice(keys.length - 800)) {
          trimmed[k] = this.cache[k];
        }
        this.cache = trimmed;
      }
      AsyncStorage.setItem(CACHE_STORAGE_KEY, JSON.stringify(this.cache)).catch(
        () => {},
      );
    }, 800);
  }

  async clearCache(): Promise<void> {
    this.cache = {};
    await AsyncStorage.removeItem(CACHE_STORAGE_KEY).catch(() => {});
    this.emit();
  }

  hasNonLatin(text: string): boolean {
    return NON_LATIN_RE.test(text);
  }

  /**
   * Synchronously returns the best display text available right now,
   * and triggers a background fetch if not cached yet.
   * For `kind === 'artist'`, mode 'id' still uses 'romaji' so artist names stay natural.
   */
  localize(
    text: string | null | undefined,
    mode: TextDisplayMode,
    kind: 'artist' | 'title' = 'title',
  ): string {
    const raw = (text ?? '').trim();
    if (!raw || mode === 'original' || !NON_LATIN_RE.test(raw)) {
      return raw;
    }

    const effectiveMode: 'romaji' | 'id' =
      kind === 'artist' ? 'romaji' : mode;

    if (effectiveMode === 'romaji' && KNOWN_ARTIST_ROMAJI[raw]) {
      return KNOWN_ARTIST_ROMAJI[raw];
    }

    const key = `${effectiveMode}:${raw}`;
    if (this.cache[key]) {
      return this.cache[key];
    }

    if (!this.inflight.has(key)) {
      this.inflight.add(key);
      this.fetchLocalized(raw, effectiveMode)
        .then((result) => {
          if (result && result !== raw) {
            this.cache[key] = result;
            this.schedulePersist();
            this.emit();
          } else {
            // Cache original to prevent re-fetching endlessly
            this.cache[key] = raw;
          }
        })
        .catch(() => {})
        .finally(() => {
          this.inflight.delete(key);
        });
    }

    return raw;
  }

  localizeArtists(
    artists: string[],
    mode: TextDisplayMode,
  ): string {
    if (!artists || artists.length === 0) return 'Unknown Artist';
    return artists
      .map((a) => this.localize(a, mode, 'artist'))
      .filter(Boolean)
      .join(', ');
  }

  private async fetchLocalized(
    text: string,
    mode: 'romaji' | 'id',
  ): Promise<string> {
    const tl = mode === 'id' ? 'id' : 'en';
    const dt = mode === 'romaji' ? 'dt=rm&dt=t' : 'dt=t';
    const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=${tl}&${dt}&q=${encodeURIComponent(text)}`;

    const res = await fetch(url);
    if (!res.ok) return text;
    const data = await res.json();

    if (mode === 'romaji') {
      // Google Translate returns transliteration in data[0][last][3] (source romanization)
      const segments = Array.isArray(data?.[0]) ? data[0] : [];
      const romajiParts: string[] = [];
      for (const seg of segments) {
        if (Array.isArray(seg) && typeof seg[3] === 'string' && seg[3].trim()) {
          romajiParts.push(seg[3].trim());
        }
      }
      if (romajiParts.length > 0) {
        return romajiParts.join(' ');
      }
      // Fallback to translated English name if romanization is absent
      const translatedParts = segments
        .map((seg: any) => (Array.isArray(seg) && typeof seg[0] === 'string' ? seg[0] : ''))
        .join('')
        .trim();
      return translatedParts || text;
    }

    // Mode 'id': Indonesian translation in data[0][i][0]
    const segments = Array.isArray(data?.[0]) ? data[0] : [];
    const translated = segments
      .map((seg: any) => (Array.isArray(seg) && typeof seg[0] === 'string' ? seg[0] : ''))
      .join('')
      .trim();
    return translated || text;
  }
}

export const textLocalizer = new TextLocalizer();
