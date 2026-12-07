import { DomainTab, Series } from '../types';
import { getSeriesTotalViews } from '../utils';

/**
 * All 33 standard Khmer consonants from ក to អ
 */
export const KHMER_CONSONANTS: string[] = [
  'ក', 'ខ', 'គ', 'ឃ', 'ង',
  'ច', 'ឆ', 'ជ', 'ឈ', 'ញ',
  'ដ', 'ឋ', 'ឌ', 'ឍ', 'ណ',
  'ត', 'ថ', 'ទ', 'ធ', 'ន',
  'ប', 'ផ', 'ព', 'ភ', 'ម',
  'យ', 'រ', 'ល', 'វ', 'ស',
  'ហ', 'ឡ', 'អ'
];

/**
 * Standard Latin alphabet A to Z
 */
export const LATIN_ALPHABET: string[] = [
  'A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K', 'L', 'M',
  'N', 'O', 'P', 'Q', 'R', 'S', 'T', 'U', 'V', 'W', 'X', 'Y', 'Z'
];

export type CatalogSortMode = 'best' | 'latest' | 'alphabetical' | 'episodes';

/**
 * Domains that use A-Z as their exclusive alphabet filter bar:
 * donghua, anime, movie (Multiple Movie), and recap (សម្រាយរឿង)
 * (ai and series use exclusively Khmer ក ដល់ អ)
 */
export function isLatinAlphabetDomain(domain: DomainTab | string): boolean {
  return domain === 'donghua' || domain === 'anime' || domain === 'movie' || domain === 'recap';
}

/**
 * Strips common boilerplate prefixes (e.g., "រឿង ", "រឿងភាគ ", "ភាពយន្ត ", "សម្រាយរឿង ", brackets, quotes)
 * so that series titles are sorted and matched by their actual distinctive title character.
 */
export function extractCleanTitleForSortAndFilter(rawTitle: string): string {
  if (!rawTitle || typeof rawTitle !== 'string') return '';
  let cleaned = rawTitle.trim();

  // Remove leading bracketed tags like [4K], (HD), 【...】
  cleaned = cleaned.replace(/^(?:[\[\(【《「『][^\]\)】》」』]*[\]\)】》」』]\s*)+/u, '').trim();

  // Remove leading punctuation/quotes/emojis
  cleaned = cleaned.replace(/^[\s"'“”‘’«»《》〈〉•·\-–—:：🔥🎬🐉🎌🎙️🎧🤖✨👑]+/u, '').trim();

  // Strip common generic Khmer prefixes so "រឿង ប្រយុទ្ធទៅកាន់មេឃា" -> "ប្រយុទ្ធទៅកាន់មេឃា"
  const prefixPatterns = [
    /^សម្រាយរឿងភាគ\s+/u,
    /^សម្រាយរឿង\s+/u,
    /^សម្រាយភាពយន្ត\s+/u,
    /^សម្រាយ\s+/u,
    /^រឿងភាគនិយាយខ្មែរ\s+/u,
    /^រឿងនិយាយខ្មែរ\s+/u,
    /^រឿងភាគចិន\s+/u,
    /^រឿងភាគកូរ៉េ\s+/u,
    /^រឿងភាគថៃ\s+/u,
    /^រឿងភាគខ្មែរ\s+/u,
    /^រឿងភាគ\s+/u,
    /^រឿងអេអាយ\s+/u,
    /^រឿង\s*AI\s+/iu,
    /^ភាពយន្តខ្នាតធំ\s+/u,
    /^ភាពយន្ត\s+/u,
    /^រឿង\s+/u
  ];

  for (const regex of prefixPatterns) {
    if (regex.test(cleaned)) {
      const next = cleaned.replace(regex, '').trim();
      if (next.length > 0) {
        cleaned = next;
        break;
      }
    }
  }

  return cleaned || rawTitle.trim();
}

/**
 * Phonetic mapping from Khmer initial consonants to Latin letters (A-Z)
 * so that even Khmer-titled Donghua/Anime/Movies can be found when browsing A-Z.
 */
const KHMER_TO_LATIN_INITIALS: Record<string, string[]> = {
  'ក': ['K', 'C'],
  'ខ': ['K'],
  'គ': ['K', 'G'],
  'ឃ': ['K', 'G'],
  'ង': ['N', 'G'],
  'ច': ['C', 'J'],
  'ឆ': ['C'],
  'ជ': ['C', 'J'],
  'ឈ': ['C'],
  'ញ': ['N'],
  'ដ': ['D'],
  'ឋ': ['T'],
  'ឌ': ['D'],
  'ឍ': ['T', 'D'],
  'ណ': ['N'],
  'ត': ['T'],
  'ថ': ['T'],
  'ទ': ['T', 'D'],
  'ធ': ['T', 'D'],
  'ន': ['N'],
  'ប': ['B', 'P'],
  'ផ': ['P'],
  'ព': ['P'],
  'ភ': ['P'],
  'ម': ['M'],
  'យ': ['Y'],
  'រ': ['R'],
  'ល': ['L'],
  'វ': ['V', 'W'],
  'ស': ['S'],
  'ហ': ['H'],
  'ឡ': ['L'],
  'អ': ['A', 'O', 'E', 'I', 'U']
};

/**
 * Extracts the first Khmer consonant from a string (ignoring leading vowels like េ, ែ, ៃ, ោ, ៅ if placed before in any non-standard encoding, though in Unicode consonant comes first).
 */
export function getFirstKhmerConsonant(text: string): string | null {
  if (!text) return null;
  for (const ch of text) {
    if (ch >= '\u1780' && ch <= '\u17A2') {
      return ch;
    }
  }
  return null;
}

/**
 * Extracts the first Latin letter (A-Z) from a string.
 */
export function getFirstLatinLetter(text: string): string | null {
  if (!text) return null;
  const match = text.match(/[A-Za-z]/);
  return match ? match[0].toUpperCase() : null;
}

/**
 * Determines whether a series matches a selected character filter (ក-អ or A-Z).
 */
export function matchesAlphabetFilter(series: Partial<Series> | any, selectedChar: string): boolean {
  if (!selectedChar || selectedChar === 'all' || selectedChar === 'ទាំងអស់') return true;
  if (!series || !series.title) return false;

  const target = selectedChar.trim();
  if (!target) return true;

  const rawTitle = String(series.title || '').trim();
  const cleanTitle = extractCleanTitleForSortAndFilter(rawTitle);

  // Case 1: Filtering by a Khmer consonant (ក - អ)
  if (target >= '\u1780' && target <= '\u17A2') {
    const cleanFirstConsonant = getFirstKhmerConsonant(cleanTitle);
    if (cleanFirstConsonant === target) return true;

    // Also check if any major word in cleanTitle starts with this Khmer consonant
    const words = cleanTitle.split(/[\s\-:：/()[\]|]+/).filter(Boolean);
    for (const word of words) {
      const firstC = getFirstKhmerConsonant(word);
      if (firstC === target) return true;
    }
    return false;
  }

  // Case 2: Filtering by a Latin letter (A - Z)
  const upperTarget = target.toUpperCase();
  if (/^[A-Z]$/.test(upperTarget)) {
    // 2a. Check if title contains Latin words starting with upperTarget
    const latinWords = cleanTitle.match(/[A-Za-z0-9]+/g);
    if (latinWords && latinWords.length > 0) {
      // Check first Latin word or any capitalized word in title
      if (latinWords[0][0].toUpperCase() === upperTarget) return true;
      if (latinWords.some((w) => w[0].toUpperCase() === upperTarget)) return true;
    }

    // 2b. Check description for English title in parentheses/brackets or leading English words
    const desc = String(series.description || '');
    const descLatinMatch = desc.match(/[A-Za-z]{2,}/);
    if (descLatinMatch && descLatinMatch[0][0].toUpperCase() === upperTarget) {
      return true;
    }

    // 2c. If the title has no Latin letters at all (pure Khmer title in Donghua/Anime/Movie),
    // use phonetic initial mapping so every series is still discoverable via A-Z!
    if (!latinWords || latinWords.length === 0) {
      const firstKhmer = getFirstKhmerConsonant(cleanTitle);
      if (firstKhmer && KHMER_TO_LATIN_INITIALS[firstKhmer]?.includes(upperTarget)) {
        return true;
      }
    }

    return false;
  }

  return cleanTitle.toLowerCase().includes(target.toLowerCase());
}

/**
 * Extracts a normalized base title key without "Season X / រដូវកាលទី X" so multi-season franchises group together.
 */
export function getBaseFranchiseTitleKey(title: string): string {
  const clean = extractCleanTitleForSortAndFilter(title);
  return clean
    .replace(/(?:\(|\[)?\s*(?:រដូវកាលទី|រដូវកាល|Season|S)\s*[\d០-៩]+\s*(?:\)|\])?/giu, '')
    .trim()
    .toLowerCase();
}

/**
 * Parses a timestamp or numeric ID from a series for recency sorting.
 */
export function getSeriesTimestampScore(series: any): number {
  if (!series) return 0;
  if (series.updatedAt) {
    const t = new Date(series.updatedAt).getTime();
    if (!Number.isNaN(t)) return t;
  }
  if (series.createdAt) {
    const t = new Date(series.createdAt).getTime();
    if (!Number.isNaN(t)) return t;
  }
  const idMatch = String(series.id || '').match(/(\d{10,15})/);
  if (idMatch) {
    return Number(idMatch[1]);
  }
  return 0;
}

/**
 * Sorts a list of series optimally according to the chosen mode:
 * - 'best' (default): Prioritizes series with playable episodes, trending badge, views/likes, recency, and groups seasons cleanly.
 * - 'latest': Newest added/updated series first.
 * - 'alphabetical': Clean alphabetical order (Khmer ក-អ & English A-Z) with Season 1, 2, 3 in ascending order.
 * - 'episodes': Highest episode count first.
 */
export function sortSeriesOptimally<T extends Partial<Series>>(
  list: T[],
  mode: CatalogSortMode = 'best'
): T[] {
  if (!Array.isArray(list) || list.length <= 1) return list ? [...list] : [];

  return [...list].sort((a: any, b: any) => {
    const epsA = Array.isArray(a?.episodes) ? a.episodes.length : 0;
    const epsB = Array.isArray(b?.episodes) ? b.episodes.length : 0;

    if (mode === 'episodes') {
      if (epsB !== epsA) return epsB - epsA;
      return getSeriesTotalViews(b) - getSeriesTotalViews(a);
    }

    if (mode === 'latest') {
      // Series with episodes come before empty placeholders
      if ((epsA > 0) !== (epsB > 0)) return epsB > 0 ? 1 : -1;
      const tsDiff = getSeriesTimestampScore(b) - getSeriesTimestampScore(a);
      if (tsDiff !== 0) return tsDiff;
      return getSeriesTotalViews(b) - getSeriesTotalViews(a);
    }

    if (mode === 'alphabetical') {
      const baseA = getBaseFranchiseTitleKey(a?.title || '');
      const baseB = getBaseFranchiseTitleKey(b?.title || '');
      if (baseA !== baseB) {
        return baseA.localeCompare(baseB, 'km');
      }
      return (Number(a?.seasonNumber) || 0) - (Number(b?.seasonNumber) || 0);
    }

    // Default: 'best' (Optimal discovery order)
    // 1. Series that actually have episodes come before 0-episode upcoming placeholders
    const hasEpsA = epsA > 0 ? 1 : 0;
    const hasEpsB = epsB > 0 ? 1 : 0;
    if (hasEpsA !== hasEpsB) return hasEpsB - hasEpsA;

    // 2. If both belong to the exact same franchise (e.g. Season 1, Season 2), keep Season 1 -> Season 2 together
    const baseA = getBaseFranchiseTitleKey(a?.title || '');
    const baseB = getBaseFranchiseTitleKey(b?.title || '');
    if (baseA && baseA === baseB) {
      const sA = Number(a?.seasonNumber) || 0;
      const sB = Number(b?.seasonNumber) || 0;
      if (sA !== sB) return sA - sB;
    }

    // 3. Trending series get a boost
    const trendA = a?.isTrending ? 1 : 0;
    const trendB = b?.isTrending ? 1 : 0;
    if (trendA !== trendB) return trendB - trendA;

    // 4. Total views + likes engagement score
    const scoreA = getSeriesTotalViews(a) + (Array.isArray(a?.likes) ? a.likes.length * 15 : 0) + epsA * 5;
    const scoreB = getSeriesTotalViews(b) + (Array.isArray(b?.likes) ? b.likes.length * 15 : 0) + epsB * 5;
    if (scoreB !== scoreA) return scoreB - scoreA;

    // 5. Fallback to newest timestamp, then clean alphabetical
    const tsDiff = getSeriesTimestampScore(b) - getSeriesTimestampScore(a);
    if (tsDiff !== 0) return tsDiff;

    return baseA.localeCompare(baseB, 'km');
  });
}

export const UNIFIED_GENRE_CATEGORIES: string[] = [
  'ទាំងអស់',
  'កំពុងពេញនិយម',
  'វាយប្រហារ',
  'ផ្សងព្រេង',
  'រន្ធត់',
  'ស្នេហា',
  'កំប្លែង',
  'កើតជាថ្មី',
  'បណ្ដុះធាតុ',
  'យុទ្ធសិល្ប៍',
  'បុរាណ',
  'វិទ្យាសាស្ត្រ',
  'អាថ៌កំបាំង',
  'ចិន្តន័យ',
  'មនោសញ្ចេតនា',
  'ជីវិតប្រចាំថ្ងៃ',
  'ប្រវត្តិសាស្ត្រ',
  'និទានរឿងរន្ធត់',
  'រដូវកាល',
  'ត្រៀមចេញ'
];

export const KHMER_DUBBED_CATEGORIES: string[] = [
  'ទាំងអស់',
  'Donghua 3D',
  'Donghua 2D',
  'Anime',
  'Movie',
  'រឿងភាគ'
];

/**
 * Full unified sub-genres matching all front-end genre categories
 */
export const KHMER_SUB_GENRES: string[] = [
  'ទាំងអស់',
  'វាយប្រហារ',
  'ផ្សងព្រេង',
  'រន្ធត់',
  'ស្នេហា',
  'កំប្លែង',
  'កើតជាថ្មី',
  'បណ្ដុះធាតុ',
  'យុទ្ធសិល្ប៍',
  'បុរាណ',
  'វិទ្យាសាស្ត្រ',
  'អាថ៌កំបាំង',
  'ចិន្តន័យ',
  'មនោសញ្ចេតនា',
  'ជីវិតប្រចាំថ្ងៃ',
  'ប្រវត្តិសាស្ត្រ',
  'និទានរឿងរន្ធត់',
  'រដូវកាល',
  'ត្រៀមចេញ'
];

export const DOMAIN_CATEGORIES: Record<DomainTab, string[]> = {
  movie: UNIFIED_GENRE_CATEGORIES,
  series: KHMER_DUBBED_CATEGORIES,
  anime: UNIFIED_GENRE_CATEGORIES,
  donghua: UNIFIED_GENRE_CATEGORIES,
  recap: UNIFIED_GENRE_CATEGORIES,
  ai: UNIFIED_GENRE_CATEGORIES,
  short: UNIFIED_GENRE_CATEGORIES,
  khmer: KHMER_DUBBED_CATEGORIES
};

export const REMOVED_DOMAIN_SERIES_IDS = new Set<string>([
  'series-1789990173353', 'series-1790583222508', 'series-1790586727771', 'series-1790602417303',
  'series-1790603103083', 'series-1790604025092', 'series-1791312454365', 'series-1791387292930',
  'series-1791391898049', 'series-1791397456652', 'series-1791397618045', 'series-1791397875781',
  'series-1791398124785', 'series-1791398200353', 'series-1791398350474', 'series-1791398485661',
  'series-1791398624191', 'series-1791398964612', 'series-1791399172970', 'series-1791399628014',
  'series-1791400172298', 'series-1791400377913', 'series-1791400835457', 'series-1791401206681',
  'series-1791401397474', 'series-1791401648407', 'series-1791405464878', 'series-1791405621438',
  'series-1791406147442', 'series-1791416250462', 'series-1791417990768', 'series-1791418756010',
  'series-1791419267098', 'series-1791419738942', 'series-1791419986256', 'series-1791420182659',
  'series-1791420296702'
]);

export function getSeriesDomain(s: any): DomainTab {
  if (!s) return 'series';
  if (s.domain && ['series', 'recap', 'ai'].includes(s.domain)) {
    return s.domain as DomainTab;
  }
  const cat = (s.category || '').toLowerCase().trim();
  const title = (s.title || '').toLowerCase();

  // 1. AI Story
  if (cat === 'រឿងai' || cat === 'ai' || cat.includes('រឿងai') || /(?:^|\s|[\[\(/#_])ai(?:$|\s|[\]\)/#_])/i.test(cat) || title.includes('រឿងai') || /(?:^|\s|[\[\(/#_])ai(?:$|\s|[\]\)/#_])/i.test(title)) {
    return 'ai';
  }

  // 2. Movie Recap
  if (cat === 'សម្រាយរឿង' || cat === 'recap' || cat.includes('សម្រាយ') || title.includes('សម្រាយ')) {
    return 'recap';
  }

  // 3. Default: Khmer Dubbed Series
  return 'series';
}

export const FAKE_SEED_SERIES_IDS = new Set<string>([
  'series-btth-season-2',
  'series-movie-101',
  'series-movie-102',
  'series-movie-103',
  'series-drama-201',
  'series-drama-202',
  'series-drama-203',
  'series-anime-302',
  'series-anime-303',
  'series-recap-401',
  'series-recap-402',
  'series-recap-403',
  'series-ai-501',
  'series-ai-502',
  'series-ai-503'
]);

export const FAKE_SEED_SERIES_TITLES = new Set<string>([
  'វាសនាអ្នកស្នងតំណែង',
  'បេះដូងកុលាបក្រហម',
  'អំណាចស្នេហ៍រាជវង្ស',
  'ចក្រវាឡ ai សតវត្សរ៍ទី ៣០',
  'មនុស្សយន្តមានវិញ្ញាណ (ai awakening)',
  'វិបត្តិមេរោគ ai អាថ៌កំបាំង',
  'ចក្រភពអាទិទេពអវកាស',
  'អ្នកការពាររាជបល្ល័ង្ក',
  'វិញ្ញាណព្រៃជ្រៅ',
  'អ្នកកម្ចាត់បិសាច (demon slayer)',
  'ការវិវត្តន៍ទោល (solo leveling)',
  'សម្រាយសង្ខេប ភាពយន្តប្រយុទ្ធកំពូលមនុស្ស',
  'សម្រាយសាច់រឿង ដុងហួរក្បាច់គុនអមតៈ',
  'សម្រាយរឿងភាគ ចក្រភពសត្រូវ',
  'ប្រយុទ្ធទៅកាន់មេឃា រដូវកាលទី 2'
]);

export function isFakeSeedSeries(s: any): boolean {
  if (!s || typeof s !== 'object') return false;
  const id = String(s.id || '').trim();
  if (id && (FAKE_SEED_SERIES_IDS.has(id) || REMOVED_DOMAIN_SERIES_IDS.has(id))) return true;
  if (s.domain === 'donghua' || s.domain === 'anime' || s.domain === 'movie') return true;
  if (/^series-(movie|drama|anime|recap|ai)-\d+$/i.test(id)) return true;
  const title = String(s.title || '').trim().toLowerCase();
  if (title && FAKE_SEED_SERIES_TITLES.has(title)) return true;
  return false;
}

export function sanitizeCategoryForDomain(
  category: string | undefined,
  domain: DomainTab | string | undefined,
  subGenre?: string,
  genres?: string[]
): string {
  const rawCat = String(category || '').trim();
  const cleanDomain = (domain || 'series') as DomainTab;
  if (cleanDomain !== 'series' && cleanDomain !== 'khmer') {
    const lowerCat = rawCat.toLowerCase();
    if (!rawCat || lowerCat === 'donghua 3d' || lowerCat === 'donghua 2d' || lowerCat === 'donghua' || lowerCat === 'anime' || lowerCat === 'movie' || lowerCat === 'រឿងភាគ') {
      const fallbackGenre = (subGenre && subGenre.trim() && subGenre !== 'ទាំងអស់')
        ? subGenre.trim()
        : (Array.isArray(genres) && genres.length > 0 && genres[0] && genres[0] !== 'ទាំងអស់' ? String(genres[0]).trim() : 'វាយប្រហារ');
      return fallbackGenre;
    }
  }
  return rawCat || (cleanDomain === 'series' ? 'Donghua 3D' : 'វាយប្រហារ');
}

export const KNOWN_SERIES_TITLE_FALLBACKS: Record<string, string> = {
  'series-1796124955701': 'គូស្វាមីភរិយាភ្ញាក់ដឹងខ្លួន'
};

export function filterOutFakeSeedSeries<T = any>(list: T[]): T[] {
  if (!Array.isArray(list)) return [];
  let overrides: Record<string, any> = {};
  if (typeof window !== 'undefined' && typeof localStorage !== 'undefined') {
    try {
      const raw = localStorage.getItem('chakrapp_series_settings_overrides');
      if (raw) overrides = JSON.parse(raw);
    } catch (_) {}
  }
  const mapped = list
    .filter((item) => Boolean(item) && !isFakeSeedSeries(item))
    .map((item: any) => {
      if (!item || typeof item !== 'object') return item;
      const rawOv = item.id ? overrides[item.id] : undefined;
      const ovSavedMs = rawOv ? Number(rawOv._updatedAt || (rawOv.updatedAt ? Date.parse(rawOv.updatedAt) : 0) || 0) : 0;
      const itemUpdatedMs = item.updatedAt ? Date.parse(item.updatedAt) : 0;
      const isFreshOverride = Boolean(
        rawOv &&
        ovSavedMs > 0 &&
        (Date.now() - ovSavedMs) < 120000 &&
        (!itemUpdatedMs || ovSavedMs >= itemUpdatedMs)
      );
      const ov = isFreshOverride ? rawOv : undefined;
      const resolvedDomain = ov?.domain || getSeriesDomain(item);
      const cleanTitle = (typeof item.title === 'string' && item.title.trim())
        ? item.title.trim()
        : (item.id && KNOWN_SERIES_TITLE_FALLBACKS[item.id]) || 'រឿងថ្មី';
      const cleanCat = sanitizeCategoryForDomain(
        ov?.category !== undefined ? ov.category : item.category,
        resolvedDomain,
        ov?.subGenre !== undefined ? ov.subGenre : item.subGenre,
        ov?.genres !== undefined ? ov.genres : item.genres
      );
      const rawCover = String(item.coverUrl || '').trim();
      const cleanCover = /^https?:\/\/covers\//i.test(rawCover)
        ? rawCover.replace(/^https?:\/\/covers\//i, '/covers/')
        : rawCover.startsWith('covers/')
          ? `/${rawCover}`
          : /rumble\.com\/embed\/v7ewsaa/i.test(rawCover)
            ? 'https://hugh.cdn.rumble.cloud/video/fww1/bf/s8/6/O/O/g/8/OOg8A.daa.jpg'
            : rawCover;
      if (ov) {
        return {
          ...item,
          title: cleanTitle,
          coverUrl: cleanCover,
          category: cleanCat,
          domain: ov.domain !== undefined ? ov.domain : item.domain,
          subGenre: ov.subGenre !== undefined ? ov.subGenre : item.subGenre,
          genres: ov.genres !== undefined ? ov.genres : item.genres,
          quality: ov.quality !== undefined ? ov.quality : item.quality,
          vipStartEpisode: ov.vipStartEpisode !== undefined ? ov.vipStartEpisode : item.vipStartEpisode,
          vipEpisodes: ov.vipEpisodes !== undefined ? ov.vipEpisodes : item.vipEpisodes,
          isTrending: ov.isTrending !== undefined ? ov.isTrending : item.isTrending,
          hideQualityBadge: ov.hideQualityBadge !== undefined ? ov.hideQualityBadge : item.hideQualityBadge,
          totalSeasons: ov.totalSeasons !== undefined ? ov.totalSeasons : item.totalSeasons,
          seasonNumber: ov.seasonNumber !== undefined ? ov.seasonNumber : item.seasonNumber,
          seasonLabel: ov.seasonLabel !== undefined ? ov.seasonLabel : item.seasonLabel,
          isEnded: ov.isEnded !== undefined ? ov.isEnded : item.isEnded,
          episodeLayout: ov.episodeLayout !== undefined ? ov.episodeLayout : item.episodeLayout
        };
      }
      if (cleanCat !== item.category || cleanCover !== item.coverUrl || cleanTitle !== item.title) {
        return { ...item, title: cleanTitle, coverUrl: cleanCover, category: cleanCat };
      }
      return item;
    });

  // Deduplicate by ID and by identical (title + coverUrl + domain + seasonNumber) keeping the entry with more episodes
  const byId = new Map<string, any>();
  const bySignature = new Map<string, any>();
  for (const s of mapped) {
    if (!s || typeof s !== 'object') continue;
    const id = String(s.id || '').trim();
    if (id && byId.has(id)) continue;
    const normTitle = String(s.title || '').trim().toLowerCase();
    const normCover = String(s.coverUrl || '').trim();
    const normDomain = getSeriesDomain(s);
    const normSeason = String(s.seasonLabel || s.seasonNumber || 0).trim();
    const sig = normTitle && normCover ? `${normDomain}||${normTitle}||${normCover}||${normSeason}` : '';
    if (sig && bySignature.has(sig)) {
      const existing = bySignature.get(sig);
      const existingEps = Array.isArray(existing.episodes) ? existing.episodes.length : 0;
      const currentEps = Array.isArray(s.episodes) ? s.episodes.length : 0;
      if (currentEps > existingEps || (String(existing.id || '').startsWith('series-temp-') && !id.startsWith('series-temp-'))) {
        if (existing.id) byId.delete(String(existing.id).trim());
        if (id) byId.set(id, s);
        bySignature.set(sig, s);
      }
      continue;
    }
    if (id) byId.set(id, s);
    if (sig) bySignature.set(sig, s);
  }
  return Array.from(byId.values());
}

export function getSeriesForDomainAndCategory(
  seriesList: any[],
  domainTab: DomainTab,
  subCat: string,
  subGenre?: string
): any[] {
  const cleanList = filterOutFakeSeedSeries(seriesList);
  const domainList = cleanList.filter((s: any) => getSeriesDomain(s) === domainTab);
  const subKey = (subCat || '').toLowerCase().trim();

  // Khmer Dubbed ("រឿងនិយាយខ្មែរ") primary category scoping
  let filteredByPrimary = domainList;
  if (domainTab === 'series' && subKey && subKey !== 'ទាំងអស់' && subKey !== 'all') {
    if (subKey.includes('3d')) {
      filteredByPrimary = domainList.filter((s: any) => {
        const cat = (s.category || '').toLowerCase();
        const title = (s.title || '').toLowerCase();
        const desc = (s.description || '').toLowerCase();
        const isDonghua = cat.includes('donghua') || cat.includes('ដុងហួរ') || cat.includes('ដុងហួ') || cat.includes('គំនូរជីវចលចិន') || title.includes('donghua') || title.includes('ដុងហួរ') || cat.includes('3d');
        if (!isDonghua) return false;
        return cat.includes('3d') || title.includes('3d') || desc.includes('3d') || (!cat.includes('2d') && !title.includes('2d'));
      });
    } else if (subKey.includes('2d')) {
      filteredByPrimary = domainList.filter((s: any) => {
        const cat = (s.category || '').toLowerCase();
        const title = (s.title || '').toLowerCase();
        const desc = (s.description || '').toLowerCase();
        const isDonghua = cat.includes('donghua') || cat.includes('ដុងហួរ') || cat.includes('ដុងហួ') || cat.includes('គំនូរជីវចលចិន') || title.includes('donghua') || title.includes('ដុងហួរ') || cat.includes('2d');
        if (!isDonghua) return false;
        return cat.includes('2d') || title.includes('2d') || desc.includes('2d');
      });
    } else if (subKey === 'donghua' || subKey.includes('ដុងហួរ') || subKey.includes('ដុងហួ')) {
      filteredByPrimary = domainList.filter((s: any) => {
        const cat = (s.category || '').toLowerCase();
        const title = (s.title || '').toLowerCase();
        return cat.includes('donghua') || cat.includes('ដុងហួរ') || cat.includes('ដុងហួ') || cat.includes('គំនូរជីវចលចិន') || title.includes('donghua') || title.includes('ដុងហួរ') || cat.includes('3d') || cat.includes('2d');
      });
    } else if (subKey === 'anime' || subKey.includes('អានីមេ') || subKey.includes('គំនូរជីវចលជប៉ុន')) {
      filteredByPrimary = domainList.filter((s: any) => {
        const cat = (s.category || '').toLowerCase();
        const title = (s.title || '').toLowerCase();
        return cat.includes('anime') || cat.includes('អានីមេ') || cat.includes('គំនូរជីវចលជប៉ុន') || title.includes('anime') || title.includes('អានីមេ');
      });
    } else if (subKey === 'movie' || subKey.includes('ភាពយន្ត') || subKey.includes('film') || subKey.includes('កុន')) {
      filteredByPrimary = domainList.filter((s: any) => {
        const cat = (s.category || '').toLowerCase();
        const title = (s.title || '').toLowerCase();
        return cat.includes('movie') || cat.includes('ភាពយន្ត') || cat.includes('film') || cat.includes('កុន') || title.includes('ភាពយន្ត') || title.includes('movie');
      });
    } else if (subKey === 'រឿងភាគ' || subKey.includes('ភាគ') || subKey.includes('drama') || subKey.includes('series')) {
      filteredByPrimary = domainList.filter((s: any) => {
        const cat = (s.category || '').toLowerCase();
        const title = (s.title || '').toLowerCase();
        const isOther = cat.includes('donghua') || cat.includes('anime') || cat.includes('movie') || cat.includes('ភាពយន្ត');
        return cat.includes('រឿងភាគ') || cat.includes('ភាគ') || cat.includes('drama') || cat.includes('series') || !isOther;
      });
    }
  } else if (subKey && subKey !== 'ទាំងអស់' && subKey !== 'all') {
    if (subKey === 'កំពុងពេញនិយម' || subKey === 'trending' || subKey === 'popular' || subKey.includes('trending') || subKey.includes('ពេញនិយម')) {
      const explicit = domainList.filter((s: any) => s.isTrending === true || (s.category || '').toLowerCase().includes('ពេញនិយម') || (s.category || '').toLowerCase().includes('trending'));
      filteredByPrimary = explicit.length > 0 ? explicit : [...domainList].sort((a: any, b: any) => ((b.likes?.length || 0) - (a.likes?.length || 0)));
    } else {
      filteredByPrimary = domainList.filter((s: any) => {
        const cat = (s.category || '').toLowerCase().trim();
        const sSub = (s.subGenre || '').toLowerCase().trim();
        const sGenres = Array.isArray(s.genres)
          ? s.genres.filter((g: any) => typeof g === 'string' && !g.startsWith('__')).map((g: string) => g.toLowerCase().trim()).join(' ')
          : '';
        // When a series has an explicit category assigned (e.g. 'កំប្លែង', 'បុរាណ', 'យុទ្ធសិល្ប៍'), match against category/genres first so description words don't misclassify it into an earlier shelf
        if (cat) {
          return cat === subKey || cat.includes(subKey) || sSub === subKey || sGenres.includes(subKey);
        }
        const title = (s.title || '').toLowerCase();
        const desc = (s.description || '').toLowerCase();
        return sSub.includes(subKey) || sGenres.includes(subKey) || title.includes(subKey) || desc.includes(subKey);
      });
    }
  }

  // Second layer: subGenre filter (if provided and not 'ទាំងអស់')
  const genreKey = (subGenre || '').toLowerCase().trim();
  if (!genreKey || genreKey === 'ទាំងអស់' || genreKey === 'all') {
    return filteredByPrimary;
  }

  return filteredByPrimary.filter((s: any) => {
    const sSub = (s.subGenre || '').toLowerCase().trim();
    const cleanGenres = Array.isArray(s.genres)
      ? s.genres.filter((g: any) => typeof g === 'string' && !g.startsWith('__')).map((g: string) => g.toLowerCase().trim())
      : [];
    const sGenres = cleanGenres.join(' ');
    const hasExplicitSubGenre = Boolean(sSub || sGenres);
    const cat = (s.category || '').toLowerCase();
    const title = (s.title || '').toLowerCase();
    const desc = (s.description || '').toLowerCase();
    // If series has explicit subGenre/genres assigned by Admin, match against those first so description words don't misclassify it
    const targetText = hasExplicitSubGenre ? `${sSub} ${sGenres}` : `${sSub} ${sGenres} ${cat} ${title} ${desc}`;

    if (genreKey.includes('វាយប្រហារ') || genreKey.includes('action') || genreKey.includes('shonen')) {
      return targetText.includes('វាយប្រហារ') || targetText.includes('action') || targetText.includes('shonen');
    }
    if (genreKey.includes('បុរាណ') || genreKey.includes('historical') || genreKey.includes('palace') || genreKey.includes('រាជវាំង') || genreKey.includes('ប្រវត្តិសាស្ត្រ')) {
      return targetText.includes('បុរាណ') || targetText.includes('historical') || targetText.includes('រាជវាំង') || targetText.includes('ប្រវត្តិសាស្ត្រ');
    }
    if (genreKey.includes('បណ្ដុះធាតុ') || genreKey.includes('cultivation')) {
      return targetText.includes('បណ្ដុះធាតុ') || targetText.includes('cultivation') || targetText.includes('ថាមពល');
    }
    if (genreKey.includes('ផ្សងព្រេង') || genreKey.includes('adventure') || genreKey.includes('fantasy')) {
      return targetText.includes('ផ្សងព្រេង') || targetText.includes('adventure') || targetText.includes('fantasy');
    }
    if (genreKey.includes('ស្នេហា') || genreKey.includes('romance')) {
      return targetText.includes('ស្នេហា') || targetText.includes('romance');
    }
    if (genreKey.includes('កំប្លែង') || genreKey.includes('comedy')) {
      return targetText.includes('កំប្លែង') || targetText.includes('comedy');
    }
    if (genreKey.includes('កើតជាថ្មី') || genreKey.includes('isekai') || genreKey.includes('reincarnation') || genreKey.includes('reborn')) {
      return targetText.includes('កើតជាថ្មី') || targetText.includes('isekai') || targetText.includes('reincarnation') || targetText.includes('reborn') || targetText.includes('ចាប់ជាតិ');
    }
    if (genreKey.includes('យុទ្ធសិល្ប៍') || genreKey.includes('martial') || genreKey.includes('wuxia') || genreKey.includes('xianxia')) {
      return targetText.includes('យុទ្ធសិល្ប៍') || targetText.includes('martial') || targetText.includes('wuxia') || targetText.includes('xianxia') || targetText.includes('xuanhuan');
    }
    if (genreKey.includes('វិទ្យាសាស្ត្រ') || genreKey.includes('sci-fi') || genreKey.includes('mecha')) {
      return targetText.includes('វិទ្យាសាស្ត្រ') || targetText.includes('sci-fi') || targetText.includes('mecha');
    }

    return targetText.includes(genreKey);
  });
}
