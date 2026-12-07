import { getAbsoluteUrl } from '../interceptor';

const HOTLINK_BLOCKED_HOST_REGEX = /(?:animepahe\.ch|donghuaworld\.com|animekhor\.org|animixplay\.ba)/i;
const WSRV_BLOCKED_HOST_REGEX = /(?:postimg\.cc|postimg\.org|anilist\.co|\.wp\.com|media-amazon\.com)/i;
// Hosts that work directly and should not be wrapped in i0-i3.wp.com Photon CDN
const WP_BYPASS_HOST_REGEX = /(?:localhost|127\.0\.0\.1|\.onrender\.com|chakrapub\.com|media-amazon\.com|googleusercontent\.com|dicebear\.com|youtube\.com|ytimg\.com|google\.com)/i;

const SESSION_CACHE_KEY = 'chakrapub_resolved_img_v3';
const MAX_CACHE_ENTRIES = 220;
const MAX_RETAINED_IMAGES = 65;

// In-memory cache of raw cover URL -> exact URL that succeeded
const workingUrlCache = new Map<string, string>();
// Set of exact image URLs that have finished loading in this browser session
const loadedUrlSet = new Set<string>();
// Retained HTMLImageElement handles (LRU) so mobile browsers keep recently viewed bitmaps ready
const retainedImages = new Map<string, HTMLImageElement>();

// Hydrate previously resolved URLs from sessionStorage on startup
try {
  if (typeof window !== 'undefined' && window.sessionStorage) {
    const raw = window.sessionStorage.getItem(SESSION_CACHE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        Object.entries(parsed).forEach(([k, v]) => {
          if (typeof k === 'string' && typeof v === 'string' && k && v) {
            if (v.includes('wsrv.nl') && WSRV_BLOCKED_HOST_REGEX.test(v)) return;
            workingUrlCache.set(k, v);
          }
        });
      }
    }
  }
} catch (_) {}

function persistWorkingUrlCache() {
  try {
    if (typeof window === 'undefined' || !window.sessionStorage) return;
    const obj: Record<string, string> = {};
    let count = 0;
    const entries = Array.from(workingUrlCache.entries());
    const start = Math.max(0, entries.length - 160);
    for (let i = start; i < entries.length; i++) {
      const [k, v] = entries[i];
      obj[k] = v;
      count++;
      if (count >= 160) break;
    }
    window.sessionStorage.setItem(SESSION_CACHE_KEY, JSON.stringify(obj));
  } catch (_) {}
}

function retainImageHandle(url: string) {
  if (!url || typeof Image === 'undefined') return;
  if (retainedImages.has(url)) {
    const existing = retainedImages.get(url)!;
    retainedImages.delete(url);
    retainedImages.set(url, existing);
    return;
  }
  const img = new Image();
  img.referrerPolicy = 'no-referrer';
  img.decoding = 'async';
  img.src = url;
  retainedImages.set(url, img);
  if (retainedImages.size > MAX_RETAINED_IMAGES) {
    const oldestKey = retainedImages.keys().next().value;
    if (oldestKey) retainedImages.delete(oldestKey);
  }
}

export function normalizeImageRawUrl(raw?: string): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return '';
  if (/rumble\.com\/embed\/v7ewsaa/i.test(trimmed)) {
    return 'https://hugh.cdn.rumble.cloud/video/fww1/bf/s8/6/O/O/g/8/OOg8A.daa.jpg';
  }
  return getAbsoluteUrl(trimmed);
}

export function isHotlinkBlockedHost(resolvedUrl: string): boolean {
  return HOTLINK_BLOCKED_HOST_REGEX.test(resolvedUrl);
}

export function canUseWsrvProxy(resolvedUrl: string): boolean {
  if (!resolvedUrl.startsWith('http://') && !resolvedUrl.startsWith('https://')) return false;
  return !WSRV_BLOCKED_HOST_REGEX.test(resolvedUrl);
}

/**
 * Converts external image URLs (like i.postimg.cc, animepahe.ch, donghuaworld.com, anilist.co)
 * into sharded global Edge CDN URLs (i0.wp.com - i3.wp.com) resized to 420px @ 82% quality (~50KB instead of 220KB).
 */
export function getWpEdgeCdnUrl(resolvedUrl: string): string | null {
  if (!resolvedUrl.startsWith('http://') && !resolvedUrl.startsWith('https://')) return null;
  try {
    const u = new URL(resolvedUrl);
    if (WP_BYPASS_HOST_REGEX.test(u.hostname)) return null;
    if (/^i[0-3]\.wp\.com$/i.test(u.hostname)) {
      if (!u.searchParams.has('w')) {
        u.searchParams.set('w', '420');
        u.searchParams.set('quality', '82');
      }
      return u.toString();
    }
    // Strip protocol and query string for clean Photon path
    const cleanNoProto = resolvedUrl.replace(/^https?:\/\//i, '').split('?')[0];
    let hash = 0;
    for (let i = 0; i < cleanNoProto.length; i++) {
      hash = ((hash << 5) - hash + cleanNoProto.charCodeAt(i)) | 0;
    }
    const shard = Math.abs(hash) % 4;
    return `https://i${shard}.wp.com/${cleanNoProto}?w=420&quality=82`;
  } catch (_) {
    return null;
  }
}

export function getWsrvProxyUrl(resolvedUrl: string): string {
  const cleanTarget = resolvedUrl.replace(/^https?:\/\//i, '');
  return `https://wsrv.nl/?url=${encodeURIComponent(cleanTarget)}&w=420&output=webp`;
}

export function getServerProxyImageUrl(resolvedUrl: string): string {
  return getAbsoluteUrl(`/api/proxy-image?url=${encodeURIComponent(resolvedUrl)}`);
}

export function getInitialStageImageSrc(raw?: string): string {
  const resolvedUrl = normalizeImageRawUrl(raw);
  if (!resolvedUrl) return '';
  // Stage 0: Use sharded i0-i3.wp.com global Edge CDN (~50KB fast WebP/JPEG across 4 HTTP/3 domains)
  const edgeUrl = getWpEdgeCdnUrl(resolvedUrl);
  if (edgeUrl) return edgeUrl;
  if (isHotlinkBlockedHost(resolvedUrl) && canUseWsrvProxy(resolvedUrl)) {
    return getWsrvProxyUrl(resolvedUrl);
  }
  return resolvedUrl;
}

export function getCachedOrInitialImageSrc(raw?: string): string {
  const key = (raw || '').trim();
  if (!key) return '';
  const cached = workingUrlCache.get(key);
  if (cached) return cached;
  return getInitialStageImageSrc(key);
}

export function getNextFallbackImageSrc(
  raw: string | undefined,
  currentSrc: string,
  attempt: number
): { nextSrc: string | null; nextAttempt: number } {
  const key = (raw || '').trim();
  if (!key) return { nextSrc: null, nextAttempt: attempt + 1 };

  const resolvedUrl = normalizeImageRawUrl(key);
  const isDirectCoverPath = key.startsWith('/covers/') || resolvedUrl.includes('/covers/');

  // Build ordered list of distinct candidate URLs after Stage 0
  const candidates: string[] = [];

  if (isDirectCoverPath) {
    const coverMatch = resolvedUrl.match(/(\/covers\/[^?#]+)/i) || key.match(/(\/covers\/[^?#]+)/i);
    const coverPath = coverMatch ? coverMatch[1] : key;
    candidates.push(`https://chakrapub.onrender.com${coverPath}`);
  } else {
    // 1. Direct original URL (if not hotlink-blocked)
    if (!isHotlinkBlockedHost(resolvedUrl) && (resolvedUrl.startsWith('http://') || resolvedUrl.startsWith('https://'))) {
      candidates.push(resolvedUrl);
    }
    // 2. wsrv.nl CDN (only for hosts not blocked by wsrv.nl policy)
    if (canUseWsrvProxy(resolvedUrl)) {
      candidates.push(getWsrvProxyUrl(resolvedUrl));
    }
    // 3. Backend /api/proxy-image (fetches server-side with mobile Safari headers + RAM cache)
    if (resolvedUrl.startsWith('http://') || resolvedUrl.startsWith('https://')) {
      candidates.push(getServerProxyImageUrl(resolvedUrl));
    }
  }

  const uniqueCandidates = candidates.filter((c, idx) => c && c !== currentSrc && candidates.indexOf(c) === idx);
  if (attempt < uniqueCandidates.length) {
    return { nextSrc: uniqueCandidates[attempt], nextAttempt: attempt + 1 };
  }

  return { nextSrc: null, nextAttempt: attempt + 1 };
}

export function isImageAlreadyLoaded(src?: string): boolean {
  return Boolean(src && loadedUrlSet.has(src));
}

export function markImageAsLoaded(raw: string | undefined, loadedSrc: string): void {
  const finalSrc = (loadedSrc || '').trim();
  if (!finalSrc) return;
  loadedUrlSet.add(finalSrc);
  retainImageHandle(finalSrc);

  const key = (raw || '').trim();
  if (key) {
    const prev = workingUrlCache.get(key);
    if (prev !== finalSrc) {
      workingUrlCache.set(key, finalSrc);
      if (workingUrlCache.size > MAX_CACHE_ENTRIES) {
        const oldestKey = workingUrlCache.keys().next().value;
        if (oldestKey) workingUrlCache.delete(oldestKey);
      }
      persistWorkingUrlCache();
    }
  }
}

export function prewarmImage(raw?: string): void {
  const src = getCachedOrInitialImageSrc(raw);
  if (src) {
    retainImageHandle(src);
  }
}
