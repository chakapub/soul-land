import fs from 'fs';
import path from 'path';
import { MongoClient, Db } from 'mongodb';
import axios from 'axios';
import { sortVipSubscribersNewestFirst } from './utils/vip';
import { mergeReceivedPaymentSafely } from './utils/paymentVerification';

const DATA_DIR = path.join(process.cwd(), 'data');
const DB_FILE = path.join(DATA_DIR, 'db.json');
const SERIES_FILE = path.join(DATA_DIR, 'series.json');
const USERS_FILE = path.join(DATA_DIR, 'users.json');
const VIP_USERS_FILE = path.join(DATA_DIR, 'vip_users.json');

// Local Database Helpers with in-memory caching for maximum throughput declared at top to avoid TDZ ReferenceErrors
let localDbCache: any = null;

if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

export function sanitizeCoverUrl(coverUrl: string): string {
  if (!coverUrl || typeof coverUrl !== 'string') return coverUrl || '';
  const trimmed = coverUrl.trim();
  if (/^https?:\/\/covers\//i.test(trimmed)) {
    return trimmed.replace(/^https?:\/\/covers\//i, '/covers/');
  }
  if (trimmed.startsWith('covers/')) {
    return `/${trimmed}`;
  }
  // If an admin accidentally pasted a Rumble embed link as coverUrl, use its extracted Rumble CDN thumbnail
  if (/rumble\.com\/embed\/v7ewsaa/i.test(trimmed)) {
    return 'https://hugh.cdn.rumble.cloud/video/fww1/bf/s8/6/O/O/g/8/OOg8A.daa.jpg';
  }
  return trimmed;
}

export const DEFAULT_SERIES_COVERS: Record<string, string> = {
  'series-1784572483714': 'https://i.postimg.cc/rytVWJ51/IMG-6065.jpg', // ទឹកដីថាមពលវិញ្ញាណវគ្គ ៥
  'series-1787790641030': 'https://i.postimg.cc/4dnfvdfh/IMG-6586.jpg', // គុជអមតៈធានី (Renegade Immortal)
  'series-1788707130224': 'https://i.postimg.cc/0NPrSPKm/IMG-6575.jpg', // អមតៈនៃដាវ
  'series-1788711025551': 'https://i.postimg.cc/sDwg2Dvf/IMG-6572.jpg', // ប្រយុទ្ធទៅកាន់មេឃា (Battle Through the Heavens)
  'series-1788712125910': '/covers/IMG-6579.jpg', // ដែនដីថាមពលវិញ្ញាណ រដូវកាលទី១
  'series-1788713509049': '/covers/IMG-6584.jpg', // ដំណើរឆ្ពោះទៅរកភាពអមតៈ
  'series-1788880618746': '/covers/IMG-6605.jpg', // អាណាចក្រខាងវិញ្ញាណ
  'series-1788946949639': '/covers/IMG-6626.jpg', // ឆ្លងភពមកកាន់សម័យរាជវង្សមឹង
  'series-1789160372563': 'https://i.postimg.cc/DzjpNqNB/IMG-6659.jpg', // សាលាសិល្បៈក្បាច់គុនបូព៌ា
  'series-1792871519411': 'https://hugh.cdn.rumble.cloud/video/fww1/bf/s8/6/O/O/g/8/OOg8A.daa.jpg', // ឆ្លងភពមិនទទួលបានប្រពន្ធ័ដោយសារមានបញ្ហា
  'series-1796124955701': 'https://i.postimg.cc/TYyCDwLt/IMG-8212.jpg', // គូស្វាមីភរិយាភ្ញាក់ដឹងខ្លួន
};

export const DEFAULT_SERIES_TITLES: Record<string, string> = {
  'series-1796124955701': 'គូស្វាមីភរិយាភ្ញាក់ដឹងខ្លួន',
};

export const REMOVED_DOMAIN_SERIES_IDS = new Set([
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

const FAKE_SEED_IDS = new Set([
  '1', '2', '3',
  'series-donghua-sample-1', 'series-donghua-sample-2', 'series-donghua-sample-3',
  'series-movie-sample-1', 'series-movie-sample-2', 'series-movie-sample-3',
  'series-anime-sample-1', 'series-anime-sample-2', 'series-anime-sample-3',
  'series-recap-sample-1', 'series-recap-sample-2', 'series-recap-sample-3',
  'series-ai-sample-1', 'series-ai-sample-2', 'series-ai-sample-3',
  ...Array.from(REMOVED_DOMAIN_SERIES_IDS)
]);

const FAKE_SEED_TITLES = new Set([
  'វាសនាអ្នកស្នងតំណែង',
  'បេះដូងកុលាបក្រហម',
  'អំណាចស្នេហ៍រាជវង្ស',
  'មហាយុទ្ធសិល្ប៍ទេពធីតាភ្លើង',
  'អាណាចក្រនាគរាជ 3D',
  'កំពូលអ្នកប្រយុទ្ធឆ្លងភព',
  'បេសកកម្មជួយសង្គ្រោះភពផែនដី',
  'អាថ៌កំបាំងកោះមរណៈ',
  'សង្គ្រាមការពារទឹកដីកំណើត',
  'ដាវพิฆាតអសុរា (Demon Slayer)',
  'មហាវេទមន្តសមរភូមិ (Jujutsu)',
  'អ្នកប្រមាញ់កំណប់អាថ៌កំបាំង',
  'សម្រាយរឿង៖ អាថ៌កំបាំងភូមិបណ្តាសា',
  'សម្រាយរឿង៖ រត់គេចពីគុកមរណៈក្នុងរយៈពេល ២៤ ម៉ោង',
  'សម្រាយរឿង៖ កំពូលអ្នកស៊ើបអង្កេតឆ្លងសម័យ',
  'ចក្រវាឡ AI សតវត្សរ៍ទី ៣០',
  'មនុស្សយន្តមានវិញ្ញាណ (AI Awakening)',
  'វិបត្តិមេរោគ AI អាថ៌កំបាំង'
]);

export function sanitizeSeriesList(seriesList: any[]): any[] {
  if (!Array.isArray(seriesList)) return [];
  return seriesList
    .filter(s => s && !FAKE_SEED_IDS.has(String(s.id || '').trim()) && !FAKE_SEED_TITLES.has(String(s.title || '').trim()) && s.domain !== 'donghua' && s.domain !== 'anime' && s.domain !== 'movie')
    .map(s => {
    if (!s) return s;
    let cover = sanitizeCoverUrl(s.coverUrl);
    if ((!cover || /rumble\.com\/embed\//i.test(cover)) && s.id && DEFAULT_SERIES_COVERS[s.id]) {
      cover = DEFAULT_SERIES_COVERS[s.id];
    }
    const cleanTitle = (typeof s.title === 'string' && s.title.trim())
      ? s.title.trim()
      : (s.id && DEFAULT_SERIES_TITLES[s.id]) || 'រឿងថ្មី';
    const episodes = (Array.isArray(s.episodes) ? s.episodes : []).map((ep: any) => {
      let duration = ep?.duration ? String(ep.duration).trim() : '';
      if (duration === '207:26') duration = '26:22';
      if (s.id === 'series-1787790641030' && ep.episodeNumber === 2 && duration === '15:00') duration = '22:14';
      if (s.id === 'series-1788946949639' && ep.episodeNumber === 1 && duration === '15:00') duration = '3:27:27';
      if (s.id === 'series-1789160372563' && ep.episodeNumber === 1 && duration === '15:00') duration = '23:32';
      
      if (duration === '15:00' || duration === '10:00' || !duration) {
        duration = '00:00';
      }
      return {
        ...ep,
        duration: duration
      };
    });
    let cleanCategory = s.category;
    if (s.domain && s.domain !== 'series' && s.domain !== 'khmer') {
      const lowerCat = String(cleanCategory || '').toLowerCase().trim();
      if (!cleanCategory || lowerCat === 'donghua 3d' || lowerCat === 'donghua 2d') {
        cleanCategory = (s.subGenre && String(s.subGenre).trim()) || (Array.isArray(s.genres) && s.genres[0]) || 'វាយប្រហារ';
      }
    }
    return {
      ...s,
      title: cleanTitle,
      category: cleanCategory,
      coverUrl: cover,
      episodes
    };
  });
}

// ---- High-Performance Non-Blocking Atomic Async Disk Writer ----
// Coalesces rapid mutations and writes via fs.promises + temp-file rename so the Node.js event loop never stalls.
interface PendingDiskWrite {
  timer: NodeJS.Timeout | null;
  getPayload: () => any;
}

const pendingDiskWrites = new Map<string, PendingDiskWrite>();
const activeDiskWriteChains = new Map<string, Promise<void>>();

async function writeJsonAtomicallyAsync(filePath: string, payload: any): Promise<void> {
  const prevChain = activeDiskWriteChains.get(filePath) || Promise.resolve();
  const nextChain = prevChain
    .catch(() => {})
    .then(async () => {
      const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
      try {
        const serialized = JSON.stringify(payload);
        await fs.promises.writeFile(tmpPath, serialized, 'utf-8');
        await fs.promises.rename(tmpPath, filePath);
      } catch (err: any) {
        try {
          await fs.promises.unlink(tmpPath);
        } catch (_) {}
        console.error(`[Async Disk Write] Failed for ${path.basename(filePath)}:`, err?.message);
      }
    });
  activeDiskWriteChains.set(filePath, nextChain);
  await nextChain;
}

function scheduleAsyncJsonWrite(filePath: string, getPayload: () => any, delayMs = 600): void {
  const existing = pendingDiskWrites.get(filePath);
  if (existing?.timer) {
    clearTimeout(existing.timer);
  }
  const timer = setTimeout(() => {
    const entry = pendingDiskWrites.get(filePath);
    if (!entry) return;
    pendingDiskWrites.delete(filePath);
    try {
      const payload = entry.getPayload();
      void writeJsonAtomicallyAsync(filePath, payload);
    } catch (err: any) {
      console.error(`[Async Disk Write] Payload error for ${path.basename(filePath)}:`, err?.message);
    }
  }, delayMs);
  if (typeof (timer as any).unref === 'function') {
    (timer as any).unref();
  }
  pendingDiskWrites.set(filePath, { timer, getPayload });
}

export async function flushPendingDiskWrites(): Promise<void> {
  const flushPromises: Promise<void>[] = [];
  for (const [filePath, entry] of Array.from(pendingDiskWrites.entries())) {
    if (entry.timer) clearTimeout(entry.timer);
    pendingDiskWrites.delete(filePath);
    try {
      flushPromises.push(writeJsonAtomicallyAsync(filePath, entry.getPayload()));
    } catch (_) {}
  }
  for (const chain of activeDiskWriteChains.values()) {
    flushPromises.push(chain.catch(() => {}));
  }
  await Promise.allSettled(flushPromises);
}

// Master backup is generated dynamically on demand by /api/export/master_backup.json — no redundant multi-MB disk duplicate needed
export function writeMasterBackupFile(_immediate = false): void {
  // Intentionally no-op to save disk space and I/O on Render
}

// Standalone File Backup Helpers for Series, Users and VIP Members
export function readSeriesFile(): any[] {
  try {
    if (fs.existsSync(SERIES_FILE)) {
      const content = fs.readFileSync(SERIES_FILE, 'utf-8').trim();
      if (!content) return [];
      const parsed = JSON.parse(content);
      if (Array.isArray(parsed) && parsed.length > 0) {
        return sanitizeSeriesList(parsed);
      }
    }
  } catch (err) {
    console.error('[Series Backup File] Read error:', (err as any)?.message);
  }
  return [];
}

export function writeSeriesFile(seriesList: any[]): void {
  try {
    if (!Array.isArray(seriesList)) return;
    const snapshot = seriesList;
    scheduleAsyncJsonWrite(SERIES_FILE, () => snapshot, 750);
    writeMasterBackupFile();
  } catch (err) {
    console.error('[Series Backup File] Write error:', (err as any)?.message);
  }
}

export function readUsersFile(): any[] {
  try {
    if (fs.existsSync(USERS_FILE)) {
      const content = fs.readFileSync(USERS_FILE, 'utf-8').trim();
      if (!content) return [];
      const parsed = JSON.parse(content);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch (err) {
    console.error('[Users Backup File] Read error:', (err as any)?.message);
  }
  return [];
}

export function writeUsersFile(users: any[]): void {
  try {
    if (!Array.isArray(users)) return;
    const snapshot = users;
    scheduleAsyncJsonWrite(USERS_FILE, () => snapshot, 750);
    writeMasterBackupFile();
  } catch (err) {
    console.error('[Users Backup File] Write error:', (err as any)?.message);
  }
}

export function readVipUsersFile(): any[] {
  try {
    if (fs.existsSync(VIP_USERS_FILE)) {
      const content = fs.readFileSync(VIP_USERS_FILE, 'utf-8').trim();
      if (!content) return [];
      const parsed = JSON.parse(content);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch (err) {
    console.error('[VIP Users Backup File] Read error:', (err as any)?.message);
  }
  return [];
}

export function writeVipUsersFile(vips: any[]): void {
  try {
    if (!Array.isArray(vips)) return;
    const snapshot = vips;
    scheduleAsyncJsonWrite(VIP_USERS_FILE, () => snapshot, 500);
    writeMasterBackupFile();
  } catch (err) {
    console.error('[VIP Users Backup File] Write error:', (err as any)?.message);
  }
}

// Auto-sync files on module load (non-blocking)
export function ensureDataFilesExist(): void {
  try {
    const local = readLocalDb();
    if (!fs.existsSync(SERIES_FILE) || fs.statSync(SERIES_FILE).size === 0 || readSeriesFile().length === 0) {
      writeSeriesFile(local.series || []);
    }
    if (!fs.existsSync(USERS_FILE) || fs.statSync(USERS_FILE).size === 0) {
      writeUsersFile(local.users || []);
    }
    if (!fs.existsSync(VIP_USERS_FILE) || fs.statSync(VIP_USERS_FILE).size === 0) {
      writeVipUsersFile(local.subscribers || []);
    }
    writeMasterBackupFile();
  } catch (err) {
    console.error('[Data Files Sync] Error initializing data files:', err);
  }
}

// Initial default seed payload
const initialSeedDatabase = {
  series: [] as any[],
  subscribers: [] as any[]
};

// Cached connection variables
let mongoClient: MongoClient | null = null;
let mongoDb: Db | null = null;
let mongoConnectPromise: Promise<Db | null> | null = null;
let hasFailedConnection = false;
let lastConnectionAttempt = 0;
let mongoRetryCooldownMs = 60000;
let hasLoggedMongoFallback = false;
let hasRunBackgroundMongoBootstrap = false;

export function handleMongoError(err: any, opName?: string) {
  hasFailedConnection = true;
  lastConnectionAttempt = Date.now();
  if (mongoClient) {
    try {
      mongoClient.close().catch(() => {});
    } catch (_) {}
  }
  mongoClient = null;
  mongoDb = null;
  const msg = String(err?.message || err || '');
  const isTlsOrBlocked = /tlsv1 alert|SSL routines|SSL alert|ServerSelection|ECONNREFUSED|ETIMEDOUT|ENOTFOUND/i.test(msg);
  if (isTlsOrBlocked) {
    mongoRetryCooldownMs = 30 * 60 * 1000; // 30 minutes backoff when TLS/IP access is blocked
  }
  if (!hasLoggedMongoFallback) {
    hasLoggedMongoFallback = true;
    const reason = isTlsOrBlocked
      ? 'TLS/network access unavailable in this environment'
      : 'cloud connection unavailable';
    console.log(`[DB Service] Cloud ${opName || 'operation'} notice (${reason}). Using local JSON data engine.`);
  }
}

async function runBackgroundMongoBootstrap(db: Db): Promise<void> {
  // 1. Ensure high-performance indexes in parallel (never blocks incoming requests)
  await Promise.allSettled([
    db.collection('users').createIndex({ email: 1 }, { unique: true }),
    db.collection('users').createIndex({ phone: 1 }),
    db.collection('users').createIndex({ chakraId: 1 }),
    db.collection('series').createIndex({ id: 1 }),
    db.collection('series').createIndex({ slug: 1 }),
    db.collection('series').createIndex({ createdAt: -1 }),
    db.collection('subscribers').createIndex({ userId: 1 }),
    db.collection('watch_history').createIndex({ userId: 1, updatedAt: -1 }),
    db.collection('bookmarks').createIndex({ userId: 1 }),
    db.collection('comments').createIndex({ seriesId: 1, episodeNumber: 1 }),
    db.collection('received_payments').createIndex({ transactionId: 1 }),
    db.collection('purchase_history').createIndex({ subscribedAt: -1 }),
    db.collection('settings').createIndex({ id: 1 })
  ]);
  console.log('[Mongo Database] Indexes ensured successfully in background.');

  // 2. Auto-seed empty Atlas collections or warm local backup files in parallel without blocking API traffic
  const listCollections = await db.listCollections().toArray();
  const existingCols = new Set(listCollections.map((c) => c.name));

  const syncCollection = async (
    colName: string,
    getLocalItems: () => any[],
    onPullCloud: (items: any[]) => void
  ) => {
    try {
      const col = db.collection(colName);
      if (existingCols.has(colName)) {
        const count = await col.estimatedDocumentCount();
        if (count === 0) {
          const localItems = getLocalItems();
          if (localItems.length > 0) {
            await col.insertMany(localItems.map((item) => {
              const copy = { ...item };
              delete copy._id;
              return copy;
            }));
          }
        } else {
          const cloudItems = await col.find({}).toArray();
          onPullCloud(cloudItems);
        }
      } else {
        const localItems = getLocalItems();
        if (localItems.length > 0) {
          await col.insertMany(localItems.map((item) => {
            const copy = { ...item };
            delete copy._id;
            return copy;
          }));
        }
      }
    } catch (syncErr: any) {
      console.warn(`[Mongo Background Sync] ${colName} warning:`, syncErr?.message);
    }
  };

  await Promise.allSettled([
    syncCollection(
      'series',
      () => readLocalDb().series || [],
      (cloudSeries) => {
        const sanitizedCloudSeries = sanitizeSeriesList(cloudSeries);
        const local = readLocalDb();
        local.series = sanitizedCloudSeries;
        writeLocalDb(local);
        writeSeriesFile(sanitizedCloudSeries);
        cachedSeriesInMem = sanitizedCloudSeries;
        rebuildSeriesIndex(sanitizedCloudSeries);
        lastSeriesCacheTs = Date.now();
      }
    ),
    syncCollection(
      'users',
      () => readLocalDb().users || readUsersFile(),
      (cloudUsers) => {
        const local = readLocalDb();
        local.users = cloudUsers;
        writeLocalDb(local);
        writeUsersFile(cloudUsers);
      }
    ),
    syncCollection(
      'subscribers',
      () => readLocalDb().subscribers || readVipUsersFile(),
      (cloudSubs) => {
        const local = readLocalDb();
        local.subscribers = cloudSubs;
        writeLocalDb(local);
        writeVipUsersFile(cloudSubs);
      }
    ),
    syncCollection(
      'received_payments',
      () => readLocalDb().receivedPayments || [],
      (cloudPayments) => {
        const local = readLocalDb();
        local.receivedPayments = cloudPayments;
        writeLocalDb(local);
      }
    )
  ]);
}

// Attempt active connection to Atlas database with shared in-flight promise & pooling
export async function getMongoDb(): Promise<Db | null> {
  const uri = process.env.MONGODB_URI;
  if (!uri) {
    return null;
  }
  if (mongoDb) {
    return mongoDb;
  }

  const now = Date.now();
  if (hasFailedConnection && now - lastConnectionAttempt < mongoRetryCooldownMs) {
    // Throttle retries to avoid lagging API responses when Atlas is unreachable
    return null;
  }

  if (mongoConnectPromise) {
    return mongoConnectPromise;
  }

  mongoConnectPromise = (async () => {
    try {
      lastConnectionAttempt = Date.now();
      console.log('[Mongo Database] Connecting to cloud MongoDB Atlas cluster...');

      mongoClient = new MongoClient(uri, {
        maxPoolSize: 50,
        minPoolSize: 5,
        maxIdleTimeMS: 60000,
        serverSelectionTimeoutMS: 4000,
        connectTimeoutMS: 6000,
        socketTimeoutMS: 30000,
      });

      mongoClient.on('topologyClosed', () => {
        mongoDb = null;
      });

      await mongoClient.connect();
      const parsedUri = new URL(uri);
      const dbName = parsedUri.pathname.substring(1) || 'chakrapub';
      const connectedDb = mongoClient.db(dbName);
      mongoDb = connectedDb;
      hasFailedConnection = false;
      hasLoggedMongoFallback = false;
      mongoRetryCooldownMs = 60000;
      console.log(`[Mongo Database] Successfully connected to MongoDB Atlas Cloud! Database: ${dbName}`);

      // Defer index creation and local backup sync off the critical request path
      if (!hasRunBackgroundMongoBootstrap) {
        hasRunBackgroundMongoBootstrap = true;
        setImmediate(() => {
          runBackgroundMongoBootstrap(connectedDb).catch((err) => {
            console.warn('[Mongo Background Bootstrap] Notice:', err?.message);
          });
        });
      }

      return connectedDb;
    } catch (err: any) {
      handleMongoError(err, 'connection');
      return null;
    } finally {
      mongoConnectPromise = null;
    }
  })();

  return mongoConnectPromise;
}

// Local Database Helpers with in-memory caching for maximum throughput

function readLocalDb(): { series: any[]; subscribers: any[]; adminSettings?: { username: string; password: string; customAppUrl?: string; abaPaymentLink?: string; abaPaymentLink6Months?: string; abaPaymentLink12Months?: string; paywayPin?: string; paywayPinFailedAttempts?: number; paywayPinLockedUntil?: number }; [key: string]: any } {
  if (localDbCache) {
    return localDbCache;
  }
  try {
    if (!fs.existsSync(DB_FILE)) {
      const defaultDb = { ...initialSeedDatabase, adminSettings: { username: 'ppor3119@gmail.com', password: 'engpor22122003' } };
      fs.writeFileSync(DB_FILE, JSON.stringify(defaultDb, null, 2), 'utf-8');
      localDbCache = defaultDb;
      return defaultDb;
    }
    const content = fs.readFileSync(DB_FILE, 'utf-8').trim();
    if (!content) {
      const defaultDb = { ...initialSeedDatabase, adminSettings: { username: 'ppor3119@gmail.com', password: 'engpor22122003' } };
      localDbCache = defaultDb;
      return defaultDb;
    }
    const parsed = JSON.parse(content);
    if (!parsed.adminSettings) {
      parsed.adminSettings = { username: 'ppor3119@gmail.com', password: 'engpor22122003' };
    }
    if (Array.isArray(parsed.series)) {
      const rawLen = parsed.series.length;
      parsed.series = sanitizeSeriesList(parsed.series);
      if (parsed.series.length !== rawLen) {
        scheduleAsyncJsonWrite(DB_FILE, () => parsed, 200);
        writeSeriesFile(parsed.series);
      }
    }
    localDbCache = parsed;
    return parsed;
  } catch (err) {
    console.log('[Local DB] Completed safe local reading process');
    const fallback = { ...initialSeedDatabase, adminSettings: { username: 'ppor3119@gmail.com', password: 'engpor22122003' } };
    localDbCache = fallback;
    return fallback;
  }
}

function writeLocalDb(data: any) {
  localDbCache = data;
  scheduleAsyncJsonWrite(DB_FILE, () => localDbCache, 600);
}

// ---- Public Database Operations abstraction ----

let cachedSeriesInMem: any[] | null = null;
let cachedSeriesByIdMap = new Map<string, any>();
let lastSeriesCacheTs = 0;
let seriesCacheVersion = 0;
let inFlightSeriesPromise: Promise<any[]> | null = null;
let lastRemoteSeriesBackgroundSyncTs = 0;
const CACHE_MAX_AGE_MS = 300000; // 5 minutes memory cache (invalidated immediately on any write)

export function getSeriesCacheVersion(): number {
  return seriesCacheVersion;
}

function rebuildSeriesIndex(seriesList: any[]): void {
  const nextMap = new Map<string, any>();
  for (const s of seriesList) {
    if (s && s.id) nextMap.set(String(s.id), s);
  }
  cachedSeriesByIdMap = nextMap;
  seriesCacheVersion += 1;
}

export function clearSeriesMemoryCache(): void {
  cachedSeriesInMem = null;
  cachedSeriesByIdMap.clear();
  lastSeriesCacheTs = 0;
  seriesCacheVersion += 1;
}

const isUnwantedSeriesItem = (s: any): boolean => {
  if (!s) return false;
  const id = String(s.id || '').trim();
  if (id && REMOVED_DOMAIN_SERIES_IDS.has(id)) return true;
  if (s.domain === 'donghua' || s.domain === 'anime' || s.domain === 'movie') return true;
  const cat = (s.category || '').toLowerCase().trim();
  const title = (s.title || '').toLowerCase();
  return (
    cat === 'រឿងភាគខ្មែរ' ||
    cat === 'រឿងភាគចិន' ||
    cat === 'រឿងភាគកូរ៉េ' ||
    cat === 'រឿងភាគថៃ' ||
    cat === 'ភាពយន្តថៃ' ||
    cat.includes('ថៃ') ||
    cat.includes('thai') ||
    title.includes('រឿងភាគខ្មែរ') ||
    title.includes('រឿងភាគចិន') ||
    title.includes('រឿងភាគកូរ៉េ') ||
    title.includes('រឿងភាគថៃ')
  );
};

async function pullAndMergeRemoteSeries(baseList: any[]): Promise<any[] | null> {
  try {
    const remoteRes = await axios.get('https://chakrapub.onrender.com/api/series', { timeout: 6000 });
    if (remoteRes.data && Array.isArray(remoteRes.data.series) && remoteRes.data.series.length > 0) {
      const remoteSeries = remoteRes.data.series;
      const mergedById = new Map<string, any>();
      for (const item of baseList) {
        if (item && item.id) mergedById.set(item.id, item);
      }
      for (const remoteItem of remoteSeries) {
        if (remoteItem && remoteItem.id) {
          const existing = mergedById.get(remoteItem.id);
          if (!existing) {
            mergedById.set(remoteItem.id, remoteItem);
          } else {
            const localUpdatedTs = existing.updatedAt ? new Date(existing.updatedAt).getTime() : 0;
            const remoteUpdatedTs = remoteItem.updatedAt ? new Date(remoteItem.updatedAt).getTime() : 0;
            const hasNonDefaultLocalLayout = (existing.episodeLayout === 'none' || existing.episodeLayout === 'grid') && (!remoteItem.episodeLayout || remoteItem.episodeLayout === 'playlist');
            const preferLocalSettings = localUpdatedTs > remoteUpdatedTs || (localUpdatedTs >= remoteUpdatedTs && hasNonDefaultLocalLayout);
            mergedById.set(remoteItem.id, {
              ...existing,
              ...remoteItem,
              ...(preferLocalSettings ? {
                category: existing.category,
                subGenre: existing.subGenre,
                genres: existing.genres,
                vipStartEpisode: existing.vipStartEpisode,
                vipEpisodes: existing.vipEpisodes,
                quality: existing.quality,
                hideQualityBadge: existing.hideQualityBadge,
                episodeLayout: existing.episodeLayout,
                seasonNumber: existing.seasonNumber,
                totalSeasons: existing.totalSeasons,
                isEnded: existing.isEnded,
                isTrending: existing.isTrending,
                updatedAt: existing.updatedAt
              } : {}),
              views: Math.max(Number(existing.views || 0), Number(remoteItem.views || 0)),
              totalViews: Math.max(Number(existing.totalViews || 0), Number(remoteItem.totalViews || 0)),
              episodes: Array.isArray(remoteItem.episodes) && remoteItem.episodes.length >= (existing.episodes?.length || 0)
                ? remoteItem.episodes
                : existing.episodes
            });
          }
        }
      }
      return Array.from(mergedById.values());
    }
  } catch (e: any) {
    if (baseList.length === 0) {
      console.warn('[Database Auto-Sync] Could not reach cloud backend:', e.message);
    }
  }
  return null;
}

export async function getSeries(): Promise<any[]> {
  const now = Date.now();
  if (cachedSeriesInMem && cachedSeriesInMem.length > 0 && (now - lastSeriesCacheTs < CACHE_MAX_AGE_MS)) {
    return cachedSeriesInMem;
  }

  if (inFlightSeriesPromise) {
    return inFlightSeriesPromise;
  }

  inFlightSeriesPromise = (async () => {
    try {
      let mongoSeries: any[] = [];
      let loadedFromCloud = false;
      const db = await getMongoDb().catch(() => null);
      if (db) {
        try {
          mongoSeries = await db.collection('series').find({}).toArray();
          if (mongoSeries.length > 0) loadedFromCloud = true;
        } catch (e) {
          handleMongoError(e, 'getSeries');
        }
      }

      let finalRawList: any[] = [];

      if (mongoSeries && mongoSeries.length > 0) {
        // MongoDB Atlas is the single authoritative cloud truth
        finalRawList = mongoSeries;
      } else {
        // Fallback to local files immediately so requests never stall waiting on external Render cold starts
        const local = readLocalDb();
        const localSeries = local.series || [];
        const standaloneSeries = readSeriesFile();
        const seen = new Set<string>();
        const combined = [...localSeries, ...standaloneSeries];
        for (const item of combined) {
          if (item && item.id && !seen.has(item.id)) {
            seen.add(item.id);
            finalRawList.push(item);
          }
        }

        const syncNow = Date.now();
        if (finalRawList.length === 0) {
          // Only block when we have zero local series
          lastRemoteSeriesBackgroundSyncTs = syncNow;
          const merged = await pullAndMergeRemoteSeries(finalRawList);
          if (merged && merged.length > 0) {
            finalRawList = merged;
            loadedFromCloud = true;
            console.log(`[Database Auto-Sync] Synced ${finalRawList.length} series with cloud production backend.`);
          }
        } else if (syncNow - lastRemoteSeriesBackgroundSyncTs > 60_000) {
          // Stale-while-revalidate: serve local series instantly (<1ms) and refresh from cloud in background
          lastRemoteSeriesBackgroundSyncTs = syncNow;
          const baseSnapshot = finalRawList;
          void pullAndMergeRemoteSeries(baseSnapshot).then((merged) => {
            if (!merged || merged.length === 0) return;
            let cleaned = sanitizeSeriesList(merged).filter((s) => !isUnwantedSeriesItem(s));
            const localRef = readLocalDb();
            localRef.series = cleaned;
            writeLocalDb(localRef);
            writeSeriesFile(cleaned);
            cachedSeriesInMem = cleaned;
            rebuildSeriesIndex(cleaned);
            lastSeriesCacheTs = Date.now();
            console.log(`[Database Auto-Sync] Background-synced ${cleaned.length} series with cloud production backend.`);
          });
        }
      }

      let finalSeries = sanitizeSeriesList(finalRawList);

      const hasUnwanted = finalSeries.some(isUnwantedSeriesItem);
      if (hasUnwanted) {
        finalSeries = finalSeries.filter((s) => !isUnwantedSeriesItem(s));
        setImmediate(() => {
          purgeUnwantedSeries().catch(() => {});
        });
      }

      // Only schedule disk writes when series were refreshed from cloud or purged
      if (loadedFromCloud || hasUnwanted) {
        try {
          const local = readLocalDb();
          local.series = finalSeries;
          writeLocalDb(local);
          writeSeriesFile(finalSeries);
        } catch (_) {}
      }

      cachedSeriesInMem = finalSeries;
      rebuildSeriesIndex(finalSeries);
      lastSeriesCacheTs = Date.now();
      return finalSeries;
    } finally {
      inFlightSeriesPromise = null;
    }
  })();

  return inFlightSeriesPromise;
}

export async function getSeriesById(id: string): Promise<any | null> {
  if (!id) return null;
  if (cachedSeriesInMem && cachedSeriesInMem.length > 0 && (Date.now() - lastSeriesCacheTs < CACHE_MAX_AGE_MS)) {
    return cachedSeriesByIdMap.get(String(id)) || null;
  }
  await getSeries();
  return cachedSeriesByIdMap.get(String(id)) || null;
}

export function getSeriesDomainHelper(s: any): 'series' | 'recap' | 'ai' {
  if (!s) return 'series';
  if (s.domain && ['series', 'recap', 'ai'].includes(s.domain)) {
    return s.domain;
  }
  const cat = (s.category || '').toLowerCase().trim();
  const title = (s.title || '').toLowerCase();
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
  ) return 'ai';

  if (
    cat === 'recap' ||
    cat === 'summary' ||
    cat.includes('សម្រាយ') ||
    /(?:^|\s|[\[\(/#_])recap(?:$|\s|[\]\)/#_])/i.test(cat) ||
    /(?:^|\s|[\[\(/#_])summary(?:$|\s|[\]\)/#_])/i.test(cat) ||
    title.includes('សម្រាយ') ||
    /(?:^|\s|[\[\(/#_])recap(?:$|\s|[\]\)/#_])/i.test(title)
  ) return 'recap';

  return 'series';
}

export function getDomainCollectionName(domain: string): string {
  if (domain === 'recap') return 'recaps';
  if (domain === 'ai') return 'ais';
  return 'series_dramas';
}

export async function addSeries(newSeries: any): Promise<void> {
  clearSeriesMemoryCache();
  const resolvedCover = sanitizeCoverUrl(newSeries.coverUrl) || DEFAULT_SERIES_COVERS[newSeries.id] || '';
  const domain = newSeries.domain || getSeriesDomainHelper(newSeries);
  const sanitizedSeries = { ...newSeries, domain, coverUrl: resolvedCover };
  const db = await getMongoDb();
  if (db) {
    try {
      const mongoInsert = { ...sanitizedSeries };
      delete mongoInsert._id;
      await db.collection('series').updateOne(
        { id: mongoInsert.id },
        { $set: mongoInsert },
        { upsert: true }
      );
      const targetCol = getDomainCollectionName(domain);
      await db.collection(targetCol).updateOne(
        { id: mongoInsert.id },
        { $set: { ...mongoInsert } },
        { upsert: true }
      );
    } catch (e) {
      handleMongoError(e, 'addSeries');
    }
  }
  const local = readLocalDb();
  if (!local.series) local.series = [];
  const idx = local.series.findIndex((s: any) => s.id === sanitizedSeries.id);
  if (idx !== -1) {
    local.series[idx] = sanitizedSeries;
  } else {
    local.series.push(sanitizedSeries);
  }
  writeLocalDb(local);
  writeSeriesFile(local.series);
}

export async function updateSeries(id: string, updateData: any): Promise<void> {
  clearSeriesMemoryCache();
  const local = readLocalDb();
  if (!local.series) local.series = [];
  const idx = local.series.findIndex((s: any) => s.id === id);
  const existingSeries = idx !== -1 ? local.series[idx] : null;

  let mergedEpisodes = updateData.episodes !== undefined ? updateData.episodes : existingSeries?.episodes;

  // Preserve coverUrl strictly: never overwrite with empty string when updating episodes/likes/duration
  let coverUrlToSet = existingSeries?.coverUrl || DEFAULT_SERIES_COVERS[id] || '';
  if (updateData.coverUrl !== undefined && updateData.coverUrl !== null) {
    const trimmed = String(updateData.coverUrl).trim();
    if (trimmed) {
      coverUrlToSet = sanitizeCoverUrl(trimmed);
    }
  }

  const calculatedDomain = updateData.domain || existingSeries?.domain || getSeriesDomainHelper({ ...existingSeries, ...updateData });
  const preservedTitle = (typeof updateData.title === 'string' && updateData.title.trim())
    ? updateData.title.trim()
    : (existingSeries?.title || DEFAULT_SERIES_TITLES[id] || '');

  const resolvedEpisodeLayout = (updateData.episodeLayout === 'grid' || updateData.episodeLayout === 'none' || updateData.episodeLayout === 'playlist')
    ? updateData.episodeLayout
    : (existingSeries?.episodeLayout || undefined);

  const finalUpdate: any = {
    ...updateData,
    ...(preservedTitle ? { title: preservedTitle } : {}),
    domain: calculatedDomain,
    ...(resolvedEpisodeLayout ? { episodeLayout: resolvedEpisodeLayout } : {}),
    updatedAt: updateData.updatedAt || new Date().toISOString(),
    ...(coverUrlToSet ? { coverUrl: coverUrlToSet } : {}),
    ...(Array.isArray(mergedEpisodes) ? { episodes: mergedEpisodes } : {})
  };
  delete finalUpdate.overwriteEpisodes;

  const db = await getMongoDb();
  if (db) {
    try {
      const mongoUpdate = { ...finalUpdate };
      delete mongoUpdate._id;
      await db.collection('series').updateOne({ id }, { $set: mongoUpdate }, { upsert: true }).catch(() => {});
      const activeTargetCol = getDomainCollectionName(calculatedDomain);
      await db.collection(activeTargetCol).updateOne({ id }, { $set: mongoUpdate }, { upsert: true }).catch(() => {});
      // If domain changed, clean up old domain collection so stale copies with old episodeLayout don't linger
      if (existingSeries?.domain && existingSeries.domain !== calculatedDomain) {
        const oldCol = getDomainCollectionName(existingSeries.domain);
        if (oldCol !== activeTargetCol) {
          await db.collection(oldCol).deleteOne({ id }).catch(() => {});
        }
      }
    } catch (e) {
      handleMongoError(e, 'updateSeries');
    }
  }

  if (idx !== -1) {
    local.series[idx] = { ...local.series[idx], ...finalUpdate };
  } else {
    local.series.push({ id, ...finalUpdate });
  }
  writeLocalDb(local);
  writeSeriesFile(local.series);
}

// High-concurrency coalesced view counter buffer: updates RAM immediately (<0.05ms) without wiping cachedSeriesInMem,
// then flushes dirty series view counts to MongoDB & disk in one coalesced background batch every 10s.
interface PendingViewEntry {
  seriesId: string;
  domain: string;
  views: number;
  totalViews: number;
  episodes: any[];
}
const pendingViewFlushes = new Map<string, PendingViewEntry>();
let pendingViewFlushTimer: NodeJS.Timeout | null = null;
const VIEW_FLUSH_INTERVAL_MS = 10_000;

export async function flushPendingViewCounts(): Promise<void> {
  if (pendingViewFlushTimer) {
    clearTimeout(pendingViewFlushTimer);
    pendingViewFlushTimer = null;
  }
  if (pendingViewFlushes.size === 0) return;

  const batch = Array.from(pendingViewFlushes.values());
  pendingViewFlushes.clear();

  const db = await getMongoDb().catch(() => null);
  const local = readLocalDb();
  if (!local.series) local.series = [];
  let localMutated = false;

  for (const item of batch) {
    const idx = local.series.findIndex((s: any) => s && s.id === item.seriesId);
    if (idx !== -1) {
      local.series[idx] = {
        ...local.series[idx],
        views: Math.max(Number(local.series[idx].views || 0), item.views),
        totalViews: Math.max(Number(local.series[idx].totalViews || 0), item.totalViews),
        episodes: item.episodes
      };
      localMutated = true;
    }

    if (db) {
      try {
        const setPayload = {
          views: item.views,
          totalViews: item.totalViews,
          episodes: item.episodes
        };
        await db.collection('series').updateOne({ id: item.seriesId }, { $set: setPayload }).catch(() => {});
        const targetCol = getDomainCollectionName(item.domain);
        await db.collection(targetCol).updateOne({ id: item.seriesId }, { $set: setPayload }).catch(() => {});
      } catch (e) {
        handleMongoError(e, 'flushPendingViewCounts');
      }
    }
  }

  if (localMutated) {
    writeLocalDb(local);
    writeSeriesFile(local.series);
  }
  // Bump seriesCacheVersion once per coalesced batch so GET /api/series refreshes its pre-gzipped buffer cleanly
  seriesCacheVersion += 1;
}

function schedulePendingViewFlush(): void {
  if (pendingViewFlushTimer) return;
  pendingViewFlushTimer = setTimeout(() => {
    pendingViewFlushTimer = null;
    void flushPendingViewCounts().catch(() => {});
  }, VIEW_FLUSH_INTERVAL_MS);
  if (typeof (pendingViewFlushTimer as any).unref === 'function') {
    (pendingViewFlushTimer as any).unref();
  }
}

export async function incrementSeriesViewBuffered(
  id: string,
  episodeNumber?: number | string | null
): Promise<{ seriesViews: number; totalViews: number; episodeViews?: number } | null> {
  const series = await getSeriesById(id);
  if (!series) return null;

  const prevDirectViews = Math.max(0, Number(series.views || 0));
  const prevTotalEpViews = Array.isArray(series.episodes)
    ? series.episodes.reduce((acc: number, ep: any) => acc + Math.max(0, Number(ep?.views || 0)), 0)
    : 0;
  const prevStoredTotal = Math.max(0, Number(series.totalViews || 0));
  const prevBaseTotal = prevStoredTotal > 0
    ? Math.max(prevStoredTotal, prevDirectViews, prevTotalEpViews)
    : prevDirectViews + prevTotalEpViews;

  const currentDirectViews = prevDirectViews + 1;
  let updatedEpisodes = Array.isArray(series.episodes) ? series.episodes : [];
  let updatedEpisodeViews: number | undefined = undefined;

  if (episodeNumber !== undefined && episodeNumber !== null) {
    const epNum = Number(episodeNumber);
    updatedEpisodes = updatedEpisodes.map((ep: any) => {
      if (Number(ep.episodeNumber) === epNum) {
        const nextEpViews = Math.max(0, Number(ep.views || 0)) + 1;
        updatedEpisodeViews = nextEpViews;
        return { ...ep, views: nextEpViews };
      }
      return ep;
    });
  }

  const totalEpViews = updatedEpisodes.reduce((acc: number, ep: any) => acc + Math.max(0, Number(ep?.views || 0)), 0);
  const totalViews = Math.max(prevBaseTotal + 1, currentDirectViews, totalEpViews);

  // Mutate live cached object in-place without clearing cachedSeriesInMem (zero thundering herd!)
  series.views = currentDirectViews;
  series.totalViews = totalViews;
  series.episodes = updatedEpisodes;

  const domain = series.domain || getSeriesDomainHelper(series);
  pendingViewFlushes.set(id, {
    seriesId: id,
    domain,
    views: currentDirectViews,
    totalViews,
    episodes: updatedEpisodes
  });
  schedulePendingViewFlush();

  return {
    seriesViews: currentDirectViews,
    totalViews,
    episodeViews: updatedEpisodeViews
  };
}

export async function deleteSeries(id: string): Promise<boolean> {
  clearSeriesMemoryCache();
  if (mongoClient) {
    try {
      const dbs = [mongoClient.db('chakrapub'), mongoClient.db('test')];
      for (const targetDb of dbs) {
        await targetDb.collection('series').deleteOne({ id }).catch(() => {});
        for (const colName of ['movies', 'animes', 'donghuas', 'recaps', 'ais', 'series_dramas']) {
          await targetDb.collection(colName).deleteOne({ id }).catch(() => {});
        }
      }
    } catch (e) {
      handleMongoError(e, 'deleteSeries');
    }
  }
  const local = readLocalDb();
  if (!local.series) local.series = [];
  const idx = local.series.findIndex((s: any) => s.id === id);
  if (idx !== -1) {
    local.series.splice(idx, 1);
    writeLocalDb(local);
    writeSeriesFile(local.series);
    return true;
  }
  return false;
}

export async function purgeUnwantedSeries(): Promise<number> {
  clearSeriesMemoryCache();
  let deletedCount = 0;
  const removedIdList = Array.from(REMOVED_DOMAIN_SERIES_IDS);

  await getMongoDb().catch(() => null);
  if (mongoClient) {
    try {
      const dbs = [mongoClient.db('chakrapub'), mongoClient.db('test')];
      const unwantedFilter = {
        $or: [
          { domain: { $in: ['donghua', 'anime', 'movie'] } },
          { id: { $in: removedIdList } },
          { category: { $regex: /រឿងភាគខ្មែរ|រឿងភាគចិន|រឿងភាគកូរ៉េ|រឿងភាគថៃ|ភាពយន្តថៃ|ថៃ|thai/i } },
          { title: { $regex: /រឿងភាគខ្មែរ|រឿងភាគចិន|រឿងភាគកូរ៉េ|រឿងភាគថៃ|ថៃ|thai/i } }
        ]
      };
      const activeCollections = ['series', 'series_dramas', 'recaps', 'ais'];
      const obsoleteDomainCollections = ['donghuas', 'animes', 'movies'];
      const relatedCollections = ['watch_history', 'bookmarks', 'comments'];
      for (const targetDb of dbs) {
        for (const obsoleteCol of obsoleteDomainCollections) {
          const dropRes = await targetDb.collection(obsoleteCol).deleteMany({}).catch(() => null);
          if (dropRes && dropRes.deletedCount) {
            deletedCount += dropRes.deletedCount;
          }
          await targetDb.collection(obsoleteCol).drop().catch(() => null);
        }
        for (const colName of activeCollections) {
          const res = await targetDb.collection(colName).deleteMany(unwantedFilter).catch(() => null);
          if (res && res.deletedCount) {
            deletedCount += res.deletedCount;
          }
        }
        for (const relCol of relatedCollections) {
          await targetDb.collection(relCol).deleteMany({
            $or: [
              { seriesId: { $in: removedIdList } },
              { domain: { $in: ['donghua', 'anime', 'movie'] } }
            ]
          }).catch(() => null);
        }
      }
    } catch (e) {
      handleMongoError(e, 'purgeUnwantedSeries');
    }
  }

  const local = readLocalDb();
  let localModified = false;
  if (Array.isArray(local.series)) {
    const originalLen = local.series.length;
    local.series = local.series.filter((s: any) => !isUnwantedSeriesItem(s));
    if (local.series.length !== originalLen) {
      deletedCount += (originalLen - local.series.length);
      localModified = true;
    }
  }
  if (Array.isArray(local.watchHistory)) {
    const prev = local.watchHistory.length;
    local.watchHistory = local.watchHistory.filter((w: any) => !REMOVED_DOMAIN_SERIES_IDS.has(String(w?.seriesId || '').trim()));
    if (local.watchHistory.length !== prev) localModified = true;
  }
  if (Array.isArray(local.bookmarks)) {
    const prev = local.bookmarks.length;
    local.bookmarks = local.bookmarks.filter((b: any) => !REMOVED_DOMAIN_SERIES_IDS.has(String(b?.seriesId || '').trim()));
    if (local.bookmarks.length !== prev) localModified = true;
  }
  if (Array.isArray(local.comments)) {
    const prev = local.comments.length;
    local.comments = local.comments.filter((c: any) => !REMOVED_DOMAIN_SERIES_IDS.has(String(c?.seriesId || '').trim()));
    if (local.comments.length !== prev) localModified = true;
  }

  const standaloneSeries = readSeriesFile();
  const filteredStandalone = standaloneSeries.filter((s: any) => !isUnwantedSeriesItem(s));
  if (localModified || filteredStandalone.length !== standaloneSeries.length) {
    writeLocalDb(local);
    writeSeriesFile(local.series || filteredStandalone);
    await flushPendingDiskWrites();
  }

  return deletedCount;
}

export const deleteAllThaiSeries = purgeUnwantedSeries;

let cachedSubscribersInMem: any[] | null = null;
let cachedSubscribersByUserId = new Map<string, any>();
let lastSubscribersCacheTs = 0;
let inFlightSubscribersPromise: Promise<any[]> | null = null;
const SUBSCRIBERS_CACHE_TTL_MS = 30000; // 30 seconds (invalidated immediately on any write)

function normalizeCanonicalSubscriberPhone(raw: any): string {
  const trimmed = String(raw || '').trim();
  if (!trimmed || trimmed.includes('@') || /[a-zA-Z]/.test(trimmed)) return '';
  const digits = trimmed.replace(/\D/g, '');
  if (digits.length < 8 || digits.length > 15) return '';
  if (digits.startsWith('855') && digits.length >= 10) {
    const local = digits.slice(3);
    return local.startsWith('0') ? local : `0${local}`;
  }
  return digits.startsWith('0') ? digits : `0${digits}`;
}

function generateDeterministicChakraId(seedStr: string): string {
  const clean = String(seedStr || 'vip').toLowerCase().trim();
  let hash = 2166136261;
  for (let i = 0; i < clean.length; i++) {
    hash ^= clean.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const num = (Math.abs(hash) % 900000) + 100000;
  return `CK-${num}`;
}

function rebuildSubscriberIndex(subs: any[]): void {
  const nextMap = new Map<string, any>();
  for (const s of subs) {
    if (s && s.userId) {
      const uid = String(s.userId).toLowerCase().trim();
      nextMap.set(uid, s);
      const normP = normalizeCanonicalSubscriberPhone(uid) || normalizeCanonicalSubscriberPhone(s.phone);
      if (normP) {
        nextMap.set(normP, s);
        nextMap.set(`+855${normP.slice(1)}`, s);
        nextMap.set(`855${normP.slice(1)}`, s);
      }
      if (s.email) {
        nextMap.set(String(s.email).toLowerCase().trim(), s);
      }
    }
  }
  cachedSubscribersByUserId = nextMap;
}

export function clearSubscribersMemoryCache(): void {
  cachedSubscribersInMem = null;
  cachedSubscribersByUserId.clear();
  lastSubscribersCacheTs = 0;
}

export async function deleteDuplicateSubscriberKeys(obsoleteUserIds: string[]): Promise<void> {
  const cleanIds = Array.from(new Set(obsoleteUserIds.map((x) => String(x || '').trim()).filter(Boolean)));
  if (cleanIds.length === 0) return;

  const lowerSet = new Set(cleanIds.map((x) => x.toLowerCase()));
  const local = readLocalDb();
  if (Array.isArray(local.subscribers)) {
    const before = local.subscribers.length;
    local.subscribers = local.subscribers.filter(
      (s: any) => s && !lowerSet.has(String(s.userId || '').toLowerCase().trim())
    );
    if (local.subscribers.length !== before) {
      writeLocalDb(local);
      writeVipUsersFile(local.subscribers);
    }
  }

  const db = await getMongoDb().catch(() => null);
  if (db) {
    try {
      await db.collection('subscribers').deleteMany({
        userId: { $in: cleanIds }
      });
    } catch (e) {
      handleMongoError(e, 'deleteDuplicateSubscriberKeys');
    }
  }
  clearSubscribersMemoryCache();
}

export async function getSubscribers(): Promise<any[]> {
  const now = Date.now();
  if (cachedSubscribersInMem && (now - lastSubscribersCacheTs < SUBSCRIBERS_CACHE_TTL_MS)) {
    return cachedSubscribersInMem;
  }

  if (inFlightSubscribersPromise) {
    return inFlightSubscribersPromise;
  }

  inFlightSubscribersPromise = (async () => {
    try {
      let mongoSubs: any[] = [];
      let mongoConnected = false;
      const db = await getMongoDb().catch(() => null);
      if (db) {
        try {
          mongoSubs = await db.collection('subscribers').find({}).toArray();
          mongoConnected = true;
        } catch (e) {
          handleMongoError(e, 'getSubscribers');
        }
      }

      const local = readLocalDb();
      const localSubs = local.subscribers || [];

      const mergedMap = new Map<string, any>();
      const obsoleteDuplicateUserIds = new Set<string>();
      const canonicalSubsToRepair = new Map<string, any>();

      function resolveCanonicalSubscriberRecord(rawSub: any): {
        record: any | null;
        canonicalUserId: string;
        origUserId: string;
        rawUserId: any;
        hadBogusPhone: boolean;
      } {
        if (!rawSub || rawSub.userId === undefined || rawSub.userId === null) {
          return { record: null, canonicalUserId: '', origUserId: '', rawUserId: rawSub?.userId, hadBogusPhone: false };
        }
        const s = { ...rawSub };
        const rawUserId = s.userId;
        const origUserId = String(s.userId).trim();
        if (!origUserId) {
          return { record: null, canonicalUserId: '', origUserId: '', rawUserId, hadBogusPhone: false };
        }
        const lowerUid = origUserId.toLowerCase();
        const lowerEmail = String(s.email || '').toLowerCase().trim();

        // Strip bogus short-digit phone fields extracted from email addresses (e.g. "1", "123", "2424")
        let hadBogusPhone = false;
        if (s.phone !== undefined) {
          const validPhone = normalizeCanonicalSubscriberPhone(s.phone);
          if (!validPhone) {
            delete s.phone;
            hadBogusPhone = true;
          } else {
            s.phone = validPhone;
          }
        }

        // Resolve single canonical userId per customer
        let canonicalUserId = lowerUid;
        if (lowerUid.includes('@')) {
          canonicalUserId = lowerUid;
        } else if (lowerEmail.includes('@')) {
          canonicalUserId = lowerEmail;
        } else if (/^\d{1,7}$/.test(lowerUid)) {
          // Bogus 1-7 digit userId row with no email -> delete duplicate artifact
          return { record: null, canonicalUserId: '', origUserId, rawUserId, hadBogusPhone };
        } else {
          const normPhone =
            normalizeCanonicalSubscriberPhone(lowerUid) ||
            normalizeCanonicalSubscriberPhone(s.phone) ||
            normalizeCanonicalSubscriberPhone(lowerEmail);
          if (normPhone) {
            canonicalUserId = normPhone;
            if (!s.phone) s.phone = normPhone;
            if (s.email && !String(s.email).includes('@')) {
              s.email = normPhone;
            }
          }
        }

        s.userId = canonicalUserId;
        return { record: s, canonicalUserId, origUserId, rawUserId, hadBogusPhone };
      }

      function addSubToMap(rawSub: any) {
        const { record: s, canonicalUserId, origUserId, rawUserId, hadBogusPhone } =
          resolveCanonicalSubscriberRecord(rawSub);
        if (!s || !canonicalUserId) {
          if (origUserId) obsoleteDuplicateUserIds.add(origUserId);
          return;
        }

        if (origUserId !== canonicalUserId || rawUserId !== canonicalUserId) {
          if (origUserId) obsoleteDuplicateUserIds.add(origUserId);
        }

        const key = canonicalUserId;
        const existing = mergedMap.get(key);
        let merged: any;
        let mergedFromMultipleDocs = false;
        if (!existing) {
          merged = s;
        } else {
          mergedFromMultipleDocs = true;
          const existingExp = existing.expiresAt ? new Date(existing.expiresAt).getTime() || 0 : 0;
          const incomingExp = s.expiresAt ? new Date(s.expiresAt).getTime() || 0 : 0;
          const mergedTx = Array.from(
            new Set([
              ...(Array.isArray(existing.appliedTransactionCodes) ? existing.appliedTransactionCodes : []),
              ...(Array.isArray(s.appliedTransactionCodes) ? s.appliedTransactionCodes : [])
            ])
          );
          // Prefer keeping the _id of whichever document already had the exact canonical userId
          const keptMongoId =
            (existing._id && existing.userId === canonicalUserId ? existing._id : null) ||
            (s._id && rawUserId === canonicalUserId ? s._id : null) ||
            existing._id ||
            s._id;
          if (incomingExp >= existingExp) {
            merged = { ...existing, ...s, userId: canonicalUserId };
          } else {
            merged = { ...s, ...existing, userId: canonicalUserId };
          }
          if (keptMongoId) {
            merged._id = keptMongoId;
          }
          if (mergedTx.length > 0) {
            merged.appliedTransactionCodes = mergedTx;
          }
          if (!merged.phone) {
            delete merged.phone;
          }
        }

        mergedMap.set(key, merged);
        if (hadBogusPhone || origUserId !== canonicalUserId || rawUserId !== canonicalUserId || mergedFromMultipleDocs) {
          canonicalSubsToRepair.set(key, merged);
        }
      }

      if (mongoConnected) {
        // When MongoDB is connected, MongoDB is the single authoritative truth (do not resurrect deleted VIPs from local files)
        mongoSubs.forEach(addSubToMap);
      } else {
        const standaloneVips = readVipUsersFile();
        localSubs.forEach(addSubToMap);
        standaloneVips.forEach(addSubToMap);
      }

      const nowMs = Date.now();
      const activeSubsOnly: any[] = [];
      const expiredUserIds: string[] = [];

      for (const sub of mergedMap.values()) {
        if (!sub || !sub.userId) continue;
        let isExpired = sub.status === 'expired' || sub.status === 'none' || sub.status === 'revoked';
        if (sub.expiresAt) {
          const expMs = new Date(sub.expiresAt).getTime();
          if (!isNaN(expMs) && nowMs >= expMs) {
            isExpired = true;
          }
        }

        if (isExpired) {
          expiredUserIds.push(sub.userId);
        } else {
          activeSubsOnly.push(sub);
        }
      }

      const duplicateIdsToRemove = Array.from(obsoleteDuplicateUserIds).filter(
        (id) => !mergedMap.has(id) || expiredUserIds.includes(id)
      );
      const allSubscriberIdsToDelete = Array.from(new Set([...expiredUserIds, ...duplicateIdsToRemove]));

      // Also identify every redundant/duplicate/expired MongoDB document by its exact _id
      // so MongoDB `subscribers` count ALWAYS equals activeSubsOnly.length (e.g. 175 === 175)
      const redundantMongoObjectIds: any[] = [];
      if (mongoConnected && mongoSubs.length > 0) {
        const keptMongoIdStrings = new Set<string>();
        for (const sub of activeSubsOnly) {
          if (sub && sub._id !== undefined && sub._id !== null) {
            keptMongoIdStrings.add(String(sub._id));
          }
        }
        for (const rawDoc of mongoSubs) {
          if (rawDoc && rawDoc._id !== undefined && rawDoc._id !== null) {
            if (!keptMongoIdStrings.has(String(rawDoc._id))) {
              redundantMongoObjectIds.push(rawDoc._id);
            }
          }
        }
      }

      // Delete expired and duplicate subscribers from MongoDB Atlas and repair canonical records
      if (
        db &&
        (redundantMongoObjectIds.length > 0 ||
          allSubscriberIdsToDelete.length > 0 ||
          canonicalSubsToRepair.size > 0)
      ) {
        try {
          if (redundantMongoObjectIds.length > 0) {
            await db.collection('subscribers').deleteMany({
              _id: { $in: redundantMongoObjectIds }
            });
          }
          if (allSubscriberIdsToDelete.length > 0) {
            await db.collection('subscribers').deleteMany({
              userId: { $in: allSubscriberIdsToDelete }
            });
          }
          if (redundantMongoObjectIds.length > 0 || allSubscriberIdsToDelete.length > 0) {
            console.log(
              `[Auto-Clean VIPs] Purged ${redundantMongoObjectIds.length} redundant/expired MongoDB _id row(s) (${expiredUserIds.length} expired, ${duplicateIdsToRemove.length} duplicate userIds) so MongoDB matches active VIP count (${activeSubsOnly.length}).`
            );
          }

          for (const [canonKey, repairedSub] of canonicalSubsToRepair.entries()) {
            if (expiredUserIds.includes(canonKey)) continue;
            const updateDoc = { ...repairedSub };
            const targetMongoId = updateDoc._id;
            delete updateDoc._id;
            const updateOp: any = { $set: updateDoc };
            if (!updateDoc.phone) {
              updateOp.$unset = { phone: '' };
            }
            if (targetMongoId) {
              await db.collection('subscribers').updateOne(
                { _id: targetMongoId },
                updateOp,
                { upsert: true }
              );
            } else {
              await db.collection('subscribers').updateOne(
                { userId: repairedSub.userId },
                updateOp,
                { upsert: true }
              );
            }
          }

          // Also revoke VIP flags on users collection for any newly expired subscribers
          if (expiredUserIds.length > 0) {
            const expiredAllVariants = new Set<string>();
            for (const eid of expiredUserIds) {
              expiredAllVariants.add(eid);
              const p = normalizeCanonicalSubscriberPhone(eid);
              if (p) {
                expiredAllVariants.add(p);
                expiredAllVariants.add(`+855${p.slice(1)}`);
                expiredAllVariants.add(`855${p.slice(1)}`);
              }
            }
            const varArr = Array.from(expiredAllVariants);
            await db.collection('users').updateMany(
              {
                $or: [
                  { email: { $in: varArr } },
                  { phone: { $in: varArr } }
                ]
              },
              {
                $set: {
                  isVip: false,
                  isSubscribed: false,
                  subscriptionStatus: 'expired',
                  subscriptionInfo: { status: 'expired', expiresAt: '', timeLeftSeconds: 0 }
                }
              }
            ).catch(() => {});
          }
        } catch (e) {
          console.warn('[Auto-Clean VIPs Error]', e);
        }
      }

      // Order VIP members strictly newest purchase first (latest buyer on top)
      const sortedActiveSubs = sortVipSubscribersNewestFirst(activeSubsOnly);

      // Only schedule local disk sync when cloud data differs or expired/duplicate records were purged
      if (
        mongoConnected ||
        redundantMongoObjectIds.length > 0 ||
        allSubscriberIdsToDelete.length > 0 ||
        canonicalSubsToRepair.size > 0 ||
        sortedActiveSubs.length !== localSubs.length
      ) {
        local.subscribers = sortedActiveSubs;
        writeLocalDb(local);
        writeVipUsersFile(sortedActiveSubs);
      }

      cachedSubscribersInMem = sortedActiveSubs;
      rebuildSubscriberIndex(sortedActiveSubs);
      lastSubscribersCacheTs = Date.now();
      return sortedActiveSubs;
    } finally {
      inFlightSubscribersPromise = null;
    }
  })();

  return inFlightSubscribersPromise;
}

export async function getSubscriber(userId: string): Promise<any | null> {
  const cleanId = (userId || '').toLowerCase().trim();
  if (!cleanId) return null;

  await getSubscribers();

  // 1. O(1) direct/exact match first
  const directMatch = cachedSubscribersByUserId.get(cleanId);
  if (directMatch) return directMatch;

  // 2. O(1) lookup via cached users index (no full MongoDB users scan on every VIP check!)
  try {
    await getUsers();
    const userObj = cachedUsersByIdentifier.get(cleanId) || cachedUsersByIdentifier.get(userId.trim());
    if (userObj) {
      const candidateKeys = [
        (userObj.email || '').toLowerCase().trim(),
        (userObj.chakraId || '').toLowerCase().trim(),
        (userObj.phone || '').toLowerCase().trim(),
        (userObj.id || userObj.userId || userObj._id || '').toString().toLowerCase().trim()
      ];
      for (const k of candidateKeys) {
        if (!k) continue;
        const matchedSub = cachedSubscribersByUserId.get(k);
        if (matchedSub) return matchedSub;
      }
    }
  } catch (err) {
    console.warn('[getSubscriber Lookup warning]', err);
  }

  return null;
}

export async function saveSubscriber(subData: any): Promise<void> {
  if (!subData || subData.userId === undefined || subData.userId === null) return;
  const normalizedSub = { ...subData };
  const rawUid = String(normalizedSub.userId).trim();
  const lowerUid = rawUid.toLowerCase();
  const lowerEmail = String(normalizedSub.email || '').toLowerCase().trim();

  if (normalizedSub.phone !== undefined) {
    const validPhone = normalizeCanonicalSubscriberPhone(normalizedSub.phone);
    if (!validPhone) {
      delete normalizedSub.phone;
    } else {
      normalizedSub.phone = validPhone;
    }
  }

  let canonicalUserId = lowerUid;
  if (lowerUid.includes('@')) {
    canonicalUserId = lowerUid;
  } else if (lowerEmail.includes('@')) {
    canonicalUserId = lowerEmail;
  } else if (/^\d{1,7}$/.test(lowerUid)) {
    // Never persist bogus 1-7 digit artifact rows
    return;
  } else {
    const normPhone =
      normalizeCanonicalSubscriberPhone(lowerUid) ||
      normalizeCanonicalSubscriberPhone(normalizedSub.phone) ||
      normalizeCanonicalSubscriberPhone(lowerEmail);
    if (normPhone) {
      canonicalUserId = normPhone;
      if (!normalizedSub.phone) normalizedSub.phone = normPhone;
      if (normalizedSub.email && !String(normalizedSub.email).includes('@')) {
        normalizedSub.email = normPhone;
      }
    }
  }
  if (!canonicalUserId) return;
  normalizedSub.userId = canonicalUserId;

  clearSubscribersMemoryCache();
  // Always save to local database & standalone vip_users.json file
  const local = readLocalDb();
  if (!local.subscribers) local.subscribers = [];
  const targetKey = canonicalUserId;
  const idx = local.subscribers.findIndex(
    (sub: any) => String(sub?.userId || '').toLowerCase().trim() === targetKey
  );
  if (idx !== -1) {
    local.subscribers[idx] = { ...local.subscribers[idx], ...normalizedSub };
  } else {
    local.subscribers.push(normalizedSub);
  }
  local.subscribers = sortVipSubscribersNewestFirst(local.subscribers);
  writeLocalDb(local);
  writeVipUsersFile(local.subscribers);

  // If cloud MongoDB is active, write to it in parallel and remove any non-canonical duplicate keys
  const db = await getMongoDb();
  if (db) {
    try {
      const updateData = { ...normalizedSub };
      delete updateData._id;
      const updateOp: any = { $set: updateData };
      if (!updateData.phone) {
        updateOp.$unset = { phone: '' };
      }
      await db.collection('subscribers').updateOne(
        { userId: canonicalUserId },
        updateOp,
        { upsert: true }
      );
      if (rawUid && rawUid !== canonicalUserId) {
        await db.collection('subscribers').deleteMany({ userId: rawUid }).catch(() => {});
      }
      clearSubscribersMemoryCache();
    } catch (e) {
      handleMongoError(e, 'saveSubscriber');
    }
  }
}

export async function deleteSubscriber(userId: string): Promise<void> {
  clearSubscribersMemoryCache();
  clearUsersMemoryCache();
  const local = readLocalDb();
  const searchId = (userId || '').toLowerCase().trim();
  
  // Collect all possible identifiers associated with this search ID
  const idsToDelete = new Set<string>();
  if (searchId) idsToDelete.add(searchId);
  if (userId && userId.trim()) idsToDelete.add(userId.trim());
  const digitsOnlySearch = searchId.replace(/[^0-9]/g, '');
  if (digitsOnlySearch && digitsOnlySearch.length >= 7) {
    idsToDelete.add(digitsOnlySearch);
  }
  
  try {
    // Reuse cached users list instead of forcing a full MongoDB users scan
    const allUsers = await getUsers().catch(() => (local as any).users || []);
    
    const matchingUsers = allUsers.filter((u: any) => {
      const uEmail = (u.email || '').toLowerCase().trim();
      const uChakraId = (u.chakraId || '').toLowerCase().trim();
      const uPhone = (u.phone || '').trim();
      const uName = (u.name || '').toLowerCase().trim();
      const uId = (u.id || u.userId || u._id || '').toString().toLowerCase().trim();
      
      return uEmail === searchId || 
             uChakraId === searchId || 
             uPhone === userId.trim() || 
             uName === searchId ||
             uId === searchId;
    });
    
    for (const userObj of matchingUsers) {
      if (userObj.email) {
        idsToDelete.add(userObj.email.trim());
        idsToDelete.add(userObj.email.toLowerCase().trim());
      }
      if (userObj.phone) {
        idsToDelete.add(userObj.phone.trim());
        idsToDelete.add(userObj.phone.toLowerCase().trim());
        const d = userObj.phone.replace(/[^0-9]/g, '');
        if (d) idsToDelete.add(d);
      }
      if (userObj.chakraId) {
        idsToDelete.add(userObj.chakraId.trim());
        idsToDelete.add(userObj.chakraId.toLowerCase().trim());
      }
      if (userObj.name) {
        idsToDelete.add(userObj.name.trim());
        idsToDelete.add(userObj.name.toLowerCase().trim());
      }
      if (userObj.id) {
        idsToDelete.add(userObj.id.toString().trim());
        idsToDelete.add(userObj.id.toString().toLowerCase().trim());
      }
      if (userObj.userId) {
        idsToDelete.add(userObj.userId.toString().trim());
        idsToDelete.add(userObj.userId.toString().toLowerCase().trim());
      }
      if (userObj._id) {
        idsToDelete.add(userObj._id.toString().trim());
        idsToDelete.add(userObj._id.toString().toLowerCase().trim());
      }
    }
  } catch (err: any) {
    handleMongoError(err, 'deleteSubscriber - find associated IDs');
  }
  
  // 1. Filter out any matching records locally (case-insensitively or matching any ID)
  local.subscribers = (local.subscribers || []).filter((s: any) => {
    if (!s) return false;
    const sId = (s.userId || '').toString().toLowerCase().trim();
    const sEmail = (s.email || '').toString().toLowerCase().trim();
    const sPhone = (s.phone || '').toString().toLowerCase().trim();
    const sName = (s.username || s.name || '').toString().toLowerCase().trim();
    const isMatched =
      idsToDelete.has(sId) ||
      idsToDelete.has(s.userId) ||
      (sEmail && idsToDelete.has(sEmail)) ||
      (sPhone && idsToDelete.has(sPhone)) ||
      (sName && idsToDelete.has(sName));
    return !isMatched;
  });

  // 2. Also remove any claimed/pending payments for this user so polling never re-activates deleted VIP
  if (Array.isArray((local as any).receivedPayments)) {
    (local as any).receivedPayments = (local as any).receivedPayments.filter((p: any) => {
      if (!p) return false;
      const pUser = (p.userId || '').toString().toLowerCase().trim();
      const pClaimed = (p.claimedBy || '').toString().toLowerCase().trim();
      return !idsToDelete.has(pUser) && !idsToDelete.has(pClaimed);
    });
  }

  // 3. Clear VIP flags on matching local users
  if (Array.isArray((local as any).users)) {
    (local as any).users = (local as any).users.map((u: any) => {
      if (!u) return u;
      const uEmail = (u.email || '').toString().toLowerCase().trim();
      const uPhone = (u.phone || '').toString().toLowerCase().trim();
      const uChakra = (u.chakraId || '').toString().toLowerCase().trim();
      if (idsToDelete.has(uEmail) || (uPhone && idsToDelete.has(uPhone)) || (uChakra && idsToDelete.has(uChakra))) {
        return {
          ...u,
          isVip: false,
          isSubscribed: false,
          subscriptionStatus: 'none',
          subscriptionInfo: { status: 'none', expiresAt: '', timeLeftSeconds: 0 }
        };
      }
      return u;
    });
    writeUsersFile((local as any).users);
  }

  writeLocalDb(local);
  writeVipUsersFile(local.subscribers);

  // 4. Delete from MongoDB Atlas (across both chakrapub and test dbs if available)
  const db = await getMongoDb().catch(() => null);
  if (db) {
    try {
      const idArray = Array.from(idsToDelete).filter(Boolean);
      const queryList: any[] = idArray.map(id => ({ userId: id }));
      for (const id of idArray) {
        const escaped = id.replace(/[-\/\\^$*+?.()|[\]{}]/g, '\\$&');
        queryList.push({ userId: { $regex: new RegExp(`^${escaped}$`, 'i') } });
        queryList.push({ username: { $regex: new RegExp(`^${escaped}$`, 'i') } });
        queryList.push({ phone: { $regex: new RegExp(`^${escaped}$`, 'i') } });
      }
      
      await db.collection('subscribers').deleteMany({
        $or: queryList
      });

      // Also clear VIP flags on users collection in MongoDB
      const userQueryList: any[] = [];
      for (const id of idArray) {
        const escaped = id.replace(/[-\/\\^$*+?.()|[\]{}]/g, '\\$&');
        userQueryList.push({ email: { $regex: new RegExp(`^${escaped}$`, 'i') } });
        userQueryList.push({ phone: { $regex: new RegExp(`^${escaped}$`, 'i') } });
        userQueryList.push({ chakraId: { $regex: new RegExp(`^${escaped}$`, 'i') } });
      }
      if (userQueryList.length > 0) {
        await db.collection('users').updateMany(
          { $or: userQueryList },
          {
            $set: {
              isVip: false,
              isSubscribed: false,
              subscriptionStatus: 'none',
              subscriptionInfo: { status: 'none', expiresAt: '', timeLeftSeconds: 0 }
            }
          }
        ).catch(() => {});
      }

      // Also remove claimed payments for this user in MongoDB received_payments collection
      const paymentQueryList: any[] = [];
      for (const id of idArray) {
        const escaped = id.replace(/[-\/\\^$*+?.()|[\]{}]/g, '\\$&');
        paymentQueryList.push({ userId: { $regex: new RegExp(`^${escaped}$`, 'i') } });
        paymentQueryList.push({ claimedBy: { $regex: new RegExp(`^${escaped}$`, 'i') } });
      }
      if (paymentQueryList.length > 0) {
        await db.collection('received_payments').deleteMany({ $or: paymentQueryList }).catch(() => {});
      }
    } catch (e) {
      handleMongoError(e, 'deleteSubscriber');
    }
  }
}

export async function purgeExpiredSubscribers(): Promise<number> {
  // Check current subscriber list first without needlessly thrashing caches or disk when nothing expired
  const subscribers = await getSubscribers();
  const nowMs = Date.now();

  const activeSubs: any[] = [];
  const expiredIds: string[] = [];

  for (const s of subscribers) {
    if (!s) continue;
    let isExpired = s.status === 'expired';
    if (s.expiresAt) {
      const expMs = new Date(s.expiresAt).getTime();
      if (!isNaN(expMs) && nowMs >= expMs) {
        isExpired = true;
      }
    }

    if (isExpired) {
      if (s.userId) expiredIds.push(s.userId);
    } else {
      activeSubs.push(s);
    }
  }

  if (expiredIds.length === 0) {
    return 0;
  }

  const db = await getMongoDb().catch(() => null);
  if (db) {
    try {
      await db.collection('subscribers').deleteMany({ userId: { $in: expiredIds } });
    } catch (_) {}
  }

  // Update in-memory cache and schedule non-blocking disk sync
  const local = readLocalDb();
  local.subscribers = activeSubs;
  writeLocalDb(local);
  writeVipUsersFile(activeSubs);
  cachedSubscribersInMem = activeSubs;
  rebuildSubscriberIndex(activeSubs);
  lastSubscribersCacheTs = Date.now();

  console.log(`[Purge Expired VIPs] Automatically deleted ${expiredIds.length} expired subscriber record(s) from database.`);
  return expiredIds.length;
}

let cachedAdminCredsInMem: any = null;
let lastAdminCredsCacheTs = 0;
const ADMIN_CREDS_CACHE_TTL_MS = 60000;

export async function getAdminCredentials(): Promise<any> {
  const now = Date.now();
  if (cachedAdminCredsInMem && (now - lastAdminCredsCacheTs < ADMIN_CREDS_CACHE_TTL_MS)) {
    return { ...cachedAdminCredsInMem };
  }

  const defaultLink30 = 'https://link.payway.com.kh/ABAPAYAO565157n';
  const defaultLink180 = 'https://link.payway.com.kh/ABAPAYtn565083i';
  const defaultLink360 = 'https://link.payway.com.kh/ABAPAYVm5650844';
  const db = await getMongoDb();
  if (db) {
    try {
      const doc = await db.collection('settings').findOne({ id: 'admin_credentials' });
      if (doc) {
        const resolved = { 
          username: doc.username, 
          password: doc.password, 
          customAppUrl: doc.customAppUrl || '',
          abaPaymentLink: doc.abaPaymentLink || defaultLink30,
          abaPaymentLink6Months: doc.abaPaymentLink6Months || defaultLink180,
          abaPaymentLink12Months: doc.abaPaymentLink12Months || defaultLink360,
          paywayPin: doc.paywayPin || '258085',
          paywayPinFailedAttempts: doc.paywayPinFailedAttempts || 0,
          paywayPinLockedUntil: doc.paywayPinLockedUntil || 0
        };
        cachedAdminCredsInMem = resolved;
        lastAdminCredsCacheTs = now;
        return { ...resolved };
      } else {
        // Automatically sync admin settings to MongoDB settings collection if not present
        const local = readLocalDb();
        const def = local.adminSettings || { username: 'ppor3119@gmail.com', password: 'engpor22122003', customAppUrl: '', abaPaymentLink: defaultLink30, abaPaymentLink6Months: defaultLink180, abaPaymentLink12Months: defaultLink360, paywayPin: '258085', paywayPinFailedAttempts: 0, paywayPinLockedUntil: 0 };
        await db.collection('settings').updateOne(
          { id: 'admin_credentials' },
          { $set: { id: 'admin_credentials', ...def } },
          { upsert: true }
        );
      }
    } catch (e) {
      handleMongoError(e, 'getAdminCredentials');
    }
  }
  const local = readLocalDb();
  const def = local.adminSettings || { username: 'ppor3119@gmail.com', password: 'engpor22122003', customAppUrl: '', abaPaymentLink: defaultLink30, abaPaymentLink6Months: defaultLink180, abaPaymentLink12Months: defaultLink360, paywayPin: '258085', paywayPinFailedAttempts: 0, paywayPinLockedUntil: 0 };
  const fallbackResolved = {
    username: def.username,
    password: def.password,
    customAppUrl: def.customAppUrl || '',
    abaPaymentLink: def.abaPaymentLink || defaultLink30,
    abaPaymentLink6Months: def.abaPaymentLink6Months || defaultLink180,
    abaPaymentLink12Months: def.abaPaymentLink12Months || defaultLink360,
    paywayPin: def.paywayPin || '258085',
    paywayPinFailedAttempts: def.paywayPinFailedAttempts || 0,
    paywayPinLockedUntil: def.paywayPinLockedUntil || 0
  };
  cachedAdminCredsInMem = fallbackResolved;
  lastAdminCredsCacheTs = now;
  return { ...fallbackResolved };
}

export async function saveAdminCredentials(creds: any): Promise<void> {
  cachedAdminCredsInMem = null;
  lastAdminCredsCacheTs = 0;

  const local = readLocalDb();
  local.adminSettings = { 
    username: creds.username, 
    password: creds.password, 
    customAppUrl: creds.customAppUrl || '',
    abaPaymentLink: creds.abaPaymentLink || '',
    abaPaymentLink6Months: creds.abaPaymentLink6Months || '',
    abaPaymentLink12Months: creds.abaPaymentLink12Months || '',
    paywayPin: creds.paywayPin || '258085',
    paywayPinFailedAttempts: creds.paywayPinFailedAttempts || 0,
    paywayPinLockedUntil: creds.paywayPinLockedUntil || 0
  };
  writeLocalDb(local);

  const db = await getMongoDb();
  if (db) {
    try {
      await db.collection('settings').updateOne(
        { id: 'admin_credentials' },
        { 
          $set: { 
            id: 'admin_credentials', 
            ...local.adminSettings
          } 
        },
        { upsert: true }
      );
      return;
    } catch (e) {
      handleMongoError(e, 'saveAdminCredentials');
    }
  }
}

export async function generateUniqueChakraId(): Promise<string> {
  const local = readLocalDb() as any;
  const localUsers = local.users || [];

  for (let i = 0; i < 200; i++) {
    const candidate = 'CK-' + Math.floor(100000 + Math.random() * 900000);
    const existsLocally = localUsers.some((u: any) => u.chakraId === candidate);
    if (!existsLocally) {
      return candidate;
    }
  }
  return 'CK-' + Date.now().toString().slice(-6);
}

export async function getUserByEmail(email: string): Promise<any | null> {
  if (!email) return null;
  const rawTrimmed = String(email).trim();
  const cleanEmail = rawTrimmed.toLowerCase();

  // 1. Fast in-memory / local DB lookup first (0ms latency)
  const local = readLocalDb() as any;
  const localUsers: any[] = cachedUsersInMem || local.users || [];
  let user: any = localUsers.find((u: any) =>
    (u.email && String(u.email).toLowerCase().trim() === cleanEmail) ||
    (u.phone && (String(u.phone).trim() === cleanEmail || String(u.phone).trim() === rawTrimmed))
  ) || null;

  // 2. Only query MongoDB if not found in memory/local cache
  if (!user) {
    const db = await getMongoDb();
    if (db) {
      try {
        user = await db.collection('users').findOne({
          $or: [
            { email: cleanEmail },
            { phone: cleanEmail },
            { phone: rawTrimmed }
          ]
        });
        if (user) {
          if (!local.users) local.users = [];
          const existingIdx = local.users.findIndex((u: any) => String(u.email || '').toLowerCase().trim() === String(user.email || cleanEmail).toLowerCase().trim());
          if (existingIdx !== -1) {
            local.users[existingIdx] = { ...local.users[existingIdx], ...user };
          } else {
            local.users.push(user);
          }
          if (cachedUsersInMem) {
            const memIdx = cachedUsersInMem.findIndex((u: any) => String(u.email || '').toLowerCase().trim() === String(user.email || cleanEmail).toLowerCase().trim());
            if (memIdx !== -1) {
              cachedUsersInMem[memIdx] = { ...cachedUsersInMem[memIdx], ...user };
            } else {
              cachedUsersInMem.push(user);
            }
          }
        }
      } catch (e) {
        handleMongoError(e, 'getUserByEmail');
      }
    }
  }

  if (user && !user.chakraId) {
    user.chakraId = await generateUniqueChakraId();
    if (!local.users) local.users = [];
    const idx = local.users.findIndex((u: any) => String(u.email || '').toLowerCase().trim() === cleanEmail);
    if (idx !== -1) {
      local.users[idx] = user;
    } else {
      local.users.push(user);
    }
    writeLocalDb(local);
    // Sync generated chakraId to MongoDB in background without blocking response
    setImmediate(async () => {
      const db = await getMongoDb().catch(() => null);
      if (db) {
        try {
          const updateData = { ...user };
          delete updateData._id;
          await db.collection('users').updateOne(
            { email: user.email || cleanEmail },
            { $set: updateData },
            { upsert: true }
          );
        } catch (e) {
          handleMongoError(e, 'getUserByEmail - update chakraId');
        }
      }
    });
  }
  return user;
}

export async function saveUser(userData: any): Promise<void> {
  if (!userData) return;
  if (!userData.email) {
    userData.email = userData.phone || userData.userid || userData.username || ('user_' + Date.now());
  }
  const cleanEmail = String(userData.email).toLowerCase().trim();
  userData.email = cleanEmail;

  if (!userData.chakraId) {
    userData.chakraId = await generateUniqueChakraId();
  }

  // 1. Update local DB & in-memory cache immediately in-place (never invalidate cache to null)
  const local = readLocalDb() as any;
  if (!local.users) {
    local.users = [];
  }
  const cleanPhone = String(userData.phone || '').trim();
  const idx = local.users.findIndex((u: any) =>
    (u.email && String(u.email).toLowerCase().trim() === cleanEmail) ||
    (cleanPhone && u.phone && String(u.phone).trim() === cleanPhone)
  );
  const mergedUser = idx !== -1 ? { ...local.users[idx], ...userData } : { ...userData };
  // Never keep lockout timers on user records
  delete mergedUser.lockoutUntil;
  delete mergedUser.failedAttempts;
  if (userData.resetToken === null) delete mergedUser.resetToken;
  if (userData.resetTokenExpiresAt === null) delete mergedUser.resetTokenExpiresAt;

  if (idx !== -1) {
    local.users[idx] = mergedUser;
  } else {
    local.users.push(mergedUser);
  }

  if (cachedUsersInMem) {
    const memIdx = cachedUsersInMem.findIndex((u: any) =>
      (u.email && String(u.email).toLowerCase().trim() === cleanEmail) ||
      (cleanPhone && u.phone && String(u.phone).trim() === cleanPhone)
    );
    if (memIdx !== -1) {
      cachedUsersInMem[memIdx] = mergedUser;
    } else {
      cachedUsersInMem.push(mergedUser);
    }
    lastUsersCacheTs = Date.now();
  }

  writeLocalDb(local);
  writeUsersFile(local.users);

  // 2. Sync to MongoDB Atlas (and unset stale lockout/reset fields)
  try {
    const db = await getMongoDb().catch(() => null);
    if (db) {
      const updateData = { ...mergedUser };
      delete updateData._id;
      const unsetFields: Record<string, string> = {
        lockoutUntil: '',
        failedAttempts: ''
      };
      if (!mergedUser.resetToken) unsetFields.resetToken = '';
      if (!mergedUser.resetTokenExpiresAt) unsetFields.resetTokenExpiresAt = '';
      await db.collection('users').updateOne(
        { email: cleanEmail },
        { $set: updateData, $unset: unsetFields },
        { upsert: true }
      );
    }
  } catch (e) {
    handleMongoError(e, 'saveUser');
  }
}

const STALE_PENDING_PAYMENT_MAX_AGE_MS = 24 * 60 * 60 * 1000;

export async function saveReceivedPayment(paymentData: any): Promise<void> {
  const local = readLocalDb() as any;
  if (!local.receivedPayments) {
    local.receivedPayments = [];
  }
  const idx = local.receivedPayments.findIndex((p: any) => p.transactionId === paymentData.transactionId);
  const safeLocalMerged = mergeReceivedPaymentSafely(
    idx !== -1 ? local.receivedPayments[idx] : null,
    paymentData
  );
  if (idx !== -1) {
    local.receivedPayments[idx] = safeLocalMerged;
  } else {
    local.receivedPayments.push(safeLocalMerged);
  }
  // Auto-prune abandoned PENDING QR sessions older than 24h so db.json stays lean
  const cutoffTs = Date.now() - STALE_PENDING_PAYMENT_MAX_AGE_MS;
  local.receivedPayments = local.receivedPayments.filter((p: any) => {
    if (!p || p.transactionId === safeLocalMerged.transactionId) return true;
    if (String(p.status || '').toUpperCase() !== 'PENDING') return true;
    const ts = p.createdAt ? new Date(p.createdAt).getTime() : 0;
    return !ts || ts >= cutoffTs;
  });
  writeLocalDb(local);

  const db = await getMongoDb();
  if (db) {
    try {
      const existingMongo = await db
        .collection('received_payments')
        .findOne({ transactionId: paymentData.transactionId })
        .catch(() => null);
      const safeMongoMerged = mergeReceivedPaymentSafely(existingMongo, safeLocalMerged);
      const mongoUpdate = { ...safeMongoMerged };
      delete mongoUpdate._id;
      await db.collection('received_payments').updateOne(
        { transactionId: paymentData.transactionId },
        { $set: mongoUpdate },
        { upsert: true }
      );
      // Opportunistically purge stale PENDING records older than 24h in MongoDB
      const cutoffIso = new Date(cutoffTs).toISOString();
      db.collection('received_payments')
        .deleteMany({ status: 'PENDING', createdAt: { $lt: cutoffIso } })
        .catch(() => {});
    } catch (e) {
      handleMongoError(e, 'saveReceivedPayment');
    }
  }
}

export async function getReceivedPayment(transactionId: string): Promise<any | null> {
  const db = await getMongoDb();
  if (db) {
    try {
      const pay = await db.collection('received_payments').findOne({ transactionId });
      if (pay) return pay;
    } catch (e) {
      handleMongoError(e, 'getReceivedPayment');
    }
  }
  const local = readLocalDb() as any;
  const receivedPayments = local.receivedPayments || [];
  return receivedPayments.find((p: any) => p.transactionId === transactionId) || null;
}

export async function getReceivedPayments(): Promise<any[]> {
  const db = await getMongoDb();
  if (db) {
    try {
      return await db.collection('received_payments').find({}).toArray();
    } catch (e) {
      handleMongoError(e, 'getReceivedPayments');
    }
  }
  const local = readLocalDb() as any;
  return local.receivedPayments || [];
}

export async function getUploadedReceipts(): Promise<any[]> {
  const db = await getMongoDb();
  if (db) {
    try {
      return await db.collection('uploaded_receipts').find({}).toArray();
    } catch (e) {
      handleMongoError(e, 'getUploadedReceipts');
    }
  }
  const local = readLocalDb() as any;
  return local.uploadedReceipts || [];
}

export async function saveUploadedReceipt(receipt: any): Promise<void> {
  const local = readLocalDb() as any;
  if (!local.uploadedReceipts) {
    local.uploadedReceipts = [];
  }
  const idx = local.uploadedReceipts.findIndex((r: any) => r.receiptId === receipt.receiptId);
  if (idx !== -1) {
    local.uploadedReceipts[idx] = { ...local.uploadedReceipts[idx], ...receipt };
  } else {
    local.uploadedReceipts.push(receipt);
  }
  writeLocalDb(local);

  const db = await getMongoDb();
  if (db) {
    try {
      const mongoUpdate = { ...receipt };
      delete mongoUpdate._id;
      await db.collection('uploaded_receipts').updateOne(
        { receiptId: receipt.receiptId },
        { $set: mongoUpdate },
        { upsert: true }
      );
    } catch (e) {
      handleMongoError(e, 'saveUploadedReceipt');
    }
  }
}

export async function updateUploadedReceiptStatus(receiptId: string, status: string, notes?: string): Promise<void> {
  const local = readLocalDb() as any;
  if (local.uploadedReceipts) {
    const idx = local.uploadedReceipts.findIndex((r: any) => r.receiptId === receiptId);
    if (idx !== -1) {
      local.uploadedReceipts[idx].status = status;
      if (notes !== undefined) {
        local.uploadedReceipts[idx].notes = notes;
      }
      local.uploadedReceipts[idx].updatedAt = new Date().toISOString();
      writeLocalDb(local);
    }
  }

  const db = await getMongoDb();
  if (db) {
    try {
      const updatePayload: any = { status, updatedAt: new Date().toISOString() };
      if (notes !== undefined) {
        updatePayload.notes = notes;
      }
      await db.collection('uploaded_receipts').updateOne(
        { receiptId },
        { $set: updatePayload }
      );
    } catch (e) {
      handleMongoError(e, 'updateUploadedReceiptStatus');
    }
  }
}

let cachedUsersInMem: any[] | null = null;
let cachedUsersByIdentifier = new Map<string, any>();
let lastUsersCacheTs = 0;
let inFlightUsersPromise: Promise<any[]> | null = null;

function rebuildUserIdentifierIndex(users: any[]): void {
  const nextMap = new Map<string, any>();
  for (const u of users) {
    if (!u) continue;
    const normP = normalizeCanonicalSubscriberPhone(u.phone) || normalizeCanonicalSubscriberPhone(u.email);
    const keys = [
      (u.email || '').toLowerCase().trim(),
      (u.chakraId || '').toLowerCase().trim(),
      (u.phone || '').trim(),
      (u.phone || '').toLowerCase().trim(),
      (u.id || u.userId || u._id || '').toString().toLowerCase().trim(),
      ...(normP ? [normP, `+855${normP.slice(1)}`, `855${normP.slice(1)}`] : [])
    ];
    for (const k of keys) {
      if (k) nextMap.set(k, u);
    }
  }
  cachedUsersByIdentifier = nextMap;
}

export function clearUsersMemoryCache(): void {
  cachedUsersInMem = null;
  cachedUsersByIdentifier.clear();
  lastUsersCacheTs = 0;
}

export async function getUsers(): Promise<any[]> {
  const now = Date.now();
  if (cachedUsersInMem && (now - lastUsersCacheTs < 30000)) {
    return cachedUsersInMem;
  }

  if (inFlightUsersPromise) {
    return inFlightUsersPromise;
  }

  inFlightUsersPromise = (async () => {
    try {
      let mongoUsers: any[] = [];
      const db = await getMongoDb();
      if (db) {
        try {
          mongoUsers = await db.collection('users').find({}).toArray();
        } catch (e) {
          handleMongoError(e, 'getUsers');
        }
      }

      const local = readLocalDb() as any;
      const localUsers = local.users || [];

      const mergedMap = new Map<string, any>();

      function addUserToMap(u: any) {
        if (!u) return;
        const key = (u.email || u.phone || u.chakraId || u.userId || u.id || '').toString().toLowerCase().trim();
        if (!key) return;
        const existing = mergedMap.get(key);
        if (!existing) {
          mergedMap.set(key, u);
        } else {
          mergedMap.set(key, { ...existing, ...u });
        }
      }

      localUsers.forEach(addUserToMap);
      if (mongoUsers.length === 0) {
        const standaloneUsers = readUsersFile();
        standaloneUsers.forEach(addUserToMap);
      }
      mongoUsers.forEach(addUserToMap);

      const finalUsers = Array.from(mergedMap.values());
      const nowMs = Date.now();

      // Load active subscribers to reconcile expired VIP flags and backfill missing VIP user profiles
      const activeSubs = cachedSubscribersInMem || (await getSubscribers().catch(() => []));
      const activeSubByLookup = new Map<string, any>();
      for (const s of activeSubs) {
        if (!s || !s.userId) continue;
        const sExp = s.expiresAt ? new Date(s.expiresAt).getTime() : 0;
        if (!sExp || isNaN(sExp) || nowMs >= sExp || s.status === 'expired') continue;
        const sUid = String(s.userId).toLowerCase().trim();
        activeSubByLookup.set(sUid, s);
        if (s.email) activeSubByLookup.set(String(s.email).toLowerCase().trim(), s);
        if (s.chakraId) activeSubByLookup.set(String(s.chakraId).toLowerCase().trim(), s);
        const normP = normalizeCanonicalSubscriberPhone(sUid) || normalizeCanonicalSubscriberPhone(s.phone);
        if (normP) {
          activeSubByLookup.set(normP, s);
          activeSubByLookup.set(`+855${normP.slice(1)}`, s);
          activeSubByLookup.set(`855${normP.slice(1)}`, s);
        }
      }

      const usersToPersistToMongo: any[] = [];
      const matchedSubCanonicalIds = new Set<string>();

      for (const u of finalUsers) {
        if (!u) continue;
        const uEmail = String(u.email || '').toLowerCase().trim();
        const uChakra = String(u.chakraId || '').toLowerCase().trim();
        const uPhoneNorm = normalizeCanonicalSubscriberPhone(u.phone) || normalizeCanonicalSubscriberPhone(u.email);
        const uId = String(u.id || u.userId || u._id || '').toLowerCase().trim();

        const matchedSub =
          (uEmail && activeSubByLookup.get(uEmail)) ||
          (uPhoneNorm && activeSubByLookup.get(uPhoneNorm)) ||
          (uChakra && activeSubByLookup.get(uChakra)) ||
          (uId && activeSubByLookup.get(uId));

        if (matchedSub) {
          matchedSubCanonicalIds.add(String(matchedSub.userId).toLowerCase().trim());
          const subExpMs = new Date(matchedSub.expiresAt).getTime();
          const timeLeftSeconds = Math.max(0, Math.floor((subExpMs - nowMs) / 1000));
          if (!u.isVip || !u.isSubscribed || u.subscriptionStatus !== 'active' || u.subscriptionInfo?.expiresAt !== matchedSub.expiresAt) {
            u.isVip = true;
            u.isSubscribed = true;
            u.subscriptionStatus = 'active';
            u.subscriptionInfo = {
              status: 'active',
              expiresAt: matchedSub.expiresAt,
              timeLeftSeconds
            };
            usersToPersistToMongo.push(u);
          }
        } else {
          const hasStaleActiveFlag =
            Boolean(u.isVip) ||
            Boolean(u.isSubscribed) ||
            u.subscriptionStatus === 'active' ||
            u.subscriptionInfo?.status === 'active';
          if (hasStaleActiveFlag) {
            u.isVip = false;
            u.isSubscribed = false;
            u.subscriptionStatus = 'expired';
            u.subscriptionInfo = {
              status: 'expired',
              expiresAt: '',
              timeLeftSeconds: 0
            };
            usersToPersistToMongo.push(u);
          }
        }
      }

      // Backfill any active canonical VIP subscriber who paid before having a profile row in users
      for (const s of activeSubs) {
        if (!s || !s.userId) continue;
        const canonUid = String(s.userId).toLowerCase().trim();
        if (!canonUid || /^\d{1,7}$/.test(canonUid)) continue;
        if (matchedSubCanonicalIds.has(canonUid)) continue;

        const normP = normalizeCanonicalSubscriberPhone(canonUid) || normalizeCanonicalSubscriberPhone(s.phone);
        const sExpMs = s.expiresAt ? new Date(s.expiresAt).getTime() : 0;
        if (!sExpMs || isNaN(sExpMs) || nowMs >= sExpMs || s.status === 'expired') continue;

        const backfilledUser: any = {
          email: s.email && String(s.email).includes('@') ? String(s.email).toLowerCase().trim() : (normP || canonUid),
          name: s.username || canonUid.split('@')[0] || 'សមាជិក VIP',
          ...(normP ? { phone: normP } : {}),
          chakraId: s.chakraId && /^CK-\d{6}$/.test(String(s.chakraId)) ? String(s.chakraId) : generateDeterministicChakraId(canonUid),
          createdAt: s.subscribedAt || new Date().toISOString(),
          isVip: true,
          isSubscribed: true,
          subscriptionStatus: 'active',
          subscriptionInfo: {
            status: 'active',
            expiresAt: s.expiresAt,
            timeLeftSeconds: Math.max(0, Math.floor((sExpMs - nowMs) / 1000))
          }
        };
        finalUsers.push(backfilledUser);
        usersToPersistToMongo.push(backfilledUser);
        matchedSubCanonicalIds.add(canonUid);
      }

      if (db && usersToPersistToMongo.length > 0) {
        try {
          for (const u of usersToPersistToMongo) {
            const emailKey = String(u.email || u.phone || '').trim();
            if (!emailKey) continue;
            const docToSave = { ...u };
            delete docToSave._id;
            await db.collection('users').updateOne(
              { email: emailKey },
              { $set: docToSave },
              { upsert: true }
            ).catch(() => {});
          }
          console.log(`[VIP-Users Sync] Reconciled ${usersToPersistToMongo.length} user profile VIP record(s) in MongoDB Atlas.`);
        } catch (e) {
          console.warn('[VIP-Users Sync Error]', e);
        }
      }

      // Keep local db.json and data/users.json updated if count or VIP status changed
      if (finalUsers.length !== localUsers.length || usersToPersistToMongo.length > 0) {
        local.users = finalUsers;
        writeLocalDb(local);
        writeUsersFile(finalUsers);
      }

      cachedUsersInMem = finalUsers;
      rebuildUserIdentifierIndex(finalUsers);
      lastUsersCacheTs = Date.now();
      return finalUsers;
    } finally {
      inFlightUsersPromise = null;
    }
  })();

  return inFlightUsersPromise;
}

export async function addPendingDeletion(chatId: string, messageId: number, deleteAt: string): Promise<void> {
  const db = await getMongoDb();
  if (db) {
    try {
      await db.collection('telegram_pending_deletions').insertOne({
        chatId: String(chatId),
        messageId,
        deleteAt
      });
      return;
    } catch (e) {
      handleMongoError(e, 'addPendingDeletion');
    }
  }
  const local = readLocalDb() as any;
  if (!local.pendingDeletions) {
    local.pendingDeletions = [];
  }
  local.pendingDeletions.push({
    chatId: String(chatId),
    messageId,
    deleteAt
  });
  writeLocalDb(local);
}

export async function getPendingDeletions(): Promise<any[]> {
  const db = await getMongoDb();
  if (db) {
    try {
      return await db.collection('telegram_pending_deletions').find({}).toArray();
    } catch (e) {
      handleMongoError(e, 'getPendingDeletions');
    }
  }
  const local = readLocalDb() as any;
  return local.pendingDeletions || [];
}

export async function removePendingDeletion(chatId: string, messageId: number): Promise<void> {
  const db = await getMongoDb();
  if (db) {
    try {
      await db.collection('telegram_pending_deletions').deleteOne({
        chatId: String(chatId),
        messageId
      });
      return;
    } catch (e) {
      handleMongoError(e, 'removePendingDeletion');
    }
  }
  const local = readLocalDb() as any;
  if (local.pendingDeletions) {
    local.pendingDeletions = local.pendingDeletions.filter(
      (d: any) => !(String(d.chatId) === String(chatId) && d.messageId === messageId)
    );
    writeLocalDb(local);
  }
}

// ---- Bounded Short-TTL RAM Caches for High-Concurrency User & Episode Reads ----
interface SimpleCacheEntry<T> {
  data: T;
  ts: number;
}
const USER_READ_CACHE_TTL_MS = 30_000;
const USER_READ_CACHE_MAX = 500;
const watchHistoryCache = new Map<string, SimpleCacheEntry<any[]>>();
const bookmarksCache = new Map<string, SimpleCacheEntry<any[]>>();
const commentsCache = new Map<string, SimpleCacheEntry<any[]>>();
const commentsInFlight = new Map<string, Promise<any[]>>();

function setBoundedCache<T>(map: Map<string, SimpleCacheEntry<T>>, key: string, data: T): void {
  if (map.has(key)) map.delete(key);
  while (map.size >= USER_READ_CACHE_MAX) {
    const oldest = map.keys().next().value;
    if (!oldest) break;
    map.delete(oldest);
  }
  map.set(key, { data, ts: Date.now() });
}

// ---- Watch History operations ----
export async function getWatchHistory(userId: string): Promise<any[]> {
  if (!userId || userId.startsWith('anon-')) return [];
  const cached = watchHistoryCache.get(userId);
  if (cached && (Date.now() - cached.ts < USER_READ_CACHE_TTL_MS)) {
    return cached.data;
  }

  const db = await getMongoDb();
  if (db) {
    try {
      const rows = await db.collection('watch_history').find({ userId }).sort({ updatedAt: -1 }).limit(100).toArray();
      setBoundedCache(watchHistoryCache, userId, rows);
      return rows;
    } catch (e) {
      handleMongoError(e, 'getWatchHistory');
    }
  }
  const local = readLocalDb() as any;
  const history = local.watchHistory || [];
  const result = history
    .filter((h: any) => h.userId === userId)
    .sort((a: any, b: any) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
  setBoundedCache(watchHistoryCache, userId, result);
  return result;
}

export async function saveWatchHistory(userId: string, item: any): Promise<void> {
  watchHistoryCache.delete(userId);
  const db = await getMongoDb();
  const updateDoc = {
    userId,
    seriesId: item.seriesId,
    seriesTitle: item.seriesTitle,
    coverUrl: item.coverUrl,
    episodeNumber: item.episodeNumber,
    episodeTitle: item.episodeTitle,
    currentTime: item.currentTime,
    duration: item.duration,
    updatedAt: new Date().toISOString()
  };

  if (db) {
    try {
      await db.collection('watch_history').updateOne(
        { userId, seriesId: item.seriesId, episodeNumber: item.episodeNumber },
        { $set: updateDoc },
        { upsert: true }
      );
      return;
    } catch (e) {
      handleMongoError(e, 'saveWatchHistory');
    }
  }

  const local = readLocalDb() as any;
  if (!local.watchHistory) local.watchHistory = [];
  
  const existingIdx = local.watchHistory.findIndex(
    (h: any) => h.userId === userId && h.seriesId === item.seriesId && h.episodeNumber === item.episodeNumber
  );

  if (existingIdx !== -1) {
    local.watchHistory[existingIdx] = { ...local.watchHistory[existingIdx], ...updateDoc };
  } else {
    local.watchHistory.push(updateDoc);
  }
  writeLocalDb(local);
}

// ---- Saved Videos (Watch Later Bookmarks) operations ----
export async function getBookmarks(userId: string): Promise<any[]> {
  if (!userId || userId.startsWith('anon-')) return [];
  const cached = bookmarksCache.get(userId);
  if (cached && (Date.now() - cached.ts < USER_READ_CACHE_TTL_MS)) {
    return cached.data;
  }

  const db = await getMongoDb();
  if (db) {
    try {
      const rows = await db.collection('bookmarks').find({ userId }).sort({ updatedAt: -1 }).limit(100).toArray();
      setBoundedCache(bookmarksCache, userId, rows);
      return rows;
    } catch (e) {
      handleMongoError(e, 'getBookmarks');
    }
  }
  const local = readLocalDb() as any;
  const bookmarks = local.bookmarks || [];
  const result = bookmarks
    .filter((b: any) => b.userId === userId)
    .sort((a: any, b: any) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
  setBoundedCache(bookmarksCache, userId, result);
  return result;
}

export async function addBookmark(userId: string, item: any): Promise<void> {
  bookmarksCache.delete(userId);
  const db = await getMongoDb();
  const updateDoc = {
    userId,
    seriesId: item.seriesId,
    seriesTitle: item.seriesTitle,
    coverUrl: item.coverUrl,
    episodeNumber: item.episodeNumber,
    episodeTitle: item.episodeTitle,
    currentTime: item.currentTime,
    duration: item.duration,
    updatedAt: new Date().toISOString()
  };

  if (db) {
    try {
      await db.collection('bookmarks').updateOne(
        { userId, seriesId: item.seriesId, episodeNumber: item.episodeNumber },
        { $set: updateDoc },
        { upsert: true }
      );
      return;
    } catch (e) {
      handleMongoError(e, 'addBookmark');
    }
  }

  const local = readLocalDb() as any;
  if (!local.bookmarks) local.bookmarks = [];

  const existingIdx = local.bookmarks.findIndex(
    (b: any) => b.userId === userId && b.seriesId === item.seriesId && b.episodeNumber === item.episodeNumber
  );

  if (existingIdx !== -1) {
    local.bookmarks[existingIdx] = { ...local.bookmarks[existingIdx], ...updateDoc };
  } else {
    local.bookmarks.push(updateDoc);
  }
  writeLocalDb(local);
}

export async function removeBookmark(userId: string, seriesId: string, episodeNumber: number): Promise<void> {
  bookmarksCache.delete(userId);
  const db = await getMongoDb();
  if (db) {
    try {
      await db.collection('bookmarks').deleteOne({ userId, seriesId, episodeNumber });
      return;
    } catch (e) {
      handleMongoError(e, 'removeBookmark');
    }
  }

  const local = readLocalDb() as any;
  if (local.bookmarks) {
    local.bookmarks = local.bookmarks.filter(
      (b: any) => !(b.userId === userId && b.seriesId === seriesId && b.episodeNumber === episodeNumber)
    );
    writeLocalDb(local);
  }
}

export async function clearBookmarks(userId: string): Promise<void> {
  bookmarksCache.delete(userId);
  const db = await getMongoDb();
  if (db) {
    try {
      await db.collection('bookmarks').deleteMany({ userId });
      return;
    } catch (e) {
      handleMongoError(e, 'clearBookmarks');
    }
  }

  const local = readLocalDb() as any;
  if (local.bookmarks) {
    local.bookmarks = local.bookmarks.filter((b: any) => b.userId !== userId);
    writeLocalDb(local);
  }
}

export async function removeWatchHistory(userId: string, seriesId?: string, episodeNumber?: number): Promise<void> {
  watchHistoryCache.delete(userId);
  const db = await getMongoDb();
  if (db) {
    try {
      if (seriesId && episodeNumber !== undefined) {
        await db.collection('watch_history').deleteOne({ userId, seriesId, episodeNumber });
      } else if (seriesId) {
        await db.collection('watch_history').deleteMany({ userId, seriesId });
      } else {
        await db.collection('watch_history').deleteMany({ userId });
      }
      return;
    } catch (e) {
      handleMongoError(e, 'removeWatchHistory');
    }
  }

  const local = readLocalDb() as any;
  if (local.watchHistory) {
    if (seriesId && episodeNumber !== undefined) {
      local.watchHistory = local.watchHistory.filter(
        (h: any) => !(h.userId === userId && h.seriesId === seriesId && h.episodeNumber === episodeNumber)
      );
    } else if (seriesId) {
      local.watchHistory = local.watchHistory.filter(
        (h: any) => !(h.userId === userId && h.seriesId === seriesId)
      );
    } else {
      local.watchHistory = local.watchHistory.filter((h: any) => h.userId !== userId);
    }
    writeLocalDb(local);
  }
}

export async function clearWatchHistory(userId: string): Promise<void> {
  return removeWatchHistory(userId);
}

// ---- Comments operations (Coalesced + 30s RAM cache so 300 viewers on the same episode run 1 query) ----
export async function getComments(seriesId: string, episodeNumber: number): Promise<any[]> {
  const cacheKey = `${seriesId}:${episodeNumber}`;
  const cached = commentsCache.get(cacheKey);
  if (cached && (Date.now() - cached.ts < USER_READ_CACHE_TTL_MS)) {
    return cached.data;
  }

  const inFlight = commentsInFlight.get(cacheKey);
  if (inFlight) return inFlight;

  const p = (async () => {
    try {
      const db = await getMongoDb();
      if (db) {
        try {
          const rows = await db.collection('comments').find({ seriesId, episodeNumber }).sort({ createdAt: -1 }).limit(150).toArray();
          setBoundedCache(commentsCache, cacheKey, rows);
          return rows;
        } catch (e) {
          handleMongoError(e, 'getComments');
        }
      }
      const local = readLocalDb() as any;
      const comments = local.comments || [];
      const result = comments
        .filter((c: any) => c.seriesId === seriesId && Number(c.episodeNumber) === Number(episodeNumber))
        .sort((a: any, b: any) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
      setBoundedCache(commentsCache, cacheKey, result);
      return result;
    } finally {
      commentsInFlight.delete(cacheKey);
    }
  })();

  commentsInFlight.set(cacheKey, p);
  return p;
}

export async function addComment(comment: any): Promise<void> {
  if (comment?.seriesId !== undefined && comment?.episodeNumber !== undefined) {
    commentsCache.delete(`${comment.seriesId}:${comment.episodeNumber}`);
  } else {
    commentsCache.clear();
  }
  const db = await getMongoDb();
  if (db) {
    try {
      const mongoInsert = { ...comment };
      delete mongoInsert._id;
      await db.collection('comments').insertOne(mongoInsert);
      return;
    } catch (e) {
      handleMongoError(e, 'addComment');
    }
  }
  const local = readLocalDb() as any;
  if (!local.comments) local.comments = [];
  local.comments.push(comment);
  writeLocalDb(local);
}

export async function deleteComment(id: string): Promise<boolean> {
  commentsCache.clear();
  const db = await getMongoDb();
  if (db) {
    try {
      const res = await db.collection('comments').deleteOne({ id });
      return (res.deletedCount || 0) > 0;
    } catch (e) {
      handleMongoError(e, 'deleteComment');
    }
  }
  const local = readLocalDb() as any;
  if (local.comments) {
    const originalLen = local.comments.length;
    local.comments = local.comments.filter((c: any) => c.id !== id);
    if (local.comments.length !== originalLen) {
      writeLocalDb(local);
      return true;
    }
  }
  return false;
}

export async function saveCoverToDb(filename: string, fileContentBuffer: Buffer, mimeType: string): Promise<boolean> {
  const db = await getMongoDb();
  if (db) {
    try {
      const base64Data = fileContentBuffer.toString('base64');
      await db.collection('uploaded_covers').updateOne(
        { filename },
        { 
          $set: { 
            filename, 
            base64Data, 
            mimeType, 
            updatedAt: new Date().toISOString() 
          } 
        },
        { upsert: true }
      );
      console.log(`[Mongo Database] Successfully backed up cover to cloud: ${filename}`);
      return true;
    } catch (e) {
      console.warn(`[Mongo Database Error] Failed to backup cover ${filename}:`, (e as any)?.message);
    }
  }
  return false;
}

// ---- VIP Purchase & Payment History Log ----
export async function getPurchaseHistory(): Promise<any[]> {
  const db = await getMongoDb();
  let mongoHistory: any[] = [];
  if (db) {
    try {
      mongoHistory = await db.collection('purchase_history').find({}).sort({ subscribedAt: -1 }).toArray();
    } catch (e) {
      handleMongoError(e, 'getPurchaseHistory');
    }
  }

  const local = readLocalDb() as any;
  const localHistory = local.purchaseHistory || [];

  const historyMap = new Map<string, any>();
  const addRecord = (item: any) => {
    if (!item) return;
    const id = item.id || item.transactionCode || item.transactionId || `ph-${Date.now()}`;
    if (!historyMap.has(id)) {
      historyMap.set(id, {
        id,
        userId: item.userId || item.claimedBy || 'guest',
        userEmail: item.userEmail || item.email || item.userId || '',
        userName: item.userName || item.username || item.name || '',
        userPhone: item.userPhone || item.phone || '',
        transactionCode: item.transactionCode || item.transactionId || id,
        amount: item.amount || '$2.00 (30 Days VIP)',
        subscribedAt: item.subscribedAt || item.createdAt || new Date().toISOString(),
        expiresAt: item.expiresAt || new Date(new Date().getTime() + 30*24*3600*1000).toISOString(),
        status: (item.expiresAt && new Date() >= new Date(item.expiresAt)) ? 'EXPIRED' : (item.status === 'expired' ? 'EXPIRED' : 'ACTIVE'),
        source: item.source || 'ABA PayWay / QR Code'
      });
    }
  };

  mongoHistory.forEach(addRecord);
  localHistory.forEach(addRecord);

  // Also build purchase history records from received payments & all subscriber logs
  const subs = local.subscribers || [];
  subs.forEach((s: any) => {
    addRecord({
      id: `sub-${s.transactionCode || s.userId}`,
      userId: s.userId,
      userEmail: s.email || s.userId,
      userName: s.username || s.name,
      transactionCode: s.transactionCode || 'VIP-SUB',
      subscribedAt: s.subscribedAt || new Date().toISOString(),
      expiresAt: s.expiresAt,
      status: s.status === 'expired' || (s.expiresAt && new Date() >= new Date(s.expiresAt)) ? 'EXPIRED' : 'ACTIVE',
      source: 'VIP Subscription'
    });
  });

  const finalHistory = sortVipSubscribersNewestFirst(Array.from(historyMap.values()));
  return finalHistory;
}

export async function addPurchaseRecord(record: any): Promise<void> {
  const db = await getMongoDb();
  if (db) {
    try {
      const updateData = { ...record };
      delete updateData._id;
      await db.collection('purchase_history').updateOne(
        { id: record.id || record.transactionCode },
        { $set: updateData },
        { upsert: true }
      );
    } catch (e) {
      handleMongoError(e, 'addPurchaseRecord');
    }
  }
  const local = readLocalDb() as any;
  if (!local.purchaseHistory) local.purchaseHistory = [];
  const idx = local.purchaseHistory.findIndex((p: any) => p.id === record.id || p.transactionCode === record.transactionCode);
  if (idx !== -1) {
    local.purchaseHistory[idx] = { ...local.purchaseHistory[idx], ...record };
  } else {
    local.purchaseHistory.push(record);
  }
  writeLocalDb(local);
}

export async function deletePurchaseRecord(id: string): Promise<boolean> {
  const db = await getMongoDb();
  if (db) {
    try {
      await db.collection('purchase_history').deleteOne({
        $or: [{ id }, { transactionCode: id }]
      });
    } catch (e) {
      handleMongoError(e, 'deletePurchaseRecord');
    }
  }
  const local = readLocalDb() as any;
  if (local.purchaseHistory) {
    local.purchaseHistory = local.purchaseHistory.filter((p: any) => p.id !== id && p.transactionCode !== id);
    writeLocalDb(local);
  }
  return true;
}

export async function getCoverFromDb(filename: string): Promise<{ base64Data: string; mimeType: string } | null> {
  const db = await getMongoDb();
  if (db) {
    try {
      const doc = await db.collection('uploaded_covers').findOne({ filename });
      if (doc && doc.base64Data) {
        return {
          base64Data: doc.base64Data,
          mimeType: doc.mimeType || 'image/jpeg'
        };
      }
    } catch (e) {
      console.warn(`[Mongo Database Error] Failed to retrieve cover ${filename}:`, (e as any)?.message);
    }
  }
  return null;
}

// Initialize data files immediately at the end of module load
ensureDataFilesExist();