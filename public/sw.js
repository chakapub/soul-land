// Service Worker for ចក្រភព (Chakrapub) PWA - Fast Offline & Slow Internet Optimization
const CACHE_NAME = 'chakrapub-pwa-v17';
const API_CACHE_NAME = 'chakrapub-api-v2';
const IMAGE_CACHE_NAME = 'chakrapub-images-v3';

const STATIC_ASSETS = [
  '/',
  '/manifest.json',
  '/favicon.svg',
  '/favicon.png',
  '/logo.png',
  '/logo-192.png',
  '/logo-512.png',
  '/images/logo-192x192.png',
  '/images/logo-512x512.png',
  '/images/logo-180x180.png',
  '/images/logo-152x152.png',
  '/images/logo-167x167.png',
  '/apple-touch-icon.png',
  '/apple-touch-icon-precomposed.png',
  '/site.webmanifest'
];

// 1. Install Event - Pre-cache static assets
self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      return cache.addAll(STATIC_ASSETS);
    })
  );
});

// 2. Activate Event - Clean up old caches immediately
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((cacheNames) => {
      return Promise.all(
        cacheNames.map((cache) => {
          if (![CACHE_NAME, API_CACHE_NAME, IMAGE_CACHE_NAME].includes(cache)) {
            console.log('[SW] Deleting stale cache:', cache);
            return caches.delete(cache);
          }
        })
      );
    }).then(() => self.clients.claim())
  );
});

// Helper: Check if request is a same-origin image asset
function isSameOriginImageRequest(request, requestUrl) {
  if (requestUrl.origin !== self.location.origin) return false;
  const url = requestUrl.pathname.toLowerCase();
  return (
    request.destination === 'image' ||
    url.includes('/uploads/') ||
    url.includes('/covers/') ||
    Boolean(url.match(/\.(jpg|jpeg|png|webp|gif|svg|avif)$/i))
  );
}

// 3. Fetch Event - Network-First API & Safe Same-Origin Asset Caching
self.addEventListener('fetch', (event) => {
  const request = event.request;
  const requestUrl = new URL(request.url);

  if (request.method !== 'GET') {
    return;
  }

  // Never intercept cross-origin requests (external image hosts like postimg/imgur/wsrv or cross-origin Render API calls).
  // Letting the browser & React handle cross-origin fetches directly prevents Facebook/iOS WebViews from caching broken opaque responses.
  if (requestUrl.origin !== self.location.origin) {
    return;
  }

  // A. API Calls (/api/series) - Always prefer fresh network; never return fake HTTP 200 { series: [] } on error
  if (requestUrl.pathname.startsWith('/api/series')) {
    const isAdminOrNoCache = requestUrl.searchParams.has('isAdmin') || requestUrl.searchParams.has('_t');
    if (isAdminOrNoCache) {
      return;
    }

    event.respondWith(
      (async () => {
        const cache = await caches.open(API_CACHE_NAME);
        try {
          const networkResponse = await fetch(request);
          if (networkResponse && networkResponse.ok) {
            const contentType = networkResponse.headers.get('content-type') || '';
            if (contentType.includes('application/json')) {
              const clonedForCheck = networkResponse.clone();
              clonedForCheck.json().then((parsed) => {
                if (parsed && Array.isArray(parsed.series) && parsed.series.length > 0) {
                  cache.put(request, networkResponse.clone()).catch(() => {});
                }
              }).catch(() => {});
            }
          }
          return networkResponse;
        } catch (e) {
          const cachedResponse = await cache.match(request);
          if (cachedResponse) {
            return cachedResponse;
          }
          // Return real 503 error so frontend loadSeriesData retries cleanly instead of thinking DB is empty
          return new Response(JSON.stringify({ error: 'Network unavailable' }), {
            status: 503,
            headers: { 'Content-Type': 'application/json' }
          });
        }
      })()
    );
    return;
  }

  // Never cache other /api/* endpoints in SW
  if (requestUrl.pathname.startsWith('/api/')) {
    return;
  }

  // B. Same-Origin Poster Images & Uploaded Visual Assets - Cache only verified 200 OK non-opaque images
  if (isSameOriginImageRequest(request, requestUrl)) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(IMAGE_CACHE_NAME);
        const cachedImage = await cache.match(request);

        if (cachedImage) {
          fetch(request).then((netImg) => {
            const imgType = netImg?.headers?.get('content-type') || '';
            if (netImg && netImg.ok && netImg.status === 200 && netImg.type !== 'opaque' && (imgType.startsWith('image/') || imgType === '')) {
              cache.put(request, netImg);
            }
          }).catch(() => {});
          return cachedImage;
        }

        try {
          const networkImage = await fetch(request);
          const imgType = networkImage?.headers?.get('content-type') || '';
          if (networkImage && networkImage.ok && networkImage.status === 200 && networkImage.type !== 'opaque' && (imgType.startsWith('image/') || imgType === '')) {
            cache.put(request, networkImage.clone());
          }
          return networkImage;
        } catch (err) {
          return (await cache.match(request)) || Response.error();
        }
      })()
    );
    return;
  }

  // C. HTML Navigation - Network-First for fresh app entry
  if (request.mode === 'navigate' || requestUrl.pathname === '/' || requestUrl.pathname.endsWith('.html')) {
    event.respondWith(
      fetch(request)
        .then((networkResponse) => {
          if (networkResponse && networkResponse.status === 200) {
            const cacheCopy = networkResponse.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, cacheCopy));
          }
          return networkResponse;
        })
        .catch(() => {
          return caches.match(request).then((cached) => cached || caches.match('/'));
        })
    );
    return;
  }

  // D. Static JS/CSS Assets - Cache First
  event.respondWith(
    caches.match(request).then((cachedResponse) => {
      if (cachedResponse) {
        return cachedResponse;
      }
      return fetch(request).then((networkResponse) => {
        if (networkResponse && networkResponse.status === 200 && networkResponse.type === 'basic') {
          const responseToCache = networkResponse.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(request, responseToCache));
        }
        return networkResponse;
      });
    })
  );
});

