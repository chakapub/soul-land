/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useRef, useState, useEffect, useCallback, useMemo } from 'react';
import { 
  Play, 
  Pause, 
  Volume2, 
  VolumeX, 
  Maximize, 
  Minimize2,
  Film, 
  ChevronLeft,
  ChevronRight, 
  Compass, 
  RotateCcw, 
  RotateCw, 
  Trash2,
  Tv,
  Check,
  Lock,
  Heart,
  Bookmark,
  Share2,
  MessageSquare,
  Send,
  X,
  Sparkles,
  Settings,
  Flame,
  Layers,
  Search,
  Eye,
  SkipForward
} from 'lucide-react';
import ImperialLogo from './ImperialLogo';
import { Episode, Series } from '../types';
import DynamicEpisodeThumbnail from './DynamicEpisodeThumbnail';
import { getAbsoluteUrl } from '../interceptor';
import { getCachedOrInitialImageSrc, getNextFallbackImageSrc, markImageAsLoaded } from '../utils/imageCache';
import { toKhmerNum, getCleanBaseTitle, getSeriesTotalViews, formatViewCount, applySeriesViewIncrement, getSeriesDomain, getProductionShareUrl, extractSeasonNumber, findSiblingSeasons, formatSeasonLabel, getRawSeasonString, formatEpisodeLabel, formatEpisodeShortBadge, formatSeriesEpisodeBadge, extractEpisodeRangeText, isEpisodeVipByVideoOrder, isSeriesFreeAll } from '../utils';
import { isUserVipActive } from '../utils/vip';
import Hls from 'hls.js';
import { SeriesCard } from './SeriesCard';
import { ShareModal } from './ShareModal';

declare global {
  interface Window {
    YT?: any;
    onYouTubeIframeAPIReady?: any;
  }
}

const getEmbedUrl = (rawInput: string): string | null => {
  if (!rawInput) return null;
  let url = String(rawInput).trim();
  // If Admin pasted a full <iframe ... src="..."> snippet, safely extract the src URL
  if (url.includes('<iframe') || url.includes('src=')) {
    const srcMatch = url.match(/src\s*=\s*["']([^"']+)["']/i);
    if (srcMatch && srcMatch[1]) {
      url = srcMatch[1].trim();
    }
  }
  if (!url) return null;
  const lower = url.toLowerCase();

  // 1. YouTube
  const ytReg = /(?:youtube\.com\/watch\?v=|youtu\.be\/|youtube\.com\/embed\/|youtube-nocookie\.com\/embed\/|youtube\.com\/shorts\/)([a-zA-Z0-9_-]{11})/;
  const ytMatch = url.match(ytReg);
  if (ytMatch && ytMatch[1]) {
    const videoId = ytMatch[1];
    // rel=0 guarantees that recommended videos are strictly from the same channel as the embedded video
    const origin = typeof window !== 'undefined' ? window.location.origin : 'https://www.chakrapub.com';
    return `https://www.youtube.com/embed/${videoId}?autoplay=0&controls=1&fs=1&rel=0&modestbranding=1&playsinline=1&enablejsapi=1&origin=${encodeURIComponent(origin)}&widget_referrer=${encodeURIComponent(origin)}`;
  }

  // 2. Facebook Video Embed
  if (lower.includes('facebook.com') || lower.includes('fb.watch')) {
    if (lower.includes('plugins/video.php')) {
      return url;
    }
    const cleanUrl = url.trim();
    return `https://www.facebook.com/plugins/video.php?href=${encodeURIComponent(cleanUrl)}&show_text=false&t=0`;
  }

  // 3. OK.ru
  const okReg = /ok\.ru\/(?:video|videoembed)\/(\d+)/;
  const okMatch = url.match(okReg);
  if (okMatch && okMatch[1]) {
    return `https://ok.ru/videoembed/${okMatch[1]}`;
  }

  // 4. Vimeo
  const vimeoReg = /(?:vimeo\.com\/|player\.vimeo\.com\/video\/)(\d+)/;
  const vimeoMatch = url.match(vimeoReg);
  if (vimeoMatch && vimeoMatch[1]) {
    return `https://player.vimeo.com/video/${vimeoMatch[1]}?autoplay=0`;
  }

  // 5. Google Drive preview
  if (lower.includes('drive.google.com') && (lower.includes('/view') || lower.includes('/preview'))) {
    const driveReg = /(?:drive\.google\.com\/(?:file\/d\/|open\?id=)|docs\.google\.com\/(?:file\/d\/))([a-zA-Z0-9_-]{25,})/;
    const matchDrive = url.match(driveReg);
    if (matchDrive && matchDrive[1]) {
      return `https://drive.google.com/file/d/${matchDrive[1]}/preview`;
    }
  }

  // 6. Dailymotion (Supports geo.dailymotion.com player, custom player templates like x19frc, standard dailymotion.com/video, and dai.ly)
  if (lower.includes('dailymotion.com') || lower.includes('dai.ly')) {
    // Parameters for Dailymotion player with controls & fullscreen enabled, autoplay disabled
    const dmParams = "autoplay=0&ui-logo=0&ui-start-screen-info=0&queue-enable=0&queue-autoplay-next=0&sharing-enable=0&endscreen-enable=0&controls=1&subtitles-default=en&ui-theme=dark&fullscreen-enable=1&ui-fullscreen=1&fullscreen=1&frame-fullscreen=1&playsinline=1";

    // Check for standard dailymotion.com/video/ID, embed/video/ID, or dai.ly/ID
    const dmMatch = url.match(/(?:dailymotion\.com\/(?:video|embed\/video)\/|dai\.ly\/)([a-zA-Z0-9]+)/i);
    if (dmMatch && dmMatch[1]) {
      // Using geo.dailymotion.com with English subtitles active by default, clean theme, and fullscreen button enabled
      return `https://geo.dailymotion.com/player/x19frc.html?video=${dmMatch[1]}&${dmParams}`;
    }
    // Fallback for geo players
    const geoVideoMatch = url.match(/\bvideo=([a-zA-Z0-9]+)/i);
    if (geoVideoMatch && geoVideoMatch[1]) {
      return `https://geo.dailymotion.com/player/x19frc.html?video=${geoVideoMatch[1]}&${dmParams}`;
    }
    if (lower.includes('/player.html') || lower.includes('/embed/video/')) {
      let finalUrl = url;
      if (!finalUrl.includes('subtitles-default=')) {
        const sep = finalUrl.includes('?') ? '&' : '?';
        finalUrl = `${finalUrl}${sep}subtitles-default=en`;
      }
      return finalUrl;
    }
  }

  // 6.5. Rumble Embed Player (autoNext=0, autoplay_next=0, play_next=0, rel=0 prevent Rumble from auto-playing recommended videos on end)
  if (lower.includes('rumble.com')) {
    const rumbleMatch = url.match(/rumble\.com\/(?:embed\/|v\/)?([a-zA-Z0-9_-]+)/i);
    const videoId = rumbleMatch && rumbleMatch[1] ? rumbleMatch[1] : '';
    let base = videoId ? `https://rumble.com/embed/${videoId}/` : url.split('?')[0];
    if (!base.endsWith('/')) base += '/';
    return `${base}?autoNext=0&autoplay_next=0&play_next=0&rel=0&loop=0`;
  }

  // 7. Blogger / Blogspot Video Player
  if (lower.includes('blogger.com') || lower.includes('blogspot.com') || lower.includes('video.g')) {
    return url;
  }

  // 8. VidLink (Movie & TV Embed Player e.g. vidlink.pro/movie/969681)
  if (lower.includes('vidlink.pro') || lower.includes('vidlink.org')) {
    return url;
  }

  // 8. Popular Movie/Series Streaming Embed Providers
  if (
    /(?:vidsrc\.[a-z0-9.-]+|2embed\.[a-z0-9.-]+|autoembed\.[a-z0-9.-]+|smashystream\.[a-z0-9.-]+|superembed\.[a-z0-9.-]+|multiembed\.[a-z0-9.-]+|embed\.su|moviesapi\.club|streamwish\.[a-z0-9.-]+|doodstream\.[a-z0-9.-]+|dood\.[a-z0-9.-]+|filelions\.[a-z0-9.-]+|streamtape\.[a-z0-9.-]+|mixdrop\.[a-z0-9.-]+|upstream\.[a-z0-9.-]+|voe\.[a-z0-9.-]+|mp4upload\.[a-z0-9.-]+|closeload\.[a-z0-9.-]+|luluvdo\.[a-z0-9.-]+|player\.[a-z0-9.-]+|embedder\.[a-z0-9.-]+)/i.test(lower)
  ) {
    return url;
  }

  // 9. Generic embed, iframe, player URLs or HTML players
  if (
    lower.includes('/embed/') || 
    lower.includes('/iframe/') || 
    lower.includes('/player/') ||
    lower.includes('/play/') ||
    lower.includes('/v/') ||
    lower.includes('/e/') ||
    lower.includes('.html') ||
    lower.includes('player.php') ||
    lower.includes('embed.php')
  ) {
    return url;
  }

  return null;
};

const getDirectVideoUrl = (url: string): string => {
  if (!url) return '';
  let cleaned = url.trim();

  // Ensure relative paths starting with uploads, videos, api, v, etc. start with /
  if (
    cleaned.startsWith('uploads/') ||
    cleaned.startsWith('videos/') ||
    cleaned.startsWith('api/') ||
    cleaned.startsWith('v/')
  ) {
    cleaned = '/' + cleaned;
  }

  // Embed links (YouTube, Facebook, OK.ru, Vimeo, Google Drive preview, etc.) should not be altered
  const isEmbed = getEmbedUrl(cleaned) !== null;
  if (isEmbed) {
    return cleaned;
  }

  // If already an absolute HTTP or HTTPS URL (e.g. stream.chakrapub.com, S3, R2, CDN, etc.), keep it untouched!
  if (cleaned.startsWith('http://') || cleaned.startsWith('https://')) {
    return cleaned;
  }

  return getAbsoluteUrl(cleaned);
};



const parseDurationString = (dur: string | number | undefined | null): number => {
  if (!dur) return 0;
  if (typeof dur === 'number') return isNaN(dur) || !isFinite(dur) ? 0 : dur;
  let str = String(dur).trim();
  // Support Khmer numerals if present in duration string
  str = str.replace(/[០-៩]/g, d => String("០១២៣៤៥៦៧៨៩".indexOf(d)));
  if (!str || str === '0' || str === '00:00' || str === '0:00' || str === '15:00' || str === '10:00' || str === '១៥:០០' || str === '១០:០០') return 0;

  // Supports "HH:MM:SS" or "MM:SS"
  if (str.includes(':')) {
    const parts = str.split(':').map((p) => parseFloat(p) || 0);
    if (parts.length === 3) {
      return parts[0] * 3600 + parts[1] * 60 + parts[2];
    } else if (parts.length === 2) {
      return parts[0] * 60 + parts[1];
    }
  }

  const parsed = parseFloat(str);
  return isNaN(parsed) || !isFinite(parsed) ? 0 : parsed;
};

// Human Time math formatting helper (supports Hour:Minute:Second precision)
export const formatTime = (secs: number, fallbackStr?: string) => {
  if (isNaN(secs) || !isFinite(secs) || secs <= 0) {
    if (
      fallbackStr && 
      fallbackStr.trim() && 
      fallbackStr !== '00:00' && 
      fallbackStr !== '0' && 
      fallbackStr !== '15:00' && 
      fallbackStr !== '10:00' && 
      fallbackStr !== '១៥:០០' && 
      fallbackStr !== '១០:០០'
    ) {
      return fallbackStr.trim();
    }
    return '00:00';
  }
  const h = Math.floor(secs / 3600);
  const m = Math.floor((secs % 3600) / 60);
  const s = Math.floor(secs % 60);
  if (h > 0) {
    return `${h}:${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  }
  return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
};

export const getEpisodeDurationDisplay = (durStr: string | undefined | null): string => {
  if (!durStr) return '00:00';
  const trimmed = durStr.trim();
  if (
    trimmed === '15:00' || 
    trimmed === '10:00' || 
    trimmed === '00:00' || 
    trimmed === '0' ||
    trimmed === '១៥:០០' || 
    trimmed === '១០:០០' || 
    trimmed === '០០:០០'
  ) {
    return '00:00';
  }
  return trimmed;
};

interface VideoPlayerProps {
  series: Series;
  activeEpisode: Episode | null;
  onEpisodeSelect: (episode: Episode) => void;
  onBack: () => void;
  onDeleteEpisode?: (seriesId: string, episodeNumber: number) => void;
  onDeleteSeries?: (id: string) => void;
  onRequireSubscription?: () => void;
  userId?: string;
  onSubscribed?: () => void;
  googleUser?: any;
  subStatus?: { status: 'active' | 'expired' | 'none'; expiresAt: string; timeLeftSeconds: number };
  bookmarks?: any[];
  setBookmarks?: React.Dispatch<React.SetStateAction<any[]>>;
  seriesList?: Series[];
  onSeriesSelect?: (series: Series) => void;
  onViewRecorded?: (seriesId: string, episodeNumber: number | undefined, updatedSeries: Series) => void;
  appTheme?: 'dark' | 'light' | 'cosmic';
}

export const getServer1Url = (episode?: Episode | null): string => {
  if (!episode) return '';
  const hls = (episode.hlsUrl || '').trim();
  const s1 = (episode.serverKhmerUrl || '').trim();
  // If direct native HLS stream is available and s1 is an embed iframe link, prefer native HLS stream!
  if (hls && (!s1 || getEmbedUrl(s1) !== null)) {
    return hls;
  }
  if (s1) return s1;
  const s2 = (episode.serverEnglishUrl || episode.videoUrlEn || '').trim();
  const legacyVid = (episode.videoUrl || '').trim();
  // If legacyVid equals s2 or serverEnglishUrl, it belongs solely to Server 2 NOT Server 1
  if (legacyVid && legacyVid !== s2) {
    if (hls && getEmbedUrl(legacyVid) !== null) {
      return hls;
    }
    return legacyVid;
  }
  if (hls && hls !== (episode.hlsUrlEn || '').trim()) {
    return hls;
  }
  return '';
};

export const getServer2Url = (episode?: Episode | null): string => {
  if (!episode) return '';
  const hls2 = (episode.hlsUrlEn || '').trim();
  const s2 = (episode.serverEnglishUrl || episode.videoUrlEn || '').trim();
  if (hls2 && (!s2 || getEmbedUrl(s2) !== null)) {
    return hls2;
  }
  if (s2) return s2;
  if (hls2 && hls2 !== (episode.hlsUrl || '').trim()) {
    return hls2;
  }
  return '';
};

const getPlayableStreamUrl = (episode?: Episode | null, activeServer: 'khmer' | 'english' = 'khmer'): string => {
  if (!episode) return '';
  if (activeServer === 'english') {
    return getServer2Url(episode);
  }
  return getServer1Url(episode);
};

export interface DetailedQuality {
  key: string;
  height: number;
  label: string;
  shortBadge: string;
  resolution: string;
  khmerTitle: string;
  khmerDesc: string;
  badgeBg: string;
  badgeBorder: string;
  badgeText: string;
  bitrateEstimate: string;
}

export const DETAILED_QUALITIES: DetailedQuality[] = [
  {
    key: '2160p',
    height: 2160,
    label: '4K Ultra HD',
    shortBadge: '4K UHD',
    resolution: '3840×2160',
    khmerTitle: 'ច្បាស់ឥតខ្ចោះ 4K Ultra HD',
    khmerDesc: 'កម្រិតច្បាស់ខ្ពស់បំផុត ផ្ដល់រូបភាពម៉ដ្ឋស្រស់ស្អាតលើអេក្រង់ធំ',
    badgeBg: 'bg-amber-500/15',
    badgeBorder: 'border-amber-400/50',
    badgeText: 'text-amber-300',
    bitrateEstimate: '18 - 25 Mbps'
  },
  {
    key: '1440p',
    height: 1440,
    label: '2K Quad HD',
    shortBadge: '2K QHD',
    resolution: '2560×1440',
    khmerTitle: 'គុណភាពខ្ពស់ 2K Quad HD',
    khmerDesc: 'កម្រិតច្បាស់ត្រជាក់ភ្នែក Quad HD សម្រាប់កុំព្យូទ័រ និងថេប្លេត',
    badgeBg: 'bg-cyan-500/15',
    badgeBorder: 'border-cyan-400/50',
    badgeText: 'text-cyan-300',
    bitrateEstimate: '10 - 14 Mbps'
  },
  {
    key: '1080p',
    height: 1080,
    label: '1080p Full HD',
    shortBadge: '1080p FHD',
    resolution: '1920×1080',
    khmerTitle: 'ច្បាស់ពេញលេញ 1080p Full HD',
    khmerDesc: 'កម្រិតស្ដង់ដារភាពយន្តច្បាស់ម៉ដ្ឋ ត្រជាក់ភ្នែក ពេញនិយមបំផុត',
    badgeBg: 'bg-blue-500/15',
    badgeBorder: 'border-blue-400/50',
    badgeText: 'text-blue-300',
    bitrateEstimate: '4.5 - 6.0 Mbps'
  },
  {
    key: '720p',
    height: 720,
    label: '720p HD',
    shortBadge: '720p HD',
    resolution: '1280×720',
    khmerTitle: 'កម្រិតច្បាស់ស្ដង់ដារ 720p HD',
    khmerDesc: 'កម្រិតច្បាស់ល្អ រលូន មិនទាក់ សមស្របសម្រាប់ទូរស័ព្ទដៃ',
    badgeBg: 'bg-emerald-500/15',
    badgeBorder: 'border-emerald-400/50',
    badgeText: 'text-emerald-300',
    bitrateEstimate: '2.5 - 3.5 Mbps'
  },
  {
    key: '480p',
    height: 480,
    label: '480p SD',
    shortBadge: '480p SD',
    resolution: '854×480',
    khmerTitle: 'សន្សំទិន្នន័យ 480p Data Saver',
    khmerDesc: 'កម្រិតសន្សំសំចៃទិន្នន័យអ៊ីនធឺណិត ដើរស្រួលមិនងាយគាំង',
    badgeBg: 'bg-yellow-500/15',
    badgeBorder: 'border-yellow-400/50',
    badgeText: 'text-yellow-300',
    bitrateEstimate: '1.2 - 1.8 Mbps'
  }
];

export const parseQualityHeight = (qStr?: string): number => {
  if (!qStr) return 1080;
  const lower = qStr.toLowerCase().trim();
  if (lower.includes('4k') || lower.includes('2160')) return 2160;
  if (lower.includes('2k') || lower.includes('1440')) return 1440;
  if (lower.includes('1080') || lower.includes('fhd')) return 1080;
  if (lower.includes('720') || lower.includes('hd')) return 720;
  if (lower.includes('480') || lower.includes('sd')) return 480;
  if (lower.includes('360')) return 480;
  if (lower.includes('240')) return 480;
  return 1080;
};

export const getQualityKeyFromHeight = (h: number): string => {
  if (h >= 2000) return '2160p';
  if (h >= 1300) return '1440p';
  if (h >= 900) return '1080p';
  if (h >= 600) return '720p';
  return '480p';
};

export const getAvailableDetailedQualities = (nativeHeight: number): DetailedQuality[] => {
  const effHeight = nativeHeight > 0 ? nativeHeight : 720;
  const filtered = DETAILED_QUALITIES.filter(q => q.height <= effHeight);
  if (filtered.length === 0) {
    return [DETAILED_QUALITIES[DETAILED_QUALITIES.length - 1]];
  }
  return filtered;
};

const RecommendedSeriesCarousel = ({
  title = "រឿងដែលសាកសមសម្រាប់អ្នក",
  recommendations,
  onSeriesSelect,
  flat = false,
  appTheme = 'dark',
  icon
}: {
  title?: string;
  recommendations: Series[];
  onSeriesSelect?: (series: Series) => void;
  flat?: boolean;
  appTheme?: 'dark' | 'light' | 'cosmic';
  icon?: React.ReactNode;
}) => {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [isInteracting, setIsInteracting] = useState(false);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(true);
  const directionRef = useRef<'right' | 'left'>('right');
  const interactionTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  const checkScrollState = useCallback(() => {
    if (!scrollRef.current) return;
    const { scrollLeft, scrollWidth, clientWidth } = scrollRef.current;
    setCanScrollLeft(scrollLeft > 10);
    setCanScrollRight(scrollLeft + clientWidth < scrollWidth - 10);
  }, []);

  const handleManualScroll = (amount: number) => {
    if (!scrollRef.current) return;
    setIsInteracting(true);
    if (interactionTimeoutRef.current) clearTimeout(interactionTimeoutRef.current);
    interactionTimeoutRef.current = setTimeout(() => {
      setIsInteracting(false);
    }, 4500);

    scrollRef.current.scrollBy({ left: amount, behavior: 'smooth' });
    setTimeout(checkScrollState, 350);
  };

  // Disabled automatic shelf jumping so recommendations only scroll when user swipes or clicks

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    checkScrollState();
    el.addEventListener('scroll', checkScrollState, { passive: true });
    return () => el.removeEventListener('scroll', checkScrollState);
  }, [checkScrollState]);

  if (recommendations.length === 0) return null;

  return (
    <div 
      className={flat 
        ? "p-4 sm:p-5 space-y-3.5 relative overflow-hidden" 
        : `p-4 sm:p-5 rounded-2xl ${appTheme === 'light' ? 'bg-white border border-zinc-200 text-zinc-900' : 'bg-black/90 border border-white/10 text-white'} shadow-lg space-y-3.5 relative overflow-hidden`
      }
      onMouseEnter={() => setIsInteracting(true)}
      onMouseLeave={() => setIsInteracting(false)}
      onTouchStart={() => {
        setIsInteracting(true);
        if (interactionTimeoutRef.current) clearTimeout(interactionTimeoutRef.current);
      }}
      onTouchEnd={() => {
        interactionTimeoutRef.current = setTimeout(() => setIsInteracting(false), 3500);
      }}
    >
      {/* Header with Back/Forth navigation controls */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-7 h-7 rounded-lg bg-[#c19a49]/15 border border-[#c19a49]/30 flex items-center justify-center shrink-0">
            {icon || <Sparkles className="w-4 h-4 text-[#c19a49] animate-pulse" />}
          </div>
          <div className="flex items-center gap-2">
            <h3 className={`text-xs sm:text-sm font-black font-sans uppercase tracking-wider truncate ${appTheme === 'light' ? 'text-zinc-900' : 'text-white'}`}>
              {title}
            </h3>
          </div>
        </div>

        {/* Left and Right jump/bounce buttons */}
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            onClick={() => handleManualScroll(-260)}
            disabled={!canScrollLeft}
            title="រំកិលទៅឆ្វេង"
            aria-label="Scroll left"
            className={`p-1.5 sm:p-2 rounded-lg disabled:opacity-25 disabled:pointer-events-none transition-all duration-200 border shadow ${
              appTheme === 'light'
                ? 'bg-zinc-100 hover:bg-[#c19a49] text-zinc-700 hover:text-black border-zinc-200'
                : 'bg-zinc-800/80 hover:bg-[#c19a49] text-zinc-300 hover:text-black border-zinc-700/50'
            }`}
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <button
            onClick={() => handleManualScroll(260)}
            disabled={!canScrollRight}
            title="រំកិលទៅស្ដាំ"
            aria-label="Scroll right"
            className={`p-1.5 sm:p-2 rounded-lg disabled:opacity-25 disabled:pointer-events-none transition-all duration-200 border shadow ${
              appTheme === 'light'
                ? 'bg-zinc-100 hover:bg-[#c19a49] text-zinc-700 hover:text-black border-zinc-200'
                : 'bg-zinc-800/80 hover:bg-[#c19a49] text-zinc-300 hover:text-black border-zinc-700/50'
            }`}
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Decorative Gradient Line */}
      <div className="relative h-[2px] w-full">
        <div className="absolute inset-0 bg-gradient-to-r from-[#c19a49] via-yellow-600/40 to-transparent rounded-full" />
      </div>

      {/* Scrollable Container with back-and-forth bounce */}
      <div 
        ref={scrollRef}
        className="flex overflow-x-auto gap-3.5 pb-2 pt-1 scrollbar-thin scrollbar-thumb-zinc-800 scrollbar-track-transparent snap-x scroll-smooth select-none"
      >
        {recommendations.map((rec, idx) => (
          <SeriesCard 
            key={`rec-${rec.id}`}
            series={rec}
            appTheme={appTheme}
            index={idx}
            shelfIndex={0}
            isGrid={false}
            onClick={() => {
              if (onSeriesSelect) {
                onSeriesSelect(rec);
              } else {
                try {
                  const url = new URL(window.location.href);
                  url.searchParams.set('series', rec.id);
                  url.searchParams.delete('ep');
                  window.location.href = url.toString();
                } catch (_) {}
              }
            }}
          />
        ))}
      </div>
    </div>
  );
};

export default function VideoPlayer({ 
  series, 
  activeEpisode, 
  onEpisodeSelect, 
  onBack,
  onDeleteEpisode,
  onDeleteSeries,
  onRequireSubscription,
  userId,
  onSubscribed,
  googleUser,
  subStatus,
  bookmarks: propBookmarks,
  setBookmarks: propSetBookmarks,
  seriesList = [],
  onSeriesSelect,
  onViewRecorded,
  appTheme = 'dark'
}: VideoPlayerProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const lastSavedTimeRef = useRef<number>(-1);
  const hlsRef = useRef<Hls | null>(null);
  const [liveSeries, setLiveSeries] = useState<Series>(series);
  const liveSeriesRef = useRef<Series>(series);
  const lastRecordedViewKeyRef = useRef<string>('');
  const onViewRecordedRef = useRef(onViewRecorded);
  useEffect(() => {
    onViewRecordedRef.current = onViewRecorded;
  }, [onViewRecorded]);

  useEffect(() => {
    const prev = liveSeriesRef.current;
    if (!prev || prev.id !== series.id) {
      liveSeriesRef.current = series;
      setLiveSeries(series);
      return;
    }
    const prevTotal = getSeriesTotalViews(prev);
    const nextTotal = getSeriesTotalViews(series);
    if (prevTotal > nextTotal) {
      const merged: Series = {
        ...series,
        views: Math.max(Number(series.views || 0), Number(prev.views || 0)),
        totalViews: prevTotal,
        episodes: Array.isArray(series.episodes)
          ? series.episodes.map(ep => {
              const prevEp = Array.isArray(prev.episodes)
                ? prev.episodes.find(p => Number(p.episodeNumber) === Number(ep.episodeNumber))
                : undefined;
              return prevEp && Number(prevEp.views || 0) > Number(ep.views || 0)
                ? { ...ep, views: prevEp.views }
                : ep;
            })
          : series.episodes
      };
      liveSeriesRef.current = merged;
      setLiveSeries(merged);
    } else {
      liveSeriesRef.current = series;
      setLiveSeries(series);
    }
  }, [series]);
  
  // Auto-recover if series has episodes but activeEpisode prop is temporarily null (e.g. cold deep-link load in Facebook In-App Browser)
  const resolvedFallbackEpisode = useMemo(() => {
    const eps = Array.isArray(liveSeries?.episodes) && liveSeries.episodes.length > 0
      ? liveSeries.episodes
      : (Array.isArray(series?.episodes) ? series.episodes : []);
    if (eps.length === 0) return null;
    const sorted = [...eps].sort((a, b) => (Number(a.episodeNumber) || 0) - (Number(b.episodeNumber) || 0));
    return sorted[0] || null;
  }, [liveSeries?.episodes, series?.episodes]);

  useEffect(() => {
    if (!activeEpisode && resolvedFallbackEpisode && onEpisodeSelect) {
      onEpisodeSelect(resolvedFallbackEpisode);
    }
  }, [activeEpisode, resolvedFallbackEpisode, onEpisodeSelect]);

  const effectiveEpisode = activeEpisode || resolvedFallbackEpisode;

  // Video Server Selector State (Server 1: Khmer, Server 2: English)
  const [activeServer, setActiveServer] = useState<'khmer' | 'english'>('khmer');

  // Compute availability of Server 1 and Server 2 for current active episode
  const s1Url = getServer1Url(effectiveEpisode);
  const s2Url = getServer2Url(effectiveEpisode);
  const hasServer1 = Boolean(s1Url);
  const hasServer2 = Boolean(s2Url);

  // Derive effective active server strictly from stream availability with zero-lag fallback
  const effectiveActiveServer: 'khmer' | 'english' = useMemo(() => {
    if (hasServer1 && !hasServer2) return 'khmer';
    if (!hasServer1 && hasServer2) return 'english';
    if (!hasServer1 && !hasServer2) return 'khmer';
    return activeServer;
  }, [hasServer1, hasServer2, activeServer]);

  // Keep activeServer state synchronized whenever active episode server presence changes
  useEffect(() => {
    if (hasServer1 && !hasServer2 && activeServer !== 'khmer') {
      setActiveServer('khmer');
    } else if (!hasServer1 && hasServer2 && activeServer !== 'english') {
      setActiveServer('english');
    }
  }, [hasServer1, hasServer2, effectiveEpisode?.episodeNumber, activeServer]);

  // Desktop Episode Layout Mode (Directly driven by liveSeries/series.episodeLayout configured in Admin, defaults to 'playlist')
  const desktopEpisodeLayout = liveSeries.episodeLayout || series.episodeLayout || 'playlist';

  // Custom Media States
  const [isPlaying, setIsPlaying] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [zoomMode, setZoomMode] = useState<'fit' | 'zoom' | 'stretch'>('fit');
  const [isTheaterMode] = useState(false);
  const [showControls, setShowControls] = useState(true);
  const controlsTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const clickTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const lastTouchTapTimeRef = useRef<number>(0);
  const touchTapTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState<number>(() => parseDurationString(effectiveEpisode?.duration));
  const [volume, setVolume] = useState(1);
  const [isMuted, setIsMuted] = useState(false);
  const [ytResolvedStream, setYtResolvedStream] = useState<string | null>(null);
  const [showShareModal, setShowShareModal] = useState(false);
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const episodeKey = effectiveEpisode ? `${series.id}_ep${effectiveEpisode.episodeNumber}_${effectiveActiveServer}_${getPlayableStreamUrl(effectiveEpisode, effectiveActiveServer)}` : '';

  const nextEpisode = useMemo(() => {
    if (!series || !series.episodes || !effectiveEpisode) return null;
    const currentEpNum = Number(effectiveEpisode.episodeNumber);
    const eps = Array.isArray(series.episodes) ? series.episodes : [];
    const sorted = [...eps].sort((a, b) => Number(a.episodeNumber) - Number(b.episodeNumber));
    return sorted.find(e => Number(e.episodeNumber) > currentEpNum) || null;
  }, [series, effectiveEpisode]);

  const handleVideoCompletion = useCallback(() => {
    setIsPlaying(false);
    if (nextEpisode) {
      onEpisodeSelect(nextEpisode);
    }
  }, [nextEpisode, onEpisodeSelect]);

  const currentDomain = useMemo(() => getSeriesDomain(series), [series]);

  const hotDomainSeries = useMemo(() => {
    const filtered = (seriesList || []).filter(s => s && s.id !== series.id && getSeriesDomain(s) === currentDomain);
    return [...filtered].sort((a, b) => {
      const viewsA = getSeriesTotalViews(a);
      const viewsB = getSeriesTotalViews(b);
      if (viewsA !== viewsB) return viewsB - viewsA;
      const likesA = a.likes?.length || 0;
      const likesB = b.likes?.length || 0;
      return likesB - likesA;
    }).slice(0, 10);
  }, [seriesList, series.id, currentDomain]);

  const sendYtCommand = useCallback((func: string, args: any[] = []) => {
    if (iframeRef.current && iframeRef.current.contentWindow) {
      try {
        iframeRef.current.contentWindow.postMessage(
          JSON.stringify({
            event: 'command',
            func,
            args
          }),
          '*'
        );
      } catch (_) {}
    }
  }, []);

  // Sync YouTube IFrame player events (time, duration, playing/paused)
  useEffect(() => {
    const handleMessage = (e: MessageEvent) => {
      try {
        if (iframeRef.current?.contentWindow && e.source && e.source !== iframeRef.current.contentWindow) return;
        if (!e.data || typeof e.data !== 'string') return;
        const data = JSON.parse(e.data);
        if (data.event === 'infoDelivery' && data.info) {
          if (typeof data.info.currentTime === 'number' && !isSeekingRef.current && !isScrubbingRef.current) {
            setCurrentTime(data.info.currentTime);
          }
          if (typeof data.info.duration === 'number' && data.info.duration > 0) {
            setDuration(data.info.duration);
          }
          if (typeof data.info.playerState === 'number') {
            if (data.info.playerState === 1) {
              setIsPlaying(true);
              setIsBuffering(false);
            } else if (data.info.playerState === 2) {
              setIsPlaying(false);
            } else if (data.info.playerState === 3) {
              setIsBuffering(true);
            } else if (data.info.playerState === 0) {
              handleVideoCompletion();
            }
          }
        }
      } catch (_) {}
    };

    window.addEventListener('message', handleMessage);
    return () => {
      window.removeEventListener('message', handleMessage);
    };
  }, [handleVideoCompletion]);

  // Periodically request listening state from YouTube iframe
  useEffect(() => {
    const rawUrl = activeEpisode ? getPlayableStreamUrl(activeEpisode, activeServer) : '';
    const isEmbed = !ytResolvedStream && getEmbedUrl(rawUrl) !== null;
    if (!isEmbed) return;

    const interval = setInterval(() => {
      if (iframeRef.current && iframeRef.current.contentWindow) {
        try {
          iframeRef.current.contentWindow.postMessage('{"event":"listening","id":1}', '*');
        } catch (_) {}
      }
    }, 600);
    return () => clearInterval(interval);
  }, [activeEpisode, ytResolvedStream, activeServer]);

  // Immediate view recording whenever series or activeEpisode is opened
  useEffect(() => {
    if (!series?.id) return;
    const epNum = activeEpisode?.episodeNumber;
    const viewKey = `${series.id}:${epNum ?? 'main'}`;
    if (lastRecordedViewKeyRef.current === viewKey) return;
    lastRecordedViewKeyRef.current = viewKey;

    // 1. Optimistically increment view count immediately in UI state (outside state updater)
    const base = liveSeriesRef.current && liveSeriesRef.current.id === series.id ? liveSeriesRef.current : series;
    const optimistic: Series = applySeriesViewIncrement(base, epNum);
    liveSeriesRef.current = optimistic;
    setLiveSeries(optimistic);
    if (onViewRecordedRef.current) {
      onViewRecordedRef.current(series.id, epNum, optimistic);
    }

    // 2. Persist view to backend and reconcile if server has higher total
    try {
      fetch(`/api/series/${encodeURIComponent(series.id)}/view`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          episodeNumber: epNum
        })
      })
        .then(res => (res && res.ok ? res.json() : null))
        .then(data => {
          if (data && data.success) {
            const current = liveSeriesRef.current;
            if (!current || current.id !== series.id) return;
            const synced = applySeriesViewIncrement(series, epNum, {
              seriesViews: data.seriesViews,
              totalViews: data.totalViews,
              episodeViews: data.episodeViews
            });
            const merged: Series = {
              ...current,
              views: Math.max(Number(current.views || 0), Number(synced.views || 0)),
              totalViews: Math.max(getSeriesTotalViews(current), getSeriesTotalViews(synced)),
              episodes: Array.isArray(current.episodes)
                ? current.episodes.map(ep => {
                    const syncedEp = Array.isArray(synced.episodes)
                      ? synced.episodes.find((sEp: any) => Number(sEp.episodeNumber) === Number(ep.episodeNumber))
                      : undefined;
                    return syncedEp
                      ? { ...ep, views: Math.max(Number(ep.views || 0), Number(syncedEp.views || 0)) }
                      : ep;
                  })
                : current.episodes
            };
            liveSeriesRef.current = merged;
            setLiveSeries(merged);
            if (onViewRecordedRef.current) {
              onViewRecordedRef.current(series.id, epNum, merged);
            }
          }
        })
        .catch(() => {});
    } catch (_) {}
  }, [series?.id, activeEpisode?.episodeNumber]);

  // Auto-resolve YouTube URLs (embed mode by default for zero-delay loading)
  useEffect(() => {
    setYtResolvedStream(null);
  }, [activeEpisode?.episodeNumber, activeEpisode?.videoUrl, activeEpisode?.serverEnglishUrl, activeEpisode?.hlsUrl, activeServer]);

  // Synchronize duration state immediately when activeEpisode duration updates
  useEffect(() => {
    if (activeEpisode?.duration) {
      const epDurSecs = parseDurationString(activeEpisode.duration);
      if (epDurSecs > 0) {
        setDuration(epDurSecs);
      } else {
        setDuration(0);
      }
    } else {
      setDuration(0);
    }
  }, [activeEpisode?.duration, activeEpisode?.episodeNumber]);
  
  // Direct Quality Selection State with exact physical resolution detection
  const initialConfiguredHeight = parseQualityHeight(series.quality);
  const [maxNativeHeight, setMaxNativeHeight] = useState<number>(initialConfiguredHeight);
  const [quality, setQuality] = useState<string>(() => getQualityKeyFromHeight(initialConfiguredHeight));
  const [showQualityMenu, setShowQualityMenu] = useState(false);
  const qualityMenuRef = useRef<HTMLDivElement>(null);
  const scanTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  // Sibling Seasons Calculation (Detects all seasons with the same drama title)
  const siblingSeasons = useMemo(() => {
    return findSiblingSeasons(series, seriesList || []);
  }, [series, seriesList]);

  const currentSeasonNumber = useMemo(() => {
    return extractSeasonNumber(series);
  }, [series]);

  const nextSeasonSeries = useMemo(() => {
    if (siblingSeasons.length <= 1) return null;
    return siblingSeasons.find(s => extractSeasonNumber(s) > currentSeasonNumber) || null;
  }, [siblingSeasons, currentSeasonNumber]);

  const getPlayerSeasonShortLabel = (target: any, fallbackIdx?: number): string => {
    const raw = getRawSeasonString(target);
    if (raw) {
      const matchInText = raw.match(/(?:រដូវកាលទី|រដូវកាល|វគ្គទី|វគ្គ|season|ss|s)\s*([0-9០-៩]+(?:\s*(?:[-–—~]|ដល់)\s*[0-9០-៩]+)?)/i);
      let cleaned = matchInText && matchInText[1]
        ? matchInText[1]
        : raw.replace(/^(?:រដូវកាលទី|រដូវកាល|វគ្គទី|វគ្គ|season|ss|s)\s*/i, '');
      cleaned = cleaned.replace(/\s*(?:[-–—~]|ដល់)\s*/g, '-').trim();
      if (cleaned && cleaned !== '0' && cleaned !== '០') {
        return `រដូវកាល ${toKhmerNum(cleaned)}`;
      }
    }
    const sNum = extractSeasonNumber(target) || (fallbackIdx !== undefined ? fallbackIdx + 1 : 0);
    return sNum > 0 ? `រដូវកាល ${toKhmerNum(sNum)}` : '';
  };

  // Season Selection State & Logic (for intra-series fallback)
  const [selectedSeason, setSelectedSeason] = useState<number>(() => extractSeasonNumber(activeEpisode) || extractSeasonNumber(series) || 1);

  // Check if current video should use native platform controls (YouTube/Dailymotion IFRAME only)

  const isNativePlatformVideo = useMemo(() => {
    if (!activeEpisode) return false;
    const rawUrl = getPlayableStreamUrl(activeEpisode);
    if (ytResolvedStream) return false; // If resolved to direct stream for other sources, use app controls
    // Any embed URL (YouTube, VidLink, Dailymotion, Facebook, Vimeo, iframe player, etc.) must allow native controls
    return getEmbedUrl(rawUrl) !== null;
  }, [activeEpisode, ytResolvedStream]);

  useEffect(() => {
    const epS = extractSeasonNumber(activeEpisode);
    const serS = extractSeasonNumber(series);
    if (epS > 0) {
      setSelectedSeason(epS);
    } else if (serS > 0) {
      setSelectedSeason(serS);
    }
  }, [series.id, series.seasonNumber, activeEpisode?.episodeNumber, activeEpisode?.seasonNumber]);

  const availableSeasons = useMemo(() => {
    const seasonsSet = new Set<number>();
    if (series.totalSeasons && series.totalSeasons > 1) {
      for (let i = 1; i <= series.totalSeasons; i++) {
        seasonsSet.add(i);
      }
    }
    const eps = Array.isArray(series.episodes) ? series.episodes : [];
    eps.forEach(ep => {
      const epS = extractSeasonNumber(ep);
      if (epS > 0) seasonsSet.add(epS);
    });
    return Array.from(seasonsSet).sort((a, b) => a - b);
  }, [series.totalSeasons, series.episodes]);

  const episodesForSelectedSeason = useMemo(() => {
    return Array.isArray(series?.episodes) ? series.episodes : [];
  }, [series?.episodes]);

  // 50 Episodes per batch pagination configuration
  const EPISODES_PER_BATCH = 50;

  const [episodeSortOrder, setEpisodeSortOrder] = useState<'newest' | 'oldest'>('oldest');

  const sortedEpisodesForSeason = useMemo(() => {
    const eps = episodesForSelectedSeason
      .slice()
      .sort((a, b) => Number(a.episodeNumber) - Number(b.episodeNumber));
    if (episodeSortOrder === 'newest') {
      return eps.reverse();
    }
    return eps;
  }, [episodesForSelectedSeason, episodeSortOrder]);

  const totalEpisodeBatches = Math.max(1, Math.ceil(sortedEpisodesForSeason.length / EPISODES_PER_BATCH));
  const [episodeBatchIndex, setEpisodeBatchIndex] = useState(0);

  // Auto-align batch index with currently active episode so user always sees the playing episode
  useEffect(() => {
    if (!activeEpisode || sortedEpisodesForSeason.length === 0) return;
    const activeIdx = sortedEpisodesForSeason.findIndex(
      ep => Number(ep.episodeNumber) === Number(activeEpisode.episodeNumber)
    );
    if (activeIdx >= 0) {
      const targetBatch = Math.floor(activeIdx / EPISODES_PER_BATCH);
      setEpisodeBatchIndex(targetBatch);
    }
  }, [activeEpisode?.episodeNumber, sortedEpisodesForSeason]);

  const safeBatchIndex = Math.min(Math.max(0, episodeBatchIndex), totalEpisodeBatches - 1);

  const currentBatchEpisodes = useMemo(() => {
    const start = safeBatchIndex * EPISODES_PER_BATCH;
    return sortedEpisodesForSeason.slice(start, start + EPISODES_PER_BATCH);
  }, [sortedEpisodesForSeason, safeBatchIndex]);

  // Dedicated Episode Selection Modal / Drawer state
  const [showEpisodePickerModal, setShowEpisodePickerModal] = useState(false);
  const [modalEpSearch, setModalEpSearch] = useState('');

  // Lock body scrolling when modal is open to prevent background page scroll bleed
  useEffect(() => {
    if (showEpisodePickerModal) {
      const originalOverflow = document.body.style.overflow;
      const originalTouchAction = document.body.style.touchAction;
      document.body.style.overflow = 'hidden';
      document.body.style.touchAction = 'none';
      return () => {
        document.body.style.overflow = originalOverflow;
        document.body.style.touchAction = originalTouchAction;
      };
    }
  }, [showEpisodePickerModal]);

  const modalEpisodesList = useMemo(() => {
    if (modalEpSearch.trim()) {
      const q = modalEpSearch.trim().toLowerCase();
      const khmerToNormal = (str: string) => str.replace(/[០-៩]/g, (d) => String('០១២៣៤៥៦៧៨៩'.indexOf(d)));
      const normalizedQ = khmerToNormal(q);
      return sortedEpisodesForSeason.filter(ep => {
        const epNumStr = String(ep.episodeNumber);
        const epTitleStr = (ep.title || '').toLowerCase();
        return epNumStr.includes(normalizedQ) || epTitleStr.includes(q) || epNumStr.includes(q);
      });
    }
    const start = safeBatchIndex * EPISODES_PER_BATCH;
    return sortedEpisodesForSeason.slice(start, start + EPISODES_PER_BATCH);
  }, [sortedEpisodesForSeason, safeBatchIndex, modalEpSearch]);

  // Sync quality whenever active series or episode changes
  useEffect(() => {
    const confH = parseQualityHeight(series.quality);
    setMaxNativeHeight(confH);
    setQuality(getQualityKeyFromHeight(confH));
    setShowQualityMenu(false);
    
    // Clear scanning timers to prevent memory leaks and outdated scans from showing
    if (scanTimeoutRef.current) {
      clearTimeout(scanTimeoutRef.current);
      scanTimeoutRef.current = null;
    }
  }, [series.id, series.quality, activeEpisode?.episodeNumber]);

  // Click/tap outside to dismiss quality popup (supports mobile touchstart)
  useEffect(() => {
    const handleOutsideClick = (e: MouseEvent | TouchEvent) => {
      if (qualityMenuRef.current && !qualityMenuRef.current.contains(e.target as Node)) {
        setShowQualityMenu(false);
      }
    };
    if (showQualityMenu) {
      document.addEventListener('mousedown', handleOutsideClick);
      document.addEventListener('touchstart', handleOutsideClick);
    }
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('touchstart', handleOutsideClick);
    };
  }, [showQualityMenu]);

  const [isBuffering, setIsBuffering] = useState(false);
  const [bufferProgress, setBufferProgress] = useState(0);
  const [isUsingFallback, setIsUsingFallback] = useState(false);

  // VIP & Locking computation with strict expiration checks
  const isVipUser = isUserVipActive(subStatus, googleUser);

  const isEpisodeVip = (ep: Episode) => {
    return isEpisodeVipByVideoOrder(liveSeries || series, ep);
  };

  const isEpisodeLocked = effectiveEpisode ? (!isVipUser && isEpisodeVip(effectiveEpisode)) : false;

  // --------------------------------------------------------
  // RECOMMENDED SERIES STATE & COMPILATION
  // --------------------------------------------------------
  const [recommendations, setRecommendations] = useState<Series[]>([]);
  const [popularRecommendations, setPopularRecommendations] = useState<Series[]>([]);
  const [featuredRecommendations, setFeaturedRecommendations] = useState<Series[]>([]);

  // Dynamic section titles based on current domain (ផ្នែករាងខ្លួន)
  const recommendationTitles = useMemo(() => {
    switch (currentDomain) {
      case 'ai':
        return {
          rec: '🎯 រឿងអេអាយដែលសាកសមសម្រាប់អ្នក',
          pop: '🔥 រឿងអេអាយកំពុងពេញនិយមខ្លាំង',
          feat: '🌟 រឿងអេអាយជ្រើសរើសពិសេស'
        };
      case 'donghua':
        return {
          rec: '🎯 រឿងដុងហួរដែលសាកសមសម្រាប់អ្នក',
          pop: '🔥 រឿងដុងហួរកំពុងពេញនិយមខ្លាំង',
          feat: '🌟 រឿងដុងហួរជ្រើសរើសពិសេស'
        };
      case 'anime':
        return {
          rec: '🎯 រឿងអានីមេដែលសាកសមសម្រាប់អ្នក',
          pop: '🔥 រឿងអានីមេកំពុងពេញនិយមខ្លាំង',
          feat: '🌟 រឿងអានីមេជ្រើសរើសពិសេស'
        };
      case 'movie':
        return {
          rec: '🎯 រឿងភាពយន្តដែលសាកសមសម្រាប់អ្នក',
          pop: '🔥 ភាពយន្តកំពុងពេញនិយមខ្លាំង',
          feat: '🌟 ភាពយន្តជ្រើសរើសពិសេស'
        };
      case 'recap':
        return {
          rec: '🎯 សម្រាយរឿងដែលសាកសមសម្រាប់អ្នក',
          pop: '🔥 សម្រាយរឿងកំពុងពេញនិយមខ្លាំង',
          feat: '🌟 សម្រាយរឿងជ្រើសរើសពិសេស'
        };
      default:
        return {
          rec: '🎯 រឿងភាគដែលសាកសមសម្រាប់អ្នក',
          pop: '🔥 រឿងភាគកំពុងពេញនិយមខ្លាំង',
          feat: '🌟 រឿងភាគជ្រើសរើសពិសេស'
        };
    }
  }, [currentDomain]);

  useEffect(() => {
    const list = seriesList || [];
    
    const computeRecs = (allSeries: Series[]) => {
      // 1. Current playing series domain and category
      const activeDomain = getSeriesDomain(series);
      const currentCat = (series.category || '').toLowerCase().trim();

      // Filter to keep ONLY series strictly from the EXACT SAME DOMAIN (ផ្នែករាងខ្លួន), excluding current playing series
      const sameDomainSeries = allSeries.filter(s => {
        if (!s || s.id === series.id) return false;
        return getSeriesDomain(s) === activeDomain;
      });

      // 1. Row 1: Recommendations (🎯 រឿងដែលសាកសមសម្រាប់អ្នក) - strictly same domain, prioritizing same sub-genre
      const sameCategoryInDomain = sameDomainSeries.filter(s => {
        if (!currentCat || currentCat === 'ទាំងអស់' || currentCat === 'រឿងភាគ' || currentCat === 'movie' || currentCat === 'anime' || currentCat === 'donghua' || currentCat === 'ai' || currentCat === 'recap') {
          return true;
        }
        const sCat = (s.category || '').toLowerCase().trim();
        return sCat === currentCat || sCat.includes(currentCat) || currentCat.includes(sCat);
      });

      // Fallback within same domain only (do NOT include other domains!)
      const otherSameDomain = sameDomainSeries.filter(s => !sameCategoryInDomain.includes(s));
      const recPool = [...sameCategoryInDomain, ...otherSameDomain];

      // Sort recommendations: trending first, then newest created
      const sortedRecs = [...recPool].sort((a, b) => {
        const aTrend = a.isTrending ? 1 : 0;
        const bTrend = b.isTrending ? 1 : 0;
        if (aTrend !== bTrend) {
          return bTrend - aTrend;
        }
        
        const aTime = a.createdAt ? new Date(a.createdAt).getTime() : 0;
        const bTime = b.createdAt ? new Date(b.createdAt).getTime() : 0;
        return bTime - aTime;
      });
      setRecommendations(sortedRecs.slice(0, 30));

      // 2. Row 2: Popular series (🔥 កំពុងពេញនិយមខ្លាំង) - strictly same domain, sorted by views/likes
      const sortedPopular = [...sameDomainSeries].sort((a, b) => {
        return getSeriesTotalViews(b) - getSeriesTotalViews(a) || (b.likes?.length || 0) - (a.likes?.length || 0);
      });
      setPopularRecommendations(sortedPopular.slice(0, 30));

      // 3. Row 3: Featured series - strictly same domain, sorted by episodes count / newest
      const sortedFeatured = [...sameDomainSeries].sort((a, b) => {
        return (b.episodes?.length || 0) - (a.episodes?.length || 0) || new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime();
      });
      setFeaturedRecommendations(sortedFeatured.slice(0, 30));
    };

    if (list.length > 0) {
      computeRecs(list);
    } else {
      // Fetch from API as a fallback
      fetch('/api/series')
        .then(res => {
          if (res.ok) return res.json();
          return null;
        })
        .then(data => {
          if (Array.isArray(data)) {
            computeRecs(data);
          }
        })
        .catch(err => console.warn('[VideoPlayer] Failed to fetch recommendations:', err));
    }
  }, [seriesList, series.id, series.category, series.domain, currentDomain]);

  const renderRecommendationsSection = (flat = false) => {
    return (
      <div className="space-y-6 sm:space-y-8">
        {/* Row 1: Recommendations (រឿងដែលសាកសមសម្រាប់អ្នក) */}
        {recommendations.length > 0 && (
          <RecommendedSeriesCarousel 
            title={recommendationTitles.rec}
            recommendations={recommendations}
            onSeriesSelect={onSeriesSelect}
            flat={flat}
            appTheme={appTheme}
            icon={<Sparkles className="w-4 h-4 text-[#c19a49] animate-pulse" />}
          />
        )}

        {/* Row 2: Popular series (🔥 កំពុងពេញនិយមខ្លាំង) */}
        {popularRecommendations.length > 0 && (
          <RecommendedSeriesCarousel 
            title={recommendationTitles.pop}
            recommendations={popularRecommendations}
            onSeriesSelect={onSeriesSelect}
            flat={flat}
            appTheme={appTheme}
            icon={<Flame className="w-4 h-4 text-orange-500 animate-pulse" />}
          />
        )}

        {/* Row 3: Featured selections (🌟 ភាពយន្តភាគជ្រើសរើសពិសេស) */}
        {featuredRecommendations.length > 0 && (
          <RecommendedSeriesCarousel 
            title={recommendationTitles.feat}
            recommendations={featuredRecommendations}
            onSeriesSelect={onSeriesSelect}
            flat={flat}
            appTheme={appTheme}
            icon={<Compass className="w-4 h-4 text-cyan-400 animate-spin" style={{ animationDuration: '6s' }} />}
          />
        )}
      </div>
    );
  };

  // New features: Likes, History, Bookmarks
  const [likesList, setLikesList] = useState<string[]>(Array.isArray(series?.likes) ? series.likes : []);
  const [localBookmarks, setLocalBookmarks] = useState<any[]>([]);
  const bookmarks = Array.isArray(propBookmarks) ? propBookmarks : (Array.isArray(localBookmarks) ? localBookmarks : []);
  const setBookmarks = propSetBookmarks !== undefined ? propSetBookmarks : setLocalBookmarks;
  const [watchHistory, setWatchHistory] = useState<any[]>([]);
  const [resumeTime, setResumeTime] = useState<number | null>(null);
  const [hasResumed, setHasResumed] = useState<boolean>(false);
  const [toastMessage, setToastMessage] = useState('');
  const [toastVisible, setToastVisible] = useState(false);

  // Sync state when series changes
  useEffect(() => {
    setLikesList(Array.isArray(series?.likes) ? series.likes : []);
    setShowFullDescAndroid(false);
    setEpSearchQuery('');
    setModalEpSearch('');
    setShowEpisodePickerModal(false);
    try {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (_) {}
  }, [series?.id]);

  // Sync player state when episode changes
  useEffect(() => {
    setCurrentTime(0);
    setIsBuffering(false);
    setIsPlaying(false);
    setHasResumed(false);
  }, [activeEpisode?.episodeNumber, series?.id]);

  // Ultra-Smooth Scrubbing / Seeking States (Prevents video freezing, hanging and audio desync)
  const [isScrubbing, setIsScrubbing] = useState(false);
  const [scrubTime, setScrubTime] = useState<number | null>(null);
  const [hoverPos, setHoverPos] = useState<number | null>(null);
  const [hoverTime, setHoverTime] = useState<number | null>(null);
  const wasPlayingBeforeSeekRef = useRef<boolean>(false);
  const isScrubbingRef = useRef<boolean>(false);
  const isSeekingRef = useRef<boolean>(false);
  const pendingSeekTimeRef = useRef<number | null>(null);
  const seekTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const lastScrubVideoUpdateRef = useRef<number>(0);

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setToastVisible(true);
    setTimeout(() => {
      setToastVisible(false);
    }, 4000);
  };

  // Keep likes synced when series prop changes
  useEffect(() => {
    setLikesList(series.likes || []);
  }, [series.likes, series.id]);

  // Security & Anti-recording states (Silent with zero text/alerts)
  const [isScreenProtected, setIsScreenProtected] = useState(false);

  // Android Detection & Mobile Layout Adjustment (Only affects Android, keeps iOS unchanged)
  const [showFullDescAndroid, setShowFullDescAndroid] = useState(false);

  // Anti-recording protection: Silently blocks recording tools without displaying any text
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // Block Screen Recording hotkeys (Windows Game Bar: Win + Alt + R, OBS/Recorder shortcuts: Ctrl/Cmd + Alt + R, GeForce Experience: Alt + Z / Alt + F9)
      const isRecordShortcut =
        ((e.metaKey || e.altKey || e.ctrlKey) && e.altKey && (e.key === 'r' || e.key === 'R')) ||
        (e.altKey && (e.key === 'z' || e.key === 'Z' || e.key === 'F9' || e.key === 'F10')) ||
        ((e.metaKey || e.ctrlKey) && e.shiftKey && (e.key === '5' || e.key === 'r' || e.key === 'R'));

      if (isRecordShortcut) {
        e.preventDefault();
        e.stopPropagation();
        setIsScreenProtected(true);
        if (videoRef.current && !videoRef.current.paused) {
          videoRef.current.pause();
        }
        setTimeout(() => setIsScreenProtected(false), 2000);
        return false;
      }

      // Block DevTools inspect shortcuts and Save Page/Video shortcuts (Ctrl/Cmd + S, Ctrl/Cmd + P, Ctrl/Cmd + U)
      if (
        e.key === 'F12' ||
        ((e.ctrlKey || e.metaKey) && e.shiftKey && (e.key === 'I' || e.key === 'i' || e.key === 'J' || e.key === 'j' || e.key === 'C' || e.key === 'c')) ||
        ((e.ctrlKey || e.metaKey) && (e.key === 'u' || e.key === 'U' || e.key === 's' || e.key === 'S' || e.key === 'p' || e.key === 'P'))
      ) {
        e.preventDefault();
        e.stopPropagation();
        return false;
      }
    };

    window.addEventListener('keydown', handleKeyDown, true);

    return () => {
      window.removeEventListener('keydown', handleKeyDown, true);
    };
  }, []);



  // Episode search/jump input state
  const [epSearchQuery, setEpSearchQuery] = useState('');

  const filteredEpisodes = useMemo(() => {
    if (!epSearchQuery.trim()) {
      return sortedEpisodesForSeason;
    }
    const query = epSearchQuery.trim().toLowerCase();
    
    // Convert Khmer digits to Arabic digits
    const arabicQuery = query.replace(/[០-៩]/g, (d) => String(d.charCodeAt(0) - 6016));
    
    return sortedEpisodesForSeason.filter((ep) => {
      const epNumStr = String(ep.episodeNumber);
      const epNumKhmer = toKhmerNum(ep.episodeNumber);
      const epTitle = (ep.title || '').toLowerCase();
      
      return (
        epNumStr.includes(arabicQuery) ||
        epNumKhmer.includes(query) ||
        epTitle.includes(query) ||
        query.includes(epNumStr) ||
        query.includes(epNumKhmer)
      );
    });
  }, [sortedEpisodesForSeason, epSearchQuery]);

  // Comments System States
  const [comments, setComments] = useState<any[]>([]);
  const [newCommentText, setNewCommentText] = useState('');
  const [isSubmittingComment, setIsSubmittingComment] = useState(false);
  const [isCommentsLoading, setIsCommentsLoading] = useState(false);

  // Fetch comments
  const fetchComments = async () => {
    if (!series.id || !activeEpisode) return;
    setIsCommentsLoading(true);
    try {
      const res = await fetch(`/api/comments?seriesId=${series.id}&episodeNumber=${activeEpisode.episodeNumber}`);
      if (res.ok) {
        const data = await res.json();
        setComments(Array.isArray(data) ? data : []);
      }
    } catch (e) {
      console.error('[Fetch Comments Error]', e);
    } finally {
      setIsCommentsLoading(false);
    }
  };

  useEffect(() => {
    fetchComments();
  }, [series.id, activeEpisode?.episodeNumber]);

  const handleAddComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCommentText.trim() || !activeEpisode) return;

    setIsSubmittingComment(true);
    try {
      const response = await fetch('/api/comments', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          seriesId: series.id,
          episodeNumber: activeEpisode.episodeNumber,
          userId: googleUser?.email || userId || 'Guest-' + Math.floor(1000 + Math.random() * 9000),
          userName: googleUser?.name || 'ភ្ញៀវ',
          userAvatar: googleUser?.picture || '',
          content: newCommentText
        })
      });

      if (response.ok) {
        const newComment = await response.json();
        setComments((prev) => [newComment, ...prev]);
        setNewCommentText('');
        showToast('ការបញ្ចេញមតិរបស់អ្នកត្រូវបានផ្ញើ!');
      } else {
        const err = await response.json();
        showToast(err.error || 'ការបញ្ចេញមតិបរាជ័យ');
      }
    } catch (e) {
      console.error('[Add Comment Error]', e);
      showToast('មានបញ្ហាក្នុងការផ្ញើការបញ្ចេញមតិ');
    } finally {
      setIsSubmittingComment(false);
    }
  };

  const handleDeleteComment = async (commentId: string) => {
    if (!confirm('តើអ្នកពិតជាចង់លុបការបញ្ចេញមតិនេះមែនទេ?')) return;

    try {
      const res = await fetch(`/api/comments/${commentId}`, {
        method: 'DELETE'
      });
      if (res.ok) {
        setComments((prev) => prev.filter((c) => c.id !== commentId));
        showToast('បានលុបការបញ្ចេញមតិរួចរាល់!');
      } else {
        showToast('ការលុបការបញ្ចេញមតិបរាជ័យ');
      }
    } catch (e) {
      console.error('[Delete Comment Error]', e);
      showToast('មានបញ្ហាក្នុងការលុបការបញ្ចេញមតិ');
    }
  };

  const isIOSDevice = typeof navigator !== 'undefined' && (/iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1));
  const isAndroidDevice = typeof navigator !== 'undefined' && /Android/i.test(navigator.userAgent);

  // Sync fullscreen change events & iOS/Android fullscreen states cleanly
  useEffect(() => {
    const handleFullscreenChange = () => {
      const isDocFs = !!(
        document.fullscreenElement ||
        (document as any).webkitFullscreenElement ||
        (document as any).mozFullScreenElement ||
        (document as any).msFullscreenElement
      );
      if (isDocFs) {
        setIsFullscreen(true);
        if (isAndroidDevice && typeof screen !== 'undefined' && (screen.orientation as any)?.lock) {
          (screen.orientation as any).lock('landscape').catch(() => {});
        }
      } else if (!isIOSDevice) {
        setIsFullscreen(false);
        setZoomMode('fit');
        if (typeof screen !== 'undefined' && (screen.orientation as any)?.unlock) {
          try {
            (screen.orientation as any).unlock();
          } catch (_) {}
        }
      }
      if (!isDocFs && videoRef.current) {
        const v = videoRef.current;
        setTimeout(() => {
          if (v && v.paused) {
            v.play().then(() => {
              setIsPlaying(true);
              setShowControls(false);
            }).catch(() => {});
          }
        }, 120);
      }
    };

    document.addEventListener('fullscreenchange', handleFullscreenChange);
    document.addEventListener('webkitfullscreenchange', handleFullscreenChange);
    document.addEventListener('mozfullscreenchange', handleFullscreenChange);
    document.addEventListener('MSFullscreenChange', handleFullscreenChange);

    return () => {
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
      document.removeEventListener('webkitfullscreenchange', handleFullscreenChange);
      document.removeEventListener('mozfullscreenchange', handleFullscreenChange);
      document.removeEventListener('MSFullscreenChange', handleFullscreenChange);
    };
  }, [isIOSDevice, isAndroidDevice]);

  // Handle native WebKit (Safari / iOS) player fullscreen events directly on the video element
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;

    const onBegin = () => {
      if (!isIOSDevice) {
        setIsFullscreen(true);
      }
    };

    const onEnd = () => {
      setIsFullscreen(false);
      setTimeout(() => {
        if (video && video.paused) {
          video.play().then(() => setIsPlaying(true)).catch(() => {});
        }
      }, 100);
    };

    video.addEventListener('webkitbeginfullscreen', onBegin);
    video.addEventListener('webkitendfullscreen', onEnd);

    return () => {
      video.removeEventListener('webkitbeginfullscreen', onBegin);
      video.removeEventListener('webkitendfullscreen', onEnd);
    };
  }, [activeEpisode, ytResolvedStream, activeServer]);

  // Automatic Device Orientation Tracking (Phone Landscape -> Auto Fullscreen, Portrait -> Auto Normal/Inline)
  const lastOrientationRef = useRef<'landscape' | 'portrait' | null>(null);

  useEffect(() => {
    if (!activeEpisode) return;

    const isMobileDevice = () => {
      if (typeof window === 'undefined') return false;
      return (
        /iPad|iPhone|iPod|Android/i.test(navigator.userAgent) ||
        (navigator.maxTouchPoints > 0 && Math.min(window.innerWidth, window.innerHeight) <= 1024)
      );
    };

    const detectOrientation = (): 'landscape' | 'portrait' => {
      if (typeof window === 'undefined') return 'portrait';
      
      // Secondary check: viewport ratio is the most reliable for "intent"
      const ratio = window.innerWidth / window.innerHeight;
      if (ratio > 1.2) return 'landscape';
      if (ratio < 0.8) return 'portrait';

      // 1. matchMedia (standard modern API)
      if (window.matchMedia) {
        if (window.matchMedia('(orientation: landscape)').matches) return 'landscape';
        if (window.matchMedia('(orientation: portrait)').matches) return 'portrait';
      }

      // 2. screen.orientation API
      if (typeof screen !== 'undefined' && screen.orientation) {
        const type = screen.orientation.type || '';
        if (type.includes('landscape')) return 'landscape';
        if (type.includes('portrait')) return 'portrait';
        const angle = screen.orientation.angle;
        if (angle === 90 || angle === 270 || angle === -90) return 'landscape';
        if (angle === 0 || angle === 180) return 'portrait';
      }

      // 3. window.orientation (iOS Safari legacy)
      if (typeof window.orientation !== 'undefined') {
        const o = Math.abs(Number(window.orientation));
        if (o === 90 || o === 270) return 'landscape';
        if (o === 0 || o === 180) return 'portrait';
      }

      // 4. Viewport dimensions fallback
      return window.innerWidth > window.innerHeight ? 'landscape' : 'portrait';
    };

    const handleOrientation = () => {
      if (!isMobileDevice()) return;
      const current = detectOrientation();
      lastOrientationRef.current = current;
    };

    // Initial check
    handleOrientation();

    let debounceTimer: any = null;
    const onResizeOrRotate = () => {
      handleOrientation();
    };

    const mql = typeof window !== 'undefined' && window.matchMedia ? window.matchMedia('(orientation: landscape)') : null;
    const mqlListener = (e: MediaQueryListEvent) => {
      if (!isMobileDevice()) return;
      if (e.matches) {
        lastOrientationRef.current = 'landscape';
      } else {
        lastOrientationRef.current = 'portrait';
      }
    };

    if (mql) {
      if (mql.addEventListener) {
        mql.addEventListener('change', mqlListener);
      } else if ((mql as any).addListener) {
        (mql as any).addListener(mqlListener);
      }
    }

    window.addEventListener('orientationchange', onResizeOrRotate);
    window.addEventListener('resize', onResizeOrRotate);
    if (typeof screen !== 'undefined' && screen.orientation) {
      screen.orientation.addEventListener('change', onResizeOrRotate);
    }

    return () => {
      if (debounceTimer) clearTimeout(debounceTimer);
      if (mql) {
        if (mql.removeEventListener) {
          mql.removeEventListener('change', mqlListener);
        } else if ((mql as any).removeListener) {
          (mql as any).removeListener(mqlListener);
        }
      }
      window.removeEventListener('orientationchange', onResizeOrRotate);
      window.removeEventListener('resize', onResizeOrRotate);
      if (typeof screen !== 'undefined' && screen.orientation) {
        screen.orientation.removeEventListener('change', onResizeOrRotate);
      }
    };
  }, [activeEpisode?.id, activeEpisode?.episodeNumber]);

  // Lock background body scroll when in fullscreen (Crucial for iOS web-fullscreen stability)
  useEffect(() => {
    if (isFullscreen) {
      const prevOverflow = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
      return () => {
        document.body.style.overflow = prevOverflow;
      };
    }
  }, [isFullscreen]);

  // Destroy Site Mode for iOS Fullscreen:
  // When entering fullscreen on iOS only, completely suppress / destroy background site chrome
  // (headers, footers, under-player details, floating modals) and lock the viewport to full screen edge-to-edge.
  const savedScrollPosRef = useRef<number>(0);

  useEffect(() => {
    // Only apply CSS viewport lock for mobile fallback fullscreen (NOT when browser is already in native Fullscreen top-layer on Android, which can collapse Chrome fullscreen!)
    const isMobile = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent) || 
                    (navigator.maxTouchPoints > 0 && Math.min(window.innerWidth, window.innerHeight) <= 1024);
    
    if (!isMobile) return;

    const isNativeDocFs = !!(
      document.fullscreenElement ||
      (document as any).webkitFullscreenElement ||
      (document as any).mozFullScreenElement ||
      (document as any).msFullscreenElement
    );

    if (isFullscreen && !isNativeDocFs) {
      savedScrollPosRef.current = window.scrollY || window.pageYOffset || 0;
      document.documentElement.classList.add('ios-destroy-site-mode');
      document.body.classList.add('ios-destroy-site-mode');

      // Scroll to top to collapse mobile browser bars
      window.scrollTo(0, 0);

      // Prevent elastic bouncing while in CSS fallback fullscreen
      const preventTouchMove = (e: TouchEvent) => {
        if (containerRef.current && containerRef.current.contains(e.target as Node)) {
          return;
        }
        if (e.cancelable) {
          e.preventDefault();
        }
      };

      window.addEventListener('touchmove', preventTouchMove, { passive: false });

      return () => {
        document.documentElement.classList.remove('ios-destroy-site-mode');
        document.body.classList.remove('ios-destroy-site-mode');
        window.removeEventListener('touchmove', preventTouchMove);
        if (savedScrollPosRef.current) {
          window.scrollTo(0, savedScrollPosRef.current);
        }
      };
    } else {
      document.documentElement.classList.remove('ios-destroy-site-mode');
      document.body.classList.remove('ios-destroy-site-mode');
    }
  }, [isFullscreen, isIOSDevice]);

  // Ensure Destroy Site Mode cleanup on component unmount
  useEffect(() => {
    return () => {
      document.documentElement.classList.remove('ios-destroy-site-mode');
      document.body.classList.remove('ios-destroy-site-mode');
    };
  }, []);

  // Hook for iOS Safari: Prevent native AVPlayerViewController takeover, enforce custom in-page cinema player
  useEffect(() => {
    const handleCinemaRequest = () => {
      setIsFullscreen(true);
      setShowControls(true);
    };
    window.addEventListener('request-cinema-fullscreen', handleCinemaRequest);

    const video = videoRef.current;
    if (!video) {
      return () => {
        window.removeEventListener('request-cinema-fullscreen', handleCinemaRequest);
      };
    }

    // When entering native iOS Safari fullscreen, update the fullscreen state to true
    const handleWebkitBegin = () => {
      setIsFullscreen(true);
    };

    // When exiting native iOS Safari fullscreen, update the fullscreen state to false and resume playing if paused
    const handleWebkitEnd = () => {
      setIsFullscreen(false);
      if (video) {
        setTimeout(() => {
          if (video.paused) {
            video.play().then(() => {
              setIsPlaying(true);
              setShowControls(false);
            }).catch(() => {});
          }
        }, 120);
      }
    };

    video.addEventListener('webkitbeginfullscreen', handleWebkitBegin);
    video.addEventListener('webkitendfullscreen', handleWebkitEnd);

    // Explicitly enforce playsinline DOM attributes
    try {
      video.setAttribute('playsinline', '');
      video.setAttribute('webkit-playsinline', '');
      video.setAttribute('x5-playsinline', 'true');
      video.removeAttribute('controls');
    } catch (_) {}

    return () => {
      window.removeEventListener('request-cinema-fullscreen', handleCinemaRequest);
      video.removeEventListener('webkitbeginfullscreen', handleWebkitBegin);
      video.removeEventListener('webkitendfullscreen', handleWebkitEnd);
    };
  }, [episodeKey]);

  // Controls auto-hide timeout handler (Hides after 3.5s of inactivity while playing)
  const resetControlsTimeout = useCallback(() => {
    if (controlsTimeoutRef.current) {
      clearTimeout(controlsTimeoutRef.current);
      controlsTimeoutRef.current = null;
    }
    if (isPlaying && !showQualityMenu) {
      controlsTimeoutRef.current = setTimeout(() => {
        setShowControls(false);
      }, 3500);
    }
  }, [isPlaying, showQualityMenu]);

  // Detect whether the device/interaction is mobile or touch-based
  const isTouchDevice = () => {
    if (typeof window === 'undefined') return false;
    return (
      ('ontouchstart' in window) ||
      (navigator.maxTouchPoints > 0) ||
      (window.matchMedia && window.matchMedia('(hover: none) and (pointer: coarse)').matches) ||
      /android|iphone|ipad|ipod|mobile|blackberry|iemobile|opera mini/i.test(navigator.userAgent || '')
    );
  };

  // Video screen click/tap handler:
  // - On Mobile (Touch): 1-Tap strictly toggles Controls visibility (Show <-> Hide). Video NEVER pauses or plays!
  // - On Computer (Mouse): Click screen toggles Play/Pause
  const handleScreenClick = (e?: React.MouseEvent | React.TouchEvent) => {
    if (e) e.stopPropagation();

    if (isTouchDevice()) {
      // Mobile: Toggle Controls (Show <-> Hide) without pausing/playing video
      setShowControls((prev) => {
        const nextState = !prev;
        if (controlsTimeoutRef.current) {
          clearTimeout(controlsTimeoutRef.current);
          controlsTimeoutRef.current = null;
        }
        if (nextState) {
          // If controls are opened, auto-hide after 3.5s if currently playing
          if (isPlaying && !showQualityMenu) {
            controlsTimeoutRef.current = setTimeout(() => {
              setShowControls(false);
            }, 3500);
          }
        } else {
          // If controls are hidden, close open menus
          setShowQualityMenu(false);
        }
        return nextState;
      });
    } else {
      // Desktop / Mouse: Click screen toggles Play/Pause
      togglePlay();
      setShowControls(true);
      resetControlsTimeout();
    }
  };

  const handleMouseMove = () => {
    setShowControls(true);
    resetControlsTimeout();
  };

  const handleMouseLeave = () => {
    if (isPlaying) {
      if (controlsTimeoutRef.current) {
        clearTimeout(controlsTimeoutRef.current);
        controlsTimeoutRef.current = null;
      }
      setShowControls(false);
    }
  };

  // Sync controls visibility on play/pause status change
  useEffect(() => {
    if (isPlaying) {
      resetControlsTimeout();
    } else {
      setShowControls(true);
      if (controlsTimeoutRef.current) {
        clearTimeout(controlsTimeoutRef.current);
        controlsTimeoutRef.current = null;
      }
    }
  }, [isPlaying, resetControlsTimeout]);

  // Clean up timer on unmount
  useEffect(() => {
    return () => {
      if (controlsTimeoutRef.current) {
        clearTimeout(controlsTimeoutRef.current);
        controlsTimeoutRef.current = null;
      }
      if (clickTimeoutRef.current) {
        clearTimeout(clickTimeoutRef.current);
        clickTimeoutRef.current = null;
      }
      if (touchTapTimeoutRef.current) {
        clearTimeout(touchTapTimeoutRef.current);
        touchTapTimeoutRef.current = null;
      }
    };
  }, []);

  // Mobile Touch Tap handler (1 tap toggles controls; quick 2-tap enters native Safari/mobile fullscreen directly)
  const handleTouchTap = (e: React.TouchEvent | React.MouseEvent) => {
    if (e) {
      if (typeof e.preventDefault === 'function') e.preventDefault();
      e.stopPropagation();
    }

    const now = Date.now();
    const lastTap = lastTouchTapTimeRef.current;
    const delta = now - lastTap;

    if (lastTap > 0 && delta < 280) {
      // Quick double tap detected on mobile (< 280ms)
      if (touchTapTimeoutRef.current) {
        clearTimeout(touchTapTimeoutRef.current);
        touchTapTimeoutRef.current = null;
      }
      lastTouchTapTimeRef.current = 0;
      triggerFullScreen();
    } else {
      lastTouchTapTimeRef.current = now;
      if (touchTapTimeoutRef.current) {
        clearTimeout(touchTapTimeoutRef.current);
      }
      touchTapTimeoutRef.current = setTimeout(() => {
        lastTouchTapTimeRef.current = 0;
        handleScreenClick();
      }, 160);
    }
  };

  // Desktop Mouse Click handler
  const handleMouseClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    handleScreenClick(e);
  };

  // Double-click to toggle fullscreen (Desktop / Mouse)
  const handleVideoDoubleClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    triggerFullScreen();
    setShowControls(true);
    resetControlsTimeout();
  };

  // Keyboard controls for computer/desktop immersion
  useEffect(() => {
    const handlePlayerKeyDown = (e: KeyboardEvent) => {
      const activeTag = (document.activeElement?.tagName || '').toLowerCase();
      if (activeTag === 'input' || activeTag === 'textarea' || activeTag === 'select') {
        return;
      }

      if (e.key === ' ' || e.key === 'k' || e.key === 'K') {
        e.preventDefault();
        togglePlay();
        resetControlsTimeout();
      } else if (e.key === 'f' || e.key === 'F') {
        e.preventDefault();
        triggerFullScreen();
        resetControlsTimeout();
      } else if (e.key === 'm' || e.key === 'M') {
        e.preventDefault();
        toggleMute();
        resetControlsTimeout();
      } else if (e.key === 'ArrowRight' || e.key === 'l' || e.key === 'L') {
        e.preventDefault();
        handleSkipForward();
        resetControlsTimeout();
      } else if (e.key === 'ArrowLeft' || e.key === 'j' || e.key === 'J') {
        e.preventDefault();
        handleSkipBackward();
        resetControlsTimeout();
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setVolume((prev) => {
          const next = Math.min(1, Math.round((prev + 0.1) * 10) / 10);
          setIsMuted(false);
          return next;
        });
        resetControlsTimeout();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setVolume((prev) => {
          const next = Math.max(0, Math.round((prev - 0.1) * 10) / 10);
          if (next === 0) setIsMuted(true);
          return next;
        });
        resetControlsTimeout();
      }
    };

    window.addEventListener('keydown', handlePlayerKeyDown);
    return () => {
      window.removeEventListener('keydown', handlePlayerKeyDown);
    };
  }, [isPlaying, isFullscreen, duration, volume, isMuted, resetControlsTimeout]);

  // Controller for mounting direct video stream
  useEffect(() => {
    if (isEpisodeLocked) {
      if (videoRef.current) {
        try {
          videoRef.current.pause();
          videoRef.current.removeAttribute('src');
          videoRef.current.load();
        } catch (_) {}
      }
      setIsPlaying(false);
      return;
    }

    const rawUrl = getPlayableStreamUrl(activeEpisode);
    const streamUrl = getDirectVideoUrl(rawUrl);
    const isEmbed = getEmbedUrl(rawUrl) !== null;

    if (isEmbed) {
      setIsPlaying(false);
      return;
    }

    if (!videoRef.current || !activeEpisode) return;

    // Reset media states for the new track with immediate episode duration
    const initialEpDuration = parseDurationString(activeEpisode?.duration);
    setIsPlaying(false);
    setCurrentTime(0);
    setDuration(initialEpDuration);
    setIsUsingFallback(false);

    if (streamUrl) {
      // Free previous HLS instance immediately
      if (hlsRef.current) {
        try {
          hlsRef.current.destroy();
        } catch (_) {}
        hlsRef.current = null;
      }

      const isHlsStream = streamUrl.toLowerCase().includes('.m3u8') || streamUrl.toLowerCase().includes('/hls/');

      // CHECK FOR NATIVE HLS SUPPORT (e.g. Safari, iOS)
      if (isHlsStream && videoRef.current.canPlayType('application/vnd.apple.mpegurl')) {
        videoRef.current.src = streamUrl;
        videoRef.current.preload = 'metadata';
        setIsPlaying(false);
        setIsBuffering(false);
        setShowControls(true);
      } 
      else if (isHlsStream && Hls.isSupported()) {
        const hls = new Hls({
          progressive: true,
          lowLatencyMode: true,
          startFragPrefetch: false,
          maxBufferLength: 15,
          maxMaxBufferLength: 30,
          maxBufferSize: 20 * 1024 * 1024,
          backBufferLength: 15,
          capLevelToPlayerSize: true,
          enableWorker: true,
          fragLoadingTimeOut: 10000,
          manifestLoadingTimeOut: 10000,
          fragLoadingMaxRetry: 3,
          startLevel: -1,
        });

        hlsRef.current = hls;
        hls.loadSource(streamUrl);
        hls.attachMedia(videoRef.current);

        setIsBuffering(false);

        hls.on(Hls.Events.MANIFEST_PARSED, () => {
          setIsBuffering(false);
          setShowControls(true);
        });

        hls.on(Hls.Events.ERROR, (event, data) => {
          if (data.fatal) {
            switch (data.type) {
              case Hls.ErrorTypes.NETWORK_ERROR:
                hls.startLoad();
                break;
              case Hls.ErrorTypes.MEDIA_ERROR:
                hls.recoverMediaError();
                break;
              default:
                hls.destroy();
                if (videoRef.current) {
                  videoRef.current.src = streamUrl;
                  videoRef.current.preload = 'metadata';
                  setIsPlaying(false);
                  setIsBuffering(false);
                  setShowControls(true);
                }
                break;
            }
          }
        });
      } else {
        // Regular video (MP4/WebM)
        videoRef.current.src = streamUrl;
        videoRef.current.preload = 'metadata';
        setIsPlaying(false);
        setIsBuffering(false);
        setShowControls(true);
      }
    }

    // Add native video listeners to track buffering reliably across all platforms
    const v = videoRef.current;
    const onWaiting = () => {
      if (v && !v.paused) {
        setIsBuffering(true);
      }
    };
    const onPlaying = () => {
      setIsPlaying(true);
      setIsBuffering(false);
    };
    const onCanPlay = () => {
      setIsBuffering(false);
      if (v && v.paused && isPlaying) {
        v.play().catch(() => {});
      }
    };
    const onLoadedData = () => {
      setIsBuffering(false);
      if (v && v.paused && isPlaying) {
        v.play().catch(() => {});
      }
    };
    const onSeeked = () => {
      setIsBuffering(false);
      if (!v) return;

      const target = pendingSeekTimeRef.current;
      if (target !== null) {
        // Only release seek lock if video currentTime has arrived near the seek target (within 0.8s)
        if (Math.abs(v.currentTime - target) <= 0.8) {
          isSeekingRef.current = false;
          pendingSeekTimeRef.current = null;
          if (!isScrubbingRef.current) {
            setCurrentTime(v.currentTime);
          }
        }
      } else {
        isSeekingRef.current = false;
        if (!isScrubbingRef.current) {
          setCurrentTime(v.currentTime);
        }
      }
    };
    const onTimeUpdateNative = () => setIsBuffering(false);

    if (v) {
      v.addEventListener('waiting', onWaiting);
      v.addEventListener('playing', onPlaying);
      v.addEventListener('canplay', onCanPlay);
      v.addEventListener('loadeddata', onLoadedData);
      v.addEventListener('seeked', onSeeked);
      v.addEventListener('timeupdate', onTimeUpdateNative);
    }

    // Return a cleanup function to clean up the video element and Hls instance when switching episodes or unmounting
    return () => {
      if (v) {
        v.removeEventListener('waiting', onWaiting);
        v.removeEventListener('playing', onPlaying);
        v.removeEventListener('canplay', onCanPlay);
        v.removeEventListener('loadeddata', onLoadedData);
        v.removeEventListener('seeked', onSeeked);
        v.removeEventListener('timeupdate', onTimeUpdateNative);
      }
      if (hlsRef.current) {
        try {
          hlsRef.current.destroy();
          hlsRef.current = null;
        } catch (_) {}
      }
    };
  }, [episodeKey, isEpisodeLocked]);

  // Hook for volume and mute adjustments ensuring native mobile & desktop synchronization
  useEffect(() => {
    if (videoRef.current) {
      videoRef.current.volume = isMuted ? 0 : volume;
      videoRef.current.muted = isMuted || volume === 0;
    }
  }, [volume, isMuted]);

  // Load watch history and bookmarks once when user/mount changes (Zero redundant network requests on episode switch!)
  useEffect(() => {
    if (!userId || typeof userId !== 'string' || !userId.trim()) {
      setWatchHistory([]);
      if (propBookmarks === undefined) {
        setBookmarks([]);
      }
      return;
    }

    // Load watch history once for caching
    fetch(`/api/watch-history?userId=${encodeURIComponent(userId)}`)
      .then(res => res.ok ? res.json() : [])
      .then(data => {
        if (Array.isArray(data)) {
          setWatchHistory(data);
        }
      })
      .catch(() => {});

    // Load bookmarks once (only if not passed as prop)
    if (propBookmarks === undefined) {
      fetch(`/api/bookmarks?userId=${encodeURIComponent(userId)}`)
        .then(res => res.ok ? res.json() : [])
        .then(data => {
          if (Array.isArray(data)) {
            setBookmarks(data);
          }
        })
        .catch(() => {});
    }
  }, [userId, propBookmarks]);

  // Find resume progress for the active episode ONLY on episode change (prevents re-seeking backward during playback)
  useEffect(() => {
    if (!activeEpisode) return;
    setResumeTime(null);
    setHasResumed(false);

    let foundResumeTime: number | null = null;

    // 1. Instant local storage resume check (zero delay)
    try {
      const localResume = localStorage.getItem(`wh_${userId || 'guest'}_${series.id}_${activeEpisode.episodeNumber}`);
      if (localResume) {
        const parsed = parseFloat(localResume);
        if (parsed > 2) {
          foundResumeTime = parsed;
        }
      }
    } catch (_) {}

    // 2. Check cached in-memory watch history if not found in local storage
    if (!foundResumeTime && Array.isArray(watchHistory)) {
      const item = watchHistory.find(h => h.seriesId === series.id && h.episodeNumber === activeEpisode.episodeNumber);
      if (item && item.currentTime > 2) {
        foundResumeTime = item.currentTime;
      }
    }

    if (foundResumeTime !== null) {
      setResumeTime(foundResumeTime);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [episodeKey]);

  // Automatically seek to previously watched timestamp when video is ready (Runs EXACTLY ONCE per episode)
  useEffect(() => {
    if (!videoRef.current || resumeTime === null || resumeTime <= 0 || hasResumed) return;

    const performSeek = () => {
      if (videoRef.current && resumeTime > 0 && !hasResumed) {
        try {
          videoRef.current.currentTime = resumeTime;
          setCurrentTime(resumeTime);
          setHasResumed(true);
        } catch (_) {}
      }
    };

    const v = videoRef.current;
    if (v.readyState >= 1) {
      performSeek();
    } else {
      v.addEventListener('loadedmetadata', performSeek, { once: true });
      v.addEventListener('canplay', performSeek, { once: true });
      return () => {
        v.removeEventListener('loadedmetadata', performSeek);
        v.removeEventListener('canplay', performSeek);
      };
    }
  }, [resumeTime, hasResumed]);

  // Periodic automatic progress saver (Saves watch history every 5 seconds of playing, optimistically updates cache)
  useEffect(() => {
    if (!userId || typeof userId !== 'string' || !userId.trim() || !activeEpisode || !isPlaying || currentTime < 2) return;

    const currentSec = Math.floor(currentTime);
    if (currentSec % 5 === 0 && currentSec !== lastSavedTimeRef.current) {
      lastSavedTimeRef.current = currentSec;

      // Save locally first for instantaneous offline resume
      try {
        localStorage.setItem(`wh_${userId}_${series.id}_${activeEpisode.episodeNumber}`, currentSec.toString());
      } catch (_) {}

      // Only send network save request every 15 seconds to save bandwidth & prevent video playback lag
      if (currentSec % 15 === 0) {
        const watchItem = {
          userId,
          seriesId: series.id,
          seriesTitle: series.title,
          coverUrl: series.coverUrl,
          episodeNumber: activeEpisode.episodeNumber,
          episodeTitle: activeEpisode.title,
          currentTime: currentSec,
          duration: formatTime(duration)
        };

        fetch('/api/watch-history', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(watchItem)
        })
        .then(res => {
          if (res.ok) {
            // Optimistically update watch history cache instantly
            setWatchHistory(prev => {
              const filtered = prev.filter(h => !(h.seriesId === series.id && h.episodeNumber === activeEpisode.episodeNumber));
              return [watchItem, ...filtered];
            });
          }
        })
        .catch(() => {});
      }
    }
  }, [currentTime, isPlaying, userId, episodeKey, series.id, series.title, series.coverUrl, duration]);

  // Player controls
  const togglePlay = () => {
    if (!activeEpisode) return;
    const rawUrl = getPlayableStreamUrl(activeEpisode);
    const isEmbed = !ytResolvedStream && getEmbedUrl(rawUrl) !== null;

    if (isEmbed) {
      if (isPlaying) {
        sendYtCommand('pauseVideo');
        setIsPlaying(false);
      } else {
        sendYtCommand('playVideo');
        setIsPlaying(true);
      }
      return;
    }

    if (!videoRef.current) return;
    if (videoRef.current.paused) {
      // Ensure audio is properly set according to user's mute state
      if (!isMuted && volume > 0) {
        videoRef.current.muted = false;
        videoRef.current.volume = volume;
      }
      const playPromise = videoRef.current.play();
      if (playPromise !== undefined) {
        playPromise.catch((err) => {
          console.warn('[Video Player] Direct play warning:', err);
        });
      }
    } else {
      videoRef.current.pause();
    }
  };

  // Fast Seek Indicator & Instant Seeking Logic
  const [seekIndicator, setSeekIndicator] = useState<{ type: 'backward' | 'forward'; seconds: number } | null>(null);
  const seekIndicatorTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  const triggerSeekIndicator = (type: 'backward' | 'forward', seconds: number = 10) => {
    if (seekIndicatorTimeoutRef.current) {
      clearTimeout(seekIndicatorTimeoutRef.current);
    }
    setSeekIndicator({ type, seconds });
    seekIndicatorTimeoutRef.current = setTimeout(() => {
      setSeekIndicator(null);
    }, 650);
  };

  // Preload next episode stream in background after 2s for zero-wait transition
  const nextEpisodeStreamUrl = useMemo(() => {
    if (!series || !series.episodes || !activeEpisode) return null;
    const currentEpNum = Number(activeEpisode.episodeNumber);
    const sorted = [...series.episodes].sort((a, b) => Number(a.episodeNumber) - Number(b.episodeNumber));
    const nextEp = sorted.find(e => Number(e.episodeNumber) === currentEpNum + 1);
    if (!nextEp) return null;
    const raw = getPlayableStreamUrl(nextEp);
    const direct = getDirectVideoUrl(raw);
    if (!direct || getEmbedUrl(raw) !== null) return null;
    return direct;
  }, [series, activeEpisode]);

  useEffect(() => {
    if (!nextEpisodeStreamUrl) return;
    const timer = setTimeout(() => {
      try {
        const existing = document.getElementById('next-ep-preload-link');
        if (existing) existing.remove();
        const link = document.createElement('link');
        link.id = 'next-ep-preload-link';
        link.rel = 'preload';
        link.as = 'fetch';
        link.href = nextEpisodeStreamUrl;
        link.crossOrigin = 'anonymous';
        document.head.appendChild(link);
      } catch (_) {}
    }, 2000);
    return () => clearTimeout(timer);
  }, [nextEpisodeStreamUrl]);

  // Ultra-Fast Zero-Latency Instant Seek Engine (Direct accurate seeking without keyframe snapback or old audio/video residual playback)
  const performInstantSeek = useCallback((targetTime: number) => {
    const v = videoRef.current;
    const vDur = v?.duration;
    const validVDur = (vDur && !isNaN(vDur) && isFinite(vDur) && vDur > 0) ? vDur : 0;
    const totalDur = validVDur || duration || (parseDurationString(activeEpisode?.duration) || 100);
    
    // Clamp target time allowing seeking right up to near the end
    const clampedTime = Math.max(0, Math.min(targetTime, totalDur > 1 ? totalDur - 0.1 : totalDur));

    // 1. Lock seeking state so intermediate timeupdate events don't pull UI back to 0 / previous time
    isSeekingRef.current = true;
    pendingSeekTimeRef.current = clampedTime;
    if (seekTimeoutRef.current) clearTimeout(seekTimeoutRef.current);
    seekTimeoutRef.current = setTimeout(() => {
      isSeekingRef.current = false;
      pendingSeekTimeRef.current = null;
    }, 1200);

    // 2. Instant optimistic state update for slider & timer UI (0ms response)
    setCurrentTime(clampedTime);
    setScrubTime(null);
    setIsScrubbing(false);
    isScrubbingRef.current = false;

    // 3. Direct Media Element Immediate Seek using fastSeek keyframe acceleration
    const rawUrl = activeEpisode ? getPlayableStreamUrl(activeEpisode) : '';
    const isEmbed = !ytResolvedStream && getEmbedUrl(rawUrl) !== null;
    if (isEmbed) {
      sendYtCommand('seekTo', [clampedTime, true]);
    } else if (v) {
      try {
        const wasPlaying = !v.paused || isPlaying;
        if ('fastSeek' in v && typeof (v as any).fastSeek === 'function') {
          try {
            (v as any).fastSeek(clampedTime);
          } catch (_) {
            v.currentTime = clampedTime;
          }
        } else {
          v.currentTime = clampedTime;
        }
        if (wasPlaying && v.paused) {
          v.play().catch(() => {});
        }
      } catch (_) {}
    }
  }, [duration, activeEpisode, isPlaying, ytResolvedStream, sendYtCommand]);

  const handleSkipBackward = (e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    const v = videoRef.current;
    const current = isSeekingRef.current && pendingSeekTimeRef.current !== null ? pendingSeekTimeRef.current : (v ? v.currentTime : currentTime);
    const targetTime = Math.max(0, current - 10);
    performInstantSeek(targetTime);
    triggerSeekIndicator('backward', 10);
  };

  const handleSkipForward = (e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    const v = videoRef.current;
    const vDur = v?.duration;
    const validVDur = (vDur && !isNaN(vDur) && isFinite(vDur) && vDur > 0) ? vDur : 0;
    const totalDur = validVDur || duration || (parseDurationString(activeEpisode?.duration) || 100);
    const current = isSeekingRef.current && pendingSeekTimeRef.current !== null ? pendingSeekTimeRef.current : (v ? v.currentTime : currentTime);
    const targetTime = Math.min(totalDur > 1 ? totalDur - 0.2 : totalDur, current + 10);
    performInstantSeek(targetTime);
    triggerSeekIndicator('forward', 10);
  };

  const handleTimeUpdate = () => {
    if (!videoRef.current) return;
    if (isScrubbingRef.current || isScrubbing) return;

    const vTime = videoRef.current.currentTime;

    // Prevent jumping back to old timestamp or intermediate time while seeking is completing
    if (isSeekingRef.current || pendingSeekTimeRef.current !== null) {
      const target = pendingSeekTimeRef.current;
      if (target !== null) {
        if (Math.abs(vTime - target) > 0.8) {
          // Still seeking to target! Maintain optimistic seek time in UI to prevent rubberbanding/flicker
          return;
        } else {
          // Reached target seek position safely!
          isSeekingRef.current = false;
          pendingSeekTimeRef.current = null;
        }
      } else {
        return;
      }
    }

    setCurrentTime(vTime);
  };

  const handleLoadedMetadata = () => {
    if (videoRef.current) {
      const v = videoRef.current;
      if (v.duration && !isNaN(v.duration) && isFinite(v.duration) && v.duration > 0) {
        setDuration(v.duration);

        // Auto-sync the real duration back to the server so it updates from default to the real duration
        const formatted = formatTime(v.duration);
        if (activeEpisode && activeEpisode.duration !== formatted && formatted !== '00:00') {
          fetch(`/api/series/${series.id}/episodes/${activeEpisode.episodeNumber}/auto-duration`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ duration: formatted })
          })
            .then(res => res.ok ? res.json() : null)
            .then(data => {
              if (data && data.success && data.updated) {
                console.log(`[Auto-Duration] Updated ep ${activeEpisode.episodeNumber} to ${formatted}`);
                activeEpisode.duration = formatted;
              }
            })
            .catch(err => console.warn('[Auto-Duration Error]', err));
        }
      }
    }
  };

  const handleTimelinePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    const rect = e.currentTarget.getBoundingClientRect();
    const pos = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const totalDur = duration > 0 ? duration : (parseDurationString(activeEpisode?.duration) || 100);
    const targetTime = Math.max(0, Math.min(pos * totalDur, totalDur > 1 ? totalDur - 0.1 : totalDur));

    isScrubbingRef.current = true;
    isSeekingRef.current = true;
    pendingSeekTimeRef.current = targetTime;
    setIsScrubbing(true);
    setScrubTime(targetTime);
    setCurrentTime(targetTime);

    const rawUrl = activeEpisode ? getPlayableStreamUrl(activeEpisode) : '';
    const isEmbed = !ytResolvedStream && getEmbedUrl(rawUrl) !== null;

    if (isEmbed) {
      wasPlayingBeforeSeekRef.current = isPlaying;
      sendYtCommand('seekTo', [targetTime, true]);
    } else if (videoRef.current) {
      wasPlayingBeforeSeekRef.current = !videoRef.current.paused;
      // Halt old audio/video immediately to prevent any playback of the old spot
      videoRef.current.pause();
      try {
        videoRef.current.currentTime = targetTime;
      } catch (_) {}
    }

    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch (_) {}
  };

  const handleTimelinePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const pos = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const totalDur = duration > 0 ? duration : (parseDurationString(activeEpisode?.duration) || 100);
    const targetTime = Math.max(0, Math.min(pos * totalDur, totalDur > 1 ? totalDur - 0.1 : totalDur));

    setHoverPos(pos * 100);
    setHoverTime(targetTime);

    if (isScrubbingRef.current || isScrubbing) {
      setScrubTime(targetTime);
      setCurrentTime(targetTime);
      pendingSeekTimeRef.current = targetTime;

      // Throttle live video seek during drag (every 250ms to prevent video decoder & browser tab freeze)
      const now = Date.now();
      if (now - lastScrubVideoUpdateRef.current > 250) {
        lastScrubVideoUpdateRef.current = now;
        const rawUrl = activeEpisode ? getPlayableStreamUrl(activeEpisode) : '';
        const isEmbed = !ytResolvedStream && getEmbedUrl(rawUrl) !== null;
        if (isEmbed) {
          sendYtCommand('seekTo', [targetTime, true]);
        } else if (videoRef.current) {
          try {
            videoRef.current.currentTime = targetTime;
          } catch (_) {}
        }
      }
    }
  };

  const handleTimelinePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch (_) {}

    const rect = e.currentTarget.getBoundingClientRect();
    const pos = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const totalDur = duration > 0 ? duration : (parseDurationString(activeEpisode?.duration) || 100);
    const targetTime = scrubTime !== null ? scrubTime : Math.max(0, Math.min(pos * totalDur, totalDur > 1 ? totalDur - 0.1 : totalDur));

    isScrubbingRef.current = false;
    setIsScrubbing(false);
    setScrubTime(null);
    setHoverPos(null);
    setHoverTime(null);

    // Lock seeking so no momentary bounce back happens
    isSeekingRef.current = true;
    pendingSeekTimeRef.current = targetTime;
    setCurrentTime(targetTime);

    if (seekTimeoutRef.current) clearTimeout(seekTimeoutRef.current);
    seekTimeoutRef.current = setTimeout(() => {
      isSeekingRef.current = false;
      pendingSeekTimeRef.current = null;
    }, 1200);

    const rawUrl = activeEpisode ? getPlayableStreamUrl(activeEpisode) : '';
    const isEmbed = !ytResolvedStream && getEmbedUrl(rawUrl) !== null;

    if (isEmbed) {
      sendYtCommand('seekTo', [targetTime, true]);
      if (wasPlayingBeforeSeekRef.current) {
        sendYtCommand('playVideo');
        setIsPlaying(true);
      }
    } else if (videoRef.current) {
      try {
        videoRef.current.currentTime = targetTime;
        if (wasPlayingBeforeSeekRef.current) {
          videoRef.current.play().then(() => setIsPlaying(true)).catch(() => {});
        }
      } catch (_) {}
    }
  };

  const handleTimelineMouseLeave = useCallback(() => {
    if (!isScrubbing) {
      setHoverPos(null);
      setHoverTime(null);
    }
  }, [isScrubbing]);

  const handleVolumeChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = parseFloat(e.target.value);
    setVolume(val);
    const rawUrl = activeEpisode ? getPlayableStreamUrl(activeEpisode) : '';
    const isEmbed = !ytResolvedStream && getEmbedUrl(rawUrl) !== null;

    if (val > 0) {
      setIsMuted(false);
      if (isEmbed) {
        sendYtCommand('unMute');
        sendYtCommand('setVolume', [Math.round(val * 100)]);
      }
      if (videoRef.current) {
        videoRef.current.muted = false;
        videoRef.current.volume = val;
      }
    } else {
      setIsMuted(true);
      if (isEmbed) {
        sendYtCommand('mute');
        sendYtCommand('setVolume', [0]);
      }
      if (videoRef.current) {
        videoRef.current.muted = true;
        videoRef.current.volume = 0;
      }
    }
  };

  const toggleMute = () => {
    const nextMuted = !isMuted;
    setIsMuted(nextMuted);
    const rawUrl = activeEpisode ? getPlayableStreamUrl(activeEpisode) : '';
    const isEmbed = !ytResolvedStream && getEmbedUrl(rawUrl) !== null;

    if (isEmbed) {
      if (nextMuted) {
        sendYtCommand('mute');
      } else {
        sendYtCommand('unMute');
        const nextVol = volume > 0 ? volume : 1;
        sendYtCommand('setVolume', [Math.round(nextVol * 100)]);
      }
    }

    if (videoRef.current) {
      videoRef.current.muted = nextMuted;
      if (!nextMuted) {
        const nextVol = volume > 0 ? volume : 1;
        videoRef.current.volume = nextVol;
        setVolume(nextVol);
      }
    }
  };

  const triggerFullScreen = () => {
    const docFsEl =
      document.fullscreenElement ||
      (document as any).webkitFullscreenElement ||
      (document as any).mozFullScreenElement ||
      (document as any).msFullscreenElement;

    const unlockMobileOrientation = () => {
      if (typeof screen !== 'undefined' && (screen.orientation as any)?.unlock) {
        try {
          (screen.orientation as any).unlock();
        } catch (_) {}
      }
    };

    const lockLandscapeOnMobile = () => {
      const isMobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
      if (isMobile && typeof screen !== 'undefined' && (screen.orientation as any)?.lock) {
        (screen.orientation as any).lock('landscape').catch(() => {});
      }
    };

    // 1. TOGGLE EXIT: If already in fullscreen (native OR CSS fallback), exit cleanly
    if (isFullscreen || docFsEl) {
      if (docFsEl) {
        try {
          if (typeof document.exitFullscreen === 'function') {
            document.exitFullscreen().catch(() => {});
          } else if (typeof (document as any).webkitExitFullscreen === 'function') {
            (document as any).webkitExitFullscreen();
          } else if (typeof (document as any).mozCancelFullScreen === 'function') {
            (document as any).mozCancelFullScreen();
          } else if (typeof (document as any).msExitFullscreen === 'function') {
            (document as any).msExitFullscreen();
          }
        } catch (_) {}
      }
      unlockMobileOrientation();
      setZoomMode('fit');
      setIsFullscreen(false);
      setShowControls(true);
      resetControlsTimeout();
      return;
    }

    // 2. ENTER FULLSCREEN
    setZoomMode('fit');
    const container = containerRef.current;
    const video = videoRef.current;
    const iframe = iframeRef.current;

    const enterCssFallbackFullscreen = () => {
      setIsFullscreen(true);
      setShowControls(true);
      resetControlsTimeout();
      lockLandscapeOnMobile();
    };

    const tryNativeElementFullscreen = (el: HTMLElement | null): Promise<boolean> => {
      if (!el) return Promise.resolve(false);
      try {
        const reqFn =
          el.requestFullscreen ||
          (el as any).webkitRequestFullscreen ||
          (el as any).mozRequestFullScreen ||
          (el as any).msRequestFullscreen;
        if (typeof reqFn !== 'function') return Promise.resolve(false);
        const result = reqFn.call(el);
        if (result && typeof result.then === 'function') {
          return result
            .then(() => {
              setIsFullscreen(true);
              setShowControls(true);
              resetControlsTimeout();
              lockLandscapeOnMobile();
              return true;
            })
            .catch(() => false);
        }
        setIsFullscreen(true);
        setShowControls(true);
        resetControlsTimeout();
        lockLandscapeOnMobile();
        return Promise.resolve(true);
      } catch (_) {
        return Promise.resolve(false);
      }
    };

    // iOS Safari native <video> player fullscreen
    if (isIOSDevice && video) {
      if (video.paused) {
        try { video.play().catch(() => {}); } catch (_) {}
      }
      if (typeof (video as any).webkitSetPresentationMode === 'function') {
        try {
          (video as any).webkitSetPresentationMode('fullscreen');
          setShowControls(true);
          resetControlsTimeout();
          return;
        } catch (e) {
          console.warn('webkitSetPresentationMode error:', e);
        }
      }
      if (typeof (video as any).webkitEnterFullscreen === 'function') {
        try {
          (video as any).webkitEnterFullscreen();
          setShowControls(true);
          resetControlsTimeout();
          return;
        } catch (e) {
          console.warn('webkitEnterFullscreen error:', e);
        }
      }
    }

    // Android & Desktop: Prefer container (#main-cinema-container) native fullscreen first
    // so custom controls, exit button, subtitles, and BOTH <video> & <iframe> work seamlessly,
    // with automatic fallback to video/iframe native fullscreen and finally CSS cinema fullscreen.
    if (video && video.paused) {
      try { video.play().catch(() => {}); } catch (_) {}
    }

    tryNativeElementFullscreen(container).then((ok) => {
      if (ok) return;
      const secondaryEl = (video || iframe) as HTMLElement | null;
      return tryNativeElementFullscreen(secondaryEl).then((ok2) => {
        if (!ok2) {
          enterCssFallbackFullscreen();
        }
      });
    });
  };

  // Smooth quality settings switcher matching native stream capabilities with toast confirmation
  const changeQuality = (newQualityKey: string) => {
    if (newQualityKey === quality) {
      setShowQualityMenu(false);
      return;
    }
    
    setIsBuffering(true);
    setBufferProgress(30);
    
    const savedTime = videoRef.current ? videoRef.current.currentTime : currentTime;
    const wasPlaying = isPlaying;
    
    setTimeout(() => setBufferProgress(75), 90);
    
    setTimeout(() => {
      setQuality(newQualityKey);
      setIsBuffering(false);
      setShowQualityMenu(false);
      
      if (videoRef.current) {
        videoRef.current.currentTime = savedTime;
        if (wasPlaying) {
          videoRef.current.play()
            .then(() => setIsPlaying(true))
            .catch(() => setIsPlaying(false));
        }
      }
    }, 200);
  };

  const handleVideoError = () => {
    const video = videoRef.current;
    if (!video) return;

    console.warn('[Video Player Notice] Error loading video stream. Retrying fallback...');
    setIsBuffering(false);

    if (!isUsingFallback) {
      setIsUsingFallback(true);
      const rawUrl = getPlayableStreamUrl(activeEpisode, activeServer);
      const directUrl = getDirectVideoUrl(rawUrl);
      if (directUrl && video.src !== directUrl) {
        video.src = directUrl;
        video.load();
        return;
      }
    }

    // Automatic failover to alternate server (Server 1 <-> Server 2) if current stream is blocked or down
    if (activeServer === 'khmer' && hasServer2) {
      console.log('[Failover] Auto-switching to Server 2 backup stream');
      setActiveServer('english');
      setIsUsingFallback(false);
    } else if (activeServer === 'english' && hasServer1) {
      console.log('[Failover] Auto-switching to Server 1 backup stream');
      setActiveServer('khmer');
      setIsUsingFallback(false);
    }
  };

  const handleLike = async () => {
    if (!userId) {
      showToast('⚠️ សូមចូលគណនីរបស់អ្នកដើម្បីចុចបេះដូង!');
      return;
    }

    // Optimistic update
    const isLiked = likesList.includes(userId);
    const updatedLikes = isLiked 
      ? likesList.filter(id => id !== userId)
      : [...likesList, userId];

    setLikesList(updatedLikes);

    try {
      const res = await fetch(`/api/series/${series.id}/like`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId })
      });
      const data = await res.json();
      if (data.success && Array.isArray(data.likes)) {
        setLikesList(data.likes);
      }
    } catch (err) {
      console.error('[Like toggle error]', err);
    }
  };

  const handleBookmarkToggle = async () => {
    if (!userId) {
      showToast('⚠️ សូមចូលគណនីរបស់អ្នកដើម្បីរក្សាទុកវីដេអូ!');
      return;
    }
    if (!activeEpisode) return;

    const isBookmarked = Array.isArray(bookmarks) ? bookmarks.some(
      b => b && b.seriesId === series.id && b.episodeNumber === activeEpisode.episodeNumber
    ) : false;

    if (isBookmarked) {
      // Remove bookmark
      setBookmarks(prev => {
        const prevList = Array.isArray(prev) ? prev : [];
        const next = prevList.filter(
          b => !(b && b.seriesId === series.id && b.episodeNumber === activeEpisode.episodeNumber)
        );
        try { localStorage.setItem('app_bookmarks_cache', JSON.stringify(next)); } catch (_) {}
        return next;
      });
      showToast('❌ បានលុបចេញពីបញ្ជីរក្សាទុកសម្រាប់មើលពេលក្រោយ');

      fetch(`/api/bookmarks?userId=${encodeURIComponent(userId)}&seriesId=${encodeURIComponent(series.id)}&episodeNumber=${activeEpisode.episodeNumber}`, {
        method: 'DELETE'
      }).catch(() => {});
    } else {
      // Add bookmark
      const bookmarkItem = {
        userId,
        seriesId: series.id,
        seriesTitle: series.title,
        coverUrl: series.coverUrl,
        episodeNumber: activeEpisode.episodeNumber,
        episodeTitle: activeEpisode.title,
        currentTime,
        duration: formatTime(duration)
      };

      setBookmarks(prev => {
        const prevList = Array.isArray(prev) ? prev : [];
        const next = [bookmarkItem, ...prevList];
        try { localStorage.setItem('app_bookmarks_cache', JSON.stringify(next)); } catch (_) {}
        return next;
      });
      showToast('⭐ បានរក្សាទុកសម្រាប់មើលពេលក្រោយដោយជោគជ័យ!');

      fetch('/api/bookmarks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(bookmarkItem)
      }).catch(() => {});
    }
  };

  const currentDuration = duration > 0 ? duration : (parseDurationString(activeEpisode?.duration) || 100);
  const currentSeekValue = isScrubbing && scrubTime !== null ? scrubTime : currentTime;
  const seekPercent = currentDuration > 0 ? (currentSeekValue / currentDuration) * 100 : 0;
  const currentVolValue = isMuted ? 0 : volume;
  const volPercent = currentVolValue * 100;

  const bgPosterUrl = getCachedOrInitialImageSrc(series?.coverUrl || activeEpisode?.thumbnailUrl || '');

  return (
    <div className={`w-full flex flex-col bg-transparent ${appTheme === 'light' ? 'text-zinc-900' : 'text-white'} transition-all duration-300 relative ${isFullscreen ? 'overflow-visible z-[2147483647]' : 'overflow-hidden'}`}>
      
      {/* Dynamic Series Poster Background (សាវតារូបភាព Poster តាមរឿងនីមួយៗ) */}
      {bgPosterUrl && activeEpisode && !getPlayableStreamUrl(activeEpisode, activeServer).toLowerCase().includes('youtube.com') && !getPlayableStreamUrl(activeEpisode, activeServer).toLowerCase().includes('youtu.be') && (
        <div className="absolute inset-x-0 top-0 h-[800px] md:h-[1100px] pointer-events-none overflow-hidden select-none z-0">
          <div 
            className="absolute inset-0 bg-cover bg-center bg-no-repeat scale-100 transform-gpu transition-all duration-700"
            style={{
              backgroundImage: `url("${bgPosterUrl}")`,
              opacity: appTheme === 'light' ? 0.75 : 0.88
            }}
          />
          {/* Subtle Contrast Vignette Gradient Overlay that fades completely to solid theme colors at the bottom to prevent any background leaks */}
          <div className={`absolute inset-0 transition-colors duration-300 ${
            appTheme === 'light'
              ? 'bg-gradient-to-b from-slate-50/10 via-slate-50/50 to-slate-50'
              : appTheme === 'cosmic'
                ? 'bg-gradient-to-b from-[#05060f]/10 via-[#05060f]/60 to-[#05060f]'
                : 'bg-gradient-to-b from-black/10 via-black/60 to-black'
          }`} />
        </div>
      )}
      
      {/* Custom Styles for Contextual Breathing Pulsing Glowing Borders */}
      <style>{`
        @keyframes glow-pulse-amber {
          0%, 100% { box-shadow: 0 0 6px rgba(245, 158, 11, 0.2), inset 0 0 3px rgba(245, 158, 11, 0.1); border-color: rgba(245, 158, 11, 0.25); }
          50% { box-shadow: 0 0 16px rgba(245, 158, 11, 0.5), inset 0 0 6px rgba(245, 158, 11, 0.25); border-color: rgba(245, 158, 11, 0.65); }
        }
        @keyframes glow-pulse-purple {
          0%, 100% { box-shadow: 0 0 6px rgba(168, 85, 247, 0.2), inset 0 0 3px rgba(168, 85, 247, 0.1); border-color: rgba(168, 85, 247, 0.25); }
          50% { box-shadow: 0 0 16px rgba(168, 85, 247, 0.5), inset 0 0 6px rgba(168, 85, 247, 0.25); border-color: rgba(168, 85, 247, 0.65); }
        }
        @keyframes glow-pulse-cyan {
          0%, 100% { box-shadow: 0 0 6px rgba(6, 182, 212, 0.2), inset 0 0 3px rgba(6, 182, 212, 0.1); border-color: rgba(6, 182, 212, 0.25); }
          50% { box-shadow: 0 0 16px rgba(6, 182, 212, 0.5), inset 0 0 6px rgba(6, 182, 212, 0.25); border-color: rgba(6, 182, 212, 0.65); }
        }
        @keyframes glow-pulse-emerald {
          0%, 100% { box-shadow: 0 0 6px rgba(16, 185, 129, 0.2), inset 0 0 3px rgba(16, 185, 129, 0.1); border-color: rgba(16, 185, 129, 0.25); }
          50% { box-shadow: 0 0 16px rgba(16, 185, 129, 0.5), inset 0 0 6px rgba(16, 185, 129, 0.25); border-color: rgba(16, 185, 129, 0.65); }
        }
        @keyframes active-ep-pulse {
          0%, 100% { transform: scale(1.02); box-shadow: 0 0 10px rgba(251, 191, 36, 0.4), 0 0 2px rgba(251, 191, 36, 0.2); }
          50% { transform: scale(1.05); box-shadow: 0 0 18px rgba(251, 191, 36, 0.8), 0 0 5px rgba(251, 191, 36, 0.5); }
        }
        .section-glow-amber {
          animation: glow-pulse-amber 3s infinite ease-in-out;
        }
        .section-glow-purple {
          animation: glow-pulse-purple 3.5s infinite ease-in-out;
        }
        .section-glow-cyan {
          animation: glow-pulse-cyan 4s infinite ease-in-out;
        }
        .section-glow-emerald {
          animation: glow-pulse-emerald 3.8s infinite ease-in-out;
        }
        .active-episode-glow {
          animation: active-ep-pulse 2.2s infinite ease-in-out;
        }
      `}</style>

      {/* Custom Toast Alert Notification Overlay */}
      {toastVisible && (
        <div className="fixed bottom-6 right-6 z-50 flex items-center gap-2.5 px-4.5 py-3 bg-zinc-900/95 border border-zinc-800 text-white rounded-xl shadow-2xl animate-fade-in ring-1 ring-zinc-700/30">
          <div className="w-2 h-2 rounded-full bg-emerald-500 animate-ping"></div>
          <span className="text-xs font-black font-sans tracking-wide">{toastMessage}</span>
        </div>
      )}
      
      {/* Back Button and Navigation Header */}
      <div className={`w-full ${
        appTheme === 'light'
          ? 'bg-white/95 sm:bg-white/80 border-b border-zinc-200 text-zinc-900 shadow-sm'
          : 'bg-black/95 sm:bg-black/40 border-b border-white/10 text-white'
      } backdrop-blur-md sticky top-0 z-30 player-breadcrumb-bar ${
        isFullscreen ? 'hidden' : ''
      }`}>
        <div className="max-w-7xl mx-auto px-2 sm:px-6 py-2 sm:py-2.5 flex flex-row items-center justify-between gap-2">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            <button
              onClick={onBack}
              className={`py-1.5 px-2.5 sm:px-3 sm:py-1.5 rounded-xl border ${
                appTheme === 'light'
                  ? 'bg-zinc-100 hover:bg-zinc-200 border-zinc-300 text-zinc-900 hover:text-black shadow-xs'
                  : 'bg-zinc-900/90 hover:bg-zinc-800 border-zinc-800 text-zinc-100 hover:text-white shadow-xs'
              } transition-all flex items-center gap-1 text-xs sm:text-sm font-sans font-black cursor-pointer shrink-0 active:scale-95`}
              title="ត្រឡប់ក្រោយ (Back)"
            >
              <ChevronLeft className="w-5 h-5 sm:w-6 sm:h-6 stroke-[2.8] -ml-0.5 text-amber-500" />
              <span>ត្រឡប់ក្រោយ</span>
            </button>

            <div className={`flex items-center gap-1 sm:gap-1.5 ${appTheme === 'light' ? 'text-zinc-600' : 'text-zinc-400'} text-[11px] sm:text-xs truncate`}>
              <Compass className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
              <span className="truncate max-w-[80px] sm:max-w-none">{series.category || 'រឿងភាគ'}</span>
              <ChevronRight className={`w-3 h-3 ${appTheme === 'light' ? 'text-zinc-400' : 'text-zinc-600'} shrink-0`} />
              <span className={`font-bold truncate max-w-[120px] sm:max-w-xs ${appTheme === 'light' ? 'text-zinc-900' : 'text-white'}`}>{series.title}</span>
              {activeEpisode && (
                <>
                  <ChevronRight className={`w-3 h-3 ${appTheme === 'light' ? 'text-zinc-400' : 'text-zinc-600'} shrink-0`} />
                  <span className="text-cyan-400 font-black font-sans shrink-0">ភាគទី {toKhmerNum(activeEpisode?.episodeNumber)}</span>
                </>
              )}
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {onDeleteSeries && (
              <button
                id={`player-delete-series-${series.id}`}
                onClick={() => {
                  onDeleteSeries(series.id);
                }}
                className="bg-zinc-800/80 hover:bg-zinc-700 border border-zinc-700 text-zinc-300 hover:text-white px-2.5 py-1 sm:px-3 sm:py-1.5 rounded-lg text-[10px] sm:text-xs font-bold font-sans flex items-center gap-1 transition-all cursor-pointer whitespace-nowrap"
                title="លុបរឿងភាគនេះចោល"
              >
                <Trash2 className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
                <span className="hidden sm:inline">លុបរឿងភាគ</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* WeTV Desktop Top Hero Section (Video Player + Right-Side Playlist Sidebar Side-by-Side) */}
      <div className={`w-full max-w-[1720px] mx-auto px-0 sm:px-4 lg:px-6 pt-0 sm:pt-2 pb-1 sm:pb-3 relative player-hero-section ${isFullscreen ? 'z-[2147483647]' : 'z-10'}`}>
        <div className={`grid grid-cols-1 ${desktopEpisodeLayout === 'none' ? 'w-full max-w-6xl mx-auto' : 'lg:grid-cols-[1fr_360px] xl:grid-cols-[1fr_400px]'} gap-3 lg:gap-5 items-start w-full`}>
          
          {/* Left Column: Video Player Viewport */}
          <div className="w-full min-w-full">
            <div 
              ref={containerRef}
              id="main-cinema-container"
              onMouseMove={handleMouseMove}
              onMouseLeave={handleMouseLeave}
              onClick={handleScreenClick}
              onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); return false; }}
              onDragStart={(e) => { e.preventDefault(); return false; }}
              className={`relative z-10 w-full min-w-full bg-black shadow-2xl group transition-all duration-300 secure-media-container select-none ${
                !showControls && isPlaying ? 'cursor-none' : 'cursor-default'
              } ${
                isFullscreen 
                  ? 'cinema-fullscreen-active fixed inset-0 !top-0 !left-0 !right-0 !bottom-0 !w-full !h-full z-[2147483647] rounded-none !max-w-none !m-0 !p-0 bg-black overflow-hidden ios-destroy-site-cinema'
                  : isTheaterMode
                    ? 'w-full !max-w-none overflow-hidden aspect-video !rounded-none !border-none z-40'
                    : `w-full min-w-full aspect-video overflow-hidden sm:rounded-t-2xl sm:border-t sm:border-x sm:border-white/20`
              }`}
            >
        {effectiveEpisode ? (
              (() => {
                const rawUrl = getPlayableStreamUrl(effectiveEpisode, effectiveActiveServer);
                const effectiveRawUrl = ytResolvedStream || rawUrl;
                const streamUrl = getDirectVideoUrl(effectiveRawUrl);
                const embedUrl = ytResolvedStream ? null : getEmbedUrl(rawUrl);

                if (isEpisodeLocked || !rawUrl) {
                  const isLoggedIn = !!googleUser;

                  if (!isEpisodeLocked && !rawUrl) {
                    if (effectiveActiveServer === 'english') {
                      return (
                        <div className="absolute inset-0 flex flex-col items-center justify-center text-center p-6 bg-gradient-to-b from-black via-zinc-950 to-black z-20">
                          <div className="w-12 h-12 rounded-2xl bg-cyan-500/10 border border-cyan-500/30 flex items-center justify-center text-2xl mb-3 animate-bounce">
                            🖥️
                          </div>
                          <h3 className="text-sm sm:text-base font-extrabold text-white font-sans mb-1">
                            ភាគទី {toKhmerNum(effectiveEpisode.episodeNumber)} មិនទាន់មាន Server 2 នៅឡើយទេ
                          </h3>
                          <p className="text-xs text-zinc-400 font-sans max-w-sm mb-4">
                            {hasServer1 ? 'បច្ចុប្បន្នភាគនេះមានតែ Server 1 មួយប៉ុណ្ណោះ។ សូមចុចប៊ូតុងខាងក្រោមដើម្បីទស្សនាតាម Server 1!' : 'តំណភ្ជាប់វីដេអូសម្រាប់ Server 2 មិនទាន់ត្រូវបានបញ្ចូលនៅឡើយទេ។'}
                          </p>
                          {hasServer1 && (
                            <button
                              type="button"
                              onClick={() => setActiveServer('khmer')}
                              className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-zinc-950 font-black text-xs font-sans transition-all shadow-lg shadow-amber-500/20 active:scale-95 cursor-pointer flex items-center gap-2"
                            >
                              <span>ផ្លាស់ប្ដូរទៅ Server 1 ➔</span>
                            </button>
                          )}
                        </div>
                      );
                    }

                    return (
                      <div className="absolute inset-0 flex flex-col items-center justify-center text-center p-6 bg-black z-20">
                  {effectiveEpisode ? (
                    <div className="flex flex-col items-center gap-2.5 text-zinc-400">
                      <Film className="w-9 h-9 text-[#c19a49] animate-pulse" />
                      <p className="text-xs sm:text-sm font-medium text-zinc-300">
                        ភាគទី {toKhmerNum(effectiveEpisode.episodeNumber)} មិនទាន់មានវីដេអូនៅឡើយទេ
                      </p>
                    </div>
                  ) : (
                    <div className="flex flex-col items-center gap-2.5 text-zinc-400">
                      <Film className="w-9 h-9 text-[#c19a49]" />
                      <p className="text-xs sm:text-sm font-medium text-zinc-300">
                        មិនទាន់មានភាគនៅឡើយទេ (No episodes available)
                      </p>
                    </div>
                  )}
                      </div>
                    );
                  }

                  return (
                    <div className="absolute inset-0 flex flex-col items-center justify-center text-center p-2 sm:p-6 bg-gradient-to-b from-black/60 via-zinc-950/65 to-black/70 backdrop-blur-md z-20 overflow-y-auto">
                      <div className="max-w-[320px] xs:max-w-xs sm:max-w-md w-full bg-zinc-900/95 border border-[#c19a49]/40 shadow-[0_0_30px_rgba(193,154,73,0.25)] rounded-xl sm:rounded-2xl p-3.5 sm:p-6 flex flex-col items-center justify-center space-y-2.5 sm:space-y-4 animate-fade-in relative overflow-hidden my-auto max-h-[96%]">
                        
                        {/* Background subtle golden glow */}
                        <div className="absolute -top-12 -left-12 w-28 h-28 sm:w-32 sm:h-32 bg-[#c19a49]/20 rounded-full blur-2xl pointer-events-none" />
                        <div className="absolute -bottom-12 -right-12 w-28 h-28 sm:w-32 sm:h-32 bg-cyan-500/20 rounded-full blur-2xl pointer-events-none" />

                        {/* Imperial Gold Logo Icon */}
                        <div className="w-10 h-10 sm:w-14 sm:h-14 rounded-xl sm:rounded-2xl bg-zinc-950 p-1 sm:p-1.5 border border-[#c19a49]/50 shadow-xl flex items-center justify-center animate-bounce-subtle shrink-0">
                          <ImperialLogo className="w-full h-full" />
                        </div>

                        {/* Title & Subtitle */}
                        <div className="space-y-1 sm:space-y-1.5 text-center">
                          <h3 className="text-xs xs:text-sm sm:text-lg font-extrabold text-[#c19a49] font-sans tracking-wide leading-snug">
                            {isLoggedIn ? 'សម្រាប់សមាជិក VIP ចក្រភព' : 'សូមបង្កើតគណនីចក្រភព'}
                          </h3>
                          <p className="text-[10px] sm:text-xs text-zinc-300 font-sans leading-tight sm:leading-relaxed max-w-xs mx-auto">
                            {isLoggedIn 
                              ? 'សូមអាប់ដេតជាសមាជិក VIP ($1.99/ខែ) ដើម្បីរីករាយទស្សនារឿងភាគគុណភាព HD គ្រប់ភាគទាំងអស់។'
                              : 'សូមចុះឈ្មោះបង្កើតគណនី ឬអាប់ដេត VIP ដើម្បីទស្សនារឿងភាគគ្រប់ភាគដោយសេរី។'}
                          </p>
                        </div>

                        {/* Action CTA Button */}
                        <div className="w-full pt-0.5 sm:pt-1">
                          <button
                            type="button"
                            onClick={onRequireSubscription}
                            className={`w-full py-2.5 sm:py-3.5 px-3 sm:px-6 font-extrabold rounded-lg sm:rounded-xl text-[11px] sm:text-sm transition-all cursor-pointer shadow-lg transform hover:scale-[1.02] active:scale-98 flex items-center justify-center gap-1.5 sm:gap-2 ${
                              isLoggedIn
                                ? 'bg-gradient-to-r from-[#c19a49] via-amber-400 to-[#d4af37] text-zinc-950 shadow-amber-500/30 hover:brightness-110'
                                : 'bg-gradient-to-r from-cyan-500 via-blue-500 to-indigo-600 text-white shadow-cyan-500/30 hover:brightness-110'
                            }`}
                          >
                            <Sparkles className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-amber-200 animate-spin-slow shrink-0" />
                            <span className="truncate">{isLoggedIn ? 'អាប់ដេតគណនី VIP ➔' : '✨ ចុះឈ្មោះបង្កើតគណនី (Create Account) ➔'}</span>
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                }

                return (
                  <div className="absolute inset-0 w-full h-full overflow-hidden bg-black">
                    {embedUrl ? (() => {
                      const lowerEmbed = embedUrl.toLowerCase();
                      const isTrustedEmbedHost =
                        lowerEmbed.includes('youtube.com') ||
                        lowerEmbed.includes('youtube-nocookie.com') ||
                        lowerEmbed.includes('youtu.be') ||
                        lowerEmbed.includes('dailymotion.com') ||
                        lowerEmbed.includes('dai.ly') ||
                        lowerEmbed.includes('rumble.com') ||
                        lowerEmbed.includes('ok.ru') ||
                        lowerEmbed.includes('vimeo.com') ||
                        lowerEmbed.includes('drive.google.com') ||
                        lowerEmbed.includes('facebook.com') ||
                        lowerEmbed.includes('blogger.com') ||
                        lowerEmbed.includes('blogspot.com') ||
                        lowerEmbed.includes('video.g') ||
                        lowerEmbed.includes('mediadelivery.net') ||
                        lowerEmbed.includes('bunny') ||
                        lowerEmbed.includes('b-cdn.net') ||
                        lowerEmbed.includes('cloudflarestream.com') ||
                        lowerEmbed.includes('videodelivery.net') ||
                        lowerEmbed.includes('vidlink.') ||
                        lowerEmbed.includes('vidsrc.') ||
                        lowerEmbed.includes('short.ink') ||
                        lowerEmbed.includes('abyss.to') ||
                        lowerEmbed.includes('hydrax') ||
                        lowerEmbed.includes('streamwish') ||
                        lowerEmbed.includes('filemoon') ||
                        lowerEmbed.includes('dood') ||
                        lowerEmbed.includes('mixdrop') ||
                        lowerEmbed.includes('streamtape') ||
                        lowerEmbed.includes('tiktok.com');
                      return (
                      <div className={`absolute inset-0 w-full h-full overflow-hidden bg-black select-none ${
                        isNativePlatformVideo ? 'pointer-events-auto' : 'pointer-events-none'
                      }`}>
                        <iframe
                          key={embedUrl}
                          ref={iframeRef}
                          id="main-cinema-iframe"
                          src={embedUrl || undefined}
                          className={`absolute inset-0 w-full h-full border-0 select-none animate-fade-in transition-all duration-300 pointer-events-auto ${
                            zoomMode === 'stretch'
                              ? "object-fill"
                              : zoomMode === 'zoom'
                                ? "object-cover"
                                : "object-contain"
                          }`}
                          {...(!isTrustedEmbedHost
                            ? { sandbox: 'allow-scripts allow-same-origin allow-presentation allow-forms' }
                            : {})}
                          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share; fullscreen"
                          allowFullScreen={true}
                          {...({ webkitallowfullscreen: 'true', mozallowfullscreen: 'true' } as any)}
                          referrerPolicy="no-referrer-when-downgrade"
                          title={effectiveEpisode ? `ភាគទី ${effectiveEpisode.episodeNumber}` : 'Video Player'}
                          onLoad={() => {
                            if (iframeRef.current && iframeRef.current.contentWindow) {
                              try {
                                iframeRef.current.contentWindow.postMessage('{"event":"listening","id":1}', '*');
                                if (isMuted) {
                                  iframeRef.current.contentWindow.postMessage('{"event":"command","func":"mute","args":[]}', '*');
                                } else {
                                  iframeRef.current.contentWindow.postMessage('{"event":"command","func":"unMute","args":[]}', '*');
                                  iframeRef.current.contentWindow.postMessage(`{"event":"command","func":"setVolume","args":[${Math.round(volume * 100)}]}`, '*');
                                }
                              } catch (_) {}
                            }
                          }}
                        />
                      </div>
                      );
                    })() : (
                      /* Advanced Video Tag with security constraints, anti-download, fit mode, smooth buffering, and double-click to fullscreen */
                      <video
                        id="main-cinema-video"
                        ref={videoRef}
                        src={streamUrl || undefined}
                        preload="metadata"
                        playsInline
                        // @ts-ignore
                        webkit-playsinline="true"
                        referrerPolicy="no-referrer"
                        x5-playsinline="true"
                        x5-video-player-type="h5"
                        x5-video-player-fullscreen="false"
                        controls={isNativePlatformVideo}
                        controlsList="nodownload noplaybackrate noremoteplayback"
                        disablePictureInPicture={true}
                        disableRemotePlayback={true}
                        draggable={false}
                        onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); return false; }}
                        className={`w-full h-full cursor-pointer transition-all duration-300 ${
                          zoomMode === 'stretch'
                            ? "is-stretch-mode object-fill"
                            : zoomMode === 'zoom'
                              ? "is-zoom-mode object-cover"
                              : "is-fit-mode object-contain"
                        }`}
                        style={{
                          objectFit: zoomMode === 'stretch' ? 'fill' : zoomMode === 'zoom' ? 'cover' : 'contain',
                          WebkitObjectFit: zoomMode === 'stretch' ? 'fill' : zoomMode === 'zoom' ? 'cover' : 'contain'
                        }}
                        onPlay={() => {
                          setIsPlaying(true);
                          setIsBuffering(false);
                          resetControlsTimeout();
                        }}
                        onPause={() => {
                          setIsPlaying(false);
                          setShowControls(true);
                        }}
                        onTimeUpdate={handleTimeUpdate}
                        onLoadedMetadata={handleLoadedMetadata}
                        onDurationChange={handleLoadedMetadata}
                        onLoadedData={() => {
                          handleLoadedMetadata();
                          setIsBuffering(false);
                        }}
                        onClick={handleScreenClick}
                        onDoubleClick={handleVideoDoubleClick}
                        onError={handleVideoError}
                        onEnded={handleVideoCompletion}
                        onWaiting={() => {
                          setIsBuffering(true);
                        }}
                        onPlaying={() => setIsBuffering(false)}
                        onSeeking={() => {
                          setIsBuffering(true);
                        }}
                        onSeeked={() => setIsBuffering(false)}
                        onCanPlay={() => {
                          setIsBuffering(false);
                          handleLoadedMetadata();
                        }}
                        onCanPlayThrough={() => {
                          setIsBuffering(false);
                        }}
                        onProgress={() => {
                          if (videoRef.current) {
                            const v = videoRef.current;
                            if (v.buffered.length > 0) {
                              const bufferedEnd = v.buffered.end(v.buffered.length - 1);
                              const dur = v.duration || duration || 1;
                              setBufferProgress(Math.min(100, Math.round((bufferedEnd / dur) * 100)));
                              if (bufferedEnd - v.currentTime > 0.5) {
                                setIsBuffering(false);
                              }
                            }
                          }
                        }}
                        onStalled={() => {
                          if (videoRef.current && !videoRef.current.paused) {
                            videoRef.current.play().catch(() => {});
                          }
                        }}
                      />
                    )}



                    {/* Dedicated Transparent Interactive Screen Tap Area (Guarantees double-tap to native Safari/mobile fullscreen & single-tap to Show/Hide Controls instantly) */}
                    {!isNativePlatformVideo && (
                      <div 
                        id="video-screen-tap-area"
                        onClick={handleMouseClick}
                        onTouchEnd={handleTouchTap}
                        onDoubleClick={handleVideoDoubleClick}
                        className="absolute inset-0 z-10 cursor-pointer"
                      />
                    )}

                    {/* Silent Security Screen Protection Overlay - Pure Black (No text, no alerts) */}
                    {isScreenProtected && (
                      <div className="absolute inset-0 bg-black z-50 pointer-events-none transition-opacity duration-150" />
                    )}

                    {/* Fullscreen Top-Left Back Button & Series Title Overlay */}
                    {isFullscreen && (showControls || isNativePlatformVideo) && (
                      <div className="absolute top-3 sm:top-5 left-3 sm:left-5 z-40 animate-fade-in flex items-center gap-2 sm:gap-3 pointer-events-auto">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            triggerFullScreen();
                          }}
                          className="bg-black/80 hover:bg-black text-white hover:text-amber-400 border border-white/25 hover:border-amber-400/60 backdrop-blur-md px-3.5 py-2 sm:px-4 sm:py-2.5 rounded-xl text-xs sm:text-sm font-black font-sans flex items-center gap-1.5 transition-all shadow-2xl active:scale-95 cursor-pointer"
                          title="ត្រឡប់ក្រោយ (ចេញពីពេញអេក្រង់)"
                        >
                          <ChevronLeft className="w-5 h-5 sm:w-6 sm:h-6 stroke-[2.8] -ml-1 text-amber-400" />
                          <span>ត្រឡប់ក្រោយ</span>
                        </button>
                        <div className="hidden sm:flex items-center gap-2 bg-black/70 backdrop-blur-md border border-white/15 px-3 py-2 rounded-xl text-white text-xs font-bold shadow-lg">
                          <span className="truncate max-w-[220px]">{series.title}</span>
                          {activeEpisode && (
                            <span className="text-cyan-400 font-mono font-black">· ភាគទី {toKhmerNum(activeEpisode.episodeNumber)}</span>
                          )}
                        </div>
                      </div>
                    )}

                    {/* Instant Mobile/Web Unmute Floating Badge when audio is muted during playback */}
                    {isPlaying && isMuted && (
                      <div className={`absolute ${isFullscreen ? 'top-14 sm:top-16' : 'top-3'} left-3 z-30 animate-fade-in pointer-events-auto`}>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleMute();
                          }}
                          className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-black/80 hover:bg-black text-amber-400 border border-amber-400/40 shadow-lg backdrop-blur-md text-xs font-bold font-sans cursor-pointer transition-transform active:scale-95"
                        >
                          <VolumeX className="w-4 h-4 animate-pulse text-amber-400" />
                          <span>ចុចបើកសម្លេង</span>
                        </button>
                      </div>
                    )}



                    {/* Seek Indicator Quick Overlay Badge (-10s / +10s Instant Visual Feedback) */}
                    {seekIndicator && (
                      <div className="absolute inset-0 pointer-events-none flex items-center justify-center z-35 animate-fade-in">
                        <div className="flex items-center gap-2 bg-black/85 text-white border border-amber-400/50 px-5 py-3 rounded-2xl shadow-2xl backdrop-blur-md animate-scale-up">
                          {seekIndicator.type === 'backward' ? (
                            <>
                              <RotateCcw className="w-6 h-6 text-amber-400 animate-spin-slow" />
                              <span className="text-sm font-black font-sans text-amber-400">-10s</span>
                            </>
                          ) : (
                            <>
                              <span className="text-sm font-black font-sans text-amber-400">+10s</span>
                              <RotateCw className="w-6 h-6 text-amber-400 animate-spin-slow" />
                            </>
                          )}
                        </div>
                      </div>
                    )}

                    {/* Clean Modern Buffering Loader */}
                    {isBuffering && (
                      <div className="absolute inset-0 pointer-events-none flex items-center justify-center z-30">
                        <div className="w-11 h-11 sm:w-13 sm:h-13 border-4 border-amber-500/30 border-t-amber-400 rounded-full animate-spin drop-shadow-md" />
                      </div>
                    )}

                    {/* Centered Play/Pause Overlay Button - Perfectly Centered in Viewport */}
                    {!isBuffering && !showQualityMenu && !isNativePlatformVideo && (showControls || !isPlaying) && (
                      <div className="absolute inset-0 m-auto flex items-center justify-center pointer-events-none z-25">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            togglePlay();
                            resetControlsTimeout();
                          }}
                          className={`pointer-events-auto relative flex items-center justify-center w-16 h-16 sm:w-18 sm:h-18 rounded-full border shadow-2xl backdrop-blur-md cursor-pointer transition-all duration-200 active:scale-95 hover:scale-105 ${
                            !isPlaying
                              ? 'bg-[#c19a49] hover:bg-[#d4af37] border-amber-300/80 text-black shadow-[0_0_35px_rgba(193,154,73,0.5)] group'
                              : 'bg-black/75 hover:bg-black/90 border-white/30 text-white'
                          }`}
                          title={isPlaying ? 'ផ្អាក' : 'ចាក់'}
                        >
                          {isPlaying ? (
                            <Pause className="w-7 h-7 sm:w-8 sm:h-8 fill-current text-white" />
                          ) : (
                            <Play className="w-7 h-7 sm:w-8 sm:h-8 fill-current text-black translate-x-[2px] transition-transform group-hover:scale-110" />
                          )}
                        </button>
                      </div>
                    )}

                    {/* Controller Overlay - Clean Full-Width Streaming Player Bottom Gradient Bar */}
                    {!isNativePlatformVideo && (
                      <div 
                        onClick={(e) => {
                          const target = e.target as HTMLElement;
                          const isInteractive = target.closest('button, input, select, [role="button"], .cursor-pointer, .pointer-events-auto');
                          if (isInteractive) {
                            e.stopPropagation();
                          } else {
                            handleMouseClick(e);
                          }
                        }}
                        onTouchEnd={(e) => {
                          const target = e.target as HTMLElement;
                          const isInteractive = target.closest('button, input, select, [role="button"], .cursor-pointer, .pointer-events-auto');
                          if (isInteractive) {
                            e.stopPropagation();
                          } else {
                            handleTouchTap(e);
                          }
                        }}
                        className={`absolute bottom-0 left-0 right-0 bg-gradient-to-t from-black/95 via-black/70 to-transparent pt-8 pb-3 px-3 sm:px-5 z-30 transition-all duration-300 ${
                          showControls ? 'opacity-100 translate-y-0 pointer-events-auto' : 'opacity-0 translate-y-3 pointer-events-none'
                        }`}
                      >
                        <div className="w-full flex flex-col gap-2">
                          
                          {/* Timeline Progress Line Bar - Full Width across top of control bar */}
                          <div 
                            className="relative w-full h-5 sm:h-6 flex items-center group/timeline cursor-pointer touch-none select-none"
                            onPointerDown={handleTimelinePointerDown}
                            onPointerMove={handleTimelinePointerMove}
                            onPointerUp={handleTimelinePointerUp}
                            onPointerCancel={handleTimelinePointerUp}
                            onPointerLeave={handleTimelineMouseLeave}
                          >
                            {/* Background Track */}
                            <div className="absolute left-0 right-0 h-1 sm:h-1.5 bg-white/30 rounded-full pointer-events-none transition-all group-hover/timeline:h-2 overflow-hidden">
                              {/* Buffer Progress */}
                              <div 
                                className="absolute top-0 bottom-0 left-0 bg-white/40 rounded-full pointer-events-none transition-all duration-300"
                                style={{ width: `${bufferProgress}%` }}
                              />
                              {/* Played Progress Gradient */}
                              <div 
                                className="absolute top-0 bottom-0 left-0 bg-gradient-to-r from-amber-400 to-amber-500 rounded-full pointer-events-none shadow-[0_0_10px_rgba(245,158,11,0.8)]"
                                style={{ width: `${seekPercent}%` }}
                              />
                            </div>
                            
                            {/* Glowing Thumb */}
                            <div 
                              className="absolute w-3.5 h-3.5 sm:w-4 sm:h-4 bg-amber-400 border-2 border-white rounded-full pointer-events-none transition-transform shadow-[0_0_12px_rgba(245,158,11,1)] -translate-x-1/2 scale-100 group-hover/timeline:scale-125"
                              style={{ left: `${seekPercent}%` }}
                            />

                            {/* Hover Tooltip */}
                            {((hoverPos !== null && hoverTime !== null) || (isScrubbing && scrubTime !== null)) && (
                              <div 
                                className="absolute -top-9 -translate-x-1/2 bg-zinc-900 text-amber-300 text-[11px] font-mono font-bold px-2 py-0.5 rounded shadow-xl border border-amber-400/50 pointer-events-none whitespace-nowrap z-[100]"
                                style={{ left: `${isScrubbing ? seekPercent : hoverPos}%` }}
                              >
                                {formatTime(isScrubbing ? scrubTime! : hoverTime!)}
                              </div>
                            )}
                          </div>

                          {/* Control Buttons Bar - Full Width Row */}
                          <div className="flex items-center justify-between gap-2 pt-0.5">
                            
                            {/* Playback Controls Left: Play/Pause, Skip -10s/+10s, Volume, Time Display */}
                            <div className="flex items-center gap-2 sm:gap-3">
                              <button
                                onClick={togglePlay}
                                className="p-1.5 sm:p-2 text-white hover:text-amber-400 active:scale-95 transition-all cursor-pointer flex items-center justify-center"
                                title={isPlaying ? 'ផ្អាកវីដេអូ' : 'ចាក់វីដេអូ'}
                              >
                                {isPlaying ? <Pause className="w-5 h-5 sm:w-6 sm:h-6 fill-current" /> : <Play className="w-5 h-5 sm:w-6 sm:h-6 fill-current ml-0.5" />}
                              </button>

                              {/* Skip 10s Backward */}
                              <button
                                onClick={handleSkipBackward}
                                className="p-1.5 text-zinc-300 hover:text-white active:scale-95 transition-all flex items-center justify-center relative group/btn cursor-pointer"
                                title="បកក្រោយ ១០វិនាទី"
                              >
                                <RotateCcw className="w-4 h-4 sm:w-4.5 sm:h-4.5" />
                                <span className="absolute -top-7 text-[9px] bg-amber-400 text-zinc-950 px-1 py-0.5 rounded font-black opacity-0 group-hover/btn:opacity-100 transition-opacity font-sans shadow">-10s</span>
                              </button>

                              {/* Skip 10s Forward */}
                              <button
                                onClick={handleSkipForward}
                                className="p-1.5 text-zinc-300 hover:text-white active:scale-95 transition-all flex items-center justify-center relative group/btn cursor-pointer"
                                title="ទៅមុខ ១០វិនាទី"
                              >
                                <RotateCw className="w-4 h-4 sm:w-4.5 sm:h-4.5" />
                                <span className="absolute -top-7 text-[9px] bg-amber-400 text-zinc-950 px-1 py-0.5 rounded font-black opacity-0 group-hover/btn:opacity-100 transition-opacity font-sans shadow">+10s</span>
                              </button>

                              {/* Next Episode Button */}
                              {nextEpisode && (
                                <button
                                  onClick={handleVideoCompletion}
                                  className="p-1.5 text-zinc-300 hover:text-amber-400 active:scale-95 transition-all flex items-center justify-center relative group/btn cursor-pointer"
                                  title={`ចាក់ភាគបន្ទាប់ ភាគទី ${toKhmerNum(nextEpisode.episodeNumber)}`}
                                >
                                  <SkipForward className="w-4 h-4 sm:w-4.5 sm:h-4.5" />
                                  <span className="absolute -top-7 text-[9px] bg-amber-400 text-zinc-950 px-1 py-0.5 rounded font-black opacity-0 group-hover/btn:opacity-100 transition-opacity font-sans shadow whitespace-nowrap">ភាគ {toKhmerNum(nextEpisode.episodeNumber)}</span>
                                </button>
                              )}

                              {/* Volume Controls */}
                              <div className="flex items-center gap-1 sm:gap-1.5">
                                <button 
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    toggleMute();
                                  }} 
                                  className="p-1.5 text-zinc-300 hover:text-white active:scale-95 transition-all cursor-pointer shrink-0"
                                  title={isMuted ? "បើកសម្លេង (Unmute)" : "បិទសម្លេង (Mute)"}
                                >
                                  {isMuted ? <VolumeX className="w-4.5 h-4.5 text-amber-400" /> : <Volume2 className="w-4.5 h-4.5" />}
                                </button>
                                
                                <div className="hidden sm:flex relative items-center w-[60px] sm:w-[80px] h-5 group/vol cursor-pointer touch-none">
                                  <div className="absolute left-0 right-0 h-1 bg-white/30 rounded-full pointer-events-none transition-all group-hover/vol:h-1.5">
                                    <div className="absolute top-0 bottom-0 left-0 bg-white rounded-full pointer-events-none" style={{ width: `${volPercent}%` }} />
                                  </div>
                                  <div className="absolute w-2.5 h-2.5 bg-white rounded-full pointer-events-none opacity-0 group-hover/vol:opacity-100 transition-opacity shadow -translate-x-1/2" style={{ left: `${volPercent}%` }} />
                                  <input
                                    type="range"
                                    min="0"
                                    max="1"
                                    step="0.05"
                                    value={isMuted ? 0 : volume}
                                    onChange={handleVolumeChange}
                                    className="absolute inset-0 w-full h-full opacity-0 cursor-pointer z-10 m-0 p-0 touch-none"
                                  />
                                </div>
                              </div>

                              {/* Time Display (Current Time / Duration) */}
                              <div className="text-[11px] font-mono text-zinc-200 font-bold drop-shadow flex items-center gap-1 ml-1 select-none">
                                <span>{formatTime(isScrubbing && scrubTime !== null ? scrubTime : currentTime)}</span>
                                <span className="text-zinc-400">/</span>
                                <span className="text-zinc-400">
                                  {formatTime(
                                    duration > 0 ? duration : parseDurationString(activeEpisode?.duration),
                                    activeEpisode?.duration
                                  )}
                                </span>
                              </div>
                            </div>

                            {/* Viewport & Quality Controls Right */}
                            <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">

                              {/* Video Quality Dropdown */}
                              <div className="relative" ref={qualityMenuRef}>
                                <button
                                  id="player-quality-settings-btn"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setShowQualityMenu(!showQualityMenu);
                                  }}
                                  className={`p-1.5 rounded text-zinc-300 hover:text-white transition-colors cursor-pointer shrink-0 flex items-center justify-center ${
                                    showQualityMenu ? 'text-amber-400' : ''
                                  }`}
                                  title="កំណត់កម្រិតវីដេអូ"
                                >
                                  <Settings className={`w-4 h-4 ${showQualityMenu ? 'text-amber-400 animate-spin-slow' : ''}`} />
                                </button>

                                {showQualityMenu && (
                                  <div className="absolute bottom-full right-0 mb-3 w-44 bg-zinc-950/95 border border-zinc-800 rounded-xl shadow-2xl p-2 z-50 animate-fade-in backdrop-blur-xl">
                                    <div className="px-2 py-1 border-b border-zinc-800 mb-1">
                                      <p className="text-[10px] font-black text-amber-400 uppercase tracking-wider font-sans">កម្រិតវីដេអូ</p>
                                    </div>
                                    <div className="space-y-0.5">
                                      {getAvailableDetailedQualities(maxNativeHeight).map((qObj) => {
                                        const isActive = quality === qObj.key;
                                        return (
                                          <button
                                            key={qObj.key}
                                            onClick={(e) => {
                                              e.stopPropagation();
                                              changeQuality(qObj.key);
                                            }}
                                            className={`w-full text-left px-2 py-1 rounded-lg text-xs font-sans font-bold flex items-center justify-between transition-colors cursor-pointer ${
                                              isActive 
                                                ? 'bg-amber-500 text-zinc-950 font-black shadow-md' 
                                                : 'text-zinc-200 hover:bg-zinc-900 hover:text-white'
                                            }`}
                                          >
                                            <div className="flex flex-col">
                                              <span>{qObj.shortBadge}</span>
                                              <span className={`text-[9px] ${isActive ? 'text-zinc-900/80' : 'text-zinc-400'}`}>
                                                {qObj.khmerTitle}
                                              </span>
                                            </div>
                                            {isActive && <Check className="w-3.5 h-3.5 shrink-0" />}
                                          </button>
                                        );
                                      })}
                                    </div>
                                  </div>
                                )}
                              </div>

                              {/* Fullscreen Button */}
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.preventDefault();
                                  e.stopPropagation();
                                  triggerFullScreen();
                                }}
                                className="p-1.5 text-zinc-200 hover:text-white active:scale-95 transition-all cursor-pointer shrink-0"
                                title={isFullscreen ? "បង្រួមអេក្រង់" : "ពង្រីកពេញអេក្រង់"}
                              >
                                {isFullscreen ? <Minimize2 className="w-5 h-5" /> : <Maximize className="w-5 h-5" />}
                              </button>

                            </div>

                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })()
            ) : (
              <div className="absolute inset-0 flex flex-col items-center justify-center text-zinc-500 bg-zinc-950">
                <Film className="w-12 h-12 mb-3 animate-pulse text-white" />
                <p className="text-sm text-zinc-450">សូមជ្រើសរើសភាគណាមួយដើម្បីទស្សនា</p>
                <p className="text-xs text-zinc-650 mt-1">ចុចលើប៊ូតុងភាគនីមួយៗនៅលើគ្រាប់បញ្ជីនៅផ្នែកខាងស្តាំ</p>
              </div>
            )}
          </div>

          {/* Below Video Player Details (Inside Left Column - Directly connected under video player) */}
          <div className="mt-0">
            {/* Unified Connected Container: Server Switcher Bar + Series Details + Episodes List + Comments all joined together without gaps */}
            <div className={`sm:rounded-b-2xl overflow-hidden divide-y border-x border-b sm:border-t-0 shadow-2xl ${
              appTheme === 'light'
                ? 'bg-white text-zinc-900 border-zinc-200 divide-zinc-200 shadow-slate-200/50'
                : 'bg-black text-white border-zinc-900 divide-zinc-900 shadow-2xl'
            }`}>
              
              {/* Section 0: Dual Video Server Switcher Bar (Only rendered if at least one server has an uploaded video link) */}
              {(hasServer1 || hasServer2) && (
                <div className={`p-2 sm:p-2.5 flex items-center justify-between gap-1.5 sm:gap-2 border-b transition-all ${
                  appTheme === 'light'
                    ? 'bg-slate-50 border-zinc-200'
                    : 'bg-zinc-950/90 border-zinc-800/80'
                }`}>
                  <div className="flex items-center gap-2 overflow-x-auto scrollbar-none py-0.5 w-full">
                    <span className={`text-[10px] sm:text-xs font-black uppercase tracking-wider pl-1 font-sans shrink-0 hidden xs:inline ${
                      appTheme === 'light' ? 'text-amber-600' : 'text-amber-400'
                    }`}>
                       Server៖
                    </span>
                    
                    {/* Server 1 - Only show if Server 1 has a link */}
                    {hasServer1 && (
                      <button
                        type="button"
                        onClick={() => setActiveServer('khmer')}
                        className={`flex items-center gap-2 px-3.5 sm:px-4 py-1.5 rounded-xl text-[11px] sm:text-xs font-black font-sans transition-all cursor-pointer border shadow-sm shrink-0 ${
                          effectiveActiveServer === 'khmer'
                            ? 'bg-red-600 text-white border-red-500 shadow-red-600/30 font-black scale-102'
                            : appTheme === 'light'
                              ? 'bg-zinc-100 hover:bg-zinc-200 border-zinc-300 text-zinc-700 hover:text-zinc-950'
                              : 'bg-zinc-900/90 text-zinc-300 border-zinc-800 hover:bg-zinc-800 hover:text-white'
                        }`}
                      >
                        <div className={`w-3.5 h-3.5 rounded-full flex items-center justify-center text-[9px] ${effectiveActiveServer === 'khmer' ? 'bg-white text-red-600' : 'bg-red-600 text-white'}`}>
                          ▶
                        </div>
                        <span>Server 1</span>
                        {effectiveActiveServer === 'khmer' && (
                          <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse shrink-0"></span>
                        )}
                      </button>
                    )}

                    {/* Server 2 - Only show if Server 2 has a link */}
                    {hasServer2 && (
                      <button
                        type="button"
                        onClick={() => setActiveServer('english')}
                        className={`flex items-center gap-2 px-3.5 sm:px-4 py-1.5 rounded-xl text-[11px] sm:text-xs font-black font-sans transition-all cursor-pointer border shadow-sm shrink-0 ${
                          effectiveActiveServer === 'english'
                            ? 'bg-red-600 text-white border-red-500 shadow-red-600/30 font-black scale-102'
                            : appTheme === 'light'
                              ? 'bg-zinc-100 hover:bg-zinc-200 border-zinc-300 text-zinc-700 hover:text-zinc-950'
                              : 'bg-zinc-900/90 text-zinc-300 border-zinc-800 hover:bg-zinc-800 hover:text-white'
                        }`}
                      >
                        <div className={`w-3.5 h-3.5 rounded-full flex items-center justify-center text-[9px] ${effectiveActiveServer === 'english' ? 'bg-white text-red-600' : 'bg-red-600 text-white'}`}>
                          ▶
                        </div>
                        <span>Server 2</span>
                        {effectiveActiveServer === 'english' && (
                          <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse shrink-0"></span>
                        )}
                      </button>
                    )}

                    {/* Guaranteed Fullscreen Toggle Button (Ensures 1-tap landscape fullscreen on Android for both direct videos and embedded players) */}
                    {effectiveEpisode && !isEpisodeLocked && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          triggerFullScreen();
                        }}
                        className={`ml-auto flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[11px] sm:text-xs font-black font-sans transition-all cursor-pointer border shadow-sm shrink-0 active:scale-95 ${
                          appTheme === 'light'
                            ? 'bg-zinc-900 text-white border-zinc-800 hover:bg-zinc-800'
                            : 'bg-amber-500/15 text-amber-300 border-amber-500/40 hover:bg-amber-500/25 hover:text-amber-200'
                        }`}
                        title={isFullscreen ? 'បង្រួមអេក្រង់' : 'ពង្រីកពេញអេក្រង់'}
                      >
                        {isFullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize className="w-3.5 h-3.5" />}
                        <span>{isFullscreen ? 'បង្រួម' : 'ពេញអេក្រង់'}</span>
                      </button>
                    )}

                  </div>
                </div>
              )}
                    
              {/* Section 1: ព័ត៌មានរឿងភាគ និងការពិពណ៌នា (Series Details & Description) */}
              <div className="p-3.5 sm:p-5 space-y-3.5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4">
                  <div className="flex items-center gap-3 min-w-0">
                    {Boolean(series.coverUrl) && (
                      <div className="relative w-16 h-22 sm:w-20 sm:h-28 rounded-lg overflow-hidden border border-amber-500/40 flex-shrink-0 shadow-[0_0_15px_rgba(245,158,11,0.25)]">
                        <img 
                          src={getCachedOrInitialImageSrc(series.coverUrl) || undefined} 
                          alt={series.title} 
                          className="w-full h-full object-cover"
                          decoding="async"
                          loading="eager"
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
                      </div>
                    )}
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap">
                        <span className="text-[10px] sm:text-[11px] uppercase font-black tracking-wider text-amber-500 font-sans">
                          {series.category || "រឿងភាគ"}
                        </span>
                        {Boolean(getPlayerSeasonShortLabel(series)) && (
                          <span className={`px-2 py-0.5 rounded text-[9.5px] font-black uppercase tracking-wide border font-sans ${
                            appTheme === 'light'
                              ? 'bg-amber-50 text-amber-700 border-amber-200'
                              : 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                          }`}>
                            {getPlayerSeasonShortLabel(series)}
                          </span>
                        )}
                        {Boolean(series.isEnded) && (
                          <span className={`px-2 py-0.5 rounded text-[9.5px] font-black uppercase tracking-wide border font-sans ${
                            appTheme === 'light'
                              ? 'bg-zinc-100 text-zinc-700 border-zinc-200'
                              : 'bg-zinc-800 text-zinc-300 border-zinc-700/40'
                          }`}>
                            ចប់
                          </span>
                        )}
                        {isSeriesFreeAll(liveSeries || series) ? (
                          <span className="px-2 py-0.5 rounded text-[9.5px] font-black uppercase tracking-wide border font-sans bg-emerald-500/20 text-emerald-400 border-emerald-500/40">
                            FREE
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 rounded text-[9.5px] font-black uppercase tracking-wide border font-sans bg-gradient-to-r from-amber-400 via-yellow-400 to-amber-500 text-zinc-950 border-amber-200 shadow-xs">
                            👑 VIP
                          </span>
                        )}
                        <span
                          data-testid="player-total-views-badge"
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] sm:text-[11px] font-extrabold border font-mono ${
                            appTheme === 'light'
                              ? 'bg-cyan-50 text-cyan-700 border-cyan-200'
                              : 'bg-cyan-500/15 text-cyan-300 border-cyan-500/30'
                          }`}
                          title="ចំនួនអ្នកទស្សនាសរុបជាក់ស្ដែង"
                        >
                          <Eye className="w-3 h-3 text-cyan-400 shrink-0" />
                          <span>{formatViewCount(getSeriesTotalViews(liveSeries))} Views</span>
                        </span>
                      </div>
                      <h1 className={`text-sm sm:text-base md:text-lg font-black tracking-tight leading-tight truncate mt-0.5 ${
                        appTheme === 'light' ? 'text-zinc-950' : 'text-white'
                      }`}>
                        {series.title}
                      </h1>

                      {siblingSeasons.length > 1 && (
                        <div className="flex items-center gap-1.5 mt-1.5 flex-wrap">
                          <span className="text-[11px] font-black text-amber-400 font-sans flex items-center gap-1">
                            <Sparkles className="w-3 h-3" />
                            <span>រដូវកាល៖</span>
                          </span>
                          {siblingSeasons.map((sib, idx) => {
                            const isCur = sib.id === series.id;
                            return (
                              <button
                                key={`meta-season-${sib.id}`}
                                type="button"
                                onClick={() => !isCur && onSeriesSelect && onSeriesSelect(sib)}
                                className={`px-2 py-0.5 rounded-md text-[10.5px] font-black transition-all cursor-pointer border ${
                                  isCur
                                    ? 'bg-amber-500 text-black border-amber-400 font-extrabold shadow-sm'
                                    : 'bg-zinc-800/80 hover:bg-zinc-700 text-zinc-300 border-zinc-700'
                                }`}
                              >
                                {getPlayerSeasonShortLabel(sib, idx)}
                              </button>
                            );
                          })}
                        </div>
                      )}

                    </div>
                  </div>

                  {/* Action buttons like, bookmark with bold punchy colors */}
                  <div className="flex items-center gap-2 flex-shrink-0 self-start sm:self-auto">
                    <button
                      id="btn-like-drama"
                      onClick={handleLike}
                      className={`flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-black transition-all cursor-pointer border-2 shadow-md active:scale-95 ${
                        likesList.includes(userId || "")
                          ? "bg-red-600 border-red-400 text-white shadow-[0_0_15px_rgba(239,68,68,0.5)] scale-105"
                          : appTheme === 'light'
                            ? "bg-zinc-100 hover:bg-zinc-200 border-zinc-300 text-zinc-800 hover:border-red-400"
                            : "bg-zinc-900/95 hover:bg-zinc-800 border-zinc-700 text-white hover:border-red-400"
                      }`}
                    >
                      <Heart className={`w-4 h-4 ${likesList.includes(userId || "") ? "fill-current text-white" : "text-red-400"}`} />
                      <span>{likesList.length} ពេញចិត្ត</span>
                    </button>

                    <button
                      id="btn-share-drama"
                      onClick={() => setShowShareModal(true)}
                      className={`flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-black transition-all cursor-pointer border-2 shadow-md active:scale-95 ${
                        appTheme === 'light'
                          ? "bg-zinc-100 hover:bg-zinc-200 border-zinc-300 text-zinc-800 hover:border-cyan-400 hover:text-cyan-600"
                          : "bg-zinc-900/95 hover:bg-zinc-800 border-zinc-700 text-white hover:border-cyan-400 hover:text-cyan-300 shadow-[0_0_12px_rgba(6,182,212,0.15)]"
                      }`}
                      title="ចែករំលែករឿងនេះទៅកាន់បណ្ដាញសង្គម"
                    >
                      <Share2 className="w-4 h-4 text-cyan-400" />
                      <span>ចែករំលែក</span>
                    </button>

                    <button
                      id="btn-bookmark-episode"
                      onClick={handleBookmarkToggle}
                      className={`flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-black transition-all cursor-pointer border-2 shadow-md active:scale-95 ${
                        activeEpisode && bookmarks.some(b => b.seriesId === series.id && b.episodeNumber === activeEpisode.episodeNumber)
                          ? "bg-amber-500 border-amber-300 text-zinc-950 shadow-[0_0_15px_rgba(245,158,11,0.5)] scale-105"
                          : appTheme === 'light'
                            ? "bg-zinc-100 hover:bg-zinc-200 border-zinc-300 text-zinc-800 hover:border-amber-400"
                            : "bg-zinc-900/95 hover:bg-zinc-800 border-zinc-700 text-white hover:border-amber-400"
                      }`}
                    >
                      <Bookmark className={`w-4 h-4 ${activeEpisode && bookmarks.some(b => b.seriesId === series.id && b.episodeNumber === activeEpisode.episodeNumber) ? "fill-current text-zinc-950" : "text-amber-500"}`} />
                      <span>
                        {activeEpisode && bookmarks.some(b => b.seriesId === series.id && b.episodeNumber === activeEpisode.episodeNumber) 
                          ? "បានរក្សាទុក" 
                          : "រក្សាទុក"
                        }
                      </span>
                    </button>
                  </div>
                </div>

                {/* Description paragraph with mobile collapse toggle */}
                {series.description && (
                  <div className={`pt-2.5 border-t ${appTheme === 'light' ? 'border-zinc-200' : 'border-white/10'}`}>
                    <p className={`text-xs sm:text-sm leading-relaxed font-sans ${
                      appTheme === 'light' ? 'text-zinc-700' : 'text-zinc-200'
                    } ${!showFullDescAndroid ? "line-clamp-2 sm:line-clamp-none" : ""}`}>
                      {series.description}
                    </p>
                    {series.description.length > 80 && (
                      <button
                        onClick={() => setShowFullDescAndroid(!showFullDescAndroid)}
                        className="mt-1.5 text-[10px] sm:hidden font-black text-amber-500 hover:text-amber-400 transition-colors flex items-center gap-1 cursor-pointer font-sans"
                      >
                        <span>{showFullDescAndroid ? "បង្រួមការពិពណ៌នា ▲" : "អានការពិពណ៌នាពេញលេញ ▼"}</span>
                      </button>
                    )}
                  </div>
                )}
              </div>

              {/* Section 2: Mobile Episodes Selector (Visible on Mobile/Tablet < lg) */}
              {desktopEpisodeLayout !== 'none' && series.episodes && series.episodes.length > 0 && (
                <div className="lg:hidden p-3 sm:p-4.5 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-1.5">
                      <div className="w-5.5 h-5.5 rounded-lg bg-amber-500/10 border border-amber-500/20 flex items-center justify-center text-amber-400">
                        <Tv className="w-3 h-3" />
                      </div>
                      <h3 className={`text-xs font-black uppercase tracking-wider font-sans ${
                        appTheme === 'light' ? 'text-zinc-900' : 'text-white'
                      }`}>
                        បញ្ជីភាគ ({series.title})
                      </h3>
                    </div>
                    <span className="text-[10px] sm:text-xs text-amber-500 font-extrabold bg-amber-500/10 px-2 py-0.5 rounded-md border border-amber-500/20">
                      {toKhmerNum(sortedEpisodesForSeason.length)} ភាគ
                    </span>
                  </div>

                  {/* Sibling Seasons Component - Rendered at the very top on Mobile */}
                  {siblingSeasons.length > 1 && (
                    <div className="p-2.5 sm:p-3 rounded-xl bg-gradient-to-r from-amber-500/15 via-purple-500/10 to-cyan-500/15 border border-amber-500/40 shadow-md shadow-amber-500/10 space-y-2">
                      <div className="flex items-center justify-between gap-1.5 flex-wrap">
                        <div className="flex items-center gap-1.5">
                          <Sparkles className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                          <span className="text-[11px] sm:text-xs font-black text-amber-300">
                            រដូវកាលទាំងអស់ ({toKhmerNum(siblingSeasons.length)} រដូវកាល)
                          </span>
                        </div>
                        {nextSeasonSeries && (
                          <button
                            type="button"
                            onClick={() => onSeriesSelect && onSeriesSelect(nextSeasonSeries)}
                            className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-500 hover:bg-amber-400 text-zinc-950 font-black text-[10.5px] transition-all cursor-pointer shadow-md shadow-amber-500/20 active:scale-95 animate-pulse"
                            title="ចុចដើម្បីទស្សនារដូវកាលបន្ទាប់"
                          >
                            <span>រដូវកាលបន្ទាប់ (S{toKhmerNum(extractSeasonNumber(nextSeasonSeries))}) ➔</span>
                          </button>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5 overflow-x-auto pb-1 scrollbar-none">
                        {siblingSeasons.map((sib, idx) => {
                          const isCur = sib.id === series.id;
                          return (
                            <button
                              key={`mobile-season-${sib.id}`}
                              type="button"
                              onClick={() => !isCur && onSeriesSelect && onSeriesSelect(sib)}
                              className={`px-2.5 py-1.5 rounded-lg text-[11px] font-black shrink-0 transition-all cursor-pointer border flex items-center gap-1.5 ${
                                isCur
                                  ? 'bg-amber-500 border-amber-300 text-zinc-950 shadow-md shadow-amber-500/25 scale-[1.02]'
                                  : appTheme === 'light'
                                    ? 'bg-zinc-100 hover:bg-zinc-200 border-zinc-250 text-zinc-800'
                                    : 'bg-zinc-900/90 hover:bg-zinc-800 border-zinc-750 text-zinc-200 hover:text-white'
                              }`}
                            >
                              <span>{getPlayerSeasonShortLabel(sib, idx)}</span>
                              {isCur && <span className="text-[9.5px] bg-black/20 px-1 rounded font-bold">កំពុងមើល</span>}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Search & Sort Row - Side-by-side to make the search box short and small */}
                  <div className="flex items-center gap-2 border-b border-zinc-800/20 dark:border-white/5 pb-2">
                    <div className="relative w-[135px] xs:w-[150px] sm:w-[180px] shrink-0">
                      <input
                        type="text"
                        placeholder="🔍 ភាគ ១, ២..."
                        value={epSearchQuery}
                        onChange={(e) => setEpSearchQuery(e.target.value)}
                        className={`w-full px-3 py-1.5 text-[11px] font-black rounded-lg border focus:outline-none focus:ring-2 focus:ring-amber-500/50 transition-all font-sans ${
                          appTheme === 'light'
                            ? 'bg-zinc-100 border-zinc-200 text-zinc-900 focus:bg-white placeholder-zinc-400'
                            : 'bg-zinc-900 border-zinc-800 text-white focus:bg-zinc-950 placeholder-zinc-500'
                        }`}
                      />
                      {epSearchQuery && (
                        <button
                          type="button"
                          onClick={() => setEpSearchQuery('')}
                          className="absolute right-3 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-white"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>

                    {/* Sort Toggle Selector */}
                    <div className={`flex items-center gap-0.5 p-0.5 rounded-lg border flex-grow ${
                      appTheme === 'light'
                        ? 'bg-zinc-100 border-zinc-200/60'
                        : 'bg-zinc-900/60 border-white/5'
                    }`}>
                      <button
                        type="button"
                        onClick={() => setEpisodeSortOrder('newest')}
                        className={`flex-1 py-1 px-1 rounded-md text-[9px] xs:text-[10px] font-black transition-all cursor-pointer flex items-center justify-center ${
                          episodeSortOrder === 'newest'
                            ? appTheme === 'light'
                              ? 'bg-amber-500/15 text-amber-600 border border-amber-500/20 shadow-xs'
                              : 'bg-amber-500/20 text-amber-400 border border-amber-500/30 shadow-[0_0_8px_rgba(245,158,11,0.15)]'
                            : appTheme === 'light'
                              ? 'text-zinc-500 hover:text-zinc-900 border border-transparent'
                              : 'text-zinc-400 hover:text-white border border-transparent'
                        }`}
                      >
                        <span className="whitespace-nowrap">ថ្មីបំផុត</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setEpisodeSortOrder('oldest')}
                        className={`flex-1 py-1 px-1 rounded-md text-[9px] xs:text-[10px] font-black transition-all cursor-pointer flex items-center justify-center ${
                          episodeSortOrder === 'oldest'
                            ? appTheme === 'light'
                              ? 'bg-amber-500/15 text-amber-600 border border-amber-500/20 shadow-xs'
                              : 'bg-amber-500/20 text-amber-400 border border-amber-500/30 shadow-[0_0_8px_rgba(245,158,11,0.15)]'
                            : appTheme === 'light'
                              ? 'text-zinc-500 hover:text-zinc-900 border border-transparent'
                              : 'text-zinc-400 hover:text-white border border-transparent'
                        }`}
                      >
                        <span className="whitespace-nowrap">ចាស់បំផុត</span>
                      </button>
                    </div>

                    {/* Single Clean Episode Pages Launcher Button */}
                    {!epSearchQuery && (
                      <button
                        type="button"
                        onClick={() => setShowEpisodePickerModal(true)}
                        className="px-3 py-1 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 text-amber-500 border border-amber-500/30 text-[10.5px] font-black font-sans shrink-0 transition-all cursor-pointer flex items-center gap-1.5 shadow-xs active:scale-95"
                        title="ចុចដើម្បីបើកផ្ទាំងជ្រើសរើសភាគទាំងអស់"
                      >
                        <Layers className="w-3.5 h-3.5 text-amber-400" />
                        <span>ទំព័រភាគ 📑</span>
                      </button>
                    )}
                    
                    {epSearchQuery && (
                      <div className="text-[10px] font-extrabold text-amber-500 font-sans pl-1">
                        រកឃើញ៖ {toKhmerNum(filteredEpisodes.length)} ភាគ
                      </div>
                    )}
                  </div>

                  {/* Compact Flexible Wrap Grid for Mobile Episodes (Small fixed size buttons with clean spacing) */}
                  <div className="flex flex-wrap items-center gap-2 sm:gap-2.5 max-h-[260px] xs:max-h-[300px] sm:max-h-[380px] overflow-y-auto pr-0.5 scrollbar-thin py-1">
                    {epSearchQuery && filteredEpisodes.length === 0 ? (
                      <div className="w-full text-center py-6 text-zinc-500 text-xs font-sans italic">
                        រកមិនឃើញភាគដែលអ្នកស្វែងរកទេ
                      </div>
                    ) : (
                      (epSearchQuery ? filteredEpisodes : currentBatchEpisodes).map((ep, idx) => {
                        const isActive = activeEpisode 
                          ? (activeEpisode.id && ep.id && activeEpisode.id === ep.id) || 
                            (activeEpisode._id && ep._id && activeEpisode._id === ep._id) || 
                            Number(activeEpisode.episodeNumber) === Number(ep.episodeNumber)
                          : false;
                        const isEpVip = isEpisodeVip(ep);
                        const isEpLocked = !isVipUser && isEpVip;

                        return (
                          <button
                            key={`mobile-connected-ep-${ep.episodeNumber}-${idx}`}
                            type="button"
                            onClick={() => onEpisodeSelect(ep)}
                            className={`min-w-[46px] px-2.5 h-10 rounded-xl font-sans text-xs sm:text-sm font-black transition-all border flex items-center justify-center relative cursor-pointer active:scale-95 ${
                              isActive
                                ? appTheme === 'light'
                                  ? 'bg-zinc-950 text-white border-2 border-zinc-950 shadow-md font-black scale-105 ring-2 ring-zinc-400 z-10'
                                  : 'bg-white text-zinc-950 border-2 border-white shadow-[0_0_16px_rgba(255,255,255,0.95)] font-black scale-105 ring-2 ring-white/60 z-10'
                                : appTheme === 'light'
                                  ? 'bg-zinc-200 hover:bg-zinc-300 border-zinc-300 text-zinc-800'
                                  : 'bg-zinc-800 hover:bg-zinc-700 border-zinc-700 text-zinc-300 hover:text-white'
                            }`}
                            title={ep.title || formatEpisodeLabel(ep, 'ភាគទី ')}
                          >
                            <span>{extractEpisodeRangeText(ep.episodeRange || ep.title) ? `ភាគ${extractEpisodeRangeText(ep.episodeRange || ep.title)}` : toKhmerNum(ep.episodeNumber)}</span>
                            {isEpVip && (
                              <span className="absolute -top-1 -right-1 px-1 py-[1px] rounded bg-gradient-to-r from-amber-400 to-yellow-500 text-zinc-950 text-[7px] font-black leading-none flex items-center gap-0.5 shadow-sm border border-amber-200">
                                {isEpLocked && <Lock className="w-1.5 h-1.5 text-zinc-950 shrink-0" />}
                                <span>VIP</span>
                              </span>
                            )}
                          </button>
                        );
                      })
                    )}
                  </div>
                </div>
              )}

              {/* Section 3: រឿងដែលសាកសមសម្រាប់អ្នក (Recommendations Carousel) */}
              {(recommendations.length > 0 || popularRecommendations.length > 0 || featuredRecommendations.length > 0) && (
                <div className="p-3.5 sm:p-5">
                  {renderRecommendationsSection(true)}
                </div>
              )}


              {/* Section 4: មតិយោបល់ (Comments Section) */}
              <div className="p-3.5 sm:p-5 space-y-3.5">
                <div className="flex items-center gap-2">
                  <div className="w-7 h-7 rounded-lg bg-emerald-500/20 border border-emerald-400/40 flex items-center justify-center shrink-0 shadow-[0_0_10px_rgba(16,185,129,0.3)]">
                    <MessageSquare className="w-4 h-4 text-emerald-500" />
                  </div>
                  <h3 className={`text-xs sm:text-sm font-black font-sans uppercase tracking-wider ${
                    appTheme === 'light' ? 'text-zinc-900' : 'text-white'
                  }`}>
                    មតិយោបល់ ({comments.length})
                  </h3>
                </div>

                {/* Comment Form */}
                <form onSubmit={handleAddComment} className="flex gap-2.5 items-start">
                  <div className={`w-8 h-8 rounded-full border flex-shrink-0 flex items-center justify-center overflow-hidden ${
                    appTheme === 'light' ? 'bg-zinc-200 border-zinc-300' : 'bg-zinc-850 border-zinc-700'
                  }`}>
                    {googleUser?.picture ? (
                      <img src={googleUser.picture} alt={googleUser.name} className="w-full h-full object-cover" referrerPolicy="no-referrer" />
                    ) : (
                      <span className={`text-[10px] font-black uppercase ${
                        appTheme === 'light' ? 'text-zinc-700' : 'text-zinc-300'
                      }`}>
                        {(googleUser?.name || "ភ្ញៀវ").slice(0, 2)}
                      </span>
                    )}
                  </div>

                  <div className="flex-1 relative">
                    <input
                      type="text"
                      value={newCommentText}
                      onChange={(e) => setNewCommentText(e.target.value)}
                      placeholder="សរសេរមតិយោបល់របស់អ្នកនៅទីនេះ..."
                      maxLength={400}
                      className={`w-full pl-3 pr-10 py-2 text-xs rounded-xl border outline-none transition-all ${
                        appTheme === 'light'
                          ? 'bg-zinc-50 text-zinc-900 placeholder-zinc-400 border-zinc-300 focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500'
                          : 'bg-zinc-950/90 text-white placeholder-zinc-500 border-zinc-700 focus:border-emerald-400 focus:ring-1 focus:ring-emerald-400'
                      }`}
                    />
                    <button
                      type="submit"
                      disabled={isSubmittingComment || !newCommentText.trim()}
                      className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-zinc-400 hover:text-emerald-500 disabled:opacity-30 disabled:hover:text-zinc-400 transition-colors cursor-pointer flex items-center justify-center"
                      title="ផ្ញើមតិយោបល់"
                    >
                      <Send className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </form>

                {/* Comments List */}
                {isCommentsLoading ? (
                  <div className="text-center py-6 flex justify-center items-center">
                    <div className="w-6 h-6 border-2 border-emerald-500/20 border-t-emerald-500 rounded-full animate-spin"></div>
                  </div>
                ) : comments.length === 0 ? (
                  <div className="text-center py-6">
                    <p className={`text-[10px] sm:text-xs italic font-sans ${
                      appTheme === 'light' ? 'text-zinc-500' : 'text-zinc-400'
                    }`}>
                      មិនទាន់មានការបញ្ចេញមតិនៅឡើយទេ។
                    </p>
                  </div>
                ) : (
                  <div className="space-y-3 max-h-[300px] overflow-y-auto pr-1 scrollbar-thin">
                    {comments.map((c) => {
                      const isOwner = googleUser?.email === c.userId || userId === c.userId;
                      return (
                        <div key={c.id} className={`flex gap-2.5 items-start p-2.5 rounded-lg border group transition-all ${
                          appTheme === 'light'
                            ? 'bg-zinc-50 border-zinc-200 hover:border-emerald-500/50'
                            : 'bg-zinc-950/70 border-zinc-800 hover:border-emerald-500/40'
                        }`}>
                          <div className={`w-7 h-7 rounded-full border flex-shrink-0 flex items-center justify-center overflow-hidden ${
                            appTheme === 'light' ? 'bg-zinc-200 border-zinc-300' : 'bg-zinc-850 border-zinc-700'
                          }`}>
                            {c.userAvatar ? (
                              <img src={c.userAvatar} alt={c.userName} className="w-full h-full object-cover" referrerPolicy="no-referrer" />
                            ) : (
                              <span className={`text-[9px] font-bold uppercase ${
                                appTheme === 'light' ? 'text-zinc-700' : 'text-zinc-300'
                              }`}>
                                {c.userName.slice(0, 2)}
                              </span>
                            )}
                          </div>

                          <div className="flex-1 min-w-0">
                            <div className="flex items-center justify-between gap-2">
                              <span className={`text-[10px] sm:text-xs font-bold truncate ${
                                appTheme === 'light' ? 'text-zinc-800' : 'text-zinc-200'
                              }`}>
                                {c.userName}
                              </span>
                              <span className={`text-[8px] font-mono flex-shrink-0 ${
                                appTheme === 'light' ? 'text-zinc-400' : 'text-zinc-500'
                              }`}>
                                {new Date(c.createdAt).toLocaleDateString("km-KH", {
                                  month: "short",
                                  day: "numeric",
                                  hour: "2-digit",
                                  minute: "2-digit"
                                })}
                              </span>
                            </div>
                            <p className={`text-[11px] sm:text-xs mt-1 whitespace-pre-wrap break-words leading-relaxed font-sans ${
                              appTheme === 'light' ? 'text-zinc-700' : 'text-zinc-300'
                            }`}>
                              {c.content}
                            </p>
                          </div>

                          {isOwner && (
                            <button
                              onClick={() => handleDeleteComment(c.id)}
                              className="opacity-0 group-hover:opacity-100 p-1 text-zinc-500 hover:text-red-500 transition-all cursor-pointer rounded hover:bg-zinc-200 dark:hover:bg-zinc-900 self-start"
                              title="លុបការបញ្ចេញមតិ"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

            </div>
          </div>
        </div> {/* Closes Left Column: Video Player Viewport */}

        {/* WeTV Desktop Playlist & Hot Videos Sidebar (Beside Video Player at Top) */}
        {desktopEpisodeLayout !== 'none' && (
        <div className="hidden lg:flex flex-col gap-4 h-auto">
          
          {/* 1. Series Playlist Box - Spacious, Tall and Long with Dual Layout (Playlist / Grid) */}
          <div className={`rounded-2xl backdrop-blur-md border overflow-hidden shadow-2xl p-3 sm:p-5 flex flex-col min-h-[580px] lg:min-h-[660px] xl:min-h-[740px] 2xl:min-h-[820px] max-h-[700px] lg:max-h-[780px] xl:max-h-[880px] 2xl:max-h-[960px] transition-all duration-300 ${
            appTheme === 'light'
              ? 'bg-white/80 border-zinc-200 text-zinc-900 shadow-slate-200/50'
              : 'bg-black/70 border-white/20 text-white'
          }`}>
            <div className={`flex items-center justify-between pb-3 border-b gap-2 ${
              appTheme === 'light' ? 'border-zinc-200' : 'border-white/10'
            }`}>
              <h3 className={`text-sm font-black uppercase tracking-wider flex items-center gap-2 min-w-0 ${
                appTheme === 'light' ? 'text-zinc-900' : 'text-white'
              }`}>
                <Tv className="w-4 h-4 text-cyan-500 shrink-0" />
                <span className="truncate max-w-[180px] xl:max-w-[240px]">បញ្ជីភាគ ({series.title})</span>
              </h3>

              <span className={`text-xs font-bold px-2.5 py-1 rounded-lg border shrink-0 ${
                appTheme === 'light'
                  ? 'bg-amber-50 text-amber-700 border-amber-200'
                  : 'bg-amber-500/15 text-amber-400 border border-amber-500/30'
              }`}>
                {formatSeriesEpisodeBadge(series)}
              </span>
            </div>

            {/* Sibling Seasons Component - Rendered at the very top on Desktop */}
            {siblingSeasons.length > 1 && (
              <div className="mt-3 p-3 rounded-xl bg-gradient-to-r from-amber-500/15 via-purple-500/10 to-cyan-500/15 border border-amber-500/40 shadow-lg shadow-amber-500/5 space-y-2 shrink-0">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-1.5">
                    <Sparkles className="w-4 h-4 text-amber-400 shrink-0" />
                    <span className="text-xs font-black text-amber-300">
                      រដូវកាលទាំងអស់ ({toKhmerNum(siblingSeasons.length)} រដូវកាល)
                    </span>
                  </div>
                  {nextSeasonSeries && (
                    <button
                      type="button"
                      onClick={() => onSeriesSelect && onSeriesSelect(nextSeasonSeries)}
                      className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-500 hover:bg-amber-400 text-zinc-950 font-black text-[11px] transition-all cursor-pointer shadow-md shadow-amber-500/20 active:scale-95 animate-pulse"
                      title="ចុចដើម្បីទស្សនារដូវកាលបន្ទាប់"
                    >
                      <span>រដូវកាលបន្ទាប់ (S{toKhmerNum(extractSeasonNumber(nextSeasonSeries))}) ➔</span>
                    </button>
                  )}
                </div>
                <div className="flex items-center gap-1.5 overflow-x-auto pb-1 scrollbar-none">
                  {siblingSeasons.map((sib, idx) => {
                    const isCur = sib.id === series.id;
                    return (
                      <button
                        key={`desktop-season-${sib.id}`}
                        type="button"
                        onClick={() => !isCur && onSeriesSelect && onSeriesSelect(sib)}
                        className={`px-2.5 py-1.5 rounded-lg text-xs font-black shrink-0 transition-all cursor-pointer border flex items-center gap-1.5 ${
                          isCur
                            ? 'bg-amber-500 border-amber-300 text-zinc-950 shadow-md shadow-amber-500/25 scale-[1.02]'
                            : appTheme === 'light'
                              ? 'bg-zinc-100 hover:bg-zinc-200 border-zinc-250 text-zinc-800'
                              : 'bg-zinc-900/90 hover:bg-zinc-800 border-zinc-750 text-zinc-200 hover:text-white'
                        }`}
                      >
                        <span>{getPlayerSeasonShortLabel(sib, idx)}</span>
                        {isCur && <span className="text-[10px] bg-black/20 px-1 rounded font-bold">កំពុងមើល</span>}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Search Filter Box - Supports both Khmer and normal numbers */}
            <div className="relative mt-3 shrink-0">
              <input
                type="text"
                placeholder="🔍 ស្វែងរកភាគ ១, ២..."
                value={epSearchQuery}
                onChange={(e) => setEpSearchQuery(e.target.value)}
                className={`w-full px-4 py-2 text-xs font-black rounded-xl border transition-all font-sans focus:outline-none focus:ring-2 focus:ring-cyan-500/50 ${
                  appTheme === 'light'
                    ? 'bg-zinc-100/90 border-zinc-200 text-zinc-950 placeholder-zinc-400 focus:bg-white'
                    : 'bg-zinc-900/90 border-white/10 text-white placeholder-zinc-500 focus:bg-zinc-950'
                }`}
              />
              {epSearchQuery && (
                <button
                  type="button"
                  onClick={() => setEpSearchQuery('')}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-white cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {/* Sort Toggle Selector */}
            <div className={`flex items-center gap-1.5 mt-2 p-1 rounded-xl border shrink-0 ${
              appTheme === 'light'
                ? 'bg-zinc-100 border-zinc-200/60'
                : 'bg-zinc-900/60 border-white/5'
            }`}>
              <button
                type="button"
                onClick={() => setEpisodeSortOrder('newest')}
                className={`flex-1 py-1 px-2.5 rounded-lg text-[11px] font-black transition-all cursor-pointer flex items-center justify-center ${
                  episodeSortOrder === 'newest'
                    ? appTheme === 'light'
                      ? 'bg-cyan-500/15 text-cyan-600 border border-cyan-500/20 shadow-xs'
                      : 'bg-cyan-500/20 text-cyan-400 border border-cyan-500/30 shadow-[0_0_8px_rgba(6,182,212,0.15)]'
                    : appTheme === 'light'
                      ? 'text-zinc-500 hover:text-zinc-900 border border-transparent'
                      : 'text-zinc-400 hover:text-white border border-transparent'
                }`}
              >
                <span>ថ្មីបំផុត</span>
              </button>
              <button
                type="button"
                onClick={() => setEpisodeSortOrder('oldest')}
                className={`flex-1 py-1 px-2.5 rounded-lg text-[11px] font-black transition-all cursor-pointer flex items-center justify-center ${
                  episodeSortOrder === 'oldest'
                    ? appTheme === 'light'
                      ? 'bg-cyan-500/15 text-cyan-600 border border-cyan-500/20 shadow-xs'
                      : 'bg-cyan-500/20 text-cyan-400 border border-cyan-500/30 shadow-[0_0_8px_rgba(6,182,212,0.15)]'
                    : appTheme === 'light'
                      ? 'text-zinc-500 hover:text-zinc-900 border border-transparent'
                      : 'text-zinc-400 hover:text-white border border-transparent'
                }`}
              >
                <span>ចាស់បំផុត</span>
              </button>
            </div>

            {/* Single Clean Episode Pages Launcher Button on Desktop */}
            {!epSearchQuery && (
              <div className={`flex items-center justify-between py-2 border-b mt-1 ${
                appTheme === 'light' ? 'border-zinc-200' : 'border-white/10'
              }`}>
                <span className="text-xs font-bold text-zinc-400">
                  ភាគសរុប៖ {toKhmerNum(sortedEpisodesForSeason.length)}
                </span>
                <button
                  type="button"
                  onClick={() => setShowEpisodePickerModal(true)}
                  className="px-3 py-1 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 text-amber-500 border border-amber-500/30 text-[11px] font-black font-sans shrink-0 transition-all cursor-pointer flex items-center gap-1.5 shadow-xs active:scale-95"
                  title="ចុចដើម្បីបើកផ្ទាំងជ្រើសរើសភាគទាំងអស់"
                >
                  <Layers className="w-3.5 h-3.5 text-amber-400" />
                  <span>ទំព័រភាគ 📑</span>
                </button>
              </div>
            )}

            {/* Batch Navigation Tabs on Desktop (when in grid mode or multiple batches) */}
            {desktopEpisodeLayout === 'grid' && totalEpisodeBatches > 1 && !epSearchQuery && (
              <div className="flex items-center gap-1.5 overflow-x-auto py-1.5 border-b border-zinc-800/40 scrollbar-none shrink-0">
                {Array.from({ length: totalEpisodeBatches }, (_, i) => {
                  const startIdx = i * EPISODES_PER_BATCH;
                  const endIdx = Math.min((i + 1) * EPISODES_PER_BATCH, sortedEpisodesForSeason.length) - 1;
                  const startEpObj = sortedEpisodesForSeason[startIdx];
                  const endEpObj = sortedEpisodesForSeason[endIdx];
                  const startEp = startEpObj ? Number(startEpObj.episodeNumber) : (startIdx + 1);
                  const endEp = endEpObj ? Number(endEpObj.episodeNumber) : (endIdx + 1);
                  const isCurrentBatch = safeBatchIndex === i;
                  return (
                    <button
                      key={`desktop-grid-batch-${i}`}
                      type="button"
                      onClick={() => setEpisodeBatchIndex(i)}
                      className={`px-2.5 py-1 rounded-lg text-[10.5px] font-black font-sans shrink-0 border transition-all cursor-pointer ${
                        isCurrentBatch
                          ? appTheme === 'light'
                            ? 'bg-zinc-950 text-white border-zinc-950 shadow-xs'
                            : 'bg-white text-zinc-950 border-white shadow-xs font-black'
                          : appTheme === 'light'
                            ? 'bg-zinc-100 text-zinc-700 border-zinc-200 hover:bg-zinc-200'
                            : 'bg-zinc-900 text-zinc-300 border-zinc-800 hover:bg-zinc-800'
                      }`}
                    >
                      {toKhmerNum(startEp)}-{toKhmerNum(endEp)}
                    </button>
                  );
                })}
              </div>
            )}

            {epSearchQuery && (
              <div className="text-[10px] font-extrabold text-cyan-500 font-sans pl-1 mt-2">
                រកឃើញ៖ {toKhmerNum(filteredEpisodes.length)} ភាគ
              </div>
            )}

            {/* DISPLAY MODE 1: GRID NUMBER BADGES FORMAT (WeTV / iQIYI Number Grid) */}
            {desktopEpisodeLayout === 'grid' ? (
              <div className="space-y-2 flex-grow overflow-y-auto pr-1 scrollbar-thin mt-2.5">
                {epSearchQuery && filteredEpisodes.length === 0 ? (
                  <div className="w-full text-center py-8 text-zinc-500 text-xs font-sans italic">
                    រកមិនឃើញភាគដែលអ្នកស្វែងរកទេ
                  </div>
                ) : (
                  <div className="grid grid-cols-4 sm:grid-cols-5 xl:grid-cols-5 gap-2 p-0.5">
                    {(epSearchQuery ? filteredEpisodes : currentBatchEpisodes).map((ep, idx) => {
                      const isActive = activeEpisode 
                        ? (activeEpisode.id && ep.id && activeEpisode.id === ep.id) || 
                          (activeEpisode._id && ep._id && activeEpisode._id === ep._id) || 
                          Number(activeEpisode.episodeNumber) === Number(ep.episodeNumber)
                        : false;
                      const isEpVip = isEpisodeVip(ep);
                      const isEpLocked = !isVipUser && isEpVip;
                        return (
                        <button
                          key={`desktop-grid-ep-${ep.episodeNumber}-${idx}`}
                          type="button"
                          onClick={() => onEpisodeSelect(ep)}
                          className={`h-11 sm:h-12 rounded-xl font-sans text-xs sm:text-sm font-black transition-all border flex items-center justify-center relative cursor-pointer active:scale-95 shadow-xs group px-1.5 ${
                            isActive
                              ? appTheme === 'light'
                                ? 'bg-zinc-950 text-white border-2 border-zinc-950 shadow-md scale-105 ring-2 ring-zinc-400 z-10 font-black'
                                : 'bg-white text-zinc-950 border-2 border-white shadow-[0_0_16px_rgba(255,255,255,0.95)] scale-105 ring-2 ring-white/60 z-10 font-black'
                              : appTheme === 'light'
                                ? 'bg-zinc-100 hover:bg-zinc-200 border-zinc-200 text-zinc-800 hover:border-zinc-400'
                                : 'bg-zinc-850 hover:bg-zinc-750 border-zinc-700/80 text-zinc-300 hover:text-white hover:border-zinc-600'
                          }`}
                          title={ep.title || formatEpisodeLabel(ep, 'ភាគទី ')}
                        >
                          <span className={`text-[11px] sm:text-xs font-black leading-none truncate ${
                            isActive ? (appTheme === 'light' ? 'text-white' : 'text-zinc-950') : 'text-zinc-200 group-hover:text-amber-400'
                          }`}>
                            {formatEpisodeLabel(ep, 'ភាគ ')}
                          </span>
                          {isEpVip && (
                            <span className="absolute -top-1 -right-1 px-1 py-[1px] rounded bg-gradient-to-r from-amber-400 to-yellow-500 text-zinc-950 text-[7.5px] font-black leading-none flex items-center gap-0.5 shadow-sm border border-amber-200">
                              {isEpLocked && <Lock className="w-2 h-2 text-zinc-950 shrink-0" />}
                              <span>VIP</span>
                            </span>
                          )}
                          {isActive && (
                            <div className="absolute -bottom-0.5 w-2 h-2 bg-amber-400 rounded-full shadow-[0_0_8px_#f59e0b]" />
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            ) : (
              /* DISPLAY MODE 2: PLAYLIST THUMBNAIL CARDS FORMAT */
              <div className="space-y-2.5 flex-grow overflow-y-auto pr-1.5 scrollbar-thin mt-3">
                {epSearchQuery && filteredEpisodes.length === 0 ? (
                  <div className="w-full text-center py-8 text-zinc-500 text-xs font-sans italic">
                    រកមិនឃើញភាគដែលអ្នកស្វែងរកទេ
                  </div>
                ) : (
                  (epSearchQuery ? filteredEpisodes : sortedEpisodesForSeason).map((ep, idx) => {
                  const isActive = activeEpisode 
                    ? (activeEpisode.id && ep.id && activeEpisode.id === ep.id) || 
                      (activeEpisode._id && ep._id && activeEpisode._id === ep._id) || 
                      Number(activeEpisode.episodeNumber) === Number(ep.episodeNumber)
                    : false;
                  const isEpVip = isEpisodeVip(ep);
                  const isEpLocked = !isVipUser && isEpVip;
                  return (
                    <button
                      key={`top-sidebar-ep-${ep.episodeNumber}-${idx}`}
                      onClick={() => onEpisodeSelect(ep)}
                      className={`w-full p-2.5 rounded-xl flex items-center gap-3.5 transition-all cursor-pointer border text-left ${
                        isActive
                          ? appTheme === 'light'
                            ? 'bg-zinc-950 border-2 border-zinc-950 text-white shadow-md scale-[1.01] ring-2 ring-zinc-400 z-10'
                            : 'bg-white border-2 border-white text-zinc-950 shadow-[0_0_18px_rgba(255,255,255,0.95)] scale-[1.01] ring-2 ring-white/60 z-10'
                          : appTheme === 'light'
                            ? 'bg-zinc-200 hover:bg-zinc-300 border-zinc-300 text-zinc-800 hover:text-zinc-950'
                            : 'bg-zinc-800 hover:bg-zinc-700 border-zinc-700 text-zinc-300 hover:text-white'
                      }`}
                    >
                      <div className="relative w-24 h-14 rounded-xl overflow-hidden bg-zinc-950 flex-shrink-0 border border-white/15 shadow-sm">
                        <DynamicEpisodeThumbnail 
                          videoUrl={ep.videoUrl || ''} 
                          title={ep.title || series.title} 
                          fallbackUrl={series.coverUrl || ''} 
                          thumbnailUrl={ep.thumbnailUrl || series.coverUrl || ''}
                          episodeNumber={ep.episodeNumber}
                          className="w-full h-full object-cover" 
                        />
                        {isActive && (
                          <div className="absolute inset-0 bg-white/40 flex items-center justify-center border-2 border-white">
                            <Play className="w-5 h-5 fill-black text-black drop-shadow-md" />
                          </div>
                        )}
                        {isEpVip && (
                          <span className="absolute top-1 right-1 px-1.5 py-[1px] rounded bg-gradient-to-r from-amber-400 to-yellow-500 text-zinc-950 text-[8.5px] font-black leading-none flex items-center gap-0.5 shadow-md border border-amber-200">
                            {isEpLocked && <Lock className="w-2 h-2 text-zinc-950 shrink-0" />}
                            <span>VIP</span>
                          </span>
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <div className={`text-sm font-extrabold truncate ${
                            isActive 
                              ? (appTheme === 'light' ? 'text-white' : 'text-zinc-950 font-black') 
                              : (appTheme === 'light' ? 'text-zinc-900' : 'text-white')
                          }`}>
                            {formatEpisodeLabel(ep, 'ភាគទី ')}
                          </div>
                        </div>
                        <div className={`text-xs truncate mt-0.5 ${
                          isActive
                            ? (appTheme === 'light' ? 'text-zinc-300' : 'text-zinc-700 font-extrabold')
                            : (appTheme === 'light' ? 'text-zinc-500' : 'text-zinc-300')
                        }`}>
                          {ep.title && !/^ភាគ(?:\s*ទី)?\s*(\d+|[០-៩]+)(?:\s*(?:[-–—~]|ដល់)\s*(\d+|[០-៩]+))?$/i.test(ep.title.trim()) && !/^Episode\s*\d+$/i.test(ep.title.trim()) && ep.title.trim() !== `ភាគទី ${ep.episodeNumber}` && ep.title.trim() !== `ភាគទី ${toKhmerNum(ep.episodeNumber)}`
                            ? ep.title
                            : series.title}
                        </div>
                      </div>
                    </button>
                  );
                })
              )}
              </div>
            )}
          </div>

          {/* 2. Today's Hot Videos Box - Premium design with stretched-out spacious length */}
          {hotDomainSeries.length > 0 && (
            <div className={`rounded-2xl backdrop-blur-md border overflow-hidden shadow-2xl p-5 sm:p-6 pb-8 flex flex-col transition-all duration-300 ${
              appTheme === 'light'
                ? 'bg-white/80 border-zinc-200 text-zinc-900 shadow-slate-200/50'
                : 'bg-black/70 border-white/20 text-white'
            }`}>
              <div className={`flex items-center justify-between pb-3.5 border-b shrink-0 mb-2 ${
                appTheme === 'light' ? 'border-zinc-200' : 'border-white/10'
              }`}>
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-xl bg-red-500/20 border border-red-500/40 flex items-center justify-center text-red-400 text-base shadow-[0_0_15px_rgba(239,68,68,0.5)]">
                    🔥
                  </div>
                  <h3 className={`text-sm sm:text-base font-black uppercase tracking-wider font-sans ${
                    appTheme === 'light' ? 'text-zinc-900' : 'text-white'
                  }`}>
                    ចក្រភព Hot
                  </h3>
                </div>
                <span className="text-[11px] sm:text-xs text-amber-400 font-mono font-black bg-amber-500/15 border border-amber-500/30 px-3 py-1 rounded-lg">
                  Top 10
                </span>
              </div>

              <div className="space-y-3.5 mt-2">
                {hotDomainSeries.map((s, idx) => (
                  <button
                    key={`top-hot-sidebar-${s.id}`}
                    onClick={() => {
                      if (onSeriesSelect) onSeriesSelect(s);
                    }}
                    className={`w-full flex items-center gap-3.5 p-3 sm:p-3.5 rounded-xl transition-all cursor-pointer text-left group shadow-md border ${
                      appTheme === 'light'
                        ? 'bg-zinc-100/90 hover:bg-zinc-200/80 border-zinc-200 hover:border-amber-500/50'
                        : 'bg-zinc-900/85 hover:bg-zinc-800/95 border-zinc-800 hover:border-amber-500/60'
                    }`}
                  >
                    <div className={`w-8 h-8 rounded-xl font-black text-xs sm:text-sm flex items-center justify-center shrink-0 shadow-md ${
                      idx === 0 ? 'bg-gradient-to-br from-amber-400 to-amber-600 text-zinc-950 font-black shadow-[0_0_12px_rgba(245,158,11,0.6)]' :
                      idx === 1 ? 'bg-gradient-to-br from-zinc-200 to-zinc-400 text-zinc-950 font-black' :
                      idx === 2 ? 'bg-gradient-to-br from-amber-700 to-amber-900 text-white font-black' : 'bg-zinc-800 text-zinc-400'
                    }`}>
                      {toKhmerNum(idx + 1)}
                    </div>
                    <div className="relative w-22 h-14 sm:w-24 sm:h-15 rounded-xl overflow-hidden bg-zinc-950 shrink-0 border border-white/15 shadow-md">
                      <img
                        src={getCachedOrInitialImageSrc(s.coverUrl) || undefined}
                        alt={s.title}
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                        loading="eager"
                        decoding="async"
                        referrerPolicy="no-referrer"
                        onLoad={(e) => {
                          markImageAsLoaded(s.coverUrl, e.currentTarget.currentSrc || e.currentTarget.src);
                        }}
                        onError={(e) => {
                          const target = e.currentTarget;
                          const attempt = Number(target.dataset.attempt || '0');
                          const { nextSrc, nextAttempt } = getNextFallbackImageSrc(s.coverUrl, target.src, attempt);
                          if (nextSrc) {
                            target.dataset.attempt = String(nextAttempt);
                            target.src = nextSrc;
                          }
                        }}
                      />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className={`text-xs sm:text-sm font-black truncate group-hover:text-amber-400 transition-colors leading-tight ${
                        appTheme === 'light' ? 'text-zinc-950' : 'text-white'
                      }`}>
                        {s.title}
                      </div>
                      <div className={`text-[11px] truncate mt-1.5 font-sans flex items-center gap-1.5 ${
                        appTheme === 'light' ? 'text-zinc-500' : 'text-zinc-400'
                      }`}>
                        <span className="truncate">{s.category || 'រឿងភាគ'} · {toKhmerNum(s.episodes?.length || 0)} ភាគ</span>
                        <span className="inline-flex items-center gap-0.5 text-cyan-400 font-mono font-bold shrink-0">
                          · <Eye className="w-3 h-3 shrink-0" /> {formatViewCount(getSeriesTotalViews(s.id === liveSeries.id ? liveSeries : s))}
                        </span>
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}

        </div>
        )}

      </div>
    </div>

      {/* 4. Dedicated Episode Selection Modal / Drawer (ផ្ទាំងជ្រើសរើសភាគងាយស្រួល) */}
      {showEpisodePickerModal && (
        <div 
          className="fixed inset-0 z-[99999] bg-black/85 backdrop-blur-md flex items-end sm:items-center justify-center p-0 sm:p-4 animate-fade-in overscroll-none touch-none select-none"
          onClick={() => setShowEpisodePickerModal(false)}
        >
          <div 
            className={`w-full sm:max-w-4xl md:max-w-5xl lg:max-w-6xl h-[92vh] sm:h-[88vh] max-h-[95vh] rounded-t-3xl sm:rounded-3xl border shadow-2xl flex flex-col overflow-hidden animate-scale-up overscroll-contain touch-auto select-auto ${
              appTheme === 'light'
                ? 'bg-white border-zinc-200 text-zinc-900'
                : 'bg-zinc-950 border-white/10 text-white'
            }`}
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className={`p-4 sm:p-6 border-b flex items-center justify-between gap-3 shrink-0 ${
              appTheme === 'light' ? 'border-zinc-200 bg-zinc-50' : 'border-white/10 bg-zinc-900/50'
            }`}>
              <div className="flex items-center gap-3.5 min-w-0">
                <div className="w-11 h-11 sm:w-13 sm:h-13 rounded-2xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-amber-500 shrink-0 shadow-md">
                  <Layers className="w-6 h-6 sm:w-7 sm:h-7" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-lg sm:text-2xl font-black font-sans truncate">
                    ជ្រើសរើសភាគ (Episode Picker)
                  </h3>
                  <p className="text-xs sm:text-sm text-zinc-400 truncate mt-0.5 font-sans flex items-center gap-1.5 flex-wrap">
                    <span>{series.title}</span>
                    <span>·</span>
                    <span className="text-amber-400 font-bold bg-amber-500/10 px-2 py-0.5 rounded-md border border-amber-500/20">
                      ទំព័រទី {toKhmerNum(safeBatchIndex + 1)}/{toKhmerNum(totalEpisodeBatches)}
                    </span>
                    <span>·</span>
                    <span>សរុប <strong className="text-white">{toKhmerNum(episodesForSelectedSeason.length)}</strong> ភាគ</span>
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setShowEpisodePickerModal(false)}
                className={`p-2.5 rounded-2xl border transition-all cursor-pointer ${
                  appTheme === 'light'
                    ? 'bg-zinc-100 hover:bg-zinc-200 border-zinc-200 text-zinc-700'
                    : 'bg-zinc-900 hover:bg-zinc-800 border-white/10 text-zinc-300 hover:text-white'
                }`}
                title="បិទ"
              >
                <X className="w-6 h-6" />
              </button>
            </div>

            {/* Filter & Batch Navigation Bar */}
            <div className={`p-3.5 sm:p-5 border-b space-y-3.5 shrink-0 ${
              appTheme === 'light' ? 'border-zinc-200 bg-zinc-50/50' : 'border-white/10 bg-zinc-900/30'
            }`}>
              {/* Batch Tabs (1-50, 51-100, etc.) */}
              {totalEpisodeBatches > 1 && (
                <div 
                  className="flex items-center gap-2 overflow-x-auto pb-1 scrollbar-none overscroll-contain touch-pan-x"
                  style={{ WebkitOverflowScrolling: 'touch' }}
                >
                  {Array.from({ length: totalEpisodeBatches }, (_, i) => {
                    const startIdx = i * EPISODES_PER_BATCH;
                    const endIdx = Math.min((i + 1) * EPISODES_PER_BATCH, sortedEpisodesForSeason.length) - 1;
                    const startEpObj = sortedEpisodesForSeason[startIdx];
                    const endEpObj = sortedEpisodesForSeason[endIdx];
                    const startEp = startEpObj ? Number(startEpObj.episodeNumber) : (startIdx + 1);
                    const endEp = endEpObj ? Number(endEpObj.episodeNumber) : (endIdx + 1);
                    const isCurrentBatch = safeBatchIndex === i && !modalEpSearch;
                    return (
                      <button
                        key={`modal-batch-tab-${i}`}
                        type="button"
                        onClick={() => {
                          setModalEpSearch('');
                          setEpisodeBatchIndex(i);
                        }}
                        className={`px-4 py-2 rounded-xl text-xs sm:text-sm font-black font-sans shrink-0 border transition-all cursor-pointer ${
                          isCurrentBatch
                            ? appTheme === 'light'
                              ? 'bg-zinc-950 text-white border-2 border-zinc-950 shadow-md font-black scale-102'
                              : 'bg-white text-zinc-950 border-2 border-white shadow-[0_0_12px_rgba(255,255,255,0.9)] font-black scale-102'
                            : appTheme === 'light'
                              ? 'bg-zinc-200 text-zinc-800 border-zinc-300 hover:bg-zinc-300'
                              : 'bg-zinc-900 text-zinc-300 border-zinc-800 hover:bg-zinc-800 hover:text-white'
                        }`}
                      >
                        ទំព័រទី {toKhmerNum(i + 1)} (ភាគ {toKhmerNum(startEp)} - {toKhmerNum(endEp)})
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Search & Sort Controls */}
              <div className="flex items-center gap-2.5">
                <div className="relative flex-1">
                  <input
                    type="text"
                    placeholder="🔍 ស្វែងរកលេខភាគ (ឧ. ១, ២, 10, 55, 120...)"
                    value={modalEpSearch}
                    onChange={(e) => setModalEpSearch(e.target.value)}
                    className={`w-full pl-10 pr-9 py-2.5 text-xs sm:text-sm font-black rounded-xl border focus:outline-none focus:ring-2 focus:ring-amber-500/50 transition-all font-sans ${
                      appTheme === 'light'
                        ? 'bg-white border-zinc-300 text-zinc-900 placeholder:text-zinc-400'
                        : 'bg-zinc-900/90 border-white/10 text-white placeholder:text-zinc-500'
                    }`}
                  />
                  <Search className="w-4 h-4 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  {modalEpSearch && (
                    <button
                      type="button"
                      onClick={() => setModalEpSearch('')}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-white cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  )}
                </div>

                {/* Sort Toggle */}
                <div className={`flex items-center p-0.5 rounded-xl border shrink-0 ${
                  appTheme === 'light' ? 'bg-zinc-200/70 border-zinc-300' : 'bg-zinc-900 border-white/10'
                }`}>
                  <button
                    type="button"
                    onClick={() => setEpisodeSortOrder('newest')}
                    className={`px-3 py-2 rounded-lg text-xs sm:text-sm font-black transition-all cursor-pointer ${
                      episodeSortOrder === 'newest'
                        ? 'bg-amber-500 text-zinc-950 font-black shadow-xs'
                        : 'text-zinc-400 hover:text-white'
                    }`}
                  >
                    ថ្មីបំផុត
                  </button>
                  <button
                    type="button"
                    onClick={() => setEpisodeSortOrder('oldest')}
                    className={`px-3 py-2 rounded-lg text-xs sm:text-sm font-black transition-all cursor-pointer ${
                      episodeSortOrder === 'oldest'
                        ? 'bg-amber-500 text-zinc-950 font-black shadow-xs'
                        : 'text-zinc-400 hover:text-white'
                    }`}
                  >
                    ចាស់បំផុត
                  </button>
                </div>
              </div>
            </div>

            {/* Episode Buttons Grid Area */}
            <div 
              className="flex-1 overflow-y-auto p-4 sm:p-6 scrollbar-thin overscroll-contain touch-pan-y"
              style={{ WebkitOverflowScrolling: 'touch' }}
            >
              {modalEpisodesList.length === 0 ? (
                <div className="text-center py-16 text-zinc-500 text-sm font-sans italic">
                  រកមិនឃើញភាគដែលអ្នកស្វែងរកទេ
                </div>
              ) : (
                <div className="grid grid-cols-4 xs:grid-cols-5 sm:grid-cols-6 md:grid-cols-8 lg:grid-cols-10 gap-2.5 sm:gap-3.5">
                  {modalEpisodesList.map((ep, idx) => {
                    const isActive = activeEpisode 
                      ? (activeEpisode.id && ep.id && activeEpisode.id === ep.id) || 
                        (activeEpisode._id && ep._id && activeEpisode._id === ep._id) || 
                        Number(activeEpisode.episodeNumber) === Number(ep.episodeNumber)
                      : false;
                    const isEpLocked = !isVipUser && isEpisodeVip(ep);

                    return (
                      <button
                        key={`modal-picker-ep-${ep.episodeNumber}-${idx}`}
                        type="button"
                        onClick={() => {
                          onEpisodeSelect(ep);
                          // Keep modal open until user clicks OK
                        }}
                        className={`h-13 sm:h-16 rounded-2xl font-sans text-sm sm:text-base font-black transition-all border flex flex-col items-center justify-center relative cursor-pointer active:scale-95 shadow-sm group ${
                          isActive
                            ? appTheme === 'light'
                              ? 'bg-zinc-950 text-white border-2 border-zinc-950 shadow-md scale-105 ring-2 ring-zinc-400 z-10 font-black'
                              : 'bg-white text-zinc-950 border-2 border-white shadow-[0_0_16px_rgba(255,255,255,0.95)] scale-105 ring-2 ring-white/60 z-10 font-black'
                            : appTheme === 'light'
                              ? 'bg-zinc-100 hover:bg-zinc-200 border-zinc-200 text-zinc-800 hover:border-zinc-400'
                              : 'bg-zinc-900 hover:bg-zinc-800 border-zinc-800 text-zinc-300 hover:text-white hover:border-zinc-700'
                        }`}
                        title={ep.title || formatEpisodeLabel(ep, 'ភាគទី ')}
                      >
                        <span className={`text-[10px] sm:text-[11px] font-normal leading-none mb-0.5 ${isActive ? (appTheme === 'light' ? 'text-zinc-300' : 'text-zinc-600') : 'text-zinc-400 group-hover:text-amber-400'}`}>
                          ភាគ
                        </span>
                        <span className={`leading-none text-base sm:text-lg font-black ${isActive ? (appTheme === 'light' ? 'text-white' : 'text-zinc-950') : ''}`}>
                          {formatEpisodeShortBadge(ep)}
                        </span>
                        {isEpLocked && (
                          <div className="absolute top-1.5 right-1.5 bg-black/60 p-0.5 rounded">
                            <Lock className="w-3 h-3 text-amber-400" />
                          </div>
                        )}
                        {isActive && (
                          <div className="absolute -bottom-1 w-2.5 h-2.5 bg-amber-400 rounded-full shadow-[0_0_8px_#f59e0b]" />
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Footer */}
            <div className={`p-4 sm:p-5 border-t flex items-center justify-between gap-3 text-xs sm:text-sm shrink-0 ${
              appTheme === 'light' ? 'border-zinc-200 bg-zinc-50' : 'border-white/10 bg-zinc-900/50'
            }`}>
              <div className="text-zinc-400 truncate flex items-center gap-2">
                <span className="text-amber-400 font-bold">ទំព័រទី {toKhmerNum(safeBatchIndex + 1)}/{toKhmerNum(totalEpisodeBatches)}</span>
                <span>·</span>
                {activeEpisode ? (
                  <span>កំពុងជ្រើស៖ <strong className="text-white">ភាគទី {toKhmerNum(activeEpisode.episodeNumber)}</strong></span>
                ) : (
                  <span>សូមជ្រើសរើសភាគណាមួយ</span>
                )}
              </div>
              <button
                type="button"
                onClick={() => setShowEpisodePickerModal(false)}
                className="px-6 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-zinc-950 font-black transition-all cursor-pointer text-xs sm:text-sm active:scale-95 shadow-lg shadow-amber-500/20"
              >
                យល់ព្រម (OK)
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Social Media Share Modal */}
      <ShareModal
        isOpen={showShareModal}
        onClose={() => setShowShareModal(false)}
        title={activeEpisode ? `${series.title} - ភាគទី ${toKhmerNum(activeEpisode.episodeNumber)}` : series.title}
        url={getProductionShareUrl({
          domain: currentDomain,
          seriesId: series.id,
          episodeNumber: activeEpisode?.episodeNumber
        })}
        description={series.description || 'ទស្សនារឿងភាគ និងភាពយន្តគុណភាពខ្ពស់នៅលើ ចក្រភព (Chakrapub)'}
      />
    </div>
  );
}
