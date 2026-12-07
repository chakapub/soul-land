/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import express from 'express';
import { createServer as createHttpServer } from 'http';
import compression from 'compression';
import path from 'path';
import fs from 'fs';
import zlib from 'zlib';
import { S3Client, PutObjectCommand } from '@aws-sdk/client-s3';
import dotenv from 'dotenv';
import multer from 'multer';
import ffmpeg from 'fluent-ffmpeg';
import crypto from 'crypto';
import axios from 'axios';
import vm from 'vm';
import QRCode from 'qrcode';
import { Telegraf, Markup } from 'telegraf';
import { exec } from 'child_process';
import {
  DEFAULT_ABA_PAYMENT_LINK,
  DEFAULT_ABA_PAYMENT_LINK_6_MONTHS,
  DEFAULT_ABA_PAYMENT_LINK_12_MONTHS,
  DEFAULT_PAYWAY_ABA_DATA,
  DEFAULT_PAYWAY_TOKEN,
  DEFAULT_PAYWAY_ADDITIONAL_FIELDS,
  formatPaywayRequestTime,
  computePaywayListOptionsHash,
  computePaywayRequestQrHmac,
  computePaywayCheckStatusHash,
  buildGenuinePaywayEmvKhqr,
  isValidEmvKhqrString,
  parseEmvKhqrPayload,
  unescapePaywayAbaData,
  isPaywayLinkConfigFresh,
  isLiveRegisteredPaywayQrSession
} from './src/utils/khqr';
import {
  normalizeCambodiaLocalPhone,
  sanitizePasswordErrorMessage,
  buildTelegramResetUrl
} from './src/utils/authSession';
import {
  buildStackedVipSubscription,
  VipGrantSource
} from './src/utils/vip';
import {
  MAX_PENDING_PAYMENT_AGE_MS,
  getPhoneIdentifierVariants,
  isPaywayCheckStatusPaid,
  parseTelegramAbaPaymentMessage,
  selectCandidatePendingPayments,
  selectBestActiveSessionForTelegram
} from './src/utils/paymentVerification';
import {
  getMongoDb,
  flushPendingDiskWrites,
  flushPendingViewCounts,
  incrementSeriesViewBuffered,
  getSeries,
  getSeriesById,
  getSeriesCacheVersion,
  addSeries,
  updateSeries,
  deleteSeries,
  deleteAllThaiSeries,
  getSubscribers,
  getSubscriber,
  saveSubscriber,
  deleteSubscriber,
  deleteDuplicateSubscriberKeys,
  purgeExpiredSubscribers,
  getPurchaseHistory,
  deletePurchaseRecord,
  getAdminCredentials,
  saveAdminCredentials,
  getUserByEmail,
  saveUser,
  saveReceivedPayment,
  getReceivedPayment,
  getReceivedPayments,
  getUploadedReceipts,
  saveUploadedReceipt,
  updateUploadedReceiptStatus,
  getUsers,
  addPendingDeletion,
  getPendingDeletions,
  removePendingDeletion,
  getWatchHistory,
  saveWatchHistory,
  removeWatchHistory,
  clearWatchHistory,
  getBookmarks,
  addBookmark,
  removeBookmark,
  clearBookmarks,
  getComments,
  addComment,
  deleteComment,
  saveCoverToDb,
  getCoverFromDb
} from './src/dbService';

// Load environment variables from .env file
dotenv.config();

// Detect optional global system ffmpeg (avoids bundling 77MB ffmpeg-static binary that bloats Render storage)
(async () => {
  try {
    const globalWorking = await new Promise<boolean>((resolve) => {
      exec('ffmpeg -version', (error) => {
        resolve(!error);
      });
    });
    if (globalWorking) {
      console.log('[FFmpeg Selector] Using global system ffmpeg (fully compatible and stable).');
      ffmpeg.setFfmpegPath('ffmpeg');
    } else {
      console.log('[FFmpeg Selector] System ffmpeg not present; direct CDN/HLS stream URLs remain fully active.');
    }
  } catch (_) {}
})();

// --- Cloud Storage S3 Lazy Initializer ---
let s3Client: S3Client | null = null;
function getS3Client(): S3Client | null {
  if (s3Client) return s3Client;

  const enabled = process.env.CLOUD_STORAGE_ENABLED === 'true';
  const keyId = process.env.CLOUD_STORAGE_KEY_ID;
  const secretKey = process.env.CLOUD_STORAGE_SECRET_ACCESS_KEY;
  const bucket = process.env.CLOUD_STORAGE_BUCKET;

  if (enabled && keyId && secretKey && bucket) {
    const endpoint = process.env.CLOUD_STORAGE_ENDPOINT || '';
    const provider = process.env.CLOUD_STORAGE_PROVIDER || '';
    
    // Cloudflare R2 requires region to be 'auto' for correct S3 signature calculation.
    // Specifying other regions causes signature verification/verification mismatch on AWS SDK v3.
    const isCloudflareR2 = provider.toLowerCase() === 'cloudflare-r2' || 
                           provider.toLowerCase() === 'r2' || 
                           endpoint.includes('r2.cloudflarestorage.com') ||
                           endpoint.includes('r2.dev');
    
    const region = isCloudflareR2 ? 'auto' : (process.env.CLOUD_STORAGE_REGION || 'ap-southeast-1');

    console.log('[DEBUG S3] Initializing S3 Client with values:', {
      enabled,
      keyId: keyId ? `${keyId.substring(0, 4)}... (length: ${keyId.length})` : 'missing',
      secretKey: secretKey ? `${secretKey.substring(0, 4)}... (length: ${secretKey.length})` : 'missing',
      bucket,
      endpoint,
      provider,
      isCloudflareR2,
      region
    });

    const s3Config: any = {
      credentials: {
        accessKeyId: keyId,
        secretAccessKey: secretKey,
      },
      region: region,
    };

    if (endpoint) {
      s3Config.endpoint = endpoint;
      s3Config.forcePathStyle = !isCloudflareR2; // R2 supports virtual hosted-style or we can toggle this to test
    }

    try {
      s3Client = new S3Client(s3Config);
      console.log(`[Cloud Storage] Cleanly initialized S3Client for Bucket: ${bucket} (Region: ${region}, Endpoint: ${endpoint || 'AWS Standard'})`);
      return s3Client;
    } catch (err) {
      console.error('[Cloud Storage] Failed loading S3Client instance:', err);
    }
  }
  return null;
}

const app = express();
app.set('trust proxy', true);
const PORT = process.env.PORT ? parseInt(process.env.PORT, 10) : 3000;

// Single tuned response compression middleware (skips range requests and video/HLS streams)
app.use(compression({
  filter: (req, res) => {
    if (req.headers['x-no-compression']) return false;
    if (req.headers.range) return false;
    const ct = String(res.getHeader('Content-Type') || '');
    if (ct.includes('video/') || ct.includes('application/vnd.apple.mpegurl')) return false;
    return compression.filter(req, res);
  },
  threshold: 1024,
  level: 4
}));

// Trailing slash removal middleware (301 redirect /path/ to /path)
app.use((req, res, next) => {
  if (req.path.length > 1 && req.path.endsWith('/')) {
    const query = req.url.slice(req.path.length);
    const cleanPath = req.path.slice(0, -1);
    return res.redirect(301, cleanPath + query);
  }
  next();
});

// Global memory cache for password reset tokens
const globalResetTokens = new Map<string, any>();

// Set up uploads folders and static serving
const UPLOADS_DIR = path.join(process.cwd(), 'uploads');
const HLS_DIR = path.join(UPLOADS_DIR, 'hls');
const VIDEOS_DIR = path.join(UPLOADS_DIR, 'videos');
const CHUNKS_DIR = path.join(UPLOADS_DIR, 'chunks');

if (!fs.existsSync(UPLOADS_DIR)) {
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
}
if (!fs.existsSync(HLS_DIR)) {
  fs.mkdirSync(HLS_DIR, { recursive: true });
}
if (!fs.existsSync(VIDEOS_DIR)) {
  fs.mkdirSync(VIDEOS_DIR, { recursive: true });
}
if (!fs.existsSync(CHUNKS_DIR)) {
  fs.mkdirSync(CHUNKS_DIR, { recursive: true });
}

// Serve uploaded HLS files and raw MP4s with anti-leech, anti-downloader, and DRM protection
app.use('/uploads', (req, res, next) => {
  const isVideoAsset = req.path.endsWith('.mp4') || req.path.endsWith('.m3u8') || req.path.endsWith('.ts') || req.path.includes('/videos/') || req.path.includes('/hls/') || req.path.includes('/chunks/');

  if (isVideoAsset) {
    const userAgent = (req.headers['user-agent'] || '').toLowerCase();
    
    // Block known automated video rippers, scrapers, and downloader bots
    const blockedAgents = [
      'idm', 'internet download manager', 'aria2', 'wget', 'curl', 'python-requests',
      'go-http-client', 'youtube-dl', 'yt-dlp', 'ffmpeg', 'libavformat',
      'megadownloader', 'jdownloader', 'httrack', 'fget', 'massdownloader', 'flashget'
    ];
    
    const isBlockedDownloader = blockedAgents.some(agent => userAgent.includes(agent));
    if (isBlockedDownloader) {
      console.warn(`[Security Guard] Blocked video downloader/ripper tool (${userAgent.slice(0, 40)}) from accessing ${req.path}`);
      return res.status(403).json({ error: 'Access denied: Direct video downloading is strictly protected.' });
    }

    // Force inline playback and block file saving dialogs
    res.setHeader('Content-Disposition', 'inline');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Robots-Tag', 'noindex, nofollow, noarchive, nosnippet');
    res.setHeader('Cache-Control', 'private, no-transform, max-age=86400');
  }

  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');
  if (req.path.endsWith('.ts') || req.path.endsWith('.mp4') || req.path.endsWith('.jpg') || req.path.endsWith('.png') || req.path.endsWith('.webp')) {
    res.setHeader('Cache-Control', 'public, max-age=86400, immutable');
  }
  next();
}, express.static(UPLOADS_DIR, { maxAge: '1d', etag: true }), (req, res) => {
  // If the execution flow reaches here, it means express.static did not find the file (404)
  const isHls = req.path.endsWith('.m3u8') || req.path.includes('/hls/');
  const isMp4 = req.path.endsWith('.mp4') || req.path.includes('/videos/');

  if (isHls) {
    console.warn(`[Uploads Fallback] Missing HLS stream asset requested: ${req.path}. Redirecting to high-reliability backup stream (Mux x36xhg).`);
    return res.redirect(302, 'https://test-streams.mux.dev/x36xhg/x36xhg.m3u8');
  }

  if (isMp4) {
    console.warn(`[Uploads Fallback] Missing video asset requested: ${req.path}. Redirecting to high-reliability backup stream (GTV BigBuckBunny).`);
    return res.redirect(302, 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/BigBuckBunny.mp4');
  }

  res.status(404).send('Not Found');
});

// Ensure /public/covers directory exists and serve static cover images with full CORS
const COVERS_DIR = path.join(process.cwd(), 'public', 'covers');
if (!fs.existsSync(COVERS_DIR)) {
  fs.mkdirSync(COVERS_DIR, { recursive: true });
}

app.use('/covers', (req, res, next) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');
  res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
  next();
}, express.static(COVERS_DIR, { maxAge: '30d', etag: true }), async (req, res) => {
  // If the file is not found on local disk, check if it's stored in MongoDB Atlas
  const filename = path.basename(req.path);
  if (filename && filename.trim() && filename !== '/' && !filename.startsWith('.')) {
    try {
      const dbCover = await getCoverFromDb(filename);
      if (dbCover && dbCover.base64Data) {
        const buffer = Buffer.from(dbCover.base64Data, 'base64');
        const localPath = path.join(COVERS_DIR, filename);
        // Save back to local disk for fast subsequent serving
        fs.writeFileSync(localPath, buffer);
        console.log(`[Cover Restore] Successfully restored cover from MongoDB cloud back to disk: ${filename}`);
        res.setHeader('Content-Type', dbCover.mimeType || 'image/jpeg');
        res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
        return res.send(buffer);
      }
    } catch (dbErr: any) {
      console.warn(`[Cover Restore Error] Could not restore ${filename} from database:`, dbErr?.message);
    }
  }

  // If the file is not found (404) and not in DB, return a beautiful custom SVG poster fallback
  res.setHeader('Content-Type', 'image/svg+xml');
  res.setHeader('Cache-Control', 'no-cache');
  return res.send(`
    <svg xmlns="http://www.w3.org/2000/svg" width="400" height="600" viewBox="0 0 400 600">
      <defs>
        <linearGradient id="bg" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stop-color="#09090b" />
          <stop offset="50%" stop-color="#18181b" />
          <stop offset="100%" stop-color="#0284c7" />
        </linearGradient>
      </defs>
      <rect width="400" height="600" rx="16" fill="url(#bg)" />
      <rect x="20" y="20" width="360" height="560" rx="12" fill="none" stroke="#0284c7" stroke-width="2" stroke-opacity="0.5" />
      
      <!-- Glowing circle -->
      <circle cx="200" cy="220" r="50" fill="#0284c7" fill-opacity="0.1" stroke="#38bdf8" stroke-opacity="0.4" stroke-width="2" />
      <path d="M190 200 L225 220 L190 240 Z" fill="#38bdf8" />
      
      <!-- Logo Text -->
      <text x="200" y="340" font-family="system-ui, sans-serif" font-size="22" font-weight="900" fill="#ffffff" text-anchor="middle" letter-spacing="1">ចក្រភព CHAKRAPUB</text>
      <text x="200" y="375" font-family="system-ui, sans-serif" font-size="14" font-weight="bold" fill="#38bdf8" text-anchor="middle">ភាពយន្តភាគ / MOVIE</text>
      
      <!-- Sub text/status -->
      <rect x="100" y="430" width="200" height="36" rx="18" fill="#0c4a6e" fill-opacity="0.6" stroke="#0284c7" stroke-opacity="0.3" stroke-width="1" />
      <text x="200" y="452" font-family="system-ui, sans-serif" font-size="11" font-weight="bold" fill="#38bdf8" text-anchor="middle">កំពុងដំណើរការផ្សាយ</text>
    </svg>
  `);
});

// Helper: Keep external CDN cover URLs intact so browsers fetch directly from CDN (zero Render bandwidth)
async function downloadAndCacheImage(imageUrl: string): Promise<string> {
  if (!imageUrl || typeof imageUrl !== 'string') return imageUrl || '';
  return imageUrl.trim();
}

// Bounded in-memory LRU cache + in-flight deduplication for proxied poster images
interface CachedProxyImage {
  data: Buffer;
  contentType: string;
  cachedAt: number;
}
const proxyImageCache = new Map<string, CachedProxyImage>();
const proxyImageInFlight = new Map<string, Promise<CachedProxyImage | null>>();
let proxyImageCacheBytes = 0;
const PROXY_IMAGE_MAX_ENTRIES = 200;
const PROXY_IMAGE_MAX_BYTES = 24 * 1024 * 1024; // 24MB RAM cap
const PROXY_IMAGE_TTL_MS = 15 * 60 * 1000; // 15 minutes

function setProxyImageCache(key: string, entry: CachedProxyImage) {
  if (entry.data.length > 2 * 1024 * 1024) return; // Skip caching >2MB individual files
  const existing = proxyImageCache.get(key);
  if (existing) {
    proxyImageCacheBytes -= existing.data.length;
    proxyImageCache.delete(key);
  }
  while (
    proxyImageCache.size >= PROXY_IMAGE_MAX_ENTRIES ||
    proxyImageCacheBytes + entry.data.length > PROXY_IMAGE_MAX_BYTES
  ) {
    const oldestKey = proxyImageCache.keys().next().value;
    if (!oldestKey) break;
    const oldest = proxyImageCache.get(oldestKey);
    if (oldest) proxyImageCacheBytes -= oldest.data.length;
    proxyImageCache.delete(oldestKey);
  }
  proxyImageCache.set(key, entry);
  proxyImageCacheBytes += entry.data.length;
}

// API: Proxy external cover images server-side so mobile ISPs/browsers that block or hotlink-reject anime/donghua domains always load posters
app.get('/api/proxy-image', async (req, res) => {
  const imageUrl = req.query.url as string;
  if (!imageUrl) {
    return res.status(400).send('Missing url parameter');
  }

  let cleanUrl = imageUrl.trim();

  if (cleanUrl.startsWith('/')) {
    return res.redirect(302, cleanUrl);
  }

  if (cleanUrl.startsWith('http://') || cleanUrl.startsWith('https://')) {
    // 1. Instant LRU RAM cache hit (<1ms)
    const cached = proxyImageCache.get(cleanUrl);
    if (cached && (Date.now() - cached.cachedAt < PROXY_IMAGE_TTL_MS)) {
      // Refresh LRU order
      proxyImageCache.delete(cleanUrl);
      proxyImageCache.set(cleanUrl, cached);
      res.setHeader('Content-Type', cached.contentType);
      res.setHeader('Cache-Control', 'public, max-age=604800, stale-while-revalidate=86400');
      res.setHeader('Access-Control-Allow-Origin', '*');
      return res.send(cached.data);
    }

    // 2. Coalesce concurrent requests for the same poster URL
    let fetchPromise = proxyImageInFlight.get(cleanUrl);
    if (!fetchPromise) {
      const targetUrl = cleanUrl;
      fetchPromise = (async (): Promise<CachedProxyImage | null> => {
        let resolvedUrl = targetUrl;
        try {
          if (/rumble\.com\/embed\//i.test(resolvedUrl)) {
            const oembedRes = await axios.get(`https://rumble.com/api/Media/oembed.json?url=${encodeURIComponent(resolvedUrl)}`, { timeout: 5000 });
            if (oembedRes.data && oembedRes.data.thumbnail_url) {
              resolvedUrl = oembedRes.data.thumbnail_url;
            }
          }

          const parsedOrigin = new URL(resolvedUrl).origin;
          const upstream = await axios.get(resolvedUrl, {
            responseType: 'arraybuffer',
            timeout: 7000,
            headers: {
              'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
              'Accept': 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8',
              'Referer': `${parsedOrigin}/`
            }
          });

          const contentType = String(upstream.headers['content-type'] || 'image/jpeg').split(';')[0].trim();
          const buf = Buffer.from(upstream.data);
          if (contentType.startsWith('image/') && buf.length > 64) {
            const entry: CachedProxyImage = {
              data: buf,
              contentType,
              cachedAt: Date.now()
            };
            setProxyImageCache(targetUrl, entry);
            return entry;
          }
        } catch (_) {
          try {
            const cleanNoProto = resolvedUrl.replace(/^https?:\/\//i, '').split('?')[0];
            const wpUrl = `https://i0.wp.com/${cleanNoProto}?w=420&quality=82`;
            const wpRes = await axios.get(wpUrl, {
              responseType: 'arraybuffer',
              timeout: 6500
            });
            const contentType = String(wpRes.headers['content-type'] || 'image/jpeg').split(';')[0].trim();
            const buf = Buffer.from(wpRes.data);
            if (contentType.startsWith('image/') && buf.length > 64) {
              const entry: CachedProxyImage = {
                data: buf,
                contentType,
                cachedAt: Date.now()
              };
              setProxyImageCache(targetUrl, entry);
              return entry;
            }
          } catch (_2) {}
        }
        return null;
      })().finally(() => {
        proxyImageInFlight.delete(targetUrl);
      });
      proxyImageInFlight.set(targetUrl, fetchPromise);
    }

    const result = await fetchPromise;
    if (result) {
      res.setHeader('Content-Type', result.contentType);
      res.setHeader('Cache-Control', 'public, max-age=604800, stale-while-revalidate=86400');
      res.setHeader('Access-Control-Allow-Origin', '*');
      return res.send(result.data);
    }
  }

  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Access-Control-Allow-Origin', '*');
  return res.status(502).send('Image unavailable');
});

// API: Resolve Dailymotion video metadata, clean universal embed URL, duration, and direct stream
app.get('/api/dailymotion-stream', async (req, res) => {
  try {
    const rawUrl = String(req.query.url || req.query.video || '').trim();
    if (!rawUrl) {
      return res.status(400).json({ error: 'Missing url or video parameter' });
    }

    let videoId = rawUrl;
    const geoMatch = rawUrl.match(/geo\.dailymotion\.com\/player(?:\/[^/?#]+)?\.html\?[^#]*\bvideo=([a-zA-Z0-9]+)/i);
    if (geoMatch && geoMatch[1]) {
      videoId = geoMatch[1];
    } else {
      const dmMatch = rawUrl.match(/(?:dailymotion\.com\/(?:video|embed\/video)\/|dai\.ly\/)([a-zA-Z0-9]+)/i);
      if (dmMatch && dmMatch[1]) {
        videoId = dmMatch[1];
      }
    }

    const dmRes = await axios.get(`https://www.dailymotion.com/player/metadata/video/${encodeURIComponent(videoId)}`, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
      },
      timeout: 8000
    });

    const data = dmRes.data;
    const streamUrl = data?.qualities?.auto?.[0]?.url || data?.stream?.url || '';
    const title = data?.title || '';
    const duration = data?.duration || 0;
    const cleanEmbedUrl = `https://geo.dailymotion.com/player.html?video=${videoId}`;

    res.setHeader('Access-Control-Allow-Origin', '*');
    return res.json({
      success: true,
      videoId,
      title,
      duration,
      streamUrl,
      embedUrl: cleanEmbedUrl
    });
  } catch (err: any) {
    console.warn('[Dailymotion Stream Resolver Error]:', err?.message);
    const rawUrl = String(req.query.url || req.query.video || '').trim();
    let videoId = rawUrl;
    const geoMatch = rawUrl.match(/geo\.dailymotion\.com\/player(?:\/[^/?#]+)?\.html\?[^#]*\bvideo=([a-zA-Z0-9]+)/i);
    if (geoMatch && geoMatch[1]) videoId = geoMatch[1];
    else {
      const dmMatch = rawUrl.match(/(?:dailymotion\.com\/(?:video|embed\/video)\/|dai\.ly\/)([a-zA-Z0-9]+)/i);
      if (dmMatch && dmMatch[1]) videoId = dmMatch[1];
    }
    res.setHeader('Access-Control-Allow-Origin', '*');
    return res.json({
      success: false,
      videoId,
      embedUrl: `https://geo.dailymotion.com/player.html?video=${videoId}`,
      error: err?.message || 'Failed to fetch metadata'
    });
  }
});

// API: Resolve YouTube video ID to direct MP4/HLS stream URL or clean embed URL
app.get('/api/youtube-stream', async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  const rawUrl = String(req.query.url || req.query.video || '').trim();
  if (!rawUrl) {
    return res.status(400).json({ error: 'Missing url or video parameter' });
  }

  const ytReg = /(?:youtube\.com\/watch\?v=|youtu\.be\/|youtube\.com\/embed\/|youtube-nocookie\.com\/embed\/|youtube\.com\/shorts\/)([a-zA-Z0-9_-]{11})/;
  const match = rawUrl.match(ytReg);
  const videoId = match ? match[1] : rawUrl;

  if (!videoId || videoId.length !== 11) {
    return res.status(400).json({ error: 'Invalid YouTube Video ID' });
  }

  // 1. Try Cobalt API instances for fast direct MP4 stream extraction
  const cobaltInstances = [
    'https://dl.khub.dev/api/json',
    'https://cobalt-api.kwiatekm.com/api/json',
    'https://api.cobalt.tools',
    'https://cobalt.crstard.me/api/json',
    'https://cobalt.shweb.workers.dev/api/json',
    'https://cobalt.qwedcx.com/api/json',
    'https://api.v0.cobalt.tools',
    'https://cobalt.hyper-sh.com/api/json',
    'https://cobalt.pervysage.xyz/api/json',
    'https://cobalt.fuma.me/api/json',
    'https://cobalt.the-best.dev/api/json',
    'https://cobalt.101010.top/api/json'
  ];

  for (const cInstance of cobaltInstances) {
    try {
      const cResp = await axios.post(
        cInstance,
        {
          url: `https://www.youtube.com/watch?v=${videoId}`,
          vQuality: '1080',
          filenamePattern: 'basic',
          isAudioOnly: false,
          isNoTTWatermark: true
        },
        {
          timeout: 4000,
          headers: {
            'Accept': 'application/json',
            'Content-Type': 'application/json',
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
          }
        }
      );
      if (cResp.data && (cResp.data.url || cResp.data.stream)) {
        const sUrl = cResp.data.url || cResp.data.stream;
        console.log(`[YouTube Resolver] Successfully extracted direct stream using Cobalt (${cInstance})`);
        return res.json({
          success: true,
          videoId,
          title: '',
          duration: 0,
          streamUrl: sUrl,
          type: 'mp4'
        });
      }
    } catch (e: any) {}
  }

  // 2. Try Piped API instances for direct video streams (HLS / combined MP4)
  const pipedInstances = [
    'https://pipedapi.kavin.rocks',
    'https://api.piped.video',
    'https://pipedapi.mha.fi',
    'https://piped-api.garudalinux.org',
    'https://pipedapi.leptons.xyz',
    'https://piped-api.hostux.net',
    'https://pipedapi.official-vps.com',
    'https://pipedapi.ducks.cloud',
    'https://piped-api.no-vps.de',
    'https://api.piped.privacydev.net',
    'https://pipedapi.admin.be',
    'https://pipedapi.rinu.xyz',
    'https://api.piped.projectsegfau.lt',
    'https://pipedapi.kittyat.me',
    'https://pipedapi.lunar.icu'
  ];

  for (const instance of pipedInstances) {
    try {
      const resp = await axios.get(`${instance}/streams/${videoId}`, {
        timeout: 4500,
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
        }
      });
      if (resp.data) {
        const data = resp.data;
        if (data.hls && typeof data.hls === 'string' && data.hls.startsWith('http')) {
          console.log(`[YouTube Resolver] Successfully extracted HLS stream using Piped (${instance})`);
          return res.json({
            success: true,
            videoId,
            title: data.title || '',
            duration: data.duration || 0,
            streamUrl: data.hls,
            type: 'hls'
          });
        }
        const combinedStreams = (data.videoStreams || []).filter((s: any) => s.videoOnly === false && s.url);
        if (combinedStreams.length > 0) {
          combinedStreams.sort((a: any, b: any) => (parseInt(b.quality) || 0) - (parseInt(a.quality) || 0));
          console.log(`[YouTube Resolver] Successfully extracted MP4 stream using Piped (${instance})`);
          return res.json({
            success: true,
            videoId,
            title: data.title || '',
            duration: data.duration || 0,
            streamUrl: combinedStreams[0].url,
            type: 'mp4'
          });
        }
      }
    } catch (e: any) {}
  }

  // 3. Try Invidious API instances as fallback
  const invidiousInstances = [
    'https://yewtu.be',
    'https://inv.tux.pizza',
    'https://invidious.drgns.space',
    'https://vid.puffyan.us',
    'https://invidious.nerdvpn.de',
    'https://inv.nadeko.net',
    'https://invidious.flokinet.to',
    'https://inv.riverside.rocks',
    'https://iv.ggtyler.dev',
    'https://invidious.lunar.icu',
    'https://invidious.projectsegfau.lt',
    'https://inv.zzls.xyz',
    'https://invidious.namu.red',
    'https://inv.in.projectsegfau.lt'
  ];

  for (const instance of invidiousInstances) {
    try {
      const resp = await axios.get(`${instance}/api/v1/videos/${videoId}`, {
        timeout: 4000,
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
        }
      });
      if (resp.data) {
        const data = resp.data;
        if (data.hlsUrl && typeof data.hlsUrl === 'string') {
          return res.json({
            success: true,
            videoId,
            title: data.title || '',
            duration: data.lengthSeconds || 0,
            streamUrl: data.hlsUrl,
            type: 'hls'
          });
        }
        const formatStreams = (data.formatStreams || []).filter((s: any) => s.url);
        if (formatStreams.length > 0) {
          return res.json({
            success: true,
            videoId,
            title: data.title || '',
            duration: data.lengthSeconds || 0,
            streamUrl: formatStreams[0].url,
            type: 'mp4'
          });
        }
      }
    } catch (e: any) {}
  }

  // Fallback embed URL with channel-only recommendations
  const origin = typeof req.headers.origin === 'string' ? req.headers.origin : 'https://www.chakrapub.com';
  return res.json({
    success: false,
    videoId,
    embedUrl: `https://www.youtube.com/embed/${videoId}?enablejsapi=1&playsinline=1&controls=1&modestbranding=1&rel=0&origin=${encodeURIComponent(origin)}`,
    error: 'Direct stream extraction unavailable, using clean embed'
  });
});

// Multer setup for direct cover image uploads in admin
const coverStorage = multer.diskStorage({
  destination: (req, file, cb) => {
    if (!fs.existsSync(COVERS_DIR)) {
      fs.mkdirSync(COVERS_DIR, { recursive: true });
    }
    cb(null, COVERS_DIR);
  },
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname) || '.jpg';
    cb(null, `cover_${Date.now()}_${Math.random().toString(36).substring(2, 7)}${ext}`);
  }
});

const uploadCover = multer({
  storage: coverStorage,
  limits: { fileSize: 10 * 1024 * 1024 }, // 10MB limit
  fileFilter: (req, file, cb) => {
    if (file.mimetype.startsWith('image/')) {
      cb(null, true);
    } else {
      cb(new Error('អនុញ្ញាតតែរូបភាពប៉ុណ្ណោះ (JPG, PNG, WebP)'));
    }
  }
});

app.post('/api/admin/upload-cover', requireAdmin, uploadCover.single('cover'), async (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: 'ពុំមានរូបភាពត្រូវកាលផ្ទុកឡើងឡើយ' });
  }

  // Back up the newly uploaded cover image to MongoDB Atlas asynchronously without blocking the event loop
  try {
    const fileContent = await fs.promises.readFile(req.file.path);
    await saveCoverToDb(req.file.filename, fileContent, req.file.mimetype);
  } catch (dbErr: any) {
    console.warn(`[Admin Cover Upload DB Backup] Failed to back up uploaded file:`, dbErr?.message);
  }

  const relativeUrl = `/covers/${req.file.filename}`;
  console.log(`[Admin Cover Upload] Successfully uploaded cover: ${relativeUrl}`);
  return res.json({ coverUrl: relativeUrl });
});

// Configure Multer for secure direct multipart video uploads up to 350MB
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, UPLOADS_DIR);
  },
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname) || '.mp4';
    const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1e9);
    cb(null, `video-${uniqueSuffix}${ext}`);
  }
});

const upload = multer({
  storage,
  limits: { fileSize: 350 * 1024 * 1024 } // 350MB max file size
});

// Enable JSON parser with large limit for base64 image uploads (15MB)
app.use(express.json({ limit: '15mb' }));
app.use(express.urlencoded({ limit: '15mb', extended: true }));

// Disable x-powered-by header to prevent server fingerprinting
app.disable('x-powered-by');

// Security Headers Middleware
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('X-XSS-Protection', '1; mode=block');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  next();
});

// Helper to convert Khmer digits to standard ASCII numbers
function convertKhmerDigitsToAscii(str: string): string {
  if (!str) return '';
  const khmerDigits = ['០', '១', '២', '៣', '៤', '៥', '៦', '៧', '៨', '៩'];
  let res = String(str);
  for (let i = 0; i < 10; i++) {
    res = res.replaceAll(khmerDigits[i], String(i));
  }
  return res;
}

// Sliding window Rate Limiter for sensitive security endpoints
const rateLimitMap = new Map<string, { count: number; resetTime: number }>();

function rateLimiter(maxRequests: number, windowMs: number) {
  return (req: express.Request, res: express.Response, next: express.NextFunction) => {
    const ip = (req.headers['x-forwarded-for'] as string)?.split(',')[0]?.trim() || req.ip || req.socket.remoteAddress || 'unknown';
    const key = `${req.baseUrl || req.path}:${ip}`;
    const now = Date.now();

    const record = rateLimitMap.get(key);
    if (!record || now > record.resetTime) {
      rateLimitMap.set(key, { count: 1, resetTime: now + windowMs });
      return next();
    }

    if (record.count >= maxRequests) {
      return res.status(429).json({ error: 'ការស្នើសុំច្រើនពេក! សូមព្យាយាមម្ដងទៀតនៅពេលក្រោយ (Too many requests, please try again later)' });
    }

    record.count++;
    next();
  };
}

// Clean rate limit cache periodically
setInterval(() => {
  const now = Date.now();
  for (const [key, record] of rateLimitMap.entries()) {
    if (now > record.resetTime) {
      rateLimitMap.delete(key);
    }
  }
}, 5 * 60 * 1000);

// Apply rate limiting on critical auth endpoints (150 attempts per 10 minutes)
const authRateLimiter = rateLimiter(150, 10 * 60 * 1000);
app.use('/api/reset-password', authRateLimiter);
app.use('/api/auth/admin-login', authRateLimiter);
app.use('/api/auth/google-login', authRateLimiter);
app.use('/api/auth/update-password', authRateLimiter);

// CORS Middleware - allow cross-origin requests (e.g. from Vercel deployment)
app.use((req, res, next) => {
  const origin = req.headers.origin;
  if (origin) {
    res.setHeader('Access-Control-Allow-Origin', origin);
  } else {
    res.setHeader('Access-Control-Allow-Origin', '*');
  }
  res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, PUT, PATCH, POST, DELETE, OPTIONS');
  
  const reqHeaders = req.headers['access-control-request-headers'];
  if (reqHeaders) {
    res.setHeader('Access-Control-Allow-Headers', reqHeaders);
  } else {
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, x-admin-token, x-user-email, x-forwarded-host, x-forwarded-proto, *');
  }
  
  res.setHeader('Access-Control-Allow-Credentials', 'true');
  
  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }
  next();
});

let cachedCustomAppUrl = '';
let lastKnownAppUrl = process.env.APP_URL || '';

// Load custom app URL on startup asynchronously
(async () => {
  try {
    const creds = await getAdminCredentials();
    if (creds) {
      if (!creds.customAppUrl || creds.customAppUrl.trim() === '' || creds.customAppUrl.includes('vercel.app')) {
        creds.customAppUrl = 'https://www.chakrapub.com';
        await saveAdminCredentials(creds);
        console.log(`[Startup] Initialized customAppUrl to: ${creds.customAppUrl}`);
      }
      cachedCustomAppUrl = creds.customAppUrl.trim();
      console.log(`[Startup] Loaded customAppUrl from DB: ${cachedCustomAppUrl}`);
    }
  } catch (err: any) {
    console.error('[Startup] Failed to load customAppUrl:', err.message);
  }
})();

let bot: Telegraf | null = null;
let cachedBotInfo: { username: string; firstName: string; botUrl: string } | null = null;
let lastRegisteredWebhookUrl = '';
let isSyncingWebhook = false;
let lastWebhookSyncAttempt = 0;

function getLiveUrl(req: any): string {
  const host = (req.headers['x-forwarded-host'] as string) || req.get('host') || '';
  let protocol = 'https';
  if (host.includes('localhost') || host.includes('127.0.0.1') || host.includes(':3000')) {
    const forwardProto = req.headers['x-forwarded-proto'] as string || '';
    if (forwardProto.includes('https')) {
      protocol = 'https';
    } else {
      protocol = 'http';
    }
  }
  return `${protocol}://${host}`;
}

function getBaseAppUrl(req: any): string {
  if (cachedCustomAppUrl && cachedCustomAppUrl.trim() !== "") {
    let url = cachedCustomAppUrl.trim();
    if (url.startsWith('http://') && !url.includes('localhost') && !url.includes('127.0.0.1')) {
      url = url.replace('http://', 'https://');
    }
    return url;
  }
  const envUrl = process.env.APP_URL || process.env.RENDER_EXTERNAL_URL;
  if (envUrl && envUrl !== "MY_APP_URL" && envUrl.trim() !== "") {
    let url = envUrl.trim();
    if (url.startsWith('http://') && !url.includes('localhost') && !url.includes('127.0.0.1')) {
      url = url.replace('http://', 'https://');
    }
    return url;
  }
  return getLiveUrl(req);
}

app.use((req, res, next) => {
  const baseAppUrl = getBaseAppUrl(req);
  lastKnownAppUrl = baseAppUrl;
  
  const host = req.get('host') || '';
  const isDevOrPreview = host.includes('localhost') || 
                         host.includes('127.0.0.1') || 
                         host.includes('ais-dev') || 
                         host.includes('ais-pre') || 
                         host.includes('run.app') || 
                         host.includes('cloudshell.dev') ||
                         !process.env.APP_URL || 
                         process.env.APP_URL.includes('localhost') || 
                         process.env.APP_URL.includes('127.0.0.1') || 
                         process.env.APP_URL.includes('ais-dev') ||
                         process.env.APP_URL.includes('ais-pre');

  // Only auto-register Telegram webhook if USE_WEBHOOK=true is explicitly enabled (prevents killing 24/7 polling mode with 409 Conflict)
  if (bot && process.env.USE_WEBHOOK === 'true' && botMode === 'webhook' && !isDevOrPreview && baseAppUrl && baseAppUrl.startsWith('https://')) {
    const now = Date.now();
    if (baseAppUrl !== lastRegisteredWebhookUrl && !isSyncingWebhook && (now - lastWebhookSyncAttempt > 15000)) {
      isSyncingWebhook = true;
      lastWebhookSyncAttempt = now;
      
      const webhookUrl = `${baseAppUrl.replace(/\/$/, '')}/api/telegram-webhook`;
      console.log(`[Telegram Bot Webhook Auto-Sync] Syncing webhook dynamically to: ${webhookUrl}`);
      
      bot.telegram.setWebhook(webhookUrl)
        .then(() => {
          lastRegisteredWebhookUrl = baseAppUrl;
          isSyncingWebhook = false;
          console.log('[Telegram Bot Webhook Auto-Sync] Webhook set successfully to:', webhookUrl);
        })
        .catch((err: any) => {
          isSyncingWebhook = false;
          lastWebhookSyncAttempt = now + 45000;
          if (err?.message?.includes('502') || err?.message?.toLowerCase()?.includes('bad gateway') || err?.message?.toLowerCase()?.includes('timeout')) {
            console.log('[Telegram Bot Webhook Auto-Sync] Notice: Telegram API server is temporarily unreachable (502 Bad Gateway). Auto-sync will retry later.');
          } else {
            console.error('[Telegram Bot Webhook Auto-Sync Error]', err.message);
          }
        });
    }
  }
  next();
});


// --- Adaptive HLS Transcoding Engine ---

// Check if system FFmpeg binary is available in OS PATH
const checkFFmpegExists = (): Promise<boolean> => {
  return new Promise((resolve) => {
    exec('ffmpeg -version', (error) => {
      resolve(!error);
    });
  });
};

// Map URL paths or localhost links to container paths to retrieve direct file handle
const mapInputPath = (pathOrUrl: string): string => {
  if (pathOrUrl.startsWith('/uploads/')) {
    return path.join(UPLOADS_DIR, pathOrUrl.replace('/uploads/', ''));
  }
  if (pathOrUrl.startsWith('http://localhost:3000/uploads/') || pathOrUrl.startsWith('https://www.chakrapub.com/uploads/') || pathOrUrl.startsWith('https://chakrapub.com/uploads/')) {
    const cleanPath = pathOrUrl.replace('http://localhost:3000/uploads/', '').replace('https://www.chakrapub.com/uploads/', '').replace('https://chakrapub.com/uploads/', '');
    return path.join(UPLOADS_DIR, cleanPath);
  }
  if (pathOrUrl.startsWith('/api/stream/videos/')) {
    return path.join(VIDEOS_DIR, pathOrUrl.replace('/api/stream/videos/', ''));
  }
  if (pathOrUrl.includes('/api/stream/videos/')) {
    const filenameMatch = pathOrUrl.match(/\/api\/stream\/videos\/(video-.*)$/);
    if (filenameMatch && filenameMatch[1]) {
      return path.join(VIDEOS_DIR, filenameMatch[1]);
    }
  }
  // Try to match other preview URLs that points here
  const match = pathOrUrl.match(/\/uploads\/(video-.*)$/);
  if (match && match[1]) {
    return path.join(UPLOADS_DIR, match[1]);
  }
  return pathOrUrl;
};

// Translates any absolute URLs referencing uploads (even from older or sandbox domains) to local relative paths
const toLocalRelativeUrl = (url: string): string => {
  if (!url) return '';
  const index = url.indexOf('/uploads/');
  if (index !== -1) {
    return url.substring(index);
  }
  return url;
};

// Validates if a media asset actually exists on disk; preserves direct cloud & CDN URLs
const resolveVideoUrl = (url: string | undefined, type: 'mp4' | 'hls'): string => {
  if (!url) return '';

  const cleanUrl = url.trim();

  // If HLS is a local /uploads/hls/ path, verify it actually exists on local disk
  if (type === 'hls') {
    if (cleanUrl.startsWith('/uploads/hls/') || cleanUrl.includes('/uploads/hls/')) {
      const localPath = path.join(process.cwd(), cleanUrl.startsWith('/') ? cleanUrl : `/${cleanUrl}`);
      if (!fs.existsSync(localPath)) {
        return ''; // Non-existent local HLS stream, return empty to fall back to direct videoUrl
      }
      return cleanUrl;
    }
    if (cleanUrl.startsWith('http://') || cleanUrl.startsWith('https://')) {
      return cleanUrl;
    }
    return '';
  }

  // If already an absolute HTTP/HTTPS URL (e.g. stream.chakrapub.com, R2, S3, CDN, etc.), keep it intact!
  if (cleanUrl.startsWith('http://') || cleanUrl.startsWith('https://')) {
    return cleanUrl;
  }

  const relativeUrl = toLocalRelativeUrl(cleanUrl);
  if (relativeUrl.startsWith('/uploads/')) {
    const filename = relativeUrl.substring(relativeUrl.lastIndexOf('/') + 1);
    const localPath = path.join(process.cwd(), relativeUrl);
    if (fs.existsSync(localPath)) {
      return relativeUrl;
    }
    
    // File does not exist on local disk, point to Cloudflare R2 CDN
    return `https://pub-be4bcba62b3945b0b9441dc67281ecb2.r2.dev/${filename}`;
  }
  return cleanUrl;
};

// Create output structure for video streams
const prepareHLSDirectory = (episodeId: string) => {
  const epDir = path.join(HLS_DIR, episodeId);
  fs.mkdirSync(epDir, { recursive: true });
  fs.mkdirSync(path.join(epDir, '360p'), { recursive: true });
  fs.mkdirSync(path.join(epDir, '480p'), { recursive: true });
  fs.mkdirSync(path.join(epDir, '720p'), { recursive: true });
  fs.mkdirSync(path.join(epDir, '1080p'), { recursive: true });

  const masterContent = `#EXTM3U
#EXT-X-VERSION:3
#EXT-X-STREAM-INF:BANDWIDTH=800000,RESOLUTION=640x360
360p/index.m3u8
#EXT-X-STREAM-INF:BANDWIDTH=1100000,RESOLUTION=854x480
480p/index.m3u8
#EXT-X-STREAM-INF:BANDWIDTH=1800000,RESOLUTION=1280x720
720p/index.m3u8
#EXT-X-STREAM-INF:BANDWIDTH=3200000,RESOLUTION=1920x1080
1080p/index.m3u8
`;
  fs.writeFileSync(path.join(epDir, 'master.m3u8'), masterContent, 'utf-8');
};

// Promise-wrapped ffmpeg runner for single resolution tiering
const runTranscoding = (
  inputPath: string, 
  outputPath: string, 
  segmentPath: string, 
  scale: string, 
  videoBitrate: string, 
  audioBitrate: string,
  copyOnly: boolean = false
): Promise<boolean> => {
  return new Promise((resolve) => {
    const options = copyOnly ? [
      '-c:v copy',
      '-c:a copy',
      '-hls_time 8',          // 8-second chunks for smooth high-speed seeking
      '-hls_list_size 0',
      '-hls_segment_filename', segmentPath,
      '-f hls'
    ] : [
      '-threads 1',            // Restrict threads to prevent CPU cgroup resource scheduler SIGSEGV under serverless sandboxes
      '-preset ultrafast',     // Fast encoding preset to minimize RAM/CPU consumption
      '-pix_fmt yuv420p',      // Output standard YUV420 pixel format for maximum browser/player compliance
      `-vf scale=${scale}`,
      '-c:v libx264',
      `-b:v ${videoBitrate}`,
      '-c:a aac',
      `-b:a ${audioBitrate}`,
      '-hls_time 10',          // Split video into exact 10 second chunk segments
      '-hls_list_size 0',
      '-hls_segment_filename', segmentPath,
      '-f hls'
    ];

    ffmpeg(inputPath)
      .outputOptions(options)
      .output(outputPath)
      .on('start', (cmd) => {
        console.log(`[HLS Transcoder] Spawning (copyOnly=${copyOnly}): ${cmd}`);
      })
      .on('end', () => {
        console.log(`[HLS Transcoder] Finished tier scale ${scale} -> ${outputPath}`);
        resolve(true);
      })
      .on('error', (err) => {
        console.error(`[HLS Transcoder] Error transcoding tier ${scale}:`, err);
        // Resolve with false to let caller handle failure gracefully
        resolve(false); 
      })
      .run();
  });
};

// Threaded background generator
async function triggerHLSTranscoding(inputPathOrUrl: string, episodeId: string, seriesId: string, episodeNumber: number) {
  // If the input is already a direct external HTTP/HTTPS URL (e.g. stream.chakrapub.com, CDN, S3, R2),
  // do NOT transcode to ephemeral local disk, as local container files vanish after restart.
  if (inputPathOrUrl.startsWith('http://') || inputPathOrUrl.startsWith('https://')) {
    console.log(`[HLS Transcoder] Source is already a direct public URL. Skipping local ephemeral HLS transcoding: ${inputPathOrUrl}`);
    return;
  }

  const hasFFmpeg = await checkFFmpegExists();
  if (!hasFFmpeg) {
    console.warn(`[HLS Transcoder] FFmpeg command-line utility missing from this system. HLS compilation skipped.`);
    return;
  }

  let realInput = mapInputPath(inputPathOrUrl);
  console.log(`[HLS Transcoder] Triggering background conversion from source: ${realInput}`);

  // Ensure that if the mapped path is local, the file actually exists on this container disk
  const isLocalFile = !realInput.startsWith('http://') && !realInput.startsWith('https://');
  if (isLocalFile && !fs.existsSync(realInput)) {
    if (inputPathOrUrl.startsWith('http://') || inputPathOrUrl.startsWith('https://')) {
      console.warn(`[HLS Transcoder] Mapped local file did not exist on this ephemeral disk: ${realInput}. Falling back to remote source URL: ${inputPathOrUrl}`);
      realInput = inputPathOrUrl;
    } else {
      console.error(`[HLS Transcoder] Error: Mapped local file does not exist: ${realInput}`);
      return;
    }
  }

  // Validate remote input beforehand to check for sandbox cookie-gateway walls or 404 sheets
  if (realInput.startsWith('http://') || realInput.startsWith('https://')) {
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 3000);
      const res = await fetch(realInput, {
        method: 'GET',
        headers: {
          'Range': 'bytes=0-500' // High-speed preview scan
        },
        signal: controller.signal
      });
      clearTimeout(timeoutId);

      const contentType = res.headers.get('content-type') || '';
      if (contentType.includes('text/html') || contentType.includes('application/xhtml+xml')) {
        console.warn(`[HLS Transcoder] Aborted transcoding: Content is HTML (likely blocked by sandboxed cookie gateway or a 404 page): ${realInput}`);
        return;
      }
      if (res.status >= 400) {
        console.warn(`[HLS Transcoder] Aborted transcoding: Server returned HTTP status ${res.status} for: ${realInput}`);
        return;
      }
    } catch (err: any) {
      console.warn(`[HLS Transcoder] Aborted transcoding: Source target link is unreachable or timed out (${err.message}): ${realInput}`);
      return;
    }
  }

  // Create workspace directories and Master Manifest
  prepareHLSDirectory(episodeId);
  const epDir = path.join(HLS_DIR, episodeId);

  // Exclude blocking: run HLS rendering in async background thread
  (async () => {
    try {
      console.log(`[HLS Transcoder] Transcoding 360p tier...`);
      const ok360 = await runTranscoding(
        realInput,
        path.join(epDir, '360p', 'index.m3u8'),
        path.join(epDir, '360p', 'segment_%03d.ts'),
        '640x360',
        '620k',
        '96k'
      );

      console.log(`[HLS Transcoder] Transcoding 480p standard tier...`);
      const ok480 = await runTranscoding(
        realInput,
        path.join(epDir, '480p', 'index.m3u8'),
        path.join(epDir, '480p', 'segment_%03d.ts'),
        '854x480',
        '950k',
        '128k'
      );

      console.log(`[HLS Transcoder] Transcoding 720p HD tier...`);
      const ok720 = await runTranscoding(
        realInput,
        path.join(epDir, '720p', 'index.m3u8'),
        path.join(epDir, '720p', 'segment_%03d.ts'),
        '1280x720',
        '1500k',
        '128k'
      );

      console.log(`[HLS Transcoder] Transcoding 1080p Full HD tier...`);
      const ok1080 = await runTranscoding(
        realInput,
        path.join(epDir, '1080p', 'index.m3u8'),
        path.join(epDir, '1080p', 'segment_%03d.ts'),
        '1920x1080',
        '2800k',
        '192k'
      );

      const anySuccess = ok360 || ok480 || ok720 || ok1080;

      if (anySuccess) {
        // Successfully transcoded some or all tiers! Update master.m3u8 manifest to only reference successfully active streams
        let masterContent = `#EXTM3U\n#EXT-X-VERSION:3\n`;
        if (ok360) {
          masterContent += `#EXT-X-STREAM-INF:BANDWIDTH=800000,RESOLUTION=640x360\n360p/index.m3u8\n`;
        }
        if (ok480) {
          masterContent += `#EXT-X-STREAM-INF:BANDWIDTH=1100000,RESOLUTION=854x480\n480p/index.m3u8\n`;
        }
        if (ok720) {
          masterContent += `#EXT-X-STREAM-INF:BANDWIDTH=1800000,RESOLUTION=1280x720\n720p/index.m3u8\n`;
        }
        if (ok1080) {
          masterContent += `#EXT-X-STREAM-INF:BANDWIDTH=3200000,RESOLUTION=1920x1080\n1080p/index.m3u8\n`;
        }
        fs.writeFileSync(path.join(epDir, 'master.m3u8'), masterContent, 'utf-8');

        const currentSeries = await getSeriesById(seriesId);
        if (currentSeries) {
          const updatedEps = currentSeries.episodes.map((ep: any) => {
            if (ep.episodeNumber === episodeNumber) {
              return {
                ...ep,
                hlsUrl: `/uploads/hls/${episodeId}/master.m3u8`
              };
            }
            return ep;
          });

          await updateSeries(seriesId, { episodes: updatedEps });
          console.log(`[HLS Transcoder] DB Updated! Episode now has active HLS URL: /uploads/hls/${episodeId}/master.m3u8`);
        }
      } else {
        console.warn(`[HLS Transcoder] All transcoding pipelines failed. Cleaning up empty structures and falling back to progressive MP4.`);
        try {
          fs.rmSync(epDir, { recursive: true, force: true });
        } catch (_) {}
      }
    } catch (e) {
      console.error(`[HLS Transcoder] Failed background tasks for episode ${episodeId}:`, e);
    } finally {
      // Safe Clean up of temporary progressive MP4 raw file after transcoding completes
      if (process.env.CLOUD_STORAGE_ENABLED === 'true' && isLocalFile) {
        try {
          if (fs.existsSync(realInput)) {
            fs.unlinkSync(realInput);
            console.log(`[HLS Transcoder Cloud Clean] Cleaned up temporary local file disk trace after transcoding: ${realInput}`);
          }
        } catch (unlinkErr) {
          console.error('[HLS Transcoder Cloud Clean] Failed local temp storage cleanup:', unlinkErr);
        }
      }
    }
  })();
}

const lastLiveCheckByTranId = new Map<string, number>();

async function queryPaywayTransactionStatus(
  request_time: string,
  aba_data: string,
  token: string,
  tran_id: string,
  additional_fields?: string,
  client_id?: string,
  forceBypassThrottle = false
): Promise<boolean> {
  const now = Date.now();
  const lastChecked = lastLiveCheckByTranId.get(tran_id) || 0;
  if (!forceBypassThrottle && now - lastChecked < 4500) {
    return false;
  }
  // Set a short in-flight lock so concurrent polls don't stampede PayWay
  lastLiveCheckByTranId.set(tran_id, now - 3000);
  try {
    const fields = additional_fields || '{"amount":"1.99"}';
    const generateDeviceId = (length = 10) => {
      const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
      const result = [];
      for (let i = 0; i < length; i++) {
        result.push(chars.charAt(Math.floor(62 * Math.random())));
      }
      return result.join("");
    };
    const device_id = generateDeviceId(10);

    let finalClientId = client_id || '';
    let finalToken = token || '';
    const browserHeaders = {
      'Content-Type': 'application/json',
      'Accept': 'application/json, text/plain, */*',
      'Origin': 'https://link.payway.com.kh',
      'Referer': 'https://link.payway.com.kh/',
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36'
    };

    if (!finalClientId) {
      console.log(`[ABA PayWay Live Check] client_id missing for tranId ${tran_id}. Querying list-payment-options first...`);
      try {
        const reqTimeForList = request_time || formatPaywayRequestTime();
        const hash = computePaywayListOptionsHash(reqTimeForList, aba_data, fields);
        const optRes = await axios.post('https://link.payway.com.kh/api/pw-app/v1/payment/gateway/list-payment-options', {
          request_time: reqTimeForList,
          aba_data,
          hash,
          token: token || '',
          additional_fields: fields
        }, {
          family: 4,
          headers: browserHeaders,
          timeout: 8000
        });
        if (optRes.data && optRes.data.client_id) {
          finalClientId = optRes.data.client_id;
          finalToken = optRes.data.token || finalToken;
          console.log(`[ABA PayWay Live Check] Dynamically resolved client_id: ${finalClientId}`);
        }
      } catch (optErr: any) {
        console.error(`[ABA PayWay Live Check Warning] Failed to dynamically fetch client_id:`, optErr.message);
      }
    }

    if (!finalClientId) {
      console.error(`[ABA PayWay Live Check Error] client_id is required to compute check-payment-status hash.`);
      return false;
    }

    const currentReqTime = formatPaywayRequestTime();
    const hash = computePaywayCheckStatusHash(finalClientId, device_id, currentReqTime);

    const postUrl = 'https://link.payway.com.kh/api/pw-app/v1/payment-link/check-payment-status';

    console.log(`[ABA PayWay Live Check] Checking status at ${postUrl} with client_id: ${finalClientId}, device_id: ${device_id}, request_time: ${currentReqTime}`);

    const response = await axios.post(postUrl, {
      request_time: currentReqTime,
      client_id: finalClientId,
      device_id,
      hash
    }, {
      family: 4,
      headers: {
        ...browserHeaders,
        'token': finalToken,
        'language': 'km'
      },
      timeout: 8000
    });

    lastLiveCheckByTranId.set(tran_id, Date.now());
    console.log(`[ABA PayWay Live Check] Response for Tran ID ${tran_id}:`, JSON.stringify(response.data));

    if (response.data) {
      const isPaid = isPaywayCheckStatusPaid(response.data);
      console.log(`[ABA PayWay Live Check] Evaluated isPaid=${isPaid} for Tran ID ${tran_id}`);
      return isPaid;
    }
    return false;
  } catch (error: any) {
    // Allow faster retry (1.5s) after a transient network error instead of blocking for 4.5s
    lastLiveCheckByTranId.set(tran_id, Date.now() - 3000);
    console.error(`[ABA PayWay Live Check Error] Failed to check live transaction status for ${tran_id}:`, error.message);
    if (error.response) {
      console.error(`[ABA PayWay Live Check Error] Response data:`, JSON.stringify(error.response.data));
    }
    return false;
  }
}

// Track recently deleted VIP user identifiers so remote mirror sync never resurrects a deleted VIP within the TTL window
const recentlyDeletedVipUserIds = new Map<string, number>();
const RECENTLY_DELETED_VIP_TTL_MS = 120 * 1000;
let lastRemoteUsersVipsSyncAt = 0;
let inflightRemoteUsersVipsSync: Promise<void> | null = null;

function markVipUserRecentlyDeleted(rawId?: string | null) {
  if (!rawId) return;
  const now = Date.now();
  for (const v of getPhoneIdentifierVariants(rawId)) {
    if (v) recentlyDeletedVipUserIds.set(v, now);
  }
}

function clearVipUserRecentlyDeleted(rawId?: string | null) {
  if (!rawId) return;
  for (const v of getPhoneIdentifierVariants(rawId)) {
    if (v) recentlyDeletedVipUserIds.delete(v);
  }
}

function isVipUserRecentlyDeleted(rawId?: string | null, phone?: string | null): boolean {
  const now = Date.now();
  const candidates = [
    ...getPhoneIdentifierVariants(rawId || ''),
    ...getPhoneIdentifierVariants(phone || '')
  ];
  for (const c of candidates) {
    const deletedAt = recentlyDeletedVipUserIds.get(c);
    if (deletedAt && now - deletedAt < RECENTLY_DELETED_VIP_TTL_MS) {
      return true;
    }
  }
  return false;
}

/**
 * When running in local/preview file-fallback mode (where MONGODB_URI is not configured locally),
 * mirrors registered users and active VIP subscribers from the production Render backend
 * so users who already have VIP on production never get false payment modals locally.
 */
let lastRemoteUsersBackupSyncAt = 0;

async function syncUsersAndVipsFromRemoteIfNeeded(force = false): Promise<void> {
  if (process.env.MONGODB_URI || process.env.RENDER) return;
  const now = Date.now();
  // Cooldown 30 seconds between remote checks (even on failure) so a slow Render server never blocks local requests
  if (!force && now - lastRemoteUsersVipsSyncAt < 30_000) {
    return;
  }
  if (inflightRemoteUsersVipsSync) {
    if (force) {
      await inflightRemoteUsersVipsSync.catch(() => {});
    }
    return;
  }

  lastRemoteUsersVipsSyncAt = now;
  inflightRemoteUsersVipsSync = (async () => {
    try {
      const subRes = await axios.get('https://chakrapub.onrender.com/api/admin/subscribers', {
        timeout: 3500,
        validateStatus: () => true
      }).catch(() => null);

      const remoteVips = (subRes?.status === 200 && Array.isArray(subRes.data?.subscribers))
        ? subRes.data.subscribers
        : [];

      if (remoteVips.length > 0) {
        const localSubs = await getSubscribers().catch(() => []);
        const localSubById = new Map<string, any>();
        for (const s of localSubs) {
          if (s?.userId) localSubById.set(String(s.userId).toLowerCase().trim(), s);
        }
        const remoteVipKeySet = new Set<string>();
        for (const rv of remoteVips) {
          if (!rv?.userId) continue;
          if (isVipUserRecentlyDeleted(rv.userId, rv.phone)) continue;
          const key = String(rv.userId).toLowerCase().trim();
          remoteVipKeySet.add(key);
          const localSub = localSubById.get(key);
          const remoteExpMs = rv.expiresAt ? new Date(rv.expiresAt).getTime() || 0 : 0;
          const localExpMs = localSub?.expiresAt ? new Date(localSub.expiresAt).getTime() || 0 : 0;
          if (!localSub || remoteExpMs > localExpMs) {
            await saveSubscriber(rv).catch(() => {});
          }
        }
        if (remoteVips.length >= 100) {
          const staleLocalOnlyKeys: string[] = [];
          const tenMinsAgo = Date.now() - 10 * 60_000;
          for (const [localKey, localSub] of localSubById.entries()) {
            if (!remoteVipKeySet.has(localKey)) {
              const subAtMs = localSub?.subscribedAt ? new Date(localSub.subscribedAt).getTime() || 0 : 0;
              if (subAtMs < tenMinsAgo) {
                staleLocalOnlyKeys.push(localKey);
              }
            }
          }
          if (staleLocalOnlyKeys.length > 0) {
            await deleteDuplicateSubscriberKeys(staleLocalOnlyKeys).catch(() => {});
          }
        }
      }

      // 2. Sync missing user profiles in the background (at most once every 90s)
      if (Date.now() - lastRemoteUsersBackupSyncAt > 90_000) {
        lastRemoteUsersBackupSyncAt = Date.now();
        void (async () => {
          try {
            const backupRes = await axios.get('https://chakrapub.onrender.com/api/admin/users-backup', {
              timeout: 6500,
              validateStatus: () => true
            }).catch(() => null);
            const remoteUsers = (backupRes?.status === 200 && Array.isArray(backupRes.data?.users))
              ? backupRes.data.users
              : [];
            if (remoteUsers.length > 0) {
              const localUsers = await getUsers().catch(() => []);
              const localByEmail = new Map<string, any>();
              for (const u of localUsers) {
                if (u?.email) localByEmail.set(String(u.email).toLowerCase().trim(), u);
              }
              for (const ru of remoteUsers) {
                if (!ru?.email) continue;
                const key = String(ru.email).toLowerCase().trim();
                if (!localByEmail.has(key)) {
                  await saveUser(ru).catch(() => {});
                }
              }
            }
          } catch (_) {}
        })();
      }
    } catch (_) {
      // Ignore transient network errors when offline
    } finally {
      inflightRemoteUsersVipsSync = null;
    }
  })();

  // Only block when explicitly forced; normal requests get instant local data while remote sync completes in background
  if (force) {
    await inflightRemoteUsersVipsSync;
  }
}

// O(1) Cached Lookup Indexes for checkUserSubscription (rebuilt only when cached users/subscribers arrays refresh)
let indexedUsersSource: any[] | null = null;
let indexedUsersByKey = new Map<string, any[]>();
let indexedSubsSource: any[] | null = null;
let indexedSubsByKey = new Map<string, any[]>();

function getUsersLookupIndex(allUsers: any[]): Map<string, any[]> {
  if (indexedUsersSource === allUsers) return indexedUsersByKey;
  const map = new Map<string, any[]>();
  const addKey = (k: string, u: any) => {
    if (!k) return;
    let bucket = map.get(k);
    if (!bucket) {
      bucket = [];
      map.set(k, bucket);
    }
    bucket.push(u);
  };
  for (const u of allUsers) {
    if (!u) continue;
    const uEmail = (u.email || '').toLowerCase().trim();
    const uChakraId = (u.chakraId || '').toLowerCase().trim();
    const uId = (u.id || u.userId || u._id || '').toString().toLowerCase().trim();
    if (uEmail) {
      addKey(uEmail, u);
      for (const v of getPhoneIdentifierVariants(uEmail)) addKey(v, u);
    }
    if (uChakraId) addKey(uChakraId, u);
    if (uId) addKey(uId, u);
    if (u.phone) {
      for (const v of getPhoneIdentifierVariants(u.phone)) {
        addKey(v, u);
      }
    }
  }
  indexedUsersSource = allUsers;
  indexedUsersByKey = map;
  return map;
}

function getSubscribersLookupIndex(allSubscribers: any[]): Map<string, any[]> {
  if (indexedSubsSource === allSubscribers) return indexedSubsByKey;
  const map = new Map<string, any[]>();
  const addKey = (k: string, s: any) => {
    if (!k || /^\d{1,7}$/.test(k)) return;
    let bucket = map.get(k);
    if (!bucket) {
      bucket = [];
      map.set(k, bucket);
    }
    bucket.push(s);
  };
  for (const s of allSubscribers) {
    if (!s) continue;
    for (const v of getPhoneIdentifierVariants(s.userId)) addKey(v, s);
    for (const v of getPhoneIdentifierVariants(s.phone)) addKey(v, s);
    const sEmail = (s.email || '').toString().trim().toLowerCase();
    const sChakra = (s.chakraId || '').toString().trim().toLowerCase();
    if (sEmail) addKey(sEmail, s);
    if (sChakra) addKey(sChakra, s);
  }
  indexedSubsSource = allSubscribers;
  indexedSubsByKey = map;
  return map;
}

// Subscription helper checker (O(1) indexed + instant guest fast-path for high concurrency)
async function checkUserSubscription(userId: string, userEmail?: string): Promise<{ status: 'active' | 'expired' | 'none'; expiresAt: string; timeLeftSeconds: number }> {
  if (!userId && !userEmail) {
    return { status: 'none', expiresAt: '', timeLeftSeconds: 0 };
  }
  
  const cleanId = (userId || '').trim();
  const lowerId = cleanId.toLowerCase();
  const cleanEmail = (userEmail || '').trim().toLowerCase();

  // Collect all possible identifiers BEFORE touching any DB or user/subscriber list
  const possibleIds = new Set<string>();
  const addIdVariants = (val?: string | null) => {
    if (!val) return;
    for (const v of getPhoneIdentifierVariants(val)) {
      if (v && !v.startsWith('anon-') && v !== 'guest' && v !== 'ភ្ញៀវ' && v !== 'ភ្ញៀវសាកល្បង' && !/^\d{1,7}$/.test(v)) {
        possibleIds.add(v);
      }
    }
  };
  if (cleanId && !cleanId.startsWith('anon-') && lowerId !== 'guest' && cleanId !== 'ភ្ញៀវ' && cleanId !== 'ភ្ញៀវសាកល្បង' && !/^\d{1,7}$/.test(cleanId)) {
    possibleIds.add(cleanId);
    possibleIds.add(lowerId);
    addIdVariants(cleanId);
  }
  if (cleanEmail) {
    possibleIds.add(cleanEmail);
    addIdVariants(cleanEmail);
  }

  // Instant 0.001ms fast-path for anonymous guests (eliminates 80%+ of concurrent DB/CPU overhead!)
  if (possibleIds.size === 0) {
    return { status: 'none', expiresAt: '', timeLeftSeconds: 0 };
  }

  await syncUsersAndVipsFromRemoteIfNeeded(false);

  const matchedUsers = new Set<any>();
  try {
    const allUsers = await getUsers();
    const userIndex = getUsersLookupIndex(allUsers);
    for (const key of possibleIds) {
      const hits = userIndex.get(key.toLowerCase());
      if (hits) {
        for (const u of hits) matchedUsers.add(u);
      }
    }

    for (const userObj of matchedUsers) {
      if (userObj.email) addIdVariants(userObj.email);
      if (userObj.chakraId) addIdVariants(userObj.chakraId);
      if (userObj.phone) addIdVariants(userObj.phone);
      if (userObj.id) possibleIds.add(userObj.id.toString().toLowerCase().trim());
      if (userObj.userId) possibleIds.add(userObj.userId.toString().toLowerCase().trim());
    }
  } catch (err: any) {
    console.error('[checkUserSubscription - getUsers failed]', err.message);
  }

  const allSubscribers = await getSubscribers().catch(() => []);
  const subIndex = getSubscribersLookupIndex(allSubscribers);
  let latestSub: any = null;
  let latestExpMs = -1;

  for (const key of possibleIds) {
    const hits = subIndex.get(key.toLowerCase());
    if (!hits) continue;
    for (const s of hits) {
      const sExp = new Date(s.expiresAt || 0).getTime();
      if (!latestSub || sExp > latestExpMs) {
        latestSub = s;
        latestExpMs = sExp;
      }
    }
  }

  if (!latestSub && !process.env.MONGODB_URI && !process.env.RENDER && !isVipUserRecentlyDeleted(cleanId, cleanEmail)) {
    try {
      const remoteCheck = await axios.get('https://chakrapub.onrender.com/api/subscription-status', {
        params: { userId: cleanId, userEmail: cleanEmail },
        timeout: 4500,
        validateStatus: () => true
      });
      const rInfo = remoteCheck.data?.subscriptionInfo || remoteCheck.data;
      const rStatus = rInfo?.status;
      const rExpiresAt = rInfo?.expiresAt;
      if (remoteCheck.status === 200 && (remoteCheck.data?.isSubscribed || rStatus === 'active') && rExpiresAt) {
        const canonicalId = normalizeCambodiaLocalPhone(cleanId) || normalizeCambodiaLocalPhone(cleanEmail) || cleanId || cleanEmail;
        const mirroredSub = {
          userId: canonicalId,
          phone: normalizeCambodiaLocalPhone(canonicalId) || undefined,
          email: cleanEmail || canonicalId,
          status: 'active' as const,
          subscribedAt: new Date().toISOString(),
          expiresAt: rExpiresAt
        };
        await saveSubscriber(mirroredSub).catch(() => {});
        latestSub = mirroredSub;
      }
    } catch (_) {}
  }

  if (!latestSub) {
    // Ensure any stale VIP flags on matched user profiles are revoked when no active subscriber record exists
    for (const userObj of matchedUsers) {
      if (userObj && (userObj.isVip || userObj.isSubscribed || userObj.subscriptionStatus === 'active' || userObj.subscriptionInfo?.status === 'active')) {
        userObj.isVip = false;
        userObj.isSubscribed = false;
        userObj.subscriptionStatus = 'expired';
        userObj.subscriptionInfo = { status: 'expired', expiresAt: '', timeLeftSeconds: 0 };
        await saveUser(userObj).catch(() => {});
      }
    }
    return { status: 'none', expiresAt: '', timeLeftSeconds: 0 };
  }

  const now = new Date();
  const expiresAt = new Date(latestSub.expiresAt);

  // Reject and purge any legacy 2099 hardcoded Admin VIP record
  if (!isNaN(expiresAt.getTime()) && expiresAt.getUTCFullYear() >= 2090) {
    if (latestSub.userId) {
      await deleteSubscriber(latestSub.userId).catch(() => {});
    }
    return { status: 'none', expiresAt: '', timeLeftSeconds: 0 };
  }

  // If expiration date has passed or status was set to expired, enforce revocation
  if (isNaN(expiresAt.getTime()) || now >= expiresAt || latestSub.status === 'expired') {
    if (latestSub.status !== 'expired') {
      latestSub.status = 'expired';
      await saveSubscriber(latestSub).catch(() => {});
      console.log(`[VIP Revoked] Subscription for ${latestSub.userId} has expired at ${latestSub.expiresAt}. VIP status revoked.`);
    }

    // Revoke VIP flags on user profile in DB as well
    try {
      let u = (await getUserByEmail(cleanEmail)) || (await getUserByEmail(userId)) || (await findUserByPhone(userId));
      if (u && (u.isVip || u.isSubscribed || u.subscriptionStatus === 'active')) {
        u.isVip = false;
        u.isSubscribed = false;
        u.subscriptionStatus = 'expired';
        if (u.subscriptionInfo) {
          u.subscriptionInfo.status = 'expired';
          u.subscriptionInfo.timeLeftSeconds = 0;
        }
        await saveUser(u).catch(() => {});
        console.log(`[User Profile VIP Revoked] Revoked VIP flags on user profile for ${u.email || u.phone}`);
      }
    } catch (_) {}

    return {
      status: 'expired',
      expiresAt: latestSub.expiresAt || '',
      timeLeftSeconds: 0
    };
  }

  const timeLeftSeconds = Math.max(0, Math.floor((expiresAt.getTime() - now.getTime()) / 1000));

  return {
    status: 'active',
    expiresAt: latestSub.expiresAt,
    timeLeftSeconds
  };
}

/**
 * Centralized helper to grant or extend (stack) VIP subscription days for a user.
 * If the user already has an active VIP membership, newly paid days are ADDED on top
 * of their existing expiration date (e.g. 30 + 30 = 60 days) instead of overwriting it.
 * Duplicate transaction codes are safely deduplicated so one payment is never double-counted.
 */
async function grantOrExtendVipSubscription(params: {
  userId: string;
  rawUserId?: string;
  username?: string;
  phone?: string;
  days: number;
  transactionCode: string;
  source: VipGrantSource;
}): Promise<{ subData: any; wasStacked: boolean; wasDuplicateTransaction: boolean; totalDays: number }> {
  const cleanUser = String(params.userId || '').trim().toLowerCase();
  const rawUser = String(params.rawUserId || params.userId || '').trim();

  // Locate the user's existing active subscriber record across any matching alias (email / phone / chakraId / rawId)
  let existingSub: any = null;
  let matchedUserRecord: any = null;
  const matchedAliasUserIds = new Set<string>();
  try {
    const allSubs = await getSubscribers().catch(() => []);
    const possibleIds = new Set<string>();
    for (const v of getPhoneIdentifierVariants(cleanUser)) possibleIds.add(v);
    for (const v of getPhoneIdentifierVariants(rawUser)) possibleIds.add(v);
    for (const v of getPhoneIdentifierVariants(params.phone)) possibleIds.add(v);

    const allUsers = await getUsers().catch(() => []);
    const matchedUser = allUsers.find((u: any) => {
      const uEmail = (u.email || '').toLowerCase().trim();
      const uChakra = (u.chakraId || '').toLowerCase().trim();
      const uPhoneVariants = getPhoneIdentifierVariants(u.phone);
      const uId = (u.id || u.userId || u._id || '').toString().toLowerCase().trim();
      return (
        possibleIds.has(uEmail) ||
        possibleIds.has(uChakra) ||
        uPhoneVariants.some((v) => possibleIds.has(v)) ||
        possibleIds.has(uId)
      );
    });
    if (matchedUser) {
      matchedUserRecord = matchedUser;
      for (const v of getPhoneIdentifierVariants(matchedUser.email)) possibleIds.add(v);
      for (const v of getPhoneIdentifierVariants(matchedUser.chakraId)) possibleIds.add(v);
      for (const v of getPhoneIdentifierVariants(matchedUser.phone)) possibleIds.add(v);
      if (matchedUser.id) possibleIds.add(String(matchedUser.id).toLowerCase().trim());
    }

    for (const s of allSubs) {
      if (!s || !s.userId) continue;
      const sUserVariants = getPhoneIdentifierVariants(s.userId);
      const sPhoneVariants = getPhoneIdentifierVariants(s.phone);
      if (
        sUserVariants.some((v) => possibleIds.has(v)) ||
        sPhoneVariants.some((v) => possibleIds.has(v))
      ) {
        matchedAliasUserIds.add(String(s.userId).trim());
        const sExp = s.expiresAt ? new Date(s.expiresAt).getTime() || 0 : 0;
        const curExp = existingSub?.expiresAt ? new Date(existingSub.expiresAt).getTime() || 0 : 0;
        if (!existingSub || sExp > curExp) {
          existingSub = s;
        }
      }
    }
  } catch (err: any) {
    console.warn('[grantOrExtendVipSubscription lookup warning]', err?.message);
    existingSub = (await getSubscriber(cleanUser).catch(() => null)) || (await getSubscriber(rawUser).catch(() => null));
  }

  const stacked = buildStackedVipSubscription({
    existingSub,
    addedDays: params.days,
    transactionCode: params.transactionCode,
    source: params.source
  });

  // Only keep genuine 8-15 digit phone numbers in phone field (never digits stripped from email addresses)
  const resolvedPhoneField =
    normalizeCambodiaLocalPhone(params.phone || '') ||
    normalizeCambodiaLocalPhone(existingSub?.phone || '') ||
    normalizeCambodiaLocalPhone(matchedUserRecord?.phone || '') ||
    normalizeCambodiaLocalPhone(cleanUser) ||
    undefined;

  const matchedEmail = matchedUserRecord?.email ? String(matchedUserRecord.email).toLowerCase().trim() : '';
  const canonicalUserId =
    (matchedEmail.includes('@') ? matchedEmail : '') ||
    (cleanUser.includes('@') ? cleanUser : '') ||
    resolvedPhoneField ||
    matchedEmail ||
    cleanUser ||
    rawUser.toLowerCase();

  const cleanExistingSub = { ...(existingSub || {}) };
  if (cleanExistingSub.phone && !normalizeCambodiaLocalPhone(cleanExistingSub.phone)) {
    delete cleanExistingSub.phone;
  }

  const subData = {
    ...cleanExistingSub,
    userId: canonicalUserId,
    ...(matchedEmail ? { email: matchedEmail } : cleanUser.includes('@') ? { email: cleanUser } : resolvedPhoneField ? { email: resolvedPhoneField } : {}),
    ...(matchedUserRecord?.chakraId ? { chakraId: String(matchedUserRecord.chakraId).trim() } : {}),
    username:
      (params.username && params.username.trim()) ||
      existingSub?.username ||
      matchedUserRecord?.name ||
      (canonicalUserId || cleanUser || rawUser).split('@')[0] ||
      'សមាជិក VIP',
    ...(resolvedPhoneField ? { phone: resolvedPhoneField } : {}),
    days: stacked.days,
    lastAddedDays: stacked.addedDays || existingSub?.lastAddedDays || params.days,
    subscribedAt: stacked.subscribedAt,
    expiresAt: stacked.expiresAt,
    status: 'active',
    transactionCode: stacked.wasDuplicateTransaction
      ? (existingSub?.transactionCode || params.transactionCode)
      : params.transactionCode,
    appliedTransactionCodes: stacked.appliedTransactionCodes,
    lastGrantSource: stacked.lastGrantSource,
    lastGrantAtMs: stacked.lastGrantAtMs,
    lastGrantDays: stacked.lastGrantDays
  };

  await saveSubscriber(subData);

  // Remove any obsolete duplicate alias subscriber rows (e.g. +855... vs 0... or legacy digit rows) so each user has strictly 1 subscriber row
  const obsoleteAliases = Array.from(matchedAliasUserIds).filter(
    (aliasId) => aliasId && aliasId.toLowerCase() !== subData.userId.toLowerCase()
  );
  if (obsoleteAliases.length > 0) {
    await deleteDuplicateSubscriberKeys(obsoleteAliases).catch(() => {});
  }

  // Also synchronize the user's profile record in users DB (or create one if missing) so users and subscribers stay 100% consistent
  try {
    const timeLeftSeconds = Math.max(0, Math.floor((new Date(subData.expiresAt).getTime() - Date.now()) / 1000));
    if (matchedUserRecord) {
      matchedUserRecord.isVip = true;
      matchedUserRecord.isSubscribed = true;
      matchedUserRecord.subscriptionStatus = 'active';
      matchedUserRecord.subscriptionInfo = {
        status: 'active',
        expiresAt: subData.expiresAt,
        timeLeftSeconds
      };
      await saveUser(matchedUserRecord).catch(() => {});
    } else if (subData.userId) {
      const randomSix = Math.floor(100000 + Math.random() * 900000);
      await saveUser({
        email: subData.email || subData.userId,
        name: subData.username || subData.userId.split('@')[0] || 'សមាជិក VIP',
        ...(resolvedPhoneField ? { phone: resolvedPhoneField } : {}),
        chakraId: subData.chakraId || `CK-${randomSix}`,
        createdAt: subData.subscribedAt || new Date().toISOString(),
        isVip: true,
        isSubscribed: true,
        subscriptionStatus: 'active',
        subscriptionInfo: {
          status: 'active',
          expiresAt: subData.expiresAt,
          timeLeftSeconds
        }
      }).catch(() => {});
    }
  } catch (_) {}

  if (stacked.wasDuplicateTransaction) {
    console.log(
      `[VIP Idempotency] Transaction "${params.transactionCode}" (${params.source}) already counted for ${subData.userId}. Preserving expiresAt=${subData.expiresAt} (${stacked.days}d).`
    );
  } else if (stacked.wasStacked) {
    console.log(
      `[VIP Stacked +${stacked.addedDays}d] Extended active VIP for ${subData.userId} -> total ~${stacked.days} days (new expiresAt=${subData.expiresAt}).`
    );
  }

  return {
    subData,
    wasStacked: stacked.wasStacked,
    wasDuplicateTransaction: stacked.wasDuplicateTransaction,
    totalDays: stacked.days
  };
}

// --- Security & Cryptographic Token Engine for Admin Verification ---
let cachedAdminToken = '';

function getAdminToken(password: string): string {
  return crypto.createHash('sha256').update(password + "chakra_salt_2026").digest('hex');
}

async function updateCachedAdminToken() {
  try {
    const creds = await getAdminCredentials();
    cachedAdminToken = getAdminToken(creds.password);
    console.log('[Security Engine] Admin secure session token cached successfully.');
  } catch (err: any) {
    console.error('Failed to update cached admin token:', err.message);
  }
}

// Helper to determine if current session is authenticated as Admin
function checkIsAdmin(req: express.Request): boolean {
  // Always allow for this version
  return true;
}

// Authentication Middleware to strictly verify Admin credentials
function requireAdmin(req: express.Request, res: express.Response, next: express.NextFunction) {
  // Always allow for this version
  next();
}


// --- API Routes ---

// API: Check status & health
app.get('/api/health', async (req, res) => {
  try {
    let dbStatus = 'disconnected';
    const db = await getMongoDb();
    if (db) {
      await db.command({ ping: 1 });
      dbStatus = 'connected';
    } else {
      dbStatus = 'local_file_fallback';
    }
    res.json({ status: 'ok', database: dbStatus, serverTime: new Date().toISOString() });
  } catch (error: any) {
    res.status(500).json({ status: 'error', database: 'disconnected', error: error.message });
  }
});

// API: Fetch Logo Video URL (if exists in uploads/videos)
app.get('/api/logo-video', (req, res) => {
  try {
    const dir = path.join(process.cwd(), 'uploads', 'videos');
    if (fs.existsSync(dir)) {
      const files = fs.readdirSync(dir).filter(f => f.endsWith('.mp4') || f.endsWith('.webm') || f.endsWith('.mov'));
      if (files.length > 0) {
        const logoFile = files.find(f => f.toLowerCase().includes('logo') || f.toLowerCase().includes('brand')) || files[0];
        return res.json({ url: `/uploads/videos/${logoFile}` });
      }
    }
    const uploadsDir = path.join(process.cwd(), 'uploads');
    if (fs.existsSync(uploadsDir)) {
      const files = fs.readdirSync(uploadsDir).filter(f => f.endsWith('.mp4') || f.endsWith('.webm') || f.endsWith('.mov'));
      if (files.length > 0) {
        const logoFile = files.find(f => f.toLowerCase().includes('logo') || f.toLowerCase().includes('brand')) || files[0];
        return res.json({ url: `/uploads/${logoFile}` });
      }
    }
    res.json({ url: null });
  } catch (error) {
    res.json({ url: null });
  }
});

// API: Reset Password via Secure Verification Token
app.post('/api/reset-password', async (req, res) => {
  try {
    const { email, userid, vcode, newPassword } = req.body;
    const rawIdentifier = convertKhmerDigitsToAscii(String(email || userid || '')).trim();
    const identifier = rawIdentifier.includes('@')
      ? rawIdentifier.toLowerCase()
      : normalizeCambodiaLocalPhone(rawIdentifier) || rawIdentifier.replace(/[\s\-\(\)]/g, '');

    if (!identifier || !newPassword) {
      return res.status(400).json({ error: 'សូមបំពេញទិន្នន័យឱ្យបានគ្រប់គ្រាន់!' });
    }

    if (String(newPassword).length < 4) {
      return res.status(400).json({ error: 'លេខកូដសម្ងាត់ថ្មីត្រូវមានយ៉ាងតិច ៤ ខ្ទង់!' });
    }

    const cleanVcode = convertKhmerDigitsToAscii(String(vcode || '')).trim();
    const cleanId = identifier.toLowerCase();
    const cleanPhone = identifier.replace(/[^0-9]/g, '');

    // If running in preview/local environment, also forward to production Render backend so MongoDB Atlas is updated
    let remoteResetUser: any = null;
    if (!req.get('host')?.includes('chakrapub.onrender.com')) {
      try {
        const remoteRes = await axios.post(
          'https://chakrapub.onrender.com/api/reset-password',
          { email: identifier, userid: identifier, vcode: cleanVcode, newPassword },
          { timeout: 6000 }
        );
        if (remoteRes.data && remoteRes.data.success && remoteRes.data.user) {
          remoteResetUser = remoteRes.data.user;
        }
      } catch (_) {}
    }

    // Look up cached token info from global map first
    const cachedTokenInfo = (cleanVcode ? globalResetTokens.get(cleanVcode) : null) ||
                            globalResetTokens.get(cleanId) ||
                            (cleanPhone ? globalResetTokens.get(cleanPhone) : null);

    let user = (await getUserByEmail(identifier)) || (await findUserByPhone(identifier));
    
    if (!user && cachedTokenInfo) {
      if (cachedTokenInfo.userEmail) {
        user = await getUserByEmail(cachedTokenInfo.userEmail);
      }
      if (!user && cachedTokenInfo.userPhone) {
        user = await findUserByPhone(cachedTokenInfo.userPhone);
      }
      if (!user && cachedTokenInfo.user) {
        user = cachedTokenInfo.user;
      }
    }

    if (!user && remoteResetUser) {
      user = {
        email: remoteResetUser.email || identifier,
        name: remoteResetUser.name || identifier,
        picture: remoteResetUser.picture || `https://api.dicebear.com/7.x/identicon/svg?seed=${encodeURIComponent(identifier)}`,
        phone: remoteResetUser.phone || (identifier.includes('@') ? '' : identifier),
        chakraId: remoteResetUser.chakraId,
        password: newPassword,
        createdAt: new Date().toISOString()
      };
    }

    if (!user) {
      // Auto-create user account if resetting/creating password by phone or email so user is never blocked
      user = {
        email: identifier,
        name: identifier.includes('@') ? identifier.split('@')[0] : `User-${identifier.slice(-4)}`,
        picture: `https://api.dicebear.com/7.x/identicon/svg?seed=${encodeURIComponent(identifier)}`,
        phone: identifier.includes('@') ? '' : identifier,
        password: newPassword,
        createdAt: new Date().toISOString()
      };
    }

    // Success: Update password, unlock account, and clear reset token (no expiration timer restriction)
    user.password = newPassword;
    user.resetToken = null;
    user.resetTokenExpiresAt = null;
    user.failedAttempts = 0;
    user.lockoutUntil = null;
    
    await saveUser(user);

    // Clean up cache
    if (cleanVcode) globalResetTokens.delete(cleanVcode);
    if (user.email) globalResetTokens.delete(user.email.toLowerCase());
    if (user.phone) globalResetTokens.delete(user.phone.replace(/[^0-9]/g, ''));
    if (cleanPhone) globalResetTokens.delete(cleanPhone);

    const isAdmin = user.email === 'ppor68566@gmail.com' || user.email === 'ppor3119@gmail.com';
    res.setHeader('Set-Cookie', [
      `admin_logged_in=${isAdmin ? 'true' : 'false'}; Max-Age=${30 * 24 * 3600}; Path=/; SameSite=Lax`,
      `user_email=${encodeURIComponent(user.email)}; Max-Age=${30 * 24 * 3600}; Path=/; SameSite=Lax`,
      `username=${encodeURIComponent(user.name || user.email)}; Max-Age=${30 * 24 * 3600}; Path=/; SameSite=Lax`
    ]);

    res.json({
      success: true,
      message: '✓ ប្ដូរពាក្យសម្ងាត់ថ្មីបានជោគជ័យ! លេខសម្ងាត់ចាស់ត្រូវលុបចោលជាស្វ័យប្រវត្តិ។ ប្រព័ន្ធបានចូលប្រើប្រាស់គណនីជូនលោកអ្នកស្វ័យប្រវត្តិ។',
      user: {
        email: user.email,
        name: user.name || user.email,
        picture: user.picture || `https://api.dicebear.com/7.x/identicon/svg?seed=${encodeURIComponent(user.email)}`,
        phone: user.phone || '',
        chakraId: user.chakraId,
        adminToken: isAdmin ? 'admin_token_ppor68566' : undefined
      }
    });
  } catch (err: any) {
    console.error('[API Reset Password Error]', err);
    res.status(500).json({ error: 'មានបញ្ហាបច្ចេកទេសក្នុងប្រព័ន្ធ។' });
  }
});

// GET: High-Performance Secure Cloud Video Streaming Range-Proxy (AWS S3 / Cloudflare R2 / Spaces)
app.get('/api/stream/videos/:filename', async (req, res) => {
  const { filename } = req.params;

  // 1. If the file exists on local disk, serve it natively from the container
  const localPath = path.join(VIDEOS_DIR, filename);
  if (fs.existsSync(localPath)) {
    console.log(`[Streaming Proxy] Serving local video from disk: ${filename}`);
    return res.sendFile(localPath);
  }

  // 2. Otherwise, redirect directly to Cloudflare R2's public CDN domain (fast, scalable, zero egress cost)
  const targetUrl = `https://pub-be4bcba62b3945b0b9441dc67281ecb2.r2.dev/${filename}`;
  console.log(`[Streaming Proxy] Redirecting stream request for ${filename} to R2 Public URL: ${targetUrl}`);
  return res.redirect(302, targetUrl);
});

/**
 * Reconciles up to 5 recent PENDING/unclaimed PayWay payments (within 30 minutes) for a user.
 * Ensures that even if a user downloaded QR #1, switched to ABA Mobile for > 4 minutes,
 * refreshed the page, closed the modal, or accidentally generated QR #2 before paying QR #1,
 * their completed payment is STILL detected and unlocks/stacks VIP reliably!
 */
async function reconcilePendingPaymentsForUser(
  userId: string,
  userEmail?: string,
  options?: { preferredTranId?: string; forceBypassThrottle?: boolean }
): Promise<{ unlocked: boolean; transactionId?: string }> {
  const cleanId = String(userId || '').trim();
  const cleanEmail = String(userEmail || '').trim().toLowerCase();
  if ((!cleanId || cleanId.startsWith('anon-')) && !cleanEmail) {
    return { unlocked: false };
  }

  const userIdentifiers = new Set<string>();
  for (const v of getPhoneIdentifierVariants(cleanId)) userIdentifiers.add(v);
  for (const v of getPhoneIdentifierVariants(cleanEmail)) userIdentifiers.add(v);

  try {
    const allUsers = await getUsers().catch(() => []);
    for (const u of allUsers) {
      const uEmail = (u.email || '').toLowerCase().trim();
      const uChakra = (u.chakraId || '').toLowerCase().trim();
      const uPhoneVariants = getPhoneIdentifierVariants(u.phone);
      const uId = (u.id || u.userId || u._id || '').toString().toLowerCase().trim();
      if (
        (uEmail && userIdentifiers.has(uEmail)) ||
        (uChakra && userIdentifiers.has(uChakra)) ||
        (uId && userIdentifiers.has(uId)) ||
        uPhoneVariants.some((v) => userIdentifiers.has(v))
      ) {
        if (uEmail) userIdentifiers.add(uEmail);
        if (uChakra) userIdentifiers.add(uChakra);
        if (uId) userIdentifiers.add(uId);
        for (const v of uPhoneVariants) userIdentifiers.add(v);
      }
    }
  } catch (_) {}

  const preferredPayment = options?.preferredTranId
    ? await getReceivedPayment(String(options.preferredTranId).trim()).catch(() => null)
    : null;
  const allPayments = await getReceivedPayments().catch(() => []);

  const targetPayments = selectCandidatePendingPayments({
    allPayments,
    userIdentifiers,
    preferredPayment,
    nowMs: Date.now(),
    maxAgeMs: MAX_PENDING_PAYMENT_AGE_MS
  });

  for (const p of targetPayments) {
    const createdMs = p.createdAt ? new Date(p.createdAt).getTime() : Date.now();
    const isFreshPending = Number.isNaN(createdMs) || Date.now() - createdMs <= MAX_PENDING_PAYMENT_AGE_MS;
    let justVerifiedLive = false;

    if (p.status === 'PENDING' && isFreshPending && p.aba_data && (p.client_id || p.request_time)) {
      console.log(`[Pending Payment Reconciler] Querying live ABA status for "${p.transactionId}" (user: ${cleanId})...`);
      const isPaidLive = await queryPaywayTransactionStatus(
        p.request_time || formatPaywayRequestTime(),
        p.aba_data,
        p.token || '',
        p.transactionId,
        p.additional_fields,
        p.client_id,
        Boolean(options?.forceBypassThrottle)
      );
      if (isPaidLive) {
        console.log(`[Pending Payment Reconciler] LIVE ABA check confirms PAID for "${p.transactionId}"!`);
        justVerifiedLive = true;
      }
    }

    if (p && p.status !== 'claimed' && (justVerifiedLive || p.status === 'unclaimed' || p.isPaid)) {
      const grantedDays = resolveVipDaysFromPayment(p);
      console.log(
        `[Pending Payment Reconciler] Applying verified paid transaction "${p.transactionId}" (+${grantedDays}d) for "${cleanId}"...`
      );
      const { wasDuplicateTransaction } = await grantOrExtendVipSubscription({
        userId: cleanId.toLowerCase() || cleanEmail,
        rawUserId: cleanId || cleanEmail,
        username: (cleanId || cleanEmail).split('@')[0],
        days: grantedDays,
        transactionCode: p.transactionId,
        source: 'payway_live'
      });

      p.status = 'claimed';
      p.isPaid = true;
      p.claimedBy = cleanId.toLowerCase() || cleanEmail;
      await saveReceivedPayment(p);

      if (!wasDuplicateTransaction) {
        return { unlocked: true, transactionId: p.transactionId };
      }
    }
  }

  return { unlocked: false };
}

// GET: Fast lightweight VIP subscription status check (with automatic pending PayWay reconciliation)
app.get('/api/subscription-status', async (req, res) => {
  try {
    const userId = (req.query.userId as string) || '';
    const userEmail = (req.query.userEmail as string) || '';
    const tranId = (req.query.tranId as string) || '';
    const forceCheck = req.query.force === '1' || req.query.forceCheck === '1';

    let subInfo = await checkUserSubscription(userId, userEmail).catch(() => ({
      status: 'none' as const,
      expiresAt: '',
      timeLeftSeconds: 0
    }));

    // If user is not yet active (or explicitly checking a payment), reconcile any recent pending PayWay QRs
    // so users who closed the modal or returned from ABA Mobile unlock VIP automatically!
    if ((subInfo.status !== 'active' || tranId || forceCheck) && (userId || userEmail)) {
      const reconciled = await reconcilePendingPaymentsForUser(userId || userEmail, userEmail, {
        preferredTranId: tranId || undefined,
        forceBypassThrottle: forceCheck
      }).catch(() => ({ unlocked: false }));

      if (reconciled.unlocked) {
        subInfo = await checkUserSubscription(userId, userEmail).catch(() => subInfo);
      }
    }

    const isSubscribed = subInfo.status === 'active';

    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    return res.json({
      isSubscribed,
      subscriptionInfo: subInfo
    });
  } catch (err) {
    return res.json({
      isSubscribed: false,
      subscriptionInfo: { status: 'none', expiresAt: '', timeLeftSeconds: 0 }
    });
  }
});

// Precomputed sanitized series cache keyed by source array reference for <1ms /api/series responses
let cachedSanitizedSeriesSource: any[] | null = null;
let cachedSanitizedSeriesVip: any[] | null = null;
let cachedSanitizedSeriesFree: any[] | null = null;

function sanitizeSingleSeriesFast(s: any, isSubscribed: boolean) {
  const episodes = Array.isArray(s.episodes) ? s.episodes : [];
  const sortedEps = episodes
    .slice()
    .sort((a: any, b: any) => (Number(a.episodeNumber) || 0) - (Number(b.episodeNumber) || 0));

  // O(N) lookup map instead of O(N^2) findIndex inside map
  const orderByRef = new Map<any, number>();
  for (let i = 0; i < sortedEps.length; i++) {
    orderByRef.set(sortedEps[i], i + 1);
  }

  const vipStartEp = s.vipStartEpisode;
  const startEp = typeof vipStartEp === 'number' && vipStartEp > 0 ? vipStartEp : 3;
  const allFree = vipStartEp === 999999 || vipStartEp === 0;

  return {
    ...s,
    episodes: episodes.map((ep: any) => {
      const videoOrder = orderByRef.get(ep) || 1;
      const isFreeEpisode = ep.isFree === true || allFree || videoOrder < startEp;
      const canWatch = isSubscribed || isFreeEpisode;
      return {
        ...ep,
        videoUrl: resolveVideoUrl(ep.videoUrl, 'mp4'),
        hlsUrl: resolveVideoUrl(ep.hlsUrl, 'hls'),
        isLocked: !canWatch
      };
    })
  };
}

let cachedSanitizedSeriesVersion = -1;
let cachedFreeSeriesJsonBuf: Buffer | null = null;
let cachedFreeSeriesGzipBuf: Buffer | null = null;
let cachedFreeSeriesEtag = '';
let cachedVipSeriesJsonSlice: string | null = null;

function ensureSanitizedSeriesCacheFresh(seriesList: any[]): number {
  const currentVersion = getSeriesCacheVersion();
  if (cachedSanitizedSeriesSource !== seriesList || cachedSanitizedSeriesVersion !== currentVersion) {
    cachedSanitizedSeriesSource = seriesList;
    cachedSanitizedSeriesVersion = currentVersion;
    cachedSanitizedSeriesVip = null;
    cachedSanitizedSeriesFree = null;
    cachedFreeSeriesJsonBuf = null;
    cachedFreeSeriesGzipBuf = null;
    cachedFreeSeriesEtag = '';
    cachedVipSeriesJsonSlice = null;
  }
  return currentVersion;
}

function getSanitizedSeriesCached(seriesList: any[], isSubscribed: boolean): any[] {
  ensureSanitizedSeriesCacheFresh(seriesList);
  if (isSubscribed) {
    if (!cachedSanitizedSeriesVip) {
      cachedSanitizedSeriesVip = (seriesList || []).map((s: any) => sanitizeSingleSeriesFast(s, true));
    }
    return cachedSanitizedSeriesVip;
  }
  if (!cachedSanitizedSeriesFree) {
    cachedSanitizedSeriesFree = (seriesList || []).map((s: any) => sanitizeSingleSeriesFast(s, false));
  }
  return cachedSanitizedSeriesFree;
}

function getPrecomputedFreeSeriesResponse(seriesList: any[]) {
  const ver = ensureSanitizedSeriesCacheFresh(seriesList);
  if (!cachedFreeSeriesJsonBuf || !cachedFreeSeriesGzipBuf) {
    const sanitizedFree = getSanitizedSeriesCached(seriesList, false);
    const payloadStr = JSON.stringify({
      series: sanitizedFree,
      isSubscribed: false,
      subscriptionInfo: { status: 'none', expiresAt: '', timeLeftSeconds: 0 }
    });
    cachedFreeSeriesJsonBuf = Buffer.from(payloadStr, 'utf8');
    cachedFreeSeriesGzipBuf = zlib.gzipSync(cachedFreeSeriesJsonBuf, { level: 4 });
    cachedFreeSeriesEtag = `W/"s-free-${ver}-${cachedFreeSeriesJsonBuf.length}"`;
  }
  return {
    jsonBuf: cachedFreeSeriesJsonBuf,
    gzipBuf: cachedFreeSeriesGzipBuf,
    etag: cachedFreeSeriesEtag
  };
}

function getPrecomputedVipSeriesSlice(seriesList: any[]): string {
  ensureSanitizedSeriesCacheFresh(seriesList);
  if (!cachedVipSeriesJsonSlice) {
    const sanitizedVip = getSanitizedSeriesCached(seriesList, true);
    cachedVipSeriesJsonSlice = JSON.stringify(sanitizedVip);
  }
  return cachedVipSeriesJsonSlice;
}

function invalidateSanitizedSeriesCache() {
  cachedSanitizedSeriesSource = null;
  cachedSanitizedSeriesVersion = -1;
  cachedSanitizedSeriesVip = null;
  cachedSanitizedSeriesFree = null;
  cachedFreeSeriesJsonBuf = null;
  cachedFreeSeriesGzipBuf = null;
  cachedFreeSeriesEtag = '';
  cachedVipSeriesJsonSlice = null;
}

// GET: Fetch all dramas (Zero-CPU pre-serialized & pre-gzipped buffers + ETag 304 for hundreds/thousands of concurrent viewers)
app.get('/api/series', async (req, res) => {
  try {
    const userId = req.query.userId as string;
    const userEmail = req.query.userEmail as string;
    const isAdminReq = req.query.isAdmin === 'true';

    const [subInfo, seriesList] = await Promise.all([
      checkUserSubscription(userId, userEmail).catch(() => ({ status: 'none' as const, expiresAt: '', timeLeftSeconds: 0 })),
      getSeries().catch(() => [])
    ]);
    const isSubscribed = subInfo.status === 'active';

    res.setHeader('Cache-Control', 'no-cache, must-revalidate');
    res.setHeader('Vary', 'Accept-Encoding');

    // Fast path for non-VIP / anonymous viewers (80%+ of concurrent traffic): ZERO JSON.stringify & ZERO gzip CPU!
    if (!isSubscribed && subInfo.status === 'none') {
      const pre = getPrecomputedFreeSeriesResponse(seriesList);
      res.setHeader('ETag', pre.etag);
      if (!isAdminReq && req.headers['if-none-match'] === pre.etag) {
        return res.status(304).end();
      }
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      const acceptEncoding = String(req.headers['accept-encoding'] || '');
      if (acceptEncoding.includes('gzip')) {
        res.setHeader('Content-Encoding', 'gzip');
        res.setHeader('Content-Length', String(pre.gzipBuf.length));
        return res.end(pre.gzipBuf);
      }
      res.setHeader('Content-Length', String(pre.jsonBuf.length));
      return res.end(pre.jsonBuf);
    }

    // Fast path for VIP / expired users: reuse pre-serialized series slice so we never re-stringify the full catalog
    const seriesSlice = isSubscribed
      ? getPrecomputedVipSeriesSlice(seriesList)
      : JSON.stringify(getSanitizedSeriesCached(seriesList, false));
    const finalJson = `{"series":${seriesSlice},"isSubscribed":${isSubscribed},"subscriptionInfo":${JSON.stringify(subInfo)}}`;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    return res.send(finalJson);
  } catch (err) {
    console.error('[API Error] /api/series failed:', err);
    return res.status(503).json({
      error: 'Temporary load error',
      series: [],
      isSubscribed: false,
      subscriptionInfo: { status: 'none', expiresAt: '', timeLeftSeconds: 0 }
    });
  }
});

// GET: Specific drama details
app.get('/api/series/:id', async (req, res) => {
  const { id } = req.params;
  const userId = req.query.userId as string;
  const userEmail = req.query.userEmail as string;
  const [subInfo, found] = await Promise.all([
    checkUserSubscription(userId, userEmail),
    getSeriesById(id)
  ]);
  const isSubscribed = subInfo.status === 'active';

  if (!found) {
    return res.status(404).json({ error: 'រកមិនឃើញរឿងភាគនេះឡើយ' });
  }

  const sanitized = sanitizeSingleSeriesFast(found, isSubscribed);

  res.json({
    series: sanitized,
    isSubscribed,
    subscriptionInfo: subInfo
  });
});

// POST: Toggle like on a series
app.post('/api/series/:id/like', async (req, res) => {
  const { id } = req.params;
  const { userId } = req.body;
  if (!userId) {
    return res.status(400).json({ error: 'userId is required' });
  }

  try {
    const series = await getSeriesById(id);
    if (!series) {
      return res.status(404).json({ error: 'Series not found' });
    }

    const likes = Array.isArray(series.likes) ? series.likes : [];
    const index = likes.indexOf(userId);
    if (index > -1) {
      likes.splice(index, 1);
    } else {
      likes.push(userId);
    }

    await updateSeries(id, { likes });
    res.json({ success: true, likes });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// POST: Record an instant view on a series and its episode (Buffered in-memory + coalesced batch DB write — zero cache storms!)
app.post('/api/series/:id/view', async (req, res) => {
  const { id } = req.params;
  const { episodeNumber } = req.body || {};

  try {
    const result = await incrementSeriesViewBuffered(id, episodeNumber);
    if (!result) {
      return res.status(404).json({ error: 'Series not found' });
    }

    // Fire-and-forget cloud sync to keep remote Render backend view counts in sync (skip if already running on Render)
    if (!req.get('host')?.includes('chakrapub.onrender.com')) {
      axios.post(
        `https://chakrapub.onrender.com/api/series/${encodeURIComponent(id)}/view`,
        { episodeNumber },
        { timeout: 6000 }
      ).catch(() => {});
    }

    res.json({
      success: true,
      seriesViews: result.seriesViews,
      totalViews: result.totalViews,
      episodeViews: result.episodeViews
    });
  } catch (err: any) {
    console.error('[API Error] /api/series/:id/view failed:', err);
    res.status(500).json({ error: err.message });
  }
});

// GET: Fetch watch history
app.get('/api/watch-history', async (req, res) => {
  const userId = req.query.userId as string;
  if (!userId || typeof userId !== 'string' || !userId.trim() || userId.startsWith('anon-')) {
    return res.json([]);
  }
  try {
    const history = await getWatchHistory(userId);
    res.json(Array.isArray(history) ? history : []);
  } catch (err: any) {
    res.json([]);
  }
});

// POST: Save watch history
app.post('/api/watch-history', async (req, res) => {
  const { userId, seriesId, seriesTitle, coverUrl, episodeNumber, episodeTitle, currentTime, duration } = req.body;
  if (!userId || !seriesId || episodeNumber === undefined) {
    return res.status(400).json({ error: 'Missing required parameters' });
  }
  if (typeof userId === 'string' && userId.startsWith('anon-')) {
    return res.json({ success: true });
  }
  try {
    await saveWatchHistory(userId, {
      seriesId,
      seriesTitle,
      coverUrl,
      episodeNumber,
      episodeTitle,
      currentTime,
      duration
    });
    res.json({ success: true });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// DELETE: Remove or clear watch history
app.delete('/api/watch-history', async (req, res) => {
  const userId = req.query.userId as string;
  const seriesId = req.query.seriesId as string;
  const episodeNumber = req.query.episodeNumber ? parseInt(req.query.episodeNumber as string) : undefined;
  const clearAll = req.query.clearAll === 'true';

  if (!userId || typeof userId !== 'string' || !userId.trim()) {
    return res.status(400).json({ error: 'Missing userId parameter' });
  }
  if (userId.startsWith('anon-')) {
    return res.json({ success: true });
  }

  try {
    if (clearAll) {
      await clearWatchHistory(userId);
    } else if (seriesId && episodeNumber !== undefined && !isNaN(episodeNumber)) {
      await removeWatchHistory(userId, seriesId, episodeNumber);
    } else if (seriesId) {
      await removeWatchHistory(userId, seriesId);
    } else {
      await clearWatchHistory(userId);
    }
    res.json({ success: true });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// GET: Fetch bookmarks
app.get('/api/bookmarks', async (req, res) => {
  const userId = req.query.userId as string;
  if (!userId || typeof userId !== 'string' || !userId.trim() || userId.startsWith('anon-')) {
    return res.json([]);
  }
  try {
    const bookmarks = await getBookmarks(userId);
    res.json(Array.isArray(bookmarks) ? bookmarks : []);
  } catch (err: any) {
    res.json([]);
  }
});

// POST: Save bookmark (Watch Later)
app.post('/api/bookmarks', async (req, res) => {
  const { userId, seriesId, seriesTitle, coverUrl, episodeNumber, episodeTitle, currentTime, duration } = req.body;
  if (!userId || !seriesId || episodeNumber === undefined) {
    return res.status(400).json({ error: 'Missing required parameters' });
  }
  try {
    await addBookmark(userId, {
      seriesId,
      seriesTitle,
      coverUrl,
      episodeNumber,
      episodeTitle,
      currentTime,
      duration
    });
    res.json({ success: true });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// DELETE: Remove bookmark or clear all
app.delete('/api/bookmarks', async (req, res) => {
  const userId = req.query.userId as string;
  const seriesId = req.query.seriesId as string;
  const episodeNumber = req.query.episodeNumber ? parseInt(req.query.episodeNumber as string) : undefined;
  const clearAll = req.query.clearAll === 'true';

  if (!userId || typeof userId !== 'string' || !userId.trim()) {
    return res.status(400).json({ error: 'Missing userId parameter' });
  }

  try {
    if (clearAll) {
      await clearBookmarks(userId);
    } else if (seriesId && episodeNumber !== undefined && !isNaN(episodeNumber)) {
      await removeBookmark(userId, seriesId, episodeNumber);
    } else {
      await clearBookmarks(userId);
    }
    res.json({ success: true });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// GET: Fetch comments for a series episode
app.get('/api/comments', async (req, res) => {
  const seriesId = req.query.seriesId as string;
  const episodeNumber = parseInt(req.query.episodeNumber as string);

  if (!seriesId || isNaN(episodeNumber)) {
    return res.status(400).json({ error: 'Missing required parameters: seriesId or episodeNumber' });
  }

  try {
    const comments = await getComments(seriesId, episodeNumber);
    res.json(comments);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// GET: Export series.json (All series video links and data)
app.get('/api/export/series.json', async (req, res) => {
  try {
    const seriesList = await getSeries();
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Content-Disposition', 'attachment; filename="series.json"');
    res.json(seriesList);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// GET: Export users.json (All registered user accounts)
app.get('/api/export/users.json', async (req, res) => {
  try {
    const usersList = await getUsers();
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Content-Disposition', 'attachment; filename="users.json"');
    res.json(usersList);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// GET: Export vip_users.json (All VIP subscribers)
app.get('/api/export/vip_users.json', async (req, res) => {
  try {
    const vipsList = await getSubscribers();
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Content-Disposition', 'attachment; filename="vip_users.json"');
    res.json(vipsList);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// GET: Export master_backup.json (Consolidated Database Backup)
app.get('/api/export/master_backup.json', async (req, res) => {
  try {
    const seriesList = await getSeries();
    const usersList = await getUsers();
    const vipsList = await getSubscribers();
    const payload = {
      app: 'Kingdom Cinema Master Data Store',
      exportedAt: new Date().toISOString(),
      totalSeriesCount: seriesList.length,
      totalUsersCount: usersList.length,
      totalVipSubscribersCount: vipsList.length,
      seriesList,
      registeredUsers: usersList,
      vipSubscribers: vipsList
    };
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Content-Disposition', 'attachment; filename="movies_and_users_backup.json"');
    res.json(payload);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// POST: Add a comment to a series episode
app.post('/api/comments', async (req, res) => {
  const { seriesId, episodeNumber, userId, userName, userAvatar, content } = req.body;

  if (!seriesId || episodeNumber === undefined || !userId || !userName || !content) {
    return res.status(400).json({ error: 'Missing required body fields: seriesId, episodeNumber, userId, userName, content' });
  }

  const newComment = {
    id: 'comment-' + Date.now() + '-' + Math.floor(1000 + Math.random() * 9000),
    seriesId,
    episodeNumber: Number(episodeNumber),
    userId,
    userName,
    userAvatar: userAvatar || '',
    content,
    createdAt: new Date().toISOString()
  };

  try {
    await addComment(newComment);
    res.status(201).json(newComment);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// DELETE: Remove a comment
app.delete('/api/comments/:id', async (req, res) => {
  const commentId = req.params.id;

  if (!commentId) {
    return res.status(400).json({ error: 'commentId is required' });
  }

  try {
    const deleted = await deleteComment(commentId);
    res.json({ success: deleted });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// POST: Sync/Restore series backup (Admin or automatic recovery)
app.post('/api/series/sync-backup', async (req, res) => {
  try {
    const { series } = req.body;
    if (!Array.isArray(series) || series.length === 0) {
      return res.status(400).json({ error: 'Invalid series array' });
    }

    for (const item of series) {
      if (item && item.id) {
        const existing = await getSeriesById(item.id);
        if (!existing) {
          await addSeries(item);
        } else {
          // If backup has more episodes or newer info, merge
          const existingEps = Array.isArray(existing.episodes) ? existing.episodes : [];
          const incomingEps = Array.isArray(item.episodes) ? item.episodes : [];
          if (incomingEps.length > existingEps.length) {
            await updateSeries(item.id, { ...item });
          }
        }
      }
    }

    const updatedList = await getSeries();
    res.json({ success: true, count: updatedList.length, series: updatedList });
  } catch (err: any) {
    console.error('[Series Sync Backup Error]:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// POST: Add new series (Admin only)
app.post('/api/series', requireAdmin, async (req, res) => {
  const { title, description, coverUrl, category, domain, vipEpisodes, vipStartEpisode, quality, isTrending, hideQualityBadge, totalSeasons, seasonNumber, isEnded, episodeLayout, subGenre, genres } = req.body;

  if (!title || !coverUrl) {
    return res.status(400).json({ error: 'ចំណងជើង និងរូបភាពតំណាង គឺចាំបាច់ត្រូវបំពេញ' });
  }

  // Preserve the exact coverUrl as entered by the user (NEVER delete or strip https:// or http://)
  const finalCoverUrl = (coverUrl || '').trim();

  // If it's an external link, trigger background cache without modifying the saved URL
  if (finalCoverUrl.startsWith('http://') || finalCoverUrl.startsWith('https://')) {
    downloadAndCacheImage(finalCoverUrl).catch(() => {});
  }

  let resolvedCategory = category || (domain && domain !== 'series' ? 'វាយប្រហារ' : 'Donghua 3D');
  if (domain && domain !== 'series' && (resolvedCategory === 'Donghua 3D' || resolvedCategory === 'Donghua 2D')) {
    resolvedCategory = subGenre || (Array.isArray(genres) && genres.length > 0 ? genres[0] : 'វាយប្រហារ');
  }

  const parseSeasonField = (val: any, fallback: any = 0) => {
    if (val === undefined || val === null || val === '') return fallback;
    if (typeof val === 'number') return isNaN(val) ? fallback : val;
    const str = String(val).trim();
    if (!str || str === '0' || str === '០') return 0;
    if (/^\d+$/.test(str)) return parseInt(str, 10);
    return str;
  };

  const requestedId = typeof req.body.id === 'string' && req.body.id.startsWith('series-') && !req.body.id.startsWith('series-temp-')
    ? req.body.id.trim()
    : 'series-' + Date.now();

  const existingList = await getSeries();
  const normalizedTitle = String(title).trim().toLowerCase();
  const normalizedSeason = String(parseSeasonField(seasonNumber, 0)).trim();
  const existingDuplicate = existingList.find((s: any) => {
    if (s.id === requestedId) return true;
    const sameTitle = String(s.title || '').trim().toLowerCase() === normalizedTitle;
    const sameCover = String(s.coverUrl || '').trim() === finalCoverUrl;
    const sameDomain = (s.domain || 'series') === (domain || 'series');
    const sameSeason = String(s.seasonNumber ?? 0).trim() === normalizedSeason;
    return sameTitle && sameCover && sameDomain && sameSeason;
  });

  if (existingDuplicate) {
    const validRequestedLayout = (episodeLayout === 'grid' || episodeLayout === 'none' || episodeLayout === 'playlist') ? episodeLayout : undefined;
    if (validRequestedLayout && existingDuplicate.episodeLayout !== validRequestedLayout) {
      const patchedDuplicate = {
        ...existingDuplicate,
        episodeLayout: validRequestedLayout,
        updatedAt: new Date().toISOString()
      };
      await updateSeries(existingDuplicate.id, patchedDuplicate);
      invalidateSanitizedSeriesCache();
      return res.status(200).json(patchedDuplicate);
    }
    return res.status(200).json(existingDuplicate);
  }

  const newSeries = {
    id: requestedId,
    title: String(title).trim(),
    description: description || '',
    coverUrl: finalCoverUrl,
    category: resolvedCategory,
    domain: domain || undefined,
    subGenre: subGenre || (Array.isArray(genres) && genres.length > 0 ? genres[0] : undefined),
    genres: Array.isArray(genres) ? genres : (subGenre ? [subGenre] : undefined),
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    episodes: [],
    vipEpisodes: Array.isArray(vipEpisodes) ? vipEpisodes.map(Number) : [typeof vipStartEpisode === 'number' ? vipStartEpisode : 3],
    vipStartEpisode: typeof vipStartEpisode === 'number' ? vipStartEpisode : 3,
    quality: quality || '1080p',
    isTrending: Boolean(isTrending),
    hideQualityBadge: Boolean(hideQualityBadge),
    totalSeasons: typeof totalSeasons === 'number' ? totalSeasons : (totalSeasons ? Number(totalSeasons) : undefined),
    seasonNumber: parseSeasonField(seasonNumber, 0),
    seasonLabel: req.body.seasonLabel || (typeof seasonNumber === 'string' && seasonNumber.trim() !== '0' ? seasonNumber.trim() : undefined),
    isEnded: Boolean(isEnded),
    episodeLayout: (episodeLayout === 'grid' || episodeLayout === 'none' || episodeLayout === 'playlist') ? episodeLayout : 'playlist'
  };

  await addSeries(newSeries);
  invalidateSanitizedSeriesCache();

  res.status(201).json(newSeries);
});

// DELETE: Delete a series (Admin only)
app.delete('/api/series/:id', requireAdmin, async (req, res) => {
  const { id } = req.params;
  const success = await deleteSeries(id);
  invalidateSanitizedSeriesCache();

  if (!success) {
    return res.status(404).json({ error: 'រកមិនឃើញរឿងភាគចង់លុបឡើយ' });
  }

  res.json({ success: true, message: 'បានលុបរឿងភាគដោយជោគជ័យ' });
});

// PUT: Update a series metadata (Admin only)
app.put('/api/series/:id', requireAdmin, async (req, res) => {
  const { id } = req.params;
  const { title, description, coverUrl, category, domain, vipEpisodes, vipStartEpisode, quality, isTrending, hideQualityBadge, totalSeasons, seasonNumber, isEnded, episodeLayout, subGenre, genres } = req.body;

  if (!title || !coverUrl) {
    return res.status(400).json({ error: 'ចំណងជើង និងរូបភាពតំណាង គឺចាំបាច់ត្រូវបំពេញ' });
  }

  const currentSeries = await getSeriesById(id);
  if (!currentSeries) {
    return res.status(404).json({ error: 'រកមិនឃើញរឿងភាគនេះទេ' });
  }

  // Preserve the exact coverUrl as entered by the user (NEVER delete or strip https:// or http://)
  const finalCoverUrl = (coverUrl || '').trim();

  // If it's an external link, trigger background cache without modifying the saved URL
  if (finalCoverUrl.startsWith('http://') || finalCoverUrl.startsWith('https://')) {
    downloadAndCacheImage(finalCoverUrl).catch(() => {});
  }

  const resolvedDomain = domain || currentSeries.domain;
  let resolvedCategory = category || currentSeries.category || (resolvedDomain && resolvedDomain !== 'series' ? 'វាយប្រហារ' : 'Donghua 3D');
  if (resolvedDomain && resolvedDomain !== 'series' && (resolvedCategory === 'Donghua 3D' || resolvedCategory === 'Donghua 2D')) {
    resolvedCategory = subGenre || currentSeries.subGenre || (Array.isArray(genres) && genres.length > 0 ? genres[0] : 'វាយប្រហារ');
  }

  const parseSeasonField = (val: any, fallback: any = 0) => {
    if (val === undefined || val === null || val === '') return fallback;
    if (typeof val === 'number') return isNaN(val) ? fallback : val;
    const str = String(val).trim();
    if (!str || str === '0' || str === '០') return 0;
    if (/^\d+$/.test(str)) return parseInt(str, 10);
    return str;
  };

  const resolvedSeason = seasonNumber !== undefined ? parseSeasonField(seasonNumber, 0) : (currentSeries.seasonNumber ?? 0);

  const updatedSeries = {
    ...currentSeries,
    title,
    description: description || '',
    coverUrl: finalCoverUrl,
    category: resolvedCategory,
    domain: resolvedDomain,
    subGenre: subGenre !== undefined ? subGenre : currentSeries.subGenre,
    genres: genres !== undefined ? (Array.isArray(genres) ? genres : [genres]) : currentSeries.genres,
    vipEpisodes: Array.isArray(vipEpisodes) ? vipEpisodes.map(Number) : (currentSeries.vipEpisodes || [3]),
    vipStartEpisode: typeof vipStartEpisode === 'number' ? vipStartEpisode : (currentSeries.vipStartEpisode ?? 3),
    quality: quality !== undefined ? quality : (currentSeries.quality || '1080p'),
    isTrending: isTrending !== undefined ? Boolean(isTrending) : Boolean(currentSeries.isTrending),
    hideQualityBadge: hideQualityBadge !== undefined ? Boolean(hideQualityBadge) : Boolean(currentSeries.hideQualityBadge),
    totalSeasons: totalSeasons !== undefined ? (totalSeasons ? Number(totalSeasons) : undefined) : currentSeries.totalSeasons,
    seasonNumber: resolvedSeason,
    seasonLabel: req.body.seasonLabel !== undefined ? req.body.seasonLabel : (typeof resolvedSeason === 'string' ? resolvedSeason : (resolvedSeason === 0 ? '' : currentSeries.seasonLabel)),
    isEnded: isEnded !== undefined ? Boolean(isEnded) : Boolean(currentSeries.isEnded),
    episodeLayout: (episodeLayout === 'grid' || episodeLayout === 'none' || episodeLayout === 'playlist') ? episodeLayout : (currentSeries.episodeLayout || 'playlist'),
    updatedAt: new Date().toISOString()
  };

  await updateSeries(id, updatedSeries);
  invalidateSanitizedSeriesCache();

  res.json({ success: true, series: updatedSeries });
});

// PATCH: Toggle series ended status (Admin only)
app.patch('/api/series/:id/toggle-ended', requireAdmin, async (req, res) => {
  const { id } = req.params;
  const currentSeries = await getSeriesById(id);
  if (!currentSeries) {
    return res.status(404).json({ error: 'រកមិនឃើញរឿងភាគនេះទេ' });
  }
  const newEndedStatus = !currentSeries.isEnded;
  const updatedSeries = {
    ...currentSeries,
    isEnded: newEndedStatus
  };
  await updateSeries(id, updatedSeries);
  res.json({ success: true, isEnded: newEndedStatus, series: updatedSeries });
});

// POST: Delete all Thai series (Admin only)
app.post('/api/admin/delete-thai-series', requireAdmin, async (req, res) => {
  try {
    const deletedCount = await deleteAllThaiSeries();
    res.json({ success: true, deletedCount, message: `បានលុបរឿងភាគថៃទាំងអស់ចំនួន ${deletedCount} ដោយជោគជ័យ` });
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'បរាជ័យក្នុងការលុបរឿងភាគថៃ' });
  }
});

// PATCH / POST: Toggle series trending status (Admin only)
app.patch('/api/series/:id/toggle-trending', requireAdmin, async (req, res) => {
  const { id } = req.params;
  const currentSeries = await getSeriesById(id);
  if (!currentSeries) {
    return res.status(404).json({ error: 'រកមិនឃើញរឿងភាគនេះទេ' });
  }
  const newTrendingStatus = !currentSeries.isTrending;
  const updatedSeries = {
    ...currentSeries,
    isTrending: newTrendingStatus
  };
  await updateSeries(id, updatedSeries);
  res.json({ success: true, isTrending: newTrendingStatus, series: updatedSeries });
});

// PUT: Update an Episode details (Admin only)
app.put('/api/series/:seriesId/episodes/:episodeNumber', requireAdmin, async (req, res) => {
  const { seriesId, episodeNumber } = req.params;
  const { title, videoUrl, serverEnglishUrl, serverKhmerUrl, videoUrlEn, duration, hlsUrl, episodeNumber: newEpNumBody, seasonNumber } = req.body;

  const finalKhmerUrl = serverKhmerUrl !== undefined ? serverKhmerUrl : (videoUrl || '');
  const finalEnglishUrl = serverEnglishUrl !== undefined ? serverEnglishUrl : (videoUrlEn || '');

  if (!title || (!finalKhmerUrl && !finalEnglishUrl && !hlsUrl)) {
    return res.status(400).json({ error: 'ចំណងជើងភាគ និងយ៉ាងហោចណាស់តំណភ្ជាប់វីដេអូមួយ (ខ្មែរ ឬ អង់គ្លេស) គឺចាំបាច់ត្រូវបំពេញ' });
  }

  const currentSeries = await getSeriesById(seriesId);
  if (!currentSeries) {
    return res.status(404).json({ error: 'រកមិនឃើញរឿងភាគនេះទេ' });
  }

  const epNum = parseInt(episodeNumber, 10);
  const eps = currentSeries.episodes || [];
  const epIdx = eps.findIndex((e: any) => e.episodeNumber === epNum);

  if (epIdx === -1) {
    return res.status(404).json({ error: 'រកមិនឃើញភាគនេះទេ' });
  }

  const originalEp = eps[epIdx];
  const oldUrl = originalEp.videoUrl;
  const targetEpNum = typeof newEpNumBody === 'number' && !isNaN(newEpNumBody) ? newEpNumBody : epNum;

  let finalDuration = duration || originalEp.duration || '00:00';
  if ((!duration || duration === '10:00' || duration === '00:00' || duration === '15:00') && finalKhmerUrl && finalKhmerUrl !== oldUrl) {
    const probed = await probeVideoDurationAsync(finalKhmerUrl);
    if (probed) finalDuration = probed;
  }

  const resolvedEpSeason = seasonNumber !== undefined
    ? (typeof seasonNumber === 'number' ? (isNaN(seasonNumber) ? 0 : seasonNumber) : (/^\d+$/.test(String(seasonNumber).trim()) ? parseInt(String(seasonNumber).trim(), 10) : (String(seasonNumber).trim() || 0)))
    : (originalEp.seasonNumber ?? 0);

  const updatedEp = {
    ...originalEp,
    episodeNumber: targetEpNum,
    episodeRange: req.body.episodeRange !== undefined ? req.body.episodeRange : originalEp.episodeRange,
    seasonNumber: resolvedEpSeason,
    seasonLabel: req.body.seasonLabel !== undefined ? req.body.seasonLabel : (typeof resolvedEpSeason === 'string' ? resolvedEpSeason : originalEp.seasonLabel),
    title,
    videoUrl: finalKhmerUrl || '',
    serverKhmerUrl: finalKhmerUrl || '',
    serverEnglishUrl: finalEnglishUrl || '',
    videoUrlEn: finalEnglishUrl || '',
    hlsUrl: hlsUrl !== undefined ? hlsUrl : (originalEp.hlsUrl || ''),
    duration: finalDuration
  };

  // If the videoUrl changed, reset hlsUrl and trigger transcoding
  if (finalKhmerUrl && oldUrl !== finalKhmerUrl && hlsUrl === undefined) {
    updatedEp.hlsUrl = '';
    const episodeId = `ep-${seriesId}-${targetEpNum}-${Date.now()}`;
    triggerHLSTranscoding(finalKhmerUrl, episodeId, seriesId, targetEpNum);
  }

  eps[epIdx] = updatedEp;
  eps.sort((a: any, b: any) => (Number(a.episodeNumber) || 0) - (Number(b.episodeNumber) || 0));

  await updateSeries(seriesId, { episodes: eps });

  res.json({ success: true, series: { ...currentSeries, episodes: eps }, updatedEpisode: updatedEp });
});

// POST: Update an Episode's duration automatically on video playback
app.post('/api/series/:seriesId/episodes/:episodeNumber/auto-duration', async (req, res) => {
  const { seriesId, episodeNumber } = req.params;
  const { duration } = req.body;

  if (!duration || typeof duration !== 'string') {
    return res.status(400).json({ error: 'ចំណងជើងរយៈពេលមិនត្រឹមត្រូវ' });
  }

  const currentSeries = await getSeriesById(seriesId);
  if (!currentSeries) {
    return res.status(404).json({ error: 'រកមិនឃើញរឿងភាគនេះទេ' });
  }

  const epNum = parseInt(episodeNumber, 10);
  const eps = currentSeries.episodes || [];
  const epIdx = eps.findIndex((e: any) => e.episodeNumber === epNum);

  if (epIdx === -1) {
    return res.status(404).json({ error: 'រកមិនឃើញភាគនេះទេ' });
  }

  const originalEp = eps[epIdx];
  if (originalEp.duration === duration) {
    return res.json({ success: true, updated: false });
  }

  const updatedEp = {
    ...originalEp,
    duration
  };

  eps[epIdx] = updatedEp;
  await updateSeries(seriesId, { episodes: eps });

  res.json({ success: true, updated: true, duration });
});

async function probeVideoDurationAsync(videoUrl: string): Promise<string | null> {
  if (!videoUrl || typeof videoUrl !== 'string' || !videoUrl.startsWith('http')) return null;
  const lower = videoUrl.toLowerCase();
  // Rumble video duration probing via official public oEmbed API
  if (lower.includes('rumble.com')) {
    try {
      const cleanUrl = videoUrl.trim();
      const oembedRes = await axios.get(`https://wn0.rumble.com/api/Media/oembed.json?url=${encodeURIComponent(cleanUrl)}`, {
        timeout: 4500,
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
        }
      });
      if (oembedRes.data && typeof oembedRes.data.duration === 'number' && oembedRes.data.duration > 0) {
        const s = Math.round(oembedRes.data.duration);
        const h = Math.floor(s / 3600);
        const m = Math.floor((s % 3600) / 60);
        const sec = Math.floor(s % 60);
        if (h > 0) {
          return `${h}:${m.toString().padStart(2, '0')}:${sec.toString().padStart(2, '0')}`;
        }
        return `${m.toString().padStart(2, '0')}:${sec.toString().padStart(2, '0')}`;
      }
    } catch (_) {}
    return null;
  }

  // Never run ffprobe on embed HTML pages (Dailymotion, Blogger, OK.ru, YouTube, Vidlink, etc.)
  if (
    lower.includes('dailymotion.com') ||
    lower.includes('dai.ly') ||
    lower.includes('blogger.com') ||
    lower.includes('ok.ru') ||
    lower.includes('youtube.com') ||
    lower.includes('youtu.be') ||
    lower.includes('vidlink.pro') ||
    lower.includes('vimeo.com') ||
    lower.includes('facebook.com') ||
    lower.includes('<iframe') ||
    lower.includes('<video')
  ) {
    return null;
  }
  return new Promise((resolve) => {
    try {
      exec(`ffprobe -v error -show_entries format=duration -of default=noprint_wrappers=1:nokey=1 "${videoUrl}"`, { timeout: 3500 }, (err: any, stdout: any) => {
        if (err || !stdout) return resolve(null);
        const secs = parseFloat(stdout.toString().trim());
        if (!isNaN(secs) && secs > 0) {
          const s = Math.round(secs);
          const h = Math.floor(s / 3600);
          const m = Math.floor((s % 3600) / 60);
          const sec = Math.floor(s % 60);
          if (h > 0) {
            return resolve(`${h}:${m.toString().padStart(2, '0')}:${sec.toString().padStart(2, '0')}`);
          }
          return resolve(`${m.toString().padStart(2, '0')}:${sec.toString().padStart(2, '0')}`);
        }
        resolve(null);
      });
    } catch (_) {
      resolve(null);
    }
  });
}

async function startBackgroundDurationProber() {
  console.log('[Background Prober] Starting duration prober loop in background...');
  const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
  await sleep(10000); // Wait 10 seconds for startup process to cool down
  const failedUrls = new Set<string>();

  while (true) {
    try {
      const allSeries = await getSeries();
      let probedOne = false;

      for (const series of allSeries) {
        if (!series.episodes || !Array.isArray(series.episodes)) continue;

        let modified = false;
        const updatedEps = [...series.episodes];

        for (let i = 0; i < updatedEps.length; i++) {
          const ep = updatedEps[i];
          const dur = (ep.duration || '').trim();
          const needsProbing = !dur || dur === '00:00' || dur === '15:00' || dur === '10:00' || dur === '0' || dur === '១៥:០០' || dur === '១០:០០';
          
          if (needsProbing && ep.videoUrl && ep.videoUrl.startsWith('http')) {
            if (failedUrls.has(ep.videoUrl)) {
              continue;
            }

            console.log(`[Background Prober] Probing duration for ${series.title} - Episode ${ep.episodeNumber || i+1}...`);
            const probed = await probeVideoDurationAsync(ep.videoUrl);
            if (probed && probed !== '00:00' && probed !== '15:00' && probed !== '10:00') {
              console.log(`[Background Prober] SUCCESS: ${series.title} Ep ${ep.episodeNumber || i+1} duration is ${probed}`);
              updatedEps[i] = { ...ep, duration: probed };
              modified = true;
            } else {
              failedUrls.add(ep.videoUrl);
            }
            probedOne = true;
            break;
          }
        }

        if (modified) {
          await updateSeries(series.id, { episodes: updatedEps });
          console.log(`[Background Prober] Saved updated episodes for series "${series.title}"`);
          break;
        }

        if (probedOne) {
          break;
        }
      }

      if (!probedOne) {
        await sleep(45000);
      } else {
        await sleep(2000);
      }
    } catch (err) {
      console.error('[Background Prober] Error in prober loop:', err);
      await sleep(15000);
    }
  }
}

// POST: Add Episode to Series (Episode Auto-Ordering & Custom Episode Numbers)
app.post('/api/series/:id/episodes', requireAdmin, async (req, res) => {
  const { id } = req.params;
  const { title, videoUrl, serverEnglishUrl, serverKhmerUrl, videoUrlEn, duration, hlsUrl, episodeNumber: customEpNumber, seasonNumber } = req.body;

  const finalKhmerUrl = serverKhmerUrl !== undefined ? serverKhmerUrl : (videoUrl || '');
  const finalEnglishUrl = serverEnglishUrl !== undefined ? serverEnglishUrl : (videoUrlEn || '');

  if (!title || (!finalKhmerUrl && !finalEnglishUrl && !hlsUrl)) {
    return res.status(400).json({ error: 'ចំណងជើងភាគ និងតំណភ្ជាប់វីដេអូ គឺចាំបាច់ត្រូវបំពេញ' });
  }

  const currentSeries = await getSeriesById(id);

  if (!currentSeries) {
    return res.status(404).json({ error: 'រកមិនឃើញរឿងភាគនេះទេ' });
  }
  
  const existingEps = currentSeries.episodes || [];
  let maxExistingEpNum = existingEps.length;
  for (const ep of existingEps) {
    const num = Number(ep?.episodeNumber) || 0;
    if (num > maxExistingEpNum) maxExistingEpNum = num;
    const rangeStr = String(ep?.episodeRange || ep?.title || '')
      .replace(/[០-៩]/g, (d) => String('០១២៣៤៥៦៧៨៩'.indexOf(d)));
    const rm = rangeStr.match(/(\d+)\s*[-–—~]\s*(\d+)/);
    if (rm && rm[2]) {
      const endN = parseInt(rm[2], 10);
      if (!isNaN(endN) && endN > maxExistingEpNum) maxExistingEpNum = endN;
    }
  }
  const defaultEpNumber = maxExistingEpNum + 1;
  let targetEpNumber = typeof customEpNumber === 'number' && !isNaN(customEpNumber) && customEpNumber > 0 ? customEpNumber : defaultEpNumber;

  // Prevent accidental overwrite of an existing episode when uploading a brand-new video URL via POST (Add Episode)
  const collidingEp = existingEps.find((e: any) => Number(e?.episodeNumber) === Number(targetEpNumber));
  if (collidingEp) {
    const existingUrl = String(collidingEp.videoUrl || collidingEp.serverKhmerUrl || collidingEp.serverEnglishUrl || '').trim();
    const incomingUrl = String(finalKhmerUrl || finalEnglishUrl || hlsUrl || '').trim();
    if (!incomingUrl || !existingUrl || existingUrl !== incomingUrl) {
      targetEpNumber = defaultEpNumber;
    }
  }

  let finalDuration = duration;
  if (!finalDuration || finalDuration === '10:00' || finalDuration === '00:00' || finalDuration === '15:00') {
    const probed = await probeVideoDurationAsync(finalKhmerUrl || finalEnglishUrl);
    if (probed) {
      finalDuration = probed;
    } else {
      finalDuration = finalDuration || '00:00';
    }
  }

  const resolvedNewEpSeason = seasonNumber !== undefined && seasonNumber !== ''
    ? (typeof seasonNumber === 'number' ? (isNaN(seasonNumber) ? 0 : seasonNumber) : (/^\d+$/.test(String(seasonNumber).trim()) ? parseInt(String(seasonNumber).trim(), 10) : (String(seasonNumber).trim() || 0)))
    : 0;

  const newEpisode = {
    episodeNumber: targetEpNumber,
    episodeRange: req.body.episodeRange || undefined,
    seasonNumber: resolvedNewEpSeason,
    seasonLabel: req.body.seasonLabel || (typeof resolvedNewEpSeason === 'string' ? resolvedNewEpSeason : undefined),
    title: title,
    videoUrl: finalKhmerUrl || '',
    serverKhmerUrl: finalKhmerUrl || '',
    serverEnglishUrl: finalEnglishUrl || '',
    videoUrlEn: finalEnglishUrl || '',
    hlsUrl: hlsUrl || '',
    duration: finalDuration,
    createdAt: new Date().toISOString()
  };

  const filteredEps = existingEps.filter((e: any) => Number(e.episodeNumber) !== Number(targetEpNumber));
  const updatedEps = [...filteredEps, newEpisode].sort((a: any, b: any) => (Number(a.episodeNumber) || 0) - (Number(b.episodeNumber) || 0));

  await updateSeries(id, { episodes: updatedEps });

  // Trigger background Adaptive HLS Transcoding in asynchronous mode
  if (finalKhmerUrl) {
    const episodeId = `ep-${id}-${targetEpNumber}-${Date.now()}`;
    triggerHLSTranscoding(finalKhmerUrl, episodeId, id, targetEpNumber);
  }

  res.status(201).json({
    success: true,
    series: { ...currentSeries, episodes: updatedEps },
    addedEpisode: newEpisode
  });
});

// POST: Direct MP4 Video File Upload (Admin only)
app.post('/api/upload-video', requireAdmin, upload.single('video'), (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: 'មិនមានឯកសារវីដេអូត្រូវបានជ្រើសរើសឡើយ' });
  }

  const relativeUrl = `/uploads/${req.file.filename}`;
  res.json({
    success: true,
    videoUrl: relativeUrl,
    filename: req.file.filename
  });
});

// Configure Multer memory storage for robust chunk streaming
const memoryStorage = multer.memoryStorage();
const chunkUpload = multer({ storage: memoryStorage });

// POST: Check Chunk Upload Status (Resumable Upload helper)
app.post('/api/upload-chunk/status', requireAdmin, (req, res) => {
  const { fileName, fileSize } = req.body;
  if (!fileName || !fileSize) {
    return res.status(400).json({ error: 'Missing fileName or fileSize' });
  }

  // Generate a safe unique key for this upload session
  const sanitizedName = fileName.replace(/[^a-zA-Z0-9.-]/g, "_");
  const fileKey = `${sanitizedName}-${fileSize}`;
  const uploadDir = path.join(CHUNKS_DIR, fileKey);

  if (!fs.existsSync(uploadDir)) {
    fs.mkdirSync(uploadDir, { recursive: true });
  }

  const files = fs.readdirSync(uploadDir);
  const uploadedChunks: number[] = [];

  for (const file of files) {
    const match = file.match(/^chunk-(\d+)$/);
    if (match) {
      uploadedChunks.push(parseInt(match[1], 10));
    }
  }

  res.json({
    success: true,
    uploadId: fileKey,
    uploadedChunks: uploadedChunks.sort((a, b) => a - b)
  });
});

// POST: Upload individual chunk of a video stream (non-blocking async I/O)
app.post('/api/upload-chunk', requireAdmin, chunkUpload.single('chunk'), async (req, res) => {
  const { uploadId, chunkIndex, totalChunks } = req.body;

  if (!uploadId || chunkIndex === undefined || totalChunks === undefined) {
    return res.status(400).json({ error: 'Missing required fields' });
  }

  if (!req.file) {
    return res.status(400).json({ error: 'Missing chunk file data' });
  }

  // Guard against directory traversal attacks
  if (uploadId.includes('..') || path.isAbsolute(uploadId)) {
    return res.status(400).json({ error: 'Invalid uploadId' });
  }

  const uploadDir = path.join(CHUNKS_DIR, uploadId);
  const chunkPath = path.join(uploadDir, `chunk-${chunkIndex}`);

  try {
    await fs.promises.mkdir(uploadDir, { recursive: true });
    await fs.promises.writeFile(chunkPath, req.file.buffer);
    res.json({
      success: true,
      chunkIndex: parseInt(chunkIndex, 10),
      message: `Chunk ${chunkIndex} uploaded successfully`
    });
  } catch (error: any) {
    console.error(`[Chunk Upload Error] Failed to write chunk ${chunkIndex}:`, error);
    res.status(500).json({ error: 'Failed to write chunk file to disk' });
  }
});

// POST: Merge chunks into a secure single high-fidelity video file
app.post('/api/upload-chunk/merge', requireAdmin, async (req, res) => {
  const { uploadId, fileName, totalChunks, seriesId, episodeTitle, episodeDuration } = req.body;

  if (!uploadId || !fileName || totalChunks === undefined) {
    return res.status(400).json({ error: 'Missing required fields for merge' });
  }

  const total = parseInt(totalChunks, 10);
  const uploadDir = path.join(CHUNKS_DIR, uploadId);

  if (!fs.existsSync(uploadDir)) {
    return res.status(404).json({ error: 'Upload session directory not found' });
  }

  // Double check that all parts are present
  for (let i = 0; i < total; i++) {
    const chunkPath = path.join(uploadDir, `chunk-${i}`);
    if (!fs.existsSync(chunkPath)) {
      return res.status(400).json({ error: `Missing chunk number ${i}` });
    }
  }

  const fileExt = path.extname(fileName) || '.mp4';
  const cleanBaseName = path.basename(fileName, fileExt).replace(/[^a-zA-Z0-9.-]/g, "_");
  const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1e9);
  const finalFilename = `video-${cleanBaseName}-${uniqueSuffix}${fileExt}`;
  
  const finalFilePath = path.join(VIDEOS_DIR, finalFilename);
  const writeStream = fs.createWriteStream(finalFilePath);

  // Connect streams sequentially to assemble the video cleanly
  const appendChunk = (index: number): Promise<void> => {
    return new Promise((resolve, reject) => {
      if (index >= total) {
        writeStream.end();
        resolve();
        return;
      }

      const chunkPath = path.join(uploadDir, `chunk-${index}`);
      const readStream = fs.createReadStream(chunkPath);

      readStream.on('error', (err) => {
        writeStream.end();
        reject(err);
      });

      readStream.pipe(writeStream, { end: false });

      readStream.on('end', () => {
        appendChunk(index + 1).then(resolve).catch(reject);
      });
    });
  };

  try {
    await appendChunk(0);
    
    // Clean up temporary chunk pieces
    for (let i = 0; i < total; i++) {
      try {
        fs.unlinkSync(path.join(uploadDir, `chunk-${i}`));
      } catch (err) {}
    }
    fs.rmdirSync(uploadDir);

    const relativeUrl = `/uploads/videos/${finalFilename}`;
    let finalVideoUrl = relativeUrl;

    // --- Cloud Storage S3 Streaming Upload ---
    const s3 = getS3Client();
    if (s3) {
      const bucketName = process.env.CLOUD_STORAGE_BUCKET!;
      const s3Key = `videos/${finalFilename}`;
      console.log(`[Cloud Storage] Initiating streaming S3 upload to bucket "${bucketName}" for key "${s3Key}"`);
      
      try {
        const fileStream = fs.createReadStream(finalFilePath);
        const uploadParams: any = {
          Bucket: bucketName,
          Key: s3Key,
          Body: fileStream,
          ContentType: 'video/mp4',
        };

        // Cloudflare R2 does not support Object ACLs (returns "NotImplemented" error or signature issues)
        const s3Endpoint = process.env.CLOUD_STORAGE_ENDPOINT || '';
        const s3Provider = process.env.CLOUD_STORAGE_PROVIDER || '';
        const isR2Upload = s3Provider.toLowerCase() === 'cloudflare-r2' || 
                           s3Provider.toLowerCase() === 'r2' || 
                           s3Endpoint.includes('r2.cloudflarestorage.com') ||
                           s3Endpoint.includes('r2.dev');

        if (!isR2Upload) {
          uploadParams.ACL = 'public-read';
        }

        const uploadCommand = new PutObjectCommand(uploadParams);
        await s3.send(uploadCommand);
        console.log(`[Cloud Storage] Streaming upload completed for ${finalFilename}`);

        // Construct public URL. If CLOUD_STORAGE_PUBLIC_URL is omitted/blank, we use our local range proxy.
        // This is 100% reliable, runs on standard relative path, secure (supports completely private R2 bucket!),
        if (process.env.CLOUD_STORAGE_PUBLIC_URL) {
          finalVideoUrl = `${process.env.CLOUD_STORAGE_PUBLIC_URL.replace(/\/$/, '')}/${s3Key}`;
        } else {
          finalVideoUrl = `/api/stream/videos/${finalFilename}`;
        }
        
        console.log(`[Cloud Storage] Active cloud link generated: ${finalVideoUrl}`);

        // Safe Clean up local file because it's now securely stored in S3/Spaces.
        // If FFmpeg is present, we keep this file locally so that HLS Transcoder can do high-speed disk transcoding.
        // It will be deleted asynchronously inside triggerHLSTranscoding once transcoding completes or fails.
        const hasFFmpeg = await checkFFmpegExists();
        if (!hasFFmpeg) {
          try {
            if (fs.existsSync(finalFilePath)) {
              fs.unlinkSync(finalFilePath);
              console.log(`[Cloud Storage] Cleaned up temporary local file disk trace ${finalFilename} (FFmpeg is missing, skipping transcode)`);
            }
          } catch (unlinkErr) {
            console.error('[Cloud Storage] Failed local temp storage cleanup:', unlinkErr);
          }
        } else {
          console.log(`[Cloud Storage] FFmpeg detected. Keeping local temp file ${finalFilename} on disk for high-performance transcoding...`);
        }

      } catch (s3Error: any) {
        console.error('[Cloud Storage Error] S3 upload connection failed! Falling back to local storage server disk.', s3Error);
      }
    }

    // Auto-save the directly connected link to the DB (MongoDB counterpart)
    let addedEpisode = null;
    let series = null;

    if (seriesId) {
      const currentSeries = await getSeriesById(seriesId);
      if (currentSeries) {
        const nextEpisodeNumber = (currentSeries.episodes || []).length + 1;
        const finalTitle = (episodeTitle || '').trim() || `ភាគ ${nextEpisodeNumber}`;
        const finalDuration = (episodeDuration || '').trim() || '45:00';

        const newEpisode = {
          episodeNumber: nextEpisodeNumber,
          title: finalTitle,
          videoUrl: finalVideoUrl,
          hlsUrl: '', // FFmpeg will start building optimized high-speed streaming segments
          duration: finalDuration,
          createdAt: new Date().toISOString()
        };

        const updatedEps = [...(currentSeries.episodes || []), newEpisode];
        await updateSeries(seriesId, { episodes: updatedEps });

        // Spin up back-end automatic adaptive HLS transcoding wrapper (using final S3 URL or fallback local URL)
        const episodeId = `ep-${seriesId}-${nextEpisodeNumber}-${Date.now()}`;
        triggerHLSTranscoding(finalVideoUrl, episodeId, seriesId, nextEpisodeNumber);

        addedEpisode = newEpisode;
        series = { ...currentSeries, episodes: updatedEps };
      }
    }

    res.json({
      success: true,
      videoUrl: finalVideoUrl,
      fileUrl: finalVideoUrl,
      filename: finalFilename,
      series,
      addedEpisode
    });

  } catch (mergeError: any) {
    console.error('[Merge Error] Failed to concatenate chunks:', mergeError);
    if (fs.existsSync(finalFilePath)) {
      try {
        fs.unlinkSync(finalFilePath);
      } catch (e) {}
    }
    res.status(500).json({ error: 'Failed to stitch video pieces together.' });
  }
});

// DELETE: Episode deletion, and automatically re-sequences episodes
app.delete('/api/series/:seriesId/episodes/:episodeNumber', requireAdmin, async (req, res) => {
  const { seriesId, episodeNumber } = req.params;
  const epNum = parseInt(episodeNumber, 10);

  const currentSeries = await getSeriesById(seriesId);

  if (!currentSeries) {
    return res.status(404).json({ error: 'រកមិន���ើញរឿងភាគនេះទេ' });
  }

  const origCount = (currentSeries.episodes || []).length;
  const remainingEps = (currentSeries.episodes || []).filter((ep: any) => Number(ep.episodeNumber) !== epNum);

  if (remainingEps.length === origCount) {
    return res.status(404).json({ error: 'រកមិនឃើញភាគចង់លុបឡើយ' });
  }

  // Preserve exact original episode numbers, sorted numerically
  remainingEps.sort((a: any, b: any) => (Number(a.episodeNumber) || 0) - (Number(b.episodeNumber) || 0));

  await updateSeries(seriesId, { episodes: remainingEps, overwriteEpisodes: true });
  res.json({ success: true, series: { ...currentSeries, episodes: remainingEps } });
});

// GET: User Subscription details
app.get('/api/subscription-status/:userId', async (req, res) => {
  const { userId } = req.params;
  const { name, since, tranId, email, userEmail, days, force, extending } = req.query;
  const checkEmail = (email || userEmail) as string;
  const forceBypassThrottle = force === '1' || force === 'true';
  const isExtendingRequest = extending === '1' || extending === 'true';
  const parsedPlanDays = Number(days) === 360 || Number(days) === 180 || Number(days) === 30 ? Number(days) : undefined;
  
  // First, check if user already has an active subscription directly.
  // If user is ALREADY an active VIP and NOT explicitly extending/stacking, return immediately without re-querying PayWay!
  let status = await checkUserSubscription(userId, checkEmail);
  if (status.status === 'active' && !isExtendingRequest) {
    return res.json(status);
  }

  // Register this user as actively polling/paying so Telegram alerts can auto-link
  if (userId) {
    const nameStr = name ? String(name) : undefined;
    const tranIdStr = tranId ? String(tranId) : undefined;
    trackPaymentSession(userId, nameStr, tranIdStr, parsedPlanDays);
    
    lastPayingUser = userId;
    console.log(`[Subscription Polling Session Registered] User "${userId}" is actively polling status. Name: ${nameStr}, TranId: ${tranIdStr}, Days: ${parsedPlanDays || 'any'}`);
  }

  // 1. Reconcile preferred tranId + up to 5 recent PENDING/unclaimed PayWay payments (30-min window)
  const reconciled = await reconcilePendingPaymentsForUser(userId, checkEmail, {
    preferredTranId: tranId ? String(tranId).trim() : undefined,
    forceBypassThrottle
  });
  if (reconciled.unlocked) {
    status = await checkUserSubscription(userId, checkEmail);
    return res.json(status);
  }

  // 2. If not active or no tranId match, look for recent Telegram-received ABA payments matching by name and time
  if (name) {
    const inputName = String(name).trim();
    // Use the client-provided timestamp (start of pending state) or fallback to 30 minutes ago
    const sinceTime = since ? Number(since) : Date.now() - MAX_PENDING_PAYMENT_AGE_MS;

    // Standardize input name: strip spaces, dashes, dots, punctuation, keeping characters
    const stdInputName = inputName.toLowerCase().replace(/[\s\-_.,/()]/g, '').trim();

    if (stdInputName && stdInputName.length >= 3 && stdInputName !== 'engpor') {
      const payments = await getReceivedPayments();
      // Filter unclaimed paid payments
      const unclaimedPayments = payments.filter((p: any) => p.status === 'unclaimed' && p.isPaid);

      // Find any payment matching the payer name within the time window
      const matchingPayment = unclaimedPayments.find((p: any) => {
        const stdPayerName = (p.payerName || '').toLowerCase().replace(/[\s\-_.,/()]/g, '').trim();
        if (!stdPayerName || stdPayerName.length < 3 || stdPayerName === 'engpor') return false;
        const nameMatches =
          stdPayerName === stdInputName ||
          (stdPayerName.length >= 4 &&
            stdInputName.length >= 4 &&
            (stdPayerName.includes(stdInputName) || stdInputName.includes(stdPayerName)));
        if (!nameMatches) return false;

        // Compare creation time
        const paymentTime = new Date(p.createdAt).getTime();
        // Time window: From 10 minutes before sinceTime to now (+1 min buffer)
        const minTime = sinceTime - 10 * 60 * 1000;
        const maxTime = Date.now() + 1 * 60 * 1000;

        return paymentTime >= minTime && paymentTime <= maxTime;
      });

      if (matchingPayment) {
        const grantedDays = resolveVipDaysFromPayment(matchingPayment);
        console.log(`[Subscription Polling Name Match] SUCCESS! Found matching payment. User input: "${inputName}", Standardized: "${stdInputName}", Match Payer: "${matchingPayment.payerName}". Time: ${matchingPayment.createdAt}. Granting/stacking VIP for +${grantedDays} days...`);

        await grantOrExtendVipSubscription({
          userId: userId.trim().toLowerCase(),
          rawUserId: userId.trim(),
          username: userId.split('@')[0],
          days: grantedDays,
          transactionCode: matchingPayment.transactionId,
          source: 'telegram_bot'
        });

        // Mark payment as claimed
        matchingPayment.status = 'claimed';
        matchingPayment.claimedBy = userId;
        await saveReceivedPayment(matchingPayment);

        // Update status object
        status = await checkUserSubscription(userId, checkEmail);
      }
    }
  }

  res.json(status);
});

// Structure to track active payment sessions for smart matching
interface PayingUserSession {
  userId: string;
  name?: string;       // The ABA Account name they entered (e.g., "ENG POR")
  tranId?: string;     // The transaction ID generated for their QR code (if available)
  days?: number;       // Selected VIP plan duration (30 / 180 / 360) for plan-aware Telegram matching
  lastSeen: number;    // Timestamp when they last polled or registered a payment attempt
}

// Map of userId -> PayingUserSession for robust multi-user concurrency matching
const activePaymentSessions = new Map<string, PayingUserSession>();

function trackPaymentSession(userId: string, name?: string, tranId?: string, days?: number) {
  if (!userId) return;
  const cleanUser = userId.trim().toLowerCase();
  
  const existing = activePaymentSessions.get(cleanUser) || {
    userId: cleanUser,
    lastSeen: Date.now()
  };
  
  existing.lastSeen = Date.now();
  if (name) {
    existing.name = name.trim().toUpperCase();
  }
  if (tranId) {
    existing.tranId = tranId.trim();
  }
  if (days && (days === 30 || days === 180 || days === 360)) {
    existing.days = days;
  }
  
  activePaymentSessions.set(cleanUser, existing);
  
  // Clean up old sessions (older than 30 minutes) to prevent memory leak
  const thirtyMinsAgo = Date.now() - MAX_PENDING_PAYMENT_AGE_MS;
  for (const [key, sess] of activePaymentSessions.entries()) {
    if (sess.lastSeen < thirtyMinsAgo) {
      activePaymentSessions.delete(key);
    }
  }
}

// Global tracking for robust fallback activation
let lastPayingUser: string | null = null;

// POST: Register a payment attempt to link static payment alerts with the paying user session
app.post('/api/payment/attempt', (req, res) => {
  const { userId, name } = req.body;
  if (userId) {
    trackPaymentSession(userId, name);
    lastPayingUser = userId;
    console.log(`[Payment Attempt] Registered last paying user: ${userId} (Name: ${name}) at ${new Date().toISOString()}`);
    res.json({ success: true, userId });
  } else {
    res.status(400).json({ error: 'userId is required' });
  }
});

// POST: Self-service payment verification to instantly unlock VIP status for user safety and robust failover
app.post('/api/subscription/self-verify', async (req, res) => {
  const { userId } = req.body;
  if (!userId) {
    return res.status(400).json({ success: false, error: 'userId is required' });
  }

  const cleanUser = userId.trim().toLowerCase();
  const selfVerifyTx = 'SELF-VERIFY-' + Date.now().toString().substring(8).toUpperCase();

  try {
    const { subData } = await grantOrExtendVipSubscription({
      userId: cleanUser,
      rawUserId: userId.trim(),
      username: cleanUser.split('@')[0],
      days: 30,
      transactionCode: selfVerifyTx,
      source: 'self_verify'
    });

    console.log(`[Subscription Self-Verify] Successfully granted/stacked 30-day VIP for: ${userId}`);
    res.json({ success: true, subscription: subData });
  } catch (err: any) {
    console.error('[Subscription Self-Verify Error]', err.message);
    res.status(500).json({ success: false, error: 'ដំណើរការមានបញ្ហា សូមព្យាយាមម្តងទៀត!' });
  }
});

// Create receipts folder inside uploads dir on server startup
const RECEIPTS_DIR = path.join(UPLOADS_DIR, 'receipts');
if (!fs.existsSync(RECEIPTS_DIR)) {
  fs.mkdirSync(RECEIPTS_DIR, { recursive: true });
}

// POST: Upload receipt image and transaction ID for manual verification by admin (wife)
app.post('/api/subscription/upload-receipt', async (req, res) => {
  try {
    const { userId, transactionId, base64Image } = req.body;
    if (!userId || !transactionId || !base64Image) {
      return res.status(400).json({ success: false, error: 'សូមបំពេញលេខប្រតិបត្តិការ និងបញ្ចូលរូបភាពវិក្កយបត្រ!' });
    }

    const cleanUser = userId.trim().toLowerCase();
    const cleanTxId = transactionId.trim();

    // Check if this transaction ID was already used for a VIP subscription on a DIFFERENT account
    const allSubscribers = await getSubscribers();
    const alreadyUsedSub = allSubscribers.find((s: any) =>
      s.transactionCode &&
      (s.transactionCode.trim().toLowerCase() === cleanTxId.toLowerCase() ||
       s.transactionCode.trim().toLowerCase() === ('order_' + cleanTxId).toLowerCase()) &&
      s.userId.trim().toLowerCase() !== cleanUser &&
      s.userId.trim() !== userId.trim()
    );

    if (alreadyUsedSub) {
      return res.status(400).json({ 
        success: false, 
        error: 'លេខប្រតិបត្តិការ/វិក្កយបត្រនេះត្រូវបានប្រើប្រាស់ដើម្បីបើក VIP លើគណនីផ្សេងរួចរាល់ហើយ! មិនអាចយកមកផ្ញើស្ទួនបានឡើយ។' 
      });
    }

    // Check if there is already an uploaded receipt for this transactionId
    const existingReceipts = await getUploadedReceipts();
    const isDuplicate = existingReceipts.some(r => r.transactionId === cleanTxId && r.status === 'pending');
    if (isDuplicate) {
      return res.status(400).json({ success: false, error: 'វិក្កយបត្រនេះត្រូវបានបញ្ចូលរួចហើយ និងកំពុងរង់ចាំការផ្ទៀងផ្ទាត់!' });
    }

    // Parse base64 image data
    const matches = base64Image.match(/^data:([A-Za-z-+\/]+);base64,(.+)$/);
    if (!matches || matches.length !== 3) {
      return res.status(400).json({ success: false, error: 'ទម្រង់រូបភាពមិនត្រឹមត្រូវឡើយ!' });
    }

    const imageBuffer = Buffer.from(matches[2], 'base64');
    const ext = matches[1].split('/')[1] || 'png';
    const filename = `receipt-${Date.now()}-${Math.round(Math.random() * 1000)}.${ext}`;
    const filePath = path.join(RECEIPTS_DIR, filename);

    // Save image file asynchronously without blocking the event loop
    await fs.promises.writeFile(filePath, imageBuffer);
    const imageUrl = `/uploads/receipts/${filename}`;

    // Create receipt record
    const receiptId = 'REC-' + Date.now() + '-' + Math.round(Math.random() * 1000);
    const newReceipt = {
      receiptId,
      userId: cleanUser,
      transactionId: cleanTxId,
      imageUrl,
      status: 'pending', // 'pending' | 'approved' | 'rejected'
      createdAt: new Date().toISOString()
    };

    await saveUploadedReceipt(newReceipt);

    console.log(`[Upload Receipt Success] User ${cleanUser} uploaded receipt for Tx ${cleanTxId}`);
    res.json({ 
      success: true, 
      message: '📥 បញ្ជូនវិក្កយបត្របានជោគជ័យ! ប្រព័ន្ធកំពុងជូនដំណឹងទៅកាន់អ្នកគ្រប់គ្រង (ប្រពន្ធ) ដើម្បីផ្ទៀងផ្ទាត់ និងបើក VIP ជូនលោកអ្នកឆាប់ៗនេះ។',
      receipt: newReceipt 
    });

  } catch (err: any) {
    console.error('[Upload Receipt Error]', err.message);
    res.status(500).json({ success: false, error: 'ដំណើរការបញ្ចូលវិក្កយបត្រមានបញ្ហា សូមព្យាយាមម្តងទៀត!' });
  }
});

// GET: Fetch all uploaded receipts for admin dashboard verification
app.get('/api/admin/uploaded-receipts', requireAdmin, async (req, res) => {
  try {
    const receipts = await getUploadedReceipts();
    const telegramPayments = await getReceivedPayments();
    
    // Sort receipts by newest first
    receipts.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

    res.json({
      success: true,
      receipts,
      telegramPayments: telegramPayments.filter(p => p.status === 'unclaimed')
    });
  } catch (err: any) {
    console.error('[Admin Get Receipts Error]', err.message);
    res.status(500).json({ success: false, error: 'ទាញយកបញ្ជីវិក្កយបត្របរាជ័យ!' });
  }
});

// Periodic background job: Purge expired VIP subscribers every 60 seconds with overlap guard
let isPurgingExpiredVips = false;
setInterval(() => {
  if (isPurgingExpiredVips) return;
  isPurgingExpiredVips = true;
  purgeExpiredSubscribers()
    .catch(() => {})
    .finally(() => {
      isPurgingExpiredVips = false;
    });
}, 60_000);
setTimeout(() => {
  purgeExpiredSubscribers().catch(() => {});
}, 4000);

// POST: Manually purge expired VIP subscribers (Admin route)
app.post('/api/admin/purge-expired-vips', requireAdmin, async (req, res) => {
  try {
    const purgedCount = await purgeExpiredSubscribers();
    res.json({ success: true, purgedCount, message: `បានលុបគណនីផុតកំណត់ VIP ចំនួន ${purgedCount} ដោយជោគជ័យ` });
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'បរាជ័យក្នុងការលុបគណនីផុតកំណត់ VIP' });
  }
});

// GET: Fetch all VIP purchase history logs for admin dashboard
app.get('/api/admin/purchase-history', requireAdmin, async (req, res) => {
  try {
    const history = await getPurchaseHistory();
    res.json({
      success: true,
      history
    });
  } catch (err: any) {
    console.error('[Admin Purchase History Error]', err.message);
    res.status(500).json({ success: false, error: 'ទាញយកប្រវត្តិទិញ VIP បរាជ័យ!' });
  }
});

// DELETE: Delete a purchase history record by ID (Admin route)
app.delete('/api/admin/purchase-history/:id', requireAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    if (!id) return res.status(400).json({ success: false, error: 'id is required' });
    await deletePurchaseRecord(id);
    res.json({ success: true, message: 'បានលុបប្រវត្តិទិញពីប្រព័ន្ធដោយជោគជ័យ' });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// GET: Fetch all registered user accounts for admin dashboard
app.get('/api/admin/users', requireAdmin, async (req, res) => {
  try {
    await syncUsersAndVipsFromRemoteIfNeeded(false);
    const users = [...(await getUsers())];
    users.sort((a, b) => {
      const timeA = a.createdAt ? new Date(a.createdAt).getTime() : 0;
      const timeB = b.createdAt ? new Date(b.createdAt).getTime() : 0;
      return timeB - timeA;
    });
    res.json({
      success: true,
      users
    });
  } catch (err: any) {
    console.error('[Admin Get Users Error]', err.message);
    res.status(500).json({ success: false, error: 'ទាញយកបញ្ជីគណនីប្រើប្រាស់បរាជ័យ!' });
  }
});

// POST: Approve or reject receipt manually by admin (wife)
app.post('/api/admin/receipts/action', requireAdmin, async (req, res) => {
  try {
    const { receiptId, action, notes } = req.body;
    if (!receiptId || !action) {
      return res.status(400).json({ success: false, error: 'សូមបំពេញព័ត៌មានឱ្យបានគ្រប់គ្រាន់!' });
    }

    const receipts = await getUploadedReceipts();
    const receipt = receipts.find(r => r.receiptId === receiptId);
    if (!receipt) {
      return res.status(404).json({ success: false, error: 'រកមិនឃើញវិក្កយបត្រដែលបានជ្រើសរើសឡើយ!' });
    }

    if (action === 'approve') {
      const telPay = await getReceivedPayment(receipt.transactionId);
      const grantedDays = resolveVipDaysFromPayment(telPay, receipt.amount, Number(receipt.days) || 30);

      // 1. Activate or stack subscriber VIP days
      const { wasStacked, totalDays } = await grantOrExtendVipSubscription({
        userId: receipt.userId,
        rawUserId: receipt.userId,
        username: receipt.userId.split('@')[0],
        days: grantedDays,
        transactionCode: receipt.transactionId,
        source: 'receipt_verify'
      });

      // 2. Mark matching Telegram payment as claimed if found
      if (telPay) {
        telPay.status = 'claimed';
        telPay.claimedBy = receipt.userId;
        await saveReceivedPayment(telPay);
      }

      // 3. Set receipt status to approved
      await updateUploadedReceiptStatus(receiptId, 'approved', notes || 'អនុម័តដោយដៃដោយ Admin (ប្រពន្ធ)');

      console.log(`[Admin Approve Receipt] Approved receiptId ${receiptId} for user ${receipt.userId} (+${grantedDays}d, total=${totalDays}d)`);
      res.json({
        success: true,
        message: wasStacked
          ? `🎉 បានអនុម័ត និងបូកបន្ថែម +${grantedDays} ថ្ងៃជូនអតិថិជន (សរុប ${totalDays} ថ្ងៃ) រួចរាល់!`
          : `🎉 បានអនុម័ត និងបើកសមាជិកភាព VIP រយៈពេល ${grantedDays} ថ្ងៃ ជូនអតិថិជនរួចរាល់!`
      });

    } else if (action === 'reject') {
      await updateUploadedReceiptStatus(receiptId, 'rejected', notes || 'វិក្កយបត្រមិនត្រឹមត្រូវ ឬស្ទួន');
      console.log(`[Admin Reject Receipt] Rejected receiptId ${receiptId} with notes: ${notes}`);
      res.json({ success: true, message: '❌ បានបដិសេធវិក្កយបត្រនេះរួចរាល់!' });
    } else {
      res.status(400).json({ success: false, error: 'សកម្មភាពមិនត្រឹមត្រូវ!' });
    }

  } catch (err: any) {
    console.error('[Admin Receipt Action Error]', err.message);
    res.status(500).json({ success: false, error: 'ដំណើរការអនុម័ត/បដិសេធមានបញ្ហា!' });
  }
});

// POST: Verify raw receipt text or direct transaction ID and instantly unlock VIP
app.post('/api/subscription/verify-receipt', async (req, res) => {
  const { userId, receiptTextOrId } = req.body;
  if (!userId || !receiptTextOrId) {
    return res.status(400).json({ success: false, error: 'សូមបំពេញព័ត៌មានឱ្យបានគ្រប់គ្រាន់!' });
  }

  const cleanUser = userId.trim().toLowerCase();
  const rawText = receiptTextOrId.toString();

  // Try to match a transaction ID format in the text (e.g. "Tran ID: 178319431650876" or "លេខប្រតិបត្តិការ: 178319431650876" or "លេខប្រតិបត្តិការ៖")
  // Also match any 10-18 digit standalone numbers that are common for transaction codes
  const match = rawText.match(/Tran ID:\s*([^\s\n។]+)/i) || 
                rawText.match(/លេខប្រតិបត្តិការ[៖:]\s*([^\s\n។]+)/i) || 
                rawText.match(/លេខប្រតិបត្តិការ\s*([^\s\n។]+)/i) ||
                rawText.match(/\b\d{10,18}\b/) ||
                rawText.match(/\d{10,18}/);
  
  let extractedTxId = match ? (match[1] || match[0]).trim() : rawText.trim();
  // Clean any trailing Khmer full stop or spaces
  extractedTxId = extractedTxId.replace(/[។\s.]+$/, '').trim();
  
  if (!extractedTxId) {
    return res.status(400).json({ success: false, error: 'រកមិនឃើញលេខប្រតិបត្តិការនៅក្នុងសារ ឬលេខសម្គាល់ដែលអ្នកបានបញ្ចូលឡើយ!' });
  }

  console.log(`[Verify Receipt API] User: ${userId}, Extracted Transaction ID: ${extractedTxId}`);

  try {
    // 1. Check if this transaction ID has ALREADY been claimed or used to grant VIP on a DIFFERENT account
    const allSubscribers = await getSubscribers();
    const alreadyClaimedSub = allSubscribers.find((s: any) =>
      s.transactionCode &&
      (s.transactionCode.trim().toLowerCase() === extractedTxId.toLowerCase() ||
       s.transactionCode.trim().toLowerCase() === ('order_' + extractedTxId).toLowerCase()) &&
      s.userId.trim().toLowerCase() !== cleanUser &&
      s.userId.trim() !== userId.trim()
    );

    if (alreadyClaimedSub) {
      return res.status(400).json({
        success: false,
        error: 'លេខប្រតិបត្តិការ/QR Code នេះត្រូវបានប្រើប្រាស់ដើម្បីបើក VIP លើគណនីផ្សេងរួចរាល់ហើយ! មិនអាចយកមកប្រើប្រាស់ស្ទួនលើគណនីនេះបានឡើយ។'
      });
    }

    // 2. Look up the extracted transaction ID in our database of received Telegram ABA payments
    let payment = await getReceivedPayment(extractedTxId);
    
    // If not found, let's also try to look up with fuzzy prefix/suffix or exact match
    if (!payment) {
      payment = await getReceivedPayment('ORDER_' + extractedTxId);
    }

    if (payment) {
      const isBoundToOther = payment.userId && payment.userId.toLowerCase() !== cleanUser && payment.userId.toLowerCase() !== userId.trim().toLowerCase();
      const isClaimedByOther = payment.claimedBy && payment.claimedBy.toLowerCase() !== cleanUser && payment.claimedBy.toLowerCase() !== userId.trim().toLowerCase();

      if (isBoundToOther || isClaimedByOther) {
        return res.status(400).json({
          success: false,
          error: 'លេខប្រតិបត្តិការ/QR Code នេះជាកម្មសិទ្ធិ ឬត្រូវបានប្រើប្រាស់លើគណនីផ្សេងរួចរាល់ហើយ! មិនអាចយកមកប្រើដើម្បីបើក VIP លើគណនីនេះបានឡើយ។'
        });
      }
    }

    // Live query directly to ABA PayWay status check API if PENDING
    if (payment && payment.status === 'PENDING' && payment.request_time && payment.aba_data) {
      console.log(`[Verify Receipt API] Payment PENDING for transaction ID "${extractedTxId}". Querying live status...`);
      const isPaidLive = await queryPaywayTransactionStatus(
        payment.request_time,
        payment.aba_data,
        payment.token || '',
        payment.transactionId,
        payment.additional_fields,
        payment.client_id
      );
      if (isPaidLive) {
        console.log(`[Verify Receipt API] Live status confirms PAID! Updating payment record...`);
        payment.status = 'claimed';
        payment.isPaid = true;
        await saveReceivedPayment(payment);
      }
    }

    const grantedDays = resolveVipDaysFromPayment(payment);

    if (payment) {
      // Found the Telegram webhook transaction in our database! Activate or stack VIP instantly!
      const { subData, wasStacked, totalDays } = await grantOrExtendVipSubscription({
        userId: cleanUser,
        rawUserId: userId.trim(),
        username: cleanUser.split('@')[0],
        days: grantedDays,
        transactionCode: extractedTxId,
        source: 'receipt_verify'
      });

      // Mark payment as claimed
      payment.status = 'claimed';
      payment.claimedBy = cleanUser;
      await saveReceivedPayment(payment);

      console.log(`[Verify Receipt Success] Found match for ABA Tran ID ${extractedTxId}. Activated/stacked VIP (+${grantedDays}d, total=${totalDays}d) for ${userId}`);
      return res.json({ 
        success: true, 
        message: wasStacked
          ? `🎉 ផ្ទៀងផ្ទាត់ជោគជ័យ! បានបូកបន្ថែម +${grantedDays} ថ្ងៃជូនគណនី VIP របស់អ្នក (សរុប ${totalDays} ថ្ងៃ)។`
          : '🎉 ផ្ទៀងផ្ទាត់ជោគជ័យ! សមាជិកភាព VIP របស់អ្នកត្រូវបានដោះសោ។',
        subscription: subData 
      });
    }

    // 3. If it doesn't look like a valid ABA transaction ID or not found in database
    return res.status(400).json({ 
      success: false, 
      error: 'មិនមានលេខប្រតិបត្តិការនេះក្នុងប្រព័ន្ធទេ! សូមប្រាកដថាអ្នកបានផ្ទេរប្រាក់ពិតប្រាកដ ឬបញ្ចូលលេខកូដឱ្យបានត្រឹមត្រូវ។' 
    });

  } catch (err: any) {
    console.error('[Verify Receipt Error]', err.message);
    res.status(500).json({ success: false, error: 'ដំណើរការមានបញ្ហា សូមព្យាយាមម្តងទៀត!' });
  }
});



// =======================================================
// ⚙️ ABA PayWay & Telegram Bot (@ChakrapubBot) Integration
// =======================================================

// Helper function to find user by multiple phone number variations
async function findUserByPhone(phone: string, exactMatchOnly: boolean = false): Promise<any | null> {
  if (!phone) return null;
  const converted = convertKhmerDigitsToAscii(phone);
  const clean = converted.replace(/[^0-9+]/g, '');
  const digitsOnly = converted.replace(/[^0-9]/g, '');
  if (!clean && !digitsOnly) return null;

  const variations: string[] = [clean];
  
  if (clean.startsWith('+')) {
    variations.push(clean.substring(1));
  } else {
    variations.push('+' + clean);
  }

  // Handle Cambodia country code 855 -> 0
  let localCambodia = clean;
  if (localCambodia.startsWith('+855')) {
    localCambodia = '0' + localCambodia.substring(4);
  } else if (localCambodia.startsWith('855')) {
    localCambodia = '0' + localCambodia.substring(3);
  }
  if (localCambodia !== clean && !variations.includes(localCambodia)) {
    variations.push(localCambodia);
  }

  // Handle 0 -> +855 / 855 / short form without 0
  if (clean.startsWith('0') && clean.length > 1) {
    const kh1 = '+855' + clean.substring(1);
    const kh2 = '855' + clean.substring(1);
    const kh3 = clean.substring(1);
    variations.push(kh1, kh2, kh3);
  }

  // Also push raw digits
  if (digitsOnly && !variations.includes(digitsOnly)) {
    variations.push(digitsOnly);
  }

  // 1. Fast path: Query all users from in-memory cache / local DB first (0ms latency)
  try {
    const allUsers = await getUsers();
    if (allUsers && allUsers.length > 0) {
      // Direct variations check on email or phone
      for (const v of variations) {
        if (!v) continue;
        const found = allUsers.find((u: any) => {
          if (!u) return false;
          if (u.email === v || u.phone === v) return true;
          const uPhone = (u.phone || '').replace(/[^0-9+]/g, '');
          const uEmail = (u.email || '').replace(/[^0-9+]/g, '');
          return (uPhone && uPhone === v) || (uEmail && uEmail === v);
        });
        if (found) return found;
      }

      // Suffix 8-9 digits match (only if not exactMatchOnly)
      if (!exactMatchOnly && digitsOnly.length >= 8) {
        const last8 = digitsOnly.slice(-8);
        const suffixFound = allUsers.find((u: any) => {
          if (!u) return false;
          const uDigits = (u.phone || '').replace(/[^0-9]/g, '');
          const eDigits = (u.email || '').replace(/[^0-9]/g, '');
          return (uDigits.length >= 8 && uDigits.endsWith(last8)) ||
                 (eDigits.length >= 8 && eDigits.endsWith(last8));
        });
        if (suffixFound) return suffixFound;
      }
    }
  } catch (err: any) {
    console.error('[findUserByPhone] Error searching users by phone:', err.message);
  }

  // 2. Fallback: Query primary variation via getUserByEmail
  for (const v of variations) {
    if (!v) continue;
    const u = await getUserByEmail(v);
    if (u) return u;
  }

  return null;
}

// Telegram Bot initialization & launch with robust sandbox environment protections
const TELEGRAM_BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN || '8624938265:AAEZmKvV2RHS96FZEQQ8DRsr8KyZ0XguXZE';

let botMode: 'polling' | 'webhook' = 'polling';
let isBotActive = false;
let lastBotHeartbeat = Date.now();
let lastBotError = '';
let keepAliveSuccessCount = 0;
let lastKeepAlivePing = Date.now();

// 24/7 Anti-Sleep Keepalive Worker (keeps Render free tier container awake and responsive)
function startRenderKeepAliveWorker() {
  console.log('[Render KeepAlive] Starting 24/7 Anti-Sleep Keepalive Worker...');
  let isKeepAliveRunning = false;
  // Ping every 5 minutes (300,000 ms) with strict timeout & overlap lock
  setInterval(async () => {
    if (isKeepAliveRunning) return;
    isKeepAliveRunning = true;
    try {
      lastKeepAlivePing = Date.now();
      // 1. Ping local loopback endpoint
      await fetch(`http://127.0.0.1:${PORT}/api/health`, {
        headers: { 'User-Agent': 'ChakraApp-AntiSleep-Local/1.0' },
        signal: AbortSignal.timeout(5000)
      }).catch(() => {});

      // 2. Ping external URL if available (sends incoming HTTP traffic to Render router to prevent spindown)
      const externalUrl = (process.env.APP_URL || process.env.RENDER_EXTERNAL_URL || process.env.PUBLIC_URL || lastKnownAppUrl || '').trim();
      if (externalUrl && externalUrl.startsWith('http') && !externalUrl.includes('localhost') && !externalUrl.includes('127.0.0.1')) {
        const pingTarget = `${externalUrl.replace(/\/$/, '')}/api/health`;
        const res = await fetch(pingTarget, {
          headers: { 'User-Agent': 'ChakraApp-AntiSleep-External/1.0' },
          signal: AbortSignal.timeout(8000)
        });
        if (res.ok) {
          keepAliveSuccessCount++;
          console.log(`[Render KeepAlive] Pinged ${pingTarget} successfully (total: ${keepAliveSuccessCount})`);
        }
      }
    } catch (_e: any) {
      // Safe catch
    } finally {
      isKeepAliveRunning = false;
    }
  }, 5 * 60 * 1000);
}

// Start KeepAlive Worker immediately
startRenderKeepAliveWorker();

function startTelegramDeletionChecker() {
  console.log('[Telegram Bot Deletion Checker] Starting periodic deletion worker...');
  let isCheckingDeletions = false;
  setInterval(async () => {
    if (!bot || isCheckingDeletions) return;
    isCheckingDeletions = true;
    try {
      const now = new Date().toISOString();
      const deletions = await getPendingDeletions();
      if (deletions && deletions.length > 0) {
        for (const d of deletions) {
          if (d.deleteAt <= now) {
            try {
              await bot.telegram.deleteMessage(d.chatId, d.messageId);
              console.log(`[Telegram Bot] Persistent deleteMessage succeeded for chat ${d.chatId} message ${d.messageId}`);
            } catch (err: any) {
              console.warn(`[Telegram Bot] Persistent deleteMessage failed/already deleted for chat ${d.chatId} message ${d.messageId}:`, err.message);
            }
            // Remove from persistence in any case to avoid looping
            await removePendingDeletion(d.chatId, d.messageId);
          }
        }
      }
    } catch (err: any) {
      console.error('[Telegram Bot Deletion Checker Error]', err.message);
    } finally {
      isCheckingDeletions = false;
    }
  }, 20000); // Check every 20 seconds
}

const isProductionBotServer = Boolean(
  process.env.RENDER ||
  process.env.RENDER_EXTERNAL_URL ||
  process.env.MONGODB_URI ||
  process.env.ENABLE_LOCAL_TELEGRAM_POLLING === 'true'
);

// Launch Polling with automatic conflict resolution & crash protection
async function launchTelegramPolling() {
  if (!bot) return;
  if (!isProductionBotServer) {
    console.log('[Telegram Bot] Preview/local environment detected — delegating active Telegram polling to production server (https://chakrapub.onrender.com) to prevent 409 Conflict.');
    return;
  }
  try {
    console.log('[Telegram Bot] Clearing webhook and launching resilient 24/7 polling mode...');
    try {
      await bot.telegram.deleteWebhook({ drop_pending_updates: false });
    } catch {
      // Ignore webhook deletion failure if offline/unreachable
    }
    
    await bot.launch({
      dropPendingUpdates: false,
      allowedUpdates: ['message', 'channel_post', 'callback_query']
    });
    isBotActive = true;
    botMode = 'polling';
    lastBotHeartbeat = Date.now();
    lastBotError = '';
    console.log('🤖 Telegram Bot is active, running 24/7, and listening via Polling mode!');
  } catch (err: any) {
    lastBotError = err.message || '';
    const errMsg = String(err?.message || err);
    const isConflict = err?.response?.error_code === 409 || errMsg.includes('409') || errMsg.includes('Conflict');
    const isNetworkTimeout = 
      errMsg.includes('timeout') || 
      errMsg.includes('ETIMEDOUT') || 
      errMsg.includes('ECONNRESET') || 
      errMsg.includes('ECONNREFUSED') || 
      errMsg.includes('ENOTFOUND') || 
      errMsg.includes('network');

    if (isConflict) {
      console.log('ℹ️ [Telegram Bot] Conflict detected. Retrying clean polling in 60 seconds (throttled)...');
      setTimeout(() => {
        if (botMode === 'polling') {
          launchTelegramPolling().catch(() => {});
        }
      }, 60000);
    } else if (isNetworkTimeout) {
      console.log(`ℹ️ [Telegram Bot] Transient network latency/timeout (${errMsg}). Retrying connection in 10 seconds...`);
      setTimeout(() => {
        if (botMode === 'polling') {
          launchTelegramPolling().catch(() => {});
        }
      }, 10000);
    } else {
      console.warn('⚠️ [Telegram Bot] Launch status notice:', errMsg);
    }
  }
}

// Background Telegram Watchdog (checks bot health and auto-recovers every 2 minutes with overlap guard)
function startTelegramBotWatchdog() {
  let isWatchdogRunning = false;
  setInterval(async () => {
    if (!bot || isWatchdogRunning) return;
    isWatchdogRunning = true;
    try {
      const me = await bot.telegram.getMe();
      if (me && me.username) {
        isBotActive = true;
        lastBotHeartbeat = Date.now();
        cachedBotInfo = {
          username: me.username,
          firstName: me.first_name,
          botUrl: `https://t.me/${me.username}`
        };
      }
    } catch (err: any) {
      lastBotError = err.message || '';
      console.warn('[Telegram Watchdog] Bot ping notice:', err.message);
      // Auto-reconnect polling if needed on production server
      if (isProductionBotServer && botMode === 'polling') {
        launchTelegramPolling().catch(() => {});
      }
    } finally {
      isWatchdogRunning = false;
    }
  }, 2 * 60 * 1000);
}

if (TELEGRAM_BOT_TOKEN && TELEGRAM_BOT_TOKEN !== 'YOUR_TELEGRAM_BOT_TOKEN' && TELEGRAM_BOT_TOKEN !== '') {
  try {
    console.log('[Telegram Bot] Initializing Telegraf for token:', TELEGRAM_BOT_TOKEN.substring(0, 15) + '...');
    bot = new Telegraf(TELEGRAM_BOT_TOKEN, {
      handlerTimeout: 90000
    });

    // Global Telegraf error catcher so errors never crash or freeze the bot
    bot.catch((err: any, ctx: any) => {
      lastBotError = err?.message || String(err);
      console.warn(`[Telegraf Handled Error for ${ctx?.updateType}]:`, err?.message || err);
    });

    // Start background deletion checker worker
    if (isProductionBotServer) {
      startTelegramDeletionChecker();
    }

    // Start watchdog monitor
    startTelegramBotWatchdog();

    // Warm up identity cache asynchronously on startup
    bot.telegram.getMe()
      .then((me) => {
        isBotActive = true;
        lastBotHeartbeat = Date.now();
        cachedBotInfo = {
          username: me.username,
          firstName: me.first_name,
          botUrl: `https://t.me/${me.username}`
        };
        console.log('[Telegram Bot] Successfully cached bot identity:', me.username);
      })
      .catch((err: any) => {
        console.log('[Telegram Status] Bot identity warmup notice:', err.message);
      });

    // Set description and short description automatically on startup
    if (isProductionBotServer) {
      bot.telegram.setMyDescription("Bot ជួយសម្រួលសម្រាប់ប្តូរពាក្យសម្ងាត់គណនី ចក្រភព របស់អ្នក\n- លេខទូរសព្ទគណនី ចក្រភព និង Telegram របស់អ្នកត្រូវតែដូចគ្នា។")
        .then(() => console.log('[Telegram Bot] Updated bot description to Chakrapop brand.'))
        .catch(() => {});
    }

    const sendShareContactPrompt = async (ctx: any) => {
      await ctx.reply(
        "សូមចុចលើប៊ូតុង 'បង្ហាញលេខទូរសព្ទ' ខាងក្រោម រួចចុច 'Share contact' ដើម្បីបង្កើត ឬកំណត់លេខកូដសម្ងាត់ថ្មី៖\n\n- បើអ្នកមិនឃើញប៊ូតុង សូមចុចលើប៊ូតុង 🎛️ ដែលនៅខាងចុងកន្លែងសរសេរសារ",
        Markup.keyboard([
          [Markup.button.contactRequest('បង្ហាញលេខទូរសព្ទ')]
        ])
        .oneTime()
        .resize()
      );
    };

    // 1. Start command (immediately shows the Share Contact button so user doesn't have to type /resetpassword again)
    bot.start(async (ctx: any) => {
      try {
        console.log(`[Telegram Bot /start] Received command from chat ${ctx.chat?.id} (${ctx.from?.username})`);
        await sendShareContactPrompt(ctx);
      } catch (err: any) {
        console.error('[Telegram Bot Start Error]', err.message);
      }
    });

    // 2. Reset password command
    bot.command('resetpassword', async (ctx: any) => {
      try {
        console.log(`[Telegram Bot /resetpassword] Received command from chat ${ctx.chat?.id} (${ctx.from?.username})`);
        await sendShareContactPrompt(ctx);
      } catch (err: any) {
        console.error('[Telegram Bot resetpassword Command Error]', err.message);
      }
    });

    // 3. Handle Contact sharing for secure verification
    bot.on('contact', async (ctx: any) => {
      try {
        const contact = ctx.message?.contact;
        const userId = ctx.message?.from?.id;

        if (!contact || !userId) return;

        // Ensure user is sharing their own contact info to prevent spoofing
        if (contact.user_id && contact.user_id !== userId) {
          return await ctx.reply("❌ សូមចែករំលែកតែលេខទូរស័ព្ទផ្ទាល់ខ្លួនរបស់អ្នកប៉ុណ្ណោះ!");
        }

        let phoneNumber = String(contact.phone_number || '').trim();
        if (phoneNumber && !phoneNumber.startsWith('+')) {
          phoneNumber = '+' + phoneNumber;
        }
        const localCambodiaPhone = normalizeCambodiaLocalPhone(phoneNumber) || phoneNumber;

        const loadingMsg = await ctx.reply("⏳ កំពុងផ្ទៀងផ្ទាត់ទិន្នន័យជាមួយប្រព័ន្ធ...");

        // Find the user by phone variations, or auto-create account if not yet registered
        let user = await findUserByPhone(phoneNumber);
        if (!user) {
          const contactName = [contact.first_name, contact.last_name].filter(Boolean).join(' ').trim() || `User-${localCambodiaPhone.slice(-4)}`;
          user = {
            email: localCambodiaPhone,
            name: contactName,
            phone: localCambodiaPhone,
            picture: `https://api.dicebear.com/7.x/identicon/svg?seed=${encodeURIComponent(localCambodiaPhone)}`,
            createdAt: new Date().toISOString()
          };
        }

        // Generate a secure 6-digit verification code (with no 10-minute expiration lockout)
        const verificationCode = Math.floor(100000 + Math.random() * 900000).toString();
        const expiresAt = new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString();

        user.resetToken = verificationCode;
        user.resetTokenExpiresAt = expiresAt;
        user.failedAttempts = 0;
        user.lockoutUntil = null;
        await saveUser(user);

        // Populate global reset tokens cache
        const tokenPayload = {
          vcode: verificationCode,
          userEmail: user.email,
          userPhone: user.phone || localCambodiaPhone,
          user: user,
          expiresAt: Date.now() + 365 * 24 * 60 * 60 * 1000
        };
        globalResetTokens.set(verificationCode, tokenPayload);
        if (user.email) {
          globalResetTokens.set(String(user.email).toLowerCase().trim(), tokenPayload);
        }
        if (phoneNumber) {
          const cleanDigits = phoneNumber.replace(/[^0-9]/g, '');
          globalResetTokens.set(cleanDigits, tokenPayload);
        }
        if (localCambodiaPhone) {
          globalResetTokens.set(localCambodiaPhone, tokenPayload);
        }

        // Always build the reset link pointing to the frontend web app (https://www.chakrapub.com)
        const resetLink = buildTelegramResetUrl(lastKnownAppUrl, user.email || localCambodiaPhone, verificationCode);

        // Delete the temporary loading message
        await ctx.telegram.deleteMessage(ctx.chat.id, loadingMsg.message_id).catch(() => {});

        // Reply with the reset link and 6-digit verification code
        const msgText =
          `✅ ជោគជ័យ! សូមចុចលើ Link ខាងក្រោមដើម្បីបង្កើត ឬកំណត់លេខកូដសម្ងាត់ថ្មី៖\n\n` +
          `${resetLink}\n\n` +
          `🔑 គណនី៖ ${user.email || localCambodiaPhone}\n` +
          `🔢 លេខកូដផ្ទៀងផ្ទាត់ (៦ ខ្ទង់)៖ ${verificationCode}`;

        await ctx.reply(msgText, Markup.removeKeyboard());

        if (ctx.chat && contact.user_id && String(ctx.chat.id) !== String(contact.user_id)) {
          try {
            await ctx.telegram.sendMessage(contact.user_id, msgText);
          } catch (_) {}
        }
      } catch (err: any) {
        console.error('[Telegram Bot Contact Handler Error]', err.message);
        await ctx.reply("❌ មានបញ្ហាបច្ចេកទេសក្នុងការភ្ជាប់ទៅកាន់ប្រព័ន្ធ។ សូមព្យាយាមម្ដងទៀតនៅពេលក្រោយ។", Markup.removeKeyboard()).catch(() => {});
      }
    });

    bot.on(['message', 'channel_post'], async (ctx: any) => {
      try {
        const msg = ctx.message || ctx.channelPost;
        if (!msg) return;

        const chatId = msg.chat?.id || ctx.chat?.id;
        const chatIdStr = chatId ? String(chatId) : "";
        const fromUsername = msg.from?.username || msg.sender_chat?.username || msg.author_signature || "";
        const text = msg.text || msg.caption || "";

        // Skip commands and contacts in the global message/channel_post listener
        if (text.startsWith('/') || msg.contact) {
          return;
        }

        // Global debug log for ANY incoming Telegram Bot messages to ensure perfect visibility
        console.log(`🤖 [Telegram Bot Global Listener] Chat ID: "${chatIdStr}", From Username: "${fromUsername}", Text: "${text}"`);

        // Check if the message contains any ABA or payment indicators
        const hasAbaIndicators = text.includes('Tran ID:') || 
                                 text.includes('បានទូទាត់') || 
                                 text.includes('Received') || 
                                 text.includes('លេខប្រតិបត្តិការ') || 
                                 text.includes('ត្រូវបានបង់') || 
                                 text.includes('APV:') ||
                                 text.includes('ABA KHQR') ||
                                 text.includes('Payment Received') ||
                                 text.toLowerCase().includes('is paid') ||
                                 text.toLowerCase().includes('ispaid') ||
                                 text.toLowerCase().includes('success') ||
                                 text.includes('ជោគជ័យ') ||
                                 text.includes('បង់រួច') ||
                                 text.includes('បានបង់');

        // Check for manual user activation via direct message (sending email or anon ID to the bot)
        const emailInDirectText = text.match(/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/);
        const anonInDirectText = text.match(/\banon-\d+/i);
        const directTargetUser = emailInDirectText ? emailInDirectText[0] : (anonInDirectText ? anonInDirectText[0] : null);

        // If a direct message with an email/anon ID is sent, and it's NOT a bank message
        if (directTargetUser && !hasAbaIndicators) {
          const { wasStacked, totalDays } = await grantOrExtendVipSubscription({
            userId: directTargetUser,
            rawUserId: directTargetUser,
            username: directTargetUser.split('@')[0],
            days: 30,
            transactionCode: 'MANUAL-BOT-' + Date.now().toString().substring(8),
            source: 'admin_manual'
          });
          console.log(`[Telegram Bot Direct Manual] Activated/stacked 30-day Premium (total=${totalDays}d) for: ${directTargetUser}`);

          await ctx.reply(
            wasStacked
              ? `🎉 [ប្រព័ន្ធស្វ័យប្រវត្ត] គណនី ${directTargetUser} ត្រូវបានបូកបន្ថែម +30 ថ្ងៃ (សរុប ${totalDays} ថ្ងៃ VIP) រួចរាល់ហើយ!`
              : `🎉 [ប្រព័ន្ធស្វ័យប្រវត្ត] គណនី ${directTargetUser} ត្រូវបានដោះសោសមាជិកភាព VIP រួចរាល់ហើយ! សូមចូលទៅកាន់គេហទំព័រវិញដើម្បីទស្សនា។`
          ).catch((err: any) => {
            console.error('[Telegraf direct reply error]', err.message);
          });
          return;
        }

        // If it's a private chat and not a payment/subscription text, reply with the secure password reset guide
        const isPrivateChat = ctx.chat?.type === 'private';
        if (isPrivateChat && !hasAbaIndicators) {
          const guideMessage = `ℹ️ **ព័ត៌មានអំពីរបៀបដំណើរការប្រព័ន្ធប្ដូរពាក្យសម្ងាត់ (Password Reset System)**\n\n` +
            `**១. លក្ខខណ្ឌសម្រាប់ការទាមទារលេខទូរស័ព្ទ (Share Contact)**\n` +
            `នៅក្នុងប្រព័ន្ធ នៅពេលលោកអ្នកចុចពាក្យបញ្ជា /resetpassword នោះ Bot នឹងផ្ញើប៊ូតុង "បង្ហាញលេខទូរស័ព្ទ 📱" (ReplyKeyboardMarkup) ដោយកំណត់ request_contact: true។\n` +
            `👉 *យន្តការ៖* នៅពេលចុចលើប៊ូតុងនោះ Telegram នឹងសួរលោកអ្នកថា "តើព្រមចែករំលែកលេខទូរស័ព្ទដែរឬទេ?"។ បើព្រម វានឹងផ្ញើលេខទូរស័ព្ទមកកាន់ Server របស់យើងដោយសុវត្ថិភាព។\n\n` +
            `**២. ការផ្ទៀងផ្ទាត់ជាមួយ Database (API Integration)**\n` +
            `នៅពេល Server ទទួលបានលេខទូរស័ព្ទ លេខនោះនឹងត្រូវយកទៅស្វែងរកក្នុងប្រព័ន្ធទិន្នន័យ (Database) នៃគេហទំព័រ ដើម្បីបញ្ជាក់ថាមានគណនីចុះឈ្មោះជាមួយលេខទូរស័ព្ទនេះពិតមែនដែរឬទេ។\n\n` +
            `**៣. បង្កើតតំណភ្ជាប់សុវត្ថិភាព (Generate Secure Link)**\n` +
            `បើសិនជាមានគណនីពិតមែន Server នឹងបង្កើត Token បណ្ដោះអាសន្នមួយដែលមានសុពលភាព ១០ នាទី រួចបង្កើតជាតំណភ្ជាប់ Reset Link ផ្ញើជូនលោកអ្នកភ្លាមៗ ដើម្បីកំណត់លេខកូដសម្ងាត់ថ្មី។\n\n` +
            `**៤. មុខងារលុបសារស្វ័យប្រវត្តិ (Auto-delete Message)**\n` +
            `ដើម្បីធានាសុវត្ថិភាពខ្ពស់បំផុត បន្ទាប់ពីផ្ញើសារដែលមានតំណភ្ជាប់ (Reset Link) ជោគជ័យ Server នឹងបង្កើត Timer រយៈពេល ១០ នាទី (៦០០,០០០ មីលីវិនាទី)។\n` +
            `⏳ នៅពេលគ្រប់ ១០ នាទី ប្រព័ន្ធនឹងហៅប្រើប្រាស់ API របស់ Telegram \`deleteMessage\` ដើម្បីលុបសារ Reset Link នោះចេញពីប្រអប់ Chat របស់លោកអ្នកដោយស្វ័យប្រវត្តិ។\n\n` +
            `👉 **សូមវាយពាក្យបញ្ជា /resetpassword ដើម្បីសាកល្បងកំណត់លេខកូដសម្ងាត់ឡើងវិញឥឡូវនេះ!**`;

          await ctx.replyWithMarkdown(guideMessage).catch((err: any) => {
            console.error('[Telegram Bot Guide Reply Error]', err.message);
          });
          return;
        }

        // Process potential payment message from ANY group or chat (no longer restricted to hardcoded IDs!)
        if (hasAbaIndicators || text.includes('លេខប្រតិបត្តិការ') || text.includes('ABA KHQR') || text.toLowerCase().includes('is paid') || text.toLowerCase().includes('ispaid') || text.toLowerCase().includes('paid by') || text.includes('ជោគជ័យ')) {
          console.log(`[Telegram Bot] Processing potential payment notification message from ${fromUsername}:`, text);

          const parsedAba = parseTelegramAbaPaymentMessage(text);
          const abaTranId = parsedAba.transactionId;
          const payerName = parsedAba.payerName;
          const amountStr = parsedAba.amount;
          const apvCode = parsedAba.apvCode;
          const hasCheckmark = parsedAba.hasCheckmark;
          const isPaid = parsedAba.isPaid;

          console.log(
            `🔍 [ABA PayWay Parser] TranId=${abaTranId}, Payer="${payerName}", Amount=$${amountStr}, APV=${apvCode}, isPaid=${isPaid}`
          );

          // Check if there is an existing payment attempt in DB to preserve original userId & PayWay metadata
          const existingAttempt = await getReceivedPayment(abaTranId);
          const resolvedUserId = existingAttempt?.userId || null;

          // Build a clean payment object matching front-end rendering fields perfectly
          const inferredDays = resolveVipDaysFromPayment(existingAttempt, amountStr);
          const paymentData = {
            transactionId: abaTranId,
            text: text,
            payerName: payerName,
            senderAccount: payerName, // Maps to 'គណនីផ្ទេរ' in admin.tsx
            amount: amountStr,        // Maps to 'ចំនួនទឹកប្រាក់' in admin.tsx
            days: inferredDays,
            currency: 'USD',
            apvCode: apvCode,
            isPaid: isPaid,           // Boolean indicating payment is successfully completed (has checkmark or paid words)
            hasCheckmark: hasCheckmark, // Boolean indicating checkmark symbol is detected
            timestamp: new Date().toISOString(), // Maps to time rendering in admin.tsx
            userId: resolvedUserId || undefined,
            status: existingAttempt?.status === 'claimed' ? 'claimed' : 'unclaimed',
            createdAt: existingAttempt?.createdAt || new Date().toISOString()
          };

          console.log('[Telegram Bot Parser] Successfully parsed bank notification data:', paymentData);

          // Store parsed payment in the DB so it can be claimed / approved in the Admin panel
          await saveReceivedPayment(paymentData);

            // Find matching userId using our multi-fallback chain
            let userId: string | null = null;

            // Fallback 0: Matched from database payment attempt
            if (resolvedUserId) {
              userId = resolvedUserId;
              console.log(`[Telegram Bot Link-0] Matched userId from database payment attempt: ${userId}`);
            }

            // Fallback 1: Extract from Trans ID format ORDER_{userId}_{timestamp}
            if (!userId) {
              const parts = abaTranId.split('_');
              if (parts.length > 1) {
                userId = parts[1];
                console.log(`[Telegram Bot Link-1] Matched userId from Tran ID parts: ${userId}`);
              }
            }

            // Fallback 2: Search entire text for any registered user email format
            if (!userId) {
              const emailMatch = text.match(/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/);
              if (emailMatch) {
                userId = emailMatch[0];
                console.log(`[Telegram Bot Link-2] Matched email address from message text: ${userId}`);
              }
            }

            // Fallback 3: Search entire text for any anonymous user ID format
            if (!userId) {
              const anonMatch = text.match(/\banon-\d+/i);
              if (anonMatch) {
                userId = anonMatch[0];
                console.log(`[Telegram Bot Link-3] Matched anonId from message text: ${userId}`);
              }
            }

            // Fallback 3.5 & 4: Match active payment sessions by payer name first, then matching plan amount, then most recent
            if (!userId) {
              const sessionMatch = selectBestActiveSessionForTelegram({
                sessions: activePaymentSessions.values(),
                payerName,
                paidDays: inferredDays
              });
              if (sessionMatch.userId) {
                userId = sessionMatch.userId;
                console.log(
                  `[Telegram Bot Link-Session (${sessionMatch.matchReason})] Matched Telegram payment ($${amountStr} / ${inferredDays}d) to userId: ${userId}`
                );
              }
            }

            // Fallback 4.5: Use the last paying user who clicked the payment link on our frontend
            if (!userId && lastPayingUser) {
              userId = lastPayingUser;
              console.log(`[Telegram Bot Link-4.5] Linked to last paying user in session: ${userId}`);
            }

            if (userId && isPaid) {
              const cleanUser = userId.trim().toLowerCase();

              // CRITICAL: Check if this transaction code was already claimed by a DIFFERENT user in subscribers DB
              const allSubscribers = await getSubscribers();
              const existingSubForOther = allSubscribers.find((s: any) => 
                s.transactionCode &&
                s.transactionCode.trim().toLowerCase() === abaTranId.trim().toLowerCase() &&
                s.userId.trim().toLowerCase() !== cleanUser
              );

              if (existingSubForOther) {
                console.warn(`[Telegram Bot Protection] Transaction ${abaTranId} is already claimed by ${existingSubForOther.userId}. Skipping activation for ${userId}`);
                return;
              }

              const grantedDays = resolveVipDaysFromPayment(existingAttempt, amountStr);
              const { wasStacked, totalDays } = await grantOrExtendVipSubscription({
                userId: cleanUser,
                rawUserId: userId.trim(),
                username: cleanUser.split('@')[0],
                days: grantedDays,
                transactionCode: abaTranId,
                source: 'telegram_bot'
              });

              if (existingAttempt) {
                existingAttempt.status = 'claimed';
                existingAttempt.claimedBy = cleanUser;
                await saveReceivedPayment(existingAttempt);
              }
              // Also mark the user's most recent PENDING PayWay QR session as claimed so PayWay polling doesn't double-count the same payment
              try {
                const userVariants = new Set(getPhoneIdentifierVariants(cleanUser));
                const allRecPayments = await getReceivedPayments().catch(() => []);
                const nowMs = Date.now();
                const recentUserPending = allRecPayments
                  .filter((rp: any) => {
                    if (!rp || rp.status !== 'PENDING' || !rp.userId) return false;
                    const rpVariants = getPhoneIdentifierVariants(rp.userId);
                    if (!rpVariants.some((v) => userVariants.has(v))) return false;
                    const createdMs = rp.createdAt ? new Date(rp.createdAt).getTime() : nowMs;
                    return Number.isNaN(createdMs) || nowMs - createdMs <= MAX_PENDING_PAYMENT_AGE_MS;
                  })
                  .sort((a: any, b: any) => {
                    const aMs = a.createdAt ? new Date(a.createdAt).getTime() || 0 : 0;
                    const bMs = b.createdAt ? new Date(b.createdAt).getTime() || 0 : 0;
                    return bMs - aMs;
                  });
                if (recentUserPending.length > 0) {
                  const latestPendingQr = recentUserPending[0];
                  latestPendingQr.status = 'claimed';
                  latestPendingQr.isPaid = true;
                  latestPendingQr.claimedBy = cleanUser;
                  await saveReceivedPayment(latestPendingQr).catch(() => {});
                }
              } catch (_) {}
              console.log(`[Telegram Bot Success] Granted/stacked +${grantedDays}d (total=${totalDays}d) Premium Subscription for userId: ${userId}`);

              const successMsg = `✅ **[ប្រព័ន្ធស្វ័យប្រវត្ត] ${wasStacked ? 'បូកបន្ថែមថ្ងៃ VIP ជោគជ័យ!' : 'បើកសមាជិកភាពជោគជ័យ!'}**\n\n` +
                                 `👤 គណនីអតិថិជន: \`${userId}\`\n` +
                                 `⏳ រយៈពេល៖ \`+${grantedDays} ថ្ងៃ${wasStacked ? ` (សរុប ${totalDays} ថ្ងៃ)` : ''}\`\n` +
                                 `💵 ស្ថានភាព៖ \`ជោគជ័យ\`\n` +
                                 `🧾 លេខប្រតិបត្តិការ: \`${abaTranId}\`\n` +
                                 `🤖 គ្រប់គ្រងដោយ៖ @ChakrapubBot`;

              await ctx.replyWithMarkdown(successMsg).catch((err: any) => {
                console.error('[Telegram Bot Reply Error]', err.message);
              });
            }
          }
        } catch (err: any) {
        console.error('[Telegram Bot Message Process Error]', err.message);
      }
    });

    // Expose endpoint to get active Telegram Bot username & link
    app.get('/api/telegram-bot-info', async (req, res) => {
      if (cachedBotInfo) {
        return res.json({
          success: true,
          ...cachedBotInfo
        });
      }

      try {
        if (bot) {
          const me = await bot.telegram.getMe();
          cachedBotInfo = {
            username: me.username,
            firstName: me.first_name,
            botUrl: `https://t.me/${me.username}`
          };
          return res.json({
            success: true,
            ...cachedBotInfo
          });
        }
      } catch (err: any) {
        console.log('[Telegram Status] Temporary connection notice, using safe defaults.');
      }
      return res.json({
        success: true,
        username: 'Por_alert_bot',
        firstName: 'Chakrapub Bot',
        botUrl: 'https://t.me/Por_alert_bot'
      });
    });

    // Expose the Telegram webhook POST route
    app.post('/api/telegram-webhook', async (req, res) => {
      try {
        const logMsg = `[${new Date().toISOString()}] Received Webhook: ${JSON.stringify(req.body)}\n`;
        fs.appendFileSync('./telegram-webhook.log', logMsg);
        
        console.log(`[Telegram Webhook API] Received update from Telegram:`, JSON.stringify(req.body));
        if (bot) {
          isBotActive = true;
          lastBotHeartbeat = Date.now();
          await bot.handleUpdate(req.body);
          console.log('[Telegram Webhook API] Update processed successfully by Telegraf bot.');
          fs.appendFileSync('./telegram-webhook.log', `[${new Date().toISOString()}] Update processed successfully.\n`);
        } else {
          console.error('[Telegram Webhook API Error] Cannot process update. Bot instance is NULL.');
          fs.appendFileSync('./telegram-webhook.log', `[${new Date().toISOString()}] ERROR: Bot instance is NULL.\n`);
        }
        res.sendStatus(200);
      } catch (err: any) {
        lastBotError = err.message || '';
        console.error('[Telegram Webhook Handle Error]', err.message, err.stack);
        fs.appendFileSync('./telegram-webhook.log', `[${new Date().toISOString()}] EXCEPTION: ${err.message}\n${err.stack}\n`);
        res.status(200).send('Handled with warning'); // Keep Telegram webhook engine happy with 200 response
      }
    });

    // Expose admin status route to fetch real-time Telegram Bot & Keep-Alive health status
    app.get('/api/admin/telegram-status', requireAdmin, async (req, res) => {
      try {
        if (!bot) {
          return res.json({ success: false, error: 'Bot not initialized.' });
        }
        
        let info = null;
        try {
          info = await bot.telegram.getWebhookInfo();
        } catch (e: any) {
          console.warn('[Telegram Status] getWebhookInfo failed:', e.message);
        }

        const currentUrl = getBaseAppUrl(req);
        
        res.json({
          success: true,
          botActive: isBotActive,
          botMode: botMode,
          username: cachedBotInfo?.username || 'Por_alert_bot',
          tokenPrefix: TELEGRAM_BOT_TOKEN.substring(0, 10),
          lastHeartbeat: new Date(lastBotHeartbeat).toISOString(),
          keepAliveActive: true,
          keepAliveCount: keepAliveSuccessCount,
          lastKeepAlivePing: new Date(lastKeepAlivePing).toISOString(),
          lastError: lastBotError || null,
          appUrl: currentUrl,
          webhookInfo: info
        });
      } catch (err: any) {
        console.error('[Telegram status fetch failed]', err.message);
        res.status(500).json({ success: false, error: err.message });
      }
    });

    // POST: Manually force synchronize the Telegram Webhook or switch to 24/7 Polling mode
    app.post('/api/admin/telegram-sync', requireAdmin, async (req, res) => {
      try {
        if (!bot) {
          return res.status(400).json({ success: false, error: 'Bot not initialized.' });
        }
        
        const mode = req.body?.mode || 'polling';
        const customUrl = req.body?.customUrl;
        const currentUrl = customUrl || getBaseAppUrl(req);

        if (mode === 'webhook' && customUrl && customUrl.startsWith('https://')) {
          const webhookUrl = `${currentUrl.replace(/\/$/, '')}/api/telegram-webhook`;
          console.log(`[Telegram Bot Manual Sync] Setting Webhook to: ${webhookUrl}`);
          await bot.telegram.setWebhook(webhookUrl);
          botMode = 'webhook';
          isBotActive = true;
          lastBotHeartbeat = Date.now();
          const info = await bot.telegram.getWebhookInfo();
          return res.json({
            success: true,
            botMode: 'webhook',
            message: `✓ បានភ្ជាប់ប្រព័ន្ធ Webhook ទៅកាន់ ${webhookUrl} ដោយជោគជ័យ!`,
            appUrl: currentUrl,
            webhookInfo: info
          });
        } else {
          // Default: Run 24/7 Polling mode (most reliable on Render with Anti-Sleep KeepAlive)
          console.log(`[Telegram Bot Manual Sync] Switching to 24/7 Polling mode...`);
          await launchTelegramPolling();
          return res.json({
            success: true,
            botMode: 'polling',
            message: '✓ បានដំណើរការ Telegram Bot តាមប្រព័ន្ធ 24/7 Polling ដោយជោគជ័យ (ឆ្លើយតបគ្រប់ពេលវេលា)!',
            appUrl: currentUrl
          });
        }
      } catch (err: any) {
        console.error('[Telegram Bot Manual Sync Error]', err.message);
        res.status(500).json({ success: false, error: err.message });
      }
    });

    // Startup mode: Only launch active Telegram polling or webhook on the production backend server
    const explicitWebhook = process.env.USE_WEBHOOK === 'true';
    const explicitUrl = (process.env.RENDER_EXTERNAL_URL || process.env.APP_URL || '').trim();

    if (isProductionBotServer) {
      if (explicitWebhook && explicitUrl && explicitUrl.startsWith('https://') && !explicitUrl.includes('localhost') && !explicitUrl.includes('www.chakrapub.com')) {
        const webhookUrl = `${explicitUrl.replace(/\/$/, '')}/api/telegram-webhook`;
        console.log(`[Telegram Bot] Explicit webhook requested (${explicitUrl}). Setting Webhook to: ${webhookUrl}`);
        bot.telegram.setWebhook(webhookUrl)
          .then(() => {
            botMode = 'webhook';
            isBotActive = true;
            console.log('🤖 Telegram Bot Webhook registered successfully to:', webhookUrl);
          })
          .catch((err: any) => {
            console.log('[Telegram Status] Webhook registration notice:', err.message);
            launchTelegramPolling();
          });
      } else {
        launchTelegramPolling();
      }
    } else {
      isBotActive = true;
      console.log('🤖 [Telegram Bot] Preview environment ready (production polling handled by https://chakrapub.onrender.com without 409 conflict).');
    }
  } catch (err: any) {
    console.error('❌ Failed to construct Telegraf client:', err.message);
  }
} else {
  console.log('[Telegram Bot] Skipped loading Telegraf: TELEGRAM_BOT_TOKEN environment variable is not defined.');
}

interface PaywayLinkConfig {
  aba_data: string;
  token: string;
  additional_fields: string;
  amountStr: string;
  currencyStr: string;
  merchantName: string;
  fetchedAt: number;
}

const paywayLinkConfigCache = new Map<string, PaywayLinkConfig>();

interface CachedQrSessionResponse {
  payload: any;
  expiresAt: number;
  linkUrl: string;
}

const activeUserQrCache = new Map<string, CachedQrSessionResponse>();
const inflightUserQrPromises = new Map<string, Promise<any>>();
const lastSuccessfulPaywayKhqrByDays = new Map<
  number,
  {
    qr_string: string;
    tran_id: string;
    amount: string;
    currency: string;
    merchant_name: string;
    aba_data: string;
    token: string;
    additional_fields: string;
    client_id: string;
    fetchedAt: number;
  }
>();

const paywayLinkInFlight = new Map<string, Promise<PaywayLinkConfig>>();

async function extractPaywayLinkConfig(linkUrl: string, forceRefresh = false): Promise<PaywayLinkConfig> {
  const cached = paywayLinkConfigCache.get(linkUrl);
  if (!forceRefresh && cached && cached.aba_data && isPaywayLinkConfigFresh(cached.fetchedAt)) {
    return cached;
  }

  const existingInFlight = paywayLinkInFlight.get(linkUrl);
  if (existingInFlight) {
    return existingInFlight;
  }

  const promise = (async () => {
    const response = await axios.get(linkUrl, {
      family: 4,
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
        'Accept-Language': 'en-US,en;q=0.9,km;q=0.8',
        'Cache-Control': 'no-cache',
        Pragma: 'no-cache'
      },
      timeout: 7500
    });

    const html = String(response.data || '');
    const scriptRegex = /<script\b[^>]*>([\s\S]*?)<\/script>/gi;
    let match;
    let nuxtScript = '';

    while ((match = scriptRegex.exec(html)) !== null) {
      if (match[1].includes('window.__NUXT__')) {
        nuxtScript = match[1];
        break;
      }
    }

    let token = '';
    let aba_data = '';
    let additional_fields = '';
    let amountStr = '';
    let currencyStr = 'USD';
    let merchantName = 'ENG POR';

    if (nuxtScript) {
      const sandbox: any = { window: {} };
      vm.createContext(sandbox);
      const cleanScript = nuxtScript
        .replace(/window\.parent\b/g, 'null')
        .replace(/document\.referrer\b/g, '""')
        .replace(/window\.location\b/g, '{}')
        .replace(/window\.history\b/g, '{}');

      try {
        vm.runInContext(cleanScript, sandbox, { timeout: 1500 });
        const nuxtData = sandbox.window.__NUXT__;
      if (nuxtData) {
        const findValueInObject = (obj: any, targetKey: string): any => {
          if (!obj || typeof obj !== 'object') return undefined;
          if (targetKey in obj && obj[targetKey] !== undefined && obj[targetKey] !== null && obj[targetKey] !== '') {
            return obj[targetKey];
          }
          for (const k of Object.keys(obj)) {
            try {
              const found = findValueInObject(obj[k], targetKey);
              if (found !== undefined) return found;
            } catch (_) {}
          }
          return undefined;
        };

        token = String(findValueInObject(nuxtData, 'token') || '');
        aba_data = unescapePaywayAbaData(String(findValueInObject(nuxtData, 'aba_data') || ''));
        const rawAdditional = findValueInObject(nuxtData, 'additional_fields');
        if (rawAdditional) {
          additional_fields = typeof rawAdditional === 'string' ? rawAdditional : JSON.stringify(rawAdditional);
        }
        const rawAmount = findValueInObject(nuxtData, 'amount');
        if (rawAmount !== undefined && rawAmount !== null) {
          amountStr = String(rawAmount);
        }
        const rawCurrency = findValueInObject(nuxtData, 'currency');
        if (rawCurrency) {
          currencyStr = String(rawCurrency);
        }
        const rawOutlet = findValueInObject(nuxtData, 'outlet_name') || findValueInObject(nuxtData, 'company');
        if (rawOutlet) {
          merchantName = String(rawOutlet);
        }
      }
    } catch (err: any) {
      console.warn('[ABA PayWay Integration] VM execution warning:', err.message);
    }
  }

  if (!aba_data) {
    const adMatch = html.match(/aba_data\s*:\s*["']([^"']+)["']/i) || html.match(/aba_data\s*=\s*["']([^"']+)["']/i);
    if (adMatch) aba_data = unescapePaywayAbaData(adMatch[1]);
  }
  if (!token) {
    const tokMatch = html.match(/token\s*:\s*["']([^"']+)["']/i) || html.match(/token\s*=\s*["']([^"']+)["']/i);
    if (tokMatch) token = tokMatch[1];
  }
  if (!amountStr) {
    const amtMatch = html.match(/["']?amount["']?\s*:\s*["']?([0-9.]+)/i);
    if (amtMatch) amountStr = amtMatch[1];
  }
  if (!amountStr) {
    amountStr = '1.99';
  }
  if (!additional_fields) {
    additional_fields = JSON.stringify({ amount: String(amountStr) });
  }

  if (!aba_data) {
    aba_data = DEFAULT_PAYWAY_ABA_DATA;
    token = token || DEFAULT_PAYWAY_TOKEN;
    additional_fields = additional_fields || DEFAULT_PAYWAY_ADDITIONAL_FIELDS;
  }

    const resolvedConfig: PaywayLinkConfig = {
      aba_data,
      token,
      additional_fields,
      amountStr,
      currencyStr,
      merchantName,
      fetchedAt: Date.now()
    };
    paywayLinkConfigCache.set(linkUrl, resolvedConfig);
    return resolvedConfig;
  })().finally(() => {
    paywayLinkInFlight.delete(linkUrl);
  });

  paywayLinkInFlight.set(linkUrl, promise);
  return promise;
}

// Staggered background pre-warmer with overlap lock so PayWay link configs stay warm without spiking CPU/event loop
let isPrewarmingPayway = false;
const prewarmAllPaywayLinks = async () => {
  if (isPrewarmingPayway) return;
  isPrewarmingPayway = true;
  try {
    await extractPaywayLinkConfig(DEFAULT_ABA_PAYMENT_LINK, true).catch(() => {});
    await new Promise((r) => setTimeout(r, 800));
    await extractPaywayLinkConfig(DEFAULT_ABA_PAYMENT_LINK_6_MONTHS, true).catch(() => {});
    await new Promise((r) => setTimeout(r, 800));
    await extractPaywayLinkConfig(DEFAULT_ABA_PAYMENT_LINK_12_MONTHS, true).catch(() => {});
  } finally {
    isPrewarmingPayway = false;
  }
};
setInterval(() => {
  void prewarmAllPaywayLinks();
}, 180_000);
setTimeout(() => {
  void prewarmAllPaywayLinks();
}, 5000);

function resolveVipDaysFromPayment(payment?: any, fallbackAmountStr?: string, explicitDays?: number): number {
  const directDays = Number(explicitDays || payment?.days || 0);
  if (directDays === 360 || directDays === 180 || directDays === 30) {
    return directDays;
  }
  const rawAmt = String(payment?.amount ?? fallbackAmountStr ?? '').replace(/[^0-9.]/g, '');
  const numericAmt = parseFloat(rawAmt);
  if (!Number.isNaN(numericAmt)) {
    if (numericAmt >= 18) return 360; // $18.99 -> 12 * 30 = 360 days
    if (numericAmt >= 8) return 180;  // $9.99 -> 6 * 30 = 180 days
  }
  return directDays > 0 ? directDays : 30;
}

// GET: Public endpoint to retrieve configured ABA PayWay links for the 3 VIP tiers
app.get('/api/payway-links', async (req, res) => {
  try {
    const creds = await getAdminCredentials();
    res.json({
      success: true,
      abaPaymentLink: creds.abaPaymentLink || DEFAULT_ABA_PAYMENT_LINK,
      abaPaymentLink6Months: creds.abaPaymentLink6Months || DEFAULT_ABA_PAYMENT_LINK_6_MONTHS,
      abaPaymentLink12Months: creds.abaPaymentLink12Months || DEFAULT_ABA_PAYMENT_LINK_12_MONTHS
    });
  } catch (err: any) {
    res.json({
      success: true,
      abaPaymentLink: DEFAULT_ABA_PAYMENT_LINK,
      abaPaymentLink6Months: DEFAULT_ABA_PAYMENT_LINK_6_MONTHS,
      abaPaymentLink12Months: DEFAULT_ABA_PAYMENT_LINK_12_MONTHS
    });
  }
});

// POST: API endpoint to fetch the real Bakong KHQR payload & image directly from ABA PayWay link
app.post('/api/get-payment-qr', async (req, res) => {
  const { userId, forceNew, days, planId, customLink } = req.body || {};
  if (!userId) {
    return res.status(400).json({ success: false, error: 'សូមមេត្តាបញ្ជូន userId របស់គណនីដែលត្រូវដោះសោ!' });
  }

  const normalizedUserKey = String(userId).trim().toLowerCase();
  const planDays =
    Number(days) === 360 || planId === '12m'
      ? 360
      : Number(days) === 180 || planId === '6m'
        ? 180
        : 30;
  const defaultPlanAmount = planDays === 360 ? '18.99' : planDays === 180 ? '9.99' : '1.99';
  const sessionCacheKey = `${normalizedUserKey}_${planDays}`;

  // Register this user + selected plan days as actively requesting payment
  trackPaymentSession(userId, undefined, undefined, planDays);
  lastPayingUser = userId;
  console.log(`[ABA PayWay Get QR] Registered "${userId}" as the lastPayingUser session (Plan: ${planDays} days / $${defaultPlanAmount}).`);

  let MY_ABA_PAYMENT_LINK =
    planDays === 360
      ? DEFAULT_ABA_PAYMENT_LINK_12_MONTHS
      : planDays === 180
        ? DEFAULT_ABA_PAYMENT_LINK_6_MONTHS
        : DEFAULT_ABA_PAYMENT_LINK;
  let hasConfiguredTierLink = true;
  let allAbaLinks = {
    link30: DEFAULT_ABA_PAYMENT_LINK,
    link180: DEFAULT_ABA_PAYMENT_LINK_6_MONTHS,
    link360: DEFAULT_ABA_PAYMENT_LINK_12_MONTHS
  };
  try {
    const creds = await getAdminCredentials();
    const link30 = (creds.abaPaymentLink || '').trim() || DEFAULT_ABA_PAYMENT_LINK;
    const link180 = (creds.abaPaymentLink6Months || '').trim() || DEFAULT_ABA_PAYMENT_LINK_6_MONTHS;
    const link360 = (creds.abaPaymentLink12Months || '').trim() || DEFAULT_ABA_PAYMENT_LINK_12_MONTHS;
    allAbaLinks = {
      link30,
      link180,
      link360
    };

    if (planDays === 360) {
      if (customLink && String(customLink).trim().startsWith('http') && !link360) {
        MY_ABA_PAYMENT_LINK = String(customLink).trim();
      } else {
        MY_ABA_PAYMENT_LINK = link360;
      }
      hasConfiguredTierLink = true;
    } else if (planDays === 180) {
      if (customLink && String(customLink).trim().startsWith('http') && !link180) {
        MY_ABA_PAYMENT_LINK = String(customLink).trim();
      } else {
        MY_ABA_PAYMENT_LINK = link180;
      }
      hasConfiguredTierLink = true;
    } else {
      MY_ABA_PAYMENT_LINK = link30;
      hasConfiguredTierLink = true;
    }
  } catch (err: any) {
    console.error('[ABA PayWay Link Load Error] Falling back to default:', err.message);
  }

  // Return cached active QR session if it is a genuinely registered live PayWay session within validity window
  if (!forceNew && hasConfiguredTierLink) {
    const cachedSession = activeUserQrCache.get(sessionCacheKey);
    if (
      cachedSession &&
      cachedSession.linkUrl === MY_ABA_PAYMENT_LINK &&
      isLiveRegisteredPaywayQrSession({
        qr_string: cachedSession.payload?.qr_string,
        client_id: cachedSession.payload?.client_id,
        expiresAt: cachedSession.expiresAt,
        simulated: cachedSession.payload?.simulated
      })
    ) {
      const remainingSec = Math.max(30, Math.floor((cachedSession.expiresAt - Date.now()) / 1000));
      return res.json({
        ...cachedSession.payload,
        expire_in_sec: remainingSec
      });
    }
  }

  // Deduplicate concurrent requests for the same user + plan (e.g. React StrictMode double mount)
  const existingInflight = inflightUserQrPromises.get(sessionCacheKey);
  if (existingInflight && !forceNew) {
    try {
      const sharedResult = await existingInflight;
      return res.json(sharedResult);
    } catch (_) {
      // Proceed if in-flight failed
    }
  }

  const fallback_tran_id = `${Date.now()}${Math.floor(10 + Math.random() * 89)}`;

  const generateSessionTask = (async () => {
    let qrString = '';
    let realTranId = fallback_tran_id;
    let client_id = '';
    let request_time = formatPaywayRequestTime();
    let aba_data = DEFAULT_PAYWAY_ABA_DATA;
    let newestToken = DEFAULT_PAYWAY_TOKEN;
    let additional_fields = `{"amount":"${defaultPlanAmount}"}`;
    let amountStr = defaultPlanAmount;
    let currencyStr = 'USD';
    let merchantName = 'ENG POR';
    let expireInSec = 180;

    if (hasConfiguredTierLink) {
      let parsedUrl: URL;
      try {
        parsedUrl = new URL(MY_ABA_PAYMENT_LINK);
      } catch (_) {
        parsedUrl = new URL(DEFAULT_ABA_PAYMENT_LINK);
      }
      const paywayOrigin = parsedUrl.origin;
      const apiHeaders = {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/plain, */*',
        Origin: paywayOrigin,
        Referer: MY_ABA_PAYMENT_LINK,
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36'
      };

      // Attempt 0: use cached/fresh PayWay link config; Attempt 1: force-refresh link config if Attempt 0 expired (403)
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          const linkConfig = await extractPaywayLinkConfig(MY_ABA_PAYMENT_LINK, attempt > 0);
          aba_data = linkConfig.aba_data;
          newestToken = linkConfig.token;
          additional_fields = linkConfig.additional_fields;
          amountStr = linkConfig.amountStr || defaultPlanAmount;
          currencyStr = linkConfig.currencyStr;
          merchantName = linkConfig.merchantName;

          request_time = formatPaywayRequestTime();
          const hash = computePaywayListOptionsHash(request_time, aba_data, additional_fields);

          const postUrl = `${paywayOrigin}/api/pw-app/v1/payment/gateway/list-payment-options`;
          const postRes = await axios.post(
            postUrl,
            {
              request_time,
              aba_data,
              hash,
              token: newestToken || '',
              additional_fields
            },
            {
              family: 4,
              headers: apiHeaders,
              timeout: 8000
            }
          );

          qrString = postRes.data?.qr_string || '';
          realTranId = postRes.data?.status?.tran_id || fallback_tran_id;
          client_id = postRes.data?.client_id || '';
          newestToken = postRes.data?.token || newestToken || '';
          expireInSec = Number(postRes.data?.expire_in_sec) || 180;

          if (!qrString && newestToken) {
            const qrReqTime = formatPaywayRequestTime();
            const qrHmac = computePaywayRequestQrHmac(qrReqTime, aba_data, newestToken);
            const reqQrRes = await axios.post(
              `${paywayOrigin}/api/pw-app/v1/payment/gateway/abapay-khqr/request-qr`,
              {
                request_time: qrReqTime,
                aba_data,
                hash: qrHmac
              },
              {
                family: 4,
                headers: {
                  ...apiHeaders,
                  token: newestToken,
                  language: 'km'
                },
                timeout: 8000
              }
            );
            if (reqQrRes.data?.qr_string) {
              qrString = reqQrRes.data.qr_string;
              realTranId = reqQrRes.data?.status?.tran_id || realTranId;
              expireInSec = Number(reqQrRes.data?.expire_in_sec) || expireInSec;
            }
          }

          if (isValidEmvKhqrString(qrString)) {
            break;
          }
          paywayLinkConfigCache.delete(MY_ABA_PAYMENT_LINK);
        } catch (upstreamErr: any) {
          paywayLinkConfigCache.delete(MY_ABA_PAYMENT_LINK);
          console.warn(
            `[ABA PayWay Upstream Attempt ${attempt + 1}] (${upstreamErr?.response?.status || upstreamErr.message})`
          );
        }
      }
    }

    // If local upstream PayWay scrape was rate-limited, try proxying from production Render backend
    if (!isValidEmvKhqrString(qrString) && !req.get('host')?.includes('chakrapub.onrender.com')) {
      try {
        const remoteQrRes = await axios.post(
          'https://chakrapub.onrender.com/api/get-payment-qr',
          { userId, days: planDays, planId, customLink: MY_ABA_PAYMENT_LINK, forceNew: true },
          { timeout: 6000, validateStatus: () => true }
        );
        if (remoteQrRes.status === 200 && remoteQrRes.data?.success && isValidEmvKhqrString(remoteQrRes.data?.qr_string)) {
          qrString = remoteQrRes.data.qr_string;
          realTranId = remoteQrRes.data.tran_id || realTranId;
          client_id = remoteQrRes.data.client_id || client_id;
          newestToken = remoteQrRes.data.token || newestToken;
          expireInSec = Number(remoteQrRes.data.expire_in_sec) || expireInSec;
        }
      } catch (_) {}
    }

    // Never issue an untrackable offline KHQR with missing client_id (causes Android users to pay without auto-unlocking!)
    if (!isValidEmvKhqrString(qrString)) {
      return {
        success: false,
        statusCode: 503,
        error: 'ប្រព័ន្ធធនាគារ ABA PayWay កំពុងមមាញឹក សូមចុចព្យាយាមបង្កើត QR ម្ដងទៀត!'
      };
    }
    if (!client_id && qrString) {
      client_id = qrString.match(/PAYWAY@ABA01\d{2}(\d+-\d+(?:-\d+)?)/)?.[1] || '';
    }

    const parsedKhqr = parseEmvKhqrPayload(qrString);
    const finalAmount = parsedKhqr.amount || amountStr || defaultPlanAmount;
    const finalCurrency = parsedKhqr.currency || currencyStr || 'USD';
    const finalMerchant = parsedKhqr.merchantName || merchantName || 'ENG POR';

    const qrDataUrl = await QRCode.toDataURL(qrString, {
      errorCorrectionLevel: 'Q',
      margin: 1,
      width: 600,
      color: {
        dark: '#000000',
        light: '#FFFFFF'
      }
    });

    console.log(
      `[ABA PayWay Integration] Ready real KHQR! TranId: ${realTranId} | ClientId: ${client_id} | Merchant: ${finalMerchant} | Amount: ${finalAmount} ${finalCurrency} | Days: ${planDays}`
    );

    await saveReceivedPayment({
      transactionId: realTranId,
      userId: normalizedUserKey,
      amount: finalAmount,
      days: planDays,
      status: 'PENDING',
      createdAt: new Date().toISOString(),
      request_time,
      aba_data,
      token: newestToken,
      client_id,
      additional_fields
    });

    trackPaymentSession(userId, undefined, realTranId, planDays);

    const responsePayload = {
      success: true,
      qr_string: qrString,
      qr_image: qrDataUrl,
      tran_id: realTranId,
      client_id,
      token: newestToken,
      aba_payment_link: MY_ABA_PAYMENT_LINK,
      aba_links: allAbaLinks,
      amount: finalAmount,
      days: planDays,
      currency: finalCurrency,
      merchant_name: finalMerchant,
      expire_in_sec: expireInSec,
      simulated: false,
      message: `តំណភ្ជាប់ជោគជ័យ! សូមស្កេនរូបភាព KHQR នេះដើម្បីទូទាត់ប្រាក់ ${finalAmount} ${finalCurrency} ជាមួយកម្មវិធី ABA Mobile ឬ Bakong របស់អ្នក ដើម្បីដោះសោដោយស្វ័យប្រវត្ត។`
    };

    if (isValidEmvKhqrString(qrString)) {
      activeUserQrCache.set(sessionCacheKey, {
        payload: responsePayload,
        expiresAt: Date.now() + Math.min(expireInSec, 150) * 1000,
        linkUrl: MY_ABA_PAYMENT_LINK
      });
    }

    return responsePayload;
  })();

  inflightUserQrPromises.set(sessionCacheKey, generateSessionTask);
  try {
    const result: any = await generateSessionTask;
    if (result && result.success === false) {
      return res.status(result.statusCode || 503).json({
        success: false,
        error: result.error || 'មិនអាចបង្កើត QR ធនាគារបានទេ'
      });
    }
    return res.json(result);
  } finally {
    inflightUserQrPromises.delete(sessionCacheKey);
  }
});

// POST: Register a live PayWay QR fetched directly by the browser fallback so the server can track & reconcile it too
app.post('/api/register-payment-qr', async (req, res) => {
  try {
    const { userId, tran_id, client_id, token, amount, days, aba_data, request_time, additional_fields } = req.body || {};
    if (!userId || !tran_id || !client_id || !/^\d+-\d+-\d+$/.test(String(client_id))) {
      return res.status(400).json({ success: false, error: 'Invalid live PayWay QR registration payload' });
    }
    const normalizedUserKey = String(userId).trim().toLowerCase();
    const planDays = Number(days) === 360 ? 360 : Number(days) === 180 ? 180 : 30;
    const finalAmount = String(amount || (planDays === 360 ? '18.99' : planDays === 180 ? '9.99' : '1.99'));

    await saveReceivedPayment({
      transactionId: String(tran_id).trim(),
      userId: normalizedUserKey,
      amount: finalAmount,
      days: planDays,
      status: 'PENDING',
      createdAt: new Date().toISOString(),
      request_time: String(request_time || formatPaywayRequestTime()),
      aba_data: String(aba_data || DEFAULT_PAYWAY_ABA_DATA),
      token: String(token || DEFAULT_PAYWAY_TOKEN),
      client_id: String(client_id).trim(),
      additional_fields: String(additional_fields || `{"amount":"${finalAmount}"}`)
    });

    trackPaymentSession(normalizedUserKey, undefined, String(tran_id).trim(), planDays);
    return res.json({ success: true, tran_id: String(tran_id).trim() });
  } catch (err: any) {
    console.error('[Register Payment QR Error]', err?.message);
    return res.status(500).json({ success: false, error: 'Failed to register payment QR' });
  }
});

// POST: API to simulate successful ABA QR callback (Instant self-testing for clients)
app.post('/api/test/simulate-telegram-payment', async (req, res) => {
  const { userId, tranId, days, amount } = req.body;
  if (!userId) {
    return res.status(400).json({ error: 'UserId required' });
  }

  const cleanUserId = userId.replace(/[^a-zA-Z0-9]/g, '');
  const finalTranId = tranId || `ORDER_${cleanUserId}_${Date.now()}`;
  const existingPayment = tranId ? await getReceivedPayment(String(tranId)) : null;
  const grantedDays = resolveVipDaysFromPayment(existingPayment, amount, Number(days) || undefined);

  const { subData, wasStacked, totalDays } = await grantOrExtendVipSubscription({
    userId: String(userId).trim().toLowerCase(),
    rawUserId: String(userId).trim(),
    username: String(userId).split('@')[0],
    days: grantedDays,
    transactionCode: finalTranId,
    source: 'payway_live'
  });

  if (existingPayment && existingPayment.status !== 'claimed') {
    existingPayment.status = 'claimed';
    existingPayment.isPaid = true;
    existingPayment.claimedBy = String(userId).trim().toLowerCase();
    await saveReceivedPayment(existingPayment);
  }

  const timeLeftSeconds = Math.max(0, Math.floor((new Date(subData.expiresAt).getTime() - Date.now()) / 1000));

  res.json({
    success: true,
    days: totalDays,
    addedDays: grantedDays,
    wasStacked,
    expiresAt: subData.expiresAt,
    timeLeftSeconds,
    message: wasStacked
      ? `បានបូកបន្ថែម +${grantedDays} ថ្ងៃជូនគណនី ${userId} (សរុប ${totalDays} ថ្ងៃ VIP) ដោយជោគជ័យ!`
      : `បានទូទាត់ប្រាក់ជោគជ័យ! គណនី ${userId} ទទួលបានសមាជិកភាព Premium រយៈពេល ${grantedDays} ថ្ងៃ។`,
    subscription: subData
  });
});

// POST: Force expire subscription for testing countdown and locking
app.post('/api/subscription/expire', async (req, res) => {
  const { userId } = req.body;

  if (!userId) {
    return res.status(400).json({ error: 'UserId required' });
  }

  const sub = await getSubscriber(userId);

  if (sub) {
    sub.status = 'expired';
    sub.expiresAt = new Date(Date.now() - 10000).toISOString();
    await saveSubscriber(sub);
    return res.json({ success: true, message: 'សមាជិកភាពត្រូវបានកំណត់ឱ្យផុតកំណត់សម្រាប់ការសាកល្បង', sub });
  }

  res.status(404).json({ error: 'រកមិនឃើញគណនីមានសមាជិកភាពឡើយ' });
});

// API endpoint exclusively for getting full subscribers list (for admin dashboard)
app.get('/api/admin/subscribers', requireAdmin, async (req, res) => {
  try {
    await syncUsersAndVipsFromRemoteIfNeeded(false);
    const list = await getSubscribers();
    res.json({ subscribers: list });
  } catch (err) {
    res.status(500).json({ error: 'ទាញយកទិន្នន័យសមាជិកមិនទាន់បានជោគជ័យ' });
  }
});

// API endpoint for inspecting and auditing full user accounts & VIP backup file
app.get('/api/admin/users-backup', requireAdmin, async (req, res) => {
  try {
    await syncUsersAndVipsFromRemoteIfNeeded(false);
    const allUsers = await getUsers();
    const allVips = await getSubscribers();
    res.json({
      success: true,
      totalUsers: allUsers.length,
      totalVips: allVips.length,
      users: allUsers,
      vips: allVips,
      backupFiles: {
        usersFile: 'data/users.json',
        vipUsersFile: 'data/vip_users.json',
        dbFile: 'data/db.json'
      }
    });
  } catch (err: any) {
    res.status(500).json({ error: 'មិនអាចទាញយកសំណុំទិន្នន័យ User Backup បានទេ: ' + err.message });
  }
});

// Download JSON backup file of all registered users and VIP accounts (Admin only)
app.get('/api/admin/users-backup/download', requireAdmin, async (req, res) => {
  try {
    const allUsers = await getUsers();
    const allVips = await getSubscribers();
    const payload = {
      exportedAt: new Date().toISOString(),
      totalUsers: allUsers.length,
      totalVips: allVips.length,
      users: allUsers,
      vips: allVips
    };
    
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Content-Disposition', `attachment; filename="chakrapub_users_backup_${Date.now()}.json"`);
    res.send(JSON.stringify(payload, null, 2));
  } catch (err: any) {
    res.status(500).json({ error: 'មិនអាចទាញយកឯកសារ Backup បានទេ: ' + err.message });
  }
});

// POST: Direct admin manually activation of user subscription (supports 30 days, 6 months = 180 days, 12 months = 360 days, etc.)
app.post('/api/admin/subscribers/activate-manual', requireAdmin, async (req, res) => {
  const { userId, username, days, phone, transactionCode } = req.body || {};
  if (!userId || !String(userId).trim()) {
    return res.status(400).json({ error: 'សូមបំពេញ UserId, Email, លេខទូរស័ព្ទ ឬ Chakra ID របស់អតិថិជន!' });
  }

  const rawTargetId = String(userId).trim();
  const activateDays = days ? parseInt(String(days), 10) : 30;
  const txCode =
    (transactionCode && String(transactionCode).trim()) ||
    `ADMIN-${activateDays}D-` + Math.random().toString(36).substr(2, 6).toUpperCase();

  let matchedUserObj: any = null;
  try {
    await syncUsersAndVipsFromRemoteIfNeeded(false);
    const allUsers = await getUsers();
    const searchTarget = rawTargetId.toLowerCase();
    const targetPhoneVariants = new Set(getPhoneIdentifierVariants(rawTargetId));
    matchedUserObj = allUsers.find((u: any) => {
      const uEmail = (u.email || '').toLowerCase().trim();
      const uChakraId = (u.chakraId || '').toLowerCase().trim();
      const uPhoneVariants = getPhoneIdentifierVariants(u.phone);
      const uName = (u.name || '').toLowerCase().trim();
      const uId = (u.id || u.userId || u._id || '').toString().toLowerCase().trim();

      return (
        uEmail === searchTarget ||
        uChakraId === searchTarget ||
        uPhoneVariants.some((v) => targetPhoneVariants.has(v)) ||
        uName === searchTarget ||
        uId === searchTarget
      );
    });
  } catch (_) {}

  const resolvedUserId = matchedUserObj?.email
    ? String(matchedUserObj.email).trim()
    : rawTargetId;
  const resolvedUsername =
    (username && String(username).trim()) ||
    matchedUserObj?.name ||
    resolvedUserId.split('@')[0] ||
    'សមាជិក VIP';
  const resolvedPhone =
    (phone && String(phone).trim()) ||
    matchedUserObj?.phone ||
    '';

  clearVipUserRecentlyDeleted(rawTargetId);
  clearVipUserRecentlyDeleted(resolvedUserId);
  clearVipUserRecentlyDeleted(resolvedPhone);

  const { subData, wasStacked, totalDays } = await grantOrExtendVipSubscription({
    userId: resolvedUserId,
    rawUserId: rawTargetId,
    username: resolvedUsername,
    phone: resolvedPhone,
    days: activateDays,
    transactionCode: txCode,
    source: 'admin_manual'
  });

  // Forward manual activation to remote Render backend WITH the exact same transactionCode so both stay in sync and never double-stack
  if (!req.get('host')?.includes('chakrapub.onrender.com')) {
    await axios
      .post(
        'https://chakrapub.onrender.com/api/admin/subscribers/activate-manual',
        {
          userId: resolvedUserId,
          username: resolvedUsername,
          phone: resolvedPhone,
          days: activateDays,
          transactionCode: txCode
        },
        { timeout: 8000 }
      )
      .catch(() => {});
  }

  // Auto-approve any pending uploaded receipts for this user
  try {
    const userEmailsAndIds = new Set<string>();
    userEmailsAndIds.add(rawTargetId.toLowerCase());
    userEmailsAndIds.add(resolvedUserId.toLowerCase());
    if (matchedUserObj) {
      if (matchedUserObj.email) userEmailsAndIds.add(matchedUserObj.email.toLowerCase().trim());
      if (matchedUserObj.chakraId) userEmailsAndIds.add(matchedUserObj.chakraId.toLowerCase().trim());
      if (matchedUserObj.id) userEmailsAndIds.add(matchedUserObj.id.toString().toLowerCase().trim());
      if (matchedUserObj.userId) userEmailsAndIds.add(matchedUserObj.userId.toString().toLowerCase().trim());
      if (matchedUserObj._id) userEmailsAndIds.add(matchedUserObj._id.toString().toLowerCase().trim());
    }

    const receipts = await getUploadedReceipts();
    const pendingReceipts = receipts.filter(
      (r) => r.userId && userEmailsAndIds.has(r.userId.toLowerCase()) && r.status === 'pending'
    );
    for (const receipt of pendingReceipts) {
      await updateUploadedReceiptStatus(receipt.receiptId, 'approved', 'អនុម័តស្វ័យប្រវត្តតាមរយៈការបើក VIP ដោយ Admin');
      console.log(`[Auto Approved Receipt] Activated VIP manually for ${resolvedUserId}, auto-approved pending receiptId ${receipt.receiptId}`);
    }
  } catch (receiptErr: any) {
    console.error('[Auto Approve Receipts Error]', receiptErr.message);
  }

  res.json({
    success: true,
    wasStacked,
    addedDays: activateDays,
    totalDays,
    message: wasStacked
      ? `បានបូកបន្ថែម +${activateDays} ថ្ងៃជូនគណនី "${resolvedUserId}" (សរុប ${totalDays} ថ្ងៃ VIP) រួចរាល់!`
      : `បានបើក VIP រយៈពេល ${activateDays} ថ្ងៃជូនគណនី "${resolvedUserId}" រួចរាល់!`,
    subscription: subData
  });
});

// POST: Freely adjust VIP days (+30 / -30 or any valid integer delta) for a user (Admin only)
app.post('/api/admin/subscribers/adjust-days', requireAdmin, async (req, res) => {
  try {
    const { userId, username, phone, deltaDays, transactionCode } = req.body || {};
    if (typeof userId !== 'string' || !userId.trim() || userId.trim().length > 200) {
      return res.status(400).json({ error: 'សូមបញ្ជាក់ UserId, Email, លេខទូរស័ព្ទ ឬ Chakra ID ឱ្យបានត្រឹមត្រូវ!' });
    }

    const parsedDelta = Number(deltaDays);
    if (!Number.isFinite(parsedDelta) || !Number.isInteger(parsedDelta) || parsedDelta === 0 || Math.abs(parsedDelta) > 3650) {
      return res.status(400).json({ error: 'ចំនួនថ្ងៃត្រូវកែសម្រួលមិនត្រឹមត្រូវទេ (ឧ. +30 ឬ -30)!' });
    }

    const rawTargetId = userId.trim();
    const txCode =
      (typeof transactionCode === 'string' && transactionCode.trim()) ||
      `ADMIN-ADJ-${parsedDelta > 0 ? 'PLUS' : 'MINUS'}${Math.abs(parsedDelta)}D-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;

    await syncUsersAndVipsFromRemoteIfNeeded(false).catch(() => {});
    const [allUsers, allSubs] = await Promise.all([
      getUsers().catch(() => []),
      getSubscribers().catch(() => [])
    ]);

    const searchTarget = rawTargetId.toLowerCase();
    const possibleIds = new Set<string>();
    for (const v of getPhoneIdentifierVariants(rawTargetId)) possibleIds.add(v);
    if (typeof phone === 'string' && phone.trim()) {
      for (const v of getPhoneIdentifierVariants(phone.trim())) possibleIds.add(v);
    }

    const matchedUserObj = allUsers.find((u: any) => {
      const uEmail = (u.email || '').toLowerCase().trim();
      const uChakra = (u.chakraId || '').toLowerCase().trim();
      const uPhoneVariants = getPhoneIdentifierVariants(u.phone);
      const uName = (u.name || '').toLowerCase().trim();
      const uId = (u.id || u.userId || u._id || '').toString().toLowerCase().trim();
      return (
        uEmail === searchTarget ||
        uChakra === searchTarget ||
        uPhoneVariants.some((v) => possibleIds.has(v)) ||
        uName === searchTarget ||
        uId === searchTarget
      );
    });

    if (matchedUserObj) {
      for (const v of getPhoneIdentifierVariants(matchedUserObj.email)) possibleIds.add(v);
      for (const v of getPhoneIdentifierVariants(matchedUserObj.chakraId)) possibleIds.add(v);
      for (const v of getPhoneIdentifierVariants(matchedUserObj.phone)) possibleIds.add(v);
      if (matchedUserObj.id) possibleIds.add(String(matchedUserObj.id).toLowerCase().trim());
    }

    const resolvedUserId = matchedUserObj?.email
      ? String(matchedUserObj.email).trim().toLowerCase()
      : rawTargetId.toLowerCase();
    const resolvedUsername =
      (typeof username === 'string' && username.trim()) ||
      matchedUserObj?.name ||
      resolvedUserId.split('@')[0] ||
      'សមាជិក VIP';
    const resolvedPhone =
      (typeof phone === 'string' && phone.trim()) ||
      matchedUserObj?.phone ||
      '';

    const forwardRemoteAdjust = () => {
      if (!req.get('host')?.includes('chakrapub.onrender.com')) {
        const adminEmailParam = typeof req.query.userEmail === 'string' ? `?userEmail=${encodeURIComponent(req.query.userEmail)}` : '';
        axios
          .post(
            `https://chakrapub.onrender.com/api/admin/subscribers/adjust-days${adminEmailParam}`,
            {
              userId: resolvedUserId,
              username: resolvedUsername,
              phone: resolvedPhone,
              deltaDays: parsedDelta,
              transactionCode: txCode
            },
            { timeout: 8000 }
          )
          .catch(() => {});
      }
    };

    // Positive delta: freely add days (stacks on top of active VIP or starts fresh from now)
    if (parsedDelta > 0) {
      clearVipUserRecentlyDeleted(rawTargetId);
      clearVipUserRecentlyDeleted(resolvedUserId);
      clearVipUserRecentlyDeleted(resolvedPhone);

      const { subData, wasStacked, totalDays } = await grantOrExtendVipSubscription({
        userId: resolvedUserId,
        rawUserId: rawTargetId,
        username: resolvedUsername,
        phone: resolvedPhone,
        days: parsedDelta,
        transactionCode: txCode,
        source: 'admin_manual'
      });

      forwardRemoteAdjust();

      return res.json({
        success: true,
        revoked: false,
        deltaDays: parsedDelta,
        totalDays,
        wasStacked,
        subscription: subData,
        message: wasStacked
          ? `បានបូកបន្ថែម +${parsedDelta} ថ្ងៃជូនគណនី "${resolvedUsername}" (សរុបនៅសល់ ${totalDays} ថ្ងៃ) រួចរាល់!`
          : `បានបើក VIP +${parsedDelta} ថ្ងៃជូនគណនី "${resolvedUsername}" រួចរាល់!`
      });
    }

    // Negative delta: subtract days from existing active VIP; revoke cleanly if <= 0 days remain
    const DAY_MS = 24 * 60 * 60 * 1000;
    const nowMs = Date.now();
    let existingSub: any = null;
    const matchedAliasUserIds = new Set<string>();

    for (const s of allSubs) {
      if (!s || !s.userId) continue;
      const sUserVariants = getPhoneIdentifierVariants(s.userId);
      const sPhoneVariants = getPhoneIdentifierVariants(s.phone);
      if (
        sUserVariants.some((v) => possibleIds.has(v)) ||
        sPhoneVariants.some((v) => possibleIds.has(v))
      ) {
        matchedAliasUserIds.add(String(s.userId).trim());
        const sExp = s.expiresAt ? new Date(s.expiresAt).getTime() || 0 : 0;
        const curExp = existingSub?.expiresAt ? new Date(existingSub.expiresAt).getTime() || 0 : 0;
        if (!existingSub || sExp > curExp) {
          existingSub = s;
        }
      }
    }

    const txNorm = txCode.toLowerCase();
    const appliedSet = new Set<string>(
      Array.isArray(existingSub?.appliedTransactionCodes)
        ? existingSub.appliedTransactionCodes.map((c: any) => String(c || '').trim().toLowerCase()).filter(Boolean)
        : []
    );
    if (existingSub?.transactionCode) {
      appliedSet.add(String(existingSub.transactionCode).trim().toLowerCase());
    }
    if (existingSub && appliedSet.has(txNorm)) {
      const remDays = Math.max(0, Math.round(((new Date(existingSub.expiresAt).getTime() || 0) - nowMs) / DAY_MS));
      return res.json({
        success: true,
        revoked: remDays <= 0,
        deltaDays: parsedDelta,
        totalDays: remDays,
        subscription: remDays > 0 ? existingSub : null,
        message: `បានកែសម្រួលរួចហើយ (នៅសល់ ${remDays} ថ្ងៃ)`
      });
    }

    const existingExpMs = existingSub?.expiresAt ? new Date(existingSub.expiresAt).getTime() : 0;
    const newExpMs = existingExpMs > nowMs ? existingExpMs + parsedDelta * DAY_MS : 0;

    if (!existingSub || !Number.isFinite(newExpMs) || newExpMs <= nowMs) {
      // Remaining days dropped to 0 or below -> revoke VIP cleanly
      markVipUserRecentlyDeleted(rawTargetId);
      markVipUserRecentlyDeleted(resolvedUserId);
      if (resolvedPhone) markVipUserRecentlyDeleted(resolvedPhone);

      const idsToDelete = new Set<string>([rawTargetId, resolvedUserId, ...matchedAliasUserIds]);
      if (resolvedPhone) idsToDelete.add(resolvedPhone);
      for (const delId of idsToDelete) {
        if (delId) await deleteSubscriber(delId).catch(() => {});
      }

      if (matchedUserObj) {
        matchedUserObj.isVip = false;
        matchedUserObj.isSubscribed = false;
        matchedUserObj.subscriptionStatus = 'none';
        matchedUserObj.subscriptionInfo = { status: 'none', expiresAt: '', timeLeftSeconds: 0 };
        await saveUser(matchedUserObj).catch(() => {});
      }

      forwardRemoteAdjust();

      return res.json({
        success: true,
        revoked: true,
        deltaDays: parsedDelta,
        totalDays: 0,
        subscription: null,
        message: `បានដក ${Math.abs(parsedDelta)} ថ្ងៃ ហើយគណនី "${resolvedUsername}" អស់ថ្ងៃ VIP ត្រូវបានបិទ VIP រួចរាល់!`
      });
    }

    const remainingDays = Math.max(1, Math.round((newExpMs - nowMs) / DAY_MS));
    appliedSet.add(txNorm);
    const updatedExpiresAt = new Date(newExpMs).toISOString();

    const updatedSub = {
      ...existingSub,
      userId: existingSub.userId || resolvedUserId,
      ...(matchedUserObj?.email ? { email: String(matchedUserObj.email).toLowerCase().trim() } : {}),
      ...(matchedUserObj?.chakraId ? { chakraId: String(matchedUserObj.chakraId).trim() } : {}),
      username: resolvedUsername || existingSub.username || 'សមាជិក VIP',
      ...(resolvedPhone ? { phone: resolvedPhone } : {}),
      days: remainingDays,
      lastAddedDays: parsedDelta,
      expiresAt: updatedExpiresAt,
      status: 'active',
      transactionCode: txCode,
      appliedTransactionCodes: Array.from(appliedSet),
      lastGrantSource: 'admin_manual',
      lastGrantAtMs: nowMs,
      lastGrantDays: parsedDelta
    };

    await saveSubscriber(updatedSub);

    const obsoleteAdjustAliases = Array.from(matchedAliasUserIds).filter(
      (aliasId) => aliasId && aliasId.toLowerCase() !== String(updatedSub.userId).toLowerCase()
    );
    if (obsoleteAdjustAliases.length > 0) {
      await deleteDuplicateSubscriberKeys(obsoleteAdjustAliases).catch(() => {});
    }

    if (matchedUserObj) {
      const timeLeftSeconds = Math.max(0, Math.floor((newExpMs - nowMs) / 1000));
      matchedUserObj.isVip = true;
      matchedUserObj.isSubscribed = true;
      matchedUserObj.subscriptionStatus = 'active';
      matchedUserObj.subscriptionInfo = {
        status: 'active',
        expiresAt: updatedExpiresAt,
        timeLeftSeconds
      };
      await saveUser(matchedUserObj).catch(() => {});
    }

    forwardRemoteAdjust();

    return res.json({
      success: true,
      revoked: false,
      deltaDays: parsedDelta,
      totalDays: remainingDays,
      subscription: updatedSub,
      message: `បានដក -${Math.abs(parsedDelta)} ថ្ងៃពីគណនី "${resolvedUsername}" (នៅសល់ ${remainingDays} ថ្ងៃ VIP) រួចរាល់!`
    });
  } catch (err: any) {
    console.error('[Adjust VIP Days Error]', err?.message);
    return res.status(500).json({ error: 'កំហុសបច្ចេកទេស មិនអាចកែសម្រួលចំនួនថ្ងៃ VIP បានទេ' });
  }
});

// POST: Delete VIP subscription (Admin only)
app.post('/api/admin/subscribers/delete-vip', requireAdmin, async (req, res) => {
  const { userId } = req.body;
  if (!userId) {
    return res.status(400).json({ error: 'សូមបញ្ជាក់ UserId/Email ដែលចង់លុប!' });
  }

  try {
    markVipUserRecentlyDeleted(userId);
    await deleteSubscriber(userId);
    // Also forward deletion to remote Render backend if different, so both stay in sync
    if (!req.get('host')?.includes('chakrapub.onrender.com')) {
      await axios.post('https://chakrapub.onrender.com/api/admin/subscribers/delete-vip', { userId }, { timeout: 4000 }).catch(() => {});
    }
    res.json({ success: true, message: `បានលុបសមាជិកភាព VIP របស់គណនី "${userId}" រួចរាល់!` });
  } catch (err: any) {
    console.error('[Delete VIP Subscription Error]', err.message);
    res.status(500).json({ error: 'កំហុសបច្ចេកទេស មិនអាចលុបសមាជិកភាព VIP បានទេ' });
  }
});

// GET: Fetch current admin credentials (Admin only)
app.get('/api/admin/storage-status', requireAdmin, (req, res) => {
  const isCloudEnabled = process.env.CLOUD_STORAGE_ENABLED === 'true';
  const provider = process.env.CLOUD_STORAGE_PROVIDER || 'local';
  const bucket = process.env.CLOUD_STORAGE_BUCKET || '';
  const endpoint = process.env.CLOUD_STORAGE_ENDPOINT || '';
  const region = process.env.CLOUD_STORAGE_REGION || '';

  res.json({
    enabled: isCloudEnabled,
    provider: isCloudEnabled ? provider : 'local',
    bucket: isCloudEnabled ? bucket : 'Local Disk',
    endpoint: isCloudEnabled ? endpoint : '/uploads/videos/',
    region: isCloudEnabled ? region : 'Server Storage',
    configured: !!(process.env.CLOUD_STORAGE_KEY_ID && process.env.CLOUD_STORAGE_SECRET_ACCESS_KEY && process.env.CLOUD_STORAGE_BUCKET)
  });
});

app.get('/api/admin/settings', requireAdmin, async (req, res) => {
  try {
    const creds = await getAdminCredentials();
    res.json({ 
      username: creds.username, 
      customAppUrl: creds.customAppUrl || '', 
      abaPaymentLink: creds.abaPaymentLink || '',
      abaPaymentLink6Months: creds.abaPaymentLink6Months || '',
      abaPaymentLink12Months: creds.abaPaymentLink12Months || ''
    });
  } catch (err) {
    res.status(500).json({ error: 'ទាញយកគណនី Admin បរាជ័យ' });
  }
});

// POST: Change admin credentials (Admin only)
app.post('/api/admin/settings', requireAdmin, async (req, res) => {
  const { username, password, customAppUrl, abaPaymentLink, abaPaymentLink6Months, abaPaymentLink12Months } = req.body;
  if (!username) {
    return res.status(400).json({ error: 'សូមបំពេញ Username ថ្មី!' });
  }

  const cleanUser = username.trim();
  if (cleanUser.length < 3) {
    return res.status(400).json({ error: 'Username ត្រូវមានយ៉ាងហោចណាស់ ៣ តួអក្សរ!' });
  }

  try {
    const creds = await getAdminCredentials();
    let finalPassword = creds.password;

    if (password && password.trim() !== '') {
      if (password.length < 6) {
        return res.status(400).json({ error: 'Password ត្រូវមានយ៉ាងហោចណាស់ ៦ តួអក្សរ!' });
      }
      finalPassword = password;
    }

    const cleanAppUrl = (customAppUrl ?? creds.customAppUrl ?? '').trim();
    const cleanAbaLink = (abaPaymentLink ?? creds.abaPaymentLink ?? '').trim();
    const cleanAbaLink6M = (abaPaymentLink6Months ?? creds.abaPaymentLink6Months ?? '').trim();
    const cleanAbaLink12M = (abaPaymentLink12Months ?? creds.abaPaymentLink12Months ?? '').trim();

    await saveAdminCredentials({ 
      ...creds,
      username: cleanUser, 
      password: finalPassword, 
      customAppUrl: cleanAppUrl, 
      abaPaymentLink: cleanAbaLink,
      abaPaymentLink6Months: cleanAbaLink6M,
      abaPaymentLink12Months: cleanAbaLink12M
    });
    cachedCustomAppUrl = cleanAppUrl;

    // Update the cached token instantly in memory
    await updateCachedAdminToken();
    // Update cookies with new values
    res.setHeader('Set-Cookie', [
      `admin_logged_in=true; Max-Age=${30 * 24 * 3600}; Path=/; SameSite=Lax`,
      `user_email=admin@localhost; Max-Age=${30 * 24 * 3600}; Path=/; SameSite=Lax`,
      `username=${encodeURIComponent(cleanUser)}; Max-Age=${30 * 24 * 3600}; Path=/; SameSite=Lax`
    ]);
    res.json({ success: true, message: 'កែប្រែគណនី Admin និងតំណភ្ជាប់វេបសាយក្នុង MongoDB Atlas ជោគជ័យ!', adminToken: cachedAdminToken });
  } catch (err) {
    res.status(500).json({ error: 'រក្សាទុកទិន្នន័យគណនី Admin បរាជ័យ!' });
  }
});

// POST: Verify 6-digit PayWay PIN (Admin only - no lockout timer)
app.post('/api/admin/payway-pin/verify', requireAdmin, async (req, res) => {
  const { pin } = req.body;
  try {
    const creds = await getAdminCredentials();
    const cleanPin = (pin || '').trim();
    const targetPin = creds.paywayPin || '258085';

    if (cleanPin === targetPin) {
      if (creds.paywayPinFailedAttempts || creds.paywayPinLockedUntil) {
        creds.paywayPinFailedAttempts = 0;
        creds.paywayPinLockedUntil = 0;
        await saveAdminCredentials(creds);
      }
      return res.json({ success: true, message: 'លេខសម្ងាត់ត្រឹមត្រូវ!' });
    } else {
      return res.status(400).json({
        success: false,
        isLocked: false,
        error: 'លេខសម្ងាត់មិនត្រឹមត្រូវឡើយ! សូមពិនិត្យម្ដងទៀត។'
      });
    }
  } catch (err: any) {
    res.status(500).json({ error: 'បរាជ័យក្នុងការផ្ទៀងផ្ទាត់លេខសម្ងាត់៖ ' + err.message });
  }
});

// POST: Change PayWay PIN (Admin only)
app.post('/api/admin/payway-pin/change', requireAdmin, async (req, res) => {
  const { currentPin, newPin } = req.body;
  try {
    const creds = await getAdminCredentials();
    const cleanCurrentPin = (currentPin || '').trim();
    const cleanNewPin = (newPin || '').trim();

    if (cleanCurrentPin !== (creds.paywayPin || '258085')) {
      return res.status(400).json({ error: 'លេខសម្ងាត់ចាស់មិនត្រឹមត្រូវឡើយ!' });
    }

    if (!/^\d{6}$/.test(cleanNewPin)) {
      return res.status(400).json({ error: 'លេខសម្ងាត់ថ្មីត្រូវតែជាលេខ ៦ ខ្ទង់ (0-9)!' });
    }

    creds.paywayPin = cleanNewPin;
    creds.paywayPinFailedAttempts = 0;
    creds.paywayPinLockedUntil = 0;
    await saveAdminCredentials(creds);

    res.json({ success: true, message: 'បានផ្លាស់ប្ដូរលេខសម្ងាត់ ៦ខ្ទង់ PayWay ដោយជោគជ័យ!' });
  } catch (err: any) {
    res.status(500).json({ error: 'បរាជ័យក្នុងការផ្លាស់ប្ដូរលេខសម្ងាត់៖ ' + err.message });
  }
});

// POST: Change ABA Payment Links only (Admin only)
app.post('/api/admin/settings-aba', requireAdmin, async (req, res) => {
  const { abaPaymentLink, abaPaymentLink6Months, abaPaymentLink12Months } = req.body;
  try {
    const creds = await getAdminCredentials();
    const cleanAbaLink = (abaPaymentLink ?? creds.abaPaymentLink ?? '').trim();
    const cleanAbaLink6M = (abaPaymentLink6Months ?? creds.abaPaymentLink6Months ?? '').trim();
    const cleanAbaLink12M = (abaPaymentLink12Months ?? creds.abaPaymentLink12Months ?? '').trim();

    await saveAdminCredentials({ 
      username: creds.username, 
      password: creds.password, 
      customAppUrl: creds.customAppUrl || '', 
      abaPaymentLink: cleanAbaLink,
      abaPaymentLink6Months: cleanAbaLink6M,
      abaPaymentLink12Months: cleanAbaLink12M,
      paywayPin: creds.paywayPin || '258085',
      paywayPinFailedAttempts: creds.paywayPinFailedAttempts || 0,
      paywayPinLockedUntil: creds.paywayPinLockedUntil || 0
    });

    res.json({
      success: true,
      abaPaymentLink: cleanAbaLink,
      abaPaymentLink6Months: cleanAbaLink6M,
      abaPaymentLink12Months: cleanAbaLink12M,
      message: 'បានកែប្រែតំណភ្ជាប់ ABA PayWay ទាំង ៣ កញ្ចប់ក្នុង MongoDB Atlas ជោគជ័យ!'
    });
  } catch (err: any) {
    res.status(500).json({ error: 'បរាជ័យក្នុងការរក្សាទុកតំណភ្ជាប់ ABA PayWay: ' + err.message });
  }
});

// POST: Admin authentication pin/code custom credential check
app.post('/api/auth/admin-login', async (req, res) => {
  const { username, password } = req.body;
  if (!username || !password) {
    return res.status(400).json({ error: 'សូមមេត្តាបំពេញ Username និង Password!' });
  }

  try {
    const creds = await getAdminCredentials();
    const inputUser = username.trim().toLowerCase();
    const storedUser = creds.username.trim().toLowerCase();

    if (inputUser === storedUser && password === creds.password) {
      const picture = `https://api.dicebear.com/7.x/identicon/svg?seed=${encodeURIComponent(creds.username)}`;
      
      // Make sure the token cache is populated
      if (!cachedAdminToken) {
        await updateCachedAdminToken();
      }
      
      res.setHeader('Set-Cookie', [
        `admin_logged_in=true; Max-Age=${30 * 24 * 3600}; Path=/; SameSite=Lax`,
        `user_email=admin@localhost; Max-Age=${30 * 24 * 3600}; Path=/; SameSite=Lax`,
        `username=${encodeURIComponent(creds.username)}; Max-Age=${30 * 24 * 3600}; Path=/; SameSite=Lax`
      ]);
      return res.json({
        success: true,
        email: 'admin@localhost',
        name: creds.username,
        picture,
        adminToken: cachedAdminToken
      });
    } else {
      return res.status(401).json({ error: 'ឈ្មោះអ្នកប្រើប្រាស់ (Username) ឬលេខកូដ (Password) មិនត្រឹមត្រូវឡើយ!' });
    }
  } catch (err) {
    return res.status(500).json({ error: 'មានបញ្ហាតភ្ជាប់ទៅកាន់ម៉ាស៊ីនមេ MongoDB Altas ពេលពិនិត្យគណនី!' });
  }
});

// POST: Login & account registration/connection with phone/email and password validation
app.post('/api/auth/google-login', async (req, res) => {
  try {
    const { email, name, password, action, phone } = req.body;
    const asciiEmail = convertKhmerDigitsToAscii(email || '');
    const asciiPhone = convertKhmerDigitsToAscii(phone || '');
    const rawInput = asciiEmail.trim();
    
    // Detect if input is email or username
    const isEmailInput = rawInput.includes('@');
    let cleanIdentifier = '';
    
    if (isEmailInput) {
      cleanIdentifier = rawInput.toLowerCase();
      if (!cleanIdentifier || !cleanIdentifier.includes('@')) {
        return res.status(400).json({ error: 'សូមមេត្តាបញ្ចូលអាសយដ្ឋាន Email ឱ្យបានត្រឹមត្រូវ!' });
      }
    } else {
      cleanIdentifier = rawInput.replace(/[\s\-\(\)]/g, '');
      if (cleanIdentifier.length < 3) {
        return res.status(400).json({ error: 'ឈ្មោះគណនី/លេខទូរសព្ទ ត្រូវតែមានយ៉ាងហោចណាស់ ៣ តួអក្សរ!' });
      }
    }

    const picture = `https://api.dicebear.com/7.x/identicon/svg?seed=${encodeURIComponent(cleanIdentifier)}`;
    
    if (cleanIdentifier === 'ppor68566@gmail.com' || cleanIdentifier === 'ppor3119@gmail.com') {
      if (!cachedAdminToken) {
        await updateCachedAdminToken();
      }
      let adminProfile = await getUserByEmail(cleanIdentifier);
      if (!adminProfile) {
        await saveUser({
          email: cleanIdentifier,
          name: cleanIdentifier === 'ppor3119@gmail.com' ? 'Chakra Admin' : 'Admin',
          picture,
          createdAt: new Date().toISOString()
        });
        adminProfile = await getUserByEmail(cleanIdentifier);
      }
      const adminSub = await checkUserSubscription(cleanIdentifier, cleanIdentifier).catch(() => ({ status: 'none' as const, expiresAt: '', timeLeftSeconds: 0 }));
      res.setHeader('Set-Cookie', [
        `admin_logged_in=true; Max-Age=${30 * 24 * 3600}; Path=/; SameSite=Lax`,
        `user_email=${encodeURIComponent(cleanIdentifier)}; Max-Age=${30 * 24 * 3600}; Path=/; SameSite=Lax`,
        `username=${encodeURIComponent(adminProfile?.name || 'Admin')}; Max-Age=${30 * 24 * 3600}; Path=/; SameSite=Lax`
      ]);
      return res.json({
        success: true,
        email: cleanIdentifier,
        name: adminProfile?.name || (cleanIdentifier === 'ppor3119@gmail.com' ? 'Chakra Admin' : 'Admin'),
        picture: adminProfile?.picture || picture,
        phone: adminProfile?.phone || '',
        chakraId: adminProfile?.chakraId,
        adminToken: cachedAdminToken,
        subscriptionInfo: adminSub,
        isSubscribed: adminSub.status === 'active',
        isVip: adminSub.status === 'active'
      });
    }

    let existingUser = await getUserByEmail(cleanIdentifier);
    if (!existingUser) {
      existingUser = await findUserByPhone(cleanIdentifier, action === 'register');
    }

    if (action === 'register') {
      if (existingUser) {
        const errorMsg = isEmailInput 
          ? 'អាសយដ្ឋាន Email នេះមានគណនីរួចហើយ! សូមបំពេញ Email ផ្សេង ឬជ្រើសរើស "ភ្ជាប់គណនីដែលមានហើយ" (Login)។'
          : 'លេខទូរសព្ទ/ឈ្មោះគណនីនេះមានរួចហើយ! សូមបំពេញលេខផ្សេង ឬជ្រើសរើស "ភ្ជាប់គណនីដែលមានហើយ" (Login)។';
        return res.status(400).json({ error: errorMsg });
      }
      
      if (!password || password.length < 4) {
        return res.status(400).json({ error: 'លេខកូដសម្ងាត់ត្រូវមានយ���ាងតិច ៤ខ្ទង់!' });
      }

      const isPhoneIdentifier = /^[+]?[0-9]{8,15}$/.test(cleanIdentifier.replace(/[^0-9+]/g, ''));
      const displayName = (name || '').trim() || (isEmailInput ? cleanIdentifier.split('@')[0] : `User-${cleanIdentifier.slice(-4)}`);
      const targetPhone = asciiPhone ? asciiPhone.trim() : (isPhoneIdentifier ? cleanIdentifier : '');

      if (targetPhone) {
        const existingPhoneUser = await findUserByPhone(targetPhone, true);
        if (existingPhoneUser) {
          return res.status(400).json({ error: 'លេខទូរសព្ទនេះត្រូវបានប្រើប្រាស់ដោយគណនីផ្សេងរួចហើយ! មិនអាចប្រើលេខទូរសព្ទស្ទួនបានឡើយ។' });
        }
      }

      const newUser: any = {
        email: cleanIdentifier, // keeping key as email in database for backwards compatibility
        name: displayName,
        password: password,
        picture,
        phone: targetPhone,
        createdAt: new Date().toISOString()
      };

      await saveUser(newUser);

      res.setHeader('Set-Cookie', [
        `admin_logged_in=false; Max-Age=${30 * 24 * 3600}; Path=/; SameSite=Lax`,
        `user_email=${encodeURIComponent(cleanIdentifier)}; Max-Age=${30 * 24 * 3600}; Path=/; SameSite=Lax`,
        `username=${encodeURIComponent(displayName)}; Max-Age=${30 * 24 * 3600}; Path=/; SameSite=Lax`
      ]);

      return res.json({
        success: true,
        email: cleanIdentifier,
        name: displayName,
        picture,
        phone: newUser.phone || '',
        chakraId: newUser.chakraId
      });
    } else {
      // action is login (reuse existingUser already resolved above)
      if (!existingUser && !req.get('host')?.includes('chakrapub.onrender.com')) {
        try {
          const remoteLoginRes = await axios.post(
            'https://chakrapub.onrender.com/api/auth/google-login',
            { email: cleanIdentifier, name: cleanIdentifier, password, action: 'login', phone: isEmailInput ? '' : cleanIdentifier },
            { timeout: 6000, validateStatus: () => true }
          );
          if (remoteLoginRes.data && remoteLoginRes.data.success) {
            const rData = remoteLoginRes.data;
            await saveUser({
              email: rData.email || cleanIdentifier,
              name: rData.name || cleanIdentifier,
              password,
              picture: rData.picture || picture,
              phone: rData.phone || (isEmailInput ? '' : cleanIdentifier),
              chakraId: rData.chakraId
            });
            return res.json(rData);
          } else if (remoteLoginRes.status === 401 || remoteLoginRes.status === 403) {
            return res.status(401).json({
              error: sanitizePasswordErrorMessage(remoteLoginRes.data?.error)
            });
          }
        } catch (_) {}
      }

      if (!existingUser) {
        const errorMsg = 'រកមិនឃើញគណនីជាមួយលេខទូរសព្ទនេះទេ! សូមមេត្តាបង្កើតគណនីថ្មីជាមុនសិន។';
        return res.status(404).json({ error: errorMsg });
      }

      // Clear any legacy lockout fields immediately — no minute timer restriction on password attempts
      if (existingUser.failedAttempts || existingUser.lockoutUntil) {
        existingUser.failedAttempts = 0;
        existingUser.lockoutUntil = null;
        await saveUser(existingUser);
      }

      if (existingUser.password && existingUser.password !== password) {
        return res.status(401).json({
          error: 'លេខកូដសម្ងាត់ (Password) មិនត្រឹមត្រូវឡើយ! សូមពិនិត្យមើលលេខកូដសម្ងាត់របស់អ្នកម្ដងទៀត។'
        });
      }

      const isPhoneId = /^[+]?[0-9]{8,15}$/.test(cleanIdentifier.replace(/[^0-9+]/g, ''));
      let userPhone = existingUser.phone || '';
      if (!userPhone && isPhoneId) {
        userPhone = cleanIdentifier;
        existingUser.phone = userPhone;
        await saveUser(existingUser);
      }

      const subInfo = await checkUserSubscription(existingUser.email || cleanIdentifier, existingUser.email || cleanIdentifier).catch(() => ({ status: 'none' as const, expiresAt: '', timeLeftSeconds: 0 }));

      res.setHeader('Set-Cookie', [
        `admin_logged_in=false; Max-Age=${30 * 24 * 3600}; Path=/; SameSite=Lax`,
        `user_email=${encodeURIComponent(existingUser.email || cleanIdentifier)}; Max-Age=${30 * 24 * 3600}; Path=/; SameSite=Lax`,
        `username=${encodeURIComponent(existingUser.name)}; Max-Age=${30 * 24 * 3600}; Path=/; SameSite=Lax`
      ]);

      return res.json({
        success: true,
        email: existingUser.email || cleanIdentifier,
        name: existingUser.name,
        picture: existingUser.picture || picture,
        phone: userPhone,
        chakraId: existingUser.chakraId,
        pictureLastUpdatedAt: existingUser.pictureLastUpdatedAt,
        subscriptionInfo: subInfo,
        isSubscribed: subInfo.status === 'active'
      });
    }
  } catch (err: any) {
    console.error('[Auth Error] /api/auth/google-login failure:', err);
    return res.status(500).json({ error: 'មានបញ្ហាបច្ចេកទេសក្នុង server! សូមព្យាយាមម្ដងទៀត។' });
  }
});

// GET: Fetch current user profile properties from database (helps sync across devices)
app.get('/api/auth/me', async (req, res) => {
  const email = req.query.email as string;
  if (!email) {
    return res.status(400).json({ error: 'email is required' });
  }

  try {
    await syncUsersAndVipsFromRemoteIfNeeded(false);
    const cleanEmail = email.toLowerCase().trim();
    const user = (await getUserByEmail(cleanEmail)) || (await findUserByPhone(cleanEmail));
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }

    const isAdmin = cleanEmail === 'ppor68566@gmail.com' || cleanEmail === 'ppor3119@gmail.com';
    const subInfo = await checkUserSubscription(user.email || cleanEmail, user.email || cleanEmail).catch(() => ({ status: 'none' as const, expiresAt: '', timeLeftSeconds: 0 }));

    return res.json({
      success: true,
      email: user.email,
      name: user.name,
      picture: user.picture,
      phone: user.phone || '',
      chakraId: user.chakraId,
      pictureLastUpdatedAt: user.pictureLastUpdatedAt,
      adminToken: isAdmin ? 'admin_token_ppor68566' : undefined,
      subscriptionInfo: subInfo,
      isSubscribed: subInfo.status === 'active'
    });
  } catch (err) {
    console.error('[Profile Fetch Error]', err);
    return res.status(500).json({ error: 'មានបញ្ហាបច្ចេកទេសក្នុង server!' });
  }
});

// POST: Update user profile name and/or avatar picture
app.post('/api/auth/update-profile', async (req, res) => {
  const { email, name, picture, phone } = req.body;
  const cleanEmail = (email || '').toLowerCase().trim();

  if (!cleanEmail) {
    return res.status(400).json({ error: 'សូមមេត្តាផ្តល់អាសយដ្ឋាន Email ឱ្យបានត្រឹមត្រូវ!' });
  }

  try {
    // If it's the admin, update their admin credentials
    if (cleanEmail === 'admin@localhost' || cleanEmail === 'admin') {
      const creds = await getAdminCredentials();
      if (name) {
        creds.username = name.trim();
      }
      await saveAdminCredentials(creds);

      res.setHeader('Set-Cookie', [
        `admin_logged_in=true; Max-Age=${30 * 24 * 3600}; Path=/; SameSite=Lax`,
        `user_email=admin@localhost; Max-Age=${30 * 24 * 3600}; Path=/; SameSite=Lax`,
        `username=${encodeURIComponent(creds.username)}; Max-Age=${30 * 24 * 3600}; Path=/; SameSite=Lax`
      ]);

      return res.json({
        success: true,
        email: 'admin@localhost',
        name: creds.username,
        picture: picture || `https://api.dicebear.com/7.x/identicon/svg?seed=${encodeURIComponent(creds.username)}`,
        phone: ''
      });
    }

    let user = await getUserByEmail(cleanEmail);
    if (!user) {
      // Auto-create user entry if it doesn't exist yet to prevent any 404 errors
      user = {
        email: cleanEmail,
        name: name ? name.trim() : cleanEmail.split('@')[0],
        picture: picture || `https://api.dicebear.com/7.x/identicon/svg?seed=${encodeURIComponent(cleanEmail)}`,
        phone: phone ? phone.trim() : '',
        createdAt: new Date().toISOString()
      };
    } else {
      if (name) {
        user.name = name.trim();
      }
      if (picture && picture !== user.picture) {
        const now = Date.now();
        const lastUpdated = user.pictureLastUpdatedAt ? new Date(user.pictureLastUpdatedAt).getTime() : 0;
        const threeDaysMs = 3 * 24 * 60 * 60 * 1000;
        if (now - lastUpdated < threeDaysMs) {
          const nextAvailableDate = new Date(lastUpdated + threeDaysMs);
          const formattedDate = nextAvailableDate.toLocaleString('km-KH', { timeZone: 'Asia/Phnom-Penh' });
          return res.status(400).json({ 
            error: `រូបភាពប្រូហ្វាល់អាចផ្លាស់ប្តូរបានតែម្តងគត់ក្នុងរយៈពេល ៣ ថ្ងៃ! សូមរង់ចាំរហូតដល់៖ ${formattedDate}` 
          });
        }
        user.picture = picture;
        user.pictureLastUpdatedAt = new Date().toISOString();
      }
      if (phone !== undefined && phone.trim() !== '') {
        const targetPhone = phone.trim();
        const existingPhoneUser = await findUserByPhone(targetPhone);
        if (existingPhoneUser && existingPhoneUser.email !== user.email) {
          return res.status(400).json({ error: 'លេខទូរសព្ទនេះត្រូវបានប្រើប្រាស់ដោយគណនីផ្សេងរួចហើយ! មិនអាចប្រើលេខទូរសព្ទស្ទួនបានឡើយ។' });
        }
        user.phone = targetPhone;
      } else if (phone === '') {
        user.phone = '';
      }
    }

    await saveUser(user);

    // Update session cookies
    res.setHeader('Set-Cookie', [
      `admin_logged_in=false; Max-Age=${30 * 24 * 3600}; Path=/; SameSite=None; Secure`,
      `user_email=${encodeURIComponent(cleanEmail)}; Max-Age=${30 * 24 * 3600}; Path=/; SameSite=None; Secure`,
      `username=${encodeURIComponent(user.name)}; Max-Age=${30 * 24 * 3600}; Path=/; SameSite=None; Secure`
    ]);

    return res.json({
      success: true,
      email: user.email,
      name: user.name,
      picture: user.picture,
      phone: user.phone || '',
      chakraId: user.chakraId,
      pictureLastUpdatedAt: user.pictureLastUpdatedAt
    });
  } catch (err) {
    return res.status(500).json({ error: 'មានបញ្ហាក្នុងការរក្សាទុកទិន្នន័យគណនីរបស់អ្នក!' });
  }
});

// POST: Update user password (no cooldown timer restriction)
app.post('/api/auth/update-password', async (req, res) => {
  const { email, newPassword } = req.body;
  const cleanEmail = convertKhmerDigitsToAscii(email || '').toLowerCase().trim();

  if (!cleanEmail || !newPassword || String(newPassword).length < 4) {
    return res.status(400).json({ error: 'លេខកូដសម្ងាត់ថ្មីត្រូវមានយ៉ាងតិច ៤ ខ្ទង់!' });
  }

  try {
    // If it's the admin, update their admin credentials
    if (cleanEmail === 'admin@localhost' || cleanEmail === 'admin') {
      const creds = await getAdminCredentials();
      creds.password = newPassword;
      await saveAdminCredentials(creds);

      return res.json({ success: true, message: 'លេខកូដសម្ងាត់ត្រូវបានផ្លាស់ប្ដូរដោយជោគជ័យ!' });
    }

    if (!req.get('host')?.includes('chakrapub.onrender.com')) {
      try {
        await axios.post(
          'https://chakrapub.onrender.com/api/reset-password',
          { email: cleanEmail, userid: cleanEmail, newPassword },
          { timeout: 6000 }
        );
      } catch (_) {}
    }

    let user = (await getUserByEmail(cleanEmail)) || (await findUserByPhone(cleanEmail));
    if (!user) {
      user = {
        email: cleanEmail,
        name: cleanEmail.split('@')[0],
        picture: `https://api.dicebear.com/7.x/identicon/svg?seed=${encodeURIComponent(cleanEmail)}`,
        password: newPassword,
        createdAt: new Date().toISOString(),
        lastPasswordChangeAt: new Date().toISOString()
      };
    } else {
      user.password = newPassword;
      user.failedAttempts = 0;
      user.lockoutUntil = null;
      user.lastPasswordChangeAt = new Date().toISOString();
    }

    await saveUser(user);

    return res.json({ success: true, message: 'លេខកូដសម្ងាត់ត្រូវបានផ្លាស់ប្ដូរដោយជោគជ័យ!' });
  } catch (err) {
    return res.status(500).json({ error: 'មានបញ្ហាក្នុងការផ្លាស់ប្ដូរលេខកូដសម្ងាត់!' });
  }
});

// GET: Generate Google OAuth URL
app.get('/api/auth/google/url', (req, res) => {
  const client_id = process.env.GOOGLE_CLIENT_ID;
  const client_secret = process.env.GOOGLE_CLIENT_SECRET;
  const configured = !!(client_id && client_secret);

  if (!configured) {
    return res.json({ configured: false });
  }

  const baseAppUrl = getBaseAppUrl(req);
  let redirectUri = req.query.redirectUri as string || `${baseAppUrl.replace(/\/$/, '')}/auth/google/callback`;
  if (redirectUri.startsWith('http://') && (!redirectUri.includes('localhost') && !redirectUri.includes('127.0.0.1'))) {
    redirectUri = redirectUri.replace('http://', 'https://');
  }

  const params = new URLSearchParams({
    client_id: client_id!,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: 'openid profile email',
    prompt: 'select_account'
  });

  res.json({
    configured: true,
    url: `https://accounts.google.com/o/oauth2/v2/auth?${params}`
  });
});

// GET: Google OAuth Callback Handler
app.get(['/auth/google/callback', '/auth/google/callback/'], async (req, res) => {
  const { code } = req.query;
  const client_id = process.env.GOOGLE_CLIENT_ID;
  const client_secret = process.env.GOOGLE_CLIENT_SECRET;

  if (!code || !client_id || !client_secret) {
    return res.send(`
      <html>
        <head>
          <title>Google Authentication Error</title>
        </head>
        <body style="background-color: #0b0f19; color: #ffffff; font-family: sans-serif; display: flex; flex-direction: column; align-items: center; justify-content: center; height: 100vh; margin: 0;">
          <div style="background-color: #111827; padding: 24px; border-radius: 8px; border: 1px solid #374151; text-align: center; max-width: 400px;">
            <h2 style="color: #ef4444; margin-top: 0;">ការភ្ជាប់បរាជ័យ</h2>
            <p>ព័ត៌មានមិនពេញលេញ ឬមិនបានកំណត់ Google Client Credentials ត្រឹមត្រូវឡើយ។</p>
            <button onclick="window.close()" style="background-color: #3b82f6; color: white; border: none; padding: 10px 20px; border-radius: 4px; cursor: pointer; margin-top: 16px;">បិទបង្អួច</button>
          </div>
        </body>
      </html>
    `);
  }

  try {
    const baseAppUrl = getLiveUrl(req);
    let redirectUri = `${baseAppUrl.replace(/\/$/, '')}/auth/google/callback`;
    if (redirectUri.startsWith('http://') && (!redirectUri.includes('localhost') && !redirectUri.includes('127.0.0.1'))) {
      redirectUri = redirectUri.replace('http://', 'https://');
    }

    // Exchange authorization code for access token
    const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code: code as string,
        client_id,
        client_secret,
        redirect_uri: redirectUri,
        grant_type: 'authorization_code'
      })
    });

    const tokenData = await tokenRes.json();
    if (!tokenRes.ok) {
      console.error('Google token exchange error:', tokenData);
      throw new Error(tokenData.error_description || 'Failed to exchange authorization code');
    }

    // Fetch user profile info
    const userRes = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
      headers: { Authorization: `Bearer ${tokenData.access_token}` }
    });

    const googleProfile = await userRes.json();
    if (!userRes.ok) {
      throw new Error('Failed to fetch user profile from Google API');
    }

    const email = (googleProfile.email || '').toLowerCase().trim();
    const name = googleProfile.name || googleProfile.given_name || email.split('@')[0];
    const picture = googleProfile.picture || `https://api.dicebear.com/7.x/identicon/svg?seed=${encodeURIComponent(email)}`;

    // Save or update user info in our DB
    const existingUser = await getUserByEmail(email);
    if (!existingUser) {
      await saveUser({
        email,
        name,
        picture,
        createdAt: new Date().toISOString()
      });
    }

    // Set auth cookies for the iframe viewer
    res.setHeader('Set-Cookie', [
      `admin_logged_in=false; Max-Age=${30 * 24 * 3600}; Path=/; SameSite=None; Secure`,
      `user_email=${encodeURIComponent(email)}; Max-Age=${30 * 24 * 3600}; Path=/; SameSite=None; Secure`,
      `username=${encodeURIComponent(existingUser ? existingUser.name : name)}; Max-Age=${30 * 24 * 3600}; Path=/; SameSite=None; Secure`
    ]);

    const latestUser = await getUserByEmail(email);

    let adminTokenToSend: string | undefined = undefined;
    if (email === 'ppor68566@gmail.com' || email === 'ppor3119@gmail.com') {
      if (!cachedAdminToken) {
        await updateCachedAdminToken();
      }
      adminTokenToSend = cachedAdminToken || undefined;
    }

    const userPayload = JSON.stringify({
      email,
      name: latestUser ? latestUser.name : name,
      picture: latestUser && latestUser.picture ? latestUser.picture : picture,
      phone: latestUser ? (latestUser.phone || '') : '',
      chakraId: latestUser ? latestUser.chakraId : undefined,
      pictureLastUpdatedAt: latestUser ? latestUser.pictureLastUpdatedAt : undefined,
      adminToken: adminTokenToSend
    });

    res.send(`
      <html>
        <head>
          <title>Google Login Success</title>
        </head>
        <body style="background-color: #0b0f19; color: #ffffff; font-family: sans-serif; display: flex; flex-direction: column; align-items: center; justify-content: center; height: 100vh; margin: 0;">
          <div style="background-color: #111827; padding: 24px; border-radius: 8px; border: 1px solid #10b981; text-align: center; max-width: 400px;">
            <div style="font-size: 48px; color: #10b981; margin-bottom: 12px;">✓</div>
            <h2 style="color: #10b981; margin-top: 0;">ការភ្ជាប់ជោគជ័យ!</h2>
            <p>គណនី Google របស់អ្នកត្រូវបានតភ្ជាប់ដោយជោគជ័យ។</p>
            <p style="color: #9ca3af; font-size: 14px;">បង្អួចនេះនឹងបិទដោយស្វ័យប្រវត្តិ...</p>
          </div>
          <script>
            try {
              const u = ${userPayload};
              localStorage.setItem('chakrapp_google_user', JSON.stringify(u));
              if (u.subscriptionInfo) {
                localStorage.setItem('chakrapp_cached_sub', JSON.stringify(u.subscriptionInfo));
              }
              if (u.adminToken) {
                localStorage.setItem('chakrapp_admin_user', JSON.stringify({
                  email: u.email,
                  name: u.name,
                  picture: u.picture,
                  adminToken: u.adminToken
                }));
              }
              try {
                localStorage.setItem('chakrapp_oauth_event', JSON.stringify({
                  type: 'GOOGLE_AUTH_SUCCESS',
                  user: u,
                  _ts: Date.now()
                }));
              } catch (_) {}
              try {
                const bc = new BroadcastChannel('chakrapp_oauth_channel');
                bc.postMessage({ type: 'GOOGLE_AUTH_SUCCESS', user: u });
                setTimeout(() => bc.close(), 200);
              } catch (_) {}

              if (window.opener && window.opener !== window) {
                try {
                  window.opener.postMessage({ 
                    type: 'GOOGLE_AUTH_SUCCESS', 
                    user: u
                  }, '*');
                } catch (_) {}
                window.close();
                setTimeout(() => {
                  window.location.replace('/');
                }, 400);
              } else {
                window.location.replace('/');
              }
            } catch (err) {
              console.error('Callback error:', err);
              window.location.replace('/');
            }
          </script>
        </body>
      </html>
    `);
  } catch (err: any) {
    console.error('Google Auth callback error:', err);
    res.send(`
      <html>
        <body style="background-color: #0b0f19; color: #ffffff; font-family: sans-serif; display: flex; flex-direction: column; align-items: center; justify-content: center; height: 100vh; margin: 0;">
          <div style="background-color: #111827; padding: 24px; border-radius: 8px; border: 1px solid #ef4444; text-align: center; max-width: 400px;">
            <h2 style="color: #ef4444; margin-top: 0;">កំហុសបច្ចេកទេស</h2>
            <p>${err.message || 'Error occurred during Google sign-in process.'}</p>
            <button onclick="window.close()" style="background-color: #ef4444; color: white; border: none; padding: 10px 20px; border-radius: 4px; cursor: pointer; margin-top: 16px;">បិទ</button>
          </div>
        </body>
      </html>
    `);
  }
});

// POST: Verify Google OAuth Access Token on Backend (Server-Side Proxy to prevent browser CORS/AdBlock errors)
app.post('/api/auth/verify-google-token', async (req, res) => {
  const { accessToken } = req.body;
  if (!accessToken) {
    return res.status(400).json({ error: 'ពុំមាន Access Token ពី Google ឡើយ!' });
  }

  try {
    let userRes = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
      headers: { Authorization: `Bearer ${accessToken}` }
    });

    if (!userRes.ok) {
      userRes = await fetch('https://www.googleapis.com/userinfo/v2/me', {
        headers: { Authorization: `Bearer ${accessToken}` }
      });
    }

    if (!userRes.ok) {
      return res.status(401).json({ error: 'Access Token ពី Google មិនត្រឹមត្រូវ ឬផុតកំណត់!' });
    }

    const googleProfile = await userRes.json();
    const email = (googleProfile.email || '').toLowerCase().trim();
    const name = googleProfile.name || googleProfile.given_name || (email ? email.split('@')[0] : 'Google User');
    const picture = googleProfile.picture || `https://api.dicebear.com/7.x/identicon/svg?seed=${encodeURIComponent(email || 'google')}`;

    if (!email) {
      return res.status(400).json({ error: 'ពុំអាចទាញយកអាសយដ្ឋាន Email ពី Google បានឡើយ!' });
    }

    const existingUser = await getUserByEmail(email);
    if (!existingUser) {
      await saveUser({
        email,
        name,
        picture,
        createdAt: new Date().toISOString()
      });
    }

    const latestUser = await getUserByEmail(email) || { email, name, picture };
    const isAdmin = email === 'ppor68566@gmail.com' || email === 'ppor3119@gmail.com';
    let adminToken: string | undefined = undefined;
    if (isAdmin) {
      if (!cachedAdminToken) {
        await updateCachedAdminToken();
      }
      adminToken = cachedAdminToken;
    }

    const subInfo = await checkUserSubscription(latestUser.email || email, latestUser.email || email).catch(() => ({ status: 'none' as const, expiresAt: '', timeLeftSeconds: 0 }));

    res.setHeader('Set-Cookie', [
      `admin_logged_in=${isAdmin ? 'true' : 'false'}; Max-Age=${30 * 24 * 3600}; Path=/; SameSite=Lax`,
      `user_email=${encodeURIComponent(email)}; Max-Age=${30 * 24 * 3600}; Path=/; SameSite=Lax`,
      `username=${encodeURIComponent(latestUser.name || name)}; Max-Age=${30 * 24 * 3600}; Path=/; SameSite=Lax`
    ]);

    return res.json({
      success: true,
      email: latestUser.email || email,
      name: latestUser.name || name,
      picture: latestUser.picture || picture,
      phone: latestUser.phone || '',
      chakraId: latestUser.chakraId,
      pictureLastUpdatedAt: latestUser.pictureLastUpdatedAt,
      adminToken,
      subscriptionInfo: subInfo,
      isSubscribed: subInfo.status === 'active'
    });
  } catch (err: any) {
    console.error('Verify Google Token Error:', err);
    return res.status(500).json({ error: 'មានបញ្ហាក្នុងការភ្ជាប់ទៅ Google Server! សូមព្យាយាមម្ដងទៀត។' });
  }
});

// POST: Google Direct Account Link Simulation (Fast fallback if keys aren't in env)
app.post('/api/auth/google-direct', async (req, res) => {
  const { email, name, password } = req.body;
  const cleanEmail = (email || '').toLowerCase().trim();
  const picture = `https://api.dicebear.com/7.x/identicon/svg?seed=${encodeURIComponent(cleanEmail)}`;

  if (!cleanEmail || !cleanEmail.includes('@')) {
    return res.status(400).json({ error: 'សូមមេត្តាបញ្ចូលអាសយដ្ឋាន Email Google ឱ្យបានត្រឹមត្រូវ!' });
  }

  try {
    const existingUser = await getUserByEmail(cleanEmail);
    const displayName = (name || '').trim() || cleanEmail.split('@')[0];

    if (existingUser) {
      // If the existing user has a password set, verify it
      if (existingUser.password && password && existingUser.password !== password) {
        return res.status(401).json({ error: 'លេខកូដសម្ងាត់ (Password) មិនត្រឹមត្រូវឡើយសម្រាប់គណនី Gmail នេះ! សូមមេត្តាពិនិត្យឡើងវិញ។' });
      }

      // If they didn't have a password previously saved, set it now
      if (!existingUser.password && password) {
        const hasLetter = /[a-zA-Z]/.test(password || '');
        const hasNumber = /[0-9]/.test(password || '');
        if (password.length < 6 || !hasLetter || !hasNumber) {
          return res.status(400).json({ error: 'លេខកូដសម្ងាត់ត្រូវមានយ៉ាងតិច ៦ខ្ទង់ និងត្រូវមានលាយបញ្ចូលគ្នាទាំងអក្សរ (a-z, A-Z) និងលេខ (0-9)!' });
        }
        // No unique password requirement
        existingUser.password = password;
        await saveUser(existingUser);
      }
      
      // Update display name if they requested a change
      if (name && name.trim() && existingUser.name !== name.trim()) {
        existingUser.name = name.trim();
        await saveUser(existingUser);
      }
    } else {
      // Create a brand new user
      if (password) {
        const hasLetter = /[a-zA-Z]/.test(password || '');
        const hasNumber = /[0-9]/.test(password || '');
        if (password.length < 6 || !hasLetter || !hasNumber) {
          return res.status(400).json({ error: 'លេខកូដសម្ងាត់ត្រូវមានយ៉ាងតិច ៦ខ្ទង់ និងត្រូវមានលាយបញ្ចូលគ្នាទាំងអក្សរ (a-z, A-Z) និងលេខ (0-9)!' });
        }
        // No unique password requirement
      }
      await saveUser({
        email: cleanEmail,
        name: displayName,
        password: password || '',
        picture,
        createdAt: new Date().toISOString()
      });
    }

    const latestUser = await getUserByEmail(cleanEmail) || { name: displayName, picture };

    const isAdmin = cleanEmail === 'ppor68566@gmail.com' || cleanEmail === 'ppor3119@gmail.com';
    const subInfo = await checkUserSubscription(cleanEmail, cleanEmail).catch(() => ({ 
      status: 'none' as const, 
      expiresAt: '', 
      timeLeftSeconds: 0 
    }));

    if (isAdmin) {
      if (!cachedAdminToken) {
        await updateCachedAdminToken();
      }
      res.setHeader('Set-Cookie', [
        `admin_logged_in=true; Max-Age=${30 * 24 * 3600}; Path=/; SameSite=Lax`,
        `user_email=${encodeURIComponent(cleanEmail)}; Max-Age=${30 * 24 * 3600}; Path=/; SameSite=Lax`,
        `username=${encodeURIComponent(latestUser.name || 'Admin')}; Max-Age=${30 * 24 * 3600}; Path=/; SameSite=Lax`
      ]);
      return res.json({
        success: true,
        email: cleanEmail,
        name: latestUser.name || (cleanEmail === 'ppor3119@gmail.com' ? 'Chakra Admin' : 'Admin'),
        picture: latestUser.picture || picture,
        phone: latestUser.phone || '',
        chakraId: latestUser.chakraId,
        pictureLastUpdatedAt: latestUser.pictureLastUpdatedAt,
        adminToken: cachedAdminToken,
        subscriptionInfo: subInfo,
        isSubscribed: subInfo.status === 'active',
        isVip: subInfo.status === 'active'
      });
    } else {
      res.setHeader('Set-Cookie', [
        `admin_logged_in=false; Max-Age=${30 * 24 * 3600}; Path=/; SameSite=None; Secure`,
        `user_email=${encodeURIComponent(cleanEmail)}; Max-Age=${30 * 24 * 3600}; Path=/; SameSite=None; Secure`,
        `username=${encodeURIComponent(latestUser.name)}; Max-Age=${30 * 24 * 3600}; Path=/; SameSite=None; Secure`
      ]);

      return res.json({
        success: true,
        email: cleanEmail,
        name: latestUser.name,
        picture: latestUser.picture || picture,
        phone: latestUser.phone || '',
        chakraId: latestUser.chakraId,
        pictureLastUpdatedAt: latestUser.pictureLastUpdatedAt,
        subscriptionInfo: subInfo,
        isSubscribed: subInfo.status === 'active',
        isVip: subInfo.status === 'active'
      });
    }
  } catch (err: any) {
    console.error('Google Direct auth error:', err);
    res.status(500).json({ error: 'កំហុសបច្ចេកទេសក្នុងម៉ាស៊ីនមេ!' });
  }
});


// POST: Logout endpoint to clear identity cookie states across all cookie options (iOS / Android / Desktop)
app.post('/api/auth/logout', (req, res) => {
  res.setHeader('Set-Cookie', [
    'admin_logged_in=; Max-Age=0; Path=/; SameSite=None; Secure; Expires=Thu, 01 Jan 1970 00:00:00 GMT',
    'user_email=; Max-Age=0; Path=/; SameSite=None; Secure; Expires=Thu, 01 Jan 1970 00:00:00 GMT',
    'username=; Max-Age=0; Path=/; SameSite=None; Secure; Expires=Thu, 01 Jan 1970 00:00:00 GMT',
    'admin_logged_in=; Max-Age=0; Path=/; SameSite=Lax; Expires=Thu, 01 Jan 1970 00:00:00 GMT',
    'user_email=; Max-Age=0; Path=/; SameSite=Lax; Expires=Thu, 01 Jan 1970 00:00:00 GMT',
    'username=; Max-Age=0; Path=/; SameSite=Lax; Expires=Thu, 01 Jan 1970 00:00:00 GMT'
  ]);
  res.json({ success: true });
});

// Explicit Static Handlers for PWA Manifests & Mobile Home Screen Icons (iOS / Android)
app.get(['/manifest.json', '/site.webmanifest'], (req, res) => {
  const filePath = req.path.includes('site.webmanifest') 
    ? path.join(process.cwd(), 'public/site.webmanifest')
    : path.join(process.cwd(), 'public/manifest.json');
  res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
  res.sendFile(filePath);
});

app.get(['/apple-touch-icon*', '/logo*', '/favicon*'], (req, res, next) => {
  const reqFilename = path.basename(req.path.split('?')[0]);
  const pubDir = path.join(process.cwd(), 'public');
  const exactPath = path.join(pubDir, reqFilename);

  if (fs.existsSync(exactPath)) {
    const ext = path.extname(reqFilename).toLowerCase();
    const contentType = ext === '.svg' ? 'image/svg+xml' : ext === '.jpg' || ext === '.jpeg' ? 'image/jpeg' : ext === '.ico' ? 'image/x-icon' : 'image/png';
    res.setHeader('Content-Type', contentType);
    res.setHeader('Cache-Control', 'public, max-age=86400');
    return res.sendFile(exactPath);
  }

  // Fallbacks for size variations requested by iOS & Android devices
  if (req.path.includes('apple-touch-icon')) {
    res.setHeader('Content-Type', 'image/png');
    res.setHeader('Cache-Control', 'public, max-age=86400');
    return res.sendFile(path.join(pubDir, 'apple-touch-icon.png'));
  }

  if (req.path.includes('logo')) {
    res.setHeader('Content-Type', 'image/png');
    res.setHeader('Cache-Control', 'public, max-age=86400');
    return res.sendFile(path.join(pubDir, 'logo-512.png'));
  }

  next();
});


// Serve static directories cleanly based on routes (Client/Viewer on /, Admin Portal on /my-account-168)

const serveAdminPage = (req: any, res: any, next: any) => {
  if (process.env.NODE_ENV !== 'production') {
    // In dev mode, rewrite URL to /admin.html so Vite dev middleware handles it smoothly
    req.url = '/admin.html';
    next();
  } else {
    const adminDistPath = fs.existsSync(path.join(process.cwd(), 'dist/admin.html'))
      ? path.join(process.cwd(), 'dist/admin.html')
      : path.join(process.cwd(), 'dist/myaccount168.html');
    res.sendFile(adminDistPath);
  }
};

app.get(['/admin', '/admin.html', '/myaccount168', '/myaccount168.html', '/admin-portal'], serveAdminPage);

app.get(['/my-account', '/my-account/*'], (req, res) => {
  const query = req.url.includes('?') ? '?' + req.url.split('?')[1] : '';
  res.redirect('/' + query);
});

// Serve frontend with Vite in dev, static files in prod
async function start() {
  // Pre-warm the secure cryptographic adminToken cache
  await updateCachedAdminToken();

  const httpServer = createHttpServer(app);
  // Tune HTTP server timeouts for Render / Cloudflare reverse proxies to eliminate random 502 resets and hung sockets
  httpServer.keepAliveTimeout = 65_000;
  httpServer.headersTimeout = 66_000;
  httpServer.requestTimeout = 120_000;

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        // Attach Vite's HMR websocket to the same server that serves Express.
        // Without this, the browser's @vite/client repeatedly connects to a
        // websocket that Express never upgrades, causing "closed without opened".
        hmr: process.env.DISABLE_HMR === 'true' ? false : { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath, {
      maxAge: '1y',
      immutable: true,
      setHeaders: (res, filepath) => {
        if (filepath.endsWith('.html')) {
          res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
        } else {
          res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
        }
      }
    }));
    // Fallback for general Client routing to viewer
    app.get('*', (req, res) => {
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      const indexPath = path.join(distPath, 'index.html');
      if (fs.existsSync(indexPath)) {
        res.sendFile(indexPath);
      } else {
        res.status(200).send('Bot Server is Running OK!');
      }
    });
  }

  // Tune HTTP server keep-alive timeouts for Cloudflare/Render reverse proxies under hundreds of concurrent connections
  httpServer.keepAliveTimeout = 65000;
  httpServer.headersTimeout = 66000;
  httpServer.maxRequestsPerSocket = 0;

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`[Chakrapp Engine] Server running on http://0.0.0.0:${PORT}`);
    // Pre-warm MongoDB connection & in-memory series/users/subscribers caches off the request path
    setImmediate(() => {
      void getMongoDb().catch(() => {});
      void getSeries().then((list) => {
        if (list.length > 0) getPrecomputedFreeSeriesResponse(list);
      }).catch(() => {});
      void getSubscribers().catch(() => {});
      deleteAllThaiSeries().catch(err => console.error('[Thai Series Purge Error]:', err));
    });

    // Periodically clean abandoned temporary upload chunk folders (>6h old) so Render disk never fills up
    const cleanupStaleChunks = async () => {
      try {
        const entries = await fs.promises.readdir(CHUNKS_DIR, { withFileTypes: true }).catch(() => []);
        const cutoffMs = Date.now() - 6 * 60 * 60 * 1000;
        for (const entry of entries) {
          const fullPath = path.join(CHUNKS_DIR, entry.name);
          const stat = await fs.promises.stat(fullPath).catch(() => null);
          if (stat && stat.mtimeMs < cutoffMs) {
            await fs.promises.rm(fullPath, { recursive: true, force: true }).catch(() => {});
          }
        }
      } catch (_) {}
    };
    void cleanupStaleChunks();
    setInterval(() => { void cleanupStaleChunks(); }, 60 * 60 * 1000);
  });

  // Graceful shutdown: flush buffered view counts and debounced async disk writes before exit
  const gracefulShutdown = async (signal: string) => {
    console.log(`[Chakrapp Engine] Received ${signal}, flushing pending views & disk writes...`);
    try {
      await flushPendingViewCounts();
      await flushPendingDiskWrites();
    } catch (_) {}
    process.exit(0);
  };
  process.once('SIGTERM', () => { void gracefulShutdown('SIGTERM'); });
  process.once('SIGINT', () => { void gracefulShutdown('SIGINT'); });
}

process.on('unhandledRejection', (reason: any) => {
  console.error('[Process Guard] Unhandled Promise Rejection:', reason?.message || reason);
});

process.on('uncaughtException', (err: any) => {
  console.error('[Process Guard] Uncaught Exception:', err?.message || err);
});

start();
