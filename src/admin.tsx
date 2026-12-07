/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { getAbsoluteUrl } from './interceptor';
import React, { StrictMode, useState, useEffect, useRef, useMemo } from 'react';
import { createRoot } from 'react-dom/client';
import { 
  Tv, 
  Plus, 
  Trash2, 
  Upload, 
  Users, 
  Clock, 
  Lock, 
  Unlock, 
  Key,
  Film, 
  UserPlus, 
  Database, 
  Loader2, 
  CheckCircle, 
  UserCheck,
  AlertTriangle, 
  Sparkles,
  RefreshCw,
  LogOut,
  FolderPlus,
  Play,
  Settings,
  Pause,
  X,
  Download,
  Radio,
  Activity,
  Send,
  Zap,
  Flame,
  Eye,
  Search,
  Layers,
  Minus,
  ChevronLeft,
  ChevronRight
} from 'lucide-react';
import { Series } from './types';
import './index.css';
import DynamicEpisodeThumbnail from './components/DynamicEpisodeThumbnail';
import AlphabetFilterBar from './components/AlphabetFilterBar';
import { toKhmerNum, getSeriesTotalViews, parseEpisodeNumberFromTitle, extractEpisodeRangeText, formatEpisodeInputToTitle, formatEpisodeLabel, formatSeriesEpisodeBadge, formatSeasonLabel, getRawSeasonString, normalizeSeasonInput, encodeSeasonIntoGenres, getCleanGenres, isSeriesFreeAll, isEpisodeVipByVideoOrder, getNextEpisodeNumberForSeries, resolveNewEpisodeSubmission } from './utils';
import { getSeriesDomain, getSeriesForDomainAndCategory, DOMAIN_CATEGORIES, DOMAIN_TABS, DomainTab, KHMER_SUB_GENRES } from './App';
import { sortSeriesOptimally, matchesAlphabetFilter, CatalogSortMode, filterOutFakeSeedSeries, sanitizeCategoryForDomain } from './utils/catalog';
import { getVipPurchaseTimestampMs, sortVipSubscribersNewestFirst, sortUsersWithVipNewestFirst } from './utils/vip';
import { getCachedOrInitialImageSrc, getNextFallbackImageSrc, markImageAsLoaded } from './utils/imageCache';

// @ts-ignore
import crystalWaterBg from './assets/images/crystal_water_bg_1783612761257.jpg';
// @ts-ignore
import cosmicOceanBg from './assets/images/cosmic_ocean_bg_1783619031443.jpg';
// @ts-ignore
import glacialIceBg from './assets/images/glacial_ice_bg_1783619044187.jpg';
// @ts-ignore
import bioluminescenceBg from './assets/images/bioluminescence_bg_1783619055125.jpg';
// @ts-ignore
import harborSunsetBg from './assets/images/harbor_sunset_bg_1783800269944.jpg';
// @ts-ignore
import registerMagicBg from './assets/images/register_magic_bg_1783800667369.jpg';
// @ts-ignore
import profileSnowyBg from './assets/images/profile_snowy_bg_1783800683869.jpg';

// --- Client-Side Security Interceptors for Admin Token Injection ---
// All backend origin routing (same-origin Express vs static-host Render) is handled uniformly by ./interceptor.ts
// so Admin Panel and Main Frontend ALWAYS talk to the exact same backend without double-firing mutations.
const baseInterceptedFetch = window.fetch.bind(window);

const fetch = async function (input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const cached = localStorage.getItem('chakrapp_admin_user');
  let token = '';
  if (cached) {
    try {
      token = JSON.parse(cached).adminToken || '';
    } catch (_) {}
  }

  const attachTokenToUrl = (urlStr: string) => {
    if (!token || urlStr.includes('adminToken=')) return urlStr;
    const separator = urlStr.includes('?') ? '&' : '?';
    return `${urlStr}${separator}adminToken=${encodeURIComponent(token)}`;
  };

  if (token) {
    init = init || {};
    init.headers = init.headers || {};
    if (init.headers instanceof Headers) {
      init.headers.set('x-admin-token', token);
    } else if (Array.isArray(init.headers)) {
      init.headers.push(['x-admin-token', token]);
    } else {
      (init.headers as any)['x-admin-token'] = token;
    }
  }

  let finalInput: RequestInfo | URL = input;
  if (typeof input === 'string' && input.startsWith('/api')) {
    finalInput = attachTokenToUrl(input);
  } else if (input instanceof URL && input.pathname.startsWith('/api')) {
    finalInput = new URL(attachTokenToUrl(input.toString()));
  }

  return baseInterceptedFetch(finalInput, init);
};

try {
  Object.defineProperty(window, 'fetch', {
    configurable: true,
    enumerable: true,
    writable: true,
    value: fetch
  });
} catch (e) {
  console.warn('Failed to define window.fetch property, using direct assignment fallback', e);
  try {
    (window as any).fetch = fetch;
  } catch (_) {}
}

const baseInterceptedXhrOpen = XMLHttpRequest.prototype.open;
XMLHttpRequest.prototype.open = function (method: string, url: string | URL, async?: boolean, user?: string | null, password?: string | null) {
  const cached = localStorage.getItem('chakrapp_admin_user');
  let token = '';
  if (cached) {
    try {
      token = JSON.parse(cached).adminToken || '';
    } catch (_) {}
  }

  if (token && typeof url === 'string' && url.includes('/api') && !url.includes('adminToken=')) {
    const separator = url.includes('?') ? '&' : '?';
    url = `${url}${separator}adminToken=${encodeURIComponent(token)}`;
  }
  // @ts-ignore
  return baseInterceptedXhrOpen.apply(this, [method, url, async, user, password]);
};

const backgroundImages: { [key: string]: string } = {
  crystal: crystalWaterBg,
  cosmic: cosmicOceanBg,
  ice: glacialIceBg,
  bioluminescence: bioluminescenceBg,
  harbor: harborSunsetBg,
  registerMagic: registerMagicBg,
  profileSnowy: profileSnowyBg
};

const convertToDirectStreamUrl = (url: string): string => {
  if (!url) return '';
  let cleaned = url.trim();

  // Ensure relative paths starting with uploads, videos, api, v, etc. start with a leading slash /
  if (
    cleaned.startsWith('uploads/') ||
    cleaned.startsWith('videos/') ||
    cleaned.startsWith('api/') ||
    cleaned.startsWith('v/')
  ) {
    cleaned = '/' + cleaned;
  }

  // 1. Google Drive
  const driveReg = /(?:drive\.google\.com\/(?:file\/d\/|open\?id=)|docs\.google\.com\/(?:file\/d\/))([a-zA-Z0-9_-]{25,})/;
  const matchDrive = cleaned.match(driveReg);
  if (matchDrive && matchDrive[1]) {
    const fileId = matchDrive[1];
    return `https://docs.google.com/uc?export=download&id=${fileId}`;
  }

  // 2. Dropbox
  if (cleaned.includes('dropbox.com')) {
    let dlLink = cleaned.replace('www.dropbox.com', 'dl.dropboxusercontent.com');
    if (dlLink.includes('dl=0')) {
      dlLink = dlLink.replace('dl=0', 'raw=1');
    } else if (!dlLink.includes('raw=1') && !dlLink.includes('dl=1')) {
      dlLink = dlLink + (dlLink.includes('?') ? '&raw=1' : '?raw=1');
    }
    return dlLink;
  }

  // 3. Dailymotion normalization
  if (cleaned.includes('dailymotion.com') || cleaned.includes('dai.ly')) {
    const geoMatch = cleaned.match(/geo\.dailymotion\.com\/player(?:\/[^/?#]+)?\.html\?[^#]*\bvideo=([a-zA-Z0-9]+)/i);
    if (geoMatch && geoMatch[1]) {
      return `https://geo.dailymotion.com/player.html?video=${geoMatch[1]}`;
    }
    const dmMatch = cleaned.match(/(?:dailymotion\.com\/(?:video|embed\/video)\/|dai\.ly\/)([a-zA-Z0-9]+)/i);
    if (dmMatch && dmMatch[1]) {
      return `https://geo.dailymotion.com/player.html?video=${dmMatch[1]}`;
    }
  }

  // 4. Blogger / Blogspot Video Player
  if (cleaned.includes('blogger.com') || cleaned.includes('blogspot.com') || cleaned.includes('video.g')) {
    return cleaned;
  }

  return cleaned;
};



function fromKhmerDigits(str: string): string {
  const khmerDigits = ['០', '១', '២', '៣', '៤', '៥', '៦', '៧', '៨', '៩'];
  let res = String(str || '');
  khmerDigits.forEach((kd, idx) => {
    res = res.replaceAll(kd, idx.toString());
  });
  return res;
}

function getAdminPhoneIdentifierVariants(raw?: string | null): string[] {
  const val = String(raw || '').trim().toLowerCase();
  if (!val) return [];
  const variants = new Set<string>([val]);
  if (!val.includes('@') && !/[a-z]/i.test(val)) {
    const digits = val.replace(/\D/g, '');
    if (digits.length >= 8 && digits.length <= 15) {
      variants.add(digits);
      if (digits.startsWith('855') && digits.length >= 10) {
        const localNoZero = digits.slice(3).replace(/^0+/, '');
        if (localNoZero.length >= 8) {
          variants.add(localNoZero);
          variants.add('0' + localNoZero);
          variants.add('855' + localNoZero);
          variants.add('+855' + localNoZero);
        }
      } else if (digits.startsWith('0') && digits.length >= 8 && digits.length <= 11) {
        const withoutZero = digits.slice(1);
        if (withoutZero.length >= 7) {
          variants.add(withoutZero);
          variants.add('855' + withoutZero);
          variants.add('+855' + withoutZero);
        }
      } else if (digits.length >= 8 && digits.length <= 10) {
        variants.add('0' + digits);
        variants.add('855' + digits);
        variants.add('+855' + digits);
      }
    }
  }
  return Array.from(variants);
}

const VipCountdownBadge = React.memo(({ expiresAtStr }: { expiresAtStr: string }) => {
  const [nowTime, setNowTime] = useState(() => Date.now());
  useEffect(() => {
    if (!expiresAtStr) return;
    const timer = setInterval(() => {
      setNowTime(Date.now());
    }, 1000);
    return () => clearInterval(timer);
  }, [expiresAtStr]);

  if (!expiresAtStr) return <span className="text-zinc-500 font-mono text-[10px]">N/A</span>;
  const expiresAt = new Date(expiresAtStr).getTime();
  const diffMs = expiresAt - nowTime;
  if (diffMs <= 0) {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-red-950/40 text-red-400 font-bold font-mono text-[10px] border border-red-900/50">
        <span>⌛</span> <span>ផុតកំណត់ VIP</span>
      </span>
    );
  }

  const totalSeconds = Math.floor(diffMs / 1000);
  const days = Math.floor(totalSeconds / (24 * 3600));
  const hours = Math.floor((totalSeconds % (24 * 3600)) / 3600);
  const mins = Math.floor((totalSeconds % 3600) / 60);
  const secs = totalSeconds % 60;
  const pad = (n: number) => n.toString().padStart(2, '0');

  return (
    <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-amber-500/15 text-amber-300 border border-amber-500/35 font-mono text-[11px] font-bold shadow-sm">
      <span className="animate-pulse">⏳</span>
      <span>{days > 0 ? `${days}ថ្ងៃ ` : ''}{pad(hours)}:{pad(mins)}:{pad(secs)}</span>
    </div>
  );
});

function AdminApp() {
  // 1. Shortcut Keys protection (F12, Ctrl+Shift+I, Mac Cmd+Opt+I)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.keyCode === 123 || e.key === 'F12') {
        e.preventDefault();
        return false;
      }

      if (e.ctrlKey && e.shiftKey && (e.keyCode === 73 || e.keyCode === 74 || e.keyCode === 67 || e.key === 'I' || e.key === 'J' || e.key === 'C' || e.key === 'i' || e.key === 'j' || e.key === 'c')) {
        e.preventDefault();
        return false;
      }

      if (e.metaKey && e.altKey && (e.keyCode === 73 || e.keyCode === 74 || e.keyCode === 67 || e.key === 'I' || e.key === 'J' || e.key === 'C' || e.key === 'i' || e.key === 'j' || e.key === 'c')) {
        e.preventDefault();
        return false;
      }
    };

    document.addEventListener('keydown', handleKeyDown);

    return () => {
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  // Theme & Background states inherited from the client application settings
  const [appTheme, setAppTheme] = useState<'light' | 'dark' | 'cosmic'>(() => {
    return (localStorage.getItem('chakrapp_theme') as 'light' | 'dark' | 'cosmic') || 'dark';
  });
  const [activeBg] = useState<string>(() => {
    return localStorage.getItem('chakrapp_bg') || 'crystal';
  });

  // Authentication State
  const [adminUser, setAdminUser] = useState<{ email: string; name: string; picture: string } | null>(null);
  const [loadingAuth, setLoadingAuth] = useState(true);
  const [loginUsername, setLoginUsername] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [authError, setAuthError] = useState('');

  // Tab & Operational State
  const [activeTab, setActiveTab] = useState<'movie' | 'series' | 'anime' | 'donghua' | 'recap' | 'ai' | 'content' | 'subscribers' | 'receipts' | 'settings'>(() => {
    try {
      const saved = localStorage.getItem('chakrapub_admin_active_tab') as any;
      if (saved && ['series', 'recap', 'ai', 'subscribers', 'receipts', 'settings'].includes(saved)) {
        return saved;
      }
    } catch (_) {}
    return 'ai';
  });
  const [seriesList, setSeriesList] = useState<Series[]>(() => {
    try {
      const cached = localStorage.getItem('chakrapp_cached_series');
      if (cached) {
        const parsed = JSON.parse(cached);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
      const backup = localStorage.getItem('chakrapp_master_series_backup');
      if (backup) {
        const parsed = JSON.parse(backup);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch (e) {}
    return [];
  });
  const [subscribersList, setSubscribersList] = useState<any[]>(() => {
    try {
      const cached = localStorage.getItem('chakrapp_admin_cached_subscribers');
      if (cached) {
        const parsed = JSON.parse(cached);
        if (Array.isArray(parsed) && parsed.length > 0) return sortVipSubscribersNewestFirst(parsed);
      }
    } catch (_) {}
    return [];
  });
  const [loadingData, setLoadingData] = useState(false);
  const [actionSuccessMsg, setActionSuccessMsg] = useState('');
  const [actionErrorMsg, setActionErrorMsg] = useState('');

  const handleSelectMediaTab = (tab: DomainTab) => {
    setActiveTab(tab);
    try {
      localStorage.setItem('chakrapub_admin_active_tab', tab);
    } catch (_) {}
    setSelectedManageSeries(null);
    setAdminAlphabetChar('');
    setAdminListSearchQuery('');
    const domainCats = DOMAIN_CATEGORIES[tab] || DOMAIN_CATEGORIES.series;
    setSelectedListCat(domainCats[0] || 'ទាំងអស់');
    const firstCat = domainCats.find(c => c !== 'ទាំងអស់' && c !== 'All' && c !== 'កំពុងពេញនិយម') || domainCats[0];
    setNewSeriesCat(firstCat);
    setEpUploadSectionFilter('all');
    setEpUploadSearchQuery('');
    const domainSeries = seriesList.filter(s => getSeriesDomain(s) === tab && (!hideEndedSeries || !s.isEnded));
    if (domainSeries.length > 0) {
      const firstS = domainSeries[0];
      setSelectedSeriesId(firstS.id);
      setNewEpSeasonNumber(firstS.seasonNumber ?? 0);
      const currentEps = (firstS.episodes || []).length;
      setNewEpTitle(`ភាគ ${toKhmerNum(currentEps + 1)}`);
    } else {
      setSelectedSeriesId('');
    }
  };

  // States for verification tab (Wife/Admin)
  const [usersList, setUsersList] = useState<any[]>(() => {
    try {
      const cached = localStorage.getItem('chakrapp_admin_cached_users');
      if (cached) {
        const parsed = JSON.parse(cached);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch (_) {}
    return [];
  });
  const [userSearchQuery, setUserSearchQuery] = useState('');
  const [userTypeFilter, setUserTypeFilter] = useState<'all' | 'vip' | 'vip30' | 'vip180' | 'vip360' | 'normal'>('all');
  const [vipSubTierFilter, setVipSubTierFilter] = useState<'all' | 30 | 180 | 360>('all');
  const USERS_PER_PAGE = 100;
  const [currentUsersPage, setCurrentUsersPage] = useState<number>(1);

  useEffect(() => {
    setCurrentUsersPage(1);
  }, [userSearchQuery, userTypeFilter]);

  useEffect(() => {
    try {
      localStorage.setItem('chakrapub_admin_active_tab', activeTab);
    } catch (_) {}
  }, [activeTab]);

  useEffect(() => {
    try {
      if (subscribersList.length > 0) {
        localStorage.setItem('chakrapp_admin_cached_subscribers', JSON.stringify(subscribersList));
      }
    } catch (_) {}
  }, [subscribersList]);

  useEffect(() => {
    try {
      if (usersList.length > 0) {
        localStorage.setItem('chakrapp_admin_cached_users', JSON.stringify(usersList));
      }
    } catch (_) {}
  }, [usersList]);

  // Admin Credentials Configuration Tab States
  const [newUsername, setNewUsername] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [customAppUrl, setCustomAppUrl] = useState('');
  const [abaPaymentLink, setAbaPaymentLink] = useState('https://link.payway.com.kh/ABAPAYAO565157n');
  const [abaPaymentLink6Months, setAbaPaymentLink6Months] = useState('https://link.payway.com.kh/ABAPAYtn565083i');
  const [abaPaymentLink12Months, setAbaPaymentLink12Months] = useState('https://link.payway.com.kh/ABAPAYVm5650844');
  const [updatingSettings, setUpdatingSettings] = useState(false);
  const [updatingAbaLink, setUpdatingAbaLink] = useState(false);
  const [telegramStatus, setTelegramStatus] = useState<any>(null);
  const [syncingTelegram, setSyncingTelegram] = useState(false);
  const [googleSimulated, setGoogleSimulated] = useState(false);
  const [simulatedGmail, setSimulatedGmail] = useState('');
  const [simulatedName, setSimulatedName] = useState('');

  // PayWay 6-Digit PIN Protection States
  const [paywayUnlocked, setPaywayUnlocked] = useState(false);
  const [showPaywayPinModal, setShowPaywayPinModal] = useState(false);
  const [paywayPinInput, setPaywayPinInput] = useState('');
  const [paywayPinError, setPaywayPinError] = useState('');
  const [paywayPinVerifying, setPaywayPinVerifying] = useState(false);
  const [paywayPinAttemptsLeft, setPaywayPinAttemptsLeft] = useState<number | null>(null);
  const [paywayPinIsLocked, setPaywayPinIsLocked] = useState(false);

  // PayWay PIN Change States
  const [showChangePinForm, setShowChangePinForm] = useState(false);
  const [currentPinInput, setCurrentPinInput] = useState('');
  const [newPinInput, setNewPinInput] = useState('');
  const [confirmNewPinInput, setConfirmNewPinInput] = useState('');
  const [changingPin, setChangingPin] = useState(false);
  const [changePinMsg, setChangePinMsg] = useState('');
  const [changePinErr, setChangePinErr] = useState('');

  // Form Adding Series States
  const [newSeriesTitle, setNewSeriesTitle] = useState('');
  const [newSeriesCoverUrl, setNewSeriesCoverUrl] = useState('');
  const [newSeriesDesc, setNewSeriesDesc] = useState('');
  const [newSeriesCat, setNewSeriesCat] = useState(() => {
    return (activeTab === 'series' || activeTab === 'content') ? 'Donghua 3D' : 'វាយប្រហារ';
  });
  const [newSeriesSubGenre, setNewSeriesSubGenre] = useState<string>('វាយប្រហារ');
  const [newSeriesSubGenres, setNewSeriesSubGenres] = useState<string[]>(['វាយប្រហារ']);
  const [newSeriesQuality, setNewSeriesQuality] = useState(() => {
    try {
      return localStorage.getItem('chakrapp_admin_pref_quality') || '1080p';
    } catch (_) {
      return '1080p';
    }
  });
  const [newSeriesVipStartEpisode, setNewSeriesVipStartEpisode] = useState<number>(() => {
    try {
      const saved = localStorage.getItem('chakrapp_admin_pref_vip_start');
      return saved !== null ? Number(saved) : 3;
    } catch (_) {
      return 3;
    }
  });
  const [newSeriesIsTrending, setNewSeriesIsTrending] = useState(false);
  const [newSeriesHideQualityBadge, setNewSeriesHideQualityBadge] = useState(() => {
    try {
      return localStorage.getItem('chakrapp_admin_pref_hide_quality') === 'true';
    } catch (_) {
      return false;
    }
  });
  const [newSeriesTotalSeasons, setNewSeriesTotalSeasons] = useState<number | ''>('');
  const [newSeriesSeasonNumber, setNewSeriesSeasonNumber] = useState<number | string>(0);
  const [newSeriesIsEnded, setNewSeriesIsEnded] = useState<boolean>(false);
  const [newSeriesEpisodeLayout, setNewSeriesEpisodeLayout] = useState<'playlist' | 'grid' | 'none'>(() => {
    try {
      const saved = localStorage.getItem('chakrapp_admin_pref_ep_layout');
      if (saved === 'playlist' || saved === 'grid' || saved === 'none') return saved;
    } catch (_) {}
    return 'playlist';
  });
  const [hideEndedSeries, setHideEndedSeries] = useState<boolean>(true);

  // Persist Admin Form A default preferences so settings do not jump back to default
  useEffect(() => {
    try {
      localStorage.setItem('chakrapp_admin_pref_quality', newSeriesQuality);
      localStorage.setItem('chakrapp_admin_pref_vip_start', String(newSeriesVipStartEpisode));
      localStorage.setItem('chakrapp_admin_pref_hide_quality', String(newSeriesHideQualityBadge));
      localStorage.setItem('chakrapp_admin_pref_ep_layout', newSeriesEpisodeLayout);
    } catch (_) {}
  }, [newSeriesQuality, newSeriesVipStartEpisode, newSeriesHideQualityBadge, newSeriesEpisodeLayout]);

  // Ensure newSeriesCat is always valid for the current domain tab (preventing 'Donghua 3D' in 'ai' tab)
  useEffect(() => {
    if (['series', 'movie', 'anime', 'donghua', 'recap', 'ai', 'content'].includes(activeTab)) {
      const currentDomain = (activeTab === 'content' ? 'series' : activeTab) as DomainTab;
      const validCats = (DOMAIN_CATEGORIES[currentDomain] || DOMAIN_CATEGORIES.series).filter(
        c => c !== 'ទាំងអស់' && c !== 'All' && c !== 'កំពុងពេញនិយម'
      );
      if (validCats.length > 0 && !validCats.includes(newSeriesCat)) {
        setNewSeriesCat(validCats[0]);
      }
      setSelectedListCat('ទាំងអស់');
      setSelectedListSubGenre('ទាំងអស់');
    }
  }, [activeTab]);
  const [addingSeries, setAddingSeries] = useState(false);
  const [selectedListCat, setSelectedListCat] = useState('ទាំងអស់');
  const [selectedListSubGenre, setSelectedListSubGenre] = useState('ទាំងអស់');
  const [adminListSearchQuery, setAdminListSearchQuery] = useState('');
  const [adminSortMode, setAdminSortMode] = useState<CatalogSortMode>('best');
  const [adminAlphabetChar, setAdminAlphabetChar] = useState<string>('');
  const [uploadingCover, setUploadingCover] = useState(false);

  const handleCoverFileUpload = async (e: React.ChangeEvent<HTMLInputElement>, targetMode: 'new' | 'edit') => {
    const file = e.target.files?.[0];
    if (!file) return;

    const formData = new FormData();
    formData.append('cover', file);

    setUploadingCover(true);
    try {
      const res = await fetch(`/api/admin/upload-cover?userEmail=${encodeURIComponent(adminUser?.email || '')}`, {
        method: 'POST',
        headers: {
          'x-admin-token': localStorage.getItem('adminToken') || ''
        },
        body: formData,
      });
      const data = await res.json();
      if (res.ok && data.coverUrl) {
        if (targetMode === 'new') {
          setNewSeriesCoverUrl(data.coverUrl);
        } else {
          setEditSeriesCoverUrl(data.coverUrl);
        }
      } else {
        alert(data.error || 'ការផ្ទុកឡើងរូបភាពបរាជ័យ');
      }
    } catch (err) {
      alert('មានបញ្ហាក្នុងការតភ្ជាប់ ឬ Upload រូបភាព');
    } finally {
      setUploadingCover(false);
    }
  };

  // Form Adding Episode States (Server 1 + Server 2)
  const [selectedSeriesId, setSelectedSeriesId] = useState('');
  const [newEpNumber, setNewEpNumber] = useState<number | string>(1);
  const [newEpTitle, setNewEpTitle] = useState('');
  const [newEpVideoUrl, setNewEpVideoUrl] = useState(''); // Server 1 (Khmer / Main)
  const [newEpVideoUrlEn, setNewEpVideoUrlEn] = useState(''); // Server 2 (English / Backup)
  const [newEpDuration, setNewEpDuration] = useState('00:00');
  const [newEpSeasonNumber, setNewEpSeasonNumber] = useState<number | string>(0);
  const [addingEp, setAddingEp] = useState(false);
  const [targetUploadServer, setTargetUploadServer] = useState<'server1' | 'server2'>('server1');
  const targetUploadServerRef = useRef<'server1' | 'server2'>('server1');
  const [activeEpisodeServerTab, setActiveEpisodeServerTab] = useState<'server1' | 'server2'>('server1');

  // Form B (ផ្ទាំងបង្ហោះភាគ) Domain / Section & Search Filters
  const [epUploadSectionFilter, setEpUploadSectionFilter] = useState<string>('all');
  const [epUploadSearchQuery, setEpUploadSearchQuery] = useState<string>('');

  // Direct Large Episode Video File Upload States
  const [uploadProgress, setUploadProgress] = useState(0);
  const [uploadingFile, setUploadingFile] = useState(false);
  const [uploadSpeed, setUploadSpeed] = useState('0 KB/s');
  const [uploadRemainingTime, setUploadRemainingTime] = useState('');
  const [uploadIsPaused, setUploadIsPaused] = useState(false);
  const [uploadHasFailed, setUploadHasFailed] = useState(false);
  const [currentUploadFile, setCurrentUploadFile] = useState<File | null>(null);
  
  const fileInputRef = useRef<HTMLInputElement>(null);
  const fileInputServer2Ref = useRef<HTMLInputElement>(null);
  const editFileInputRef = useRef<HTMLInputElement>(null);
  const editFileInputServer2Ref = useRef<HTMLInputElement>(null);
  const videoUrlInputRef = useRef<HTMLInputElement>(null);
  const videoUrlEnInputRef = useRef<HTMLInputElement>(null);
  const editVideoUrlInputRef = useRef<HTMLInputElement>(null);
  const editVideoUrlEnInputRef = useRef<HTMLInputElement>(null);

  const activeXHRsRef = useRef<XMLHttpRequest[]>([]);
  const uploadPausedRef = useRef<boolean>(false);
  const loadedBytesMapRef = useRef<{ [key: number]: number }>({});
  const uploadSessionIdRef = useRef<string>('');

  // Form Manual Subscriber Activation States
  const [manualUserId, setManualUserId] = useState('');
  const [manualUsername, setManualUsername] = useState('');
  const [manualPhone, setManualPhone] = useState('');
  const [manualDays, setManualDays] = useState(30);
  const [activatingSub, setActivatingSub] = useState(false);
  const [deletingVip, setDeletingVip] = useState(false);
  const [vipDeleteConfirmOpen, setVipDeleteConfirmOpen] = useState(false);
  const [vipDeleteUserId, setVipDeleteUserId] = useState('');
  const [vipDeleteUsername, setVipDeleteUsername] = useState('');

  const renderVipCountdown = (expiresAtStr: string) => {
    return <VipCountdownBadge expiresAtStr={expiresAtStr} />;
  };

  const getSubscriberTierDays = (sub: any): 30 | 180 | 360 => {
    if (!sub) return 30;
    const explicitDays = Number(sub.days || 0);
    if (explicitDays >= 300) return 360;
    if (explicitDays >= 150) return 180;
    if (explicitDays > 0 && explicitDays <= 90) return 30;

    const tx = String(sub.transactionCode || '').toUpperCase();
    if (tx.includes('360D') || tx.includes('365D')) return 360;
    if (tx.includes('180D')) return 180;
    if (tx.includes('30D')) return 30;

    const expMs = sub.expiresAt ? new Date(sub.expiresAt).getTime() : 0;
    const startMs = sub.subscribedAt ? new Date(sub.subscribedAt).getTime() : Date.now();
    if (expMs > 0) {
      const spanDays = Math.round((expMs - startMs) / (24 * 3600 * 1000));
      if (spanDays >= 250) return 360;
      if (spanDays >= 100) return 180;
      const remDays = Math.ceil((expMs - Date.now()) / (24 * 3600 * 1000));
      if (remDays >= 250) return 360;
      if (remDays >= 100) return 180;
    }
    return 30;
  };

  const renderVipTierBadge = (sub: any) => {
    const tierDays = getSubscriberTierDays(sub);
    if (tierDays === 360) {
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-500/15 text-emerald-300 border border-emerald-500/40 text-[10px] font-black font-sans whitespace-nowrap">
          <span>🏆 ៣៦០ ថ្ងៃ</span>
          <span className="text-emerald-400/80 font-mono">(12 ខែ)</span>
        </span>
      );
    }
    if (tierDays === 180) {
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-cyan-500/15 text-cyan-300 border border-cyan-500/40 text-[10px] font-black font-sans whitespace-nowrap">
          <span>💎 ១៨០ ថ្ងៃ</span>
          <span className="text-cyan-400/80 font-mono">(6 ខែ)</span>
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-500/15 text-amber-300 border border-amber-500/40 text-[10px] font-black font-sans whitespace-nowrap">
        <span>⚡ ៣០ ថ្ងៃ</span>
        <span className="text-amber-400/80 font-mono">(1 ខែ)</span>
      </span>
    );
  };

  const formatVipPurchaseDateTime = (sub: any) => {
    const ts = getVipPurchaseTimestampMs(sub);
    if (!ts) return 'N/A';
    const d = new Date(ts);
    const dateStr = d.toLocaleDateString('km-KH');
    const timeStr = d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
    return `${dateStr} • ${timeStr}`;
  };

  // Memoized O(1) lookup map indexing all subscriber identifiers (email, userId, chakraId, and Cambodian phone variants)
  const subscriberLookupMap = useMemo(() => {
    const map = new Map<string, any>();
    const addKey = (rawKey: string | undefined | null, sub: any) => {
      for (const variant of getAdminPhoneIdentifierVariants(rawKey)) {
        if (!variant || /^\d{1,7}$/.test(variant)) continue;
        const existing = map.get(variant);
        if (!existing) {
          map.set(variant, sub);
        } else {
          const existingExp = existing.expiresAt ? new Date(existing.expiresAt).getTime() || 0 : 0;
          const incomingExp = sub.expiresAt ? new Date(sub.expiresAt).getTime() || 0 : 0;
          if (incomingExp >= existingExp) {
            map.set(variant, sub);
          }
        }
      }
    };
    for (const s of subscribersList) {
      if (!s) continue;
      addKey(s.userId, s);
      addKey(s.phone, s);
      addKey(s.email, s);
      addKey(s.chakraId, s);
    }
    return map;
  }, [subscribersList]);

  const findMatchedSubscriberForUser = (u: any) => {
    if (!u) return undefined;
    const candidates = [
      ...getAdminPhoneIdentifierVariants(u.email),
      ...getAdminPhoneIdentifierVariants(u.phone),
      ...getAdminPhoneIdentifierVariants(u.chakraId),
      ...getAdminPhoneIdentifierVariants(u.id || u._id)
    ];
    let bestMatch: any = undefined;
    for (const key of candidates) {
      if (!key || /^\d{1,7}$/.test(key)) continue;
      const sub = subscriberLookupMap.get(key);
      if (sub) {
        if (!bestMatch) {
          bestMatch = sub;
        } else {
          const curExp = bestMatch.expiresAt ? new Date(bestMatch.expiresAt).getTime() || 0 : 0;
          const subExp = sub.expiresAt ? new Date(sub.expiresAt).getTime() || 0 : 0;
          if (subExp > curExp) bestMatch = sub;
        }
      }
    }
    return bestMatch;
  };

  // Precomputed memoized user counts and ordered users list so scrolling never lags
  const { vipUsersCount, normalUsersCount, orderedRegisteredUsers } = useMemo(() => {
    const nowMs = Date.now();
    let vCount = 0;
    let nCount = 0;
    const query = userSearchQuery.trim().toLowerCase();
    const filtered: any[] = [];

    for (const u of usersList) {
      const matchedSub = findMatchedSubscriberForUser(u);
      const expMs = matchedSub?.expiresAt ? new Date(matchedSub.expiresAt).getTime() : 0;
      const isVip = Boolean(matchedSub && expMs > nowMs && matchedSub.status !== 'expired');
      if (isVip) vCount++;
      else nCount++;

      if (query) {
        const name = (u.name || '').toLowerCase();
        const email = (u.email || '').toLowerCase();
        const phone = (u.phone || '').toLowerCase();
        const id = (u.chakraId || '').toLowerCase();
        if (!name.includes(query) && !email.includes(query) && !phone.includes(query) && !id.includes(query)) {
          continue;
        }
      }

      const subTier = matchedSub ? getSubscriberTierDays(matchedSub) : null;
      if (userTypeFilter === 'vip' && !isVip) continue;
      if (userTypeFilter === 'vip30' && !(isVip && subTier === 30)) continue;
      if (userTypeFilter === 'vip180' && !(isVip && subTier === 180)) continue;
      if (userTypeFilter === 'vip360' && !(isVip && subTier === 360)) continue;
      if (userTypeFilter === 'normal' && isVip) continue;

      filtered.push(u);
    }

    // On 'all' and 'normal' tabs, sort all registered accounts chronologically (newest signup first)
    // so Page 1 genuinely displays all accounts instead of showing only VIPs; keep VIP-newest-first on VIP filter tabs.
    const sortByCreatedDesc = (list: any[]) =>
      [...list].sort((a, b) => {
        const createdA = a?.createdAt ? new Date(a.createdAt).getTime() || 0 : 0;
        const createdB = b?.createdAt ? new Date(b.createdAt).getTime() || 0 : 0;
        return createdB - createdA;
      });

    const ordered =
      userTypeFilter === 'all' || userTypeFilter === 'normal'
        ? sortByCreatedDesc(filtered)
        : sortUsersWithVipNewestFirst(filtered, findMatchedSubscriberForUser);

    return {
      vipUsersCount: vCount,
      normalUsersCount: nCount,
      orderedRegisteredUsers: ordered
    };
  }, [usersList, subscriberLookupMap, userSearchQuery, userTypeFilter]);

  // Chunk Upload dynamic configuration (new episode creation vs edit existing episode)
  const [uploadTargetMode, setUploadTargetMode] = useState<'new_episode' | 'edit_episode'>('new_episode');

  // Form B (ផ្ទាំងបង្ហោះភាគ) Filtered Series Memo — strictly separated by the active section (6 Main Sections)
  const formBFilteredSeries = useMemo(() => {
    const currentDomain: DomainTab = (activeTab === 'content' ? 'series' : activeTab) as DomainTab;
    return seriesList.filter((s) => {
      if (hideEndedSeries && s.isEnded) return false;
      // Never mix series across sections: strictly keep only series in the active section
      if (getSeriesDomain(s) !== currentDomain) return false;
      // Optional sub-category filter within the active section
      if (epUploadSectionFilter !== 'all' && epUploadSectionFilter !== 'ទាំងអស់') {
        if ((s.category || '').trim() !== epUploadSectionFilter) return false;
      }
      if (epUploadSearchQuery.trim()) {
        const q = epUploadSearchQuery.trim().toLowerCase();
        const matchTitle = (s.title || '').toLowerCase().includes(q);
        const matchCat = (s.category || '').toLowerCase().includes(q);
        if (!matchTitle && !matchCat) return false;
      }
      return true;
    });
  }, [seriesList, activeTab, hideEndedSeries, epUploadSectionFilter, epUploadSearchQuery]);

  // Ensure selectedSeriesId always belongs strictly to the current active section
  useEffect(() => {
    if (activeTab === 'subscribers' || activeTab === 'receipts' || activeTab === 'settings') return;
    const currentDomain: DomainTab = (activeTab === 'content' ? 'series' : activeTab) as DomainTab;
    const currentSelected = seriesList.find(s => s.id === selectedSeriesId);
    if (!currentSelected || getSeriesDomain(currentSelected) !== currentDomain) {
      const domainSeries = seriesList.filter(s => getSeriesDomain(s) === currentDomain && (!hideEndedSeries || !s.isEnded));
      if (domainSeries.length > 0) {
        const firstS = domainSeries[0];
        setSelectedSeriesId(firstS.id);
        setNewEpSeasonNumber(getRawSeasonString(firstS) || 0);
        const nextEp = getNextEpisodeNumberForSeries(firstS);
        setNewEpNumber(nextEp);
        setNewEpTitle(`ភាគ ${toKhmerNum(nextEp)}`);
      } else {
        setSelectedSeriesId('');
      }
    }
  }, [activeTab, seriesList, hideEndedSeries, selectedSeriesId]);

  // Series Editing States (កែប្រែរឿង)
  const [editingSeries, setEditingSeries] = useState<Series | null>(null);
  const [editSeriesDomain, setEditSeriesDomain] = useState<DomainTab>('series');
  const [editSeriesTitle, setEditSeriesTitle] = useState('');
  const [editSeriesCoverUrl, setEditSeriesCoverUrl] = useState('');
  const [editSeriesDesc, setEditSeriesDesc] = useState('');
  const [editSeriesCat, setEditSeriesCat] = useState('Donghua 3D');
  const [editSeriesSubGenre, setEditSeriesSubGenre] = useState<string>('វាយប្រហារ');
  const [editSeriesSubGenres, setEditSeriesSubGenres] = useState<string[]>(['វាយប្រហារ']);
  const [editSeriesQuality, setEditSeriesQuality] = useState('1080p');
  const [editVipEpisodes, setEditVipEpisodes] = useState<number[]>([]);
  const [editSeriesVipStartEpisode, setEditSeriesVipStartEpisode] = useState<number>(3);
  const [editSeriesIsTrending, setEditSeriesIsTrending] = useState(false);
  const [editSeriesHideQualityBadge, setEditSeriesHideQualityBadge] = useState(false);
  const [editSeriesTotalSeasons, setEditSeriesTotalSeasons] = useState<number | ''>('');
  const [editSeriesSeasonNumber, setEditSeriesSeasonNumber] = useState<number | string>(0);
  const [editSeriesIsEnded, setEditSeriesIsEnded] = useState<boolean>(false);
  const [editSeriesEpisodeLayout, setEditSeriesEpisodeLayout] = useState<'playlist' | 'grid' | 'none'>('playlist');
  const [savingSeries, setSavingSeries] = useState(false);

  // Episode Editing States (កែប្រែភាគ)
  const [editingEpisode, setEditingEpisode] = useState<{ seriesId: string; episodeNumber: number; title: string; videoUrl: string; serverKhmerUrl?: string; serverEnglishUrl?: string; videoUrlEn?: string; duration: string; seasonNumber?: number | string } | null>(null);
  const [editEpNumber, setEditEpNumber] = useState<number | string>(1);
  const [editEpTitle, setEditEpTitle] = useState('');
  const [editEpVideoUrl, setEditEpVideoUrl] = useState(''); // Server 1
  const [editEpVideoUrlEn, setEditEpVideoUrlEn] = useState(''); // Server 2
  const [editEpDuration, setEditEpDuration] = useState('');
  const [editEpSeasonNumber, setEditEpSeasonNumber] = useState<number | string>(0);
  const [editActiveServerTab, setEditActiveServerTab] = useState<'server1' | 'server2'>('server1');
  const [savingEpisode, setSavingEpisode] = useState(false);

  // Custom Confirmation Dialog States
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [deleteTargetType, setDeleteTargetType] = useState<'series' | 'episode' | null>(null);
  const [deleteSeriesId, setDeleteSeriesId] = useState('');
  const [deleteSeriesTitle, setDeleteSeriesTitle] = useState('');
  const [deleteEpisodeNum, setDeleteEpisodeNum] = useState<number | null>(null);
  const [deleteEpisodeTitle, setDeleteEpisodeTitle] = useState('');

  // Expanded Episodes track for managing details
  const [showSeriesList, setShowSeriesList] = useState(true);
  const [selectedManageSeries, setSelectedManageSeries] = useState<any | null>(null);

  // Auto sync selectedManageSeries with seriesList updates (adding/editing/deleting episodes)
  useEffect(() => {
    if (selectedManageSeries) {
      const latestSeries = seriesList.find((s: any) => s.id === selectedManageSeries.id);
      if (latestSeries) {
        setSelectedManageSeries(latestSeries);
      } else {
        setSelectedManageSeries(null);
      }
    }
  }, [seriesList]);

  // Mount logic: Read admin session
  useEffect(() => {
    checkActiveSession();
  }, []);

  // Listen to Google OAuth popup callback event messages across multiple channels
  useEffect(() => {
    const handleLoginPayload = (data: any) => {
      if (!data) return;
      if (data.type === 'GOOGLE_AUTH_SUCCESS' && data.user) {
        const u = data.user;
        if (u.adminToken) {
          const adminObj = {
            email: u.email,
            name: u.name,
            picture: u.picture,
            adminToken: u.adminToken
          };
          setAdminUser(adminObj);
          localStorage.setItem('chakrapp_admin_user', JSON.stringify(adminObj));
          setGoogleSimulated(false);
        } else {
          setAuthError('គណនី Google នេះមិនមានសិទ្ធិជា Admin ឡើយ!');
        }
      } else if (data.type === 'GOOGLE_AUTH_ERROR' && data.error) {
        setAuthError(data.error);
      }
    };

    // 1. Window message listener
    const handleOAuthMessage = (e: MessageEvent) => {
      if (e.data && (e.data.type === 'GOOGLE_AUTH_SUCCESS' || e.data.type === 'GOOGLE_AUTH_ERROR')) {
        handleLoginPayload(e.data);
      }
    };
    window.addEventListener('message', handleOAuthMessage);

    // 2. BroadcastChannel listener
    let bc: BroadcastChannel | null = null;
    try {
      bc = new BroadcastChannel('chakrapp_oauth_channel');
      bc.onmessage = (e) => handleLoginPayload(e.data);
    } catch (e) {}

    // 3. Storage event listener (fallback for popup without opener link)
    const handleStorageEvent = (e: StorageEvent) => {
      if (e.key === 'chakrapp_oauth_event' && e.newValue) {
        try {
          const parsed = JSON.parse(e.newValue);
          handleLoginPayload(parsed);
          localStorage.removeItem('chakrapp_oauth_event');
        } catch (err) {}
      }
    };
    window.addEventListener('storage', handleStorageEvent);

    return () => {
      window.removeEventListener('message', handleOAuthMessage);
      window.removeEventListener('storage', handleStorageEvent);
      if (bc) bc.close();
    };
  }, []);

  // Intercept direct Google OAuth token from URL hash fragment (Implicit Flow redirect)
  useEffect(() => {
    const handleGoogleHashFragment = async () => {
      const hash = window.location.hash;
      const search = window.location.search;
      if (!hash && !search) return;

      const hashParams = new URLSearchParams(hash.substring(1)); // strip '#'
      const searchParams = new URLSearchParams(search);
      const accessToken = hashParams.get('access_token');
      const oauthError = hashParams.get('error') || searchParams.get('error');

      const isPopup = hashParams.get('state') === 'popup' || 
                      searchParams.get('state') === 'popup' ||
                      window.name === 'google_auth_popup' || 
                      !!window.opener || 
                      window.location.search.includes('is_popup=1');

      const notifyParentAndClose = (data: { type: string; user?: any; error?: string }) => {
        // BroadcastChannel
        try {
          const bc = new BroadcastChannel('chakrapp_oauth_channel');
          bc.postMessage(data);
          bc.close();
        } catch (e) {}

        // window.opener postMessage
        if (window.opener) {
          try {
            window.opener.postMessage(data, '*');
          } catch (e) {}
        }

        // localStorage event
        try {
          localStorage.setItem('chakrapp_oauth_event', JSON.stringify({ ...data, _ts: Date.now() }));
        } catch (e) {}

        // Close popup window immediately
        window.close();
      };

      const isOpenerPopup = !!(window.opener && window.opener !== window);

      if (oauthError) {
        const errorMsg = oauthError === 'redirect_uri_mismatch'
          ? 'សូមពិនិត្យ Google Client ID ៖ Domain របស់វេបសាយមិនទាន់ត្រូវបានបញ្ចូលក្នុង Redirect URIs នៃ Google Cloud Console ឡើយ!'
          : `ការភ្ជាប់ Google OAuth បរាជ័យ (${oauthError})`;
        setAuthError(errorMsg);
        if (isOpenerPopup) {
          try {
            window.opener.postMessage({ type: 'GOOGLE_AUTH_ERROR', error: errorMsg }, '*');
          } catch (_) {}
          try {
            const bc = new BroadcastChannel('chakrapp_oauth_channel');
            bc.postMessage({ type: 'GOOGLE_AUTH_ERROR', error: errorMsg });
            setTimeout(() => bc.close(), 200);
          } catch (_) {}
          window.close();
          setTimeout(() => {
            if (!window.closed) window.location.replace('/admin');
          }, 400);
        }
        return;
      }

      if (accessToken) {
        try {
          window.history.replaceState({}, document.title, window.location.pathname);
        } catch (_) {}

        try {
          // Primary: Call backend proxy to verify token and fetch Google profile (bypasses browser adblock / CORS issues)
          let finalUser: any = null;
          try {
            const verifyRes = await fetch('/api/auth/verify-google-token', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ accessToken })
            });
            if (verifyRes.ok) {
              const verifyData = await verifyRes.json();
              if (verifyData && verifyData.success) {
                finalUser = verifyData;
              }
            }
          } catch (e) {
            console.warn('[admin.tsx] Backend verify-google-token failed, falling back to direct googleapis fetch:', e);
          }

          // Fallback: Fetch directly from googleapis if backend route unavailable
          if (!finalUser) {
            let response = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
              headers: { Authorization: `Bearer ${accessToken}` }
            });
            if (!response.ok) {
              response = await fetch('https://www.googleapis.com/userinfo/v2/me', {
                headers: { Authorization: `Bearer ${accessToken}` }
              });
            }
            if (response.ok) {
              const googleProfile = await response.json();
              const email = (googleProfile.email || '').toLowerCase().trim();
              const name = googleProfile.name || googleProfile.given_name || (email ? email.split('@')[0] : 'Google Admin');
              const picture = googleProfile.picture || `https://api.dicebear.com/7.x/identicon/svg?seed=${encodeURIComponent(email || 'google')}`;

              if (email) {
                let adminToken: string | undefined = (email === 'ppor68566@gmail.com' || email === 'ppor3119@gmail.com') ? 'admin_token_ppor68566' : undefined;
                try {
                  const res = await fetch('/api/auth/google-direct', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ email, name })
                  });
                  if (res.ok) {
                    const data = await res.json();
                    if (data && data.adminToken) adminToken = data.adminToken;
                  }
                } catch (e) {}
                finalUser = { email, name, picture, adminToken };
              }
            }
          }

          if (finalUser && finalUser.email) {
            if (finalUser.adminToken) {
              setAdminUser(finalUser);
              localStorage.setItem('chakrapp_admin_user', JSON.stringify(finalUser));
              setGoogleSimulated(false);
              setAuthError('');

              const authPayload = { type: 'GOOGLE_AUTH_SUCCESS', user: finalUser };
              try {
                const bc = new BroadcastChannel('chakrapp_oauth_channel');
                bc.postMessage(authPayload);
                setTimeout(() => bc.close(), 300);
              } catch (_) {}
              try {
                localStorage.setItem('chakrapp_oauth_event', JSON.stringify({ ...authPayload, _ts: Date.now() }));
              } catch (_) {}

              if (isOpenerPopup) {
                try {
                  window.opener.postMessage(authPayload, '*');
                } catch (_) {}
                window.close();
                setTimeout(() => {
                  if (!window.closed) window.location.replace('/admin');
                }, 400);
              }
            } else {
              setAuthError('គណនី Google នេះមិនមានសិទ្ធិជា Admin ឡើយ!');
              if (isOpenerPopup) {
                try {
                  window.opener.postMessage({ type: 'GOOGLE_AUTH_ERROR', error: 'គណនី Google នេះមិនមានសិទ្ធិជា Admin ឡើយ!' }, '*');
                } catch (_) {}
                window.close();
                setTimeout(() => {
                  if (!window.closed) window.location.replace('/admin');
                }, 400);
              }
            }
          } else {
            const errorMsg = 'មិនអាចទាញយកព័ត៌មានគណនី Google បានទេ! Access Token អាចនឹងហួសកំណត់។';
            setAuthError(errorMsg);
            if (isOpenerPopup) {
              try {
                window.opener.postMessage({ type: 'GOOGLE_AUTH_ERROR', error: errorMsg }, '*');
              } catch (_) {}
              window.close();
              setTimeout(() => {
                if (!window.closed) window.location.replace('/admin');
              }, 400);
            }
          }
        } catch (err) {
          console.error('Failed to parse Google login token:', err);
          const errorMsg = 'ការទាញយកគណនី Google បរាជ័យ! សូមពិនិត្យការភ្ជាប់អ៊ីនធឺណិត។';
          setAuthError(errorMsg);
          if (isOpenerPopup) {
            try {
              window.opener.postMessage({ type: 'GOOGLE_AUTH_ERROR', error: errorMsg }, '*');
            } catch (_) {}
            window.close();
            setTimeout(() => {
              if (!window.closed) window.location.replace('/admin');
            }, 400);
          }
        }
      }
    };

    handleGoogleHashFragment();
  }, []);

  const handleGoogleSignIn = () => {
    setAuthError('');
    
    // Get client ID from environment or use fallback client ID
    const clientId = (import.meta as any).env.VITE_GOOGLE_CLIENT_ID || "291879977344-ufcj65s2jc046boq1hkg6c80lusvs8jb.apps.googleusercontent.com";
    
    // Auto detect current website origin as redirect URI
    const redirectUri = window.location.origin.replace(/\/+$/, '');

    const isMobile = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent) || 
                     window.innerWidth < 768;

    if (isMobile) {
      const googleAuthUrl = `https://accounts.google.com/o/oauth2/v2/auth?client_id=${clientId}&redirect_uri=${encodeURIComponent(redirectUri)}&response_type=token&scope=email%20profile&prompt=select_account&state=mobile`;
      window.location.href = googleAuthUrl;
      return;
    }

    const width = 500;
    const height = 650;
    const left = Math.max(0, Math.round((window.screen.width - width) / 2));
    const top = Math.max(0, Math.round((window.screen.height - height) / 2));

    const googleAuthUrl = `https://accounts.google.com/o/oauth2/v2/auth?client_id=${clientId}&redirect_uri=${encodeURIComponent(redirectUri)}&response_type=token&scope=email%20profile&prompt=select_account&state=popup`;
    const popupName = `google_auth_popup_${Date.now()}`;

    try {
      const popup = window.open(
        googleAuthUrl,
        popupName,
        `width=${width},height=${height},top=${top},left=${left},scrollbars=yes,status=no,resizable=yes,popup=1`
      );

      if (popup && !popup.closed) {
        popup.focus();
      } else {
        window.location.href = googleAuthUrl;
      }
    } catch (e) {
      window.location.href = googleAuthUrl;
    }
  };

  const handleGoogleDirectLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError('');
    if (!simulatedGmail.trim().includes('@')) {
      setAuthError('សូមមេត្តាបញ្ចូលអាសយដ្ឋាន Email Google ឱ្យបានត្រឹមត្រូវ!');
      return;
    }

    try {
      const res = await fetch('/api/auth/google-direct', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: simulatedGmail.toLowerCase().trim(),
          name: (simulatedName.trim() || 'Admin')
        })
      });
      const data = await res.json();

      if (res.ok && data.success) {
        if (data.adminToken) {
          const adminObj = {
            email: data.email,
            name: data.name,
            picture: data.picture,
            adminToken: data.adminToken
          };
          setAdminUser(adminObj);
          localStorage.setItem('chakrapp_admin_user', JSON.stringify(adminObj));
          setGoogleSimulated(false);
          setSimulatedGmail('');
          setSimulatedName('');
        } else {
          setAuthError('គណនី Google នេះមិនមានសិទ្ធិជា Admin ឡើយ!');
        }
      } else {
        setAuthError(data.error || 'ការតភ្ជាប់គណនីបានបរាជ័យ។');
      }
    } catch (err) {
      setAuthError('មានបញ្ហាតភ្ជាប់ទៅកាន់ម៉ាស៊ីនមេ!');
    }
  };

  const checkActiveSession = async () => {
    setLoadingAuth(true);
    const cached = localStorage.getItem('chakrapp_admin_user');
    if (cached) {
      try {
        const parsed = JSON.parse(cached);
        setAdminUser(parsed);
      } catch (e) {
        localStorage.removeItem('chakrapp_admin_user');
      }
    }
    setLoadingAuth(false);
  };

  const handleAdminCredentialLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError('');

    if (!loginUsername || !loginPassword) {
      setAuthError('សូមបំពេញ Username និង Password!');
      return;
    }

    try {
      const res = await fetch('/api/auth/admin-login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: loginUsername, password: loginPassword })
      });

      const contentType = res.headers.get('content-type');
      if (!contentType || !contentType.includes('application/json')) {
        setAuthError('ម៉ាស៊ីនមេ backend (https://chakrapub.onrender.com) មិនទាន់ឆ្លើយតបជាទម្រង់ JSON ឡើយ។ ប្រសិនបើ Render ទើបតែភ្ញាក់ពីដេក (Cold Start) សូមរង់ចាំ 10-30 វិនាទី រួចព្យាយាមម្ដងទៀត។');
        return;
      }

      const data = await res.json();
      
      if (res.ok && data.success) {
        const u = {
          email: data.email,
          name: data.name,
          picture: data.picture,
          adminToken: data.adminToken
        };
        setAdminUser(u);
        localStorage.setItem('chakrapp_admin_user', JSON.stringify(u));
        setLoginUsername('');
        setLoginPassword('');
      } else {
        setAuthError(data.error || 'Username ឬ Password មិនត្រឹមត្រូវឡើយ!');
      }
    } catch (err) {
      setAuthError('មានបញ្ហាក្នុងការភ្ជាប់ទៅកាន់ម៉ាស៊ីនមេ! សូមពិនិត្យមើលថាតើអ្នកកំពុងប្រើប្រាស់តំណភ្ជាប់ Cloud Run ត្រឹមត្រូវដែរឬទេ។');
    }
  };

  const handleAdminLogout = async () => {
    try {
      await fetch('/api/auth/logout', { method: 'POST' });
    } catch (e) {}
    setAdminUser(null);
    localStorage.removeItem('chakrapp_admin_user');
    localStorage.removeItem('chakrapp_google_user');
    localStorage.removeItem('chakrapp_oauth_event');

    try {
      const cookieNames = ['user_email', 'admin_logged_in', 'username'];
      cookieNames.forEach(c => {
        document.cookie = `${c}=; Max-Age=0; path=/; SameSite=Lax; Expires=Thu, 01 Jan 1970 00:00:00 GMT`;
        document.cookie = `${c}=; Max-Age=0; path=/; SameSite=None; Secure; Expires=Thu, 01 Jan 1970 00:00:00 GMT`;
        document.cookie = `${c}=; Max-Age=0; path=/; Expires=Thu, 01 Jan 1970 00:00:00 GMT`;
      });
    } catch (_) {}

    try {
      const bc = new BroadcastChannel('chakrapp_oauth_channel');
      bc.postMessage({ type: 'AUTH_LOGOUT' });
      setTimeout(() => bc.close(), 100);
    } catch (_) {}
  };

  const syncAndBroadcastSeries = (updatedList: Series[]) => {
    try {
      localStorage.setItem('chakrapp_cached_series', JSON.stringify(updatedList));
      if (updatedList.length > 0) {
        localStorage.setItem('chakrapp_master_series_backup', JSON.stringify(updatedList));
      }
      localStorage.setItem('chakrapp_series_sync_ts', String(Date.now()));
      window.dispatchEvent(new CustomEvent('chakrapp_series_updated', { detail: updatedList }));
      if (typeof BroadcastChannel !== 'undefined') {
        const bc = new BroadcastChannel('chakrapp_series_channel');
        bc.postMessage({ type: 'SERIES_UPDATED', series: updatedList });
        setTimeout(() => bc.close(), 200);
      }
    } catch (e) {
      console.warn('Sync broadcast error:', e);
    }
  };

  // Fetch admin databases representation
  useEffect(() => {
    if (adminUser) {
      fetchAdminData();
    }
  }, [adminUser, activeTab]);

  const saveLocalSeriesSettingsOverride = (seriesId: string, settings: Partial<Series>) => {
    if (!seriesId) return;
    try {
      const raw = localStorage.getItem('chakrapp_series_settings_overrides');
      const map = raw ? JSON.parse(raw) : {};
      map[seriesId] = {
        ...(map[seriesId] || {}),
        ...settings,
        _updatedAt: Date.now()
      };
      localStorage.setItem('chakrapp_series_settings_overrides', JSON.stringify(map));
    } catch (_) {}
  };

  const applySeriesSettingsAndSanitize = (rawList: Series[]): Series[] => {
    let overrides: Record<string, any> = {};
    try {
      const raw = localStorage.getItem('chakrapp_series_settings_overrides');
      if (raw) overrides = JSON.parse(raw);
    } catch (_) {}

    const deduplicatedList = filterOutFakeSeedSeries(rawList);
    if (Array.isArray(rawList) && rawList.length > deduplicatedList.length) {
      const keptIds = new Set(deduplicatedList.map(s => s.id));
      for (const item of rawList) {
        if (item && item.id && !item.id.startsWith('series-temp-') && !keptIds.has(item.id)) {
          // Automatically remove duplicate twin series from backend DB if it has 0 episodes
          if (!Array.isArray(item.episodes) || item.episodes.length === 0) {
            fetch(`/api/series/${item.id}?userEmail=${encodeURIComponent(adminUser?.email || '')}`, {
              method: 'DELETE'
            }).catch(() => {});
          }
        }
      }
    }

    // Built-in fix for series-1793814692136 ("ចុងភៅឆ្លងសម័យកាល") & AI series that got Donghua 3D
    return deduplicatedList.map((s: Series) => {
      const domain = getSeriesDomain(s);
      const cleanCat = sanitizeCategoryForDomain(s.category, domain, s.subGenre, s.genres);
      const rawOv = overrides[s.id];
      const ovSavedMs = rawOv ? Number(rawOv._updatedAt || (rawOv.updatedAt ? Date.parse(rawOv.updatedAt) : 0) || 0) : 0;
      const itemUpdatedMs = s.updatedAt ? Date.parse(s.updatedAt) : 0;
      const isFreshOverride = Boolean(
        rawOv &&
        ovSavedMs > 0 &&
        (Date.now() - ovSavedMs) < 120000 &&
        (!itemUpdatedMs || ovSavedMs >= itemUpdatedMs)
      );
      const ov = isFreshOverride ? rawOv : undefined;
      const merged: Series = {
        ...s,
        category: ov?.category ? sanitizeCategoryForDomain(ov.category, ov.domain || domain, ov.subGenre ?? s.subGenre, ov.genres ?? s.genres) : cleanCat,
        ...(ov ? {
          subGenre: ov.subGenre !== undefined ? ov.subGenre : s.subGenre,
          genres: ov.genres !== undefined ? ov.genres : s.genres,
          quality: ov.quality !== undefined ? ov.quality : s.quality,
          vipStartEpisode: ov.vipStartEpisode !== undefined ? ov.vipStartEpisode : s.vipStartEpisode,
          vipEpisodes: ov.vipEpisodes !== undefined ? ov.vipEpisodes : s.vipEpisodes,
          isTrending: ov.isTrending !== undefined ? ov.isTrending : s.isTrending,
          hideQualityBadge: ov.hideQualityBadge !== undefined ? ov.hideQualityBadge : s.hideQualityBadge,
          totalSeasons: ov.totalSeasons !== undefined ? ov.totalSeasons : s.totalSeasons,
          seasonNumber: ov.seasonNumber !== undefined ? ov.seasonNumber : s.seasonNumber,
          seasonLabel: ov.seasonLabel !== undefined ? ov.seasonLabel : s.seasonLabel,
          isEnded: ov.isEnded !== undefined ? ov.isEnded : s.isEnded,
          episodeLayout: ov.episodeLayout !== undefined ? ov.episodeLayout : s.episodeLayout
        } : {})
      };

      // If remote DB still had 'Donghua 3D' on an AI series, repair it in the cloud DB automatically
      if (domain !== 'series' && (s.category === 'Donghua 3D' || s.category === 'Donghua 2D')) {
        fetch(`/api/series/${s.id}?userEmail=${encodeURIComponent(adminUser?.email || '')}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            ...merged,
            category: merged.category
          })
        }).catch(() => {});
      }

      return merged;
    });
  };

  const fetchAdminData = async (isSilent = false) => {
    if (!isSilent) {
      setLoadingData(true);
      setActionSuccessMsg('');
      setActionErrorMsg('');
    }
    try {
      if (activeTab === 'movie' || activeTab === 'anime' || activeTab === 'donghua' || activeTab === 'series' || activeTab === 'content' || activeTab === 'recap' || activeTab === 'ai') {
        const res = await fetch(`/api/series?isAdmin=true&userEmail=${encodeURIComponent(adminUser?.email || '')}&_t=${Date.now()}`, {
          cache: 'no-store'
        });
        if (res.ok) {
          const data = await res.json();
          const rawFetchedSeries = data.series || [];
          const fetchedSeries = applySeriesSettingsAndSanitize(rawFetchedSeries);
          if (fetchedSeries.length > 0) {
            setSeriesList(fetchedSeries);
            syncAndBroadcastSeries(fetchedSeries);
            setSelectedManageSeries(prev => prev ? (fetchedSeries.find((s: Series) => s.id === prev.id) || prev) : null);
            if (!selectedSeriesId && fetchedSeries.length > 0) {
              setSelectedSeriesId(fetchedSeries[0].id);
            }
          } else {
            // Check master backup to prevent disappearing series if backend restarted
            const backupStr = localStorage.getItem('chakrapp_master_series_backup');
            if (backupStr) {
              try {
                const rawBackupList = JSON.parse(backupStr);
                const backupList = Array.isArray(rawBackupList) ? filterOutFakeSeedSeries(rawBackupList) : [];
                if (backupList.length > 0) {
                  console.log('[Admin Auto-Recovery] Restoring series from master backup to backend...');
                  setSeriesList(backupList);
                  syncAndBroadcastSeries(backupList);
                  if (!selectedSeriesId && backupList.length > 0) {
                    setSelectedSeriesId(backupList[0].id);
                  }
                  fetch('/api/series/sync-backup', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ series: backupList })
                  }).catch(() => {});
                }
              } catch (e) {}
            } else {
              setSeriesList([]);
            }
          }
        }
      } else if (activeTab === 'subscribers') {
        const res = await fetch(`/api/admin/subscribers?userEmail=${encodeURIComponent(adminUser?.email || '')}&_t=${Date.now()}`);
        if (res.ok) {
          const data = await res.json();
          const subs = sortVipSubscribersNewestFirst(data.subscribers || []);
          setSubscribersList(subs);
          try {
            localStorage.setItem('chakrapp_admin_cached_subscribers', JSON.stringify(subs));
          } catch (_) {}
        }
      } else if (activeTab === 'receipts') {
        const [res, subRes] = await Promise.all([
          fetch(`/api/admin/users?userEmail=${encodeURIComponent(adminUser?.email || '')}&_t=${Date.now()}`).catch(() => null),
          fetch(`/api/admin/subscribers?userEmail=${encodeURIComponent(adminUser?.email || '')}&_t=${Date.now()}`).catch(() => null)
        ]);
        if (subRes && subRes.ok) {
          const subData = await subRes.json();
          const subs = sortVipSubscribersNewestFirst(subData.subscribers || []);
          setSubscribersList(subs);
          try {
            localStorage.setItem('chakrapp_admin_cached_subscribers', JSON.stringify(subs));
          } catch (_) {}
        }
        if (res && res.ok) {
          const data = await res.json();
          const loadedUsers = data.users || [];
          setUsersList(loadedUsers);
          try {
            localStorage.setItem('chakrapp_admin_cached_users', JSON.stringify(loadedUsers));
          } catch (_) {}
        }
      } else if (activeTab === 'settings') {
        let localLinks: any = {};
        try {
          const rawBackup = localStorage.getItem('chakrapp_aba_links_backup');
          if (rawBackup) localLinks = JSON.parse(rawBackup);
        } catch (_) {}
        const res = await fetch(`/api/admin/settings?userEmail=${encodeURIComponent(adminUser?.email || '')}&_t=${Date.now()}`);
        if (res.ok) {
          const data = await res.json();
          setNewUsername(data.username || '');
          setCustomAppUrl(data.customAppUrl || '');
          setAbaPaymentLink(data.abaPaymentLink || localLinks.abaPaymentLink || '');
          setAbaPaymentLink6Months(data.abaPaymentLink6Months || localLinks.abaPaymentLink6Months || '');
          setAbaPaymentLink12Months(data.abaPaymentLink12Months || localLinks.abaPaymentLink12Months || '');
        } else {
          if (localLinks.abaPaymentLink) setAbaPaymentLink(localLinks.abaPaymentLink);
          if (localLinks.abaPaymentLink6Months) setAbaPaymentLink6Months(localLinks.abaPaymentLink6Months);
          if (localLinks.abaPaymentLink12Months) setAbaPaymentLink12Months(localLinks.abaPaymentLink12Months);
        }
        try {
          const telRes = await fetch(`/api/admin/telegram-status?userEmail=${encodeURIComponent(adminUser?.email || '')}&_t=${Date.now()}`);
          if (telRes.ok) {
            const telData = await telRes.json();
            setTelegramStatus(telData);
          }
        } catch (e) {
          console.warn('Failed to fetch telegram status:', e);
        }
      }
    } catch (err) {
      console.error('Failed fetching DB in admin:', err);
    } finally {
      if (!isSilent) {
        setLoadingData(false);
      }
    }
  };

  // 1. Action: Create Series
  const handleCreateSeries = async (e: React.FormEvent) => {
    e.preventDefault();
    if (addingSeries) return;
    if (!newSeriesTitle || !newSeriesCoverUrl) {
      setActionErrorMsg('សូមបំពេញ ចំណងជើង និងរូបភាព Cover!');
      return;
    }

    setAddingSeries(true);
    setActionSuccessMsg('');
    setActionErrorMsg('');

    const newSeriesId = 'series-' + Date.now();
    const tempId = newSeriesId;
    const tempDomain = (['series', 'movie', 'anime', 'donghua', 'recap', 'ai'].includes(activeTab) ? activeTab : 'series') as DomainTab;
    const validDomainCats = (DOMAIN_CATEGORIES[tempDomain] || DOMAIN_CATEGORIES.series).filter(
      c => c !== 'ទាំងអស់' && c !== 'All' && c !== 'កំពុងពេញនិយម'
    );
    const resolvedNewCat = validDomainCats.includes(newSeriesCat)
      ? newSeriesCat
      : sanitizeCategoryForDomain(newSeriesCat, tempDomain, newSeriesSubGenre, newSeriesSubGenres);

    const normalizedNewSeason = normalizeSeasonInput(newSeriesSeasonNumber);
    const baseNewGenres = newSeriesSubGenres.length > 0 ? newSeriesSubGenres : (newSeriesSubGenre ? [newSeriesSubGenre] : []);
    const encodedNewGenres = encodeSeasonIntoGenres(baseNewGenres, normalizedNewSeason);

    const tempSeries: Series = {
      id: newSeriesId,
      title: newSeriesTitle.trim(),
      description: newSeriesDesc.trim(),
      coverUrl: newSeriesCoverUrl.trim(),
      category: resolvedNewCat,
      subGenre: newSeriesSubGenre,
      genres: encodedNewGenres,
      domain: tempDomain,
      quality: newSeriesQuality,
      createdAt: new Date().toISOString(),
      episodes: [],
      vipEpisodes: [newSeriesVipStartEpisode],
      vipStartEpisode: newSeriesVipStartEpisode,
      isTrending: newSeriesIsTrending,
      hideQualityBadge: newSeriesHideQualityBadge,
      totalSeasons: newSeriesTotalSeasons ? Number(newSeriesTotalSeasons) : undefined,
      seasonNumber: normalizedNewSeason,
      seasonLabel: getRawSeasonString(normalizedNewSeason) || undefined,
      isEnded: newSeriesIsEnded,
      episodeLayout: newSeriesEpisodeLayout
    };

    // Optimistically update the UI list instantly (deduplicated)
    const initialList = filterOutFakeSeedSeries([tempSeries, ...seriesList.filter(s => s.id !== newSeriesId)]);
    setSeriesList(initialList);
    setSelectedSeriesId(newSeriesId);
    setNewEpNumber(1);
    setNewEpTitle('ភាគ ១');
    syncAndBroadcastSeries(initialList);

    // Clear only text inputs for the next series; KEEP the Admin's chosen settings (VIP, Layout, Hide Quality Badge, Quality, Category, SubGenre)
    setNewSeriesTitle('');
    setNewSeriesCoverUrl('');
    setNewSeriesDesc('');
    setNewSeriesIsTrending(false);
    setNewSeriesTotalSeasons('');
    setNewSeriesSeasonNumber(0);
    setNewSeriesIsEnded(false);

    try {
      const seriesPayload = {
        id: newSeriesId,
        title: tempSeries.title,
        description: tempSeries.description,
        coverUrl: tempSeries.coverUrl,
        category: tempSeries.category,
        subGenre: tempSeries.subGenre,
        genres: tempSeries.genres,
        domain: tempSeries.domain,
        quality: tempSeries.quality,
        vipEpisodes: tempSeries.vipEpisodes,
        vipStartEpisode: tempSeries.vipStartEpisode,
        isTrending: tempSeries.isTrending,
        hideQualityBadge: tempSeries.hideQualityBadge,
        totalSeasons: tempSeries.totalSeasons,
        seasonNumber: tempSeries.seasonNumber,
        seasonLabel: tempSeries.seasonLabel,
        isEnded: tempSeries.isEnded,
        episodeLayout: tempSeries.episodeLayout
      };

      const res = await fetch(`/api/series?userEmail=${encodeURIComponent(adminUser?.email || '')}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(seriesPayload)
      });

      if (res.ok) {
        const rawSavedSeries = await res.json();
        // Merge exact Admin settings onto savedSeries so even if remote POST defaulted episodeLayout to 'playlist', all chosen settings stay intact!
        const savedSeries: Series = {
          ...rawSavedSeries,
          category: tempSeries.category,
          subGenre: tempSeries.subGenre,
          genres: tempSeries.genres,
          domain: tempSeries.domain,
          quality: tempSeries.quality,
          vipEpisodes: tempSeries.vipEpisodes,
          vipStartEpisode: tempSeries.vipStartEpisode,
          isTrending: tempSeries.isTrending,
          hideQualityBadge: tempSeries.hideQualityBadge,
          totalSeasons: tempSeries.totalSeasons,
          seasonNumber: tempSeries.seasonNumber,
          seasonLabel: tempSeries.seasonLabel,
          isEnded: tempSeries.isEnded,
          episodeLayout: tempSeries.episodeLayout
        };

        saveLocalSeriesSettingsOverride(savedSeries.id, { ...seriesPayload, updatedAt: new Date().toISOString() });

        // Await PUT /api/series/:id ONLY if the POST response did not already persist exact episodeLayout/settings,
        // preventing any race condition where fetchAdminData(true) reads stale layout before PUT finishes
        if (savedSeries.id && (rawSavedSeries.episodeLayout !== tempSeries.episodeLayout || rawSavedSeries.category !== tempSeries.category)) {
          try {
            await fetch(`/api/series/${savedSeries.id}?userEmail=${encodeURIComponent(adminUser?.email || '')}`, {
              method: 'PUT',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(seriesPayload)
            });
          } catch (_) {}
        }

        // Replace temp ID with actual MongoDB ID and deduplicate any twin
        setSeriesList(prev => {
          const mapped = prev.map(s => (s.id === tempId || s.id === savedSeries.id) ? savedSeries : s);
          const updated = filterOutFakeSeedSeries(mapped);
          syncAndBroadcastSeries(updated);
          return updated;
        });
        setSelectedSeriesId(savedSeries.id);
        setNewEpNumber(1);
        setNewEpTitle('ភាគ ១');
        setActionSuccessMsg(`បន្ថែមរឿងភាគ "${tempSeries.title}" ទទួលបានជោគជ័យ និងរក្សាទុកការកំណត់ទាំងអស់ក្នុង MongoDB Atlas!`);
        fetchAdminData(true); // Silent sync with DB after confirmed persistence
      } else {
        // Rollback on error
        setSeriesList(prev => {
          const rolled = prev.filter(s => s.id !== tempId);
          syncAndBroadcastSeries(rolled);
          return rolled;
        });
        setNewSeriesTitle(tempSeries.title);
        setNewSeriesCoverUrl(tempSeries.coverUrl);
        setNewSeriesDesc(tempSeries.description);
        setNewSeriesVipStartEpisode(tempSeries.vipStartEpisode ?? 3);
        const data = await res.json();
        setActionErrorMsg(data.error || 'បង្កើតរឿងភាគបរាជ័យ!');
      }
    } catch (err) {
      // Rollback on connection error
      setSeriesList(prev => {
        const rolled = prev.filter(s => s.id !== tempId);
        syncAndBroadcastSeries(rolled);
        return rolled;
      });
      setNewSeriesTitle(tempSeries.title);
      setNewSeriesCoverUrl(tempSeries.coverUrl);
      setNewSeriesDesc(tempSeries.description);
      setNewSeriesVipStartEpisode(tempSeries.vipStartEpisode ?? 3);
      setActionErrorMsg('កំហុសតភ្ជាប់ទៅម៉ាស៊ីនបម្រើ!');
    } finally {
      setAddingSeries(false);
    }
  };

  // Automatic video duration detector
  const detectVideoDuration = (source: File | string, isForEdit = false) => {
    if (!source) return;
    const video = document.createElement('video');
    video.preload = 'metadata';
    video.onloadedmetadata = () => {
      const durationSec = video.duration;
      if (!isNaN(durationSec) && durationSec > 0) {
        const minutes = Math.floor(durationSec / 60);
        const seconds = Math.floor(durationSec % 60);
        const formatted = `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
        if (isForEdit || uploadTargetMode === 'edit_episode') {
          setEditEpDuration(formatted);
        } else {
          setNewEpDuration(formatted);
        }
      }
      if (typeof source !== 'string') {
        window.URL.revokeObjectURL(video.src);
      }
    };
    video.onerror = () => {
      if (typeof source !== 'string') {
        window.URL.revokeObjectURL(video.src);
      }
    };
    if (typeof source === 'string') {
      video.src = source;
    } else {
      video.src = window.URL.createObjectURL(source);
    }
  };

  useEffect(() => {
    if (newEpVideoUrl && (newEpVideoUrl.startsWith('http') || newEpVideoUrl.startsWith('/uploads'))) {
      detectVideoDuration(newEpVideoUrl, false);
    }
  }, [newEpVideoUrl]);

  useEffect(() => {
    if (editEpVideoUrl && (editEpVideoUrl.startsWith('http') || editEpVideoUrl.startsWith('/uploads'))) {
      detectVideoDuration(editEpVideoUrl, true);
    }
  }, [editEpVideoUrl]);

  // 2. Action: Large Video File Resumable & Parallel Chunk Upload
  const startOrResumeChunkUpload = async (file: File) => {
    setUploadingFile(true);
    setUploadIsPaused(false);
    setUploadHasFailed(false);
    setCurrentUploadFile(file);
    uploadPausedRef.current = false;
    setActionSuccessMsg('');
    setActionErrorMsg('');

    // Pre-detect video duration if it's new
    detectVideoDuration(file);

    const CHUNK_SIZE = 8 * 1024 * 1024; // 8MB

    try {
      // Fetch status to check which chunks have already been uploaded
      const statusRes = await fetch(`/api/upload-chunk/status?userEmail=${encodeURIComponent(adminUser?.email || '')}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fileName: file.name, fileSize: file.size })
      });

      if (!statusRes.ok) {
        throw new Error('មិនអាចទទួលបានព័ត៌មានលម្អិតសម័យ upload ពីម៉ាស៊ីនមេទេ។');
      }

      const statusData = await statusRes.json();
      if (!statusData.success) {
        throw new Error(statusData.error || 'ម៉ាស៊ីនមេបានបដិសេធសមកាលកម្មសម័យ upload។');
      }

      const { uploadId, uploadedChunks } = statusData;
      uploadSessionIdRef.current = uploadId;

      const totalChunks = Math.ceil(file.size / CHUNK_SIZE);
      const remainingQueue: number[] = [];
      const uploadedSet = new Set<number>(uploadedChunks);

      // Repopulate chunk size states
      loadedBytesMapRef.current = {};
      for (let i = 0; i < totalChunks; i++) {
        if (uploadedSet.has(i)) {
          loadedBytesMapRef.current[i] = i === totalChunks - 1 ? (file.size % CHUNK_SIZE || CHUNK_SIZE) : CHUNK_SIZE;
        } else {
          loadedBytesMapRef.current[i] = 0;
        }
      }

      const initialBytesPresent = (Object.values(loadedBytesMapRef.current) as number[]).reduce((a, b) => a + b, 0);

      for (let i = 0; i < totalChunks; i++) {
        if (!uploadedSet.has(i)) {
          remainingQueue.push(i);
        }
      }

      // If all slices already finished, proceed directly with merge
      if (remainingQueue.length === 0) {
        await triggerMerge(uploadId, file.name, totalChunks);
        return;
      }

      const startTime = Date.now();
      let workersActive = 0;
      const CONCURRENCY_LIMIT = 3;

      const uploadNextChunk = () => {
        if (uploadPausedRef.current) return;

        if (remainingQueue.length === 0) {
          if (activeXHRsRef.current.length === 0 && workersActive === 0) {
            triggerMerge(uploadId, file.name, totalChunks);
          }
          return;
        }

        const chunkIndex = remainingQueue.shift()!;
        workersActive++;

        const chunkBlob = file.slice(chunkIndex * CHUNK_SIZE, (chunkIndex + 1) * CHUNK_SIZE);
        const formData = new FormData();
        formData.append('uploadId', uploadId);
        formData.append('chunkIndex', String(chunkIndex));
        formData.append('totalChunks', String(totalChunks));
        formData.append('chunk', chunkBlob, `chunk-${chunkIndex}`);

        const xhr = new XMLHttpRequest();
        xhr.open('POST', `/api/upload-chunk?userEmail=${encodeURIComponent(adminUser?.email || '')}`, true);

        activeXHRsRef.current.push(xhr);

        xhr.upload.onprogress = (e) => {
          if (e.lengthComputable && !uploadPausedRef.current) {
            loadedBytesMapRef.current[chunkIndex] = e.loaded;
            
            const totalLoaded = (Object.values(loadedBytesMapRef.current) as number[]).reduce((a, b) => a + b, 0);
            const percent = Math.min(99, Math.round((totalLoaded / file.size) * 100));
            setUploadProgress(percent);

            const elapsed = (Date.now() - startTime) / 1000;
            if (elapsed > 0.5) {
              const currentSessionTransmitted = totalLoaded - initialBytesPresent;
              if (currentSessionTransmitted > 0) {
                const speedBytesPerSec = currentSessionTransmitted / elapsed;
                const speedMB = speedBytesPerSec / (1024 * 1024);
                setUploadSpeed(speedMB >= 1 ? `${speedMB.toFixed(2)} MB/s` : `${(speedBytesPerSec / 1024).toFixed(1)} KB/s`);

                const remainingBytes = file.size - totalLoaded;
                const remainingSecs = Math.max(0, remainingBytes / speedBytesPerSec);
                const minutes = Math.floor(remainingSecs / 60);
                const seconds = Math.round(remainingSecs % 60);
                setUploadRemainingTime(remainingSecs > 0 ? `${minutes}m ${seconds}s` : '0s');
              }
            }
          }
        };

        xhr.onload = () => {
          activeXHRsRef.current = activeXHRsRef.current.filter(x => x !== xhr);
          workersActive--;

          if (xhr.status === 200) {
            uploadNextChunk();
          } else {
            console.error(`Chunk ${chunkIndex} failed with HTTP status ${xhr.status}`);
            handleChunkFailed();
          }
        };

        xhr.onerror = () => {
          activeXHRsRef.current = activeXHRsRef.current.filter(x => x !== xhr);
          workersActive--;
          console.error(`Chunk ${chunkIndex} triggered on-error callback.`);
          handleChunkFailed();
        };

        xhr.onabort = () => {
          activeXHRsRef.current = activeXHRsRef.current.filter(x => x !== xhr);
          workersActive--;
        };

        xhr.send(formData);
      };

      const handleChunkFailed = () => {
        uploadPausedRef.current = true;
        setUploadHasFailed(true);
        activeXHRsRef.current.forEach(x => x.abort());
        activeXHRsRef.current = [];
        setUploadSpeed('កាត់ផ្តាច់');
        setActionErrorMsg('ការផ្ទុកវីដេអូត្រូវបានកាត់ផ្តាច់ ឬមានបញ្ហាបណ្តាញ! សូមមេត្តាចុចប៊ូតុង "ព្យាយាមឡើងវិញ (Retry/Resume)" ដើម្បីបន្ត!');
      };

      for (let w = 0; w < Math.min(CONCURRENCY_LIMIT, remainingQueue.length); w++) {
        uploadNextChunk();
      }

    } catch (e: any) {
      setUploadingFile(false);
      setUploadHasFailed(true);
      setActionErrorMsg(e.message || 'កំហុសបច្ចេកទេសការផ្ទុក!');
    }
  };

  const triggerMerge = async (upId: string, name: string, total: number) => {
    setUploadProgress(99);
    setUploadSpeed('កំពុងភ្ជាប់ផ្គុំ...');
    setUploadRemainingTime('រង់ចាំបន្តិច...');
    try {
      const isEditMode = uploadTargetMode === 'edit_episode';
      const isServer2 = targetUploadServerRef.current === 'server2';
      const response = await fetch(`/api/upload-chunk/merge?userEmail=${encodeURIComponent(adminUser?.email || '')}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          uploadId: upId,
          fileName: name,
          totalChunks: total,
          seriesId: isEditMode ? editingEpisode?.seriesId : selectedSeriesId,
          episodeNumber: isEditMode ? editingEpisode?.episodeNumber : undefined
        })
      });

      const resData = await response.json();
      if (response.ok && resData.success) {
        setUploadProgress(100);
        setUploadingFile(false);
        const resolvedVideoUrl = resData.fileUrl || resData.videoUrl || '';
        if (isEditMode) {
          if (isServer2) {
            setEditEpVideoUrlEn(resolvedVideoUrl);
          } else {
            setEditEpVideoUrl(resolvedVideoUrl);
          }
        } else {
          if (isServer2) {
            setNewEpVideoUrlEn(resolvedVideoUrl);
          } else {
            setNewEpVideoUrl(resolvedVideoUrl);
          }
        }
        setActionSuccessMsg(`ការផ្ទុកឡើងវីដេអូ Server ${isServer2 ? '2 (អង់គ្លេស / Server 2)' : '1 (ខ្មែរ / Server 1)'} ទទួលបានជោគជ័យ!`);
      } else {
        setUploadingFile(false);
        setUploadHasFailed(true);
        setActionErrorMsg(resData.error || 'ការភ្ជាប់ផ្គុំឯកសារបរាជ័យ!');
      }
    } catch (e: any) {
      setUploadingFile(false);
      setUploadHasFailed(true);
      setActionErrorMsg(e.message || 'កំហុសបច្ចេកទេសភ្ជាប់ផ្គុំវីដេអូ!');
    }
  };

  const handleDirectFileUpload = (e: React.ChangeEvent<HTMLInputElement>, targetServer: 'server1' | 'server2' = 'server1') => {
    const file = e.target.files?.[0];
    if (file) {
      targetUploadServerRef.current = targetServer;
      setTargetUploadServer(targetServer);
      startOrResumeChunkUpload(file);
    }
    // reset input value so re-uploading same file triggers onChange
    e.target.value = '';
  };

  const handlePauseUpload = () => {
    uploadPausedRef.current = true;
    activeXHRsRef.current.forEach(x => x.abort());
    activeXHRsRef.current = [];
    setUploadIsPaused(true);
    setUploadSpeed('ផ្អាក');
  };

  const handleResumeUpload = () => {
    if (currentUploadFile) {
      startOrResumeChunkUpload(currentUploadFile);
    }
  };

  const handleCancelUpload = () => {
    uploadPausedRef.current = true;
    activeXHRsRef.current.forEach(x => x.abort());
    activeXHRsRef.current = [];
    setUploadingFile(false);
    setUploadIsPaused(false);
    setUploadHasFailed(false);
    setUploadProgress(0);
    setCurrentUploadFile(null);
  };
  const handleAddEpisode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSeriesId) {
      setActionErrorMsg('សូមមេត្តាជ្រើសរើសរឿងភាគជាមុនសិន!');
      return;
    }
    if (!newEpVideoUrl && !newEpVideoUrlEn) {
      setActionErrorMsg('សូមបំពេញ តំណភ្ជាប់វីដេអូយ៉ាងហោចណាស់មួយ (Server 1 ឬ Server 2)!');
      return;
    }

    setAddingEp(true);
    setActionSuccessMsg('');
    setActionErrorMsg('');

    const matchedSeries = seriesList.find(s => s.id === selectedSeriesId);
    const directVideoUrl = convertToDirectStreamUrl(newEpVideoUrl.trim());
    const directVideoUrlEn = convertToDirectStreamUrl(newEpVideoUrlEn.trim());
    const resolvedSubmission = resolveNewEpisodeSubmission(
      matchedSeries?.episodes,
      newEpNumber,
      newEpTitle,
      directVideoUrl || directVideoUrlEn
    );
    const userParsedNum = resolvedSubmission.episodeNumber;
    const epRangeFromInput = resolvedSubmission.episodeRange || '';
    const finalTitle = resolvedSubmission.title;
    const normalizedEpSeason = normalizeSeasonInput(newEpSeasonNumber);
    const epSeasonLabel = getRawSeasonString(normalizedEpSeason) || undefined;
    const tempEp = {
      episodeNumber: userParsedNum,
      episodeRange: epRangeFromInput || undefined,
      seasonNumber: normalizedEpSeason,
      seasonLabel: epSeasonLabel,
      title: finalTitle,
      videoUrl: directVideoUrl || '',
      serverKhmerUrl: directVideoUrl || '',
      serverEnglishUrl: directVideoUrlEn || '',
      videoUrlEn: directVideoUrlEn || '',
      duration: newEpDuration,
      createdAt: new Date().toISOString()
    };

    // Optimistically update series list in local state sorted numerically
    setSeriesList(prev => {
      const optimisticAddedList = prev.map(s => {
        if (s.id === selectedSeriesId) {
          const filteredEps = (s.episodes || []).filter(e => Number(e.episodeNumber) !== Number(userParsedNum));
          const updated = [...filteredEps, tempEp].sort((a, b) => (Number(a.episodeNumber) || 0) - (Number(b.episodeNumber) || 0));
          const shouldSyncSeasonToSeries = Boolean(epSeasonLabel) && !getRawSeasonString(s);
          return {
            ...s,
            ...(shouldSyncSeasonToSeries ? {
              seasonNumber: normalizedEpSeason,
              seasonLabel: epSeasonLabel,
              genres: encodeSeasonIntoGenres(s.genres, normalizedEpSeason)
            } : {}),
            episodes: updated
          };
        }
        return s;
      });
      syncAndBroadcastSeries(optimisticAddedList);
      return optimisticAddedList;
    });

    // If the Admin entered a season (like ១-២) in Form B and the series didn't have one yet, persist it to the parent series too
    if (epSeasonLabel && matchedSeries && !getRawSeasonString(matchedSeries)) {
      const updatedParentGenres = encodeSeasonIntoGenres(matchedSeries.genres, normalizedEpSeason);
      saveLocalSeriesSettingsOverride(selectedSeriesId, {
        seasonNumber: normalizedEpSeason,
        seasonLabel: epSeasonLabel,
        genres: updatedParentGenres
      });
      fetch(`/api/series/${selectedSeriesId}?userEmail=${encodeURIComponent(adminUser?.email || '')}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...matchedSeries,
          seasonNumber: normalizedEpSeason,
          seasonLabel: epSeasonLabel,
          genres: updatedParentGenres
        })
      }).catch(() => {});
    }

    const submittedTitle = finalTitle;
    const submittedVideoUrl = newEpVideoUrl;
    const submittedVideoUrlEn = newEpVideoUrlEn;
    const submittedDuration = newEpDuration;

    const nextEpNumAfterAdd = resolvedSubmission.nextSuggestedEpisodeNumber;
    setNewEpNumber(nextEpNumAfterAdd);
    setNewEpTitle(`ភាគ ${toKhmerNum(nextEpNumAfterAdd)}`);
    setNewEpVideoUrl('');
    setNewEpVideoUrlEn('');
    setNewEpDuration('00:00');

    try {
      const res = await fetch(`/api/series/${selectedSeriesId}/episodes?userEmail=${encodeURIComponent(adminUser?.email || '')}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          episodeNumber: tempEp.episodeNumber,
          episodeRange: tempEp.episodeRange,
          seasonNumber: tempEp.seasonNumber,
          seasonLabel: tempEp.seasonLabel,
          title: tempEp.title,
          videoUrl: directVideoUrl || '',
          serverKhmerUrl: directVideoUrl || '',
          serverEnglishUrl: directVideoUrlEn || '',
          videoUrlEn: directVideoUrlEn || '',
          duration: tempEp.duration
        })
      });

      if (res.ok) {
        const data = await res.json();
        if (data.series) {
          // Update local state with the exact structure from server (preserving local settings overrides)
          setSeriesList(prev => {
            const sanitizedUpdatedList = applySeriesSettingsAndSanitize(
              prev.map(s => s.id === selectedSeriesId ? data.series : s)
            );
            syncAndBroadcastSeries(sanitizedUpdatedList);
            return sanitizedUpdatedList;
          });
          const serverNextEp = getNextEpisodeNumberForSeries(data.series);
          setNewEpNumber(serverNextEp);
          setNewEpTitle(`ភាគ ${toKhmerNum(serverNextEp)}`);
        }
        setActionSuccessMsg(`បន្ថែមភាគ "${submittedTitle}" ទទួលបានជោគជ័យ! (សរុបក្នុងរឿងនេះ៖ ${data.series?.episodes?.length || ((matchedSeries?.episodes?.length || 0) + 1)} វីដេអូ)`);
        fetchAdminData(true); // Silent background sync
      } else {
        // Rollback on failure
        setSeriesList(prev => {
          const rolled = prev.map(s => {
            if (s.id === selectedSeriesId) {
              return {
                ...s,
                episodes: (s.episodes || []).filter(ep => ep.episodeNumber !== tempEp.episodeNumber)
              };
            }
            return s;
          });
          syncAndBroadcastSeries(rolled);
          return rolled;
        });
        setNewEpTitle(tempEp.title);
        setNewEpVideoUrl(submittedVideoUrl);
        setNewEpVideoUrlEn(submittedVideoUrlEn);
        setNewEpDuration(submittedDuration);
        const data = await res.json();
        setActionErrorMsg(data.error || 'បន្ថែមភាគបរាជ័យ!');
      }
    } catch (err) {
      // Rollback on connection error
      setSeriesList(prev => {
        const rolled = prev.map(s => {
          if (s.id === selectedSeriesId) {
            return {
              ...s,
              episodes: (s.episodes || []).filter(ep => ep.episodeNumber !== tempEp.episodeNumber)
            };
          }
          return s;
        });
        syncAndBroadcastSeries(rolled);
        return rolled;
      });
      setNewEpTitle(tempEp.title);
      setNewEpVideoUrl(submittedVideoUrl);
      setNewEpVideoUrlEn(submittedVideoUrlEn);
      setNewEpDuration(submittedDuration);
      setActionErrorMsg('កំហុសតភ្ជាប់ទៅកាន់ម៉ាស៊ីនបម្រើភាគ!');
    } finally {
      setAddingEp(false);
    }
  };

  // 3b. Action: Series Editing & Metadata Updates (កែប្រែរឿង / ប្ដូរចំណងជើង)
  const handleStartEditSeries = (series: Series) => {
    setEditingSeries(series);
    const domain = getSeriesDomain(series);
    setEditSeriesDomain(domain);
    setEditSeriesTitle(series.title);
    setEditSeriesCoverUrl(series.coverUrl);
    setEditSeriesDesc(series.description || '');
    const cleanExistingGenres = getCleanGenres(series.genres);
    setEditSeriesSubGenre(series.subGenre || cleanExistingGenres[0] || '');
    setEditSeriesSubGenres(cleanExistingGenres.length > 0 ? cleanExistingGenres : (series.subGenre ? [series.subGenre] : []));
    const validCats = (DOMAIN_CATEGORIES[domain] || DOMAIN_CATEGORIES.series).filter(
      c => c !== 'ទាំងអស់' && c !== 'All' && c !== 'កំពុងពេញនិយម'
    );
    const sanitizedCat = sanitizeCategoryForDomain(series.category, domain, series.subGenre, cleanExistingGenres);
    setEditSeriesCat(validCats.includes(sanitizedCat) ? sanitizedCat : (validCats[0] || 'វាយប្រហារ'));
    setEditSeriesQuality(series.quality || '1080p');
    setEditVipEpisodes(series.vipEpisodes || [series.vipStartEpisode ?? 3]);
    setEditSeriesVipStartEpisode(typeof series.vipStartEpisode === 'number' ? series.vipStartEpisode : 3);
    setEditSeriesIsTrending(Boolean(series.isTrending));
    setEditSeriesHideQualityBadge(Boolean(series.hideQualityBadge));
    setEditSeriesTotalSeasons(series.totalSeasons || '');
    setEditSeriesSeasonNumber(getRawSeasonString(series) || 0);
    setEditSeriesIsEnded(Boolean(series.isEnded));
    setEditSeriesEpisodeLayout(series.episodeLayout || 'playlist');
    setActionSuccessMsg('');
    setActionErrorMsg('');
  };

  const handleSaveSeriesUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingSeries) return;
    setSavingSeries(true);
    setActionErrorMsg('');
    setActionSuccessMsg('');

    // Backup current seriesList for rollback in case of error
    const backupSeriesList = [...seriesList];

    const validEditCats = (DOMAIN_CATEGORIES[editSeriesDomain] || DOMAIN_CATEGORIES.series).filter(
      c => c !== 'ទាំងអស់' && c !== 'All' && c !== 'កំពុងពេញនិយម'
    );
    const resolvedEditCat = validEditCats.includes(editSeriesCat)
      ? editSeriesCat
      : sanitizeCategoryForDomain(editSeriesCat, editSeriesDomain, editSeriesSubGenre, editSeriesSubGenres);

    const normalizedEditSeason = normalizeSeasonInput(editSeriesSeasonNumber);
    const baseEditGenres = editSeriesSubGenres.length > 0 ? editSeriesSubGenres : (editSeriesSubGenre ? [editSeriesSubGenre] : []);
    const encodedEditGenres = encodeSeasonIntoGenres(baseEditGenres, normalizedEditSeason);

    // Optimistically update local series list
    const updatedSeriesObj: Series = {
      ...editingSeries,
      title: editSeriesTitle.trim(),
      coverUrl: editSeriesCoverUrl.trim(),
      description: editSeriesDesc.trim(),
      category: resolvedEditCat,
      subGenre: editSeriesSubGenre,
      genres: encodedEditGenres,
      domain: editSeriesDomain,
      quality: editSeriesQuality,
      vipEpisodes: editVipEpisodes,
      vipStartEpisode: editSeriesVipStartEpisode,
      isTrending: editSeriesIsTrending,
      hideQualityBadge: editSeriesHideQualityBadge,
      totalSeasons: editSeriesTotalSeasons ? Number(editSeriesTotalSeasons) : undefined,
      seasonNumber: normalizedEditSeason,
      seasonLabel: getRawSeasonString(normalizedEditSeason) || '',
      isEnded: editSeriesIsEnded,
      episodeLayout: editSeriesEpisodeLayout
    };

    saveLocalSeriesSettingsOverride(editingSeries.id, updatedSeriesObj);

    const optList = seriesList.map(s => s.id === editingSeries.id ? updatedSeriesObj : s);
    setSeriesList(optList);
    setSelectedManageSeries(prev => (prev && prev.id === editingSeries.id) ? updatedSeriesObj : prev);
    syncAndBroadcastSeries(optList);
    const savedEditingSeries = editingSeries;
    setEditingSeries(null);

    try {
       const res = await fetch(`/api/series/${savedEditingSeries.id}?userEmail=${encodeURIComponent(adminUser?.email || '')}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: updatedSeriesObj.title,
          coverUrl: updatedSeriesObj.coverUrl,
          description: updatedSeriesObj.description,
          category: updatedSeriesObj.category,
          subGenre: updatedSeriesObj.subGenre,
          genres: updatedSeriesObj.genres,
          domain: updatedSeriesObj.domain,
          quality: updatedSeriesObj.quality,
          vipEpisodes: updatedSeriesObj.vipEpisodes,
          vipStartEpisode: updatedSeriesObj.vipStartEpisode,
          isTrending: updatedSeriesObj.isTrending,
          hideQualityBadge: updatedSeriesObj.hideQualityBadge,
          totalSeasons: updatedSeriesObj.totalSeasons,
          seasonNumber: updatedSeriesObj.seasonNumber,
          seasonLabel: updatedSeriesObj.seasonLabel,
          isEnded: updatedSeriesObj.isEnded,
          episodeLayout: updatedSeriesObj.episodeLayout
        })
      });

      if (res.ok) {
        const data = await res.json();
        if (data.success) {
          const confirmedSeries: Series = data.series
            ? { ...data.series, episodeLayout: updatedSeriesObj.episodeLayout }
            : updatedSeriesObj;
          saveLocalSeriesSettingsOverride(savedEditingSeries.id, { ...confirmedSeries, updatedAt: new Date().toISOString() });
          setSeriesList(prev => {
            const next = prev.map(s => s.id === savedEditingSeries.id ? confirmedSeries : s);
            syncAndBroadcastSeries(next);
            return next;
          });
          setSelectedManageSeries(prev => (prev && prev.id === savedEditingSeries.id) ? confirmedSeries : prev);
          setActionSuccessMsg('✓ កែសម្រួលព័ត៌មាន និងការកំណត់រឿងភាគបានជោគជ័យ!');
          fetchAdminData(true); // Silent background sync
        } else {
          // Rollback
          setSeriesList(backupSeriesList);
          syncAndBroadcastSeries(backupSeriesList);
          setEditingSeries(savedEditingSeries);
          setActionErrorMsg(data.error || 'មានបញ្ហាកែសម្រួលរឿងភាគ។');
        }
      } else {
        // Rollback
        setSeriesList(backupSeriesList);
        syncAndBroadcastSeries(backupSeriesList);
        setEditingSeries(savedEditingSeries);
        const errData = await res.json();
        setActionErrorMsg(errData.error || 'បរាជ័យក្នុងការតភ្ជាប់ទៅកាន់ម៉ាស៊ីនមេ!');
      }
    } catch (err: any) {
      // Rollback
      setSeriesList(backupSeriesList);
      syncAndBroadcastSeries(backupSeriesList);
      setEditingSeries(savedEditingSeries);
      setActionErrorMsg(err.message || 'កំហុសបច្គេកទេស!');
    } finally {
      setSavingSeries(false);
    }
  };

  // 3c. Action: Toggle Trending (ដាក់ក្នុង / ដកចេញពី «កំពុងពេញនិយម»)
  const handleToggleTrending = async (targetSeries: Series) => {
    const newStatus = !targetSeries.isTrending;
    const updatedList = seriesList.map(s => s.id === targetSeries.id ? { ...s, isTrending: newStatus } : s);
    setSeriesList(updatedList);
    syncAndBroadcastSeries(updatedList);
    setActionSuccessMsg(newStatus ? `✓ បានដាក់រឿង "${targetSeries.title}" ទៅក្នុង «កំពុងពេញនិយម»!` : `✓ បានដក "${targetSeries.title}" ចេញពី «កំពុងពេញនិយម»!`);

    try {
      await fetch(`/api/series/${targetSeries.id}/toggle-trending?userEmail=${encodeURIComponent(adminUser?.email || '')}`, {
        method: 'PATCH'
      });
      fetchAdminData(true);
    } catch (e) {
      console.error('Error toggling trending:', e);
    }
  };

  // 3c2. Action: Toggle Ended Status (កំណត់រឿងចប់ / កំពុងផ្សាយ)
  const handleToggleEnded = async (targetSeries: Series) => {
    const newStatus = !targetSeries.isEnded;
    const updatedList = seriesList.map(s => s.id === targetSeries.id ? { ...s, isEnded: newStatus } : s);
    setSeriesList(updatedList);
    syncAndBroadcastSeries(updatedList);
    setActionSuccessMsg(newStatus ? `✓ បានកំណត់ថារឿងបានបញ្ចប់៖ "${targetSeries.title}"!` : `✓ បានប្តូរថាកំពុងផ្សាយ៖ "${targetSeries.title}"!`);

    try {
      await fetch(`/api/series/${targetSeries.id}/toggle-ended?userEmail=${encodeURIComponent(adminUser?.email || '')}`, {
        method: 'PATCH'
      });
      fetchAdminData(true);
    } catch (e) {
      console.error('Error toggling ended status:', e);
    }
  };

  // 3c. Action: Episode Editing & Metadata Updates (កែប្រែភាគ / ប្ដូរចំណងជើង និងវីដេអូ Server 1 & Server 2)
  const handleStartEditEpisode = (seriesId: string, ep: any) => {
    const s2Link = ep.serverEnglishUrl || ep.videoUrlEn || '';
    const s1Link = ep.serverKhmerUrl || (ep.videoUrl !== s2Link ? ep.videoUrl : '') || '';
    const existingRange = extractEpisodeRangeText(ep.episodeRange || ep.title);
    setEditingEpisode({
      seriesId,
      episodeNumber: ep.episodeNumber,
      title: ep.title,
      videoUrl: s1Link,
      serverKhmerUrl: s1Link,
      serverEnglishUrl: s2Link,
      videoUrlEn: s2Link,
      duration: ep.duration,
      seasonNumber: getRawSeasonString(ep) || 0
    });
    setEditEpNumber(existingRange || ep.episodeNumber);
    setEditEpTitle(ep.title);
    setEditEpVideoUrl(s1Link);
    setEditEpVideoUrlEn(s2Link);
    setEditEpDuration(ep.duration);
    setEditEpSeasonNumber(getRawSeasonString(ep) || 0);
    setUploadTargetMode('edit_episode'); // Enable chunk uploading to editEpVideoUrl!
    setActionSuccessMsg('');
    setActionErrorMsg('');
  };

  const handleSaveEpisodeUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingEpisode) return;
    setSavingEpisode(true);
    setActionErrorMsg('');
    setActionSuccessMsg('');

    const backupSeriesList = [...seriesList];
    const targetSeriesId = editingEpisode.seriesId;
    const epNum = editingEpisode.episodeNumber;
    const editEpRange = extractEpisodeRangeText(editEpNumber) || extractEpisodeRangeText(editEpTitle);
    const updatedEpNum = parseEpisodeNumberFromTitle(String(editEpNumber), parseEpisodeNumberFromTitle(editEpTitle.trim(), epNum));
    const directVideoUrl = convertToDirectStreamUrl(editEpVideoUrl.trim());
    const directVideoUrlEn = convertToDirectStreamUrl(editEpVideoUrlEn.trim());
    const trimmedEditTitle = editEpTitle.trim();
    const finalEditTitle = editEpRange
      ? (!trimmedEditTitle || /^ភាគ(?:\s*ទី)?\s*(\d+|[០-៩]+)?$/i.test(trimmedEditTitle) ? `ភាគ${editEpRange}` : toKhmerNum(trimmedEditTitle))
      : (trimmedEditTitle || formatEpisodeInputToTitle(editEpNumber, updatedEpNum));
    const normalizedEditEpSeason = normalizeSeasonInput(editEpSeasonNumber);
    const editEpSeasonLabel = getRawSeasonString(normalizedEditEpSeason) || undefined;

    // Optimistically update the episode inside the series in our local state
    const optList = seriesList.map(s => {
      if (s.id === targetSeriesId) {
        const updated = (s.episodes || []).map((ep: any) => {
          if (ep.episodeNumber === epNum) {
            return {
              ...ep,
              episodeNumber: updatedEpNum,
              episodeRange: editEpRange || undefined,
              seasonNumber: normalizedEditEpSeason,
              seasonLabel: editEpSeasonLabel,
              title: finalEditTitle,
              videoUrl: directVideoUrl || '',
              serverKhmerUrl: directVideoUrl || '',
              serverEnglishUrl: directVideoUrlEn || '',
              videoUrlEn: directVideoUrlEn || '',
              duration: editEpDuration
            };
          }
          return ep;
        }).sort((a: any, b: any) => (Number(a.episodeNumber) || 0) - (Number(b.episodeNumber) || 0));

        return {
          ...s,
          episodes: updated
        };
      }
      return s;
    });
    setSeriesList(optList);
    syncAndBroadcastSeries(optList);

    const savedEditingEpisode = editingEpisode;
    setEditingEpisode(null);
    setUploadTargetMode('new_episode'); // Reset upload system to default

    try {
      const res = await fetch(`/api/series/${targetSeriesId}/episodes/${epNum}?userEmail=${encodeURIComponent(adminUser?.email || '')}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          episodeNumber: updatedEpNum,
          episodeRange: editEpRange || undefined,
          seasonNumber: normalizedEditEpSeason,
          seasonLabel: editEpSeasonLabel,
          title: finalEditTitle,
          videoUrl: directVideoUrl || '',
          serverKhmerUrl: directVideoUrl || '',
          serverEnglishUrl: directVideoUrlEn || '',
          videoUrlEn: directVideoUrlEn || '',
          duration: editEpDuration
        })
      });

      if (res.ok) {
        const data = await res.json();
        if (data.success) {
          setActionSuccessMsg(`✓ កែសម្រួលភាគ ${epNum} នៃរឿង បានជោគជ័យ!`);
          fetchAdminData(true); // Silent background sync
        } else {
          setSeriesList(backupSeriesList);
          syncAndBroadcastSeries(backupSeriesList);
          setEditingEpisode(savedEditingEpisode);
          setUploadTargetMode('edit_episode');
          setActionErrorMsg(data.error || 'មានបញ្ហាកែសម្រួលភាគ!');
        }
      } else {
        setSeriesList(backupSeriesList);
        syncAndBroadcastSeries(backupSeriesList);
        setEditingEpisode(savedEditingEpisode);
        setUploadTargetMode('edit_episode');
        const errData = await res.json();
        setActionErrorMsg(errData.error || 'បរាជ័យក្នុងការតភ្ជាប់ទៅកាន់ម៉ាស៊ីនមេ!');
      }
    } catch (err: any) {
      setSeriesList(backupSeriesList);
      syncAndBroadcastSeries(backupSeriesList);
      setEditingEpisode(savedEditingEpisode);
      setUploadTargetMode('edit_episode');
      setActionErrorMsg(err.message || 'កំហុសបច្ចេកទេស!');
    } finally {
      setSavingEpisode(false);
    }
  };

  // 4. Action: Trigger Delete Series Confirmation
  const triggerDeleteSeriesMatch = (id: string, title: string) => {
    setDeleteSeriesId(id);
    setDeleteSeriesTitle(title);
    setDeleteTargetType('series');
    setDeleteConfirmOpen(true);
  };

  // 5. Action: Trigger Delete Episode Confirmation
  const triggerDeleteEpisodeMatch = (seriesId: string, episodeNumber: number, epTitle: string) => {
    setDeleteSeriesId(seriesId);
    setDeleteEpisodeNum(episodeNumber);
    setDeleteEpisodeTitle(epTitle);
    setDeleteTargetType('episode');
    setDeleteConfirmOpen(true);
  };

  // Central Executor: Deletion Action with Optimistic Removal
  const executeDeleteAction = async () => {
    setDeleteConfirmOpen(false);
    setActionSuccessMsg('');
    setActionErrorMsg('');

    const backupSeriesList = [...seriesList];

    if (deleteTargetType === 'series') {
      const targetId = deleteSeriesId;
      const targetTitle = deleteSeriesTitle;

      // Optimistically remove from UI
      const remainingSeries = seriesList.filter(s => s.id !== targetId);
      setSeriesList(remainingSeries);
      syncAndBroadcastSeries(remainingSeries);
      if (selectedSeriesId === targetId) {
        setSelectedSeriesId(remainingSeries[0]?.id || '');
      }

      try {
        const res = await fetch(`/api/series/${targetId}?userEmail=${encodeURIComponent(adminUser?.email || '')}`, {
          method: 'DELETE'
        });

        if (res.ok) {
          setActionSuccessMsg(`បានលុបរឿងភាគ "${targetTitle}" ចេញពីប្រព័ន្ធដោយជោគជ័យ និងជាអចិន្ត្រៃយ៍!`);
          fetchAdminData(true); // Silent background sync
        } else {
          setSeriesList(backupSeriesList);
          syncAndBroadcastSeries(backupSeriesList);
          const data = await res.json();
          setActionErrorMsg(data.error || 'លុបរឿងភាគបរាជ័យ!');
        }
      } catch (err) {
        setSeriesList(backupSeriesList);
        syncAndBroadcastSeries(backupSeriesList);
        setActionErrorMsg('មានកំហុសតភ្ជាប់ពេលលុប!');
      }
    } else if (deleteTargetType === 'episode') {
      const targetSeriesId = deleteSeriesId;
      const targetEpNum = deleteEpisodeNum;
      const targetEpTitle = deleteEpisodeTitle;

      // Optimistically remove episode from local state
      const updatedList = seriesList.map(s => {
        if (s.id === targetSeriesId) {
          const updatedEps = (s.episodes || [])
            .filter(ep => Number(ep.episodeNumber) !== Number(targetEpNum))
            .sort((a, b) => (Number(a.episodeNumber) || 0) - (Number(b.episodeNumber) || 0));
          return { ...s, episodes: updatedEps };
        }
        return s;
      });
      setSeriesList(updatedList);
      syncAndBroadcastSeries(updatedList);

      try {
        const res = await fetch(`/api/series/${targetSeriesId}/episodes/${targetEpNum}?userEmail=${encodeURIComponent(adminUser?.email || '')}`, {
          method: 'DELETE'
        });

        if (res.ok) {
          setActionSuccessMsg(`បានលុបវីដេអូភាគ "${targetEpTitle}" ចេញពីប្រព័ន្ធ និងរៀបចំលំដាប់ភាគឡើងវិញដោយជោគជ័យ!`);
          fetchAdminData(true); // Silent background sync
        } else {
          setSeriesList(backupSeriesList);
          syncAndBroadcastSeries(backupSeriesList);
          const data = await res.json();
          setActionErrorMsg(data.error || 'លុបភាគបរាជ័យ!');
        }
      } catch (err) {
        setSeriesList(backupSeriesList);
        syncAndBroadcastSeries(backupSeriesList);
        setActionErrorMsg('មានកំហុសតភ្ជាប់ពេលលុបភាគ!');
      }
    }

    // Reset delete target states
    setDeleteTargetType(null);
    setDeleteSeriesId('');
    setDeleteSeriesTitle('');
    setDeleteEpisodeNum(null);
    setDeleteEpisodeTitle('');
  };

  // Helper to optimistically merge a newly activated VIP subscription into admin & client local state immediately
  const applyOptimisticActivatedSubscription = (newSub: any) => {
    if (!newSub || !newSub.userId) return;
    const targetVariants = new Set(getAdminPhoneIdentifierVariants(newSub.userId));
    for (const v of getAdminPhoneIdentifierVariants(newSub.phone)) targetVariants.add(v);
    for (const v of getAdminPhoneIdentifierVariants(newSub.email)) targetVariants.add(v);

    setSubscribersList(prev => {
      const filtered = prev.filter(s => {
        const sVariants = [
          ...getAdminPhoneIdentifierVariants(s?.userId),
          ...getAdminPhoneIdentifierVariants(s?.phone)
        ];
        return !sVariants.some(v => targetVariants.has(v));
      });
      const updated = sortVipSubscribersNewestFirst([newSub, ...filtered]);
      try {
        localStorage.setItem('chakrapp_admin_cached_subscribers', JSON.stringify(updated));
      } catch (_) {}
      return updated;
    });

    try {
      const bc = new BroadcastChannel('chakrapp_oauth_channel');
      bc.postMessage({ type: 'VIP_ACTIVATED', subscription: newSub });
      setTimeout(() => bc.close(), 200);
      localStorage.setItem('chakrapp_oauth_event', JSON.stringify({ type: 'VIP_ACTIVATED', subscription: newSub, _ts: Date.now() }));
    } catch (_) {}
  };

  // 6. Action: Manual VIP Activation for users
  const handleManualSubActivation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualUserId.trim()) {
      setActionErrorMsg('សូមបំពេញ UserId, Email, លេខទូរស័ព្ទ ឬ Chakra ID របស់អតិថិជន!');
      return;
    }

    const cleanTarget = manualUserId.trim();
    const matchedU = usersList.find((u: any) => {
      const targetLower = cleanTarget.toLowerCase();
      return (
        (u.email || '').toLowerCase().trim() === targetLower ||
        (u.chakraId || '').toLowerCase().trim() === targetLower ||
        (u.phone || '').trim() === cleanTarget ||
        (u.name || '').toLowerCase().trim() === targetLower
      );
    });
    const finalUsername =
      manualUsername.trim() ||
      matchedU?.name ||
      matchedU?.email?.split('@')[0] ||
      cleanTarget.split('@')[0] ||
      'សមាជិក VIP';
    const finalPhone = manualPhone.trim() || matchedU?.phone || '';
    const planLabel =
      manualDays === 360
        ? '១២ ខែ (៣៦០ ថ្ងៃ)'
        : manualDays === 180
          ? '៦ ខែ (១៨០ ថ្ងៃ)'
          : `${manualDays} ថ្ងៃ`;

    setActivatingSub(true);
    setActionSuccessMsg('');
    setActionErrorMsg('');

    try {
      const txCode = `ADMIN-${manualDays}D-${Date.now().toString(36).toUpperCase()}`;
      const res = await fetch(`/api/admin/subscribers/activate-manual?userEmail=${encodeURIComponent(adminUser?.email || '')}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userId: cleanTarget,
          username: finalUsername,
          phone: finalPhone,
          days: manualDays,
          transactionCode: txCode
        })
      });

      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        if (data?.subscription) {
          applyOptimisticActivatedSubscription(data.subscription);
        }
        setActionSuccessMsg(`បានបើក VIP ជូនគណនី "${finalUsername}" រយៈពេល ${planLabel} រួចជាស្រេច!`);
        setManualUserId('');
        setManualUsername('');
        setManualPhone('');
        setManualDays(30);
        fetchAdminData(true);
      } else {
        setActionErrorMsg(data.error || 'បើកសមាជិកភាពបរាជ័យ!');
      }
    } catch (err) {
      setActionErrorMsg('កំហុសតភ្ជាប់ទៅកាន់ប្រព័ន្ធ!');
    } finally {
      setActivatingSub(false);
    }
  };

  // Quick VIP Activation from User Accounts / Subscribers table (supports 30 days, 6 months = 180 days, 12 months = 360 days)
  const handleQuickActivateVip = async (user: any, days: number = 30) => {
    const displayName = user.name || user.username || user.email?.split('@')[0] || user.userId?.split('@')[0] || 'សមាជិក';
    const targetId = user.email || user.userId || user.chakraId || user.phone || '';
    if (!targetId) return;

    const planLabel =
      days === 360
        ? '១២ ខែ (៣៦០ ថ្ងៃ)'
        : days === 180
          ? '៦ ខែ (១៨០ ថ្ងៃ)'
          : `${days} ថ្ងៃ`;

    setActivatingSub(true);
    setActionSuccessMsg('');
    setActionErrorMsg('');

    try {
      const txCode = `ADMIN-${days}D-${Date.now().toString(36).toUpperCase()}`;
      const res = await fetch(`/api/admin/subscribers/activate-manual?userEmail=${encodeURIComponent(adminUser?.email || '')}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userId: String(targetId).trim(),
          username: String(displayName).trim(),
          phone: user.phone || '',
          days,
          transactionCode: txCode
        })
      });

      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        if (data?.subscription) {
          applyOptimisticActivatedSubscription(data.subscription);
        }
        setActionSuccessMsg(`បានបើក VIP រយៈពេល ${planLabel} ជូនគណនី "${displayName}" រួចជាស្រេច!`);
        fetchAdminData(true);
      } else {
        setActionErrorMsg(data.error || 'បើកសមាជិកភាពបរាជ័យ!');
      }
    } catch (err) {
      setActionErrorMsg('កំហុសតភ្ជាប់ទៅកាន់ប្រព័ន្ធ!');
    } finally {
      setActivatingSub(false);
    }
  };

  // Freely adjust VIP days (+30 / -30) for any account in Admin without rapid-click blocking
  const handleAdjustVipDays = async (user: any, deltaDays: number) => {
    const displayName = user.name || user.username || user.email?.split('@')[0] || user.userId?.split('@')[0] || 'សមាជិក';
    const targetId = user.email || user.userId || user.chakraId || user.phone || '';
    if (!targetId || !Number.isInteger(deltaDays) || deltaDays === 0) return;

    setActivatingSub(true);
    setActionSuccessMsg('');
    setActionErrorMsg('');

    try {
      const txCode = `ADMIN-ADJ-${deltaDays > 0 ? 'PLUS' : 'MINUS'}${Math.abs(deltaDays)}D-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).slice(2, 5).toUpperCase()}`;
      const res = await fetch(`/api/admin/subscribers/adjust-days?userEmail=${encodeURIComponent(adminUser?.email || '')}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userId: String(targetId).trim(),
          username: String(displayName).trim(),
          phone: user.phone || '',
          deltaDays,
          transactionCode: txCode
        })
      });

      const data = await res.json().catch(() => ({}));
      if (res.ok && data?.success) {
        const targetVariants = new Set([
          ...getAdminPhoneIdentifierVariants(targetId),
          ...getAdminPhoneIdentifierVariants(user.phone),
          ...getAdminPhoneIdentifierVariants(user.email),
          ...getAdminPhoneIdentifierVariants(user.chakraId)
        ]);

        if (data.revoked) {
          setSubscribersList(prev => {
            const next = prev.filter(s => {
              const sVariants = [
                ...getAdminPhoneIdentifierVariants(s?.userId),
                ...getAdminPhoneIdentifierVariants(s?.phone),
                ...getAdminPhoneIdentifierVariants(s?.email)
              ];
              return !sVariants.some(v => targetVariants.has(v));
            });
            try { localStorage.setItem('chakrapp_admin_cached_subscribers', JSON.stringify(next)); } catch (_) {}
            return next;
          });
          setUsersList(prev =>
            prev.map(u => {
              const uVariants = [
                ...getAdminPhoneIdentifierVariants(u?.email),
                ...getAdminPhoneIdentifierVariants(u?.phone),
                ...getAdminPhoneIdentifierVariants(u?.chakraId)
              ];
              if (uVariants.some(v => targetVariants.has(v))) {
                return { ...u, isVip: false, isSubscribed: false, subscriptionStatus: 'none', subscriptionInfo: { status: 'none', expiresAt: '', timeLeftSeconds: 0 } };
              }
              return u;
            })
          );
          try {
            const bc = new BroadcastChannel('chakrapp_oauth_channel');
            bc.postMessage({ type: 'VIP_REVOKED', userId: String(targetId).trim() });
            setTimeout(() => bc.close(), 200);
            localStorage.setItem('chakrapp_oauth_event', JSON.stringify({ type: 'VIP_REVOKED', userId: String(targetId).trim(), _ts: Date.now() }));
          } catch (_) {}
        } else if (data.subscription) {
          applyOptimisticActivatedSubscription(data.subscription);
          setUsersList(prev =>
            prev.map(u => {
              const uVariants = [
                ...getAdminPhoneIdentifierVariants(u?.email),
                ...getAdminPhoneIdentifierVariants(u?.phone),
                ...getAdminPhoneIdentifierVariants(u?.chakraId)
              ];
              if (uVariants.some(v => targetVariants.has(v))) {
                const expMs = new Date(data.subscription.expiresAt).getTime();
                const timeLeftSeconds = Math.max(0, Math.floor((expMs - Date.now()) / 1000));
                return {
                  ...u,
                  isVip: true,
                  isSubscribed: true,
                  subscriptionStatus: 'active',
                  subscriptionInfo: { status: 'active', expiresAt: data.subscription.expiresAt, timeLeftSeconds }
                };
              }
              return u;
            })
          );
        }

        setActionSuccessMsg(
          data.message ||
            (deltaDays > 0
              ? `បានបូក +${deltaDays} ថ្ងៃជូន "${displayName}" រួចរាល់!`
              : `បានដក -${Math.abs(deltaDays)} ថ្ងៃពី "${displayName}" រួចរាល់!`)
        );
        fetchAdminData(true);
      } else {
        setActionErrorMsg(data.error || 'កែសម្រួលចំនួនថ្ងៃ VIP បរាជ័យ!');
      }
    } catch (err) {
      setActionErrorMsg('កំហុសតភ្ជាប់ទៅកាន់ប្រព័ន្ធ!');
    } finally {
      setActivatingSub(false);
    }
  };

  // Action: Delete VIP subscription of any user
  const handleDeleteVip = (userId: string, username: string) => {
    if (!userId) return;
    setVipDeleteUserId(userId);
    setVipDeleteUsername(username || userId);
    setVipDeleteConfirmOpen(true);
  };

  const executeDeleteVip = async () => {
    if (!vipDeleteUserId) return;
    const targetId = vipDeleteUserId;
    const displayName = vipDeleteUsername || targetId;

    setDeletingVip(true);
    setActionSuccessMsg('');
    setActionErrorMsg('');
    setVipDeleteConfirmOpen(false);

    try {
      const res = await fetch(`/api/admin/subscribers/delete-vip?userEmail=${encodeURIComponent(adminUser?.email || '')}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId: targetId })
      });

      if (res.ok) {
        try {
          const lowerTarget = targetId.trim().toLowerCase();
          const rawUser = localStorage.getItem('chakrapp_google_user');
          if (rawUser) {
            const parsedUser = JSON.parse(rawUser);
            const uEmail = (parsedUser.email || '').toLowerCase().trim();
            const uPhone = (parsedUser.phone || '').toLowerCase().trim();
            const uChakra = (parsedUser.chakraId || '').toLowerCase().trim();
            const uName = (parsedUser.name || '').toLowerCase().trim();
            if (uEmail === lowerTarget || uPhone === lowerTarget || uChakra === lowerTarget || uName === lowerTarget) {
              localStorage.removeItem('chakrapp_cached_sub');
              parsedUser.isVip = false;
              parsedUser.isSubscribed = false;
              parsedUser.subscriptionStatus = 'none';
              parsedUser.subscriptionInfo = { status: 'none', expiresAt: '', timeLeftSeconds: 0 };
              localStorage.setItem('chakrapp_google_user', JSON.stringify(parsedUser));
            }
          }
          const bc = new BroadcastChannel('chakrapp_oauth_channel');
          bc.postMessage({ type: 'VIP_REVOKED', userId: targetId });
          setTimeout(() => bc.close(), 200);
          localStorage.setItem('chakrapp_oauth_event', JSON.stringify({ type: 'VIP_REVOKED', userId: targetId, _ts: Date.now() }));
        } catch (_) {}

        setActionSuccessMsg(`បានលុបសមាជិកភាព VIP របស់គណនី "${displayName}" រួចរាល់!`);
        fetchAdminData();
      } else {
        const data = await res.json();
        setActionErrorMsg(data.error || 'លុបសមាជិកភាព VIP បរាជ័យ!');
      }
    } catch (err) {
      setActionErrorMsg('កំហុសតភ្ជាប់ទៅកាន់ម៉ាស៊ីនមេ!');
    } finally {
      setDeletingVip(false);
      setVipDeleteUserId('');
      setVipDeleteUsername('');
    }
  };

  // 7. Action: Update Admin Credentials Settings
  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newUsername) {
      setActionErrorMsg('សូមបំពេញ Username ថ្មី!');
      return;
    }
    if (newPassword) {
      if (newPassword.length < 6) {
        setActionErrorMsg('លេខសម្ងាត់ Admin ត្រូវតែមានយ៉ាងហោចណាស់ ៦ តួអក្សរ!');
        return;
      }
      if (newPassword !== confirmPassword) {
        setActionErrorMsg('លេខសម្ងាត់ទាំងពីរមិនដូចគ្នាទេ!');
        return;
      }
    }

    setUpdatingSettings(true);
    setActionSuccessMsg('');
    setActionErrorMsg('');

    try {
      const res = await fetch(`/api/admin/settings?userEmail=${encodeURIComponent(adminUser?.email || '')}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: newUsername.trim(),
          password: newPassword,
          customAppUrl: customAppUrl.trim()
        })
      });

      const data = await res.json();
      if (res.ok && data.success) {
        setActionSuccessMsg('កែប្រែគណនី Admin និងតំណភ្ជាប់វេបសាយក្នុង MongoDB Atlas ជោគជ័យ!');
        setNewPassword('');
        setConfirmPassword('');
        
        // Update user state context offline name
        if (adminUser) {
          const updated = { ...adminUser, name: newUsername.trim() };
          setAdminUser(updated);
          localStorage.setItem('chakrapp_admin_user', JSON.stringify(updated));
        }
      } else {
        setActionErrorMsg(data.error || 'បរាជ័យក្នុងការរក្សាទុក!');
      }
    } catch (err) {
      setActionErrorMsg('កំហុសតភ្ជាប់ទៅកាន់ម៉ាស៊ីនបម្រើ!');
    } finally {
      setUpdatingSettings(false);
    }
  };

  // 7b. Action: Update ABA PayWay Payment Links (1m: $1.99/30d, 6m: $9.99/6x30d, 12m: $19.99/12x30d)
  const handleSaveAbaLink = async (e: React.FormEvent) => {
    e.preventDefault();
    setUpdatingAbaLink(true);
    setActionSuccessMsg('');
    setActionErrorMsg('');

    const payload = {
      abaPaymentLink: abaPaymentLink.trim(),
      abaPaymentLink6Months: abaPaymentLink6Months.trim(),
      abaPaymentLink12Months: abaPaymentLink12Months.trim()
    };

    try {
      localStorage.setItem('chakrapp_aba_links_backup', JSON.stringify(payload));
    } catch (_) {}

    try {
      const res = await fetch(`/api/admin/settings-aba?userEmail=${encodeURIComponent(adminUser?.email || '')}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });

      const data = await res.json();
      if (res.ok && data.success) {
        setActionSuccessMsg('បានរក្សាទុកតំណភ្ជាប់ ABA PayWay ទាំង ៣ កញ្ចប់ ($1.99 / $9.99 / $18.99) ជោគជ័យ!');
      } else {
        setActionErrorMsg(data.error || 'លុប/កែប្រែតំណភ្ជាប់ ABA បរាជ័យ!');
      }
    } catch (err) {
      setActionErrorMsg('កំហុសតភ្ជាប់ទៅកាន់ម៉ាស៊ីនបម្រើ!');
    } finally {
      setUpdatingAbaLink(false);
    }
  };

  // 7c. Action: Verify 6-Digit PayWay PIN
  const handleVerifyPaywayPin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!paywayPinInput.trim()) {
      setPaywayPinError('សូមបញ្ចូលលេខសម្ងាត់ ៦ខ្ទង់!');
      return;
    }
    setPaywayPinVerifying(true);
    setPaywayPinError('');

    try {
      const res = await fetch(`/api/admin/payway-pin/verify?userEmail=${encodeURIComponent(adminUser?.email || '')}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pin: paywayPinInput.trim() })
      });

      const data = await res.json();
      if (res.ok && data.success) {
        setPaywayUnlocked(true);
        setShowPaywayPinModal(false);
        setPaywayPinInput('');
        setPaywayPinError('');
        setPaywayPinAttemptsLeft(null);
        setPaywayPinIsLocked(false);
      } else {
        setPaywayPinError(data.error || 'លេខសម្ងាត់មិនត្រឹមត្រូវ!');
        if (data.attemptsLeft !== undefined) {
          setPaywayPinAttemptsLeft(data.attemptsLeft);
        }
        if (data.isLocked) {
          setPaywayPinIsLocked(true);
        }
      }
    } catch (err) {
      setPaywayPinError('មានបញ្ហាក្នុងការភ្ជាប់ទៅកាន់ម៉ាស៊ីនមេ!');
    } finally {
      setPaywayPinVerifying(false);
    }
  };

  // 7d. Action: Change 6-Digit PayWay PIN
  const handleChangePaywayPin = async (e: React.FormEvent) => {
    e.preventDefault();
    setChangePinMsg('');
    setChangePinErr('');

    if (!currentPinInput.trim()) {
      setChangePinErr('សូមបញ្ចូលលេខសម្ងាត់ចាស់!');
      return;
    }
    if (!/^\d{6}$/.test(newPinInput.trim())) {
      setChangePinErr('លេខសម្ងាត់ថ្មីត្រូវតែជាលេខ ៦ ខ្ទង់ (0-9)!');
      return;
    }
    if (newPinInput.trim() !== confirmNewPinInput.trim()) {
      setChangePinErr('លេខសម្ងាត់ថ្មី និងការបញ្ជាក់លេខសម្ងាត់មិនត្រូវគ្នាឡើយ!');
      return;
    }

    setChangingPin(true);
    try {
      const res = await fetch(`/api/admin/payway-pin/change?userEmail=${encodeURIComponent(adminUser?.email || '')}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          currentPin: currentPinInput.trim(),
          newPin: newPinInput.trim()
        })
      });

      const data = await res.json();
      if (res.ok && data.success) {
        setChangePinMsg('បានផ្លាស់ប្ដូរលេខសម្ងាត់ ៦ខ្ទង់ PayWay ដោយជោគជ័យ!');
        setCurrentPinInput('');
        setNewPinInput('');
        setConfirmNewPinInput('');
      } else {
        setChangePinErr(data.error || 'ផ្លាស់ប្ដូរលេខសម្ងាត់បរាជ័យ!');
      }
    } catch (err) {
      setChangePinErr('មានបញ្ហាក្នុងការភ្ជាប់ទៅកាន់ម៉ាស៊ីនមេ!');
    } finally {
      setChangingPin(false);
    }
  };

  // Sync / Reconnect Telegram Bot and refresh status
  const handleSyncTelegramWebhook = async (mode: 'polling' | 'webhook' = 'polling', customUrl?: string) => {
    setSyncingTelegram(true);
    setActionSuccessMsg('');
    setActionErrorMsg('');
    try {
      const res = await fetch(`/api/admin/telegram-sync?userEmail=${encodeURIComponent(adminUser?.email || '')}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode, customUrl })
      });
      const data = await res.json();
      if (res.ok && data.success) {
        setActionSuccessMsg(data.message || '✓ បានភ្ជាប់ និងតេស្តប្រព័ន្ធ Telegram Bot រួចរាល់!');
        // Refresh full status
        const statusRes = await fetch(`/api/admin/telegram-status?userEmail=${encodeURIComponent(adminUser?.email || '')}&_t=${Date.now()}`);
        if (statusRes.ok) {
          const freshData = await statusRes.json();
          setTelegramStatus(freshData);
        } else {
          setTelegramStatus(data);
        }
      } else {
        setActionErrorMsg(data.error || 'បរាជ័យក្នុងការតភ្ជាប់ Telegram Bot!');
      }
    } catch (err) {
      setActionErrorMsg('កំហុសតភ្ជាប់ទៅកាន់ម៉ាស៊ីនបម្រើ!');
    } finally {
      setSyncingTelegram(false);
    }
  };

  // Loading Splash Screen during active session verification
  if (loadingAuth) {
    return (
      <div 
        className={`min-h-screen flex flex-col items-center justify-center p-6 gap-3 relative overflow-hidden transition-all duration-300 ${
          appTheme === 'cosmic' 
            ? 'text-zinc-100 bg-[#0e0f2b]' 
            : appTheme === 'dark'
              ? 'text-zinc-100 bg-[#0a0a0a]'
              : 'text-zinc-900 bg-[#f4f5f8]'
        }`}
        style={{
          backgroundImage: appTheme === 'cosmic'
            ? `linear-gradient(to bottom, rgba(14, 15, 43, 0.72), rgba(6, 7, 21, 0.94)), url(${backgroundImages[activeBg] || crystalWaterBg})`
            : appTheme === 'dark'
              ? `linear-gradient(to bottom, rgba(10, 10, 10, 0.78), rgba(5, 5, 5, 0.96)), url(${backgroundImages[activeBg] || crystalWaterBg})`
              : `linear-gradient(to bottom, rgba(244, 245, 248, 0.45), rgba(244, 245, 248, 0.65)), url(${backgroundImages[activeBg] || crystalWaterBg})`,
          backgroundSize: 'cover',
          backgroundPosition: 'center',
          backgroundAttachment: 'fixed',
          backgroundRepeat: 'no-repeat'
        }}
      >
        {/* Absolute Ambient Glow Orbs */}
        <div className={`fixed inset-0 pointer-events-none overflow-hidden z-0 transition-opacity duration-500 ${
          appTheme === 'light' ? 'opacity-20' : 'opacity-30'
        }`}>
          <div className="absolute top-[-10%] left-[-10%] w-[50%] h-[50%] rounded-full bg-cyan-500/10 blur-[80px]" />
          <div className="absolute bottom-[-10%] right-[-10%] w-[60%] h-[60%] rounded-full bg-purple-500/10 blur-[80px]" />
        </div>

        <Loader2 className="w-8 h-8 text-red-650 animate-spin relative z-10" />
      </div>
    );
  }

  // Username/Password Secured form logic
  if (!adminUser) {
    return (
      <div 
        className={`min-h-screen flex items-center justify-center p-4 antialiased relative overflow-hidden transition-all duration-300 ${
          appTheme === 'cosmic' 
            ? 'text-zinc-100 bg-[#0e0f2b]' 
            : appTheme === 'dark'
              ? 'text-zinc-100 bg-[#0a0a0a]'
              : 'text-zinc-900 bg-[#f4f5f8]'
        }`}
        style={{
          backgroundImage: appTheme === 'cosmic'
            ? `linear-gradient(to bottom, rgba(14, 15, 43, 0.72), rgba(6, 7, 21, 0.94)), url(${backgroundImages[activeBg] || crystalWaterBg})`
            : appTheme === 'dark'
              ? `linear-gradient(to bottom, rgba(10, 10, 10, 0.78), rgba(5, 5, 5, 0.96)), url(${backgroundImages[activeBg] || crystalWaterBg})`
              : `linear-gradient(to bottom, rgba(244, 245, 248, 0.45), rgba(244, 245, 248, 0.65)), url(${backgroundImages[activeBg] || crystalWaterBg})`,
          backgroundSize: 'cover',
          backgroundPosition: 'center',
          backgroundAttachment: 'fixed',
          backgroundRepeat: 'no-repeat'
        }}
      >
        {/* Absolute Ambient Glow Orbs */}
        <div className={`fixed inset-0 pointer-events-none overflow-hidden z-0 transition-opacity duration-500 ${
          appTheme === 'light' ? 'opacity-20' : 'opacity-30'
        }`}>
          <div className="absolute top-[-10%] left-[-10%] w-[50%] h-[50%] rounded-full bg-cyan-500/10 blur-[80px]" />
          <div className="absolute bottom-[-10%] right-[-10%] w-[60%] h-[60%] rounded-full bg-purple-500/10 blur-[80px]" />
        </div>

        <div className={`relative z-10 w-full max-w-md rounded-2xl shadow-2xl p-6 sm:p-8 space-y-6 border transition-all ${
          appTheme === 'light'
            ? 'bg-white/75 backdrop-blur-md border-zinc-200/80 text-zinc-900 shadow-zinc-200/50'
            : appTheme === 'cosmic'
              ? 'bg-[#0f113a]/75 backdrop-blur-md border-cyan-500/10 text-white shadow-black/20'
              : 'bg-zinc-900/75 backdrop-blur-md border-zinc-800/40 text-zinc-100 shadow-black/30'
        }`}>
          <div className="text-center space-y-2">
            <div className="mx-auto w-12 h-12 bg-red-600/10 text-red-500 border border-red-500/20 rounded-xl flex items-center justify-center">
              <Lock className="w-6 h-6 animate-pulse" />
            </div>
            <h2 className="text-xl font-bold font-sans">my account 168</h2>
          </div>

          <form onSubmit={handleAdminCredentialLogin} className="space-y-4">
            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-zinc-350">លេខទូរសព្ទ</label>
              <input 
                type="text"
                required
                placeholder="បញ្ចូលលេខទូរសព្ទ..."
                value={loginUsername}
                onChange={(e) => setLoginUsername(e.target.value)}
                className="w-full px-4 py-3 bg-zinc-950 border border-zinc-800 rounded-xl text-white placeholder-zinc-750 text-sm focus:outline-none focus:border-red-650 transition-colors"
              />
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-zinc-350">លេខសម្ងាត់</label>
              <input 
                type="password"
                required
                placeholder="បញ្ចូលលេខសម្ងាត់..."
                value={loginPassword}
                onChange={(e) => setLoginPassword(e.target.value)}
                className="w-full px-4 py-3 bg-zinc-950 border border-zinc-800 rounded-xl text-white placeholder-zinc-750 text-sm focus:outline-none focus:border-red-650 transition-colors"
              />
            </div>

            {authError && (
              <div className="p-3 text-xs text-red-500 bg-red-950/25 border border-red-900/35 rounded-xl leading-relaxed flex gap-2">
                <AlertTriangle className="w-5 h-5 flex-shrink-0 text-red-500" />
                <span>{authError}</span>
              </div>
            )}

            <button
              id="admin-login-submit"
              type="submit"
              className="w-full py-3 bg-red-650 hover:bg-red-600 text-white font-black text-sm rounded-xl transition-all shadow-lg cursor-pointer"
            >
              ផ្ទៀងផ្ទាត់ និងចូលគ្រប់គ្រង ➔
            </button>
          </form>

          <div className="relative flex py-2 items-center">
            <div className="flex-grow border-t border-zinc-800"></div>
            <span className="flex-shrink mx-4 text-[10px] font-sans font-semibold text-zinc-500">
              ឬតភ្ជាប់ជាមួយ
            </span>
            <div className="flex-grow border-t border-zinc-800"></div>
          </div>

          <button
            type="button"
            onClick={handleGoogleSignIn}
            className="w-full py-3 flex items-center justify-center gap-3 rounded-xl border border-zinc-800 hover:bg-zinc-900 text-white bg-zinc-950 shadow-inner font-sans text-xs cursor-pointer transition-all active:scale-[0.98]"
          >
            <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none">
              <path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" fill="#4285F4"/>
              <path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#34A853"/>
              <path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z" fill="#FBBC05"/>
              <path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z" fill="#EA4335"/>
            </svg>
            <span className="font-bold">Continue with <span className="text-[#c19a49] font-black">Google</span></span>
          </button>


          <div className="text-center">
            <span className="text-[10px] text-zinc-650 lowercase font-mono">
              chakrapp secure verification server - v2.0
            </span>
          </div>
        </div>

        {googleSimulated && (
          <div className="fixed inset-0 z-[99999] flex items-center justify-center p-4 bg-black/80 backdrop-blur-md">
            <div className="w-full max-w-sm p-6 bg-zinc-900 border border-zinc-800 rounded-2xl shadow-2xl space-y-4 text-zinc-100">
              <div className="flex justify-between items-center">
                <h3 className="text-sm font-bold text-white flex items-center gap-2">
                  <span className="w-2.5 h-2.5 rounded-full bg-yellow-500 animate-pulse" />
                  Google Simulator (Sandbox Mode)
                </h3>
                <button 
                  onClick={() => setGoogleSimulated(false)}
                  className="p-1 hover:bg-zinc-800 rounded-lg text-zinc-400 hover:text-white transition-colors"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              
              <p className="text-xs text-zinc-400 leading-relaxed font-sans">
                * Real Google credentials (GOOGLE_CLIENT_ID & SECRET) are not yet configured in the environment settings of this server.
                <br/><br/>
                Please simulate connecting below using your admin Gmail account (e.g. <strong>ppor68566@gmail.com</strong>) to log in instantly.
              </p>

              <form onSubmit={handleGoogleDirectLogin} className="space-y-3 pt-2">
                <div className="space-y-1">
                  <label className="block text-[10px] font-bold text-zinc-500 uppercase">Gmail Address</label>
                  <input 
                    type="email"
                    required
                    placeholder="e.g. ppor68566@gmail.com"
                    value={simulatedGmail}
                    onChange={(e) => setSimulatedGmail(e.target.value)}
                    className="w-full px-3.5 py-2.5 bg-zinc-950 border border-zinc-850 rounded-xl text-sm text-white placeholder-zinc-700 focus:outline-none focus:border-red-650"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-[10px] font-bold text-zinc-500 uppercase">Display Name</label>
                  <input 
                    type="text"
                    placeholder="e.g. Administrator"
                    value={simulatedName}
                    onChange={(e) => setSimulatedName(e.target.value)}
                    className="w-full px-3.5 py-2.5 bg-zinc-950 border border-zinc-850 rounded-xl text-sm text-white placeholder-zinc-700 focus:outline-none focus:border-red-650"
                  />
                </div>
                <button
                  type="submit"
                  className="w-full py-2.5 bg-red-650 hover:bg-red-600 text-white text-xs font-bold rounded-xl transition-colors cursor-pointer"
                >
                  ភ្ជាប់គណនី និងចូលគ្រប់គ្រង ➔
                </button>
              </form>
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div 
      className={`min-h-screen flex flex-col selection:bg-red-650 selection:text-white antialiased font-sans relative overflow-x-hidden transition-all duration-300 ${
        appTheme === 'cosmic' 
          ? 'text-zinc-100 bg-[#0e0f2b]' 
          : appTheme === 'dark'
            ? 'text-zinc-100 bg-[#0a0a0a]'
            : 'text-zinc-900 bg-[#f4f5f8]'
      }`}
      style={{
        backgroundImage: appTheme === 'cosmic'
          ? `linear-gradient(to bottom, rgba(14, 15, 43, 0.72), rgba(6, 7, 21, 0.94)), url(${backgroundImages[activeBg] || crystalWaterBg})`
          : appTheme === 'dark'
            ? `linear-gradient(to bottom, rgba(10, 10, 10, 0.78), rgba(5, 5, 5, 0.96)), url(${backgroundImages[activeBg] || crystalWaterBg})`
            : `linear-gradient(to bottom, rgba(244, 245, 248, 0.45), rgba(244, 245, 248, 0.65)), url(${backgroundImages[activeBg] || crystalWaterBg})`,
        backgroundSize: 'cover',
        backgroundPosition: 'center',
        backgroundAttachment: 'fixed',
        backgroundRepeat: 'no-repeat'
      }}
    >
      {/* Absolute Ambient Glow Orbs */}
      <div className={`fixed inset-0 pointer-events-none overflow-hidden z-0 transition-opacity duration-500 ${
        appTheme === 'light' ? 'opacity-20' : 'opacity-30'
      }`}>
        <div className="absolute top-[-10%] left-[-10%] w-[50%] h-[50%] rounded-full bg-cyan-500/10 blur-[80px]" />
        <div className="absolute bottom-[-10%] right-[-10%] w-[60%] h-[60%] rounded-full bg-purple-500/10 blur-[80px]" />
      </div>
      
      {/* Admin Navbar */}
      <header className={`sticky top-0 z-45 backdrop-blur-md transition-all duration-300 border-b relative ${
        appTheme === 'cosmic'
          ? 'bg-[#0e0f2b]/85 border-white/[0.04]'
          : appTheme === 'dark'
            ? 'bg-[#0a0a0a]/90 border-zinc-900'
            : 'bg-white/90 border-zinc-200/80 shadow-sm'
      }`}>
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-3.5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          
          <div className="flex items-center gap-2.5">
            <div className="p-2 bg-red-650 rounded-xl text-white">
              <Database className="w-5 m-0.5 h-5" />
            </div>
            <div>
              <span className="text-sm font-black text-white block leading-none font-sans flex items-center gap-2">
                <span>ចក្រភព ADMIN-CENTER</span>
                <span className="text-[10px] bg-red-600/30 text-red-300 border border-red-500/30 px-1.5 py-0.2 rounded font-mono font-bold">
                  សរុប {seriesList.length} រឿង
                </span>
              </span>
              <span className="text-[9px] text-zinc-450 block mt-1 uppercase font-mono font-bold tracking-wider">MongoDB Cloud Secure Database</span>
            </div>
          </div>

          <div className="flex flex-col md:flex-row items-stretch md:items-center gap-3.5 flex-wrap">
            
            {/* Tab navigation switch - 3 Content Sections (Aligned 1-to-1 with Frontend order: ai -> series -> recap) */}
            <div className="flex bg-zinc-950 border border-zinc-850 p-1 rounded-xl flex-wrap gap-1 items-center shadow-lg shadow-black/40">
              <span className="text-[11px] uppercase tracking-wider font-sans font-black text-zinc-400 px-2 border-r border-zinc-850 hidden xl:inline">📺 ផ្នែករឿង</span>
              
              <button
                onClick={() => handleSelectMediaTab('ai')}
                className={`flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 text-xs sm:text-sm font-bold rounded-lg cursor-pointer transition-all ${
                  activeTab === 'ai' ? 'bg-teal-600 text-white shadow font-black' : 'text-zinc-300 hover:text-white'
                }`}
                title="ផ្ទាំងគ្រប់គ្រងរឿងអេអាយ"
              >
                <Radio className="w-3.5 h-3.5 text-teal-400" />
                <span>🤖 រឿងអេអាយ</span>
                <span className={`text-[11px] px-1.5 py-0.5 rounded font-mono font-bold ${activeTab === 'ai' ? 'bg-black/30 text-white' : 'bg-zinc-850 text-zinc-300'}`}>
                  {seriesList.filter(s => getSeriesDomain(s) === 'ai').length}
                </span>
              </button>

              <button
                onClick={() => handleSelectMediaTab('series')}
                className={`flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 text-xs sm:text-sm font-bold rounded-lg cursor-pointer transition-all ${
                  activeTab === 'series' || activeTab === 'content' ? 'bg-emerald-600 text-white shadow font-black' : 'text-zinc-300 hover:text-white'
                }`}
                title="ផ្ទាំងគ្រប់គ្រងរឿងនិយាយខ្មែរ"
              >
                <Tv className="w-3.5 h-3.5 text-emerald-400" />
                <span>🎙️ រឿងនិយាយខ្មែរ</span>
                <span className={`text-[11px] px-1.5 py-0.5 rounded font-mono font-bold ${activeTab === 'series' || activeTab === 'content' ? 'bg-black/30 text-white' : 'bg-zinc-850 text-zinc-300'}`}>
                  {seriesList.filter(s => getSeriesDomain(s) === 'series').length}
                </span>
              </button>

              <button
                onClick={() => handleSelectMediaTab('recap')}
                className={`flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 text-xs sm:text-sm font-bold rounded-lg cursor-pointer transition-all ${
                  activeTab === 'recap' ? 'bg-purple-600 text-white shadow font-black' : 'text-zinc-300 hover:text-white'
                }`}
                title="ផ្ទាំងគ្រប់គ្រងសម្រាយរឿង"
              >
                <Sparkles className="w-3.5 h-3.5 text-purple-400" />
                <span>🎧 សម្រាយរឿង</span>
                <span className={`text-[11px] px-1.5 py-0.5 rounded font-mono font-bold ${activeTab === 'recap' ? 'bg-black/30 text-white' : 'bg-zinc-850 text-zinc-300'}`}>
                  {seriesList.filter(s => getSeriesDomain(s) === 'recap').length}
                </span>
              </button>
            </div>

            {/* Separated Panel - VIP, Accounts, Settings */}
            <div className="flex bg-zinc-950 border border-zinc-850 p-1 rounded-xl gap-1 items-center shadow-lg shadow-black/40">
              <span className="text-[9px] uppercase tracking-wider font-sans font-black text-zinc-500 px-2 border-r border-zinc-850 hidden xl:inline">🛠️ ប្រព័ន្ធ</span>

              <button
                onClick={() => setActiveTab('subscribers')}
                className={`flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 text-xs font-bold rounded-lg cursor-pointer transition-all ${
                  activeTab === 'subscribers' ? 'bg-red-650 text-white shadow font-black' : 'text-zinc-400 hover:text-zinc-200'
                }`}
                title="គ្រប់គ្រងសមាជិក VIP"
              >
                <Users className="w-3.5 h-3.5 text-red-400" />
                <span>VIP</span>
              </button>

              <button
                onClick={() => setActiveTab('receipts')}
                className={`flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 text-xs font-bold rounded-lg cursor-pointer transition-all ${
                  activeTab === 'receipts' ? 'bg-red-650 text-white shadow font-black' : 'text-zinc-400 hover:text-zinc-200'
                }`}
                title="គ្រប់គ្រងគណនីប្រើប្រាស់"
              >
                <UserCheck className="w-3.5 h-3.5 text-amber-400" />
                <span>គណនី</span>
              </button>

              <button
                onClick={() => setActiveTab('settings')}
                className={`flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 text-xs font-bold rounded-lg cursor-pointer transition-all ${
                  activeTab === 'settings' ? 'bg-red-650 text-white shadow font-black' : 'text-zinc-400 hover:text-zinc-200'
                }`}
                title="ការកំណត់ប្រព័ន្ធ"
              >
                <Settings className="w-3.5 h-3.5 text-zinc-400" />
                <span>ការកំណត់</span>
              </button>
            </div>

            {/* White / Black Theme Switcher Button (ផ្ទាំងចុចស ខ្មៅ) */}
            <button
              type="button"
              onClick={() => {
                const nextTheme = appTheme === 'light' ? 'dark' : 'light';
                setAppTheme(nextTheme);
                localStorage.setItem('chakrapp_theme', nextTheme);
              }}
              className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-xl cursor-pointer transition-all border shadow-lg ${
                appTheme === 'light'
                  ? 'bg-amber-100 border-amber-300 text-amber-950 hover:bg-amber-200'
                  : 'bg-zinc-950 border-zinc-800 text-zinc-300 hover:bg-zinc-900 hover:text-white'
              }`}
              title="ប្ដូរផ្ទាំង ស / ខ្មៅ (Toggle Light / Dark Mode)"
            >
              <span className="text-sm">{appTheme === 'light' ? '☀️' : '🌙'}</span>
              <span className="font-sans font-bold">{appTheme === 'light' ? 'ផ្ទាំងស (Light)' : 'ផ្ទាំងខ្មៅ (Dark)'}</span>
            </button>

            {/* Profile */}
            <div className="flex items-center gap-2.5 bg-zinc-950 border border-zinc-850 p-1.5 pr-3 rounded-full shadow-lg shadow-black/40">
              <img 
                src={adminUser?.picture || `https://api.dicebear.com/7.x/identicon/svg?seed=admin`} 
                alt={adminUser?.name || 'Admin'} 
                className="w-7 h-7 rounded-full shadow-inner object-cover border border-zinc-800"
                referrerPolicy="no-referrer"
              />
              <span className="text-xs font-bold hidden xl:inline text-zinc-300">{adminUser?.name || 'Admin'}</span>
              <button
                onClick={handleAdminLogout}
                className="p-1 hover:bg-red-950/20 text-zinc-500 hover:text-red-500 rounded transition-all cursor-pointer"
                title="Log out Admin Portal"
              >
                <LogOut className="w-3.5 h-3.5" />
              </button>
            </div>

          </div>

        </div>
      </header>

      {/* Main Admin UI Controls */}
      <main className="flex-grow max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 w-full space-y-6">
        
        {/* Universal Success/Error Notice banner */}
        {actionSuccessMsg && (
          <div className="p-4 bg-emerald-950/20 border border-emerald-900/35 text-emerald-400 rounded-xl text-xs flex gap-2.5 animate-fade-in font-sans leading-normal">
            <CheckCircle className="w-5 h-5 flex-shrink-0 text-emerald-400" />
            <span>{actionSuccessMsg}</span>
          </div>
        )}
        {actionErrorMsg && (
          <div className="p-4 bg-red-950/20 border border-red-900/35 text-red-400 rounded-xl text-xs flex gap-2.5 animate-fade-in font-sans leading-normal">
            <AlertTriangle className="w-5 h-5 flex-shrink-0 text-red-500" />
            <span>{actionErrorMsg}</span>
          </div>
        )}

        {(activeTab === 'series' || activeTab === 'recap' || activeTab === 'ai' || activeTab === 'content') ? (
          /* TAB: 3 MEDIA MANAGEMENT PANELS (AI, Series, Recap) */
          <div className="space-y-6">
            {/* 3 Equal Main Domain Sections Selection Bar */}
            <div className="w-full bg-zinc-950/80 backdrop-blur-md border border-zinc-850 p-3 sm:p-4 rounded-2xl shadow-xl space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-1">
                <div className="flex flex-col gap-0.5">
                  <span className="text-xs font-black uppercase tracking-wider text-zinc-300 font-sans flex items-center gap-2">
                    <Sparkles className="w-4 h-4 text-cyan-400" />
                    <span>ជ្រើសរើសផ្នែកគ្រប់គ្រងរឿងទាំង ៣ (3 Main Sections)</span>
                  </span>
                  <span className="text-[11px] text-zinc-400 font-sans">
                    ចុចលើផ្នែកនីមួយៗដើម្បីបង្ហាញប្រភេទ (Categories) តាមផ្នែក
                  </span>
                </div>
                
                {/* Segmented Switch: Toggle between Create/Upload Panel and Movie List separately (ទីតាំងនៅខាងស្ដាំខាងលើ) */}
                <div className="flex bg-zinc-900 border border-zinc-800 p-1 rounded-xl items-center shadow-lg shadow-black/40 self-end sm:self-auto select-none">
                  <button
                    type="button"
                    onClick={() => setShowSeriesList(false)}
                    className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-lg cursor-pointer transition-all duration-300 ${
                      !showSeriesList 
                        ? 'bg-amber-500 text-black shadow-lg font-black scale-[1.02]' 
                        : 'text-zinc-400 hover:text-zinc-200 hover:bg-zinc-850/30'
                    }`}
                  >
                    <FolderPlus className="w-3.5 h-3.5" />
                    <span>📝 ផ្ទាំងបង្កើត និងបង្ហោះ</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowSeriesList(true)}
                    className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-lg cursor-pointer transition-all duration-300 ${
                      showSeriesList 
                        ? 'bg-amber-500 text-black shadow-lg font-black scale-[1.02]' 
                        : 'text-zinc-400 hover:text-zinc-200 hover:bg-zinc-850/30'
                    }`}
                  >
                    <Tv className="w-3.5 h-3.5" />
                    <span>📋 បង្ហាញបញ្ជីរឿង</span>
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5 sm:gap-4 w-full">
                {/* Section 1: AI Story (Matches Frontend Tab 1) */}
                <button
                  type="button"
                  onClick={() => handleSelectMediaTab('ai')}
                  className={`relative flex flex-col justify-between p-3.5 rounded-xl border text-left cursor-pointer transition-all duration-300 w-full min-h-[105px] ${
                    activeTab === 'ai'
                      ? 'bg-gradient-to-b from-teal-950/40 via-teal-950/15 to-zinc-900/95 border-teal-500/90 text-white shadow-xl shadow-teal-950/50 ring-1 ring-teal-500/35 scale-[1.02] animate-pulse-glow-ai'
                      : 'bg-zinc-900/50 hover:bg-zinc-900 border-zinc-800 hover:border-teal-500/50 text-zinc-400 hover:text-teal-250 hover:shadow-[0_0_15px_rgba(20,184,166,0.15)]'
                  }`}
                >
                  <div className="flex items-center justify-between w-full">
                    <div className={`p-2 rounded-lg transition-all ${
                      activeTab === 'ai' ? 'bg-teal-500 text-black shadow-lg shadow-teal-500/25' : 'bg-zinc-850 text-teal-400'
                    }`}>
                      <Radio className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <span className={`px-2 py-0.5 rounded-md text-xs font-mono font-black transition-all ${
                        activeTab === 'ai' ? 'bg-teal-500/25 text-teal-300 border border-teal-500/30' : 'bg-zinc-800/80 text-zinc-300 border border-zinc-850'
                      }`}>
                        សរុប {seriesList.filter(s => getSeriesDomain(s) === 'ai').length} រឿង
                      </span>
                    </div>
                  </div>
                  <div className="mt-3.5 min-w-0">
                    <span className="block text-xs sm:text-sm font-black uppercase tracking-wider text-zinc-100">រឿងអេអាយ</span>
                    <span className="block text-[11px] text-zinc-400 font-bold truncate">AI Story (ក ដល់ អ)</span>
                  </div>
                </button>

                {/* Section 2: Series / Khmer Dubbed (Matches Frontend Tab 2) */}
                <button
                  type="button"
                  onClick={() => handleSelectMediaTab('series')}
                  className={`relative flex flex-col justify-between p-3.5 rounded-xl border text-left cursor-pointer transition-all duration-300 w-full min-h-[105px] ${
                    activeTab === 'series' || activeTab === 'content'
                      ? 'bg-gradient-to-b from-emerald-950/40 via-emerald-950/15 to-zinc-900/95 border-emerald-500/90 text-white shadow-xl shadow-emerald-950/50 ring-1 ring-emerald-500/35 scale-[1.02] animate-pulse-glow-series'
                      : 'bg-zinc-900/50 hover:bg-zinc-900 border-zinc-800 hover:border-emerald-500/50 text-zinc-400 hover:text-emerald-250 hover:shadow-[0_0_15px_rgba(160,185,129,0.15)]'
                  }`}
                >
                  <div className="flex items-center justify-between w-full">
                    <div className={`p-2 rounded-lg transition-all ${
                      activeTab === 'series' || activeTab === 'content' ? 'bg-emerald-500 text-black shadow-lg shadow-emerald-500/25' : 'bg-zinc-850 text-emerald-400'
                    }`}>
                      <Tv className="w-4 h-4" />
                    </div>
                    <span className={`px-2 py-0.5 rounded-md text-xs font-mono font-black transition-all ${
                      activeTab === 'series' || activeTab === 'content' ? 'bg-emerald-500/25 text-emerald-300 border border-emerald-500/30' : 'bg-zinc-800/80 text-zinc-300 border border-zinc-850'
                    }`}>
                      សរុប {seriesList.filter(s => getSeriesDomain(s) === 'series').length} រឿង
                    </span>
                  </div>
                  <div className="mt-3.5 min-w-0">
                    <span className="block text-xs sm:text-sm font-black uppercase tracking-wider text-zinc-100">រឿងនិយាយខ្មែរ</span>
                    <span className="block text-[11px] text-zinc-400 font-bold truncate">Khmer Dubbed (ក ដល់ អ)</span>
                  </div>
                </button>

                {/* Section 3: Recap (Matches Frontend Tab 3) */}
                <button
                  type="button"
                  onClick={() => handleSelectMediaTab('recap')}
                  className={`relative flex flex-col justify-between p-3.5 rounded-xl border text-left cursor-pointer transition-all duration-300 w-full min-h-[105px] ${
                    activeTab === 'recap'
                      ? 'bg-gradient-to-b from-purple-950/40 via-purple-950/15 to-zinc-900/95 border-purple-500/90 text-white shadow-xl shadow-purple-950/50 ring-1 ring-purple-500/35 scale-[1.02] animate-pulse-glow-recap'
                      : 'bg-zinc-900/50 hover:bg-zinc-900 border-zinc-800 hover:border-purple-500/50 text-zinc-400 hover:text-purple-250 hover:shadow-[0_0_15px_rgba(168,85,247,0.15)]'
                  }`}
                >
                  <div className="flex items-center justify-between w-full">
                    <div className={`p-2 rounded-lg transition-all ${
                      activeTab === 'recap' ? 'bg-purple-500 text-black shadow-lg shadow-purple-500/25' : 'bg-zinc-850 text-purple-400'
                    }`}>
                      <Sparkles className="w-4 h-4" />
                    </div>
                    <span className={`px-2 py-0.5 rounded-md text-xs font-mono font-black transition-all ${
                      activeTab === 'recap' ? 'bg-purple-500/25 text-purple-300 border border-purple-500/30' : 'bg-zinc-800/80 text-zinc-300 border border-zinc-850'
                    }`}>
                      សរុប {seriesList.filter(s => getSeriesDomain(s) === 'recap').length} រឿង
                    </span>
                  </div>
                  <div className="mt-3.5 min-w-0">
                    <span className="block text-xs sm:text-sm font-black uppercase tracking-wider text-zinc-100">សម្រាយរឿង</span>
                    <span className="block text-[11px] text-zinc-400 font-bold truncate">Movie Recap (A - Z)</span>
                  </div>
                </button>
              </div>
            </div>

            <div className="space-y-6">
            
            {/* Top Row: Create and Upload Movie Panels aligned side-by-side horizontally */}
            {!showSeriesList && (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start animate-fade-in">
              
              {/* Form A: Add New Series / Movie / Anime / Donghua */}
              <div className={`rounded-2xl shadow-xl p-5 sm:p-6 space-y-4 border transition-all ${
                appTheme === 'light'
                  ? 'bg-white/75 backdrop-blur-md border-zinc-200/80 text-zinc-900 shadow-zinc-200/50'
                  : appTheme === 'cosmic'
                    ? 'bg-[#0f113a]/75 backdrop-blur-md border-cyan-500/10 text-white shadow-black/20'
                    : 'bg-zinc-900/75 backdrop-blur-md border-zinc-800/40 text-zinc-100 shadow-black/30'
              }`}>
                <div className="flex items-center gap-2 pb-3 border-b border-zinc-800/40">
                  {activeTab === 'movie' ? (
                    <Film className="w-5 h-5 text-amber-400" />
                  ) : activeTab === 'anime' ? (
                    <Sparkles className="w-5 h-5 text-pink-400" />
                  ) : activeTab === 'donghua' ? (
                    <Zap className="w-5 h-5 text-cyan-400" />
                  ) : activeTab === 'recap' ? (
                    <Sparkles className="w-5 h-5 text-purple-400" />
                  ) : activeTab === 'ai' ? (
                    <Radio className="w-5 h-5 text-teal-400" />
                  ) : (
                    <FolderPlus className="w-5 h-5 text-red-500" />
                  )}
                  <h3 className={`text-sm font-black uppercase font-sans ${appTheme === 'light' ? 'text-zinc-800' : 'text-zinc-200'}`}>
                    {activeTab === 'movie' ? '🎬 បង្កើតភាពយន្ត Movie ថ្មី' :
                     activeTab === 'anime' ? '🎌 បង្កើត Anime ថ្មី' :
                     activeTab === 'donghua' ? '🐉 បង្កើត Donghua ថ្មី' :
                     activeTab === 'recap' ? '🎧 បង្កើតសម្រាយរឿងថ្មី' :
                     activeTab === 'ai' ? '🤖 បង្កើតរឿងអេអាយថ្មី' :
                     '📺 បង្កើតរឿងភាគថ្មី (Series)'}
                  </h3>
                </div>

                <form onSubmit={handleCreateSeries} className="space-y-4">
                  <div className="space-y-1">
                    <label className="block text-[11px] font-bold text-zinc-400">
                      {activeTab === 'movie' ? 'ចំណងជើងភាពយន្ត Movie' :
                       activeTab === 'anime' ? 'ចំណងជើង Anime' :
                       activeTab === 'donghua' ? 'ចំណងជើង Donghua' :
                       'ចំណងជើងរឿងភាគ'}
                    </label>
                    <input 
                      type="text"
                      required
                      placeholder={
                        activeTab === 'movie' ? 'ឧទាហរណ៍៖ Avatar: The Way of Water' :
                        activeTab === 'anime' ? 'ឧទាហរណ៍៖ Naruto / Demon Slayer' :
                        activeTab === 'donghua' ? 'ឧទាហរណ៍៖ Soul Land 5 / Perfect World' :
                        'ឧទាហរណ៍៖ រឿង ព្រហ្មលិខិត'
                      }
                      value={newSeriesTitle}
                      onChange={(e) => setNewSeriesTitle(e.target.value)}
                      className="w-full px-3.5 py-2.5 bg-zinc-950 border border-zinc-850 rounded-xl text-xs text-white placeholder-zinc-700 font-sans focus:outline-none focus:border-red-650"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <label className="block text-[11px] font-bold text-zinc-400">តំណភ្ជាប់រូបភាព Cover URL</label>
                      <label className="cursor-pointer inline-flex items-center gap-1.5 text-[11px] font-medium text-cyan-400 hover:text-cyan-300 bg-cyan-950/60 hover:bg-cyan-900/60 px-2.5 py-1 rounded-lg border border-cyan-800/50 transition-colors">
                        {uploadingCover ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin text-cyan-400" />
                        ) : (
                          <Upload className="w-3.5 h-3.5 text-cyan-400" />
                        )}
                        <span>{uploadingCover ? 'កំពុង Upload...' : 'ជ្រើសរើសរូបភាពពីទូរស័ព្ទ'}</span>
                        <input
                          type="file"
                          accept="image/*"
                          disabled={uploadingCover}
                          onChange={(e) => handleCoverFileUpload(e, 'new')}
                          className="hidden"
                        />
                      </label>
                    </div>
                    <input 
                      type="url"
                      required
                      placeholder="https://... ឬចុច Upload រូបភាពពីទូរស័ព្ទ"
                      value={newSeriesCoverUrl}
                      onChange={(e) => setNewSeriesCoverUrl(e.target.value)}
                      className="w-full px-3.5 py-2.5 bg-zinc-950 border border-zinc-850 rounded-xl text-xs text-white placeholder-zinc-700 font-sans focus:outline-none focus:border-red-650"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="block text-[11px] font-bold text-zinc-400">ប្រភេទភាពយន្ត</label>
                    <select
                      value={newSeriesCat}
                      onChange={(e) => {
                        const val = e.target.value;
                        setNewSeriesCat(val);
                        const currentDomain: DomainTab = (activeTab === 'content' ? 'series' : activeTab) as DomainTab;
                        if (currentDomain !== 'series') {
                          setNewSeriesSubGenre(val);
                          setNewSeriesSubGenres(prev => prev.includes(val) ? prev : [val, ...prev]);
                        }
                      }}
                      className="w-full px-3.5 py-2.5 bg-zinc-950 border border-zinc-850 rounded-xl text-xs text-white style-none focus:outline-none focus:border-red-650"
                    >
                      {(() => {
                        const currentDomain: DomainTab = (activeTab === 'content' ? 'series' : activeTab) as DomainTab;
                        const domainCats = (DOMAIN_CATEGORIES[currentDomain] || DOMAIN_CATEGORIES.series).filter(c => c !== 'ទាំងអស់' && c !== 'កំពុងពេញនិយម');
                        return domainCats.map(c => {
                          const catCount = getSeriesForDomainAndCategory(seriesList, currentDomain, c).length;
                          return (
                            <option key={c} value={c}>{c} (សរុប {catCount} រឿង)</option>
                          );
                        });
                      })()}
                    </select>
                  </div>

                  {/* Dedicated Sub-genre Selector */}
                  <div className="space-y-1.5 p-2.5 rounded-xl bg-zinc-950 border border-zinc-850">
                    <div className="flex items-center justify-between">
                      <label className="block text-[11px] font-bold text-amber-400">
                        🏷️ ប្រភេទរឿង / ប្រភេទរង (ដូចខាងមុខទាំងអស់)
                      </label>
                      <span className="text-[10px] text-zinc-400 font-bold">
                        {newSeriesSubGenre ? `បានជ្រើស៖ ${newSeriesSubGenre}` : 'ជ្រើសរើសប្រភេទរឿង'}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5 flex-wrap pt-0.5">
                      {KHMER_SUB_GENRES.filter(g => g !== 'ទាំងអស់').map((g) => {
                        const isSelected = newSeriesSubGenre === g || newSeriesSubGenres.includes(g);
                        const currentDomainForCount: DomainTab = (activeTab === 'content' ? 'series' : activeTab) as DomainTab;
                        const subGenreCount = currentDomainForCount === 'series'
                          ? getSeriesForDomainAndCategory(seriesList, 'series', 'ទាំងអស់', g).length
                          : getSeriesForDomainAndCategory(seriesList, currentDomainForCount, g).length;
                        return (
                          <button
                            key={`admin-page-subgenre-${g}`}
                            type="button"
                            onClick={() => {
                              const currentDomain: DomainTab = (activeTab === 'content' ? 'series' : activeTab) as DomainTab;
                              if (isSelected) {
                                const nextList = newSeriesSubGenres.filter(x => x !== g);
                                setNewSeriesSubGenres(nextList);
                                setNewSeriesSubGenre(nextList[0] || '');
                              } else {
                                setNewSeriesSubGenre(g);
                                setNewSeriesSubGenres(prev => prev.includes(g) ? prev : [...prev, g]);
                                if (currentDomain !== 'series') {
                                  setNewSeriesCat(g);
                                }
                              }
                            }}
                            className={`px-2.5 py-1 rounded-lg text-xs font-bold border transition-all cursor-pointer flex items-center gap-1 ${
                              isSelected
                                ? 'bg-amber-500 text-black border-amber-400 font-black shadow-sm ring-1 ring-amber-300'
                                : 'bg-zinc-900 hover:bg-zinc-800 text-zinc-300 hover:text-amber-300 border-zinc-800'
                            }`}
                          >
                            <span>{isSelected ? '✓' : '+'}</span>
                            <span>{g}</span>
                            <span className={`px-1 py-0.2 rounded text-[10px] font-mono font-extrabold ${
                              isSelected ? 'bg-black/25 text-white' : 'bg-zinc-800 text-amber-300'
                            }`}>
                              {subGenreCount}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="flex items-center gap-2.5 p-2.5 rounded-xl bg-orange-500/10 border border-orange-500/25">
                    <input
                      type="checkbox"
                      id="newSeriesIsTrending"
                      checked={newSeriesIsTrending}
                      onChange={(e) => setNewSeriesIsTrending(e.target.checked)}
                      className="w-4 h-4 rounded text-orange-500 bg-zinc-950 border-zinc-700 focus:ring-orange-500 cursor-pointer"
                    />
                    <label htmlFor="newSeriesIsTrending" className="text-xs font-bold text-orange-400 cursor-pointer select-none flex items-center gap-1.5">
                      <Flame className="w-3.5 h-3.5 fill-current" />
                      <span>ដាក់ក្នុង «កំពុងពេញនិយម» (Trending Shelf)</span>
                    </label>
                  </div>

                  <div className="space-y-1">
                    <label className="block text-[11px] font-bold text-zinc-400">កម្រិតវីដេអូបង្ហាញលើផូសស្ទ័រ (Resolution)</label>
                    <select
                      value={newSeriesQuality}
                      onChange={(e) => setNewSeriesQuality(e.target.value)}
                      className="w-full px-3.5 py-2.5 bg-zinc-950 border border-zinc-850 rounded-xl text-xs text-white style-none focus:outline-none focus:border-red-650 font-sans"
                    >
                      <option value="480p">🎬 480p (Standard Quality)</option>
                      <option value="720p">🎬 720p (HD High Definition)</option>
                      <option value="1080p">🎬 1080p (Full HD)</option>
                      <option value="2K">✨ 2K (Quad HD)</option>
                      <option value="4K">💎 4K (Ultra HD)</option>
                    </select>
                  </div>

                  <div className="flex items-center justify-between p-2.5 rounded-xl bg-zinc-950 border border-zinc-850">
                    <span className="text-xs font-bold text-zinc-350">បង្ហាញកម្រិតវីដេអូនៅលើ Poster (On/Off)</span>
                    <button
                      type="button"
                      onClick={() => setNewSeriesHideQualityBadge(!newSeriesHideQualityBadge)}
                      className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors cursor-pointer outline-none ${
                        !newSeriesHideQualityBadge ? 'bg-blue-600' : 'bg-red-650'
                      }`}
                    >
                      <span
                        className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                          !newSeriesHideQualityBadge ? 'translate-x-6' : 'translate-x-1'
                        }`}
                      />
                    </button>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <label className="block text-[11px] font-bold text-zinc-400">រដូវកាលទី (ឧ. ១ ឬ រដូវកាលទី១-២, 0 = គ្មាន)</label>
                      <input 
                        type="text"
                        placeholder="ឧ. ១ ឬ ១-២ ឬ រដូវកាលទី១-២ (0 = គ្មាន)"
                        value={newSeriesSeasonNumber === 0 ? '' : newSeriesSeasonNumber}
                        onChange={(e) => setNewSeriesSeasonNumber(e.target.value === '' ? 0 : e.target.value)}
                        className="w-full px-3.5 py-2.5 bg-zinc-950 border border-zinc-850 rounded-xl text-xs text-white placeholder-zinc-600 font-sans focus:outline-none focus:border-red-650"
                      />
                    </div>
                    <div className="flex flex-col justify-end">
                      <label className="flex items-center gap-2 p-2.5 rounded-xl bg-zinc-950 border border-zinc-850 cursor-pointer h-[42px]">
                        <input
                          type="checkbox"
                          checked={newSeriesIsEnded}
                          onChange={(e) => setNewSeriesIsEnded(e.target.checked)}
                          className="w-4 h-4 rounded text-red-650 bg-zinc-900 border-zinc-700 focus:ring-red-650 cursor-pointer"
                        />
                        <span className="text-xs font-bold text-zinc-300 select-none">រឿងបានបញ្ចប់ (Ended)</span>
                      </label>
                    </div>
                  </div>

                  <div className="space-y-1">
                    <label className="block text-[11px] font-bold text-zinc-400">លក្ខខណ្ឌសមាជិកភាព VIP (គិតតាមចំនួនវីដេអូដែលបានបង្ហោះ)</label>
                    <select
                      value={newSeriesVipStartEpisode}
                      onChange={(e) => setNewSeriesVipStartEpisode(Number(e.target.value))}
                      className="w-full px-3.5 py-2.5 bg-zinc-950 border border-zinc-850 rounded-xl text-xs text-white style-none focus:outline-none focus:border-red-650 font-sans"
                    >
                      <option value={999999}>🔓 ឥតគិតថ្លៃគ្រប់វីដេអូទាំងអស់ (មើលហ្វ្រីគ្រប់ភាគ - FREE ALL)</option>
                      <option value={1}>👑 គិត VIP គ្រប់វីដេអូទាំងអស់ (ចាប់ពីវីដេអូទី ១ ឡើងទៅ)</option>
                      <option value={2}>👑 ឥតគិតថ្លៃ វីដេអូទី ១ (គិត VIP ចាប់ពីវីដេអូទី ២ ឡើងទៅ)</option>
                      <option value={3}>👑 ឥតគិតថ្លៃ វីដេអូទី ១ និង ២ (គិត VIP ចាប់ពីវីដេអូទី ៣ ឡើងទៅ)</option>
                      <option value={4}>👑 ឥតគិតថ្លៃ វីដេអូទី ១ ដល់ ៣ (គិត VIP ចាប់ពីវីដេអូទី ៤ ឡើងទៅ)</option>
                      <option value={5}>👑 ឥតគិតថ្លៃ វីដេអូទី ១ ដល់ ៤ (គិត VIP ចាប់ពីវីដេអូទី ៥ ឡើងទៅ)</option>
                      <option value={10}>👑 ឥតគិតថ្លៃ វីដេអូទី ១ ដល់ ៩ (គិត VIP ចាប់ពីវីដេអូទី ១០ ឡើងទៅ)</option>
                    </select>
                  </div>

                  {/* Desktop Episode Layout Selector */}
                  <div className="p-3 rounded-xl border bg-zinc-950/60 border-amber-500/20 space-y-2 text-left">
                    <label className="block text-xs font-black flex items-center justify-between text-amber-400">
                      <span>🖥️ ទម្រង់បង្ហាញបញ្ជីភាគលើកុំព្យូទ័រ (Desktop Episode Layout)</span>
                      <span className="text-[10px] font-normal text-zinc-400">ជ្រើសរើសទម្រង់សម្រាប់រឿងនេះ</span>
                    </label>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                      <button
                        type="button"
                        onClick={() => setNewSeriesEpisodeLayout('playlist')}
                        className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer flex items-center gap-2.5 ${
                          newSeriesEpisodeLayout === 'playlist'
                            ? 'bg-amber-500/20 text-white border-amber-400 shadow-[0_0_12px_rgba(245,158,11,0.25)] ring-2 ring-amber-400/50'
                            : 'bg-zinc-900 hover:bg-zinc-800 text-zinc-300 border-zinc-800'
                        }`}
                      >
                        <div className="w-8 h-8 rounded-lg bg-black/20 flex items-center justify-center shrink-0 text-base">
                          📑
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="text-xs font-black">ទម្រង់បច្ចុប្បន្ន (Playlist)</div>
                          <div className={`text-[10px] truncate ${newSeriesEpisodeLayout === 'playlist' ? 'text-zinc-300' : 'text-zinc-400'}`}>
                            បញ្ជីមានរូបភាព & ឈ្មោះភាគ
                          </div>
                        </div>
                        {newSeriesEpisodeLayout === 'playlist' && (
                          <span className="text-amber-400 text-xs shrink-0">✓</span>
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={() => setNewSeriesEpisodeLayout('grid')}
                        className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer flex items-center gap-2.5 ${
                          newSeriesEpisodeLayout === 'grid'
                            ? 'bg-amber-500/20 text-white border-amber-400 shadow-[0_0_12px_rgba(245,158,11,0.25)] ring-2 ring-amber-400/50'
                            : 'bg-zinc-900 hover:bg-zinc-800 text-zinc-300 border-zinc-800'
                        }`}
                      >
                        <div className="w-8 h-8 rounded-lg bg-black/20 flex items-center justify-center shrink-0 text-base">
                          🔲
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="text-xs font-black">ទម្រង់លេខភាគ (Grid)</div>
                          <div className={`text-[10px] truncate ${newSeriesEpisodeLayout === 'grid' ? 'text-zinc-300' : 'text-zinc-400'}`}>
                            ក្រឡាចត្រង្គប៊ូតុង [ 1 ] [ 2 ]...
                          </div>
                        </div>
                        {newSeriesEpisodeLayout === 'grid' && (
                          <span className="text-amber-400 text-xs shrink-0">✓</span>
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={() => setNewSeriesEpisodeLayout('none')}
                        className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer flex items-center gap-2.5 ${
                          newSeriesEpisodeLayout === 'none'
                            ? 'bg-amber-500/20 text-white border-amber-400 shadow-[0_0_12px_rgba(245,158,11,0.25)] ring-2 ring-amber-400/50'
                            : 'bg-zinc-900 hover:bg-zinc-800 text-zinc-300 border-zinc-800'
                        }`}
                      >
                        <div className="w-8 h-8 rounded-lg bg-black/20 flex items-center justify-center shrink-0 text-base">
                          🚫
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="text-xs font-black">គ្មានភាគ (None / Movie)</div>
                          <div className={`text-[10px] truncate ${newSeriesEpisodeLayout === 'none' ? 'text-zinc-300' : 'text-zinc-400'}`}>
                            លាក់បញ្ជីភាគ បង្ហាញតែ Server & រឿង
                          </div>
                        </div>
                        {newSeriesEpisodeLayout === 'none' && (
                          <span className="text-amber-400 text-xs shrink-0">✓</span>
                        )}
                      </button>
                    </div>
                  </div>

                  <div className="space-y-1">
                    <label className="block text-[11px] font-bold text-zinc-400">ការពិពណ៌នាដោយសង្ខេប (Description)</label>
                    <textarea 
                      rows={3}
                      placeholder="រៀបរាប់ដំណើររឿងលម្អិត..."
                      value={newSeriesDesc}
                      onChange={(e) => setNewSeriesDesc(e.target.value)}
                      className="w-full px-3.5 py-2.5 bg-zinc-950 border border-zinc-850 rounded-xl text-xs text-white placeholder-zinc-700 font-sans focus:outline-none focus:border-red-650"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={addingSeries}
                    className="w-full py-2.5 bg-red-650 hover:bg-red-600 text-white font-bold text-xs rounded-xl flex items-center justify-center gap-1.5 transition-all cursor-pointer disabled:opacity-40"
                  >
                    {addingSeries ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
                    <span>
                      {activeTab === 'movie' ? 'បង្កើតភាពយន្ត Movie' :
                       activeTab === 'anime' ? 'បង្កើត Anime' :
                       activeTab === 'donghua' ? 'បង្កើត Donghua' :
                       activeTab === 'recap' ? 'បង្កើតសម្រាយរឿង' :
                       activeTab === 'ai' ? 'បង្កើតរឿងអេអាយ' :
                       'បង្កើតរឿងភាគ'}
                    </span>
                  </button>
                </form>
              </div>

              {/* Form B: Add New Episode / Transcoder with Section Filter & Dual Server Support */}
              <div className={`rounded-2xl shadow-xl p-5 sm:p-6 space-y-4 border transition-all ${
                appTheme === 'light'
                  ? 'bg-white/75 backdrop-blur-md border-zinc-200/80 text-zinc-900 shadow-zinc-200/50'
                  : appTheme === 'cosmic'
                    ? 'bg-[#0f113a]/75 backdrop-blur-md border-cyan-500/10 text-white shadow-black/20'
                    : 'bg-zinc-900/75 backdrop-blur-md border-zinc-800/40 text-zinc-100 shadow-black/30'
              }`}>
                <div className="flex items-center justify-between pb-3 border-b border-zinc-800/40">
                  <div className="flex items-center gap-2">
                    <Plus className="w-4.5 h-4.5 text-red-500" />
                    <h3 className={`text-sm font-black uppercase font-sans ${appTheme === 'light' ? 'text-zinc-800' : 'text-zinc-200'}`}>
                      {activeTab === 'movie' ? '🎬 បង្ហោះវីដេអូ Movie' :
                       activeTab === 'anime' ? '🎌 បង្ហោះភាគ Anime' :
                       activeTab === 'donghua' ? '🐉 បង្ហោះភាគ Donghua' :
                       activeTab === 'recap' ? '🎧 បង្ហោះភាគសម្រាយ' :
                       activeTab === 'ai' ? '🤖 បង្ហោះភាគរឿង AI' :
                       '📺 បង្ហោះភាគរឿង'}
                    </h3>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="text-[9px] bg-red-950/40 text-red-400 border border-red-900/40 px-2 py-0.5 rounded font-black uppercase font-mono">Server 1 & 2</span>
                    <span className="text-[9px] bg-emerald-900/20 text-emerald-400 border border-emerald-900/20 px-1.5 py-0.5 rounded font-black uppercase font-mono">HD active</span>
                  </div>
                </div>

                <form onSubmit={handleAddEpisode} className="space-y-4">
                  {/* Step 1: Strictly Separated by Active Section & Sub-Category Series Selection */}
                  {(() => {
                    const currentDomain: DomainTab = (activeTab === 'content' ? 'series' : activeTab) as DomainTab;
                    const domainSeriesAll = seriesList.filter(s => getSeriesDomain(s) === currentDomain && (!hideEndedSeries || !s.isEnded));
                    const sectionInfo =
                      currentDomain === 'movie'
                        ? { label: '🎬 ផ្នែក Movie / ភាពយន្ត', badgeClass: 'bg-amber-500/20 text-amber-300 border-amber-500/40' }
                        : currentDomain === 'anime'
                        ? { label: '🎌 ផ្នែក Anime ជប៉ុន', badgeClass: 'bg-pink-500/20 text-pink-300 border-pink-500/40' }
                        : currentDomain === 'donghua'
                        ? { label: '🐉 ផ្នែក Donghua ចិន', badgeClass: 'bg-cyan-500/20 text-cyan-300 border-cyan-500/40' }
                        : currentDomain === 'recap'
                        ? { label: '🎧 ផ្នែក សម្រាយរឿង', badgeClass: 'bg-purple-500/20 text-purple-300 border-purple-500/40' }
                        : currentDomain === 'ai'
                        ? { label: '🤖 ផ្នែក រឿង AI', badgeClass: 'bg-teal-500/20 text-teal-300 border-teal-500/40' }
                        : { label: '🎙️ ផ្នែក រឿងនិយាយខ្មែរ', badgeClass: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40' };

                    const redundantDomainNames = new Set([
                      'donghua', 'anime', 'movie', 'ភាពយន្ត', 'រឿងភាគ', 'រឿងនិយាយខ្មែរ', 'សម្រាយរឿង', 'រឿងai', 'ai', 'ទាំងអស់', 'កំពុងពេញនិយម',
                      ...(currentDomain !== 'series' ? ['donghua 3d', 'donghua 2d'] : [])
                    ]);
                    const subCategories = Array.from(
                      new Set([
                        ...(DOMAIN_CATEGORIES[currentDomain] || []).filter(c => c !== 'ទាំងអស់' && c !== 'កំពុងពេញនិយម'),
                        ...domainSeriesAll.map(s => (s.category || '').trim()).filter(c => c && !redundantDomainNames.has(c.toLowerCase()))
                      ])
                    );

                    return (
                      <div className="space-y-2.5 p-3.5 rounded-xl bg-zinc-950/60 border border-zinc-850">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                          <div className="flex items-center gap-2 flex-wrap">
                            <label className="text-[11px] font-black text-amber-400 uppercase font-sans flex items-center gap-1.5">
                              <Layers className="w-3.5 h-3.5 text-amber-400" />
                              <span>១. ជ្រើសរើសរឿងក្នុងផ្នែក៖</span>
                            </label>
                            <span className={`px-2.5 py-0.5 rounded-lg text-[11px] font-black border font-sans ${sectionInfo.badgeClass}`}>
                              {sectionInfo.label} ({domainSeriesAll.length} រឿង)
                            </span>
                          </div>
                          <label className="flex items-center gap-1.5 text-[10px] font-bold text-zinc-400 cursor-pointer select-none">
                            <input
                              type="checkbox"
                              checked={hideEndedSeries}
                              onChange={(e) => setHideEndedSeries(e.target.checked)}
                              className="w-3.5 h-3.5 rounded text-red-650 bg-zinc-950 border-zinc-700 focus:ring-red-650 cursor-pointer"
                            />
                            <span>លាក់រឿងដែលបានបញ្ចប់</span>
                          </label>
                        </div>

                        {/* Sub-Category Filter Pills strictly within the active section */}
                        {subCategories.length > 0 && (
                          <div className="flex gap-1.5 overflow-x-auto pb-1 scrollbar-thin scrollbar-thumb-zinc-800">
                            <button
                              type="button"
                              onClick={() => setEpUploadSectionFilter('all')}
                              className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all whitespace-nowrap flex items-center gap-1 cursor-pointer select-none ${
                                epUploadSectionFilter === 'all'
                                  ? 'bg-amber-500 text-zinc-950 shadow-md font-black ring-1 ring-amber-400'
                                  : 'bg-zinc-900 hover:bg-zinc-850 text-zinc-400 hover:text-zinc-200 border border-zinc-800'
                              }`}
                            >
                              <span>ទាំងអស់ក្នុងផ្នែកនេះ</span>
                              <span className={`text-[9px] px-1 py-0.2 rounded font-mono font-bold ${
                                epUploadSectionFilter === 'all' ? 'bg-zinc-950/25 text-zinc-950' : 'bg-zinc-800 text-zinc-400'
                              }`}>
                                {domainSeriesAll.length}
                              </span>
                            </button>
                            {subCategories.map((cat) => {
                              const count = getSeriesForDomainAndCategory(seriesList, currentDomain, cat).length;
                              const isSelected = epUploadSectionFilter === cat;
                              return (
                                <button
                                  key={`formb-subcat-${cat}`}
                                  type="button"
                                  onClick={() => setEpUploadSectionFilter(cat)}
                                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all whitespace-nowrap flex items-center gap-1 cursor-pointer select-none ${
                                    isSelected
                                      ? 'bg-amber-500 text-zinc-950 shadow-md font-black ring-1 ring-amber-400'
                                      : 'bg-zinc-900 hover:bg-zinc-850 text-zinc-400 hover:text-zinc-200 border border-zinc-800'
                                  }`}
                                >
                                  <span>{cat}</span>
                                  <span className={`text-[9px] px-1 py-0.2 rounded font-mono font-bold ${
                                    isSelected ? 'bg-zinc-950/25 text-zinc-950' : 'bg-zinc-800 text-amber-300'
                                  }`}>
                                    {count}
                                  </span>
                                </button>
                              );
                            })}
                          </div>
                        )}

                        {/* Quick Search Box within this section */}
                        <div className="relative">
                          <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-zinc-500 pointer-events-none" />
                          <input 
                            type="text"
                            placeholder={`🔍 ស្វែងរកឈ្មោះរឿងក្នុង${sectionInfo.label}...`}
                            value={epUploadSearchQuery}
                            onChange={(e) => setEpUploadSearchQuery(e.target.value)}
                            className="w-full pl-8 pr-3 py-1.5 bg-zinc-900 border border-zinc-800 rounded-lg text-xs text-white placeholder-zinc-600 focus:outline-none focus:border-amber-500 font-sans"
                          />
                        </div>

                        {/* Strictly Separated Series Select for Active Section Only */}
                        <select
                          value={selectedSeriesId}
                          onChange={(e) => {
                            const sid = e.target.value;
                            setSelectedSeriesId(sid);
                            const matched = seriesList.find(s => s.id === sid);
                            if (matched) {
                              setNewEpSeasonNumber(getRawSeasonString(matched) || 0);
                              const nextEp = getNextEpisodeNumberForSeries(matched);
                              setNewEpNumber(nextEp);
                              setNewEpTitle(`ភាគ ${toKhmerNum(nextEp)}`);
                            }
                          }}
                          className="w-full px-3.5 py-2.5 bg-zinc-950 border border-zinc-800 rounded-xl text-xs text-white style-none focus:outline-none focus:border-amber-500 font-sans cursor-pointer"
                        >
                          <option value="">
                            {formBFilteredSeries.length === 0
                              ? `-- មិនទាន់មានរឿងក្នុង ${sectionInfo.label} នៅឡើយទេ --`
                              : `-- ជ្រើសរើសរឿងក្នុង ${sectionInfo.label} (${formBFilteredSeries.length} រឿង) --`}
                          </option>
                          
                          {epUploadSectionFilter !== 'all' ? (
                            formBFilteredSeries.map((s) => (
                              <option key={s.id} value={s.id}>
                                [{s.category || 'ទូទៅ'}] {s.title} {formatSeasonLabel(s) ? `(${formatSeasonLabel(s)})` : ''} - (មាន {s.episodes?.length || 0} វីដេអូ / {formatSeriesEpisodeBadge(s)}) {s.isEnded ? '[ចប់]' : ''}
                              </option>
                            ))
                          ) : (() => {
                            const matchedIds = new Set<string>();
                            const groups = subCategories.map((cat) => {
                              const items = formBFilteredSeries.filter(s => (s.category || 'ទូទៅ').trim() === cat);
                              items.forEach(s => matchedIds.add(s.id));
                              if (items.length === 0) return null;
                              return (
                                <optgroup key={`subcat-grp-${cat}`} label={`📂 ប្រភេទ៖ ${cat} (${items.length} រឿង)`}>
                                  {items.map((s) => (
                                    <option key={s.id} value={s.id}>
                                      {s.title} {formatSeasonLabel(s) ? `(${formatSeasonLabel(s)})` : ''} - (មាន {s.episodes?.length || 0} វីដេអូ / {formatSeriesEpisodeBadge(s)}) {s.isEnded ? '[ចប់]' : ''}
                                    </option>
                                  ))}
                                </optgroup>
                              );
                            });
                            const ungrouped = formBFilteredSeries.filter(s => !matchedIds.has(s.id));
                            return (
                              <>
                                {groups}
                                {ungrouped.length > 0 && (
                                  <optgroup label={`📂 រឿងទូទៅក្នុងផ្នែកនេះ (${ungrouped.length} រឿង)`}>
                                    {ungrouped.map((s) => (
                                      <option key={s.id} value={s.id}>
                                        {s.title} {formatSeasonLabel(s) ? `(${formatSeasonLabel(s)})` : ''} - (មាន {s.episodes?.length || 0} វីដេអូ / {formatSeriesEpisodeBadge(s)}) {s.isEnded ? '[ចប់]' : ''}
                                      </option>
                                    ))}
                                  </optgroup>
                                )}
                              </>
                            );
                          })()}
                        </select>

                        {/* Selected Series Preview Card + All Uploaded Videos Strip */}
                        {selectedSeriesId && (() => {
                          const sel = seriesList.find(s => s.id === selectedSeriesId && getSeriesDomain(s) === currentDomain);
                          if (!sel) return null;
                          const sortedSelEps = (sel.episodes || []).slice().sort((a, b) => (Number(a.episodeNumber) || 0) - (Number(b.episodeNumber) || 0));
                          const epsCount = sortedSelEps.length;
                          const nextEpNum = getNextEpisodeNumberForSeries(sel);
                          const domainName = getSeriesDomain(sel);
                          return (
                            <div className="space-y-2 p-2.5 rounded-xl bg-gradient-to-r from-zinc-900 to-zinc-950 border border-zinc-800 animate-fade-in">
                              <div className="flex items-center gap-3">
                                <img 
                                  src={getCachedOrInitialImageSrc(sel.coverUrl) || undefined} 
                                  alt={sel.title} 
                                  className="w-12 h-16 rounded-lg object-cover border border-zinc-800 shadow flex-shrink-0"
                                  decoding="async"
                                  referrerPolicy="no-referrer"
                                  onLoad={(e) => {
                                    markImageAsLoaded(sel.coverUrl, e.currentTarget.currentSrc || e.currentTarget.src);
                                  }}
                                  onError={(e) => {
                                    const target = e.currentTarget;
                                    const attempt = Number(target.dataset.attempt || '0');
                                    const { nextSrc, nextAttempt } = getNextFallbackImageSrc(sel.coverUrl, target.src, attempt);
                                    if (nextSrc) {
                                      target.dataset.attempt = String(nextAttempt);
                                      target.src = nextSrc;
                                    }
                                  }}
                                />
                                <div className="min-w-0 flex-1 space-y-1">
                                  <div className="flex items-center gap-1.5 flex-wrap">
                                    <span className="text-xs font-black text-white truncate max-w-[200px] sm:max-w-none">{sel.title}</span>
                                    <span className="px-1.5 py-0.2 rounded bg-amber-500/15 text-amber-400 text-[9px] font-black uppercase border border-amber-500/20 font-sans">
                                      {domainName === 'movie' ? '🎬 Movie' : domainName === 'anime' ? '🎌 Anime' : domainName === 'donghua' ? '🐉 Donghua' : domainName === 'recap' ? '🎧 សម្រាយ' : domainName === 'ai' ? '🤖 AI' : '📺 រឿងភាគ'}
                                    </span>
                                    <span className="px-1.5 py-0.2 rounded bg-red-650/15 text-red-400 text-[9px] font-bold border border-red-500/15">
                                      {sel.category}
                                    </span>
                                    {Boolean(formatSeasonLabel(sel)) && (
                                      <span className="px-1.5 py-0.2 rounded bg-blue-500/15 text-blue-300 text-[9px] font-bold border border-blue-500/20 font-sans">
                                        {formatSeasonLabel(sel)}
                                      </span>
                                    )}
                                  </div>
                                  <div className="flex items-center gap-2 flex-wrap text-[10px] text-zinc-400 font-sans">
                                    <span>វីដេអូបានបង្ហោះសរុប៖ <strong className="text-emerald-400 font-mono font-bold">{toKhmerNum(epsCount)} វីដេអូ ({formatSeriesEpisodeBadge(sel)})</strong></span>
                                    <span className="w-1 h-1 rounded-full bg-zinc-700" />
                                    <span>ភាគបន្ទាប់៖ <strong className="text-amber-400 font-mono font-bold">ភាគ {toKhmerNum(nextEpNum)}</strong></span>
                                  </div>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setSelectedManageSeries(sel);
                                    setShowSeriesList(true);
                                  }}
                                  className="px-2.5 py-1.5 bg-zinc-800 hover:bg-zinc-750 text-zinc-200 text-[10px] font-bold rounded-lg transition-all border border-zinc-700 cursor-pointer flex items-center gap-1 flex-shrink-0"
                                  title="មើលបញ្ជីភាគទាំងអស់នៃរឿងនេះ"
                                >
                                  <span>🔍 គ្រប់គ្រង ({toKhmerNum(epsCount)} វីដេអូ)</span>
                                </button>
                              </div>

                              {/* Live Strip of All Uploaded Videos for the Selected Series */}
                              {sortedSelEps.length > 0 && (
                                <div className="pt-2 border-t border-zinc-800/80 space-y-1.5">
                                  <div className="flex items-center justify-between text-[10px] font-sans">
                                    <span className="font-bold text-zinc-300">
                                      🎞️ វីដេអូទាំងអស់ដែលបានបង្ហោះក្នុងរឿងនេះ ({toKhmerNum(sortedSelEps.length)} វីដេអូ)៖
                                    </span>
                                    <span className="text-zinc-500">ចុចលើភាគណាមួយដើម្បីកែប្រែ</span>
                                  </div>
                                  <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto pr-1 scrollbar-thin">
                                    {sortedSelEps.map((ep: any, idx: number) => {
                                      const isVipEp = isEpisodeVipByVideoOrder(sel, ep);
                                      return (
                                        <button
                                          key={`formb-ep-chip-${sel.id}-${ep.episodeNumber}-${idx}`}
                                          type="button"
                                          onClick={() => handleStartEditEpisode(sel.id, ep)}
                                          className="px-2 py-1 rounded-lg bg-zinc-950 hover:bg-zinc-850 border border-zinc-800 hover:border-amber-500/40 text-[10px] font-bold text-zinc-200 flex items-center gap-1.5 transition-all cursor-pointer"
                                          title={`ចុចដើម្បីកែប្រែ ${ep.title || formatEpisodeLabel(ep, 'ភាគ ')}`}
                                        >
                                          <span className="text-amber-400 font-mono">#{toKhmerNum(idx + 1)}</span>
                                          <span className="text-white font-black">{formatEpisodeLabel(ep, 'ភាគ ')}</span>
                                          <span className={isVipEp ? 'text-amber-400' : 'text-emerald-400'}>
                                            {isVipEp ? '🔒' : '🔓'}
                                          </span>
                                        </button>
                                      );
                                    })}
                                  </div>
                                </div>
                              )}
                            </div>
                          );
                        })()}
                      </div>
                    );
                  })()}

                  {/* Step 2: Episode Number, Title & Season */}
                  <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                    <div className="space-y-1">
                      <label className="block text-[11px] font-bold text-amber-400">លេខភាគ (ឧ. ១ ឬ ភាគ១-១៩)</label>
                      <input 
                        type="text"
                        required
                        placeholder="ឧ. ១ ឬ ១-១៩ ឬ ភាគ១-១៩"
                        value={newEpNumber}
                        onChange={(e) => {
                          const raw = e.target.value;
                          setNewEpNumber(raw);
                          const range = extractEpisodeRangeText(raw);
                          if (range) {
                            setNewEpTitle(`ភាគ${range}`);
                          } else {
                            const parsed = parseEpisodeNumberFromTitle(raw, 1);
                            if (!newEpTitle || /^ភាគ(?:\s*ទី)?\s*(\d+|[០-៩]+)(?:\s*[-–—~]\s*(\d+|[០-៩]+))?$/i.test(newEpTitle.trim())) {
                              setNewEpTitle(/^ភាគ/i.test(raw.trim()) ? toKhmerNum(raw.trim()) : `ភាគ ${toKhmerNum(parsed)}`);
                            }
                          }
                        }}
                        className="w-full px-3.5 py-2 bg-zinc-950 border border-amber-500/40 rounded-xl text-xs text-white font-sans focus:outline-none focus:border-amber-400"
                      />
                    </div>

                    <div className="space-y-1">
                      <label className="block text-[11px] font-bold text-zinc-400">រដូវកាលទី (ឧ. ១-២, 0 = គ្មាន)</label>
                      <input 
                        type="text"
                        placeholder="ឧ. ១ ឬ រដូវកាលទី១-២"
                        value={newEpSeasonNumber === 0 ? '' : newEpSeasonNumber}
                        onChange={(e) => setNewEpSeasonNumber(e.target.value === '' ? 0 : e.target.value)}
                        className="w-full px-3.5 py-2 bg-zinc-950 border border-zinc-850 rounded-xl text-xs text-white placeholder-zinc-600 font-sans focus:outline-none focus:border-red-650"
                      />
                    </div>

                    <div className="sm:col-span-2 space-y-1">
                      <div className="flex items-center justify-between">
                        <label className="block text-[11px] font-bold text-zinc-400">ចំណងជើងភាគ (ឧ. ភាគ១-១៩)</label>
                        <span className="text-[10px] text-zinc-500 font-mono">រយៈពេល៖ <span className="text-red-400 font-bold">{newEpDuration || 'គណនាស្វ័យប្រវត្ត'}</span></span>
                      </div>
                      <input 
                        type="text"
                        placeholder="ឧទាហរណ៍៖ ភាគ ១ ឬ ភាគ១-១៩"
                        value={newEpTitle}
                        onChange={(e) => {
                          const val = e.target.value;
                          setNewEpTitle(val);
                          const range = extractEpisodeRangeText(val);
                          if (range) {
                            setNewEpNumber(range);
                          } else {
                            const parsed = parseEpisodeNumberFromTitle(val, 0);
                            if (parsed > 0) {
                              setNewEpNumber(parsed);
                            }
                          }
                        }}
                        className="w-full px-3.5 py-2 bg-zinc-950 border border-zinc-850 rounded-xl text-xs text-white placeholder-zinc-600 font-sans focus:outline-none focus:border-red-650"
                      />
                    </div>
                  </div>

                  {/* Step 3: Dual Server Video Sources (Server 1 ខ្មែរ + Server 2 អង់គ្លេស / Backup) */}
                  <div className="space-y-3 p-3.5 rounded-xl bg-zinc-950/80 border border-zinc-850">
                    <div className="flex items-center justify-between pb-1 border-b border-zinc-850">
                      <span className="text-[11px] font-black uppercase text-zinc-200 font-sans flex items-center gap-1.5">
                        <Film className="w-3.5 h-3.5 text-red-500" />
                        <span>២. ប្រភពវីដេអូ (Server 1 ខ្មែរ & Server 2 អង់គ្លេស)</span>
                      </span>
                      <span className="text-[10px] text-zinc-400 font-sans">
                        * បំពេញ Server 1 ឬ Server 2 ឬទាំងពីរ
                      </span>
                    </div>

                    {/* Server 1 & Server 2 Tab Switcher */}
                    <div className="grid grid-cols-2 gap-2 p-1 bg-zinc-900 rounded-xl border border-zinc-800">
                      <button
                        type="button"
                        onClick={() => setActiveEpisodeServerTab('server1')}
                        className={`py-2 px-3 rounded-lg text-xs font-black transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
                          activeEpisodeServerTab === 'server1'
                            ? 'bg-gradient-to-r from-red-650 to-red-700 text-white shadow-lg'
                            : 'text-zinc-400 hover:text-zinc-200 hover:bg-zinc-850/50'
                        }`}
                      >
                        <span>🇰🇭 Server 1 (មេ / និយាយខ្មែរ)</span>
                        {newEpVideoUrl && <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />}
                      </button>

                      <button
                        type="button"
                        onClick={() => setActiveEpisodeServerTab('server2')}
                        className={`py-2 px-3 rounded-lg text-xs font-black transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
                          activeEpisodeServerTab === 'server2'
                            ? 'bg-gradient-to-r from-blue-650 to-indigo-700 text-white shadow-lg'
                            : 'text-zinc-400 hover:text-zinc-200 hover:bg-zinc-850/50'
                        }`}
                      >
                        <span>🌐 Server 2 (បម្រុង / English / Sub)</span>
                        {newEpVideoUrlEn && <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />}
                      </button>
                    </div>

                    {/* Hidden File Inputs for Server 1 and Server 2 */}
                    <input 
                      ref={fileInputRef}
                      type="file"
                      accept="video/mp4,video/*"
                      onChange={(e) => handleDirectFileUpload(e, 'server1')}
                      className="hidden"
                    />
                    <input 
                      ref={fileInputServer2Ref}
                      type="file"
                      accept="video/mp4,video/*"
                      onChange={(e) => handleDirectFileUpload(e, 'server2')}
                      className="hidden"
                    />

                    {/* Server 1 Tab Panel */}
                    {activeEpisodeServerTab === 'server1' && (
                      <div className="space-y-3 animate-fade-in">
                        <div className="flex items-center justify-between">
                          <span className="text-[11px] font-bold text-red-400 flex items-center gap-1">
                            <span>🇰🇭 តំណភ្ជាប់វីដេអូ Server 1 (Khmer Dubbed / Main)</span>
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              if (fileInputRef.current) fileInputRef.current.click();
                            }}
                            disabled={uploadingFile}
                            className="text-[10px] bg-red-650/20 hover:bg-red-650 text-red-400 hover:text-white border border-red-500/30 px-2.5 py-1 rounded-lg flex items-center gap-1 cursor-pointer transition-all disabled:opacity-40 font-bold"
                          >
                            <Upload className="w-3 h-3" />
                            <span>Upload MP4 ទៅ Server 1</span>
                          </button>
                        </div>

                        <input 
                          ref={videoUrlInputRef}
                          type="text"
                          placeholder="https://... (បញ្ចូលតំណភ្ជាប់វីដេអូ Server 1 MP4, Google Drive, Dropbox, ឬ Direct Stream)"
                          value={newEpVideoUrl}
                          onChange={(e) => {
                            const val = e.target.value;
                            const transformed = convertToDirectStreamUrl(val);
                            setNewEpVideoUrl(transformed);
                          }}
                          className="w-full px-3.5 py-2.5 bg-zinc-950 border border-zinc-800 rounded-xl text-xs text-white placeholder-zinc-700 font-sans focus:outline-none focus:border-red-500 font-mono"
                        />

                        {newEpVideoUrl && (newEpVideoUrl.includes('drive.google.com') || newEpVideoUrl.includes('docs.google.com') || newEpVideoUrl.includes('dropbox.com') || newEpVideoUrl.includes('dl.dropboxusercontent.com') || newEpVideoUrl.includes('id=')) && (
                          <div className="text-[10px] text-emerald-400 bg-emerald-950/40 border border-emerald-900/40 px-2.5 py-1.5 rounded-lg flex items-center gap-1.5 font-sans">
                            <CheckCircle className="w-3.5 h-3.5 text-emerald-450 flex-shrink-0" />
                            <span>✓ Server 1: ប្រព័ន្ធបានបំប្លែងតំណភ្ជាប់ Cloud ទៅជា "Direct Stream" ដោយស្វ័យប្រវត្ត!</span>
                          </div>
                        )}
                      </div>
                    )}

                    {/* Server 2 Tab Panel */}
                    {activeEpisodeServerTab === 'server2' && (
                      <div className="space-y-3 animate-fade-in">
                        <div className="flex items-center justify-between">
                          <span className="text-[11px] font-bold text-blue-400 flex items-center gap-1">
                            <span>🌐 តំណភ្ជាប់វីដេអូ Server 2 (English / Backup / Subtitle)</span>
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              if (fileInputServer2Ref.current) fileInputServer2Ref.current.click();
                            }}
                            disabled={uploadingFile}
                            className="text-[10px] bg-blue-600/20 hover:bg-blue-600 text-blue-400 hover:text-white border border-blue-500/30 px-2.5 py-1 rounded-lg flex items-center gap-1 cursor-pointer transition-all disabled:opacity-40 font-bold"
                          >
                            <Upload className="w-3 h-3" />
                            <span>Upload MP4 ទៅ Server 2</span>
                          </button>
                        </div>

                        <input 
                          ref={videoUrlEnInputRef}
                          type="text"
                          placeholder="https://... (បញ្ចូលតំណភ្ជាប់វីដេអូ Server 2 MP4, Google Drive, Dropbox, ឬ Direct Stream)"
                          value={newEpVideoUrlEn}
                          onChange={(e) => {
                            const val = e.target.value;
                            const transformed = convertToDirectStreamUrl(val);
                            setNewEpVideoUrlEn(transformed);
                          }}
                          className="w-full px-3.5 py-2.5 bg-zinc-950 border border-zinc-800 rounded-xl text-xs text-white placeholder-zinc-700 font-sans focus:outline-none focus:border-blue-500 font-mono"
                        />

                        {newEpVideoUrlEn && (newEpVideoUrlEn.includes('drive.google.com') || newEpVideoUrlEn.includes('docs.google.com') || newEpVideoUrlEn.includes('dropbox.com') || newEpVideoUrlEn.includes('dl.dropboxusercontent.com') || newEpVideoUrlEn.includes('id=')) && (
                          <div className="text-[10px] text-emerald-400 bg-emerald-950/40 border border-emerald-900/40 px-2.5 py-1.5 rounded-lg flex items-center gap-1.5 font-sans">
                            <CheckCircle className="w-3.5 h-3.5 text-emerald-450 flex-shrink-0" />
                            <span>✓ Server 2: ប្រព័ន្ធបានបំប្លែងតំណភ្ជាប់ Cloud ទៅជា "Direct Stream" ដោយស្វ័យប្រវត្ត!</span>
                          </div>
                        )}
                      </div>
                    )}

                    {/* Progress upload HUD bar with Speed, Remaining Time, Pause, Resume, and Cancel manual handles */}
                    {uploadingFile && (
                      <div className="p-4 rounded-xl bg-zinc-950 border border-zinc-800 space-y-3.5">
                        <div className="flex items-center justify-between text-[11px] font-mono">
                          <span className={`${uploadHasFailed ? 'text-rose-500' : uploadIsPaused ? 'text-amber-500' : 'text-emerald-400 animate-pulse'} font-bold`}>
                            {uploadHasFailed 
                              ? '⚠️ ការបង្ហោះបានកាត់ផ្តាច់' 
                              : uploadIsPaused 
                                ? '⏸️ បានផ្អាក (Paused)' 
                                : `🚀 កំពុងបញ្ជូន ${targetUploadServer === 'server2' ? 'Server 2' : 'Server 1'} (${uploadProgress}%)`}
                          </span>
                          <span className="text-zinc-500 font-bold">{uploadSpeed}</span>
                        </div>

                        <div className="w-full h-2 bg-zinc-900 rounded-full overflow-hidden relative">
                          <div 
                            className={`h-full transition-all duration-300 rounded-full ${
                              uploadHasFailed 
                                ? 'bg-gradient-to-r from-rose-500 to-red-600' 
                                : uploadIsPaused 
                                  ? 'bg-gradient-to-r from-amber-500 to-yellow-600' 
                                  : targetUploadServer === 'server2'
                                    ? 'bg-gradient-to-r from-blue-600 via-cyan-500 to-teal-400'
                                    : 'bg-gradient-to-r from-red-600 via-amber-500 to-emerald-500'
                            }`}
                            style={{ width: `${uploadProgress}%` }}
                          ></div>
                        </div>

                        {uploadRemainingTime && !uploadHasFailed && (
                          <div className="flex items-center justify-between text-[10px] text-zinc-500 font-sans">
                            <span>រយៈពេលនៅសល់៖</span>
                            <span className="font-mono text-zinc-300 font-semibold">{uploadRemainingTime}</span>
                          </div>
                        )}

                        <div className="flex items-center gap-2 pt-1 justify-center">
                          {uploadIsPaused || uploadHasFailed ? (
                            <button
                              type="button"
                              onClick={handleResumeUpload}
                              className="px-3 py-1.5 bg-emerald-650 hover:bg-emerald-600 text-white font-bold text-[10px] rounded-lg flex items-center gap-1 cursor-pointer transition-all border border-emerald-500/10"
                            >
                              <Play className="w-3 h-3 fill-white" />
                              <span>{uploadHasFailed ? 'ព្យាយាមឡើងវិញ (Retry/Resume)' : 'បន្តការ Upload (Resume)'}</span>
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={handlePauseUpload}
                              className="px-3 py-1.5 bg-amber-650/20 hover:bg-amber-650/35 text-amber-450 font-bold text-[10px] rounded-lg flex items-center gap-1 cursor-pointer transition-all border border-amber-500/10"
                            >
                              <Pause className="w-3 h-3 text-amber-450 fill-amber-450" />
                              <span>ផ្អាកជាបណ្ដោះអាសន្ន (Pause)</span>
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={handleCancelUpload}
                            className="px-3 py-1.5 bg-zinc-900 hover:bg-zinc-800 text-rose-500 font-bold text-[10px] rounded-lg flex items-center gap-1 cursor-pointer transition-all border border-zinc-800"
                          >
                            <X className="w-3 h-3" />
                            <span>បោះបង់ (Cancel)</span>
                          </button>
                        </div>
                      </div>
                    )}

                    <div className="bg-zinc-950/60 border border-zinc-900/60 rounded-xl p-3 space-y-1 text-[10px] text-zinc-400 leading-relaxed font-sans">
                      <p className="font-semibold text-zinc-300">💡 ណែនាំសម្រាប់តំណភ្ជាប់ស្ទ្រីម (Cloud Stream Tips):</p>
                      <ul className="list-disc pl-4 space-y-0.5">
                        <li><strong>Google Drive / Dropbox:</strong> បិទភ្ជាប់លីងចែករំលែកធម្មតា រួចប្រឡោះខាងលើនឹងបំប្លែងជាលីងចាក់ផ្ទាល់ដោយស្វ័យប្រវត្តិ។</li>
                        <li><strong>ឯកសារផ្ទាល់:</strong> ត្រូវតែជាលីង raw ដែលបញ្ចប់ដោយកន្ទុយ <code className="text-red-400 font-mono">.mp4</code> ដូចជាពី Firebase Storage ឬ AWS S3 ជាដើម។</li>
                        <li><strong>YouTube:</strong> មិនអាចយកលីងទំព័រ YouTube មកចាក់ដោយផ្ទាល់ក្នុង HTML5 player នេះបានទេ។</li>
                      </ul>
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={addingEp || uploadingFile}
                    className="w-full py-2.5 bg-gradient-to-r from-emerald-600 via-emerald-500 to-teal-600 hover:brightness-110 text-zinc-950 font-black text-xs rounded-xl flex items-center justify-center gap-1.5 transition-all cursor-pointer shadow-lg disabled:opacity-40"
                  >
                    {addingEp ? <Loader2 className="w-4 h-4 animate-spin text-zinc-950" /> : <CheckCircle className="w-4 h-4 text-zinc-950" />}
                    <span>➕ បន្ថែមភាគទៅកាន់ Server 1 & Server 2</span>
                  </button>
                </form>
              </div>

            </div>
            )}

            {/* Bottom Row: List and manage Column spanning full width */}
            {showSeriesList && (
              <div className="w-full space-y-6 animate-fade-in">
              
              <div className={`rounded-2xl shadow-xl p-6 space-y-5 border transition-all ${
                appTheme === 'light'
                  ? 'bg-white/75 backdrop-blur-md border-zinc-200/80 text-zinc-900 shadow-zinc-200/50'
                  : appTheme === 'cosmic'
                    ? 'bg-[#0f113a]/75 backdrop-blur-md border-cyan-500/10 text-white shadow-black/20'
                    : 'bg-zinc-900/75 backdrop-blur-md border-zinc-800/40 text-zinc-100 shadow-black/30'
              }`}>
                <div className="flex items-center justify-between pb-3 border-b border-zinc-800/40">
                  <div className="flex items-center gap-2">
                    {activeTab === 'movie' ? (
                      <Film className="w-5 h-5 text-amber-400" />
                    ) : activeTab === 'anime' ? (
                      <Sparkles className="w-5 h-5 text-pink-400" />
                    ) : activeTab === 'donghua' ? (
                      <Zap className="w-5 h-5 text-cyan-400" />
                    ) : activeTab === 'recap' ? (
                      <Sparkles className="w-5 h-5 text-purple-400" />
                    ) : activeTab === 'ai' ? (
                      <Radio className="w-5 h-5 text-teal-400" />
                    ) : (
                      <Tv className="w-5 h-5 text-emerald-400" />
                    )}
                    <h3 className={`text-sm font-black uppercase font-sans ${appTheme === 'light' ? 'text-zinc-800' : 'text-zinc-200'}`}>
                      {activeTab === 'movie' 
                        ? `🎬 បញ្ជីរឿង Movie / ភាពយន្ត (${seriesList.filter(s => getSeriesDomain(s) === 'movie').length})`
                        : activeTab === 'anime'
                        ? `🎌 បញ្ជីរឿង Anime (${seriesList.filter(s => getSeriesDomain(s) === 'anime').length})`
                        : activeTab === 'donghua'
                        ? `🐉 បញ្ជីរឿង Donghua (${seriesList.filter(s => getSeriesDomain(s) === 'donghua').length})`
                        : activeTab === 'recap'
                        ? `🎧 បញ្ជីសម្រាយរឿង (${seriesList.filter(s => getSeriesDomain(s) === 'recap').length})`
                        : activeTab === 'ai'
                        ? `🤖 បញ្ជីរឿង AI (${seriesList.filter(s => getSeriesDomain(s) === 'ai').length})`
                        : `📺 បញ្ជីរឿងនិយាយខ្មែរ (${seriesList.filter(s => getSeriesDomain(s) === 'series').length})`
                      }
                    </h3>
                  </div>
                  <button 
                    onClick={fetchAdminData}
                    disabled={loadingData}
                    className="p-1 px-2.5 text-xs text-zinc-400 hover:text-white hover:bg-zinc-800 border border-zinc-800 rounded-lg flex items-center gap-1.5 cursor-pointer disabled:opacity-40"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${loadingData ? 'animate-spin' : ''}`} />
                    <span>ធ្វើឱ្យស្រស់</span>
                  </button>
                </div>

                {/* Category Filtering Tabs + Search + Sort Controls */}
                {!loadingData && seriesList.length > 0 && (() => {
                  const currentDomain: DomainTab = (activeTab === 'content' ? 'series' : activeTab) as DomainTab;
                  const availableCats = DOMAIN_CATEGORIES[currentDomain] || DOMAIN_CATEGORIES.series;

                  return (
                    <div className="space-y-3">
                      <div className="flex gap-2 overflow-x-auto pb-2 scrollbar-thin scrollbar-thumb-zinc-850 scrollbar-track-transparent">
                        {availableCats.map((cat) => {
                          const count = getSeriesForDomainAndCategory(seriesList, currentDomain, cat).length;
                          const isSelected = selectedListCat === cat;

                          return (
                            <button
                              key={cat}
                              type="button"
                              onClick={() => {
                                setSelectedListCat(cat);
                                setSelectedListSubGenre('ទាំងអស់');
                              }}
                              className={`px-3.5 py-2 rounded-xl text-xs sm:text-sm font-bold transition-all whitespace-nowrap flex items-center gap-1.5 cursor-pointer ${
                                isSelected
                                  ? 'bg-red-650 text-white shadow-md font-black'
                                  : appTheme === 'light'
                                    ? 'bg-zinc-100 text-zinc-700 hover:bg-zinc-200 hover:text-zinc-900 border border-zinc-200/60'
                                    : 'bg-zinc-950 text-zinc-300 hover:bg-zinc-900 hover:text-white border border-zinc-900'
                              }`}
                            >
                              <span>{cat}</span>
                              <span className={`px-1.5 py-0.5 text-[11px] rounded font-mono font-bold ${
                                isSelected ? 'bg-red-700/60 text-red-100' : 'bg-zinc-850 text-zinc-400'
                              }`}>
                                {count}
                              </span>
                            </button>
                          );
                        })}
                      </div>

                      {/* Sub-genre filter bar for Khmer Dubbed (series), matching the front-end */}
                      {currentDomain === 'series' && (
                        <div className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-zinc-950 border border-amber-500/30 overflow-x-auto scrollbar-none">
                          <span className="text-xs font-black text-amber-400 shrink-0 mr-1">🏷️ ប្រភេទ៖</span>
                          <div className="flex items-center gap-1.5 flex-wrap">
                            {KHMER_SUB_GENRES.map((genre) => {
                              const gCount = getSeriesForDomainAndCategory(seriesList, 'series', selectedListCat, genre).length;
                              const isSel = selectedListSubGenre === genre;
                              return (
                                <button
                                  key={`admin-list-subgenre-${genre}`}
                                  type="button"
                                  onClick={() => setSelectedListSubGenre(genre)}
                                  className={`px-2.5 py-1 rounded-lg text-xs font-bold border transition-all cursor-pointer flex items-center gap-1 shrink-0 ${
                                    isSel
                                      ? 'bg-amber-500 text-black border-amber-400 font-black shadow-sm'
                                      : 'bg-zinc-900 hover:bg-zinc-800 text-zinc-300 hover:text-white border-zinc-800'
                                  }`}
                                >
                                  <span>{genre}</span>
                                  <span className={`px-1 py-0.2 text-[10px] rounded font-mono ${isSel ? 'bg-black/20 text-black' : 'bg-zinc-800 text-zinc-400'}`}>
                                    {gCount}
                                  </span>
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      )}

                      {/* Search & Sort Controls aligned with Frontend */}
                      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 pt-1">
                        <div className="relative flex-1 max-w-md">
                          <Search className="w-4 h-4 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                          <input
                            type="text"
                            value={adminListSearchQuery}
                            onChange={(e) => setAdminListSearchQuery(e.target.value)}
                            placeholder="ស្វែងរកចំណងជើងរឿង ឬប្រភេទ..."
                            className="w-full pl-10 pr-8 py-2 rounded-xl bg-zinc-950 border border-zinc-800 text-xs sm:text-sm text-white placeholder-zinc-500 focus:outline-none focus:border-amber-500/60 font-sans"
                          />
                          {adminListSearchQuery && (
                            <button
                              type="button"
                              onClick={() => setAdminListSearchQuery('')}
                              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-white cursor-pointer"
                            >
                              <X className="w-4 h-4" />
                            </button>
                          )}
                        </div>

                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-xs sm:text-sm font-bold text-zinc-400 font-sans">តម្រៀបតាម៖</span>
                          <select
                            value={adminSortMode}
                            onChange={(e) => setAdminSortMode(e.target.value as CatalogSortMode)}
                            className="px-3 py-2 rounded-xl bg-zinc-950 border border-zinc-800 text-xs sm:text-sm font-bold text-zinc-100 focus:outline-none focus:border-amber-500/60 cursor-pointer font-sans"
                          >
                            <option value="best">⭐ ល្អបំផុត & ពេញនិយម</option>
                            <option value="latest">🆕 ថ្មីៗបំផុត</option>
                            <option value="alphabetical">🔤 លំដាប់អក្សរ (ក-អ / A-Z)</option>
                            <option value="episodes">🎞️ ចំនួនភាគច្រើនបំផុត</option>
                          </select>
                        </div>
                      </div>
                    </div>
                  );
                })()}

                {loadingData ? (
                  <div className="text-center py-16 flex flex-col items-center justify-center text-zinc-500">
                    <Loader2 className="w-8 h-8 animate-spin text-red-500" />
                  </div>
                ) : seriesList.length === 0 ? (
                  <div className="text-center py-16 text-zinc-500 text-sm italic">
                    មិនទាន់មានភាពយន្តណាមួយនៅក្នុងមូលដ្ឋានទិន្នន័យឡើយ។ សូមបង្កើតរឿងភាគនៅផ្នែកខាងឆ្វេង!
                  </div>
                ) : (() => {
                  const currentDomain: DomainTab = (activeTab === 'content' ? 'series' : activeTab) as DomainTab;
                  const baseDomainCategoryList = getSeriesForDomainAndCategory(
                    seriesList,
                    currentDomain,
                    selectedListCat,
                    currentDomain === 'series' ? selectedListSubGenre : undefined
                  );
                  const searchNormalized = adminListSearchQuery.trim().toLowerCase();
                  const searchFilteredList = baseDomainCategoryList.filter((s) => {
                    if (!searchNormalized) return true;
                    return (
                      (s.title || '').toLowerCase().includes(searchNormalized) ||
                      (s.description || '').toLowerCase().includes(searchNormalized) ||
                      (s.category || '').toLowerCase().includes(searchNormalized)
                    );
                  });
                  const charFilteredList = adminAlphabetChar
                    ? searchFilteredList.filter((s) => matchesAlphabetFilter(s, adminAlphabetChar))
                    : searchFilteredList;
                  const sortedFilteredList = sortSeriesOptimally(
                    charFilteredList,
                    adminAlphabetChar ? 'alphabetical' : adminSortMode
                  );

                  if (selectedManageSeries) {
                    const series = seriesList.find(s => s.id === selectedManageSeries.id) || selectedManageSeries;
                    const episodes = (series.episodes || []).slice().sort((a, b: any) => (Number(a.episodeNumber) || 0) - (Number(b.episodeNumber) || 0));
                    
                    return (
                      <div className="space-y-6 animate-fade-in">
                        {/* Back Navigation Bar */}
                        <div className="flex items-center justify-between gap-2 flex-wrap bg-zinc-900/40 p-3.5 rounded-2xl border border-zinc-850">
                          <button
                            type="button"
                            onClick={() => setSelectedManageSeries(null)}
                            className="flex items-center gap-2 px-3.5 py-2 bg-zinc-950 hover:bg-zinc-900 text-amber-500 hover:text-amber-400 border border-zinc-800 rounded-xl text-xs sm:text-sm font-black transition-all cursor-pointer shadow-md select-none"
                          >
                            👈 ត្រឡប់ក្រោយទៅបញ្ជីរឿង
                          </button>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => handleStartEditSeries(series)}
                              className="flex items-center gap-1.5 px-3.5 py-2 bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-500/30 rounded-xl text-xs sm:text-sm font-black transition-all cursor-pointer shadow-md select-none"
                            >
                              <Settings className="w-3.5 h-3.5" />
                              <span>កែការកំណត់រឿង</span>
                            </button>
                            <span className="text-xs sm:text-sm text-zinc-300 font-sans font-black hidden md:inline">
                              🎬 គ្រប់គ្រងភាគរឿងដោយឡែក
                            </span>
                          </div>
                        </div>

                        {/* Series Banner Details Card */}
                        <div className="bg-gradient-to-r from-zinc-950 to-zinc-900 border border-zinc-850 rounded-2xl p-4 sm:p-5 flex flex-col md:flex-row gap-5 items-start">
                          <img 
                            src={getCachedOrInitialImageSrc(series.coverUrl) || undefined} 
                            alt={series.title} 
                            className="w-24 h-36 rounded-xl object-cover border border-zinc-800 shadow-2xl flex-shrink-0"
                            decoding="async"
                            referrerPolicy="no-referrer"
                            onLoad={(e) => {
                              markImageAsLoaded(series.coverUrl, e.currentTarget.currentSrc || e.currentTarget.src);
                            }}
                            onError={(e) => {
                              const target = e.currentTarget;
                              const attempt = Number(target.dataset.attempt || '0');
                              const { nextSrc, nextAttempt } = getNextFallbackImageSrc(series.coverUrl, target.src, attempt);
                              if (nextSrc) {
                                target.dataset.attempt = String(nextAttempt);
                                target.src = nextSrc;
                              }
                            }}
                          />
                          <div className="space-y-3 min-w-0 flex-1">
                            <div className="flex items-center gap-2 flex-wrap">
                              <h2 className="text-base sm:text-lg font-black text-white">{series.title}</h2>
                              <span className="px-2.5 py-0.5 rounded bg-red-650/15 text-red-400 text-xs font-black uppercase tracking-wide border border-red-500/20">
                                {series.category}
                              </span>
                              {series.subGenre && (
                                <span className="px-2.5 py-0.5 rounded bg-amber-500/15 text-amber-300 text-xs font-black tracking-wide border border-amber-500/25 font-sans">
                                  🏷️ {series.subGenre}
                                </span>
                              )}
                              {Boolean(formatSeasonLabel(series)) && (
                                <span className="px-2.5 py-0.5 rounded bg-blue-500/15 text-blue-300 text-xs font-black uppercase tracking-wide border border-blue-500/25 font-sans">
                                  {formatSeasonLabel(series)}
                                </span>
                              )}
                            </div>
                            
                            <p className="text-xs sm:text-sm text-zinc-300 font-sans leading-relaxed">
                              {series.description || 'គ្មានការពិពណ៌នាឡើយ (No Description Provided)'}
                            </p>

                            {/* Active Series Configuration Badges */}
                            <div className="flex items-center gap-2 flex-wrap pt-1">
                              <span className={`px-2.5 py-1 rounded-lg border text-[11px] font-bold font-sans ${isSeriesFreeAll(series) ? 'bg-emerald-950/60 border-emerald-500/40 text-emerald-400' : 'bg-zinc-900 border-zinc-800 text-amber-400'}`}>
                                {isSeriesFreeAll(series) ? '🔓 FREE៖ បើកមើលហ្វ្រីគ្រប់វីដេអូទាំងអស់ (FREE ALL)' : `🔒 VIP៖ គិតចាប់ពីវីដេអូទី ${toKhmerNum(series.vipStartEpisode ?? 3)} ឡើងទៅ`}
                              </span>
                              <span className="px-2.5 py-1 rounded-lg bg-zinc-900 border border-zinc-800 text-[11px] font-bold text-cyan-300 font-sans">
                                📐 ទម្រង់ភាគ៖ {series.episodeLayout === 'none' ? '🚫 គ្មានភាគ (None / Movie)' : series.episodeLayout === 'grid' ? '🔢 ប្រអប់លេខ (Grid)' : '📋 បញ្ជី (Playlist)'}
                              </span>
                              <span className="px-2.5 py-1 rounded-lg bg-zinc-900 border border-zinc-800 text-[11px] font-bold text-zinc-300 font-sans">
                                🎞️ កម្រិត៖ {series.quality || '1080p'} {series.hideQualityBadge ? '(លាក់ស្លាកកម្រិតរូបភាព)' : ''}
                              </span>
                            </div>

                            <div className="flex items-center gap-3 flex-wrap text-xs text-zinc-400 font-sans font-bold">
                              <span>ID: <span className="font-mono text-zinc-300">{series.id}</span></span>
                              <span className="w-1.5 h-1.5 rounded-full bg-zinc-800" />
                              <span>ចំនួនភាគ៖ <span className="text-amber-400 font-black">{formatSeriesEpisodeBadge(series)}</span></span>
                              <span className="w-1.5 h-1.5 rounded-full bg-zinc-800" />
                              <span className="flex items-center gap-1 text-cyan-400">
                                <Eye className="w-3.5 h-3.5" />
                                <span>អ្នកមើលសរុប៖ <span className="font-mono font-black">{getSeriesTotalViews(series).toLocaleString()} ដង</span></span>
                              </span>
                              <span className="w-1.5 h-1.5 rounded-full bg-zinc-800" />
                              <span>ស្ថានភាព៖ <span className={series.isEnded ? "text-purple-400 animate-pulse" : "text-emerald-400"}>{series.isEnded ? "បានបញ្ចប់" : "កំពុងផ្សាយ"}</span></span>
                            </div>
                          </div>
                        </div>

                        {/* Episode Section */}
                        <div className="space-y-4">
                          <div className="flex items-center justify-between pb-2 border-b border-zinc-850">
                            <h3 className="text-sm sm:text-base font-black text-zinc-200">បញ្ជីភាគទាំងអស់នៃរឿងនេះ ({episodes.length})</h3>
                            <span className="text-xs text-zinc-400 font-sans">* ចុចលើ "កែប្រែ" ដើម្បីកែសម្រួល ឬលុបភាគ</span>
                          </div>

                          {episodes.length === 0 ? (
                            <div className="text-center py-12 text-zinc-500 text-xs sm:text-sm italic font-sans bg-zinc-950/25 border border-zinc-900 border-dashed rounded-xl">
                              មិនទាន់មានភាគនៅឡើយទេសម្រាប់រឿងនេះ។ សូមប្រើប្រាស់ផ្ទាំងបង្កើត និងបង្ហោះខាងលើដើម្បីបន្ថែមភាគ!
                            </div>
                          ) : (
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                              {episodes.map((ep: any, idx: number) => {
                                const directVideoUrl = convertToDirectStreamUrl(ep.videoUrl);
                                const isEpVipNow = isEpisodeVipByVideoOrder(series, ep);
                                return (
                                  <div 
                                    key={`ep-det-sep-${series.id}-${ep.episodeNumber}-${idx}`}
                                    className="bg-zinc-900/90 hover:bg-zinc-900 border border-zinc-850/60 rounded-xl p-3 flex gap-3.5 items-center justify-between transition-all hover:border-zinc-800 shadow-sm"
                                  >
                                    <div className="flex items-center gap-3 truncate min-w-0 flex-1">
                                      <DynamicEpisodeThumbnail 
                                        videoUrl={directVideoUrl}
                                        title={ep.title}
                                        fallbackUrl={series.coverUrl}
                                        episodeNumber={ep.episodeNumber}
                                        className="w-20 h-12 rounded-lg flex-shrink-0 object-cover shadow-sm bg-black border border-zinc-800"
                                      />
                                      <div className="truncate flex-1">
                                        <div className="flex items-center gap-1.5 truncate">
                                          <span className="px-2 py-0.5 bg-zinc-950 text-white rounded text-xs font-black tracking-wide font-sans">
                                            {formatEpisodeLabel(ep, 'ភាគ ')}
                                          </span>
                                          <span className={`px-1.5 py-0.5 rounded text-[10px] font-black font-sans border ${
                                            isEpVipNow
                                              ? 'bg-amber-500/15 border-amber-500/30 text-amber-400'
                                              : 'bg-emerald-500/15 border-emerald-500/30 text-emerald-400'
                                          }`}>
                                            {isEpVipNow ? `🔒 VIP (វីដេអូទី ${toKhmerNum(idx + 1)})` : `🔓 FREE (វីដេអូទី ${toKhmerNum(idx + 1)})`}
                                          </span>
                                          <h5 className="text-xs sm:text-sm font-black text-zinc-100 truncate pr-1">{ep.title}</h5>
                                        </div>
                                        <div className="flex items-center gap-2 mt-1.5 text-[11px] text-zinc-400 font-sans font-bold uppercase truncate">
                                          <span>រយៈពេល៖ <span className="text-zinc-300">{ep.duration}</span></span>
                                          <span className="w-1 h-0.5 rounded-full bg-zinc-800" />
                                          <span className={`px-1.5 py-0.5 rounded border text-[10px] font-mono ${ep.videoUrl ? 'bg-blue-950/40 border-blue-800/60 text-blue-400' : 'bg-zinc-950 border-zinc-850 text-zinc-500'}`}>
                                            Video: {ep.videoUrl ? '✓' : '❌'}
                                          </span>
                                        </div>
                                      </div>
                                    </div>
                                    <div className="flex items-center gap-1.5 flex-shrink-0">
                                      <button
                                        type="button"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          handleStartEditEpisode(series.id, ep);
                                        }}
                                        className="px-2.5 py-1.5 bg-zinc-850 hover:bg-zinc-800 border border-zinc-750 text-zinc-200 hover:text-white rounded-md transition-all cursor-pointer flex items-center gap-1 text-xs font-black shadow-sm"
                                      >
                                        ✏️ កែប្រែ
                                      </button>
                                      <button
                                        type="button"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          triggerDeleteEpisodeMatch(series.id, ep.episodeNumber, ep.title);
                                        }}
                                        className="p-1.5 bg-red-955/20 hover:bg-red-950/30 border border-red-900/30 text-red-400 rounded-md transition-all cursor-pointer"
                                      >
                                        ✕
                                      </button>
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  }

                  // 5-Column Grid View for Series List + Bottom Alphabet Filter Bar
                  return (
                    <div className="space-y-6">
                      {sortedFilteredList.length === 0 ? (
                        <div className="text-center py-14 text-zinc-400 text-sm font-sans space-y-3 bg-zinc-950/40 rounded-2xl border border-zinc-850">
                          <p>
                            មិនមានរឿងនៅក្នុងប្រភេទ "{selectedListCat}"
                            {adminAlphabetChar ? ` ដែលផ្ដើមដោយអក្សរ "${adminAlphabetChar}"` : ''}
                            {adminListSearchQuery ? ` សម្រាប់ការស្វែងរក "${adminListSearchQuery}"` : ''} ឡើយ។
                          </p>
                          {(adminAlphabetChar || adminListSearchQuery) && (
                            <button
                              type="button"
                              onClick={() => {
                                setAdminAlphabetChar('');
                                setAdminListSearchQuery('');
                              }}
                              className="px-4 py-2 rounded-xl bg-amber-500 text-black text-xs sm:text-sm font-black cursor-pointer hover:bg-amber-400 transition-all"
                            >
                              បង្ហាញរឿងទាំងអស់វិញ
                            </button>
                          )}
                        </div>
                      ) : (
                        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4 w-full animate-fade-in">
                          {sortedFilteredList.map((series) => {
                            const episodes = (series.episodes || []).slice().sort((a, b) => (Number(a.episodeNumber) || 0) - (Number(b.episodeNumber) || 0));
                            
                            return (
                              <div 
                                key={series.id}
                                className="bg-zinc-950 border border-zinc-900 rounded-2xl overflow-hidden transition-all duration-300 shadow-lg hover:shadow-xl hover:border-zinc-800 flex flex-col justify-between h-full"
                              >
                                {/* Card Top Area */}
                                <div className="relative w-full h-44 overflow-hidden bg-black/40 flex-shrink-0 group">
                                  <img 
                                    src={getCachedOrInitialImageSrc(series.coverUrl) || undefined} 
                                    alt={series.title} 
                                    className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105"
                                    loading="eager"
                                    decoding="async"
                                    referrerPolicy="no-referrer"
                                    onLoad={(e) => {
                                      markImageAsLoaded(series.coverUrl, e.currentTarget.currentSrc || e.currentTarget.src);
                                    }}
                                    onError={(e) => {
                                      const target = e.currentTarget;
                                      const attempt = Number(target.dataset.attempt || '0');
                                      const { nextSrc, nextAttempt } = getNextFallbackImageSrc(series.coverUrl, target.src, attempt);
                                      if (nextSrc) {
                                        target.dataset.attempt = String(nextAttempt);
                                        target.src = nextSrc;
                                      }
                                    }}
                                  />
                                  {/* Dark gradient overlay */}
                                  <div className="absolute inset-0 bg-gradient-to-t from-zinc-950 via-zinc-950/20 to-black/30" />
                                  
                                  {/* Category & Sub-genre Badges */}
                                  <div className="absolute top-3 left-3 flex flex-col items-start gap-1 max-w-[65%]">
                                    <span className="px-2 py-0.5 rounded bg-red-650/85 text-white text-[10px] sm:text-[11px] font-black uppercase tracking-wide border border-red-500/20 shadow-md truncate max-w-full">
                                      {series.category}
                                    </span>
                                    {Boolean(series.subGenre && series.subGenre !== series.category) && (
                                      <span className="px-2 py-0.5 rounded bg-amber-500/90 text-black text-[10px] font-black tracking-wide border border-amber-300 shadow-md truncate max-w-full font-sans">
                                        {series.subGenre}
                                      </span>
                                    )}
                                  </div>

                                  {/* Status Badges */}
                                  <div className="absolute top-3 right-3 flex flex-col items-end gap-1">
                                    {isSeriesFreeAll(series) && (
                                      <span className="px-2 py-0.5 rounded bg-gradient-to-r from-emerald-500 to-green-500 text-black text-[10px] sm:text-[11px] font-black uppercase tracking-wider border border-emerald-300 shadow-md">
                                        FREE
                                      </span>
                                    )}
                                    {Boolean(formatSeasonLabel(series)) && (
                                      <span className="px-2 py-0.5 rounded bg-blue-600/85 text-white text-[10px] sm:text-[11px] font-black uppercase tracking-wide border border-blue-500/20 font-sans shadow-md">
                                        {formatSeasonLabel(series)}
                                      </span>
                                    )}
                                    {series.isEnded ? (
                                      <span className="px-2 py-0.5 rounded bg-purple-600/85 text-white text-[10px] sm:text-[11px] font-black uppercase tracking-wide border border-purple-500/20 font-sans shadow-md">
                                        រឿងបានបញ្ចប់
                                      </span>
                                    ) : (
                                      <span className="px-2 py-0.5 rounded bg-emerald-600/85 text-zinc-950 text-[10px] sm:text-[11px] font-black uppercase tracking-wide border border-emerald-500/20 font-sans shadow-md">
                                        កំពុងផ្សាយ
                                      </span>
                                    )}
                                  </div>
                                </div>

                                {/* Card Body Info */}
                                <div className="p-3.5 flex-1 flex flex-col justify-between space-y-2">
                                  <div className="space-y-1">
                                    <h4 className="text-xs sm:text-sm font-black text-white leading-snug line-clamp-2">{series.title}</h4>
                                    <p className="text-[11px] sm:text-xs text-zinc-400 line-clamp-2 leading-relaxed font-sans">
                                      {series.description || 'គ្មានការពិពណ៌នាឡើយ (No Description Provided)'}
                                    </p>
                                  </div>

                                  <div className="flex items-center justify-between text-[11px] text-zinc-400 font-sans font-bold uppercase pt-1.5 border-t border-zinc-900/60">
                                    <span className="text-cyan-400 font-mono flex items-center gap-1">
                                      <Eye className="w-3.5 h-3.5" />
                                      {getSeriesTotalViews(series).toLocaleString()} មើល
                                    </span>
                                    {!(episodes.length === 1 && !extractEpisodeRangeText(episodes[0]?.episodeRange || episodes[0]?.title)) && (
                                      <span className="text-amber-400 font-black">{formatSeriesEpisodeBadge(series)}</span>
                                    )}
                                  </div>
                                </div>

                                {/* Card Actions Footer */}
                                <div className="p-3 bg-zinc-900/40 border-t border-zinc-900/60 space-y-2 flex-shrink-0">
                                  {/* Primary Action Button: "គ្រប់គ្រងភាគ" */}
                                  <button
                                    type="button"
                                    onClick={() => setSelectedManageSeries(series)}
                                    className="w-full py-2 bg-amber-500 hover:bg-amber-400 text-black font-black text-xs sm:text-sm rounded-xl flex items-center justify-center gap-1.5 transition-all cursor-pointer shadow-md select-none font-sans"
                                  >
                                    <Tv className="w-3.5 h-3.5" />
                                    <span>គ្រប់គ្រង ({episodes.length} ភាគ)</span>
                                  </button>

                                  <div className="flex gap-1.5">
                                    <button
                                      type="button"
                                      onClick={() => handleToggleEnded(series)}
                                      className={`flex-1 py-1.5 rounded-lg text-[11px] font-bold transition-all border cursor-pointer ${
                                        series.isEnded
                                          ? 'bg-purple-950/40 border-purple-800/40 text-purple-300'
                                          : 'bg-emerald-950/40 border-emerald-800/40 text-emerald-400'
                                      }`}
                                      title={series.isEnded ? "ប្តូរទៅជាកំពុងផ្សាយ" : "កំណត់ថារឿងបានបញ្ចប់"}
                                    >
                                      {series.isEnded ? 'បានបញ្ចប់' : 'កំពុងផ្សាយ'}
                                    </button>
                                    
                                    <button
                                      type="button"
                                      onClick={() => handleToggleTrending(series)}
                                      className={`p-1.5 rounded-lg border transition-all cursor-pointer ${
                                        series.isTrending
                                          ? 'bg-orange-500/25 border-orange-500/40 text-orange-400'
                                          : 'bg-zinc-900 border-zinc-850 text-zinc-500'
                                      }`}
                                      title="កំពុងពេញនិយម"
                                    >
                                      <Flame className={`w-3.5 h-3.5 ${series.isTrending ? 'text-orange-400 fill-orange-400' : 'text-zinc-500'}`} />
                                    </button>

                                    <button
                                      type="button"
                                      onClick={() => handleStartEditSeries(series)}
                                      className="p-1.5 bg-zinc-900 hover:bg-zinc-850 border border-zinc-850 text-zinc-300 hover:text-white rounded-lg transition-all cursor-pointer"
                                      title="កែប្រែព័ត៌មានរឿង"
                                    >
                                      <Settings className="w-3.5 h-3.5" />
                                    </button>

                                    <button
                                      type="button"
                                      onClick={() => triggerDeleteSeriesMatch(series.id, series.title)}
                                      className="p-1.5 bg-red-955/20 hover:bg-red-955/25 border border-red-900/30 text-red-500 rounded-lg transition-all cursor-pointer"
                                      title="លុបរឿង"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  </div>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}

                      {/* Bottom Alphabet Filter Bar (ក ដល់ អ for Khmer tabs / A to Z for Donghua, Anime, Movie) */}
                      <AlphabetFilterBar
                        domain={currentDomain}
                        selectedChar={adminAlphabetChar}
                        onSelectChar={(char) => setAdminAlphabetChar(char)}
                        seriesInScope={searchFilteredList}
                        appTheme={appTheme}
                      />
                    </div>
                  );
              })()}

              </div>

            </div>
            )}

          </div>

        </div>
        ) : activeTab === 'subscribers' ? (
          /* TAB 2: MEMBERS AND SUBSCRIPTIONS DB SEED ENGINE */
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 align-start">
            
            {/* Activating VIP manually Panel */}
            <div className="lg:col-span-1">
              <div className={`rounded-2xl shadow-xl p-5 sm:p-6 space-y-4 border transition-all ${
                appTheme === 'light'
                  ? 'bg-white/75 backdrop-blur-md border-zinc-200/80 text-zinc-900 shadow-zinc-200/50'
                  : appTheme === 'cosmic'
                    ? 'bg-[#0f113a]/75 backdrop-blur-md border-cyan-500/10 text-white shadow-black/20'
                    : 'bg-zinc-900/75 backdrop-blur-md border-zinc-800/40 text-zinc-100 shadow-black/30'
              }`}>
                <div className="flex items-center gap-2 pb-3 border-b border-zinc-800/40">
                  <UserPlus className="w-4.5 h-4.5 text-red-500" />
                  <h3 className={`text-sm font-black uppercase font-sans ${appTheme === 'light' ? 'text-zinc-800' : 'text-zinc-200'}`}>បើក VIP ជូនអតិថិជន</h3>
                </div>

                <form onSubmit={handleManualSubActivation} className="space-y-4">
                  <div className="space-y-1">
                    <label className="block text-[11px] font-bold text-zinc-400 font-sans">UserId, Email, Chakra ID ឬ លេខទូរស័ព្ទអតិថិជន</label>
                    <input 
                      type="text"
                      required
                      list="admin-registered-users-list"
                      placeholder="ឧទាហរណ៍៖ yourname@gmail.com ឬ CK-123456 ឬ 012345678"
                      value={manualUserId}
                      onChange={(e) => {
                        const val = e.target.value;
                        setManualUserId(val);
                        const trimmed = val.trim().toLowerCase();
                        if (trimmed) {
                          const found = usersList.find((u: any) =>
                            (u.email || '').toLowerCase().trim() === trimmed ||
                            (u.chakraId || '').toLowerCase().trim() === trimmed ||
                            (u.phone || '').trim() === val.trim()
                          );
                          if (found) {
                            if (found.name) setManualUsername(found.name);
                            if (found.phone) setManualPhone(found.phone);
                          }
                        }
                      }}
                      className="w-full px-3.5 py-2.5 bg-zinc-950 border border-zinc-850 rounded-xl text-xs text-white placeholder-zinc-750 font-mono focus:outline-none focus:border-red-650"
                    />
                    <datalist id="admin-registered-users-list">
                      {usersList.map((u: any, idx: number) => (
                        <option key={`dl-user-${idx}`} value={u.email || u.chakraId || u.phone || ''}>
                          {`${u.name || ''} (${u.chakraId || ''} ${u.phone || ''})`}
                        </option>
                      ))}
                    </datalist>
                  </div>

                  <div className="space-y-1">
                    <label className="block text-[11px] font-bold text-zinc-400 font-sans">ឈ្មោះគណនីអតិថិជន (បំពេញស្វ័យប្រវត្តបើមានក្នុងប្រព័ន្ធ)</label>
                    <input 
                      type="text"
                      placeholder="ឧទាហរណ៍៖ សុខ ជា"
                      value={manualUsername}
                      onChange={(e) => setManualUsername(e.target.value)}
                      className="w-full px-3.5 py-2.5 bg-zinc-950 border border-zinc-850 rounded-xl text-xs text-white placeholder-zinc-750 font-sans focus:outline-none focus:border-red-650"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="block text-[11px] font-bold text-zinc-400 font-sans">លេខទូរស័ព្ទអតិថិជន (បើមាន)</label>
                    <input 
                      type="text"
                      placeholder="ឧទាហរណ៍៖ 012345678"
                      value={manualPhone}
                      onChange={(e) => setManualPhone(e.target.value)}
                      className="w-full px-3.5 py-2.5 bg-zinc-950 border border-zinc-850 rounded-xl text-xs text-white placeholder-zinc-750 font-mono focus:outline-none focus:border-red-650"
                    />
                  </div>

                  <div className="space-y-3 pt-1">
                    <label className="block text-[11px] font-black text-zinc-300 font-sans uppercase tracking-wide">
                      ជ្រើសរើសកញ្ចប់ថ្ងៃ VIP ដាច់ដោយឡែក (30 / 180 / 360 Days)
                    </label>

                    <div className="space-y-2.5">
                      {/* Package 1: 30 Days */}
                      <div
                        onClick={() => setManualDays(30)}
                        className={`p-3.5 rounded-xl border transition-all cursor-pointer flex items-center justify-between gap-3 ${
                          manualDays === 30
                            ? 'bg-amber-500/15 border-amber-500 shadow-lg shadow-amber-500/10'
                            : 'bg-zinc-950/90 border-amber-500/25 hover:border-amber-500/60'
                        }`}
                      >
                        <div className="flex items-center gap-3">
                          <div className="w-9 h-9 rounded-lg bg-amber-500/20 border border-amber-500/40 flex items-center justify-center text-amber-300 font-black text-xs font-mono shrink-0">
                            30D
                          </div>
                          <div>
                            <div className="text-xs font-black text-amber-300 font-sans">
                              កញ្ចប់ ៣០ ថ្ងៃ (30 Days)
                            </div>
                            <div className="text-[10px] text-zinc-400 font-sans">
                              រយៈពេល ១ ខែ • តម្លៃ $1.99
                            </div>
                          </div>
                        </div>
                        <span className={`px-2.5 py-1 rounded-lg text-[10px] font-black font-sans ${
                          manualDays === 30
                            ? 'bg-amber-500 text-black'
                            : 'bg-zinc-900 text-amber-400 border border-amber-500/30'
                        }`}>
                          {manualDays === 30 ? 'បានជ្រើសរើស ✓' : 'ជ្រើសរើស 30 ថ្ងៃ'}
                        </span>
                      </div>

                      {/* Package 2: 180 Days */}
                      <div
                        onClick={() => setManualDays(180)}
                        className={`p-3.5 rounded-xl border transition-all cursor-pointer flex items-center justify-between gap-3 ${
                          manualDays === 180
                            ? 'bg-cyan-500/15 border-cyan-400 shadow-lg shadow-cyan-500/10'
                            : 'bg-zinc-950/90 border-cyan-500/25 hover:border-cyan-500/60'
                        }`}
                      >
                        <div className="flex items-center gap-3">
                          <div className="w-9 h-9 rounded-lg bg-cyan-500/20 border border-cyan-500/40 flex items-center justify-center text-cyan-300 font-black text-xs font-mono shrink-0">
                            180D
                          </div>
                          <div>
                            <div className="text-xs font-black text-cyan-300 font-sans">
                              កញ្ចប់ ១៨០ ថ្ងៃ (180 Days)
                            </div>
                            <div className="text-[10px] text-zinc-400 font-sans">
                              រយៈពេល ៦ ខែ (6×30 ថ្ងៃ) • តម្លៃ $9.99
                            </div>
                          </div>
                        </div>
                        <span className={`px-2.5 py-1 rounded-lg text-[10px] font-black font-sans ${
                          manualDays === 180
                            ? 'bg-cyan-400 text-black'
                            : 'bg-zinc-900 text-cyan-300 border border-cyan-500/30'
                        }`}>
                          {manualDays === 180 ? 'បានជ្រើសរើស ✓' : 'ជ្រើសរើស 180 ថ្ងៃ'}
                        </span>
                      </div>

                      {/* Package 3: 360 Days */}
                      <div
                        onClick={() => setManualDays(360)}
                        className={`p-3.5 rounded-xl border transition-all cursor-pointer flex items-center justify-between gap-3 ${
                          manualDays === 360
                            ? 'bg-emerald-500/15 border-emerald-400 shadow-lg shadow-emerald-500/10'
                            : 'bg-zinc-950/90 border-emerald-500/25 hover:border-emerald-500/60'
                        }`}
                      >
                        <div className="flex items-center gap-3">
                          <div className="w-9 h-9 rounded-lg bg-emerald-500/20 border border-emerald-500/40 flex items-center justify-center text-emerald-300 font-black text-xs font-mono shrink-0">
                            360D
                          </div>
                          <div>
                            <div className="text-xs font-black text-emerald-300 font-sans">
                              កញ្ចប់ ៣៦០ ថ្ងៃ (360 Days)
                            </div>
                            <div className="text-[10px] text-zinc-400 font-sans">
                              រយៈពេល ១២ ខែ (12×30 ថ្ងៃ) • តម្លៃ $18.99
                            </div>
                          </div>
                        </div>
                        <span className={`px-2.5 py-1 rounded-lg text-[10px] font-black font-sans ${
                          manualDays === 360
                            ? 'bg-emerald-400 text-black'
                            : 'bg-zinc-900 text-emerald-300 border border-emerald-500/30'
                        }`}>
                          {manualDays === 360 ? 'បានជ្រើសរើស ✓' : 'ជ្រើសរើស 360 ថ្ងៃ'}
                        </span>
                      </div>
                    </div>

                    {/* Freely add (+30) or subtract (-30) days stepper */}
                    <div className="p-3 rounded-xl bg-zinc-950/90 border border-zinc-800 flex items-center justify-between gap-2">
                      <span className="text-[11px] font-bold text-zinc-300 font-sans">បូក / ដក ៣០ ថ្ងៃដោយសេរី៖</span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setManualDays(prev => Math.max(30, prev - 30))}
                          disabled={manualDays <= 30}
                          className="px-2.5 py-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500 text-rose-300 hover:text-white border border-rose-500/40 font-black text-xs transition-all active:scale-95 disabled:opacity-35 cursor-pointer flex items-center gap-1"
                          title="ដក ៣០ ថ្ងៃ (-30 Days)"
                        >
                          <Minus className="w-3.5 h-3.5" />
                          <span>30</span>
                        </button>
                        <span className="min-w-[68px] text-center px-2 py-1 rounded-lg bg-zinc-900 border border-zinc-700 text-amber-300 font-mono font-black text-xs">
                          {manualDays} ថ្ងៃ
                        </span>
                        <button
                          type="button"
                          onClick={() => setManualDays(prev => Math.min(3600, prev + 30))}
                          className="px-2.5 py-1.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500 text-emerald-300 hover:text-black border border-emerald-500/40 font-black text-xs transition-all active:scale-95 cursor-pointer flex items-center gap-1"
                          title="បូក ៣០ ថ្ងៃ (+30 Days)"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>30</span>
                        </button>
                      </div>
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={activatingSub}
                    className={`w-full py-3 font-black text-xs rounded-xl flex items-center justify-center gap-2 transition-all cursor-pointer disabled:opacity-40 shadow-md ${
                      manualDays >= 360
                        ? 'bg-emerald-500 hover:bg-emerald-400 text-black'
                        : manualDays >= 180
                          ? 'bg-cyan-500 hover:bg-cyan-400 text-black'
                          : 'bg-amber-500 hover:bg-amber-400 text-black'
                    }`}
                  >
                    {activatingSub ? <Loader2 className="w-4 h-4 animate-spin" /> : <Unlock className="w-4 h-4" />}
                    <span>
                      បើកសមាជិកភាព VIP ({toKhmerNum(manualDays)} ថ្ងៃ / {manualDays} Days) ➔
                    </span>
                  </button>
                </form>
              </div>
            </div>

            {/* List Subscribers panel */}
            <div className="lg:col-span-2">
              <div className={`rounded-2xl shadow-xl p-6 space-y-5 border transition-all ${
                appTheme === 'light'
                  ? 'bg-white/75 backdrop-blur-md border-zinc-200/80 text-zinc-900 shadow-zinc-200/50'
                  : appTheme === 'cosmic'
                    ? 'bg-[#0f113a]/75 backdrop-blur-md border-cyan-500/10 text-white shadow-black/20'
                    : 'bg-zinc-900/75 backdrop-blur-md border-zinc-800/40 text-zinc-100 shadow-black/30'
              }`}>
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-zinc-800/40">
                  <div className="flex flex-wrap items-center gap-2">
                    <Users className="w-5 h-5 text-red-500" />
                    <h3 className={`text-sm font-black uppercase font-sans ${appTheme === 'light' ? 'text-zinc-800' : 'text-zinc-200'}`}>បញ្ជីសមាជិក VIP សកម្ម ({subscribersList.length})</h3>
                    <span className="px-2 py-0.5 rounded-md bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 text-[10px] font-bold font-sans">
                      ↑ រៀបតាមលំដាប់៖ អ្នកទិញក្រោយគេនៅលើ
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <a 
                      href={`/api/admin/users-backup/download?userEmail=${encodeURIComponent(adminUser?.email || '')}`}
                      download
                      className="p-1 px-2.5 text-xs text-amber-400 hover:text-amber-300 bg-amber-950/20 hover:bg-amber-950/50 border border-amber-900/50 rounded-lg flex items-center gap-1.5 cursor-pointer transition-all font-sans font-semibold"
                      title="ទាញយកសំណុំទិន្នន័យ Backup គណនី និង VIP ទាំងអស់ (JSON File)"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>ទាញយក Backup (JSON)</span>
                    </a>
                    <button 
                      onClick={fetchAdminData}
                      disabled={loadingData}
                      className="p-1 px-2.5 text-xs text-zinc-400 hover:text-white hover:bg-zinc-800 border border-zinc-800 rounded-lg flex items-center gap-1.5 cursor-pointer disabled:opacity-40"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${loadingData ? 'animate-spin' : ''}`} />
                      <span>ធ្វើឱ្យស្រស់</span>
                    </button>
                  </div>
                </div>

                {/* 3 Separated Tier Filter Cards (30 Days / 180 Days / 360 Days) */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <button
                    type="button"
                    onClick={() => setVipSubTierFilter('all')}
                    className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                      vipSubTierFilter === 'all'
                        ? 'bg-red-650/20 border-red-500 text-white shadow-md'
                        : 'bg-zinc-950/80 border-zinc-800/80 text-zinc-400 hover:border-zinc-700'
                    }`}
                  >
                    <span className="text-[10px] font-bold uppercase block text-zinc-400 font-sans">VIP ទាំងអស់</span>
                    <span className="text-lg font-black font-mono text-white mt-0.5 block">
                      {subscribersList.length} <span className="text-[10px] font-sans font-normal text-zinc-400">គណនី</span>
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setVipSubTierFilter(30)}
                    className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                      vipSubTierFilter === 30
                        ? 'bg-amber-500/20 border-amber-400 text-amber-200 shadow-md'
                        : 'bg-zinc-950/80 border-amber-500/25 text-amber-300/80 hover:border-amber-500/50'
                    }`}
                  >
                    <span className="text-[10px] font-black uppercase block text-amber-400 font-sans">⚡ កញ្ចប់ ៣០ ថ្ងៃ (30D)</span>
                    <span className="text-lg font-black font-mono text-amber-300 mt-0.5 block">
                      {subscribersList.filter((s: any) => getSubscriberTierDays(s) === 30).length} <span className="text-[10px] font-sans font-normal text-amber-400/70">គណនី ($1.99)</span>
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setVipSubTierFilter(180)}
                    className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                      vipSubTierFilter === 180
                        ? 'bg-cyan-500/20 border-cyan-400 text-cyan-200 shadow-md'
                        : 'bg-zinc-950/80 border-cyan-500/25 text-cyan-300/80 hover:border-cyan-500/50'
                    }`}
                  >
                    <span className="text-[10px] font-black uppercase block text-cyan-400 font-sans">💎 កញ្ចប់ ១៨០ ថ្ងៃ (180D)</span>
                    <span className="text-lg font-black font-mono text-cyan-300 mt-0.5 block">
                      {subscribersList.filter((s: any) => getSubscriberTierDays(s) === 180).length} <span className="text-[10px] font-sans font-normal text-cyan-400/70">គណនី ($9.99)</span>
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setVipSubTierFilter(360)}
                    className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                      vipSubTierFilter === 360
                        ? 'bg-emerald-500/20 border-emerald-400 text-emerald-200 shadow-md'
                        : 'bg-zinc-950/80 border-emerald-500/25 text-emerald-300/80 hover:border-emerald-500/50'
                    }`}
                  >
                    <span className="text-[10px] font-black uppercase block text-emerald-400 font-sans">🏆 កញ្ចប់ ៣៦០ ថ្ងៃ (360D)</span>
                    <span className="text-lg font-black font-mono text-emerald-300 mt-0.5 block">
                      {subscribersList.filter((s: any) => getSubscriberTierDays(s) === 360).length} <span className="text-[10px] font-sans font-normal text-emerald-400/70">គណនី ($18.99)</span>
                    </span>
                  </button>
                </div>

                {loadingData ? (
                  <div className="text-center py-16 flex flex-col items-center justify-center text-zinc-500">
                    <Loader2 className="w-8 h-8 animate-spin text-red-500" />
                  </div>
                ) : subscribersList.length === 0 ? (
                  <div className="text-center py-16 text-zinc-650 text-sm italic font-sans">
                    មិនទាន់មានសមាជិក VIP ណាមួយត្រូវបានកត់ត្រាក្នុង MongoDB Atlas នៅឡើយទេ។
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs border-collapse">
                      <thead>
                        <tr className="border-b border-zinc-800 text-zinc-400 font-bold uppercase">
                          <th className="py-2.5 pr-3 w-10">ល.រ</th>
                          <th className="py-2.5 pr-3">អតិថិជន / គណនី (ID)</th>
                          <th className="py-2.5 pr-3">កញ្ចប់ថ្ងៃ VIP</th>
                          <th className="py-2.5 pr-3">ថ្ងៃទិញ / ផុតកំណត់</th>
                          <th className="py-2.5 pr-3">រាប់ថយក្រោយ VIP</th>
                          <th className="py-2.5 pr-3">ស្ថានភាព</th>
                          <th className="py-2.5 text-right">ប្ដូរ / បន្តកញ្ចប់ VIP (ដាច់ដោយឡែក)</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-zinc-900">
                        {sortVipSubscribersNewestFirst(
                          subscribersList.filter((sub: any) =>
                            vipSubTierFilter === 'all' ? true : getSubscriberTierDays(sub) === vipSubTierFilter
                          )
                        ).map((sub: any, idx: number) => {
                          const isExpired = new Date() > new Date(sub.expiresAt) || sub.status === 'expired';
                          return (
                            <tr key={`subRow-${sub.userId || idx}-${idx}`} className="hover:bg-zinc-950/40 transition-colors">
                              <td className="py-3 pr-3 font-mono text-[11px] font-black text-zinc-400 align-middle">
                                <span className={idx === 0 ? 'text-emerald-400' : 'text-zinc-400'}>#{idx + 1}</span>
                              </td>
                              <td className="py-3 pr-3 align-middle">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <span className="font-bold text-white">{sub.username}</span>
                                  {idx === 0 && !isExpired && (
                                    <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 border border-emerald-500/40 text-emerald-300 text-[9px] font-black font-sans">
                                      ថ្មីបំផុត
                                    </span>
                                  )}
                                </div>
                                {sub.phone && (
                                  <span className="text-[10px] text-amber-500 font-mono block">
                                    📞 {sub.phone}
                                  </span>
                                )}
                                <span className="text-[10px] text-zinc-500 font-mono block">{sub.userId}</span>
                              </td>
                              <td className="py-3 pr-3 align-middle">
                                {renderVipTierBadge(sub)}
                              </td>
                              <td className="py-3 pr-3 align-middle whitespace-nowrap">
                                <div className="text-emerald-300 font-mono text-[11px] font-semibold">
                                  ទិញ៖ {formatVipPurchaseDateTime(sub)}
                                </div>
                                <div className="text-zinc-400 font-mono text-[10px] mt-0.5">
                                  ផុត៖ {sub.expiresAt ? new Date(sub.expiresAt).toLocaleDateString('km-KH') : 'N/A'}
                                </div>
                              </td>
                              <td className="py-3 pr-3 align-middle">
                                {renderVipCountdown(sub.expiresAt)}
                              </td>
                              <td className="py-3 pr-3 align-middle whitespace-nowrap">
                                {isExpired ? (
                                  <span className="px-2 py-0.5 rounded-full bg-red-955/20 text-red-500 text-[10px] uppercase font-bold border border-red-900/30">Expired</span>
                                ) : (
                                  <span className="px-2 py-0.5 rounded-full bg-emerald-955/30 text-emerald-400 text-[10px] uppercase font-bold border border-emerald-950/50">Active VIP</span>
                                )}
                              </td>
                              <td className="py-3 text-right align-middle">
                                <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => handleAdjustVipDays(sub, 30)}
                                    disabled={activatingSub}
                                    className="px-2 py-1 bg-amber-500/20 hover:bg-amber-500 text-amber-300 hover:text-black font-black text-[10px] rounded-lg transition-all active:scale-95 disabled:opacity-40 cursor-pointer border border-amber-500/40 font-sans inline-flex items-center gap-0.5 whitespace-nowrap"
                                    title="បូកបន្ថែម +៣០ ថ្ងៃដោយសេរី (+30 Days)"
                                  >
                                    <Plus className="w-3 h-3" />
                                    <span>៣០ ថ្ងៃ</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleAdjustVipDays(sub, -30)}
                                    disabled={activatingSub}
                                    className="px-2 py-1 bg-orange-500/20 hover:bg-orange-500 text-orange-300 hover:text-black font-black text-[10px] rounded-lg transition-all active:scale-95 disabled:opacity-40 cursor-pointer border border-orange-500/40 font-sans inline-flex items-center gap-0.5 whitespace-nowrap"
                                    title="ដក -៣០ ថ្ងៃដោយសេរី (-30 Days)"
                                  >
                                    <Minus className="w-3 h-3" />
                                    <span>៣០ ថ្ងៃ</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleQuickActivateVip(sub, 180)}
                                    disabled={activatingSub}
                                    className="px-2 py-1 bg-cyan-500/15 hover:bg-cyan-500 text-cyan-300 hover:text-black font-black text-[10px] rounded-lg transition-all active:scale-95 disabled:opacity-40 cursor-pointer border border-cyan-500/40 font-sans whitespace-nowrap"
                                    title="បើក ឬបន្ត VIP ១៨០ ថ្ងៃ (180 Days / 6 ខែ)"
                                  >
                                    +១៨០ ថ្ងៃ
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleQuickActivateVip(sub, 360)}
                                    disabled={activatingSub}
                                    className="px-2 py-1 bg-emerald-500/15 hover:bg-emerald-500 text-emerald-300 hover:text-black font-black text-[10px] rounded-lg transition-all active:scale-95 disabled:opacity-40 cursor-pointer border border-emerald-500/40 font-sans whitespace-nowrap"
                                    title="បើក ឬបន្ត VIP ៣៦០ ថ្ងៃ (360 Days / 12 ខែ)"
                                  >
                                    +៣៦០ ថ្ងៃ
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleDeleteVip(sub.userId, sub.username)}
                                    disabled={deletingVip}
                                    className="px-2 py-1 bg-red-650/15 hover:bg-red-650 text-red-400 hover:text-white font-bold text-[10px] rounded-lg transition-all active:scale-95 disabled:opacity-40 cursor-pointer border border-red-550/30 font-sans inline-flex items-center gap-1 whitespace-nowrap"
                                  >
                                    លុប VIP 🗑️
                                  </button>
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}

              </div>
            </div>

          </div>
        ) : activeTab === 'receipts' ? (
          /* TAB 2.5: CREATED USER ACCOUNTS DIRECTORY */
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 align-start">
            
            {/* Left Panel: Created Accounts List */}
            <div className="lg:col-span-2 space-y-4">
              <div className={`rounded-2xl shadow-xl p-5 sm:p-6 border transition-all ${
                appTheme === 'light'
                  ? 'bg-white/75 backdrop-blur-md border-zinc-200/80 text-zinc-900 shadow-zinc-200/50'
                  : appTheme === 'cosmic'
                    ? 'bg-[#0f113a]/75 backdrop-blur-md border-cyan-500/10 text-white shadow-black/20'
                    : 'bg-zinc-900/75 backdrop-blur-md border-zinc-800/40 text-zinc-100 shadow-black/30'
              }`}>
                <div className="flex flex-col gap-4 pb-4 border-b border-zinc-800/40">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5">
                      <div className="p-2 bg-red-650/10 text-red-500 rounded-xl border border-red-500/20">
                        <UserCheck className="w-5 h-5 animate-pulse" />
                      </div>
                      <div>
                        <h3 className={`text-sm font-black uppercase font-sans ${appTheme === 'light' ? 'text-zinc-800' : 'text-zinc-200'}`}>គណនីដែលបានបង្កើតក្នុងប្រព័ន្ធ</h3>
                        <p className="text-xs text-zinc-400 mt-0.5">បញ្ជីរាយនាមគណនីអតិថិជន និងការបើក VIP ដាច់ដោយឡែក (៣០ ថ្ងៃ / ១៨០ ថ្ងៃ / ៣៦០ ថ្ងៃ)</p>
                      </div>
                    </div>

                    <div className="relative w-full sm:w-56">
                      <input
                        type="text"
                        placeholder="ស្វែងរកគណនី..."
                        value={userSearchQuery}
                        onChange={(e) => setUserSearchQuery(e.target.value)}
                        className="w-full px-3.5 py-2 bg-zinc-950 border border-zinc-850 rounded-xl text-xs text-white placeholder-zinc-600 focus:outline-none focus:border-red-500"
                      />
                    </div>
                  </div>

                  {/* Separated Filter Tabs for All / VIP / 30D / 180D / 360D / Normal */}
                  <div className="flex flex-wrap bg-zinc-950 border border-zinc-850 p-1.5 rounded-xl gap-1.5">
                    <button
                      type="button"
                      onClick={() => setUserTypeFilter('all')}
                      className={`px-3 py-1.5 rounded-lg text-[10px] sm:text-xs font-bold transition-all cursor-pointer ${
                        userTypeFilter === 'all'
                          ? 'bg-red-650 text-white shadow-lg'
                          : 'text-zinc-400 hover:text-white'
                      }`}
                    >
                      ទាំងអស់ ({usersList.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setUserTypeFilter('vip')}
                      className={`px-3 py-1.5 rounded-lg text-[10px] sm:text-xs font-bold transition-all flex items-center gap-1 cursor-pointer ${
                        userTypeFilter === 'vip'
                          ? 'bg-[#c19a49] text-white shadow-lg'
                          : 'text-zinc-400 hover:text-white'
                      }`}
                    >
                      👑 VIP សរុប ({vipUsersCount})
                    </button>
                    <button
                      type="button"
                      onClick={() => setUserTypeFilter('vip30')}
                      className={`px-3 py-1.5 rounded-lg text-[10px] sm:text-xs font-bold transition-all cursor-pointer border ${
                        userTypeFilter === 'vip30'
                          ? 'bg-amber-500 text-black border-amber-400 shadow-lg'
                          : 'bg-amber-500/10 text-amber-300 border-amber-500/30 hover:bg-amber-500/20'
                      }`}
                    >
                      ⚡ ៣០ ថ្ងៃ (30D)
                    </button>
                    <button
                      type="button"
                      onClick={() => setUserTypeFilter('vip180')}
                      className={`px-3 py-1.5 rounded-lg text-[10px] sm:text-xs font-bold transition-all cursor-pointer border ${
                        userTypeFilter === 'vip180'
                          ? 'bg-cyan-400 text-black border-cyan-300 shadow-lg'
                          : 'bg-cyan-500/10 text-cyan-300 border-cyan-500/30 hover:bg-cyan-500/20'
                      }`}
                    >
                      💎 ១៨០ ថ្ងៃ (180D)
                    </button>
                    <button
                      type="button"
                      onClick={() => setUserTypeFilter('vip360')}
                      className={`px-3 py-1.5 rounded-lg text-[10px] sm:text-xs font-bold transition-all cursor-pointer border ${
                        userTypeFilter === 'vip360'
                          ? 'bg-emerald-400 text-black border-emerald-300 shadow-lg'
                          : 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30 hover:bg-emerald-500/20'
                      }`}
                    >
                      🏆 ៣៦០ ថ្ងៃ (360D)
                    </button>
                    <button
                      type="button"
                      onClick={() => setUserTypeFilter('normal')}
                      className={`px-3 py-1.5 rounded-lg text-[10px] sm:text-xs font-bold transition-all cursor-pointer ${
                        userTypeFilter === 'normal'
                          ? 'bg-zinc-800 text-white shadow-lg'
                          : 'text-zinc-400 hover:text-white'
                      }`}
                    >
                      ធម្មតា ({normalUsersCount})
                    </button>
                  </div>
                </div>

                {/* User List Content */}
                {loadingData && usersList.length === 0 ? (
                  <div className="text-center py-16 flex flex-col items-center justify-center text-zinc-500">
                    <Loader2 className="w-8 h-8 animate-spin text-red-500" />
                  </div>
                ) : usersList.length === 0 ? (
                  <div className="text-center py-16 text-zinc-500">
                    <p className="text-sm italic">មិនទាន់មានគណនីណាមួយត្រូវបានបង្កើតឡើងនៅឡើយទេ!</p>
                  </div>
                ) : (() => {
                  const totalUsersFiltered = orderedRegisteredUsers.length;
                  const totalUserPages = Math.max(1, Math.ceil(totalUsersFiltered / USERS_PER_PAGE));
                  const safeUsersPage = Math.min(Math.max(1, currentUsersPage), totalUserPages);
                  const pageStartIdx = (safeUsersPage - 1) * USERS_PER_PAGE;
                  const pageEndIdx = Math.min(pageStartIdx + USERS_PER_PAGE, totalUsersFiltered);
                  const paginatedUsers = orderedRegisteredUsers.slice(pageStartIdx, pageEndIdx);

                  // Build compact page button list (always show 1, last, and +-2 around active page)
                  const pageItems: (number | 'ellipsis-left' | 'ellipsis-right')[] = [];
                  if (totalUserPages <= 9) {
                    for (let p = 1; p <= totalUserPages; p++) pageItems.push(p);
                  } else {
                    pageItems.push(1);
                    if (safeUsersPage > 4) pageItems.push('ellipsis-left');
                    const startP = Math.max(2, safeUsersPage - 2);
                    const endP = Math.min(totalUserPages - 1, safeUsersPage + 2);
                    for (let p = startP; p <= endP; p++) pageItems.push(p);
                    if (safeUsersPage < totalUserPages - 3) pageItems.push('ellipsis-right');
                    pageItems.push(totalUserPages);
                  }

                  return (
                  <div className="mt-4 space-y-3">
                    {/* Top Page Summary Bar */}
                    <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-zinc-950/70 border border-zinc-850 text-[11px] font-sans">
                      <span className="text-zinc-300">
                        ទំព័រ <strong className="text-amber-400 font-mono">{safeUsersPage}</strong> / <strong className="text-white font-mono">{totalUserPages}</strong>
                        <span className="text-zinc-500 mx-1.5">•</span>
                        គណនីទី <strong className="text-white font-mono">{totalUsersFiltered === 0 ? 0 : pageStartIdx + 1}–{pageEndIdx}</strong> នៃសរុប <strong className="text-emerald-400 font-mono">{totalUsersFiltered}</strong>
                        <span className="text-zinc-500 ml-1.5">(១០០ គណនី = ១ ទំព័រ)</span>
                      </span>
                      {totalUserPages > 1 && (
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => setCurrentUsersPage(p => Math.max(1, p - 1))}
                            disabled={safeUsersPage <= 1}
                            className="px-2 py-1 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-200 disabled:opacity-35 cursor-pointer inline-flex items-center gap-0.5 font-bold"
                          >
                            <ChevronLeft className="w-3.5 h-3.5" />
                            <span>មុន</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setCurrentUsersPage(p => Math.min(totalUserPages, p + 1))}
                            disabled={safeUsersPage >= totalUserPages}
                            className="px-2 py-1 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-200 disabled:opacity-35 cursor-pointer inline-flex items-center gap-0.5 font-bold"
                          >
                            <span>បន្ទាប់</span>
                            <ChevronRight className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      )}
                    </div>

                    <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs border-collapse">
                      <thead>
                        <tr className="border-b border-zinc-800 text-zinc-400 font-bold uppercase text-[10px]">
                          <th className="py-2.5 pr-2 w-10 text-center">#</th>
                          <th className="py-2.5">រូបភាព / ឈ្មោះគណនី</th>
                          <th className="py-2.5">លេខទូរស័ព្ទ / Email</th>
                          <th className="py-2.5">លេខសម្គាល់ ID (Chakra ID)</th>
                          <th className="py-2.5 text-center">ស្ថានភាព ID</th>
                          <th className="py-2.5 text-center">គ្រប់គ្រង VIP (+៣០ / -៣០ / ១៨០ / ៣៦០ ថ្ងៃ)</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-zinc-900">
                        {paginatedUsers.map((u: any, idx: number) => {
                            const rowNum = pageStartIdx + idx + 1;
                            const isIdValid = /^CK-[0-9]{6}$/.test(u.chakraId || '');
                            const matchedSub = findMatchedSubscriberForUser(u);
                            const isVip = matchedSub && !(new Date() > new Date(matchedSub.expiresAt) || matchedSub.status === 'expired');

                            return (
                              <tr key={`userRow-${u.email || u.id || rowNum}-${rowNum}`} className="hover:bg-zinc-950/40 transition-colors">
                                <td className="py-3 pr-2 text-center font-mono text-[10px] text-zinc-500">
                                  {rowNum}
                                </td>
                                <td className="py-3">
                                  <div className="flex items-center gap-2.5">
                                    <img
                                      src={u.picture || `https://api.dicebear.com/7.x/identicon/svg?seed=${u.email}`}
                                      alt={u.name}
                                      loading="lazy"
                                      decoding="async"
                                      className="w-8 h-8 rounded-full border border-zinc-850 object-cover"
                                      referrerPolicy="no-referrer"
                                    />
                                    <div>
                                      <span className="font-bold text-white block">{u.name || 'Anonymous User'}</span>
                                      <span className="text-[10px] text-zinc-550 font-mono">ចុះឈ្មោះ៖ {u.createdAt ? new Date(u.createdAt).toLocaleDateString('km-KH') : 'N/A'}</span>
                                    </div>
                                  </div>
                                </td>
                                <td className="py-3 text-zinc-300 font-mono">
                                  {u.phone || u.email || 'N/A'}
                                </td>
                                <td className="py-3 text-cyan-400 font-mono font-bold">
                                  {u.chakraId || 'N/A'}
                                </td>
                                <td className="py-3 text-center">
                                  {isIdValid ? (
                                    <span className="px-2.5 py-0.5 rounded-full bg-emerald-950/30 text-emerald-400 text-[10px] font-bold border border-emerald-950/50">
                                      ID ត្រឹមត្រូវ ✓
                                    </span>
                                  ) : (
                                    <span className="px-2.5 py-0.5 rounded-full bg-red-950/20 text-red-500 text-[10px] font-bold border border-red-900/30">
                                      ខុសទម្រង់ ✕
                                    </span>
                                  )}
                                </td>
                                <td className="py-3 text-center">
                                  {isVip ? (
                                    <div className="flex flex-col items-center justify-center gap-2">
                                      <div className="flex flex-wrap items-center justify-center gap-1.5">
                                        <span className="px-2.5 py-0.5 rounded-full bg-[#c19a49]/20 text-[#c19a49] text-[10px] uppercase font-black border border-[#c19a49]/30">
                                          VIP 👑
                                        </span>
                                        {matchedSub && renderVipTierBadge(matchedSub)}
                                        {matchedSub && renderVipCountdown(matchedSub.expiresAt)}
                                      </div>
                                      {matchedSub && (
                                        <span className="text-[10px] text-emerald-300/80 font-mono">
                                          ទិញ VIP៖ {formatVipPurchaseDateTime(matchedSub)}
                                        </span>
                                      )}
                                      <div className="flex flex-wrap items-center justify-center gap-1.5">
                                        <button
                                          type="button"
                                          onClick={() => handleAdjustVipDays(u, 30)}
                                          disabled={activatingSub}
                                          className="px-2 py-1 bg-amber-500/20 hover:bg-amber-500 text-amber-300 hover:text-black font-black text-[10px] rounded-lg transition-all active:scale-95 disabled:opacity-40 cursor-pointer border border-amber-500/40 font-sans inline-flex items-center gap-0.5"
                                          title="បូកបន្ថែម +៣០ ថ្ងៃដោយសេរី (+30 Days)"
                                        >
                                          <Plus className="w-3 h-3" />
                                          <span>៣០ ថ្ងៃ</span>
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => handleAdjustVipDays(u, -30)}
                                          disabled={activatingSub}
                                          className="px-2 py-1 bg-orange-500/20 hover:bg-orange-500 text-orange-300 hover:text-black font-black text-[10px] rounded-lg transition-all active:scale-95 disabled:opacity-40 cursor-pointer border border-orange-500/40 font-sans inline-flex items-center gap-0.5"
                                          title="ដក -៣០ ថ្ងៃដោយសេរី (-30 Days)"
                                        >
                                          <Minus className="w-3 h-3" />
                                          <span>៣០ ថ្ងៃ</span>
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => handleQuickActivateVip(u, 180)}
                                          disabled={activatingSub}
                                          className="px-2 py-1 bg-cyan-500/15 hover:bg-cyan-500 text-cyan-300 hover:text-black font-black text-[10px] rounded-lg transition-all active:scale-95 disabled:opacity-40 cursor-pointer border border-cyan-500/40 font-sans"
                                          title="បន្ថែម ១៨០ ថ្ងៃ (180 Days / 6 ខែ)"
                                        >
                                          +១៨០ ថ្ងៃ
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => handleQuickActivateVip(u, 360)}
                                          disabled={activatingSub}
                                          className="px-2 py-1 bg-emerald-500/15 hover:bg-emerald-500 text-emerald-300 hover:text-black font-black text-[10px] rounded-lg transition-all active:scale-95 disabled:opacity-40 cursor-pointer border border-emerald-500/40 font-sans"
                                          title="បន្ថែម ៣៦០ ថ្ងៃ (360 Days / 12 ខែ)"
                                        >
                                          +៣៦០ ថ្ងៃ
                                        </button>
                                        {matchedSub && (
                                          <button
                                            type="button"
                                            onClick={() => handleDeleteVip(matchedSub.userId, u.name || matchedSub.username)}
                                            disabled={deletingVip}
                                            className="px-2 py-1 bg-red-650/15 hover:bg-red-650 text-red-400 hover:text-white font-bold text-[10px] rounded-lg transition-all active:scale-95 disabled:opacity-40 cursor-pointer border border-red-550/30 font-sans"
                                          >
                                            លុប VIP 🗑️
                                          </button>
                                        )}
                                      </div>
                                    </div>
                                  ) : (
                                    <div className="inline-flex flex-wrap items-center justify-center gap-1.5">
                                      <button
                                        type="button"
                                        onClick={() => handleAdjustVipDays(u, 30)}
                                        disabled={activatingSub}
                                        className="px-2.5 py-1.5 bg-amber-500/20 hover:bg-amber-500 text-amber-300 hover:text-black border border-amber-500/40 font-black text-[10px] rounded-lg transition-all active:scale-95 disabled:opacity-40 cursor-pointer font-sans inline-flex items-center gap-0.5 whitespace-nowrap"
                                        title="បូក +៣០ ថ្ងៃ (បើក VIP 30 Days)"
                                      >
                                        <Plus className="w-3 h-3" />
                                        <span>៣០ ថ្ងៃ</span>
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => handleQuickActivateVip(u, 180)}
                                        disabled={activatingSub}
                                        className="px-2.5 py-1.5 bg-cyan-500/20 hover:bg-cyan-500 text-cyan-300 hover:text-black border border-cyan-500/40 font-black text-[10px] rounded-lg transition-all active:scale-95 disabled:opacity-40 cursor-pointer font-sans whitespace-nowrap"
                                        title="បើក VIP រយៈពេល ១៨០ ថ្ងៃ (180 Days — $9.99)"
                                      >
                                        +១៨០ ថ្ងៃ
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => handleQuickActivateVip(u, 360)}
                                        disabled={activatingSub}
                                        className="px-2.5 py-1.5 bg-emerald-500/20 hover:bg-emerald-500 text-emerald-300 hover:text-black border border-emerald-500/40 font-black text-[10px] rounded-lg transition-all active:scale-95 disabled:opacity-40 cursor-pointer font-sans whitespace-nowrap"
                                        title="បើក VIP រយៈពេល ៣៦០ ថ្ងៃ (360 Days — $18.99)"
                                      >
                                        +៣៦០ ថ្ងៃ
                                      </button>
                                    </div>
                                  )}
                                </td>
                              </tr>
                            );
                          })}
                      </tbody>
                    </table>
                    </div>

                    {/* Bottom Numbered Pagination Controls (100 Accounts = 1 Page) */}
                    {totalUserPages > 1 && (
                      <div className="pt-4 pb-2 flex flex-col sm:flex-row items-center justify-between gap-3 border-t border-zinc-850">
                        <span className="text-xs text-zinc-400 font-sans">
                          ទំព័រ <strong className="text-amber-400 font-mono">{safeUsersPage}</strong> / <strong className="text-white font-mono">{totalUserPages}</strong> — បង្ហាញគណនី <strong className="text-white font-mono">{pageStartIdx + 1}–{pageEndIdx}</strong> នៃ <strong className="text-white font-mono">{totalUsersFiltered}</strong>
                        </span>
                        <div className="flex flex-wrap items-center justify-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setCurrentUsersPage(p => Math.max(1, p - 1))}
                            disabled={safeUsersPage <= 1}
                            className="px-3 py-1.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 text-zinc-200 text-xs font-bold transition-all cursor-pointer border border-zinc-800 disabled:opacity-35 inline-flex items-center gap-1"
                          >
                            <ChevronLeft className="w-3.5 h-3.5" />
                            <span>ទំព័រមុន</span>
                          </button>

                          {pageItems.map((item) =>
                            typeof item === 'number' ? (
                              <button
                                key={`users-page-${item}`}
                                type="button"
                                onClick={() => setCurrentUsersPage(item)}
                                className={`min-w-[34px] h-8 px-2 rounded-xl text-xs font-mono font-black transition-all cursor-pointer border ${
                                  safeUsersPage === item
                                    ? 'bg-red-650 text-white border-red-500 shadow-md shadow-red-650/30'
                                    : 'bg-zinc-900 hover:bg-zinc-800 text-zinc-300 border-zinc-800'
                                }`}
                              >
                                {item}
                              </button>
                            ) : (
                              <span key={item} className="px-1.5 text-zinc-500 text-xs font-mono select-none">
                                …
                              </span>
                            )
                          )}

                          <button
                            type="button"
                            onClick={() => setCurrentUsersPage(p => Math.min(totalUserPages, p + 1))}
                            disabled={safeUsersPage >= totalUserPages}
                            className="px-3 py-1.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 text-zinc-200 text-xs font-bold transition-all cursor-pointer border border-zinc-800 disabled:opacity-35 inline-flex items-center gap-1"
                          >
                            <span>ទំព័រមុខ</span>
                            <ChevronRight className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                  );
                })()}
              </div>
            </div>

            {/* Right Panel: Account Stats Breakdown */}
            <div className="lg:col-span-1 space-y-4">
              <div className={`rounded-2xl shadow-xl p-5 sm:p-6 space-y-4 border transition-all ${
                appTheme === 'light'
                  ? 'bg-white/75 backdrop-blur-md border-zinc-200/80 text-zinc-900 shadow-zinc-200/50'
                  : appTheme === 'cosmic'
                    ? 'bg-[#0f113a]/75 backdrop-blur-md border-cyan-500/10 text-white shadow-black/20'
                    : 'bg-zinc-900/75 backdrop-blur-md border-zinc-800/40 text-zinc-100 shadow-black/30'
              }`}>
                <div className="flex items-center gap-2 pb-3 border-b border-zinc-800/40">
                  <span className="text-lg">📊</span>
                  <div>
                    <h3 className={`text-sm font-black uppercase font-sans ${appTheme === 'light' ? 'text-zinc-800' : 'text-zinc-200'}`}>ស្ថិតិគណនីទាំងអស់</h3>
                    <p className="text-[10px] text-zinc-450 mt-0.5">ព័ត៌មានលម្អិតអំពីគណនីដែលបានបង្កើត</p>
                  </div>
                </div>

                <div className="space-y-4 pt-1">
                  {/* Total Video Views Across Entire Platform */}
                  <div className="p-4 rounded-xl bg-zinc-950 border border-zinc-850 flex items-center justify-between">
                    <div>
                      <span className="text-zinc-400 text-xs block">ចំនួនអ្នកទស្សនាសរុប (Total Views)</span>
                      <span className="text-2xl font-black text-cyan-400 font-mono mt-1 block">
                        {seriesList.reduce((sum, s) => sum + getSeriesTotalViews(s), 0).toLocaleString()} <span className="text-xs text-zinc-500 font-sans">ដង</span>
                      </span>
                    </div>
                    <div className="p-3 rounded-xl bg-cyan-950/30 text-cyan-400 border border-cyan-950/50">
                      <Eye className="w-5 h-5" />
                    </div>
                  </div>

                  {/* Total Registered Users */}
                  <div className="p-4 rounded-xl bg-zinc-950 border border-zinc-850 flex items-center justify-between">
                    <div>
                      <span className="text-zinc-400 text-xs block">គណនីបង្កើតសរុប</span>
                      <span className="text-2xl font-black text-white font-mono mt-1 block">
                        {usersList.length}
                      </span>
                    </div>
                    <div className="p-3 rounded-xl bg-blue-950/30 text-blue-400 border border-blue-950/50">
                      <Users className="w-5 h-5" />
                    </div>
                  </div>

                  {/* Active VIPs + 30 / 180 / 360 Day Separated Breakdown */}
                  <div className="p-4 rounded-xl bg-zinc-950 border border-zinc-850 space-y-3">
                    <div className="flex items-center justify-between">
                      <div>
                        <span className="text-zinc-400 text-xs block">សមាជិក VIP សកម្មសរុប</span>
                        <span className="text-2xl font-black text-[#c19a49] font-mono mt-1 block">
                          {subscribersList.filter(s => !(new Date() > new Date(s.expiresAt) || s.status === 'expired')).length}
                        </span>
                      </div>
                      <div className="p-3 rounded-xl bg-amber-950/30 text-[#c19a49] border border-amber-950/50">
                        <Sparkles className="w-5 h-5" />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 gap-2 pt-2 border-t border-zinc-900">
                      <div className="px-3 py-2 rounded-lg bg-amber-500/10 border border-amber-500/25 flex items-center justify-between">
                        <span className="text-[11px] font-bold text-amber-300 font-sans">⚡ កញ្ចប់ ៣០ ថ្ងៃ (30 Days)</span>
                        <span className="font-mono text-xs font-black text-amber-300">
                          {subscribersList.filter(s => !(new Date() > new Date(s.expiresAt) || s.status === 'expired') && getSubscriberTierDays(s) === 30).length} គណនី
                        </span>
                      </div>
                      <div className="px-3 py-2 rounded-lg bg-cyan-500/10 border border-cyan-500/25 flex items-center justify-between">
                        <span className="text-[11px] font-bold text-cyan-300 font-sans">💎 កញ្ចប់ ១៨០ ថ្ងៃ (180 Days)</span>
                        <span className="font-mono text-xs font-black text-cyan-300">
                          {subscribersList.filter(s => !(new Date() > new Date(s.expiresAt) || s.status === 'expired') && getSubscriberTierDays(s) === 180).length} គណនី
                        </span>
                      </div>
                      <div className="px-3 py-2 rounded-lg bg-emerald-500/10 border border-emerald-500/25 flex items-center justify-between">
                        <span className="text-[11px] font-bold text-emerald-300 font-sans">🏆 កញ្ចប់ ៣៦០ ថ្ងៃ (360 Days)</span>
                        <span className="font-mono text-xs font-black text-emerald-300">
                          {subscribersList.filter(s => !(new Date() > new Date(s.expiresAt) || s.status === 'expired') && getSubscriberTierDays(s) === 360).length} គណនី
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* ID Format Health Status */}
                  <div className="p-4 rounded-xl bg-zinc-950 border border-zinc-850 space-y-3">
                    <span className="text-zinc-400 text-xs font-bold block">សុខភាពរចនាសម្ព័ន្ធ ID</span>
                    
                    <div className="space-y-2">
                      <div className="flex justify-between text-xs">
                        <span className="text-zinc-500 flex items-center gap-1">
                          <span className="w-2 h-2 rounded-full bg-emerald-500"></span> ID ត្រឹមត្រូវ (CK-XXXXXX)
                        </span>
                        <span className="font-mono text-white font-bold">
                          {usersList.filter(u => /^CK-[0-9]{6}$/.test(u.chakraId || '')).length}
                        </span>
                      </div>
                      <div className="flex justify-between text-xs">
                        <span className="text-zinc-500 flex items-center gap-1">
                          <span className="w-2 h-2 rounded-full bg-red-500 animate-pulse"></span> ID ខុសទម្រង់ / គ្មាន
                        </span>
                        <span className="font-mono text-red-400 font-bold">
                          {usersList.filter(u => !/^CK-[0-9]{6}$/.test(u.chakraId || '')).length}
                        </span>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>

          </div>
        ) : (
          /* TAB 3: ADMIN CREDENTIALS SETTINGS */
          <>
            {/* CARD 1: ADMIN ACCOUNT CREDENTIALS SETTINGS */}
            <div className={`max-w-2xl mx-auto rounded-2xl shadow-xl p-6 sm:p-8 space-y-6 border transition-all ${
              appTheme === 'light'
                ? 'bg-white/75 backdrop-blur-md border-zinc-200/80 text-zinc-900 shadow-zinc-200/50'
                : appTheme === 'cosmic'
                  ? 'bg-[#0f113a]/75 backdrop-blur-md border-cyan-500/10 text-white shadow-black/20'
                  : 'bg-zinc-900/75 backdrop-blur-md border-zinc-800/40 text-zinc-100 shadow-black/30'
            }`}>
              <div className="flex items-center gap-2.5 pb-4 border-b border-zinc-800/40">
                <div className="p-2 bg-red-650/10 text-red-500 rounded-xl border border-red-500/20">
                  <Settings className="w-5 h-5" />
                </div>
                <div>
                  <h3 className={`text-base font-black uppercase ${appTheme === 'light' ? 'text-zinc-800' : 'text-zinc-200'}`}>ការកំណត់គណនី my account 168</h3>
                  <p className="text-xs text-zinc-400 mt-0.5 font-sans">ប្តូរឈ្មោះអ្នកប្រើប្រាស់ (Username) និងលេខកូដសម្ងាត់ (Password) ថ្មីដើម្បីរក្សាទុកក្នុង MongoDB Atlas</p>
                </div>
              </div>

              <form onSubmit={handleSaveSettings} className="space-y-5">
                <div className="space-y-1.5">
                  <label className="block text-xs font-bold text-zinc-400">Username ថ្មី (New Username)</label>
                  <input 
                    type="text"
                    required
                    placeholder="ឧទាហរណ៍៖ admin"
                    value={newUsername}
                    onChange={(e) => setNewUsername(e.target.value)}
                    className="w-full px-4 py-3 bg-zinc-950 border border-zinc-850 rounded-xl text-sm text-white placeholder-zinc-700 focus:outline-none focus:border-red-650"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <label className="block text-xs font-bold text-zinc-400">លេខសម្ងាត់ថ្មី (New Password)</label>
                    <input 
                      type="password"
                      placeholder="យ៉ាងហោចណាស់ ៦ តួ..."
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      className="w-full px-4 py-3 bg-zinc-950 border border-zinc-850 rounded-xl text-sm text-white placeholder-zinc-700 focus:outline-none focus:border-red-650"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="block text-xs font-bold text-zinc-400">បញ្ជាក់លេខសម្ងាត់ (Confirm Password)</label>
                    <input 
                      type="password"
                      placeholder="វាយលេខសម្ងាត់ដដែល..."
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      className="w-full px-4 py-3 bg-zinc-950 border border-zinc-850 rounded-xl text-sm text-white placeholder-zinc-700 focus:outline-none focus:border-red-650"
                    />
                  </div>
                </div>

                <div className="pt-4 border-t border-zinc-800/40 flex justify-end">
                  <button
                    type="submit"
                    disabled={updatingSettings}
                    className="px-6 py-3 bg-red-650 hover:bg-red-600 text-white font-black text-xs rounded-xl flex items-center justify-center gap-2 transition-all cursor-pointer disabled:opacity-40"
                  >
                    {updatingSettings ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle className="w-4 h-4" />}
                    <span>រក្សាទុកគណនី (Save Account Settings)</span>
                  </button>
                </div>
              </form>
            </div>

            {/* CARD 2: ABA PAYWAY PAYMENT LINK SETTINGS */}
            {!paywayUnlocked ? (
              <div className="flex justify-center mt-6">
                <button
                  type="button"
                  onClick={() => {
                    setShowPaywayPinModal(true);
                    setPaywayPinError('');
                    setPaywayPinInput('');
                  }}
                  className="w-10 h-10 rounded-full bg-amber-500/10 border border-amber-500/20 text-amber-500 hover:bg-amber-500/20 hover:border-amber-500/30 flex items-center justify-center transition-all cursor-pointer opacity-50 hover:opacity-100"
                  title="បញ្ចូលលេខសម្ងាត់ដើម្បីបើកផ្ទាំង PayWay"
                >
                  <Lock className="w-4 h-4" />
                </button>
              </div>
            ) : (
            <div className={`max-w-2xl mx-auto rounded-2xl shadow-xl p-6 sm:p-8 space-y-6 border transition-all mt-6 ${
              appTheme === 'light'
                ? 'bg-white/75 backdrop-blur-md border-zinc-200/80 text-zinc-900 shadow-zinc-200/50'
                : appTheme === 'cosmic'
                  ? 'bg-[#0f113a]/75 backdrop-blur-md border-cyan-500/10 text-white shadow-black/20'
                  : 'bg-zinc-900/75 backdrop-blur-md border-zinc-800/40 text-zinc-100 shadow-black/30'
            }`}>
              <div className="flex items-center justify-between pb-4 border-b border-zinc-800/40">
                <div className="flex items-center gap-2.5">
                  <div className="p-2 bg-amber-500/10 text-amber-500 rounded-xl border border-amber-500/20">
                    <span className="text-xl">💳</span>
                  </div>
                  <div>
                    <h3 className={`text-base font-black uppercase ${appTheme === 'light' ? 'text-zinc-800' : 'text-zinc-200'}`}>តំណភ្ជាប់ទូទាត់ប្រាក់ ABA PayWay (ដាច់ដោយឡែក 3 កញ្ចប់)</h3>
                    <p className="text-xs text-zinc-400 mt-0.5 font-sans">កំណត់តំណភ្ជាប់ ABA PayWay ដាច់ដោយឡែកសម្រាប់ ៣០ ថ្ងៃ, ១៨០ ថ្ងៃ និង ៣៦០ ថ្ងៃ</p>
                  </div>
                </div>

                {/* Tiny toggle button with NO text, ONLY symbol/icon */}
                <button
                  type="button"
                  onClick={() => {
                    setPaywayUnlocked(false);
                    setShowChangePinForm(false);
                  }}
                  className="p-2.5 rounded-xl border transition-all cursor-pointer flex items-center justify-center bg-emerald-500/15 border-emerald-500/30 text-emerald-400 hover:bg-emerald-500/25"
                  title="ចាក់សោឡើងវិញ"
                >
                  <Unlock className="w-4 h-4" />
                </button>
              </div>

              {/* Unlocked State Form - 3 Distinct Separated Cards for 30, 180, and 360 Days */}
                <div className="space-y-6">
                  <form onSubmit={handleSaveAbaLink} className="space-y-6">
                    {/* Card 1: 30 Days ($1.99) */}
                    <div className="space-y-3 p-5 rounded-2xl bg-zinc-950/90 border-2 border-amber-500/35 shadow-lg">
                      <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-amber-500/20">
                        <div className="flex items-center gap-2.5">
                          <span className="px-2.5 py-1 rounded-lg bg-amber-500 text-black font-mono font-black text-xs">
                            30 DAYS
                          </span>
                          <div>
                            <label className="block text-sm font-black text-amber-300 font-sans">
                              កញ្ចប់ទី ១៖ ៣០ ថ្ងៃ (១ ខែ — $1.99)
                            </label>
                            <span className="text-[11px] text-zinc-400 font-sans">
                              តំណភ្ជាប់ ABA PayWay សម្រាប់ VIP រយៈពេល ៣០ ថ្ងៃ
                            </span>
                          </div>
                        </div>
                        <span className="px-2.5 py-1 rounded-lg bg-amber-500/15 border border-amber-500/40 text-amber-300 text-xs font-black font-sans">
                          $1.99 / ៣០ ថ្ងៃ
                        </span>
                      </div>
                      <input 
                        type="url"
                        placeholder="https://link.payway.com.kh/ABAPAYAO565157n"
                        value={abaPaymentLink}
                        onChange={(e) => setAbaPaymentLink(e.target.value)}
                        className="w-full px-4 py-3 bg-black border border-amber-500/30 rounded-xl text-sm text-white placeholder-zinc-700 focus:outline-none focus:border-amber-400 font-mono"
                      />
                    </div>

                    {/* Card 2: 180 Days ($9.99) */}
                    <div className="space-y-3 p-5 rounded-2xl bg-zinc-950/90 border-2 border-cyan-500/35 shadow-lg">
                      <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-cyan-500/20">
                        <div className="flex items-center gap-2.5">
                          <span className="px-2.5 py-1 rounded-lg bg-cyan-400 text-black font-mono font-black text-xs">
                            180 DAYS
                          </span>
                          <div>
                            <label className="block text-sm font-black text-cyan-300 font-sans">
                              កញ្ចប់ទី ២៖ ១៨០ ថ្ងៃ (៦ ខែ / 6×30 ថ្ងៃ — $9.99)
                            </label>
                            <span className="text-[11px] text-zinc-400 font-sans">
                              តំណភ្ជាប់ ABA PayWay សម្រាប់ VIP រយៈពេល ១៨០ ថ្ងៃ
                            </span>
                          </div>
                        </div>
                        <span className="px-2.5 py-1 rounded-lg bg-cyan-500/15 border border-cyan-500/40 text-cyan-300 text-xs font-black font-sans">
                          $9.99 / ១៨០ ថ្ងៃ
                        </span>
                      </div>
                      <input 
                        type="url"
                        placeholder="https://link.payway.com.kh/ABAPAYtn565083i"
                        value={abaPaymentLink6Months}
                        onChange={(e) => setAbaPaymentLink6Months(e.target.value)}
                        className="w-full px-4 py-3 bg-black border border-cyan-500/30 rounded-xl text-sm text-white placeholder-zinc-700 focus:outline-none focus:border-cyan-400 font-mono"
                      />
                    </div>

                    {/* Card 3: 360 Days ($18.99) */}
                    <div className="space-y-3 p-5 rounded-2xl bg-zinc-950/90 border-2 border-emerald-500/35 shadow-lg">
                      <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-emerald-500/20">
                        <div className="flex items-center gap-2.5">
                          <span className="px-2.5 py-1 rounded-lg bg-emerald-400 text-black font-mono font-black text-xs">
                            360 DAYS
                          </span>
                          <div>
                            <label className="block text-sm font-black text-emerald-300 font-sans">
                              កញ្ចប់ទី ៣៖ ៣៦០ ថ្ងៃ (១២ ខែ / 12×30 ថ្ងៃ — $18.99)
                            </label>
                            <span className="text-[11px] text-zinc-400 font-sans">
                              តំណភ្ជាប់ ABA PayWay សម្រាប់ VIP រយៈពេល ៣៦០ ថ្ងៃ
                            </span>
                          </div>
                        </div>
                        <span className="px-2.5 py-1 rounded-lg bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 text-xs font-black font-sans">
                          $18.99 / ៣៦០ ថ្ងៃ
                        </span>
                      </div>
                      <input 
                        type="url"
                        placeholder="https://link.payway.com.kh/ABAPAYVm5650844"
                        value={abaPaymentLink12Months}
                        onChange={(e) => setAbaPaymentLink12Months(e.target.value)}
                        className="w-full px-4 py-3 bg-black border border-emerald-500/30 rounded-xl text-sm text-white placeholder-zinc-700 focus:outline-none focus:border-emerald-400 font-mono"
                      />
                    </div>

                    <div className="pt-4 border-t border-zinc-800/40 flex justify-end">
                      <button
                        type="submit"
                        disabled={updatingAbaLink}
                        className="px-6 py-3 bg-amber-500 hover:bg-amber-650 text-black hover:text-white font-black text-xs rounded-xl flex items-center justify-center gap-2 transition-all cursor-pointer disabled:opacity-40"
                      >
                        {updatingAbaLink ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle className="w-4 h-4" />}
                        <span>រក្សាទុកតំណភ្ជាប់ទូទាត់ទាំង ៣ (Save 30 / 180 / 360 Days Links)</span>
                      </button>
                    </div>
                  </form>

                  {/* Section to Change 6-Digit PIN */}
                  <div className="pt-6 border-t border-zinc-800/40 space-y-4">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <Key className="w-4 h-4 text-cyan-400" />
                        <h4 className="text-xs font-bold text-zinc-300 uppercase font-sans">ផ្លាស់ប្ដូរលេខសម្ងាត់ ៦ខ្ទង់ (Change 6-Digit PIN)</h4>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setShowChangePinForm(!showChangePinForm);
                          setChangePinMsg('');
                          setChangePinErr('');
                        }}
                        className="text-[11px] font-bold text-cyan-400 hover:text-cyan-300 underline cursor-pointer"
                      >
                        {showChangePinForm ? 'បិទផ្ទាំងផ្លាស់ប្ដូរ' : 'ផ្លាស់ប្ដូរលេខសម្ងាត់'}
                      </button>
                    </div>

                    {showChangePinForm && (
                      <form onSubmit={handleChangePaywayPin} className="p-4 rounded-xl bg-zinc-950/60 border border-zinc-850 space-y-4">
                        {changePinMsg && (
                          <div className="p-3 bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 text-xs rounded-xl">
                            ✓ {changePinMsg}
                          </div>
                        )}
                        {changePinErr && (
                          <div className="p-3 bg-red-500/10 border border-red-500/20 text-red-400 text-xs rounded-xl">
                            ⚠️ {changePinErr}
                          </div>
                        )}

                        <div className="space-y-1.5">
                          <label className="block text-[11px] font-bold text-zinc-400">លេខសម្ងាត់ចាស់ ៦ខ្ទង់ (Current 6-Digit PIN)</label>
                          <input 
                            type="password"
                            maxLength={6}
                            required
                            placeholder="បញ្ចូលលេខសម្ងាត់ចាស់..."
                            value={currentPinInput}
                            onChange={(e) => setCurrentPinInput(e.target.value)}
                            className="w-full px-3.5 py-2.5 bg-zinc-900 border border-zinc-800 rounded-xl text-xs text-white placeholder-zinc-700 focus:outline-none focus:border-cyan-500 font-mono tracking-widest"
                          />
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <div className="space-y-1.5">
                            <label className="block text-[11px] font-bold text-zinc-400">លេខសម្ងាត់ថ្មី ៦ខ្ទង់ (New 6-Digit PIN)</label>
                            <input 
                              type="password"
                              maxLength={6}
                              required
                              placeholder="លេខសម្ងាត់ថ្មី ៦ខ្ទង់..."
                              value={newPinInput}
                              onChange={(e) => setNewPinInput(e.target.value)}
                              className="w-full px-3.5 py-2.5 bg-zinc-900 border border-zinc-800 rounded-xl text-xs text-white placeholder-zinc-700 focus:outline-none focus:border-cyan-500 font-mono tracking-widest"
                            />
                          </div>

                          <div className="space-y-1.5">
                            <label className="block text-[11px] font-bold text-zinc-400">បញ្ជាក់លេខសម្ងាត់ថ្មី (Confirm New PIN)</label>
                            <input 
                              type="password"
                              maxLength={6}
                              required
                              placeholder="វាយលេខសម្ងាត់ថ្មីម្ដងទៀត..."
                              value={confirmNewPinInput}
                              onChange={(e) => setConfirmNewPinInput(e.target.value)}
                              className="w-full px-3.5 py-2.5 bg-zinc-900 border border-zinc-800 rounded-xl text-xs text-white placeholder-zinc-700 focus:outline-none focus:border-cyan-500 font-mono tracking-widest"
                            />
                          </div>
                        </div>

                        <div className="flex justify-end pt-2">
                          <button
                            type="submit"
                            disabled={changingPin}
                            className="px-5 py-2 bg-cyan-500 hover:bg-cyan-400 text-black font-extrabold text-xs rounded-xl flex items-center justify-center gap-1.5 transition-all cursor-pointer disabled:opacity-40"
                          >
                            {changingPin ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle className="w-3.5 h-3.5" />}
                            <span>រក្សាទុកលេខសម្ងាត់ថ្មី</span>
                          </button>
                        </div>
                      </form>
                    )}
                  </div>
                </div>
              </div>
            )}

            {/* CARD 3: TELEGRAM BOT & 24/7 ANTI-SLEEP MONITOR */}
            <div className={`max-w-2xl mx-auto rounded-2xl shadow-xl p-6 sm:p-8 space-y-6 border transition-all mt-6 ${
              appTheme === 'light'
                ? 'bg-white/75 backdrop-blur-md border-zinc-200/80 text-zinc-900 shadow-zinc-200/50'
                : appTheme === 'cosmic'
                  ? 'bg-[#0f113a]/75 backdrop-blur-md border-cyan-500/10 text-white shadow-black/20'
                  : 'bg-zinc-900/75 backdrop-blur-md border-zinc-800/40 text-zinc-100 shadow-black/30'
            }`}>
              <div className="flex items-center justify-between pb-4 border-b border-zinc-800/40">
                <div className="flex items-center gap-2.5">
                  <div className="p-2 bg-cyan-500/10 text-cyan-400 rounded-xl border border-cyan-500/20">
                    <Send className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className={`text-base font-black uppercase ${appTheme === 'light' ? 'text-zinc-800' : 'text-zinc-200'}`}>
                      ប្រព័ន្ធគ្រប់គ្រង Telegram Bot & 24/7 Keep-Alive
                    </h3>
                    <p className="text-xs text-zinc-400 mt-0.5 font-sans">
                      តាមដានស្ថានភាព Bot, ប្រព័ន្ធការពារការដេកលក់ (Anti-Sleep លើ Render) និងតភ្ជាប់ឡើងវិញ
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 px-3 py-1 bg-emerald-500/10 border border-emerald-500/20 rounded-full text-emerald-400 text-[11px] font-bold">
                  <span className="w-2 h-2 rounded-full bg-emerald-500 animate-ping"></span>
                  <span>ដំណើរការ 24/7</span>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                {/* Bot Username */}
                <div className="p-3.5 bg-zinc-950/70 border border-zinc-850 rounded-xl space-y-1">
                  <span className="text-[10px] text-zinc-500 font-bold uppercase block font-sans">Telegram Bot Name</span>
                  <div className="flex items-center gap-2 text-xs font-mono font-bold text-cyan-400">
                    <Radio className="w-3.5 h-3.5 text-cyan-400 animate-pulse" />
                    <span>@{telegramStatus?.username || 'Por_alert_bot'}</span>
                  </div>
                </div>

                {/* Bot Mode */}
                <div className="p-3.5 bg-zinc-950/70 border border-zinc-850 rounded-xl space-y-1">
                  <span className="text-[10px] text-zinc-500 font-bold uppercase block font-sans">របៀបដំណើរការ (Engine Mode)</span>
                  <div className="flex items-center gap-2 text-xs font-bold text-emerald-400 font-sans">
                    <Zap className="w-3.5 h-3.5 text-emerald-400" />
                    <span>{telegramStatus?.botMode === 'webhook' ? 'Webhook Mode' : '24/7 Long Polling'}</span>
                  </div>
                </div>

                {/* Render KeepAlive */}
                <div className="p-3.5 bg-zinc-950/70 border border-zinc-850 rounded-xl space-y-1">
                  <span className="text-[10px] text-zinc-500 font-bold uppercase block font-sans">Anti-Sleep Keep-Alive</span>
                  <div className="flex items-center gap-2 text-xs font-bold text-emerald-400 font-sans">
                    <Activity className="w-3.5 h-3.5 text-emerald-400" />
                    <span>សកម្ម (បាន Ping: {telegramStatus?.keepAliveCount || 0} ដង)</span>
                  </div>
                </div>

                {/* Last Heartbeat */}
                <div className="p-3.5 bg-zinc-950/70 border border-zinc-850 rounded-xl space-y-1">
                  <span className="text-[10px] text-zinc-500 font-bold uppercase block font-sans">កាលបរិច្ឆេទចុងក្រោយ (Heartbeat)</span>
                  <div className="flex items-center gap-2 text-[11px] text-zinc-300 font-mono">
                    <Clock className="w-3.5 h-3.5 text-zinc-400" />
                    <span>{telegramStatus?.lastHeartbeat ? new Date(telegramStatus.lastHeartbeat).toLocaleTimeString() : 'កំពុងដំណើរការ'}</span>
                  </div>
                </div>
              </div>

              {/* Bot Reconnection & Sync Buttons */}
              <div className="pt-2 border-t border-zinc-800/40 flex flex-wrap items-center justify-between gap-3">
                <p className="text-[11px] text-zinc-400 font-sans">
                  💡 ប្រសិនបើ Bot មិនឆ្លើយតប សូមចុចប៊ូតុងខាងស្តាំដើម្បីតភ្ជាប់ប្រព័ន្ធ 24/7 ឡើងវិញភ្លាមៗ
                </p>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={syncingTelegram}
                    onClick={() => handleSyncTelegramWebhook('polling')}
                    className="px-4 py-2.5 bg-cyan-500 hover:bg-cyan-400 text-black font-extrabold text-xs rounded-xl flex items-center gap-2 transition-all cursor-pointer disabled:opacity-40 shadow-lg shadow-cyan-500/10"
                  >
                    {syncingTelegram ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
                    <span>តភ្ជាប់ Bot ឡើងវិញ (24/7 Reconnect)</span>
                  </button>
                </div>
              </div>
            </div>

            {/* Data Files Export & Download Panel */}
            <div className={`max-w-2xl mx-auto rounded-2xl shadow-xl p-6 sm:p-8 space-y-6 border transition-all mt-6 ${
              appTheme === 'light'
                ? 'bg-white/75 backdrop-blur-md border-zinc-200/80 text-zinc-900 shadow-zinc-200/50'
                : appTheme === 'cosmic'
                  ? 'bg-[#0f113a]/75 backdrop-blur-md border-cyan-500/10 text-white shadow-black/20'
                  : 'bg-zinc-900/75 backdrop-blur-md border-zinc-800/40 text-zinc-100 shadow-black/30'
            }`}>
              <div className="flex items-center gap-2.5 pb-4 border-b border-zinc-800/40">
                <div className="p-2 bg-emerald-500/10 text-emerald-400 rounded-xl border border-emerald-500/20">
                  <Download className="w-5 h-5" />
                </div>
                <div>
                  <h3 className={`text-base font-black uppercase ${appTheme === 'light' ? 'text-zinc-800' : 'text-zinc-200'}`}>
                    ទាញយក និងរក្សាទុកហ្វាលទិន្នន័យ (Data Backup Files)
                  </h3>
                  <p className="text-xs text-zinc-400 mt-0.5 font-sans">
                    ទាញយកហ្វាលទិន្នន័យរឿង និងគណនីដែលបានបង្កើតទាំងអស់ទុកជា Backup ក្នុងកុំព្យូទ័រ
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {/* 1. Download series.json */}
                <a
                  href="/api/export/series.json"
                  download="series.json"
                  className="p-4 bg-zinc-950/80 border border-zinc-800 hover:border-emerald-500/50 rounded-xl flex items-center justify-between group transition-all"
                >
                  <div className="space-y-1">
                    <span className="text-xs font-bold text-white block font-sans">movies_and_episodes.json</span>
                    <span className="text-[10px] text-zinc-400 block font-sans">ទិន្នន័យលីងរឿង និងភាគទាំងអស់</span>
                  </div>
                  <div className="p-2 bg-emerald-500/10 text-emerald-400 rounded-lg group-hover:bg-emerald-500 group-hover:text-white transition-all">
                    <Download className="w-4 h-4" />
                  </div>
                </a>

                {/* 2. Download users.json */}
                <a
                  href="/api/export/users.json"
                  download="users.json"
                  className="p-4 bg-zinc-950/80 border border-zinc-800 hover:border-cyan-500/50 rounded-xl flex items-center justify-between group transition-all"
                >
                  <div className="space-y-1">
                    <span className="text-xs font-bold text-white block font-sans">registered_users.json</span>
                    <span className="text-[10px] text-zinc-400 block font-sans">ទិន្នន័យអ្នកបង្កើតគណនីទាំងអស់</span>
                  </div>
                  <div className="p-2 bg-cyan-500/10 text-cyan-400 rounded-lg group-hover:bg-cyan-500 group-hover:text-white transition-all">
                    <Download className="w-4 h-4" />
                  </div>
                </a>

                {/* 3. Download vip_users.json */}
                <a
                  href="/api/export/vip_users.json"
                  download="vip_users.json"
                  className="p-4 bg-zinc-950/80 border border-zinc-800 hover:border-amber-500/50 rounded-xl flex items-center justify-between group transition-all"
                >
                  <div className="space-y-1">
                    <span className="text-xs font-bold text-white block font-sans">vip_members.json</span>
                    <span className="text-[10px] text-zinc-400 block font-sans">ទិន្នន័យសមាជិក VIP ទាំងអស់</span>
                  </div>
                  <div className="p-2 bg-amber-500/10 text-amber-400 rounded-lg group-hover:bg-amber-500 group-hover:text-white transition-all">
                    <Download className="w-4 h-4" />
                  </div>
                </a>

                {/* 4. Download master_backup.json */}
                <a
                  href="/api/export/master_backup.json"
                  download="movies_and_users_backup.json"
                  className="p-4 bg-zinc-950/80 border border-red-500/30 hover:border-red-500 rounded-xl flex items-center justify-between group transition-all col-span-1 sm:col-span-2"
                >
                  <div className="space-y-1">
                    <span className="text-xs font-black text-red-400 block font-sans">movies_and_users_backup.json (Master Backup)</span>
                    <span className="text-[10px] text-zinc-400 block font-sans">ហ្វាលរួមបញ្ចូលគ្នាសរុប រឿង + អ្នកប្រើប្រាស់ + សមាជិក VIP</span>
                  </div>
                  <div className="p-2 bg-red-500/10 text-red-400 rounded-lg group-hover:bg-red-500 group-hover:text-white transition-all">
                    <Download className="w-4 h-4" />
                  </div>
                </a>
              </div>
            </div>


          </>
        )}

      </main>

      <footer className="bg-zinc-950 py-8 border-t border-zinc-900 text-center text-xs text-zinc-550 font-sans">
        my account 168 • សន្តិសុខទិន្នន័យការពារខ្ពស់បំផុត
      </footer>

      {/* Edit Series Dialog Modal */}
      {editingSeries && (
        <div className="fixed inset-0 bg-black/85 backdrop-blur-sm z-50 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-zinc-900 border border-zinc-850 rounded-2xl max-w-lg w-full p-6 shadow-2xl space-y-4 my-auto max-h-[90vh] overflow-y-auto scrollbar-thin scrollbar-thumb-zinc-700">
            <div className="flex items-center gap-2 pb-3 border-b border-zinc-800/40">
              <Settings className="w-5 h-5 text-red-500 animate-spin" />
              <h3 className="text-sm font-black uppercase text-zinc-200">កែសម្រួលព័ត៌មានរឿងភាគ</h3>
            </div>
            
            <form onSubmit={handleSaveSeriesUpdate} className="space-y-4 font-sans">
              {/* 4 Main Domains Selector */}
              <div className="space-y-1.5 text-left font-sans">
                <label className="block text-[11px] font-bold text-zinc-400">ផ្នែកធំ (Main Domain)</label>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {DOMAIN_TABS.map((tab) => {
                    const isSelected = editSeriesDomain === tab.id;
                    return (
                      <button
                        key={`edit-domain-${tab.id}`}
                        type="button"
                        onClick={() => {
                          setEditSeriesDomain(tab.id);
                          const domainCats = DOMAIN_CATEGORIES[tab.id] || DOMAIN_CATEGORIES.series;
                          const availableCat = domainCats.find(c => c !== 'ទាំងអស់' && c !== 'All') || domainCats[0];
                          if (!domainCats.includes(editSeriesCat)) {
                            setEditSeriesCat(availableCat);
                          }
                        }}
                        className={`p-2.5 rounded-xl border text-xs font-bold transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
                          isSelected
                            ? 'bg-red-650 text-white border-red-500 shadow-md scale-[1.02]'
                            : 'bg-zinc-950 text-zinc-400 border-zinc-850 hover:bg-zinc-800 hover:text-white'
                        }`}
                      >
                        <span>{tab.icon}</span>
                        <span>{tab.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-1.5 text-left">
                <label className="block text-[11px] font-bold text-zinc-400">ចំណងជើងរឿង</label>
                <input 
                  type="text"
                  required
                  placeholder="ឧទាហរណ៍៖ រឿង និស្ស័យស្នេហ៍ទេវតា"
                  value={editSeriesTitle}
                  onChange={(e) => setEditSeriesTitle(e.target.value)}
                  className="w-full px-4 py-2.5 bg-zinc-950 border border-zinc-850 rounded-xl text-xs text-white focus:outline-none focus:border-red-650"
                />
              </div>

              <div className="space-y-1.5 text-left">
                <label className="block text-[11px] font-bold text-zinc-400">ប្រភេទ (Category)</label>
                <select
                  value={editSeriesCat}
                  onChange={(e) => {
                    const val = e.target.value;
                    setEditSeriesCat(val);
                    if (editSeriesDomain !== 'series') {
                      setEditSeriesSubGenre(val);
                      setEditSeriesSubGenres(prev => prev.includes(val) ? prev : [val, ...prev]);
                    }
                  }}
                  className="w-full px-4 py-2.5 bg-zinc-950 border border-zinc-850 rounded-xl text-xs text-white focus:outline-none focus:border-red-650 font-sans"
                >
                  {(DOMAIN_CATEGORIES[editSeriesDomain] || DOMAIN_CATEGORIES.series)
                    .filter(c => c !== 'ទាំងអស់' && c !== 'All' && c !== 'កំពុងពេញនិយម')
                    .map((cat) => (
                      <option key={`edit-cat-${cat}`} value={cat}>{cat}</option>
                    ))}
                </select>
              </div>

              {/* Dedicated Sub-genre Selector in Edit Modal */}
              <div className="space-y-1.5 p-3 rounded-xl bg-zinc-950 border border-zinc-850 text-left">
                <div className="flex items-center justify-between">
                  <label className="block text-[11px] font-bold text-amber-400">
                    🏷️ ប្រភេទរឿង / ប្រភេទរង (ដូចខាងមុខទាំងអស់)
                  </label>
                  <span className="text-[10px] text-zinc-400 font-bold">
                    {editSeriesSubGenre ? `បានជ្រើស៖ ${editSeriesSubGenre}` : 'ជ្រើសរើសប្រភេទរឿង'}
                  </span>
                </div>
                <div className="flex items-center gap-1.5 flex-wrap pt-0.5">
                  {KHMER_SUB_GENRES.filter(g => g !== 'ទាំងអស់').map((g) => {
                    const isSelected = editSeriesSubGenre === g || editSeriesSubGenres.includes(g);
                    return (
                      <button
                        key={`edit-subgenre-${g}`}
                        type="button"
                        onClick={() => {
                          if (isSelected) {
                            const nextList = editSeriesSubGenres.filter(x => x !== g);
                            setEditSeriesSubGenres(nextList);
                            setEditSeriesSubGenre(nextList[0] || '');
                          } else {
                            setEditSeriesSubGenre(g);
                            setEditSeriesSubGenres(prev => prev.includes(g) ? prev : [...prev, g]);
                            if (editSeriesDomain !== 'series') {
                              setEditSeriesCat(g);
                            }
                          }
                        }}
                        className={`px-2.5 py-1 rounded-lg text-xs font-bold border transition-all cursor-pointer flex items-center gap-1 ${
                          isSelected
                            ? 'bg-amber-500 text-black border-amber-400 font-black shadow-sm ring-1 ring-amber-300'
                            : 'bg-zinc-900 hover:bg-zinc-800 text-zinc-300 hover:text-amber-300 border-zinc-800'
                        }`}
                      >
                        <span>{isSelected ? '✓' : '+'}</span>
                        <span>{g}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex items-center gap-2.5 p-2.5 rounded-xl bg-orange-500/10 border border-orange-500/25 text-left">
                <input
                  type="checkbox"
                  id="editSeriesIsTrending"
                  checked={editSeriesIsTrending}
                  onChange={(e) => setEditSeriesIsTrending(e.target.checked)}
                  className="w-4 h-4 rounded text-orange-500 bg-zinc-950 border-zinc-700 focus:ring-orange-500 cursor-pointer"
                />
                <label htmlFor="editSeriesIsTrending" className="text-xs font-bold text-orange-400 cursor-pointer select-none flex items-center gap-1.5">
                  <Flame className="w-3.5 h-3.5 fill-current" />
                  <span>ដាក់ក្នុង «កំពុងពេញនិយម» (Trending Shelf)</span>
                </label>
              </div>

              <div className="space-y-1.5 text-left">
                <label className="block text-[11px] font-bold text-zinc-400">កម្រិតវីដេអូបង្ហាញលើផូសស្ទ័រ (Resolution)</label>
                <select
                  value={editSeriesQuality}
                  onChange={(e) => setEditSeriesQuality(e.target.value)}
                  className="w-full px-4 py-2.5 bg-zinc-950 border border-zinc-850 rounded-xl text-xs text-white focus:outline-none focus:border-red-650 font-sans"
                >
                  <option value="480p">🎬 480p (Standard Quality)</option>
                  <option value="720p">🎬 720p (HD High Definition)</option>
                  <option value="1080p">🎬 1080p (Full HD)</option>
                  <option value="2K">✨ 2K (Quad HD)</option>
                  <option value="4K">💎 4K (Ultra HD)</option>
                </select>
              </div>

              <div className="flex items-center justify-between p-2.5 rounded-xl bg-zinc-950 border border-zinc-850">
                <span className="text-xs font-bold text-zinc-350">បង្ហាញកម្រិតវីដេអូនៅលើ Poster (On/Off)</span>
                <button
                  type="button"
                  onClick={() => setEditSeriesHideQualityBadge(!editSeriesHideQualityBadge)}
                  className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors cursor-pointer outline-none ${
                    !editSeriesHideQualityBadge ? 'bg-blue-600' : 'bg-red-650'
                  }`}
                >
                  <span
                    className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                      !editSeriesHideQualityBadge ? 'translate-x-6' : 'translate-x-1'
                    }`}
                  />
                </button>
              </div>

              <div className="space-y-1.5 text-left font-sans">
                <div className="flex items-center justify-between">
                  <label className="block text-[11px] font-bold text-zinc-400 font-sans">តំណភ្ជាប់រូបភាពក្រប (Cover Image URL)</label>
                  <label className="cursor-pointer inline-flex items-center gap-1.5 text-[11px] font-medium text-cyan-400 hover:text-cyan-300 bg-cyan-950/60 hover:bg-cyan-900/60 px-2.5 py-1 rounded-lg border border-cyan-800/50 transition-colors">
                    {uploadingCover ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-cyan-400" />
                    ) : (
                      <Upload className="w-3.5 h-3.5 text-cyan-400" />
                    )}
                    <span>{uploadingCover ? 'កំពុង Upload...' : 'ជ្រើសរើសរូបភាពពីទូរស័ព្ទ'}</span>
                    <input
                      type="file"
                      accept="image/*"
                      disabled={uploadingCover}
                      onChange={(e) => handleCoverFileUpload(e, 'edit')}
                      className="hidden"
                    />
                  </label>
                </div>
                <input 
                  type="url"
                  required
                  placeholder="https://... ឬចុច Upload រូបភាពពីទូរស័ព្ទ"
                  value={editSeriesCoverUrl}
                  onChange={(e) => setEditSeriesCoverUrl(e.target.value)}
                  className="w-full px-4 py-2.5 bg-zinc-950 border border-zinc-850 rounded-xl text-xs text-white font-sans focus:outline-none focus:border-red-650"
                />
              </div>

              <div className="space-y-1.5 text-left font-sans">
                <label className="block text-[11px] font-bold text-zinc-400">ការពិពណ៌នាខ្លីៗ (Short Description)</label>
                <textarea 
                  rows={3}
                  placeholder="សរសេរការពិពណ៌នារឿងភាគ..."
                  value={editSeriesDesc}
                  onChange={(e) => setEditSeriesDesc(e.target.value)}
                  className="w-full px-4 py-2.5 bg-zinc-950 border border-zinc-850 rounded-xl text-xs text-white focus:outline-none focus:border-red-650 font-sans"
                />
              </div>

              <div className="grid grid-cols-2 gap-3 text-left font-sans">
                <div className="space-y-1.5">
                  <label className="block text-[11px] font-bold text-zinc-400 font-sans">រដូវកាលទី (ឧ. ១ ឬ រដូវកាលទី១-២, 0 = គ្មាន)</label>
                  <input 
                    type="text"
                    placeholder="ឧ. ១ ឬ ១-២ ឬ រដូវកាលទី១-២ (0 = គ្មាន)"
                    value={editSeriesSeasonNumber === 0 ? '' : editSeriesSeasonNumber}
                    onChange={(e) => setEditSeriesSeasonNumber(e.target.value === '' ? 0 : e.target.value)}
                    className="w-full px-4 py-2.5 bg-zinc-950 border border-zinc-850 rounded-xl text-xs text-white placeholder-zinc-600 font-sans focus:outline-none focus:border-red-650"
                  />
                </div>
                <div className="flex flex-col justify-end">
                  <label className="flex items-center gap-2 p-2.5 rounded-xl bg-purple-950/30 border border-purple-800/40 hover:bg-purple-900/40 transition-colors cursor-pointer h-[42px]">
                    <input
                      type="checkbox"
                      checked={editSeriesIsEnded}
                      onChange={(e) => setEditSeriesIsEnded(e.target.checked)}
                      className="w-4 h-4 rounded text-purple-600 bg-zinc-950 border-purple-700 focus:ring-purple-600 cursor-pointer"
                    />
                    <span className="text-xs font-bold text-purple-300 select-none">រឿងបានបញ្ចប់ (Ended)</span>
                  </label>
                </div>
              </div>

              <div className="space-y-1.5 text-left font-sans">
                <label className="block text-[11px] font-bold text-zinc-400">លក្ខខណ្ឌសមាជិកភាព VIP (គិតតាមចំនួនវីដេអូដែលបានបង្ហោះ)</label>
                <select
                  value={editSeriesVipStartEpisode}
                  onChange={(e) => {
                    const nextVal = Number(e.target.value);
                    setEditSeriesVipStartEpisode(nextVal);
                    setEditVipEpisodes(nextVal === 999999 ? [] : [nextVal]);
                  }}
                  className="w-full px-4 py-2.5 bg-zinc-950 border border-zinc-850 rounded-xl text-xs text-white style-none focus:outline-none focus:border-red-650 font-sans"
                >
                  <option value={999999}>🔓 ឥតគិតថ្លៃគ្រប់វីដេអូទាំងអស់ (មើលហ្វ្រីគ្រប់ភាគ - FREE ALL)</option>
                  <option value={1}>👑 គិត VIP គ្រប់វីដេអូទាំងអស់ (ចាប់ពីវីដេអូទី ១ ឡើងទៅ)</option>
                  <option value={2}>👑 ឥតគិតថ្លៃ វីដេអូទី ១ (គិត VIP ចាប់ពីវីដេអូទី ២ ឡើងទៅ)</option>
                  <option value={3}>👑 ឥតគិតថ្លៃ វីដេអូទី ១ និង ២ (គិត VIP ចាប់ពីវីដេអូទី ៣ ឡើងទៅ)</option>
                  <option value={4}>👑 ឥតគិតថ្លៃ វីដេអូទី ១ ដល់ ៣ (គិត VIP ចាប់ពីវីដេអូទី ៤ ឡើងទៅ)</option>
                  <option value={5}>👑 ឥតគិតថ្លៃ វីដេអូទី ១ ដល់ ៤ (គិត VIP ចាប់ពីវីដេអូទី ៥ ឡើងទៅ)</option>
                  <option value={10}>👑 ឥតគិតថ្លៃ វីដេអូទី ១ ដល់ ៩ (គិត VIP ចាប់ពីវីដេអូទី ១០ ឡើងទៅ)</option>
                </select>
                <p className="text-[10px] text-amber-400/90 italic pt-0.5">
                  * សម្គាល់៖ ការគិត VIP គឺរាប់តាមចំនួនវីដេអូដែលបានបង្ហោះ (ឧ. បើដាក់គិត VIP ពីវីដេអូទី ២ ហើយវីដេអូទី ១ មាន ៥ ភាគ គឺវីដេអូទី ១ មើលហ្វ្រី ហើយចូលដល់វីដេអូទី ២ ទើបគិត VIP)។
                </p>
              </div>

              {/* Desktop Episode Layout Selector for Editing */}
              <div className="p-3.5 rounded-xl border bg-zinc-950/60 border-amber-500/20 space-y-2 text-left font-sans">
                <label className="block text-xs font-black flex items-center justify-between text-amber-400">
                  <span>🖥️ ទម្រង់បង្ហាញបញ្ជីភាគលើកុំព្យូទ័រ (Desktop Episode Layout)</span>
                  <span className="text-[10px] font-normal text-zinc-400">ជ្រើសរើសទម្រង់សម្រាប់រឿងនេះ</span>
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <button
                    type="button"
                    onClick={() => setEditSeriesEpisodeLayout('playlist')}
                    className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer flex items-center gap-2.5 ${
                      editSeriesEpisodeLayout === 'playlist'
                        ? 'bg-amber-500/20 text-white border-amber-400 shadow-[0_0_12px_rgba(245,158,11,0.25)] ring-2 ring-amber-400/50'
                        : 'bg-zinc-900 hover:bg-zinc-800 text-zinc-300 border-zinc-800'
                    }`}
                  >
                    <div className="w-8 h-8 rounded-lg bg-black/20 flex items-center justify-center shrink-0 text-base">
                      📑
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-black">ទម្រង់បច្ចុប្បន្ន (Playlist)</div>
                      <div className={`text-[10px] truncate ${editSeriesEpisodeLayout === 'playlist' ? 'text-zinc-300' : 'text-zinc-400'}`}>
                        បញ្ជីមានរូបភាព & ឈ្មោះភាគ
                      </div>
                    </div>
                    {editSeriesEpisodeLayout === 'playlist' && (
                      <span className="text-amber-400 text-xs shrink-0">✓</span>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => setEditSeriesEpisodeLayout('grid')}
                    className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer flex items-center gap-2.5 ${
                      editSeriesEpisodeLayout === 'grid'
                        ? 'bg-amber-500/20 text-white border-amber-400 shadow-[0_0_12px_rgba(245,158,11,0.25)] ring-2 ring-amber-400/50'
                        : 'bg-zinc-900 hover:bg-zinc-800 text-zinc-300 border-zinc-800'
                    }`}
                  >
                    <div className="w-8 h-8 rounded-lg bg-black/20 flex items-center justify-center shrink-0 text-base">
                      🔲
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-black">ទម្រង់លេខភាគ (Grid)</div>
                      <div className={`text-[10px] truncate ${editSeriesEpisodeLayout === 'grid' ? 'text-zinc-300' : 'text-zinc-400'}`}>
                        ក្រឡាចត្រង្គប៊ូតុង [ 1 ] [ 2 ]...
                      </div>
                    </div>
                    {editSeriesEpisodeLayout === 'grid' && (
                      <span className="text-amber-400 text-xs shrink-0">✓</span>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => setEditSeriesEpisodeLayout('none')}
                    className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer flex items-center gap-2.5 ${
                      editSeriesEpisodeLayout === 'none'
                        ? 'bg-amber-500/20 text-white border-amber-400 shadow-[0_0_12px_rgba(245,158,11,0.25)] ring-2 ring-amber-400/50'
                        : 'bg-zinc-900 hover:bg-zinc-800 text-zinc-300 border-zinc-800'
                    }`}
                  >
                    <div className="w-8 h-8 rounded-lg bg-black/20 flex items-center justify-center shrink-0 text-base">
                      🚫
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-black">គ្មានភាគ (None / Movie)</div>
                      <div className={`text-[10px] truncate ${editSeriesEpisodeLayout === 'none' ? 'text-zinc-300' : 'text-zinc-400'}`}>
                        លាក់បញ្ជីភាគ បង្ហាញតែ Server & រឿង
                      </div>
                    </div>
                    {editSeriesEpisodeLayout === 'none' && (
                      <span className="text-amber-400 text-xs shrink-0">✓</span>
                    )}
                  </button>
                </div>
              </div>

              <div className="flex gap-2.5 justify-end pt-3 border-t border-zinc-800/40">
                <button
                  type="button"
                  onClick={() => setEditingSeries(null)}
                  className="px-4 py-2.5 bg-zinc-950 hover:bg-zinc-800 text-zinc-400 hover:text-white border border-zinc-850 rounded-xl text-xs font-bold transition-all cursor-pointer"
                >
                  បោះបង់ (Cancel)
                </button>
                <button
                  type="submit"
                  disabled={savingSeries}
                  className="px-5 py-2.5 bg-red-650 hover:bg-red-600 text-white font-black text-xs rounded-xl flex items-center justify-center gap-1.5 transition-all cursor-pointer disabled:opacity-40"
                >
                  {savingSeries ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle className="w-3.5 h-3.5" />}
                  <span>រក្សាទុកព័ត៌មានរឿងភាគ</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit Episode Dialog Modal */}
      {editingEpisode && (
        <div className="fixed inset-0 bg-black/85 backdrop-blur-sm z-50 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-zinc-900 border border-zinc-850 rounded-2xl max-w-lg w-full p-6 shadow-2xl space-y-4 my-8 max-h-[90vh] overflow-y-auto scrollbar-thin scrollbar-thumb-zinc-700">
            <div className="flex items-center gap-2 pb-3 border-b border-zinc-800/40 text-left">
              <Film className="w-5 h-5 text-red-500" />
              <div className="min-w-0 flex-1">
                <h3 className="text-sm font-black uppercase text-zinc-200">កែសម្រួលព័ត៌មានភាគទី {editingEpisode.episodeNumber}</h3>
                <p className="text-[10px] text-zinc-400 font-sans">បងអាចប្តូរឈ្មោះភាគ លីងវីដេអូ ឬធ្វើការបង្ហោះវីដេអូថ្មីចូល Cloud</p>
              </div>
              <button 
                type="button" 
                onClick={() => {
                  setEditingEpisode(null);
                  setUploadTargetMode('new_episode');
                }}
                className="text-zinc-400 hover:text-white cursor-pointer p-1"
              >
                ✕
              </button>
            </div>
            
            <form onSubmit={handleSaveEpisodeUpdate} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-left font-sans">
                <div className="space-y-1.5">
                  <label className="block text-[11px] font-bold text-amber-400 font-sans">លេខភាគ (ឧ. ១ ឬ ភាគ១-១៩)</label>
                  <input 
                    type="text"
                    required
                    placeholder="ឧ. ១ ឬ ១-១៩ ឬ ភាគ១-១៩"
                    value={editEpNumber}
                    onChange={(e) => {
                      const raw = e.target.value;
                      setEditEpNumber(raw);
                      const range = extractEpisodeRangeText(raw);
                      if (range) {
                        setEditEpTitle(`ភាគ${range}`);
                      } else {
                        const parsed = parseEpisodeNumberFromTitle(raw, 1);
                        if (!editEpTitle || /^ភាគ(?:\s*ទី)?\s*(\d+|[០-៩]+)(?:\s*[-–—~]\s*(\d+|[០-៩]+))?$/i.test(editEpTitle.trim())) {
                          setEditEpTitle(/^ភាគ/i.test(raw.trim()) ? toKhmerNum(raw.trim()) : `ភាគ ${toKhmerNum(parsed)}`);
                        }
                      }
                    }}
                    className="w-full px-4 py-2.5 bg-zinc-950 border border-amber-500/40 rounded-xl text-xs text-white font-sans focus:outline-none focus:border-amber-400"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="block text-[11px] font-bold text-zinc-400 font-sans">រដូវកាលទី (ឧ. ១-២, 0 = គ្មាន)</label>
                  <input 
                    type="text"
                    placeholder="ឧ. ១ ឬ រដូវកាលទី១-២ (0 = គ្មាន)"
                    value={editEpSeasonNumber === 0 ? '' : editEpSeasonNumber}
                    onChange={(e) => setEditEpSeasonNumber(e.target.value === '' ? 0 : e.target.value)}
                    className="w-full px-4 py-2.5 bg-zinc-950 border border-zinc-850 rounded-xl text-xs text-white placeholder-zinc-600 font-sans focus:outline-none focus:border-red-650"
                  />
                </div>
              </div>

              <div className="space-y-1.5 text-left font-sans">
                <div className="flex items-center justify-between">
                  <label className="block text-[11px] font-bold text-zinc-400">ចំណងជើងភាគ (ឧ. ភាគ១-១៩ ឬ ភាគបញ្ចប់)</label>
                  <span className="text-[10px] text-zinc-500 font-mono">រយៈពេល៖ <span className="text-red-400 font-bold">{editEpDuration || 'គណនាស្វ័យប្រវត្ត'}</span></span>
                </div>
                <input 
                  type="text"
                  placeholder="ឧទាហរណ៍៖ ភាគ១-១៩ ឬ ភាគបញ្ចប់ (ទុកទទេដើម្បីកំណត់ស្វ័យប្រវត្តិ)"
                  value={editEpTitle}
                  onChange={(e) => {
                    const val = e.target.value;
                    setEditEpTitle(val);
                    const range = extractEpisodeRangeText(val);
                    if (range) {
                      setEditEpNumber(range);
                    } else {
                      const parsed = parseEpisodeNumberFromTitle(val, 0);
                      if (parsed > 0) {
                        setEditEpNumber(parsed);
                      }
                    }
                  }}
                  className="w-full px-4 py-2.5 bg-zinc-950 border border-zinc-850 rounded-xl text-xs text-white focus:outline-none focus:border-red-650"
                />
              </div>

              {/* Server 1 & Server 2 Dual Video Source Configuration for Episode Edit */}
              <div className="space-y-3 p-3.5 rounded-xl bg-zinc-950 border border-zinc-855 text-left font-sans">
                <div className="flex items-center justify-between pb-1 border-b border-zinc-855">
                  <span className="text-[11px] font-black uppercase text-zinc-200 flex items-center gap-1.5">
                    <Film className="w-3.5 h-3.5 text-red-500" />
                    <span>ប្រភពវីដេអូ Server 1 & Server 2</span>
                  </span>
                  <span className="text-[10px] text-zinc-400">
                    រយៈពេល៖ <strong className="text-white font-mono">{editEpDuration || 'ស្វ័យប្រវត្ត'}</strong>
                  </span>
                </div>

                {/* Server Tab Switcher for Edit Modal */}
                <div className="grid grid-cols-2 gap-2 p-1 bg-zinc-900 rounded-xl border border-zinc-800">
                  <button
                    type="button"
                    onClick={() => setEditActiveServerTab('server1')}
                    className={`py-1.5 px-3 rounded-lg text-xs font-black transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
                      editActiveServerTab === 'server1'
                        ? 'bg-gradient-to-r from-red-650 to-red-700 text-white shadow-lg'
                        : 'text-zinc-400 hover:text-zinc-200 hover:bg-zinc-850/50'
                    }`}
                  >
                    <span>🇰🇭 Server 1 (ខ្មែរ)</span>
                    {editEpVideoUrl && <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />}
                  </button>

                  <button
                    type="button"
                    onClick={() => setEditActiveServerTab('server2')}
                    className={`py-1.5 px-3 rounded-lg text-xs font-black transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
                      editActiveServerTab === 'server2'
                        ? 'bg-gradient-to-r from-blue-650 to-indigo-700 text-white shadow-lg'
                        : 'text-zinc-400 hover:text-zinc-200 hover:bg-zinc-850/50'
                    }`}
                  >
                    <span>🌐 Server 2 (English)</span>
                    {editEpVideoUrlEn && <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />}
                  </button>
                </div>

                {/* Hidden File Inputs for Edit Mode */}
                <input 
                  ref={editFileInputRef}
                  type="file"
                  accept="video/mp4,video/*"
                  onChange={(e) => {
                    setUploadTargetMode('edit_episode');
                    handleDirectFileUpload(e, 'server1');
                  }}
                  className="hidden"
                />
                <input 
                  ref={editFileInputServer2Ref}
                  type="file"
                  accept="video/mp4,video/*"
                  onChange={(e) => {
                    setUploadTargetMode('edit_episode');
                    handleDirectFileUpload(e, 'server2');
                  }}
                  className="hidden"
                />

                {/* Server 1 Edit Fields */}
                {editActiveServerTab === 'server1' && (
                  <div className="space-y-2.5 animate-fade-in">
                    <div className="flex items-center justify-between">
                      <label className="block text-[11px] font-extrabold text-red-400">តំណភ្ជាប់ Server 1 (Video Stream URL / MP4)</label>
                      <button
                        type="button"
                        onClick={() => {
                          if (editFileInputRef.current) editFileInputRef.current.click();
                        }}
                        disabled={uploadingFile}
                        className="text-[10px] bg-red-650/20 hover:bg-red-650 text-red-400 hover:text-white border border-red-500/30 px-2 py-0.5 rounded-lg flex items-center gap-1 cursor-pointer transition-all disabled:opacity-40 font-bold"
                      >
                        <Upload className="w-3 h-3" />
                        <span>Upload ទៅ Server 1</span>
                      </button>
                    </div>
                    <input 
                      ref={editVideoUrlInputRef}
                      type="text"
                      placeholder="https://... (បញ្ចូលតំណភ្ជាប់វីដេអូ Server 1)"
                      value={editEpVideoUrl}
                      onChange={(e) => setEditEpVideoUrl(e.target.value)}
                      className="w-full px-3.5 py-2 bg-zinc-950 border border-zinc-855 rounded-xl text-xs text-white font-mono focus:outline-none focus:border-red-500"
                    />
                  </div>
                )}

                {/* Server 2 Edit Fields */}
                {editActiveServerTab === 'server2' && (
                  <div className="space-y-2.5 animate-fade-in">
                    <div className="flex items-center justify-between">
                      <label className="block text-[11px] font-extrabold text-blue-400">តំណភ្ជាប់ Server 2 (English / Backup URL / MP4)</label>
                      <button
                        type="button"
                        onClick={() => {
                          if (editFileInputServer2Ref.current) editFileInputServer2Ref.current.click();
                        }}
                        disabled={uploadingFile}
                        className="text-[10px] bg-blue-600/20 hover:bg-blue-600 text-blue-400 hover:text-white border border-blue-500/30 px-2 py-0.5 rounded-lg flex items-center gap-1 cursor-pointer transition-all disabled:opacity-40 font-bold"
                      >
                        <Upload className="w-3 h-3" />
                        <span>Upload ទៅ Server 2</span>
                      </button>
                    </div>
                    <input 
                      ref={editVideoUrlEnInputRef}
                      type="text"
                      placeholder="https://... (បញ្ចូលតំណភ្ជាប់វីដេអូ Server 2)"
                      value={editEpVideoUrlEn}
                      onChange={(e) => setEditEpVideoUrlEn(e.target.value)}
                      className="w-full px-3.5 py-2 bg-zinc-950 border border-zinc-855 rounded-xl text-xs text-white font-mono focus:outline-none focus:border-blue-500"
                    />
                  </div>
                )}

                {/* Inline Progress Bar if Uploading during Edit */}
                {uploadingFile && (
                  <div className="p-3 bg-zinc-950 border border-zinc-800 rounded-xl space-y-2 text-left">
                    <div className="flex items-center justify-between text-[10px] text-zinc-400 font-sans">
                      <span className="block truncate max-w-[200px] font-semibold">{currentUploadFile?.name}</span>
                      <span className="font-mono text-emerald-400 font-black">{uploadProgress}%</span>
                    </div>

                    <div className="w-full h-1.5 bg-zinc-900 rounded-full overflow-hidden">
                      <div 
                        className="h-full bg-gradient-to-r from-red-650 to-emerald-500 rounded-full transition-all duration-300"
                        style={{ width: `${uploadProgress}%` }}
                      />
                    </div>

                    <div className="flex justify-between items-center text-[9px] text-zinc-500 font-mono">
                      <div>ល្បឿន៖ <span className="text-zinc-300 font-bold">{uploadSpeed}</span></div>
                      <div>រយះពេលនៅសល់៖ <span className="text-zinc-300 font-black">{uploadRemainingTime}</span></div>
                    </div>
                  </div>
                )}
              </div>

              <div className="flex gap-2.5 justify-end pt-3 border-t border-zinc-800/40">
                <button
                  type="button"
                  onClick={() => {
                    setEditingEpisode(null);
                    setUploadTargetMode('new_episode');
                  }}
                  className="px-4 py-2.5 bg-zinc-950 hover:bg-zinc-800 text-zinc-400 hover:text-white border border-zinc-855 rounded-xl text-xs font-bold transition-all cursor-pointer"
                >
                  បោះបង់ (Cancel)
                </button>
                <button
                  type="submit"
                  disabled={savingEpisode || uploadingFile}
                  className="px-5 py-2.5 bg-gradient-to-r from-emerald-600 via-emerald-500 to-teal-600 hover:brightness-110 text-zinc-950 font-black text-xs rounded-xl flex items-center justify-center gap-1.5 transition-all cursor-pointer shadow-lg disabled:opacity-40"
                >
                  {savingEpisode ? <Loader2 className="w-3.5 h-3.5 animate-spin text-zinc-950" /> : <CheckCircle className="w-3.5 h-3.5 text-zinc-950" />}
                  <span>💾 រក្សាទុក</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Custom Confirmation Modal */}
      {deleteConfirmOpen && (
        <div className="fixed inset-0 bg-black/80 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-zinc-900 border border-zinc-850 rounded-2xl max-w-sm w-full p-5 shadow-2xl border border-zinc-800">
            <div className="flex items-center gap-2.5 text-red-500 pb-3 border-b border-zinc-800/40">
              <AlertTriangle className="w-5 h-5 text-red-500" />
              <h3 className="text-xs font-black uppercase text-zinc-200 font-sans tracking-wide">បញ្ជាក់ការលុបអចិន្ត្រៃយ៍</h3>
            </div>
            
            <div className="py-4 space-y-2">
              <p className="text-xs text-zinc-300 leading-relaxed font-sans">
                តើបងពិតជាចង់លុប {deleteTargetType === 'series' ? `រឿងភាគ` : `វីដេអូភាគ`} <span className="text-red-400 font-black font-sans">"{deleteTargetType === 'series' ? deleteSeriesTitle : deleteEpisodeTitle}"</span> នេះចេញពីប្រព័ន្ធពិតមែនទេ?
              </p>
              <p className="text-[10px] text-zinc-500 italic font-sans leading-relaxed">
                * សម្គាល់៖ រាល់ការលុបនេះនឹងលុបជារៀងរហូតចេញពីប្រព័ន្ធទិន្នន័យ MongoDB (Permanent Delete)។
              </p>
            </div>

            <div className="flex gap-2.5 justify-end pt-3 border-t border-zinc-800/40">
              <button
                type="button"
                onClick={() => {
                  setDeleteConfirmOpen(false);
                  setDeleteTargetType(null);
                }}
                className="px-3.5 py-2 bg-zinc-950 hover:bg-zinc-800 text-zinc-400 hover:text-zinc-200 border border-zinc-850 rounded-xl text-[11px] font-bold transition-all cursor-pointer"
              >
                បោះបង់ (Cancel)
              </button>
              <button
                type="button"
                onClick={executeDeleteAction}
                className="px-4 py-2 bg-red-650 hover:bg-red-600 text-white rounded-xl text-[11px] font-extrabold transition-all cursor-pointer flex items-center gap-1.5"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>លុបជាស្ថាពរ</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Custom Delete VIP Confirmation Modal */}
      {vipDeleteConfirmOpen && (
        <div className="fixed inset-0 bg-black/80 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-zinc-900 border border-zinc-850 rounded-2xl max-w-md w-full p-6 shadow-2xl border border-zinc-800">
            <div className="flex items-center gap-2.5 text-red-500 pb-3 border-b border-zinc-800/40">
              <AlertTriangle className="w-5 h-5 text-red-500" />
              <h3 className="text-xs font-black uppercase text-zinc-200 font-sans tracking-wide">បញ្ជាក់ការលុបសមាជិកភាព VIP</h3>
            </div>
            
            <div className="py-4 space-y-3">
              <p className="text-xs text-zinc-300 leading-relaxed font-sans">
                ⚠️ ព្រមាន៖ តើអ្នកពិតជាចង់លុបសមាជិកភាព VIP របស់គណនី <span className="text-red-400 font-black font-sans">"{vipDeleteUsername}"</span> ({vipDeleteUserId}) នេះមែនទេ? សកម្មភាពនេះមិនអាចត្រឡប់ថយក្រោយវិញបានទេ!
              </p>
              <p className="text-[10px] text-zinc-500 italic font-sans leading-relaxed">
                * សម្គាល់៖ សមាជិកភាពរបស់គណនីនេះនឹងត្រូវបានកាត់ផ្តាច់ភ្លាមៗពីប្រព័ន្ធ។
              </p>
            </div>

            <div className="flex gap-2.5 justify-end pt-3 border-t border-zinc-800/40">
              <button
                type="button"
                onClick={() => {
                  setVipDeleteConfirmOpen(false);
                  setVipDeleteUserId('');
                  setVipDeleteUsername('');
                }}
                className="px-3.5 py-2 bg-zinc-950 hover:bg-zinc-800 text-zinc-400 hover:text-zinc-200 border border-zinc-850 rounded-xl text-[11px] font-bold transition-all cursor-pointer"
              >
                បោះបង់ (Cancel)
              </button>
              <button
                type="button"
                onClick={executeDeleteVip}
                disabled={deletingVip}
                className="px-4 py-2 bg-red-650 hover:bg-red-600 text-white rounded-xl text-[11px] font-extrabold transition-all cursor-pointer flex items-center gap-1.5 disabled:opacity-40"
              >
                {deletingVip ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
                <span>លុបសមាជិកភាព VIP</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 6-Digit PayWay PIN Verification Modal */}
      {showPaywayPinModal && (
        <div 
          onClick={() => setShowPaywayPinModal(false)}
          className="fixed inset-0 bg-black/85 backdrop-blur-md z-50 flex items-center justify-center p-4 animate-fade-in"
        >
          <div 
            onClick={(e) => e.stopPropagation()}
            className="bg-zinc-900 border border-amber-500/30 rounded-3xl max-w-md w-full p-6 sm:p-7 shadow-2xl relative overflow-hidden space-y-5"
          >
            {/* Top Close Button */}
            <button
              type="button"
              onClick={() => setShowPaywayPinModal(false)}
              className="absolute top-4 right-4 w-8 h-8 rounded-full bg-zinc-800 hover:bg-zinc-700 text-zinc-400 hover:text-white flex items-center justify-center transition-all cursor-pointer text-sm"
            >
              ✕
            </button>

            {/* Header / Icon */}
            <div className="flex items-center gap-3">
              <div className="p-3 bg-amber-500/15 text-amber-400 rounded-2xl border border-amber-500/30 shadow-inner">
                <Lock className="w-6 h-6 animate-pulse" />
              </div>
              <div>
                <h3 className="text-base font-black text-white uppercase font-sans">
                  លេខសម្ងាត់ ៦ខ្ទង់ (PayWay PIN)
                </h3>
                <p className="text-xs text-zinc-400 font-sans mt-0.5">
                  បញ្ចូលលេខសម្ងាត់ ៦ខ្ទង់ ដើម្បីបើកផ្ទាំងកែប្រែ ABA PayWay
                </p>
              </div>
            </div>

            {paywayPinError && (
              <div className="p-3.5 bg-red-500/15 border border-red-500/30 text-red-300 text-xs rounded-2xl leading-relaxed space-y-1">
                <div className="flex items-center gap-1.5 font-bold text-red-400">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>ការផ្ទៀងផ្ទាត់បរាជ័យ</span>
                </div>
                <p>{paywayPinError}</p>
                {paywayPinAttemptsLeft !== null && paywayPinAttemptsLeft > 0 && (
                  <p className="text-[11px] text-amber-400 font-bold pt-1">
                    ⚠️ នៅសល់ឱកាសវាយលេខសម្ងាត់ចំនួន {paywayPinAttemptsLeft} ដងទៀត
                  </p>
                )}
              </div>
            )}

            <form onSubmit={handleVerifyPaywayPin} className="space-y-4 pt-1">
              <div className="space-y-1.5">
                <label className="block text-xs font-bold text-zinc-300">
                  លេខសម្ងាត់ ៦ខ្ទង់ (6-Digit PIN)
                </label>
                <input 
                  type="password"
                  maxLength={6}
                  inputMode="numeric"
                  pattern="[0-9]*"
                  autoFocus
                  required
                  disabled={paywayPinIsLocked || paywayPinVerifying}
                  placeholder="• • • • • •"
                  value={paywayPinInput}
                  onChange={(e) => {
                    const val = e.target.value.replace(/\D/g, '').slice(0, 6);
                    setPaywayPinInput(val);
                    setPaywayPinError('');
                  }}
                  className="w-full px-4 py-3 bg-zinc-950 border border-zinc-800 focus:border-amber-500 rounded-2xl text-center text-2xl font-mono tracking-[0.6em] text-amber-400 placeholder-zinc-700 focus:outline-none transition-all disabled:opacity-40"
                />
                <p className="text-[10px] text-zinc-500 text-center font-sans">
                  * វាយខុសលើសពី ៣ ដង ប្រព័ន្ធនឹងចាក់សោរយៈពេល ១ ថ្ងៃ (២៤ ម៉ោង)
                </p>
              </div>

              <div className="flex gap-2.5 justify-end pt-3 border-t border-zinc-800/60">
                <button
                  type="button"
                  onClick={() => setShowPaywayPinModal(false)}
                  className="px-4 py-2.5 bg-zinc-950 hover:bg-zinc-800 text-zinc-400 hover:text-white border border-zinc-800 rounded-xl text-xs font-bold transition-all cursor-pointer font-sans"
                >
                  បោះបង់ (Cancel)
                </button>
                <button
                  type="submit"
                  disabled={paywayPinVerifying || paywayPinIsLocked || paywayPinInput.length !== 6}
                  className="px-6 py-2.5 bg-amber-500 hover:bg-amber-400 text-black font-extrabold rounded-xl text-xs transition-all cursor-pointer flex items-center justify-center gap-1.5 disabled:opacity-40 font-sans shadow-lg shadow-amber-500/10"
                >
                  {paywayPinVerifying ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Unlock className="w-4 h-4" />
                  )}
                  <span>ផ្ទៀងផ្ទាត់ (Verify PIN)</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

    </div>
  );
}

// Render Standalone React DOM element
const rootElement = document.getElementById('root');
if (rootElement) {
  createRoot(rootElement).render(
    <StrictMode>
      <AdminApp />
    </StrictMode>
  );
}
