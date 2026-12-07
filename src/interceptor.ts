// Global API Interceptor & URL Resolver for Chakrapub Platform
const isBrowser = typeof window !== 'undefined';

// Prevent iOS Safari from forcing HTML5 videos into Apple's native AVPlayerViewController
if (isBrowser && typeof HTMLVideoElement !== 'undefined') {
  try {
    const blockNativeAVPlayer = function (this: HTMLVideoElement) {
      console.warn('[iOS AVPlayer Protected] Prevented native iOS player takeover');
      try {
        if (typeof (this as any).webkitExitFullscreen === 'function') {
          (this as any).webkitExitFullscreen();
        }
      } catch (_) {}
      window.dispatchEvent(new CustomEvent('request-cinema-fullscreen'));
    };

    if ((HTMLVideoElement.prototype as any).webkitEnterFullscreen) {
      (HTMLVideoElement.prototype as any).webkitEnterFullscreen = blockNativeAVPlayer;
    }
    if ((HTMLVideoElement.prototype as any).webkitEnterFullScreen) {
      (HTMLVideoElement.prototype as any).webkitEnterFullScreen = blockNativeAVPlayer;
    }
  } catch (_) {}
}


// Production backend origin used automatically when frontend is hosted on a static host (Cloudflare Pages / Vercel / Netlify)
const API_BASE_URL = 'https://chakrapub.onrender.com';

const currentHost = isBrowser ? (window.location.hostname || '').toLowerCase() : '';
export const isStaticFrontendHost =
  currentHost === 'chakrapub.com' ||
  currentHost === 'www.chakrapub.com' ||
  currentHost.endsWith('.pages.dev') ||
  currentHost.endsWith('.vercel.app') ||
  currentHost.endsWith('.netlify.app');

// Cache whether same-origin serves JSON /api routes (true on Express server, false on static Cloudflare Pages / Vercel host)
let localServerSupportsApi: boolean | null = isStaticFrontendHost ? false : null;

export const nativeFetch: typeof window.fetch | null =
  isBrowser && typeof window.fetch === 'function' ? window.fetch.bind(window) : null;

if (isBrowser && nativeFetch) {
  if (isStaticFrontendHost) {
    console.log('[API Interceptor] Static frontend detected — routing /api & /uploads to:', API_BASE_URL);
  } else {
    console.log('[API Interceptor] Full-stack host detected — using same-origin backend with Render fallback.');
  }

  // Safe Response.prototype.json wrapper to prevent "SyntaxError: Unexpected token '<'" from HTML 404/502/503 responses
  if (typeof Response !== 'undefined' && Response.prototype && Response.prototype.json) {
    Response.prototype.json = async function () {
      try {
        const text = await this.text();
        if (!text || !text.trim()) {
          return null;
        }
        const trimmed = text.trim();
        // If response is HTML (starts with <), do not attempt JSON.parse
        if (trimmed.startsWith('<') || trimmed.startsWith('<!DOCTYPE') || trimmed.startsWith('<html')) {
          console.warn('[Safe JSON] Received HTML response instead of JSON for', this.url || 'endpoint');
          return { success: false, error: 'Invalid JSON response (received HTML)' };
        }
        return JSON.parse(trimmed);
      } catch (err) {
        console.warn('[Safe JSON] Failed to parse JSON response:', err);
        return { success: false, error: 'JSON parse error' };
      }
    };
  }

  const interceptedFetch = async function (input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
    let finalInput = input;
    let urlStr = '';

    if (typeof input === 'string') {
      urlStr = input;
    } else if (input instanceof URL) {
      urlStr = input.toString();
    } else if (typeof Request !== 'undefined' && input instanceof Request) {
      urlStr = input.url;
    }

    const isApiCall = urlStr.startsWith('/api/');
    const isUploadsCall = urlStr.startsWith('/uploads/');

    if ((isApiCall || isUploadsCall) && localServerSupportsApi !== false) {
      try {
        const localRes = await nativeFetch(input, init);
        const contentType = (localRes.headers.get('content-type') || '').toLowerCase();
        if (isUploadsCall) {
          if (localRes.ok) return localRes;
        } else if (contentType.includes('application/json') || contentType.startsWith('image/') || contentType.startsWith('video/') || contentType.includes('application/octet-stream')) {
          if (urlStr.startsWith('/api/series') && (!init?.method || init.method.toUpperCase() === 'GET') && !urlStr.includes('/series/')) {
            try {
              const clone = localRes.clone();
              const parsed = await clone.json();
              if (parsed && Array.isArray(parsed.series) && parsed.series.length === 0 && API_BASE_URL) {
                // Local database has no series; fall through to remote production backend
              } else {
                localServerSupportsApi = true;
                return localRes;
              }
            } catch (_) {
              localServerSupportsApi = true;
              return localRes;
            }
          } else {
            localServerSupportsApi = true;
            return localRes;
          }
        } else if (contentType.includes('text/html')) {
          // If same-origin returned HTML for an /api/ route, this host is a static SPA host (no local Express server)
          localServerSupportsApi = false;
        } else {
          return localRes;
        }
      } catch (_) {
        // Network error on local fetch; fall through to remote API_BASE_URL
      }
    }

    if (API_BASE_URL && (urlStr.startsWith('/api') || urlStr.startsWith('/uploads'))) {
      const targetUrl = `${API_BASE_URL}${urlStr}`;
      if (typeof Request !== 'undefined' && input instanceof Request) {
        finalInput = new Request(targetUrl, input);
      } else {
        finalInput = targetUrl;
      }
    }

    return nativeFetch(finalInput, init);
  };

  try {
    Object.defineProperty(window, 'fetch', {
      configurable: true,
      enumerable: true,
      writable: true,
      value: interceptedFetch
    });
  } catch (e) {
    try {
      (window as any).fetch = interceptedFetch;
    } catch (_) {}
  }

  // Intercept XMLHttpRequest consistently with fetch routing (only rewrite to API_BASE_URL on static frontend hosts)
  const originalOpen = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function (method, url, ...args) {
    if (typeof url === 'string' && localServerSupportsApi === false) {
      if (API_BASE_URL && (url.startsWith('/api') || url.startsWith('/uploads'))) {
        url = `${API_BASE_URL}${url}`;
      }
    }
    // @ts-ignore
    return originalOpen.apply(this, [method, url, ...args]);
  };
}

export function getAbsoluteUrl(url: string | undefined | null): string {
  if (!url) return '';
  if (typeof url !== 'string') return '';
  const trimmed = url.trim();
  const shouldPrefixRemote = Boolean(API_BASE_URL && (isStaticFrontendHost || localServerSupportsApi === false));
  if (/^https?:\/\/covers\//i.test(trimmed)) {
    const coverPath = trimmed.replace(/^https?:\/\/covers\//i, '/covers/');
    return (shouldPrefixRemote && /^\/covers\/cover_/i.test(coverPath))
      ? `${API_BASE_URL}${coverPath}`
      : coverPath;
  }
  if (trimmed.startsWith('covers/')) {
    const coverPath = `/${trimmed}`;
    return (shouldPrefixRemote && /^\/covers\/cover_/i.test(coverPath))
      ? `${API_BASE_URL}${coverPath}`
      : coverPath;
  }
  if (trimmed.startsWith('/covers/')) {
    return (shouldPrefixRemote && /^\/covers\/cover_/i.test(trimmed))
      ? `${API_BASE_URL}${trimmed}`
      : trimmed;
  }
  if (/^https?:\/\/uploads\//i.test(trimmed)) {
    const pathPart = trimmed.replace(/^https?:\/\/uploads\//i, '/uploads/');
    return shouldPrefixRemote ? `${API_BASE_URL}${pathPart}` : pathPart;
  }
  if (trimmed.startsWith('uploads/')) {
    const pathPart = `/${trimmed}`;
    return shouldPrefixRemote ? `${API_BASE_URL}${pathPart}` : pathPart;
  }
  if (trimmed.startsWith('/uploads') || trimmed.startsWith('/api')) {
    return shouldPrefixRemote ? `${API_BASE_URL}${trimmed}` : trimmed;
  }
  return trimmed;
}

export { API_BASE_URL };


