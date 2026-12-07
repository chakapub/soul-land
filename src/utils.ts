/**
 * Utility functions for the Chakrapub application.
 */

import { DomainTab } from './types';

/**
 * Converts numbers to Khmer digits.
 * @param num The number or string to convert.
 * @returns A string with Khmer digits.
 */
export const toKhmerNum = (num: number | string | undefined | null): string => {
  if (num === undefined || num === null) return '';
  const map: Record<string, string> = {
    '0': '០', '1': '១', '2': '២', '3': '៣', '4': '៤',
    '5': '៥', '6': '៦', '7': '៧', '8': '៨', '9': '៩'
  };
  return num.toString().split('').map(char => map[char] || char).join('');
};

/**
 * Converts Khmer digits in a string to standard ASCII digits (0-9).
 */
export const toAsciiNum = (str: string | number | undefined | null): string => {
  if (str === undefined || str === null) return '';
  const s = String(str);
  const khmerDigits = ['០', '១', '២', '៣', '៤', '៥', '៦', '៧', '៨', '៩'];
  let res = s;
  for (let i = 0; i < 10; i++) {
    res = res.replaceAll(khmerDigits[i], String(i));
  }
  return res;
};

/**
 * Extracts the numeric episode number from a title string (handling both Khmer and Arabic numerals).
 */
/**
 * Extracts the numeric episode number from a title string (handling both Khmer and Arabic numerals).
 * For a range like "ភាគ១-១៩" or "1-19", returns the starting number (1).
 */
export const parseEpisodeNumberFromTitle = (title: string | number | undefined | null, fallbackNum: number = 1): number => {
  if (title === undefined || title === null || title === '') return fallbackNum;
  const normalized = toAsciiNum(String(title));
  const match = normalized.match(/\d+/);
  if (match) {
    const num = parseInt(match[0], 10);
    if (!isNaN(num) && num > 0) return num;
  }
  return fallbackNum;
};

/**
 * Extracts an episode range string (in Khmer digits, e.g. "១-១៩") if present in the input or episode object/title.
 */
export const extractEpisodeRangeText = (input: any): string => {
  if (input === undefined || input === null) return '';
  if (typeof input === 'object') {
    const fromRange = extractEpisodeRangeText(input.episodeRange);
    if (fromRange) return fromRange;
    return extractEpisodeRangeText(input.title);
  }
  const ascii = toAsciiNum(String(input).trim());
  const rangeMatch = ascii.match(/(\d+)\s*(?:[-–—~]|ដល់)\s*(\d+)/);
  if (rangeMatch && rangeMatch[1] && rangeMatch[2]) {
    return `${toKhmerNum(rangeMatch[1])}-${toKhmerNum(rangeMatch[2])}`;
  }
  return '';
};

/**
 * Formats an Admin episode number/range input (such as "1-19", "១-១៩", "ភាគ១-១៩", or "1") into a clean episode title.
 */
export const formatEpisodeInputToTitle = (rawInput: string | number | undefined | null, fallbackEpNum: number = 1): string => {
  const str = String(rawInput ?? '').trim();
  if (!str) return `ភាគ ${toKhmerNum(fallbackEpNum)}`;
  const range = extractEpisodeRangeText(str);
  if (range) {
    return `ភាគ${range}`;
  }
  if (/^ភាគ/i.test(str)) {
    return toKhmerNum(str);
  }
  const num = parseEpisodeNumberFromTitle(str, fallbackEpNum);
  return `ភាគ ${toKhmerNum(num)}`;
};

/**
 * Formats an episode object's primary label (e.g. "ភាគ១-១៩" for range episodes, or "ភាគទី ១" / "ភាគ ១").
 */
export const formatEpisodeLabel = (ep: any, prefix: string = 'ភាគទី '): string => {
  if (!ep) return `${prefix}១`;
  const range = extractEpisodeRangeText(ep.episodeRange || ep.title);
  if (range) {
    return `ភាគ${range}`;
  }
  const title = String(ep.title || '').trim();
  if (/^ភាគ\s*ទី?\s*[0-9០-៩]+\s*[-–—~]\s*[0-9០-៩]+/i.test(title)) {
    return toKhmerNum(title.replace(/\s+/g, ''));
  }
  return `${prefix}${toKhmerNum(ep.episodeNumber ?? 1)}`;
};

/**
 * Formats a short badge for episode buttons (e.g. "១-១៩" for range episodes, or "១" for single episodes).
 */
export const formatEpisodeShortBadge = (ep: any): string => {
  if (!ep) return '១';
  const range = extractEpisodeRangeText(ep.episodeRange || ep.title);
  if (range) return range;
  return toKhmerNum(ep.episodeNumber ?? 1);
};

/**
 * Formats the episode badge shown on a SeriesCard (e.g. "ភាគ១-១៩" if an episode range is set, or "១៩ ភាគ").
 */
export const formatSeriesEpisodeBadge = (series: any): string => {
  const eps = Array.isArray(series?.episodes) ? series.episodes : [];
  if (eps.length === 0) return 'គ្រប់ភាគ';
  if (eps.length === 1) {
    const range = extractEpisodeRangeText(eps[0]?.episodeRange || eps[0]?.title);
    if (range) return `ភាគ${range}`;
    return `${toKhmerNum(1)} ភាគ`;
  }
  // Check if any episode in a multi-episode series uses a range (e.g. ភាគ១-១៩)
  let hasRange = false;
  let minStart = Infinity;
  let maxEnd = -Infinity;
  for (const ep of eps) {
    const ascii = toAsciiNum(String(ep?.episodeRange || ep?.title || ''));
    const m = ascii.match(/(\d+)\s*(?:[-–—~]|ដល់)\s*(\d+)/);
    if (m && m[1] && m[2]) {
      hasRange = true;
      const s = parseInt(m[1], 10);
      const e = parseInt(m[2], 10);
      if (!isNaN(s)) minStart = Math.min(minStart, s);
      if (!isNaN(e)) maxEnd = Math.max(maxEnd, e);
    } else if (typeof ep?.episodeNumber === 'number' && !isNaN(ep.episodeNumber)) {
      minStart = Math.min(minStart, ep.episodeNumber);
      maxEnd = Math.max(maxEnd, ep.episodeNumber);
    }
  }
  if (hasRange && minStart !== Infinity && maxEnd !== -Infinity) {
    return `ភាគ${toKhmerNum(minStart)}-${toKhmerNum(maxEnd)}`;
  }
  return `${toKhmerNum(eps.length)} ភាគ`;
};

/**
 * Calculates the next episode number to assign/suggest for a series,
 * taking into account both existing episodeNumber values and any episode ranges (e.g. "១-១០" -> next is 11).
 */
export const getNextEpisodeNumberForSeries = (seriesOrEpisodes: any): number => {
  const eps = Array.isArray(seriesOrEpisodes)
    ? seriesOrEpisodes
    : Array.isArray(seriesOrEpisodes?.episodes)
      ? seriesOrEpisodes.episodes
      : [];
  if (eps.length === 0) return 1;
  let maxNum = 0;
  for (const ep of eps) {
    const epNum = Number(ep?.episodeNumber) || 0;
    if (epNum > maxNum) maxNum = epNum;
    const rangeTxt = extractEpisodeRangeText(ep?.episodeRange || ep?.title);
    if (rangeTxt) {
      const ascii = toAsciiNum(rangeTxt);
      const m = ascii.match(/(\d+)\s*-\s*(\d+)/);
      if (m && m[2]) {
        const endNum = parseInt(m[2], 10);
        if (!isNaN(endNum) && endNum > maxNum) maxNum = endNum;
      }
    }
  }
  return Math.max(eps.length + 1, maxNum + 1);
};

/**
 * Resolves a safe episodeNumber, episodeRange, and title when adding a NEW episode in Form B,
 * preventing accidental overwrite of Episode #1 when the Admin uploads multiple videos without manually changing the episode number box.
 */
export const resolveNewEpisodeSubmission = (
  existingEpisodes: any[] | undefined | null,
  rawEpNumberInput: string | number | undefined | null,
  rawTitleInput: string | undefined | null,
  newVideoUrl?: string
): { episodeNumber: number; episodeRange?: string; title: string; nextSuggestedEpisodeNumber: number } => {
  const eps = Array.isArray(existingEpisodes) ? existingEpisodes : [];
  const defaultNextNum = getNextEpisodeNumberForSeries(eps);
  const trimmedTitle = String(rawTitleInput ?? '').trim();
  const epRangeFromInput = extractEpisodeRangeText(rawEpNumberInput) || extractEpisodeRangeText(trimmedTitle);

  const numFromTitle = parseEpisodeNumberFromTitle(trimmedTitle, 0);
  const numFromInput = parseEpisodeNumberFromTitle(rawEpNumberInput, 0);

  let resolvedNum = numFromInput > 0 ? numFromInput : (numFromTitle > 0 ? numFromTitle : defaultNextNum);

  // If the title explicitly specifies a different episode number (e.g. "ភាគ ២") while the number box was left at 1 (which already exists), honor the title's number
  if (!epRangeFromInput && numFromTitle > 0 && numFromTitle !== resolvedNum) {
    const inputNumAlreadyExists = eps.some((e: any) => Number(e?.episodeNumber) === resolvedNum);
    if (inputNumAlreadyExists) {
      resolvedNum = numFromTitle;
    }
  }

  // If resolvedNum collides with an existing episode that has a different videoUrl, auto-advance to defaultNextNum so no existing episode is overwritten
  const collidingEp = eps.find((e: any) => Number(e?.episodeNumber) === resolvedNum);
  if (collidingEp) {
    const existingUrl = String(collidingEp.videoUrl || collidingEp.serverKhmerUrl || collidingEp.serverEnglishUrl || '').trim();
    const incomingUrl = String(newVideoUrl || '').trim();
    if (!incomingUrl || !existingUrl || existingUrl !== incomingUrl) {
      resolvedNum = defaultNextNum;
    }
  }

  let finalTitle: string;
  if (epRangeFromInput) {
    finalTitle =
      !trimmedTitle || /^ភាគ(?:\s*ទី)?\s*(\d+|[០-៩]+)?$/i.test(trimmedTitle)
        ? `ភាគ${epRangeFromInput}`
        : toKhmerNum(trimmedTitle);
  } else if (
    !trimmedTitle ||
    /^ភាគ(?:\s*ទី)?\s*(\d+|[០-៩]+)$/i.test(trimmedTitle)
  ) {
    finalTitle = `ភាគ ${toKhmerNum(resolvedNum)}`;
  } else {
    finalTitle = toKhmerNum(trimmedTitle);
  }

  const simulatedUpdated = [
    ...eps.filter((e: any) => Number(e?.episodeNumber) !== resolvedNum),
    { episodeNumber: resolvedNum, episodeRange: epRangeFromInput || undefined, title: finalTitle }
  ];
  const nextSuggestedEpisodeNumber = getNextEpisodeNumberForSeries(simulatedUpdated);

  return {
    episodeNumber: resolvedNum,
    episodeRange: epRangeFromInput || undefined,
    title: finalTitle,
    nextSuggestedEpisodeNumber
  };
};

/**
 * Helper to strip internal metadata tags (like __season:...) from genres list when displaying to users.
 */
export const getCleanGenres = (genres: any[] | undefined | null): string[] => {
  if (!Array.isArray(genres)) return [];
  return genres
    .map(g => String(g || '').trim())
    .filter(g => Boolean(g) && !g.startsWith('__season:') && !g.startsWith('__vip:'));
};

/**
 * Returns true if the series is configured as Free All (no VIP lock on any episode).
 */
export const isSeriesFreeAll = (s: any): boolean => {
  if (!s || typeof s !== 'object') return false;
  const v = Number(s.vipStartEpisode);
  if (v === 999999 || v === 0) return true;
  if (Array.isArray(s.genres) && s.genres.includes('__vip:free_all')) return true;
  return false;
};

/**
 * Returns the 1-based video order (1st uploaded video = 1, 2nd uploaded video = 2, etc.)
 * within the series' sorted episodes list.
 */
export const getEpisodeVideoOrder = (series: any, ep: any): number => {
  if (!ep) return 1;
  const eps = Array.isArray(series?.episodes) ? series.episodes : [];
  if (eps.length === 0) return 1;
  const sorted = eps
    .slice()
    .sort((a: any, b: any) => (Number(a.episodeNumber) || 0) - (Number(b.episodeNumber) || 0));
  const exactIdx = sorted.findIndex((item: any) =>
    (item.id && ep.id && item.id === ep.id) ||
    (item._id && ep._id && item._id === ep._id) ||
    (Number(item.episodeNumber) === Number(ep.episodeNumber) &&
      String(item.title || '').trim() === String(ep.title || '').trim() &&
      String(item.episodeRange || '').trim() === String(ep.episodeRange || '').trim())
  );
  if (exactIdx >= 0) return exactIdx + 1;
  const numIdx = sorted.findIndex((item: any) => Number(item.episodeNumber) === Number(ep.episodeNumber));
  if (numIdx >= 0) return numIdx + 1;
  return 1;
};

/**
 * Determines whether a given episode/video requires VIP based on the 1-based video count (not the episode range number).
 * Example: If vipStartEpisode is 2, Video #1 (even if it covers episodes 1-5) is FREE, and Video #2 onwards is VIP.
 */
export const isEpisodeVipByVideoOrder = (series: any, ep: any): boolean => {
  if (!ep || !series) return false;
  if (isSeriesFreeAll(series)) return false;
  if (ep.isFree === true) return false;

  const vipStart = typeof series.vipStartEpisode === 'number' && series.vipStartEpisode > 0
    ? series.vipStartEpisode
    : 3;

  const videoOrder = getEpisodeVideoOrder(series, ep);
  return videoOrder >= vipStart;
};

/**
 * Helper to embed a season range/label into genres array so cloud backends that cast seasonNumber to Number() still persist it.
 */
export const encodeSeasonIntoGenres = (genres: string[] | undefined | null, seasonVal: any): string[] => {
  const clean = getCleanGenres(genres);
  const raw = String(seasonVal ?? '').trim();
  if (raw && raw !== '0' && raw !== '០') {
    return [...clean, `__season:${raw}`];
  }
  return clean;
};

/**
 * Normalizes a user-entered season value (e.g. "0", "1", "1-2", "១-២", "រដូវកាលទី១-២").
 */
export const normalizeSeasonInput = (val: any): number | string => {
  if (val === undefined || val === null) return 0;
  const raw = String(val).trim();
  if (!raw || raw === '0' || raw === '០') return 0;
  const ascii = toAsciiNum(raw);
  if (/^\d+$/.test(ascii)) {
    return Math.max(0, parseInt(ascii, 10) || 0);
  }
  return raw;
};

/**
 * Extracts raw season string from a Series, Episode, or raw value.
 */
export const getRawSeasonString = (s: any, fallbackSource?: any): string => {
  if (s === undefined || s === null) {
    return fallbackSource ? getRawSeasonString(fallbackSource) : '';
  }
  if (typeof s === 'number' || typeof s === 'string') {
    const str = String(s).trim();
    if (!str || str === '0' || str === '០' || str === 'NaN') {
      return fallbackSource ? getRawSeasonString(fallbackSource) : '';
    }
    return str;
  }
  if (typeof s === 'object') {
    if (s.seasonLabel && String(s.seasonLabel).trim() && String(s.seasonLabel).trim() !== '0' && String(s.seasonLabel).trim() !== '០') {
      return String(s.seasonLabel).trim();
    }
    if (Array.isArray(s.genres)) {
      const seasonTag = s.genres.find((g: any) => typeof g === 'string' && g.startsWith('__season:'));
      if (seasonTag) {
        const val = seasonTag.slice('__season:'.length).trim();
        if (val && val !== '0' && val !== '០') return val;
      }
    }
    if (s.seasonNumber !== undefined && s.seasonNumber !== null) {
      const sStr = String(s.seasonNumber).trim();
      if (sStr && sStr !== '0' && sStr !== '០' && sStr !== 'NaN') {
        return sStr;
      }
    }
    const title = String(s.title || '');
    const titleMatch = title.match(/(?:រដូវកាលទី|រដូវកាល|វគ្គ|season)\s*([0-9០-៩]+(?:\s*[-–—~ដល់]\s*[0-9០-៩]+)?)/i);
    if (titleMatch && titleMatch[1]) {
      return titleMatch[1].trim();
    }
    if (Array.isArray(s.episodes) && s.episodes.length > 0) {
      for (const ep of s.episodes) {
        const epSeason = getRawSeasonString(ep);
        if (epSeason) return epSeason;
      }
    }
  }
  if (fallbackSource) return getRawSeasonString(fallbackSource);
  return '';
};

/**
 * Formats a Season badge in Khmer, e.g. "រដូវកាលទី១-២" or "រដូវកាលទី១". Returns "" if no season is set.
 */
export const formatSeasonLabel = (s: any): string => {
  const raw = getRawSeasonString(s);
  if (!raw) return '';
  const matchInText = raw.match(/(?:រដូវកាលទី|រដូវកាល|វគ្គទី|វគ្គ|season|ss|s)\s*([0-9០-៩]+(?:\s*(?:[-–—~]|ដល់)\s*[0-9០-៩]+)?)/i);
  let cleaned = matchInText && matchInText[1]
    ? matchInText[1]
    : raw.replace(/^(?:រដូវកាលទី|រដូវកាល|វគ្គទី|វគ្គ|season|ss|s)\s*/i, '');
  cleaned = cleaned
    .replace(/\s*(?:[-–—~]|ដល់)\s*/g, '-')
    .trim();
  if (!cleaned || cleaned === '0' || cleaned === '០') return '';
  return `រដូវកាលទី${toKhmerNum(cleaned)}`;
};

/**
 * Extracts numeric season number from a series object or title (for sorting sibling seasons).
 */
export const extractSeasonNumber = (
  s: {
    title?: string;
    seasonNumber?: number | string | null;
    seasonLabel?: string | null;
    genres?: string[];
    episodeNumber?: number | string | null;
    episodeRange?: string | null;
    videoUrl?: string | null;
  } | null | undefined
): number => {
  if (!s) return 0;
  const rawSeason = getRawSeasonString(s);
  if (rawSeason) {
    const ascii = toAsciiNum(rawSeason);
    const numMatch = ascii.match(/\d+/);
    if (numMatch) {
      const parsed = parseInt(numMatch[0], 10);
      if (!isNaN(parsed) && parsed > 0) return parsed;
    }
  }
  const title = s.title || '';
  const normalized = toAsciiNum(title).trim();
  if (!normalized) return 0;

  // Match explicit season keywords like: រដូវកាលទី 2, រដូវកាល 2, វគ្គ 2, Season 2, S2, SS2, Part 2
  const explicitSeasonMatch =
    normalized.match(/(?:រដូវកាលទី|រដូវកាល|វគ្គទី|វគ្គ|season|ss|part)\s*([0-9]+)/i) ||
    normalized.match(/(?:^|[\s(\[])s\s*([0-9]+)(?:$|[\s)\]\-_])/i);
  if (explicitSeasonMatch && explicitSeasonMatch[1]) {
    const parsed = parseInt(explicitSeasonMatch[1], 10);
    if (!isNaN(parsed) && parsed > 0) return parsed;
  }

  // Never treat an Episode object or an episode title (e.g. "ភាគ ១", "ភាគ១-១០", "Episode 1", "Ep 2", or a bare number "210") as a season number
  const isEpisodeObjectOrTitle =
    s.episodeNumber !== undefined ||
    s.episodeRange !== undefined ||
    s.videoUrl !== undefined ||
    /(?:^|\s)(?:ភាគទី|ភាគ|episode|ep)\s*[0-9]/i.test(normalized) ||
    /^\d+(?:\s*[-–—~]\s*\d+)?$/.test(normalized);
  if (isEpisodeObjectOrTitle) {
    return 0;
  }

  const match = normalized.match(/(?:^|[\s\-_])([0-9]+)\s*$/i);
  if (match && match[1]) {
    const parsed = parseInt(match[1], 10);
    if (!isNaN(parsed) && parsed > 0) return parsed;
  }
  return 0;
};

/**
 * Removes season, episode, and part prefixes/suffixes from a title to get the clean base series title.
 */
export const getCleanBaseTitle = (title: string): string => {
  if (!title) return '';
  const normalized = toAsciiNum(title);
  return normalized
    .replace(/(?:\(|\[)?\s*(?:រដូវកាលទី|រដូវកាល|វគ្គ|season|ss|part|s)\s*\d+(?:\s*[-–—~]\s*\d+)?\s*(?:\)|\])?/gi, '')
    .replace(/(?:\(|\[)?\s*(?:season|រដូវកាល|វគ្គ)\s*(?:\)|\])?/gi, '')
    .replace(/(?:^|[\s\-_])\d+\s*$/i, '')
    .trim();
};

/**
 * Finds all sibling seasons of a given series in seriesList (same base title or same series family).
 * Sorted sequentially by season number (1, 2, 3...).
 */
export const findSiblingSeasons = (currentSeries: any, allSeriesList: any[]): any[] => {
  if (!currentSeries || !currentSeries.title || !Array.isArray(allSeriesList) || allSeriesList.length === 0) {
    return [];
  }

  const baseTitle = getCleanBaseTitle(currentSeries.title).toLowerCase().trim();
  if (!baseTitle || baseTitle.length < 2) return [];

  const matched = allSeriesList.filter(s => {
    if (!s || !s.title) return false;
    const sBase = getCleanBaseTitle(s.title).toLowerCase().trim();
    if (!sBase) return false;

    // Direct match of clean base title
    if (sBase === baseTitle) return true;

    // Check if one base title starts with the other when sufficiently long
    if (baseTitle.length >= 4 && sBase.length >= 4) {
      if (sBase.startsWith(baseTitle) || baseTitle.startsWith(sBase)) {
        return true;
      }
    }

    return false;
  });

  if (matched.length <= 1) {
    return [];
  }

  return matched.sort((a, b) => extractSeasonNumber(a) - extractSeasonNumber(b));
};

/**
 * Calculates the total views across all episodes + direct series views.
 */
export const getSeriesTotalViews = (s: any): number => {
  if (!s) return 0;
  const directViews = Math.max(0, Number(s.views || 0));
  const totalEpViews = Array.isArray(s.episodes)
    ? s.episodes.reduce((acc: number, ep: any) => acc + Math.max(0, Number(ep?.views || 0)), 0)
    : 0;
  const storedTotal = Math.max(0, Number(s.totalViews || 0));
  if (storedTotal > 0) {
    return Math.max(storedTotal, directViews, totalEpViews);
  }
  return directViews + totalEpViews;
};

/**
 * Calculates the real view count for a single episode.
 * For single-episode videos/movies where episode.views is 0, falls back to the series total views.
 */
export const getEpisodeViews = (ep: any, series?: any): number => {
  if (!ep) return series ? getSeriesTotalViews(series) : 0;
  const epViews = Math.max(0, Number(ep.views || 0));
  if (series && Array.isArray(series.episodes) && series.episodes.length === 1) {
    return Math.max(epViews, getSeriesTotalViews(series));
  }
  return epViews;
};

/**
 * Formats a view count as an exact, readable number with thousands separators (e.g. 0, 295, 1,420).
 */
export const formatViewCount = (views: number | undefined | null): string => {
  const num = Math.max(0, Math.floor(Number(views || 0)));
  return num.toLocaleString('en-US');
};

/**
 * Immutably increments a series and its active episode's view counts by +1 (or reconciles with server response).
 */
export const applySeriesViewIncrement = (
  series: any,
  episodeNumber?: number | null,
  serverResponse?: { seriesViews?: number; totalViews?: number; episodeViews?: number } | null
): any => {
  if (!series) return series;
  const prevTotal = getSeriesTotalViews(series);
  const nextDirectViews = serverResponse?.seriesViews !== undefined
    ? Math.max(Number(series.views || 0) + 1, Number(serverResponse.seriesViews))
    : Number(series.views || 0) + 1;
  const nextTotalViews = serverResponse?.totalViews !== undefined
    ? Math.max(prevTotal + 1, Number(serverResponse.totalViews))
    : prevTotal + 1;

  const epNum = episodeNumber !== undefined && episodeNumber !== null ? Number(episodeNumber) : null;
  const nextEpisodes = Array.isArray(series.episodes)
    ? series.episodes.map((ep: any) => {
        if (epNum !== null && Number(ep?.episodeNumber) === epNum) {
          const prevEpViews = Math.max(0, Number(ep?.views || 0));
          const nextEpViews = serverResponse?.episodeViews !== undefined
            ? Math.max(prevEpViews + 1, Number(serverResponse.episodeViews))
            : prevEpViews + 1;
          return { ...ep, views: nextEpViews };
        }
        return ep;
      })
    : series.episodes;

  return {
    ...series,
    views: nextDirectViews,
    totalViews: nextTotalViews,
    episodes: nextEpisodes
  };
};


/**
 * Strictly classifies a series into its single mutually exclusive domain.
 */
export const getSeriesDomain = (s: any): DomainTab => {
  if (!s) return 'series';
  if (s.domain && ['series', 'recap', 'ai'].includes(s.domain)) {
    return s.domain as DomainTab;
  }
  const cat = (s.category || '').toLowerCase().trim();
  const title = (s.title || '').toLowerCase();

  // 1. AI Story (រឿងអេអាយ / AI Narrative)
  if (
    cat === 'រឿងai' ||
    cat === 'ai' ||
    cat === 'រឿងអេអាយ' ||
    cat === 'ai story' ||
    cat.includes('រឿងai') ||
    cat.includes('អេអាយ') ||
    /(?:^|\s|[\[\(/#_])ai(?:$|\s|[\]\)/#_])/i.test(cat) ||
    title.includes('រឿងai') ||
    title.includes('រឿងអេអាយ') ||
    title.includes('អេអាយ') ||
    /(?:^|\s|[\[\(/#_])ai(?:$|\s|[\]\)/#_])/i.test(title)
  ) {
    return 'ai';
  }

  // 2. Recap (សម្រាយរឿង)
  if (
    cat === 'recap' ||
    cat === 'summary' ||
    cat.includes('សម្រាយ') ||
    /(?:^|\s|[\[\(/#_])recap(?:$|\s|[\]\)/#_])/i.test(cat) ||
    /(?:^|\s|[\[\(/#_])summary(?:$|\s|[\]\)/#_])/i.test(cat) ||
    title.includes('សម្រាយ') ||
    /(?:^|\s|[\[\(/#_])recap(?:$|\s|[\]\)/#_])/i.test(title)
  ) {
    return 'recap';
  }

  // 3. Default: រឿងភាគនិយាយខ្មែរ
  return 'series';
};

export const PRODUCTION_CANONICAL_ORIGIN = 'https://www.chakrapub.com';

/**
 * Builds the canonical production sharing URL pointing to https://www.chakrapub.com.
 * e.g. https://www.chakrapub.com/?tab=ai&series=series-1793024849128&ep=1
 */
export const getProductionShareUrl = (params?: {
  domain?: DomainTab | string | null;
  seriesId?: string | null;
  episodeNumber?: number | string | null;
}): string => {
  if (!params || !params.seriesId) {
    return `${PRODUCTION_CANONICAL_ORIGIN}/`;
  }

  const query = new URLSearchParams();
  if (params.domain) {
    query.set('tab', params.domain);
  }
  query.set('series', params.seriesId);
  if (params.episodeNumber !== undefined && params.episodeNumber !== null && params.episodeNumber !== '') {
    query.set('ep', String(params.episodeNumber));
  }
  return `${PRODUCTION_CANONICAL_ORIGIN}/?${query.toString()}`;
};
