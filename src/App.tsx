/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { Component, useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { 
  Search, 
  History,
  LogOut, 
  User, 
  Sparkles,
  RefreshCw,
  Film,
  Sun,
  Moon,
  Bookmark,
  X,
  ChevronRight,
  ChevronLeft,
  ChevronDown,
  Eye,
  EyeOff,
  Clapperboard,
  Tv,
  Swords,
  Flame,
  Mic,
  Bot,
  Zap
} from 'lucide-react';
import { Episode, Series } from './types';
import { getAbsoluteUrl } from './interceptor';
import { toAsciiNum, toKhmerNum, getSeriesTotalViews } from './utils';
import {
  isSubInfoActive,
  mergeSubscriptionStatus,
  isUserVipActive,
  shouldTriggerVipCongratsModal,
  markVipCongratsSeenSilently
} from './utils/vip';
import {
  createAuthSessionGuard,
  advanceAuthSession,
  isAuthSessionValid,
  hasUserProfileChanged,
  normalizeCambodiaLocalPhone,
  sanitizePasswordErrorMessage
} from './utils/authSession';
import VideoPlayer from './components/VideoPlayer';
import ImperialLogo from './components/ImperialLogo';
import SubscriptionModal from './components/SubscriptionModal';
import SavedAndHistoryModal from './components/SavedAndHistoryModal';
import AdminModal from './components/AdminModal';
import { PWAInstallBanner } from './components/PWAInstallBanner';
import { SeriesCard, triggerSharedViewportCheck } from './components/SeriesCard';
import { prewarmImage } from './utils/imageCache';
import { CinematicHeroCarousel } from './components/CinematicHeroCarousel';
import { AlphabetFilterBar } from './components/AlphabetFilterBar';
import {
  sortSeriesOptimally,
  matchesAlphabetFilter,
  CatalogSortMode,
  UNIFIED_GENRE_CATEGORIES,
  KHMER_DUBBED_CATEGORIES,
  KHMER_SUB_GENRES,
  DOMAIN_CATEGORIES,
  getSeriesDomain,
  getSeriesForDomainAndCategory,
  isFakeSeedSeries,
  filterOutFakeSeedSeries
} from './utils/catalog';

export {
  UNIFIED_GENRE_CATEGORIES,
  KHMER_DUBBED_CATEGORIES,
  KHMER_SUB_GENRES,
  DOMAIN_CATEGORIES,
  getSeriesDomain,
  getSeriesForDomainAndCategory,
  isFakeSeedSeries,
  filterOutFakeSeedSeries
};
import { defaultSeriesList } from './defaultSeries';
import { motion } from 'motion/react';
import confetti from 'canvas-confetti';
// @ts-ignore
import harborSunsetBg from './assets/images/harbor_sunset_bg_1783800269944.jpg';
// @ts-ignore
import registerMagicBg from './assets/images/register_magic_bg_1783800667369.jpg';
// @ts-ignore
import profileSnowyBg from './assets/images/profile_snowy_bg_1783800683869.jpg';

// Custom Category Shelf Component that handles auto-step sliding, infinite loop back to start, and left/right navigation buttons matching user reference video
interface CategoryPosterShelfProps {
  title: string;
  count: number;
  children: React.ReactNode;
  appTheme?: 'light' | 'dark' | 'cosmic';
  dividerGradient?: string;
  badgeClass?: string;
  onViewAll?: () => void;
}

const CategoryPosterShelf: React.FC<CategoryPosterShelfProps> = ({
  title,
  count,
  children,
  appTheme,
  dividerGradient = 'from-red-600 via-purple-600 to-blue-600/40',
  badgeClass,
  onViewAll
}) => {
  const containerRef = useRef<HTMLDivElement>(null);

  const scrollShelf = (direction: 'left' | 'right') => {
    const el = containerRef.current;
    if (!el) return;
    const distance = Math.max(240, Math.floor(el.clientWidth * 0.75));
    el.scrollBy({
      left: direction === 'left' ? -distance : distance,
      behavior: 'smooth'
    });
  };

  return (
    <div className="space-y-3 sm:space-y-4 pb-3">
      {/* Shelf Header with Title on Left, Total Series Badge, and Optional View All Action */}
      <div className="flex items-center justify-between pl-1 pt-1 pr-1 flex-wrap gap-2">
        <div className="flex items-center gap-2.5 flex-wrap">
          <h3 className={`text-base sm:text-lg md:text-xl font-extrabold tracking-wide font-sans flex items-center gap-1.5 ${
            appTheme === 'light' ? 'text-zinc-900' : 'text-white'
          }`}>
            <span>{title}</span>
          </h3>
          <span className={`px-2.5 py-0.5 rounded-lg text-xs font-sans font-extrabold border tabular-nums ${
            badgeClass
              ? badgeClass
              : appTheme === 'light'
                ? 'bg-amber-500/15 text-amber-800 border-amber-500/35'
                : 'bg-amber-500/15 text-amber-300 border-amber-500/35 shadow-xs'
          }`}>
            សរុប {count} រឿង
          </span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {count > 3 && (
            <div className="hidden sm:flex items-center gap-1">
              <button
                type="button"
                onClick={() => scrollShelf('left')}
                aria-label="រំកិលទៅឆ្វេង"
                className={`w-7 h-7 rounded-lg flex items-center justify-center transition-colors cursor-pointer ${
                  appTheme === 'light'
                    ? 'bg-zinc-200/80 hover:bg-zinc-300 text-zinc-700'
                    : 'bg-zinc-900/90 hover:bg-zinc-800 text-zinc-300 border border-white/10'
                }`}
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => scrollShelf('right')}
                aria-label="រំកិលទៅស្តាំ"
                className={`w-7 h-7 rounded-lg flex items-center justify-center transition-colors cursor-pointer ${
                  appTheme === 'light'
                    ? 'bg-zinc-200/80 hover:bg-zinc-300 text-zinc-700'
                    : 'bg-zinc-900/90 hover:bg-zinc-800 text-zinc-300 border border-white/10'
                }`}
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          )}
          {onViewAll && (
            <button
              type="button"
              onClick={onViewAll}
              className={`inline-flex items-center gap-0.5 sm:gap-1 text-[11px] sm:text-xs font-extrabold font-sans px-2 sm:px-2.5 py-1 rounded-lg transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                appTheme === 'light'
                  ? 'text-zinc-700 hover:text-zinc-950 bg-zinc-200/70 hover:bg-zinc-200'
                  : 'text-zinc-300 hover:text-white bg-zinc-900/80 hover:bg-zinc-800 border border-white/10'
              }`}
            >
              <span>មើលទាំងអស់</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Section-Themed Divider Line */}
      <div className="relative h-[2px] w-full mt-1 mb-2.5 sm:mb-3">
        <div className={`absolute inset-0 bg-gradient-to-r ${dividerGradient} rounded-full opacity-75`} />
      </div>

      {/* Posters Horizontal Scroll Container with native iOS/Android touch momentum scrolling */}
      <div className="relative group/row">
        <div 
          ref={containerRef}
          className="flex overflow-x-auto gap-2 sm:gap-2.5 pb-2 w-full select-none scrollbar-none touch-auto"
          style={{
            scrollbarWidth: 'none',
            msOverflowStyle: 'none',
            WebkitOverflowScrolling: 'touch',
            touchAction: 'pan-x pan-y'
          }}
        >
          {children}
        </div>
      </div>
    </div>
  );
};

export type DomainTab = 'movie' | 'series' | 'anime' | 'donghua' | 'recap' | 'ai';

export const DOMAIN_TABS: { 
  id: DomainTab; 
  label: string; 
  icon: React.ReactNode; 
  badgeColor: string; 
  description: string;
  subLabel: string;
}[] = [
  { 
    id: 'ai', 
    label: 'រឿងអេអាយ', 
    icon: <Bot className="w-3.5 h-3.5" />, 
    badgeColor: 'from-teal-500 via-cyan-500 to-sky-600', 
    description: 'រឿងបង្កើតដោយបច្ចេកវិទ្យាអេអាយ (AI Stories)',
    subLabel: 'រឿងអេអាយ'
  },
  { 
    id: 'series', 
    label: 'រឿងនិយាយខ្មែរ', 
    icon: <Tv className="w-3.5 h-3.5" />, 
    badgeColor: 'from-blue-600 via-indigo-600 to-purple-600', 
    description: 'រឿងភាគនិយាយខ្មែរគ្រប់ប្រភេទ',
    subLabel: 'រឿងនិយាយខ្មែរ'
  },
  { 
    id: 'recap', 
    label: 'សម្រាយរឿង', 
    icon: <Mic className="w-3.5 h-3.5" />, 
    badgeColor: 'from-violet-600 via-purple-600 to-fuchsia-600', 
    description: 'សម្រាយរឿងភាគ និងភាពយន្ត',
    subLabel: 'សម្រាយ'
  }
];

export const DOMAIN_THEME_STYLES: Record<DomainTab, {
  titleColor: string;
  activeTitleColor: string;
  subTitleColor: string;
  activeSubTitleColor: string;
  activeBorder: string;
  activeRing: string;
  activeShadow: string;
  activeBgOverlay: string;
  activeTextColor: string;
  activeDotColor: string;
  activeAuraGradient: string;
  hoverBorder: string;
  activeCategoryBtn: string;
  scrollBtn: string;
}> = {
  movie: {
    titleColor: 'text-rose-400',
    activeTitleColor: 'text-rose-200 drop-shadow-[0_0_10px_rgba(244,63,94,0.9)]',
    subTitleColor: 'text-rose-200/90',
    activeSubTitleColor: 'text-rose-100 font-bold',
    activeBorder: 'border-rose-400',
    activeRing: 'ring-2 ring-rose-400/90',
    activeShadow: 'shadow-[0_0_30px_rgba(244,63,94,0.85),0_0_60px_rgba(244,63,94,0.4)]',
    activeBgOverlay: 'bg-rose-950/40',
    activeTextColor: 'text-rose-300',
    activeDotColor: 'bg-rose-400 shadow-[0_0_10px_rgba(244,63,94,1)]',
    activeAuraGradient: 'from-rose-500 via-red-500 to-amber-500',
    hoverBorder: 'hover:border-rose-400/70',
    activeCategoryBtn: 'bg-gradient-to-r from-rose-600 to-red-500 text-white shadow-lg shadow-rose-600/30 font-black',
    scrollBtn: 'bg-rose-500 text-white shadow-rose-500/40 border-rose-300/50',
  },
  series: {
    titleColor: 'text-amber-400',
    activeTitleColor: 'text-amber-200 drop-shadow-[0_0_10px_rgba(251,191,36,0.9)]',
    subTitleColor: 'text-amber-200/90',
    activeSubTitleColor: 'text-amber-100 font-bold',
    activeBorder: 'border-amber-400',
    activeRing: 'ring-2 ring-amber-300/90',
    activeShadow: 'shadow-[0_0_30px_rgba(251,191,36,0.85),0_0_60px_rgba(251,191,36,0.4)]',
    activeBgOverlay: 'bg-amber-950/40',
    activeTextColor: 'text-amber-300',
    activeDotColor: 'bg-amber-400 shadow-[0_0_10px_rgba(251,191,36,1)]',
    activeAuraGradient: 'from-amber-400 via-yellow-400 to-orange-500',
    hoverBorder: 'hover:border-amber-400/70',
    activeCategoryBtn: 'bg-gradient-to-r from-amber-500 to-yellow-400 text-black shadow-lg shadow-amber-500/30 font-black',
    scrollBtn: 'bg-amber-500 text-black shadow-amber-500/40 border-amber-300/50',
  },
  anime: {
    titleColor: 'text-pink-400',
    activeTitleColor: 'text-pink-200 drop-shadow-[0_0_10px_rgba(236,72,153,0.9)]',
    subTitleColor: 'text-pink-200/90',
    activeSubTitleColor: 'text-pink-100 font-bold',
    activeBorder: 'border-pink-400',
    activeRing: 'ring-2 ring-pink-400/90',
    activeShadow: 'shadow-[0_0_30px_rgba(236,72,153,0.85),0_0_60px_rgba(236,72,153,0.4)]',
    activeBgOverlay: 'bg-pink-950/40',
    activeTextColor: 'text-pink-300',
    activeDotColor: 'bg-pink-400 shadow-[0_0_10px_rgba(236,72,153,1)]',
    activeAuraGradient: 'from-pink-500 via-rose-400 to-fuchsia-500',
    hoverBorder: 'hover:border-pink-400/70',
    activeCategoryBtn: 'bg-gradient-to-r from-pink-600 to-rose-500 text-white shadow-lg shadow-pink-600/30 font-black',
    scrollBtn: 'bg-pink-500 text-white shadow-pink-500/40 border-pink-300/50',
  },
  donghua: {
    titleColor: 'text-emerald-400',
    activeTitleColor: 'text-emerald-200 drop-shadow-[0_0_10px_rgba(52,211,153,0.9)]',
    subTitleColor: 'text-emerald-200/90',
    activeSubTitleColor: 'text-emerald-100 font-bold',
    activeBorder: 'border-emerald-400',
    activeRing: 'ring-2 ring-emerald-300/90',
    activeShadow: 'shadow-[0_0_30px_rgba(52,211,153,0.85),0_0_60px_rgba(52,211,153,0.4)]',
    activeBgOverlay: 'bg-emerald-950/40',
    activeTextColor: 'text-emerald-300',
    activeDotColor: 'bg-emerald-400 shadow-[0_0_10px_rgba(52,211,153,1)]',
    activeAuraGradient: 'from-emerald-400 via-teal-400 to-cyan-400',
    hoverBorder: 'hover:border-emerald-400/70',
    activeCategoryBtn: 'bg-gradient-to-r from-emerald-500 to-teal-400 text-black shadow-lg shadow-emerald-500/30 font-black',
    scrollBtn: 'bg-emerald-500 text-black shadow-emerald-500/40 border-emerald-300/50',
  },
  recap: {
    titleColor: 'text-purple-400',
    activeTitleColor: 'text-purple-200 drop-shadow-[0_0_10px_rgba(168,85,247,0.9)]',
    subTitleColor: 'text-purple-200/90',
    activeSubTitleColor: 'text-purple-100 font-bold',
    activeBorder: 'border-purple-400',
    activeRing: 'ring-2 ring-purple-300/90',
    activeShadow: 'shadow-[0_0_30px_rgba(168,85,247,0.85),0_0_60px_rgba(168,85,247,0.4)]',
    activeBgOverlay: 'bg-purple-950/40',
    activeTextColor: 'text-purple-300',
    activeDotColor: 'bg-purple-400 shadow-[0_0_10px_rgba(168,85,247,1)]',
    activeAuraGradient: 'from-purple-500 via-violet-400 to-fuchsia-500',
    hoverBorder: 'hover:border-purple-400/70',
    activeCategoryBtn: 'bg-gradient-to-r from-purple-600 to-fuchsia-500 text-white shadow-lg shadow-purple-600/30 font-black',
    scrollBtn: 'bg-purple-500 text-white shadow-purple-500/40 border-purple-300/50',
  },
  ai: {
    titleColor: 'text-cyan-400',
    activeTitleColor: 'text-cyan-200 drop-shadow-[0_0_10px_rgba(34,211,238,0.9)]',
    subTitleColor: 'text-cyan-200/90',
    activeSubTitleColor: 'text-cyan-100 font-bold',
    activeBorder: 'border-cyan-400',
    activeRing: 'ring-2 ring-cyan-300/90',
    activeShadow: 'shadow-[0_0_30px_rgba(34,211,238,0.85),0_0_60px_rgba(34,211,238,0.4)]',
    activeBgOverlay: 'bg-cyan-950/40',
    activeTextColor: 'text-cyan-300',
    activeDotColor: 'bg-cyan-400 shadow-[0_0_10px_rgba(34,211,238,1)]',
    activeAuraGradient: 'from-cyan-400 via-sky-400 to-teal-400',
    hoverBorder: 'hover:border-cyan-400/70',
    activeCategoryBtn: 'bg-gradient-to-r from-cyan-500 to-sky-400 text-black shadow-lg shadow-cyan-500/30 font-black',
    scrollBtn: 'bg-cyan-500 text-black shadow-cyan-500/40 border-cyan-300/50',
  },
};

export const DOMAIN_SIGNATURE_PROFILES: Record<DomainTab, {
  kicker: string;
  headline: string;
  tagline: string;
  highlights: string[];
  bannerGradientDark: string;
  bannerGradientLight: string;
  borderClass: string;
  accentTextClass: string;
  badgeClass: string;
  ctaClass: string;
  dividerGradient: string;
}> = {
  ai: {
    kicker: '🤖 ពិភពបច្ចេកវិទ្យាភាពយន្តជំនាន់ថ្មី',
    headline: 'អាណាចក្ររឿងអេអាយ (AI Cinema Realm)',
    tagline: 'បទពិសោធន៍ទស្សនារឿងបង្កើតដោយបច្ចេកវិទ្យា AI កម្រិតរូបភាព 3D/4K ដ៏រស់រវើក និងសាច់រឿងប្លែកជក់ចិត្ត។',
    highlights: ['រូបភាព AI ច្បាស់កម្រិត 4K', 'សាច់រឿងអច្ឆរិយៈប្លែកពីគេ', 'បញ្ចូលសំឡេងខ្មែររស់រវើក'],
    bannerGradientDark: 'from-teal-950/90 via-cyan-950/75 to-slate-950/95',
    bannerGradientLight: 'from-cyan-50 via-teal-50/80 to-white',
    borderClass: 'border-cyan-500/40',
    accentTextClass: 'text-cyan-300',
    badgeClass: 'bg-cyan-500/15 text-cyan-300 border-cyan-500/35',
    ctaClass: 'bg-gradient-to-r from-cyan-500 to-teal-400 hover:from-cyan-400 hover:to-teal-300 text-black shadow-cyan-500/25',
    dividerGradient: 'from-cyan-400 via-teal-500 to-sky-600/30',
  },
  series: {
    kicker: '🎙️ មហាអាណាចក្ររឿងភាគពេញនិយម',
    headline: 'រឿងនិយាយខ្មែរ (Imperial Khmer Dubbed)',
    tagline: 'ប្រមូលផ្ដុំរឿងភាគនិយាយខ្មែរគ្រប់ទម្រង់ ទាំងរឿងបុរាណ វាយប្រហារ បណ្ដុះធាតុ និង Donghua 3D/2D សំឡេងពិរោះច្បាស់។',
    highlights: ['បញ្ចូលសំឡេងខ្មែរសុទ្ធ ១០០%', 'គ្រប់ប្រភេទរឿង 3D/2D & រឿងភាគ', 'អាប់ដេតភាគថ្មីៗជាប្រចាំ'],
    bannerGradientDark: 'from-amber-950/85 via-yellow-950/60 to-zinc-950/95',
    bannerGradientLight: 'from-amber-50 via-yellow-50/80 to-white',
    borderClass: 'border-amber-500/45',
    accentTextClass: 'text-amber-300',
    badgeClass: 'bg-amber-500/15 text-amber-300 border-amber-500/40',
    ctaClass: 'bg-gradient-to-r from-amber-500 to-yellow-400 hover:from-amber-400 hover:to-yellow-300 text-black shadow-amber-500/25',
    dividerGradient: 'from-amber-400 via-orange-500 to-yellow-500/30',
  },
  donghua: {
    kicker: '🐉 ពិភពអមតៈ និងមហិទ្ធិឫទ្ធិ',
    headline: 'គំនូរជីវចលចិន 3D (Donghua Immortal Realm)',
    tagline: 'ជក់ចិត្តជាមួយពិភពបណ្ដុះធាតុ យុទ្ធសិល្ប៍ និងសង្គ្រាមទេពនិยายចិន 3D កម្រិតក្រាហ្វិកដ៏អស្ចារ្យ។',
    highlights: ['បណ្ដុះធាតុ & យុទ្ធសិល្ប៍កំពូល', 'ក្រាហ្វិក 3D ចលនារស់រវើក', 'សាច់រឿងវែងជក់ចិត្តគ្រប់រដូវកាល'],
    bannerGradientDark: 'from-emerald-950/90 via-teal-950/75 to-zinc-950/95',
    bannerGradientLight: 'from-emerald-50 via-teal-50/80 to-white',
    borderClass: 'border-emerald-500/40',
    accentTextClass: 'text-emerald-300',
    badgeClass: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35',
    ctaClass: 'bg-gradient-to-r from-emerald-500 to-teal-400 hover:from-emerald-400 hover:to-teal-300 text-black shadow-emerald-500/25',
    dividerGradient: 'from-emerald-400 via-teal-500 to-cyan-500/30',
  },
  anime: {
    kicker: '⚔️ ពិភពគំនូរជីវចលជប៉ុនដ៏រំភើប',
    headline: 'អានីមេជប៉ុន (Japanese Anime Arena)',
    tagline: 'រំភើបញាប់ញ័រជាមួយរឿង Anime ជប៉ុនល្បីៗ ទាំងប្រភេទ Shonen វាយប្រហារ វេទមន្ត និងការចាប់ជាតិថ្មី (Isekai)។',
    highlights: ['Shonen វាយប្រហារកក្រើក', 'Isekai & ពិភពវេទមន្ត', 'សាច់រឿង Anime ជប៉ុនល្បីៗ'],
    bannerGradientDark: 'from-pink-950/85 via-rose-950/70 to-zinc-950/95',
    bannerGradientLight: 'from-pink-50 via-rose-50/80 to-white',
    borderClass: 'border-pink-500/40',
    accentTextClass: 'text-pink-300',
    badgeClass: 'bg-pink-500/15 text-pink-300 border-pink-500/35',
    ctaClass: 'bg-gradient-to-r from-pink-500 to-rose-500 hover:from-pink-400 hover:to-rose-400 text-white shadow-pink-500/25',
    dividerGradient: 'from-pink-500 via-rose-500 to-fuchsia-500/30',
  },
  movie: {
    kicker: '🎬 រោងភាពយន្តខ្នាតធំប្រចាំគ្រួសារ',
    headline: 'ភាពយន្តចម្រុះ (Grand Multiple Movie)',
    tagline: 'ទស្សនាភាពយន្តខ្នាតធំចម្រុះគ្រប់រសជាតិ សាច់រឿងចប់ពេញមួយរឿងភ្លាមៗ ជាមួយកម្រិតរូបភាព និងសំឡេងច្បាស់ត្រជាក់ភ្នែក។',
    highlights: ['សាច់រឿងចប់ពេញក្នុង ១ ភាគ', 'កម្រិតរូបភាពច្បាស់ HD / 4K', 'សកម្មភាព ផ្សងព្រេង & រន្ធត់'],
    bannerGradientDark: 'from-rose-950/90 via-red-950/70 to-zinc-950/95',
    bannerGradientLight: 'from-rose-50 via-amber-50/70 to-white',
    borderClass: 'border-rose-500/45',
    accentTextClass: 'text-rose-300',
    badgeClass: 'bg-rose-500/15 text-rose-300 border-rose-500/35',
    ctaClass: 'bg-gradient-to-r from-rose-600 to-amber-500 hover:from-rose-500 hover:to-amber-400 text-white shadow-rose-500/25',
    dividerGradient: 'from-rose-500 via-red-500 to-amber-500/30',
  },
  recap: {
    kicker: '🎧 ស្ទូឌីយោសម្រាយរឿងខ្លីខ្លឹម',
    headline: 'សម្រាយរឿង (Express Story Recap)',
    tagline: 'ស្ដាប់និងទស្សនាការសម្រាយសាច់រឿងភាគ និងភាពយន្តល្បីៗ យ៉ាងក្បោះក្បាយ ងាយយល់ និងចំណេញពេលវេលា។',
    highlights: ['សម្រាយសាច់រឿងខ្លីខ្លឹមងាយយល់', 'សំឡេងអធិប្បាយច្បាស់ពីរោះ', 'ប្រមូលផ្ដុំរឿងល្បីៗជក់ចិត្ត'],
    bannerGradientDark: 'from-purple-950/90 via-violet-950/75 to-zinc-950/95',
    bannerGradientLight: 'from-purple-50 via-fuchsia-50/80 to-white',
    borderClass: 'border-purple-500/40',
    accentTextClass: 'text-purple-300',
    badgeClass: 'bg-purple-500/15 text-purple-300 border-purple-500/35',
    ctaClass: 'bg-gradient-to-r from-purple-600 to-fuchsia-500 hover:from-purple-500 hover:to-fuchsia-400 text-white shadow-purple-500/25',
    dividerGradient: 'from-purple-500 via-violet-500 to-fuchsia-500/30',
  },
};

export const DOMAIN_FIREWORK_COLORS: Record<DomainTab, string[]> = {
  movie: ['#f43f5e', '#ef4444', '#fb923c', '#f59e0b', '#ffffff', '#fda4af'],
  series: ['#fbbf24', '#f59e0b', '#d97706', '#fef08a', '#ffffff', '#fde68a'],
  anime: ['#ec4899', '#f43f5e', '#a855f7', '#fbcfe8', '#ffffff', '#fb7185'],
  donghua: ['#10b981', '#06b6d4', '#14b8a6', '#6ee7b7', '#ffffff', '#34d399'],
  recap: ['#a855f7', '#8b5cf6', '#d946ef', '#e9d5ff', '#ffffff', '#c084fc'],
  ai: ['#06b6d4', '#0ea5e9', '#38bdf8', '#a5f3fc', '#ffffff', '#22d3ee'],
};

export const shootSectionFireworks = (domain: DomainTab, event?: React.MouseEvent) => {
  try {
    const colors = DOMAIN_FIREWORK_COLORS[domain] || DOMAIN_FIREWORK_COLORS.movie;
    let originX = 0.5;
    let originY = 0.35;
    if (event && event.clientX && event.clientY) {
      originX = Math.max(0.1, Math.min(0.9, event.clientX / window.innerWidth));
      originY = Math.max(0.08, Math.min(0.92, event.clientY / window.innerHeight));
    }

    // Lightweight subtle burst for fast zero-lag tab response
    confetti({
      particleCount: 15,
      spread: 50,
      startVelocity: 25,
      origin: { x: originX, y: originY },
      colors,
      ticks: 100,
      gravity: 1.0,
      scalar: 0.8,
      disableForReducedMotion: true,
    });
  } catch (err) {
    console.warn('Fireworks trigger:', err);
  }
};


interface VideoPlayerErrorBoundaryProps {
  children: React.ReactNode;
  onReset: () => void;
}

interface VideoPlayerErrorBoundaryState {
  hasError: boolean;
  error: Error | null;
}

class VideoPlayerErrorBoundary extends Component<VideoPlayerErrorBoundaryProps, VideoPlayerErrorBoundaryState> {
  props: VideoPlayerErrorBoundaryProps;
  state: VideoPlayerErrorBoundaryState = {
    hasError: false,
    error: null,
  };

  constructor(props: VideoPlayerErrorBoundaryProps) {
    super(props);
    this.props = props;
  }

  static getDerivedStateFromError(error: Error): VideoPlayerErrorBoundaryState {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error('[VideoPlayer Boundary Catch]:', error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="w-full min-h-[60vh] flex flex-col items-center justify-center p-6 text-center bg-zinc-950 text-white rounded-2xl my-4 mx-auto max-w-lg border border-zinc-850 shadow-2xl">
          <div className="w-14 h-14 rounded-full bg-red-500/10 border border-red-500/20 flex items-center justify-center mb-4 text-red-400">
            <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="12" cy="12" r="10" />
              <line x1="12" y1="8" x2="12" y2="12" />
              <line x1="12" y1="16" x2="12.01" y2="16" />
            </svg>
          </div>
          <h3 className="text-base font-bold text-red-400 mb-2 font-sans">
            មានបញ្ហាក្នុងការផ្ទុកទំព័រចាក់វីដេអូ
          </h3>
          <p className="text-xs text-zinc-400 mb-6 font-sans leading-relaxed max-w-xs">
            មិនអាចផ្ទុកទិន្នន័យរឿងនេះបានទេនៅពេលនេះ។ សូមចុចប៊ូតុងខាងក្រោមដើម្បីត្រឡប់ទៅទំព័រដើមវិញ។
          </p>
          <button
            onClick={() => {
              (this as any).setState({ hasError: false, error: null });
              this.props.onReset();
            }}
            className="px-5 py-2.5 bg-gradient-to-r from-red-600 to-amber-600 hover:from-red-500 hover:to-amber-500 text-white text-xs font-black rounded-xl cursor-pointer transition-all shadow-lg active:scale-95"
          >
            ត្រឡប់ទៅទំព័រដើម (Back to Home)
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

export default function App() {
  // Shortcut Keys protection for F12 / DevTools
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // F12 (keyCode 123)
      if (e.keyCode === 123 || e.key === 'F12') {
        e.preventDefault();
        return false;
      }

      // Ctrl + Shift + I / J / C (keyCode 73, 74, 67)
      if (e.ctrlKey && e.shiftKey && (e.keyCode === 73 || e.keyCode === 74 || e.keyCode === 67 || e.key === 'I' || e.key === 'J' || e.key === 'C' || e.key === 'i' || e.key === 'j' || e.key === 'c')) {
        e.preventDefault();
        return false;
      }

      // Mac Cmd + Option + I / J / C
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

  // Authentication & Session States
  const [googleUser, setGoogleUser] = useState<{ email: string; name: string; picture: string; phone?: string; chakraId?: string; pictureLastUpdatedAt?: string; adminToken?: string } | null>(() => {
    try {
      const savedUser = localStorage.getItem('chakrapp_google_user');
      if (savedUser) {
        const u = JSON.parse(savedUser);
        if (u?.subscriptionInfo && !isSubInfoActive(u.subscriptionInfo)) {
          u.isVip = false;
          u.isSubscribed = false;
          u.subscriptionStatus = 'none';
          u.subscriptionInfo = { status: 'none', expiresAt: '', timeLeftSeconds: 0 };
        }
        return u;
      }
    } catch (e) {}
    return null;
  });
  const [userId, setUserId] = useState<string>(() => {
    try {
      const savedUser = localStorage.getItem('chakrapp_google_user');
      if (savedUser) {
        const u = JSON.parse(savedUser);
        const uid = u.email || u.phone || u.id || '';
        if (uid) return uid;
      }
      let anonId = localStorage.getItem('chakrapp_anon_id');
      if (!anonId || !anonId.startsWith('anon-')) {
        anonId = 'anon-' + Math.floor(100000 + Math.random() * 900000);
        localStorage.setItem('chakrapp_anon_id', anonId);
      }
      return anonId;
    } catch (e) {}
    return 'anon-100000';
  });
  const [username, setUsername] = useState<string>(() => {
    try {
      const savedUser = localStorage.getItem('chakrapp_google_user');
      if (savedUser) {
        const u = JSON.parse(savedUser);
        return u.name || 'ភ្ញៀវសាកល្បង';
      }
      return localStorage.getItem('chakrapp_username') || 'ភ្ញៀវសាកល្បង';
    } catch (e) {}
    return 'ភ្ញៀវសាកល្បង';
  });

  // Session Version Guard to prevent stale in-flight profile/subscription responses from jumping back after logout or user switch
  const authSessionRef = useRef(createAuthSessionGuard(googleUser?.email || ''));
  const lastProfileSyncTsRef = useRef<number>(0);
  const lastClientVipActivationMsRef = useRef<number>((() => {
    try {
      const saved = sessionStorage.getItem('chakrapp_last_vip_activation_ms');
      return saved ? Number(saved) || 0 : 0;
    } catch (_) {
      return 0;
    }
  })());

  const refreshUserProfile = useCallback(async (email: string, force = false) => {
    try {
      if (!email || !localStorage.getItem('chakrapp_google_user')) return;
      const now = Date.now();
      if (!force && now - lastProfileSyncTsRef.current < 4000) return;
      lastProfileSyncTsRef.current = now;

      const capturedVersion = authSessionRef.current.version;
      if (!isAuthSessionValid(authSessionRef.current, capturedVersion, email)) return;

      const [res, localSubRes] = await Promise.all([
        fetch(`/api/auth/me?email=${encodeURIComponent(email)}`).catch(() => null),
        fetch(`/api/subscription-status?userId=${encodeURIComponent(email)}&userEmail=${encodeURIComponent(email)}`).catch(() => null)
      ]);

      if (!localStorage.getItem('chakrapp_google_user') || !isAuthSessionValid(authSessionRef.current, capturedVersion, email)) return;

      let localSubInfo: any = null;
      let hasAuthoritativeLocalSub = false;
      if (localSubRes && localSubRes.ok) {
        const localSubData = await localSubRes.json().catch(() => null);
        if (localSubData?.subscriptionInfo) {
          localSubInfo = localSubData.subscriptionInfo;
          hasAuthoritativeLocalSub = true;
        }
      }

      if (!localStorage.getItem('chakrapp_google_user') || !isAuthSessionValid(authSessionRef.current, capturedVersion, email)) return;

      if (res && res.ok) {
        const data = await res.json().catch(() => null);
        if (!localStorage.getItem('chakrapp_google_user') || !isAuthSessionValid(authSessionRef.current, capturedVersion, email)) return;
        if (data && data.success) {
          const serverSub = isSubInfoActive(localSubInfo)
            ? localSubInfo
            : isSubInfoActive(data.subscriptionInfo)
              ? data.subscriptionInfo
              : hasAuthoritativeLocalSub
                ? localSubInfo
                : data.subscriptionInfo;
          const isWithinActivationGrace =
            Date.now() - lastClientVipActivationMsRef.current < 45_000 &&
            isSubInfoActive(subStatusRef.current);
          const bestSub = isSubInfoActive(serverSub)
            ? mergeSubscriptionStatus(serverSub, subStatusRef.current, null)
            : isWithinActivationGrace
              ? mergeSubscriptionStatus(subStatusRef.current, null, null)
              : {
                  status: (serverSub?.status === 'expired' ? 'expired' : 'none') as 'active' | 'expired' | 'none',
                  expiresAt: serverSub?.expiresAt || '',
                  timeLeftSeconds: 0
                };

          const isVipNow = isSubInfoActive(bestSub);
          const freshUser: any = {
            email: data.email,
            name: data.name,
            picture: data.picture,
            phone: data.phone,
            chakraId: data.chakraId,
            pictureLastUpdatedAt: data.pictureLastUpdatedAt,
            adminToken: data.adminToken,
            isVip: isVipNow,
            isSubscribed: isVipNow,
            subscriptionStatus: bestSub.status,
            subscriptionInfo: bestSub
          };

          if (!localStorage.getItem('chakrapp_google_user') || !isAuthSessionValid(authSessionRef.current, capturedVersion, email)) return;
          setGoogleUser(prev => {
            if (!prev || !isAuthSessionValid(authSessionRef.current, capturedVersion, email)) return prev;
            if (!hasUserProfileChanged(prev, freshUser)) return prev;
            try {
              localStorage.setItem('chakrapp_google_user', JSON.stringify(freshUser));
            } catch (_) {}
            return freshUser;
          });
          setUserId(prev => (prev === freshUser.email ? prev : freshUser.email));
          setUsername(prev => (prev === freshUser.name ? prev : freshUser.name));

          setSubStatus(prev => (prev.status === bestSub.status && prev.expiresAt === bestSub.expiresAt ? prev : bestSub));
          subStatusRef.current = bestSub;
          try {
            if (isVipNow) {
              localStorage.setItem('chakrapp_cached_sub', JSON.stringify(bestSub));
            } else {
              localStorage.removeItem('chakrapp_cached_sub');
            }
          } catch (_) {}

          if (isVipNow) {
            markVipCongratsSeenSilently(freshUser.email, bestSub, localStorage);
            setShowSubscriptionModal(false);
          }
        }
      } else if (hasAuthoritativeLocalSub) {
        if (!localStorage.getItem('chakrapp_google_user') || !isAuthSessionValid(authSessionRef.current, capturedVersion, email)) return;
        if (isSubInfoActive(localSubInfo)) {
          const bestSub = mergeSubscriptionStatus(localSubInfo, null, null);
          setSubStatus(prev => (prev.status === bestSub.status && prev.expiresAt === bestSub.expiresAt ? prev : bestSub));
          subStatusRef.current = bestSub;
          try {
            localStorage.setItem('chakrapp_cached_sub', JSON.stringify(bestSub));
          } catch (_) {}
          markVipCongratsSeenSilently(email, bestSub, localStorage);
          setShowSubscriptionModal(false);
        } else {
          if (Date.now() - lastClientVipActivationMsRef.current < 60_000 && isSubInfoActive(subStatusRef.current)) {
            return;
          }
          const revokedSub = {
            status: (localSubInfo?.status === 'expired' ? 'expired' : 'none') as 'active' | 'expired' | 'none',
            expiresAt: '',
            timeLeftSeconds: 0
          };
          setSubStatus(prev => (prev.status === revokedSub.status && !prev.expiresAt ? prev : revokedSub));
          subStatusRef.current = revokedSub;
          try {
            localStorage.removeItem('chakrapp_cached_sub');
          } catch (_) {}
          setGoogleUser((prev: any) => {
            if (!prev || !localStorage.getItem('chakrapp_google_user') || !isAuthSessionValid(authSessionRef.current, capturedVersion, email)) return prev;
            const updated = {
              ...prev,
              isVip: false,
              isSubscribed: false,
              subscriptionStatus: revokedSub.status,
              subscriptionInfo: revokedSub
            };
            if (!hasUserProfileChanged(prev, updated)) return prev;
            try {
              localStorage.setItem('chakrapp_google_user', JSON.stringify(updated));
            } catch (_) {}
            return updated;
          });
        }
      }
    } catch (err) {
      console.error('[Profile sync error]', err);
    }
  }, []);
  
  // Modals & Navigation
  const [showSubscriptionModal, setShowSubscriptionModal] = useState(false);
  const [isExtendingVip, setIsExtendingVip] = useState(false);
  const [showGoogleModal, setShowGoogleModal] = useState(false);
  const [showLogoutModal, setShowLogoutModal] = useState(false);
  const [showSampleAvatars, setShowSampleAvatars] = useState(false);
  const [authMode, setAuthMode] = useState<'register' | 'login'>('register');
  const [loginPhone, setLoginPhone] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [customFirstName, setCustomFirstName] = useState('');
  const [customPhone, setCustomPhone] = useState('');
  const [customPassword, setCustomPassword] = useState('');
  const [customConfirmPassword, setCustomConfirmPassword] = useState('');
  const [errorGoogleLogin, setErrorGoogleLogin] = useState('');
  const [isSubmittingAuth, setIsSubmittingAuth] = useState(false);

  // User Profile & Password Modification States
  const [profileModalTab, setProfileModalTab] = useState<'info' | 'password'>('info');
  const [profileEditLastName, setProfileEditLastName] = useState('');
  const [profileEditFirstName, setProfileEditFirstName] = useState('');
  const [profileEditPhone, setProfileEditPhone] = useState('');
  const [profileEditPicture, setProfileEditPicture] = useState('');
  const [profileNewPassword, setProfileNewPassword] = useState('');
  const [profileConfirmNewPassword, setProfileConfirmNewPassword] = useState('');
  const [profileError, setProfileError] = useState('');
  const [profileSuccess, setProfileSuccess] = useState('');

  // State for Reset Password modal
  const [showResetPasswordModal, setShowResetPasswordModal] = useState(false);
  const [resetEmail, setResetEmail] = useState('');
  const [resetVcode, setResetVcode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [resetError, setResetError] = useState('');
  const [resetSuccess, setResetSuccess] = useState('');
  const [forgotPasswordActive, setForgotPasswordActive] = useState(false);
  const [telegramBotInfo, setTelegramBotInfo] = useState<{ username: string; botUrl: string }>({
    username: 'Por_alert_bot',
    botUrl: 'https://t.me/Por_alert_bot'
  });

  // State for Privacy Policy & Terms of Service modals
  const [showPrivacyModal, setShowPrivacyModal] = useState(false);
  const [showTermsModal, setShowTermsModal] = useState(false);

  // New states for watch history and bookmarks shelves
  const [watchHistory, setWatchHistory] = useState<any[]>(() => {
    try {
      const saved = localStorage.getItem('app_watch_history_cache');
      return saved ? JSON.parse(saved) : [];
    } catch (_) {
      return [];
    }
  });
  const [bookmarks, setBookmarks] = useState<any[]>(() => {
    try {
      const saved = localStorage.getItem('app_bookmarks_cache');
      return saved ? JSON.parse(saved) : [];
    } catch (_) {
      return [];
    }
  });

  // States for Dedicated Saved & History Modal (ផ្ទាំងបិទបើកវីដេអូផ្ទាល់ខ្លួន)
  const [showSavedAndHistoryModal, setShowSavedAndHistoryModal] = useState(false);
  const [savedAndHistoryModalTab, setSavedAndHistoryModalTab] = useState<'bookmarks' | 'history'>('bookmarks');

  const handleRemoveBookmark = async (seriesId: string, episodeNumber: number) => {
    const next = bookmarks.filter(b => !(b.seriesId === seriesId && b.episodeNumber === episodeNumber));
    setBookmarks(next);
    try { localStorage.setItem('app_bookmarks_cache', JSON.stringify(next)); } catch (_) {}
    if (!userId) return;
    try {
      await fetch(`/api/bookmarks?userId=${encodeURIComponent(userId)}&seriesId=${encodeURIComponent(seriesId)}&episodeNumber=${episodeNumber}`, {
        method: 'DELETE'
      });
    } catch (e) {
      console.error('Error removing bookmark:', e);
    }
  };

  const handleClearBookmarks = async () => {
    setBookmarks([]);
    try { localStorage.setItem('app_bookmarks_cache', JSON.stringify([])); } catch (_) {}
    if (!userId) return;
    try {
      await fetch(`/api/bookmarks?userId=${encodeURIComponent(userId)}&clearAll=true`, {
        method: 'DELETE'
      });
    } catch (e) {
      console.error('Error clearing bookmarks:', e);
    }
  };

  const handleRemoveHistory = async (seriesId: string, episodeNumber: number) => {
    const next = watchHistory.filter(h => !(h.seriesId === seriesId && h.episodeNumber === episodeNumber));
    setWatchHistory(next);
    try { localStorage.setItem('app_watch_history_cache', JSON.stringify(next)); } catch (_) {}
    if (!userId) return;
    try {
      await fetch(`/api/watch-history?userId=${encodeURIComponent(userId)}&seriesId=${encodeURIComponent(seriesId)}&episodeNumber=${episodeNumber}`, {
        method: 'DELETE'
      });
    } catch (e) {
      console.error('Error removing watch history:', e);
    }
  };

  const handleClearHistory = async () => {
    setWatchHistory([]);
    try { localStorage.setItem('app_watch_history_cache', JSON.stringify([])); } catch (_) {}
    if (!userId) return;
    try {
      await fetch(`/api/watch-history?userId=${encodeURIComponent(userId)}&clearAll=true`, {
        method: 'DELETE'
      });
    } catch (e) {
      console.error('Error clearing watch history:', e);
    }
  };

  const fetchHistoryAndBookmarks = useCallback(() => {
    if (!userId || typeof userId !== 'string' || !userId.trim() || userId.startsWith('anon-')) return;
    
    fetch(`/api/watch-history?userId=${encodeURIComponent(userId)}`)
      .then(res => res.ok ? res.json() : [])
      .then(data => {
        if (Array.isArray(data)) {
          setWatchHistory(data);
          try {
            localStorage.setItem('app_watch_history_cache', JSON.stringify(data));
          } catch (_) {}
        }
      })
      .catch(() => {});

    fetch(`/api/bookmarks?userId=${encodeURIComponent(userId)}`)
      .then(res => res.ok ? res.json() : [])
      .then(data => {
        if (Array.isArray(data)) {
          setBookmarks(data);
          try {
            localStorage.setItem('app_bookmarks_cache', JSON.stringify(data));
          } catch (_) {}
        }
      })
      .catch(() => {});
  }, [userId]);

  // Parse Reset Password parameters and fetch Telegram Bot Info on mount
  useEffect(() => {
    fetch('/api/telegram-bot-info')
      .then(res => res.ok ? res.json() : null)
      .then(data => {
        if (data && data.username) {
          setTelegramBotInfo({
            username: data.username,
            botUrl: data.botUrl || `https://t.me/${data.username}`
          });
        }
      })
      .catch(() => {});

    const params = new URLSearchParams(window.location.search);
    const action = params.get('action');
    const userid = params.get('userid') || params.get('email') || params.get('user');
    const vcode = params.get('vcode') || params.get('code') || params.get('token');

    if ((action === 'reset-password' || action === 'forgot-password' || action === 'reset_password' || action === 'resetpassword') && userid) {
      setResetEmail(userid);
      setResetVcode(vcode || '');
      setShowGoogleModal(false);
      setForgotPasswordActive(false);
      setShowResetPasswordModal(true);
      try {
        sessionStorage.setItem('chakrapp_pending_reset', JSON.stringify({ userid, vcode: vcode || '' }));
      } catch (_) {}
      // Clean query parameters from URL for security & elegance
      window.history.replaceState({}, document.title, window.location.pathname);
    } else {
      try {
        const savedReset = sessionStorage.getItem('chakrapp_pending_reset');
        if (savedReset) {
          const parsed = JSON.parse(savedReset);
          if (parsed && parsed.userid) {
            setResetEmail(parsed.userid);
            setResetVcode(parsed.vcode || '');
            setShowResetPasswordModal(true);
          }
        }
      } catch (_) {}
    }
  }, []);

  // Theme Switching State ('light' | 'dark' | 'cosmic')
  const [appTheme, setAppTheme] = useState<'light' | 'dark' | 'cosmic'>(() => {
    return (localStorage.getItem('chakrapp_theme') as 'light' | 'dark' | 'cosmic') || 'dark';
  });

  const handleThemeChange = (newTheme: 'light' | 'dark' | 'cosmic') => {
    setAppTheme(newTheme);
    localStorage.setItem('chakrapp_theme', newTheme);
  };

  useEffect(() => {
    const root = document.documentElement;
    root.classList.remove('light', 'dark', 'cosmic');
    root.classList.add(appTheme);
    if (appTheme === 'light') {
      document.body.style.backgroundColor = '#f8fafc';
      document.body.style.color = '#09090b';
    } else if (appTheme === 'cosmic') {
      document.body.style.backgroundColor = '#05060f';
      document.body.style.color = '#f4f4f5';
    } else {
      document.body.style.backgroundColor = '#000000';
      document.body.style.color = '#f4f4f5';
    }
  }, [appTheme]);

  const [showPassword, setShowPassword] = useState(false);

  useEffect(() => {
    // Defer background images preloading until the mobile browser is completely loaded and idle
    const preloadTimer = setTimeout(() => {
      const allImagesToPreload = [
        registerMagicBg,
        harborSunsetBg,
        profileSnowyBg
      ];
      allImagesToPreload.forEach((src) => {
        if (src) {
          const img = new Image();
          img.src = src;
        }
      });
    }, 2500);

    return () => clearTimeout(preloadTimer);
  }, []);

  // Data Loading States - Instant hydration from client cache (strictly filtering out any unposted sample/seed stories)
  const [seriesList, setSeriesList] = useState<Series[]>(() => {
    try {
      const cached = localStorage.getItem('chakrapp_cached_series');
      if (cached) {
        const parsed = JSON.parse(cached);
        if (Array.isArray(parsed)) {
          const cleaned = filterOutFakeSeedSeries(parsed);
          if (cleaned.length !== parsed.length) {
            localStorage.setItem('chakrapp_cached_series', JSON.stringify(cleaned));
          }
          if (cleaned.length > 0) return cleaned;
        }
      }
      const backup = localStorage.getItem('chakrapp_master_series_backup');
      if (backup) {
        const parsed = JSON.parse(backup);
        if (Array.isArray(parsed)) {
          const cleaned = filterOutFakeSeedSeries(parsed);
          if (cleaned.length !== parsed.length) {
            localStorage.setItem('chakrapp_master_series_backup', JSON.stringify(cleaned));
          }
          if (cleaned.length > 0) return cleaned;
        }
      }
    } catch (e) {
      // quota/parsing fallback
    }
    return [];
  });

  const [selectedSeriesByDomain, setSelectedSeriesByDomain] = useState<Record<DomainTab, Series | null>>(() => {
    const initial: Record<DomainTab, Series | null> = {
      donghua: null,
      movie: null,
      series: null,
      anime: null,
      recap: null,
      ai: null
    };
    try {
      const params = new URLSearchParams(window.location.search);
      const sId = params.get('series');
      if (sId) {
        const cachedStr = localStorage.getItem('chakrapp_cached_series') || localStorage.getItem('chakrapp_master_series_backup');
        let found: Series | null = null;
        if (cachedStr) {
          const parsed = JSON.parse(cachedStr);
          if (Array.isArray(parsed)) {
            const cleaned = filterOutFakeSeedSeries(parsed);
            found = cleaned.find((s: Series) => s.id === sId) || null;
          }
        }
        if (found) {
          const domain = getSeriesDomain(found);
          initial[domain] = found;
        }
      }
    } catch (e) {}
    return initial;
  });

  const [activeEpisodeByDomain, setActiveEpisodeByDomain] = useState<Record<DomainTab, Episode | null>>(() => {
    const initial: Record<DomainTab, Episode | null> = {
      donghua: null,
      movie: null,
      series: null,
      anime: null,
      recap: null,
      ai: null
    };
    try {
      const params = new URLSearchParams(window.location.search);
      const sId = params.get('series');
      const epNum = params.get('ep');
      if (sId && epNum) {
        const cachedStr = localStorage.getItem('chakrapp_cached_series') || localStorage.getItem('chakrapp_master_series_backup');
        let foundSeries: Series | null = null;
        if (cachedStr) {
          const parsed = JSON.parse(cachedStr);
          if (Array.isArray(parsed)) {
            const cleaned = filterOutFakeSeedSeries(parsed);
            foundSeries = cleaned.find((s: Series) => s.id === sId) || null;
          }
        }
        if (foundSeries && foundSeries.episodes) {
          const ep = foundSeries.episodes.find((e: Episode) => e.episodeNumber.toString() === epNum);
          if (ep) {
            const domain = getSeriesDomain(foundSeries);
            initial[domain] = ep;
          }
        }
      }
    } catch (e) {}
    return initial;
  });

  const [mainDomainTab, setMainDomainTab] = useState<DomainTab>(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const tabParam = params.get('tab') as DomainTab;
      if (tabParam && ['series', 'recap', 'ai'].includes(tabParam)) {
        return tabParam;
      }
      const sId = params.get('series');
      if (sId) {
        const cachedStr = localStorage.getItem('chakrapp_cached_series') || localStorage.getItem('chakrapp_master_series_backup');
        let found: Series | undefined;
        if (cachedStr) {
          const parsed = JSON.parse(cachedStr);
          if (Array.isArray(parsed)) {
            const cleaned = filterOutFakeSeedSeries(parsed);
            found = cleaned.find((s: Series) => s.id === sId);
          }
        }
        if (found) return getSeriesDomain(found);
      }
      const saved = localStorage.getItem('chakrapub_active_domain') as DomainTab;
      if (saved && ['series', 'recap', 'ai'].includes(saved)) {
        return saved;
      }
    } catch (_) {}
    return 'ai';
  });

  const selectedSeries = selectedSeriesByDomain[mainDomainTab] || null;
  const activeEpisode = activeEpisodeByDomain[mainDomainTab] || null;

  const initialUrlParamsRef = useRef<{ series: string | null; ep: string | null; consumed: boolean }>((() => {
    try {
      const p = new URLSearchParams(window.location.search);
      const s = p.get('series');
      return { series: s, ep: p.get('ep'), consumed: !s };
    } catch (_) {
      return { series: null, ep: null, consumed: true };
    }
  })());

  const setSelectedSeries = useCallback((series: Series | null) => {
    if (!series) {
      initialUrlParamsRef.current = { series: null, ep: null, consumed: true };
      try {
        const url = new URL(window.location.href);
        if (url.searchParams.has('series') || url.searchParams.has('ep')) {
          url.searchParams.delete('series');
          url.searchParams.delete('ep');
          window.history.replaceState({}, '', url.toString());
        }
      } catch (_) {}
    }
    setSelectedSeriesByDomain(prev => {
      if (series) {
        const domain = getSeriesDomain(series);
        return { ...prev, [domain]: series };
      } else {
        return { ...prev, [mainDomainTab]: null };
      }
    });
  }, [mainDomainTab]);

  const setActiveEpisode = useCallback((ep: Episode | null) => {
    setActiveEpisodeByDomain(prev => {
      if (ep && (ep as any).seriesId) {
        const parentSeries = seriesList.find(s => s.id === (ep as any).seriesId);
        const domain = parentSeries ? getSeriesDomain(parentSeries) : mainDomainTab;
        return { ...prev, [domain]: ep };
      } else {
        return { ...prev, [mainDomainTab]: ep };
      }
    });
  }, [mainDomainTab, seriesList]);

  const activeEpisodeRef = useRef<Episode | null>(activeEpisode);
  const selectedSeriesRef = useRef<Series | null>(selectedSeries);
  const homeScrollYRef = useRef<number>(0);
  const prevSelectedIdRef = useRef<string | null>(selectedSeries?.id || null);

  useEffect(() => {
    activeEpisodeRef.current = activeEpisode;
  }, [activeEpisode]);

  useEffect(() => {
    selectedSeriesRef.current = selectedSeries;
  }, [selectedSeries]);

  useEffect(() => {
    const prevId = prevSelectedIdRef.current;
    const currId = selectedSeries?.id || null;
    prevSelectedIdRef.current = currId;
    if (prevId && !currId && typeof window !== 'undefined') {
      const targetY = homeScrollYRef.current || 0;
      requestAnimationFrame(() => {
        window.scrollTo(0, targetY);
        triggerSharedViewportCheck();
      });
    }
  }, [selectedSeries?.id]);

  // Lightweight initial cover preloader using shared Edge CDN cache
  useEffect(() => {
    if (seriesList.length > 0) {
      const topItems = seriesList.slice(0, 8);
      topItems.forEach((s) => {
        if (s && s.coverUrl) {
          prewarmImage(String(s.coverUrl).trim());
        }
      });
    }
  }, [seriesList]);

  // Restore deep-linked series and episode from URL ONCE on initial load (handles Facebook fbclid & numeric/string ep matching)
  useEffect(() => {
    if (initialUrlParamsRef.current.consumed) return;
    if (seriesList.length > 0) {
      const sId = initialUrlParamsRef.current.series;
      const requestedEpNum = initialUrlParamsRef.current.ep;
      if (sId) {
        const foundSeries = seriesList.find((s) => s && s.id === sId);
        if (foundSeries) {
          initialUrlParamsRef.current = { series: null, ep: null, consumed: true };
          const targetDomain = getSeriesDomain(foundSeries);
          setMainDomainTab(prev => (prev !== targetDomain ? targetDomain : prev));
          setSelectedSeriesByDomain(prev => ({ ...prev, [targetDomain]: foundSeries }));
          selectedSeriesRef.current = foundSeries;
          const eps = Array.isArray(foundSeries.episodes) ? foundSeries.episodes : [];
          const sorted = [...eps].sort((a, b) => (Number(a.episodeNumber) || 0) - (Number(b.episodeNumber) || 0));
          let targetEp: Episode | null = null;
          if (requestedEpNum) {
            targetEp = eps.find((e) => e && (String(e.episodeNumber) === String(requestedEpNum) || Number(e.episodeNumber) === Number(requestedEpNum))) || sorted[0] || null;
          } else if (sorted.length > 0) {
            targetEp = sorted[0];
          }
          setActiveEpisodeByDomain(prev => ({ ...prev, [targetDomain]: targetEp }));
          activeEpisodeRef.current = targetEp;
        }
      } else {
        initialUrlParamsRef.current.consumed = true;
      }
    }
  }, [seriesList]);

  // Keep URL in sync with mainDomainTab, selectedSeries and activeEpisode
  useEffect(() => {
    const url = new URL(window.location.href);
    let changed = false;

    if (url.searchParams.get('tab') !== mainDomainTab) {
      url.searchParams.set('tab', mainDomainTab);
      changed = true;
    }
    
    if (selectedSeries) {
      if (url.searchParams.get('series') !== selectedSeries.id) {
        url.searchParams.set('series', selectedSeries.id);
        changed = true;
      }
      if (!initialUrlParamsRef.current.consumed && initialUrlParamsRef.current.series !== selectedSeries.id) {
        initialUrlParamsRef.current = { series: null, ep: null, consumed: true };
      }
      
      if (activeEpisode) {
        const targetEpStr = activeEpisode.episodeNumber.toString();
        if (url.searchParams.get('ep') !== targetEpStr) {
          url.searchParams.set('ep', targetEpStr);
          changed = true;
        }
      } else {
        if (url.searchParams.has('ep')) {
          url.searchParams.delete('ep');
          changed = true;
        }
      }
    } else if (initialUrlParamsRef.current.consumed) {
      if (url.searchParams.has('series') || url.searchParams.has('ep')) {
        url.searchParams.delete('series');
        url.searchParams.delete('ep');
        changed = true;
      }
    }
    
    if (changed) {
      window.history.replaceState({}, '', url.toString());
    }
  }, [mainDomainTab, selectedSeries, activeEpisode, seriesList.length]);

  // Auto refresh watch history and bookmarks whenever user goes to home screen or changes user
  useEffect(() => {
    if (!selectedSeries && !activeEpisode && userId) {
      fetchHistoryAndBookmarks();
    }
  }, [selectedSeries, activeEpisode, userId, fetchHistoryAndBookmarks]);

  const playFromHistoryOrBookmark = useCallback((seriesId: string, episodeNumber: number, initialTime?: number) => {
    const foundSeries = seriesList.find(s => s && s.id === seriesId);
    if (foundSeries) {
      if (userId && typeof initialTime === 'number' && initialTime > 0) {
        try {
          localStorage.setItem(`wh_${userId}_${seriesId}_${episodeNumber}`, initialTime.toString());
        } catch (_) {}
      }
      const targetDomain = getSeriesDomain(foundSeries);
      setMainDomainTab(targetDomain);
      setSelectedSeriesByDomain(prev => ({ ...prev, [targetDomain]: foundSeries }));
      const eps = Array.isArray(foundSeries.episodes) ? foundSeries.episodes : [];
      const foundEp = eps.find(e => e && e.episodeNumber === episodeNumber);
      if (foundEp) {
        setActiveEpisodeByDomain(prev => ({ ...prev, [targetDomain]: foundEp }));
      } else if (eps.length > 0) {
        const sorted = [...eps].sort((a, b) => (Number(a.episodeNumber) || 0) - (Number(b.episodeNumber) || 0));
        setActiveEpisodeByDomain(prev => ({ ...prev, [targetDomain]: sorted[0] }));
      }
    }
  }, [seriesList, userId]);
  const [searchText, setSearchText] = useState('');
  const [isSearchFocused, setIsSearchFocused] = useState(false);
  const [showMobileSearchHeader, setShowMobileSearchHeader] = useState(false);
  const mobileSearchInputRef = useRef<HTMLInputElement>(null);
  const desktopSearchInputRef = useRef<HTMLInputElement>(null);
  const [searchHistory, setSearchHistory] = useState<string[]>(() => {
    try {
      const stored = localStorage.getItem('chakrapub_search_history');
      return stored ? JSON.parse(stored) : [];
    } catch {
      return [];
    }
  });

  const saveToSearchHistory = (term: string) => {
    const trimmed = term.trim();
    if (!trimmed) return;
    setSearchHistory((prev) => {
      const filtered = prev.filter((item) => item.toLowerCase() !== trimmed.toLowerCase());
      const newHistory = [trimmed, ...filtered].slice(0, 10);
      try {
        localStorage.setItem('chakrapub_search_history', JSON.stringify(newHistory));
      } catch (e) {
        console.error(e);
      }
      return newHistory;
    });
  };

  const deleteFromSearchHistory = (term: string, e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setSearchHistory((prev) => {
      const newHistory = prev.filter((item) => item !== term);
      try {
        localStorage.setItem('chakrapub_search_history', JSON.stringify(newHistory));
      } catch (e) {
        console.error(e);
      }
      return newHistory;
    });
  };
  const [activeCategory, setActiveCategory] = useState<string>(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const catParam = params.get('cat');
      if (catParam) return catParam;
      const savedCat = localStorage.getItem('chakrapub_active_category');
      if (savedCat) return savedCat;
    } catch (_) {}
    return DOMAIN_CATEGORIES.donghua[0] || 'ទាំងអស់';
  });

  const [donghuaDimensionFilter, setDonghuaDimensionFilter] = useState<'all' | '3d' | '2d'>('all');
  const [activeSubGenre, setActiveSubGenre] = useState<string>(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const subGenreParam = params.get('subgenre');
      if (subGenreParam && KHMER_SUB_GENRES.includes(subGenreParam)) return subGenreParam;
    } catch (_) {}
    return 'ទាំងអស់';
  });
  const [selectedLetter, setSelectedLetter] = useState<string>('');
  const [catalogSortMode, setCatalogSortMode] = useState<CatalogSortMode>('best');

  const handleDomainTabChange = (newDomain: DomainTab, event?: React.MouseEvent) => {
    shootSectionFireworks(newDomain, event);
    setMainDomainTab(newDomain);
    setSelectedLetter('');
    setActiveSubGenre('ទាំងអស់');
    const validCats = DOMAIN_CATEGORIES[newDomain] || DOMAIN_CATEGORIES.series;
    if (!validCats.includes(activeCategory)) {
      setActiveCategory('ទាំងអស់');
      setDonghuaDimensionFilter('all');
    }
    const domainSel = selectedSeriesByDomain[newDomain];
    const domainEp = activeEpisodeByDomain[newDomain];
    try {
      localStorage.setItem('chakrapub_active_domain', newDomain);
      const url = new URL(window.location.href);
      url.searchParams.set('tab', newDomain);
      url.searchParams.delete('subgenre');
      if (domainSel) {
        url.searchParams.set('series', domainSel.id);
        if (domainEp) {
          url.searchParams.set('ep', domainEp.episodeNumber.toString());
        } else {
          url.searchParams.delete('ep');
        }
      } else {
        url.searchParams.delete('series');
        url.searchParams.delete('ep');
      }
      window.history.replaceState({}, '', url.toString());
    } catch (_) {}
  };
  const [loading, setLoading] = useState(() => seriesList.length === 0);
  const [visibleGridLimit, setVisibleGridLimit] = useState(200);
  const [showAdminModal, setShowAdminModal] = useState(false);

  // Auto reset grid pagination limit whenever domain, category, subgenre, search, or letter changes
  useEffect(() => {
    setVisibleGridLimit(200);
  }, [mainDomainTab, activeCategory, activeSubGenre, searchText, selectedLetter, catalogSortMode]);

  // Category Tabs Scroll Management
  const categoryTabsRef = useRef<HTMLDivElement>(null);
  const [canScrollTabsLeft, setCanScrollTabsLeft] = useState(false);
  const [canScrollTabsRight, setCanScrollTabsRight] = useState(true);

  const checkCategoryTabsScroll = useCallback(() => {
    if (categoryTabsRef.current) {
      const { scrollLeft, scrollWidth, clientWidth } = categoryTabsRef.current;
      setCanScrollTabsLeft(scrollLeft > 6);
      setCanScrollTabsRight(scrollLeft + clientWidth < scrollWidth - 6);
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      checkCategoryTabsScroll();
    }, 150);
    window.addEventListener('resize', checkCategoryTabsScroll);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('resize', checkCategoryTabsScroll);
    };
  }, [checkCategoryTabsScroll]);

  const scrollCategoryTabsLeft = () => {
    if (categoryTabsRef.current) {
      categoryTabsRef.current.scrollBy({ left: -220, behavior: 'smooth' });
      setTimeout(checkCategoryTabsScroll, 350);
    }
  };

  const scrollCategoryTabsRight = () => {
    if (categoryTabsRef.current) {
      categoryTabsRef.current.scrollBy({ left: 220, behavior: 'smooth' });
      setTimeout(checkCategoryTabsScroll, 350);
    }
  };

  // Subscription Status States - Hydrate from client cache (strictly rejecting any legacy 2099 admin VIP)
  const [subStatus, setSubStatus] = useState<{ status: 'active' | 'expired' | 'none'; expiresAt: string; timeLeftSeconds: number }>(() => {
    try {
      const savedUserStr = localStorage.getItem('chakrapp_google_user');
      let userSub: any = null;
      if (savedUserStr) {
        const u = JSON.parse(savedUserStr);
        if (u?.subscriptionInfo && isSubInfoActive(u.subscriptionInfo)) {
          userSub = u.subscriptionInfo;
        } else if (u?.subscriptionInfo) {
          // Strip non-active or legacy 2099 admin VIP from stored user
          u.isVip = false;
          u.isSubscribed = false;
          u.subscriptionStatus = 'none';
          u.subscriptionInfo = { status: 'none', expiresAt: '', timeLeftSeconds: 0 };
          localStorage.setItem('chakrapp_google_user', JSON.stringify(u));
        }
      }
      const cachedStr = localStorage.getItem('chakrapp_cached_sub');
      const cachedSub = cachedStr ? JSON.parse(cachedStr) : null;
      if (cachedSub && !isSubInfoActive(cachedSub)) {
        localStorage.removeItem('chakrapp_cached_sub');
      }
      return mergeSubscriptionStatus(userSub, isSubInfoActive(cachedSub) ? cachedSub : null, null);
    } catch (e) {
      // fallback
    }
    return {
      status: 'none',
      expiresAt: '',
      timeLeftSeconds: 0
    };
  });

  const subStatusRef = useRef(subStatus);
  useEffect(() => {
    subStatusRef.current = subStatus;
  }, [subStatus]);

  // Helper to check if current user has active VIP access
  const isCurrentUserVip = () => isUserVipActive(subStatus, googleUser);

  // Automatically close SubscriptionModal if user is already an active VIP and not explicitly extending
  useEffect(() => {
    if (isUserVipActive(subStatus, googleUser) && !isExtendingVip && showSubscriptionModal) {
      setShowSubscriptionModal(false);
    }
  }, [subStatus, googleUser, isExtendingVip, showSubscriptionModal]);

  // VIP Real-Time Activation Detection States
  const [showVipSuccessModal, setShowVipSuccessModal] = useState(false);

  const syncLocalSubscriptionStatus = useCallback(async (uid: string, email?: string) => {
    const targetEmail = email || uid;
    if (!uid || uid.startsWith('anon-') || !localStorage.getItem('chakrapp_google_user')) return;
    const capturedVersion = authSessionRef.current.version;
    if (!isAuthSessionValid(authSessionRef.current, capturedVersion, targetEmail)) return;
    try {
      const emailParam = email ? `&userEmail=${encodeURIComponent(email)}` : '';
      const res = await fetch(`/api/subscription-status?userId=${encodeURIComponent(uid)}${emailParam}`);
      if (!localStorage.getItem('chakrapp_google_user') || !isAuthSessionValid(authSessionRef.current, capturedVersion, targetEmail)) return;
      if (res.ok) {
        const data = await res.json();
        if (!localStorage.getItem('chakrapp_google_user') || !isAuthSessionValid(authSessionRef.current, capturedVersion, targetEmail)) return;
        if (data?.subscriptionInfo && isSubInfoActive(data.subscriptionInfo)) {
          const merged = mergeSubscriptionStatus(data.subscriptionInfo, null, null);
          setSubStatus(prev => (prev.status === merged.status && prev.expiresAt === merged.expiresAt ? prev : merged));
          subStatusRef.current = merged;
          try {
            localStorage.setItem('chakrapp_cached_sub', JSON.stringify(merged));
          } catch (_) {}
          markVipCongratsSeenSilently(uid, merged, localStorage);
          setShowSubscriptionModal(false);
          setGoogleUser((prev: any) => {
            if (!prev || !localStorage.getItem('chakrapp_google_user') || !isAuthSessionValid(authSessionRef.current, capturedVersion, targetEmail)) return prev;
            const updated = {
              ...prev,
              isVip: true,
              isSubscribed: true,
              subscriptionStatus: 'active',
              subscriptionInfo: merged
            };
            if (!hasUserProfileChanged(prev, updated)) return prev;
            try {
              localStorage.setItem('chakrapp_google_user', JSON.stringify(updated));
            } catch (_) {}
            return updated;
          });
        } else if (data?.subscriptionInfo && !isSubInfoActive(data.subscriptionInfo)) {
          if (Date.now() - lastClientVipActivationMsRef.current < 45_000 && isSubInfoActive(subStatusRef.current)) {
            return;
          }
          const revoked = {
            status: (data.subscriptionInfo.status === 'expired' ? 'expired' : 'none') as 'active' | 'expired' | 'none',
            expiresAt: '',
            timeLeftSeconds: 0
          };
          setSubStatus(prev => (prev.status === revoked.status && !prev.expiresAt ? prev : revoked));
          subStatusRef.current = revoked;
          try {
            localStorage.removeItem('chakrapp_cached_sub');
          } catch (_) {}
          setGoogleUser((prev: any) => {
            if (!prev || !localStorage.getItem('chakrapp_google_user') || !isAuthSessionValid(authSessionRef.current, capturedVersion, targetEmail)) return prev;
            const updated = {
              ...prev,
              isVip: false,
              isSubscribed: false,
              subscriptionStatus: revoked.status,
              subscriptionInfo: revoked
            };
            if (!hasUserProfileChanged(prev, updated)) return prev;
            try {
              localStorage.setItem('chakrapp_google_user', JSON.stringify(updated));
            } catch (_) {}
            return updated;
          });
        }
      }
    } catch (_) {}
  }, []);

  const handleOpenAbaAndModal = () => {
    // If the user is ALREADY an active VIP member, DO NOT open ANY modal at all!
    if (isCurrentUserVip()) {
      setShowSubscriptionModal(false);
      return;
    }
    if (!googleUser) {
      setAuthMode('register');
      setForgotPasswordActive(false);
      setErrorGoogleLogin('សូមមេត្តាបង្កើតគណនី ឬចូលគណនីរបស់អ្នកជាមុនសិន មុននឹងធ្វើការជាវ VIP!');
      setShowGoogleModal(true);
      return;
    }
    setIsExtendingVip(false);
    setShowSubscriptionModal(true);
  };

  // Client-Side Sync of Expiration countdown (real-time ticks)
  useEffect(() => {
    let interval: NodeJS.Timeout;
    if (subStatus.status === 'active' || isCurrentUserVip()) {
      const updateCountdown = () => {
        setSubStatus(prev => {
          if (prev.expiresAt) {
            const expTime = new Date(prev.expiresAt).getTime();
            if (!isNaN(expTime)) {
              const diffSec = Math.max(0, Math.floor((expTime - Date.now()) / 1000));
              return {
                ...prev,
                status: diffSec <= 0 ? 'expired' : 'active',
                timeLeftSeconds: diffSec
              };
            }
          }
          if (prev.timeLeftSeconds > 0) {
            return {
              ...prev,
              timeLeftSeconds: prev.timeLeftSeconds - 1,
              status: prev.timeLeftSeconds <= 1 ? 'expired' : 'active'
            };
          }
          return prev;
        });
      };
      
      updateCountdown();
      interval = setInterval(updateCountdown, 1000);
    }
    return () => clearInterval(interval);
  }, [subStatus.status, subStatus.expiresAt, googleUser?.email]);

  // Sync user profile quietly in background on mount if already logged in
  useEffect(() => {
    if (googleUser?.email) {
      refreshUserProfile(googleUser.email);
    }
  }, []);

  // Listen to Google OAuth popup callback event messages across multiple channels
  useEffect(() => {
    const handleLoginPayload = (data: any) => {
      if (!data) return;
      if (data.type === 'AUTH_LOGOUT') {
        authSessionRef.current = advanceAuthSession(authSessionRef.current, '');
        setGoogleUser(null);
        localStorage.removeItem('chakrapp_google_user');
        localStorage.removeItem('chakrapp_cached_sub');
        localStorage.removeItem('chakrapp_admin_user');
        setSubStatus({ status: 'none', expiresAt: '', timeLeftSeconds: 0 });
        subStatusRef.current = { status: 'none', expiresAt: '', timeLeftSeconds: 0 };
        return;
      }
      if (data.type === 'VIP_ACTIVATED' && data.subscription) {
        const sub = data.subscription;
        const subUid = String(sub.userId || '').toLowerCase().trim();
        const subPhone = String(sub.phone || '').toLowerCase().trim();
        const curEmail = String(googleUser?.email || userId || '').toLowerCase().trim();
        const curPhone = String(googleUser?.phone || '').toLowerCase().trim();
        if (
          !subUid ||
          subUid === curEmail ||
          subUid === curPhone ||
          (subPhone && (subPhone === curPhone || subPhone === curEmail))
        ) {
          lastClientVipActivationMsRef.current = Date.now();
          try {
            sessionStorage.setItem('chakrapp_last_vip_activation_ms', String(lastClientVipActivationMsRef.current));
          } catch (_) {}
          const merged = mergeSubscriptionStatus(
            {
              status: 'active',
              expiresAt: sub.expiresAt,
              timeLeftSeconds: Math.max(0, Math.floor((new Date(sub.expiresAt).getTime() - Date.now()) / 1000))
            },
            subStatusRef.current,
            null
          );
          setSubStatus(merged);
          subStatusRef.current = merged;
          try {
            localStorage.setItem('chakrapp_cached_sub', JSON.stringify(merged));
          } catch (_) {}
          setGoogleUser((prev: any) => {
            if (!prev) return prev;
            const updated = {
              ...prev,
              isVip: true,
              isSubscribed: true,
              subscriptionStatus: 'active',
              subscriptionInfo: merged
            };
            try {
              localStorage.setItem('chakrapp_google_user', JSON.stringify(updated));
            } catch (_) {}
            return updated;
          });
          setShowSubscriptionModal(false);
        }
        return;
      }
      if (data.type === 'VIP_CLEAR_ALL' || data.type === 'VIP_REVOKED') {
        if (data.type === 'VIP_REVOKED' && data.userId) {
          const targetId = String(data.userId).toLowerCase().trim();
          const curEmail = String(googleUser?.email || userId || '').toLowerCase().trim();
          const curPhone = String(googleUser?.phone || '').toLowerCase().trim();
          if (curEmail && targetId !== curEmail && targetId !== curPhone) {
            return;
          }
        }
        lastClientVipActivationMsRef.current = 0;
        try {
          sessionStorage.removeItem('chakrapp_last_vip_activation_ms');
        } catch (_) {}
        const revoked = { status: 'none' as const, expiresAt: '', timeLeftSeconds: 0 };
        setSubStatus(revoked);
        subStatusRef.current = revoked;
        try {
          localStorage.removeItem('chakrapp_cached_sub');
        } catch (_) {}
        setGoogleUser((prev: any) => {
          if (!prev) return null;
          const updated = {
            ...prev,
            isVip: false,
            isSubscribed: false,
            subscriptionStatus: 'none',
            subscriptionInfo: revoked
          };
          try {
            localStorage.setItem('chakrapp_google_user', JSON.stringify(updated));
          } catch (_) {}
          return updated;
        });
        loadSeriesData(true);
        return;
      }
      if (data.type === 'GOOGLE_AUTH_SUCCESS' && data.user) {
        const u = data.user;
        authSessionRef.current = advanceAuthSession(authSessionRef.current, u.email || '');
        const validSub = isSubInfoActive(u.subscriptionInfo)
          ? mergeSubscriptionStatus(u.subscriptionInfo, null, null)
          : { status: 'none' as const, expiresAt: '', timeLeftSeconds: 0 };
        const cleanUser = {
          ...u,
          isVip: isSubInfoActive(validSub),
          isSubscribed: isSubInfoActive(validSub),
          subscriptionStatus: validSub.status,
          subscriptionInfo: validSub
        };
        localStorage.setItem('chakrapp_google_user', JSON.stringify(cleanUser));
        setGoogleUser(cleanUser);
        setUserId(cleanUser.email);
        setUsername(cleanUser.name);

        setSubStatus(validSub);
        subStatusRef.current = validSub;
        try {
          if (isSubInfoActive(validSub)) {
            localStorage.setItem('chakrapp_cached_sub', JSON.stringify(validSub));
          } else {
            localStorage.removeItem('chakrapp_cached_sub');
          }
        } catch (_) {}
        if (isSubInfoActive(validSub)) {
          setShowSubscriptionModal(false);
          setShowVipSuccessModal(false);
        }

        if (u.adminToken) {
          localStorage.setItem('chakrapp_admin_user', JSON.stringify({
            email: u.email,
            name: u.name,
            picture: u.picture,
            adminToken: u.adminToken
          }));
        }

        setShowGoogleModal(false);
      } else if (data.type === 'GOOGLE_AUTH_ERROR' && data.error) {
        setErrorGoogleLogin(data.error);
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

      const isOpenerPopup = !!(window.opener && window.opener !== window);

      if (oauthError) {
        const errorMsg = oauthError === 'redirect_uri_mismatch'
          ? 'សូមពិនិត្យ Google Client ID ៖ Domain របស់វេបសាយមិនទាន់ត្រូវបានបញ្ចូលក្នុង Redirect URIs នៃ Google Cloud Console ឡើយ!'
          : `ការភ្ជាប់ Google OAuth បរាជ័យ (${oauthError})`;
        
        setErrorGoogleLogin(errorMsg);
        setShowGoogleModal(true);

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
            if (!window.closed) window.location.replace('/');
          }, 400);
        }
        return;
      }

      if (accessToken) {
        // Clean URL fragment immediately to prevent infinite reprocessing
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
            console.warn('[App.tsx] Backend verify-google-token failed, falling back to direct googleapis fetch:', e);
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
              const name = googleProfile.name || googleProfile.given_name || (email ? email.split('@')[0] : 'Google User');
              const picture = googleProfile.picture || `https://api.dicebear.com/7.x/identicon/svg?seed=${encodeURIComponent(email || 'google')}`;

              if (email) {
                finalUser = {
                  email,
                  name,
                  picture,
                  adminToken: (email === 'ppor68566@gmail.com' || email === 'ppor3119@gmail.com') ? 'admin_token_ppor68566' : undefined
                };
                // Sync with backend
                try {
                  const syncRes = await fetch('/api/auth/google-direct', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ email, name })
                  });
                  if (syncRes.ok) {
                    const syncData = await syncRes.json();
                    if (syncData && syncData.success) {
                      finalUser = { ...finalUser, ...syncData };
                    }
                  }
                } catch (e) {}
              }
            }
          }

          if (finalUser && finalUser.email) {
            authSessionRef.current = advanceAuthSession(authSessionRef.current, finalUser.email);
            const validSub = isSubInfoActive(finalUser.subscriptionInfo)
              ? mergeSubscriptionStatus(finalUser.subscriptionInfo, null, null)
              : { status: 'none' as const, expiresAt: '', timeLeftSeconds: 0 };
            finalUser = {
              ...finalUser,
              isVip: isSubInfoActive(validSub),
              isSubscribed: isSubInfoActive(validSub),
              subscriptionStatus: validSub.status,
              subscriptionInfo: validSub
            };
            // 1. ALWAYS set localStorage and state in THIS window immediately
            localStorage.setItem('chakrapp_google_user', JSON.stringify(finalUser));
            setGoogleUser(finalUser);
            setUserId(finalUser.email);
            setUsername(finalUser.name);

            setSubStatus(validSub);
            subStatusRef.current = validSub;
            try {
              if (isSubInfoActive(validSub)) {
                localStorage.setItem('chakrapp_cached_sub', JSON.stringify(validSub));
              } else {
                localStorage.removeItem('chakrapp_cached_sub');
              }
            } catch (_) {}
            if (isSubInfoActive(validSub)) {
              setShowSubscriptionModal(false);
              setShowVipSuccessModal(false);
            }

            if (finalUser.adminToken) {
              localStorage.setItem('chakrapp_admin_user', JSON.stringify({
                email: finalUser.email,
                name: finalUser.name,
                picture: finalUser.picture,
                adminToken: finalUser.adminToken
              }));
            }

            setShowGoogleModal(false);
            setErrorGoogleLogin('');

            // 2. Broadcast to other tabs & windows
            const authPayload = { type: 'GOOGLE_AUTH_SUCCESS', user: finalUser };
            try {
              const bc = new BroadcastChannel('chakrapp_oauth_channel');
              bc.postMessage(authPayload);
              setTimeout(() => bc.close(), 300);
            } catch (_) {}
            try {
              localStorage.setItem('chakrapp_oauth_event', JSON.stringify({ ...authPayload, _ts: Date.now() }));
            } catch (_) {}

            // 3. Handle popup vs redirect window
            if (isOpenerPopup) {
              try {
                window.opener.postMessage(authPayload, '*');
              } catch (_) {}
              window.close();
              setTimeout(() => {
                if (!window.closed) {
                  window.location.replace('/');
                }
              }, 400);
            }
          } else {
            const errorMsg = 'មិនអាចទាញយកព័ត៌មានគណនី Google បានទេ! Access Token អាចនឹងហួសកំណត់។';
            setErrorGoogleLogin(errorMsg);
            setShowGoogleModal(true);
            if (isOpenerPopup) {
              try {
                window.opener.postMessage({ type: 'GOOGLE_AUTH_ERROR', error: errorMsg }, '*');
              } catch (_) {}
              window.close();
              setTimeout(() => {
                if (!window.closed) window.location.replace('/');
              }, 400);
            }
          }
        } catch (err) {
          console.error('Failed to parse Google login token:', err);
          const errorMsg = 'ការទាញយកគណនី Google បរាជ័យ! សូមពិនិត្យការភ្ជាប់អ៊ីនធឺណិត។';
          setErrorGoogleLogin(errorMsg);
          setShowGoogleModal(true);
          if (isOpenerPopup) {
            try {
              window.opener.postMessage({ type: 'GOOGLE_AUTH_ERROR', error: errorMsg }, '*');
            } catch (_) {}
            window.close();
            setTimeout(() => {
              if (!window.closed) window.location.replace('/');
            }, 400);
          }
        }
      }
    };

    handleGoogleHashFragment();
  }, []);

  // Fetch series and data on initial mount and whenever user identity changes
  useEffect(() => {
    if (userId && !userId.startsWith('anon-')) {
      syncLocalSubscriptionStatus(userId, googleUser?.email);
    }
    loadSeriesData(seriesList.length > 0);
  }, [userId]);

  // Real-time synchronization for series & episode updates across admin/user tabs & windows without refresh
  useEffect(() => {
    // 1. BroadcastChannel for instant cross-tab sync
    let bc: BroadcastChannel | null = null;
    if (typeof BroadcastChannel !== 'undefined') {
      try {
        bc = new BroadcastChannel('chakrapp_series_channel');
        bc.onmessage = (event) => {
          if (event.data?.type === 'SERIES_UPDATED' && Array.isArray(event.data?.series)) {
            const updated = filterOutFakeSeedSeries(event.data.series);
            setSeriesList(updated);
            if (selectedSeriesRef.current) {
              const freshSel = updated.find((s: Series) => s.id === selectedSeriesRef.current?.id);
              if (freshSel) {
                setSelectedSeries(freshSel);
                selectedSeriesRef.current = freshSel;
              }
            }
            try {
              localStorage.setItem('chakrapp_cached_series', JSON.stringify(updated));
              if (updated.length > 0) {
                localStorage.setItem('chakrapp_master_series_backup', JSON.stringify(updated));
              }
            } catch (e) {}
          }
        };
      } catch (e) {}
    }

    // 2. Storage event for cross-tab localStorage updates
    const handleStorage = (e: StorageEvent) => {
      if (e.key === 'chakrapp_series_sync_ts' || e.key === 'chakrapp_cached_series') {
        loadSeriesData(true);
      }
    };
    window.addEventListener('storage', handleStorage);

    // 3. Custom internal window event
    const handleCustomUpdate = (e: any) => {
      if (Array.isArray(e.detail)) {
        setSeriesList(e.detail);
      } else {
        loadSeriesData(true);
      }
    };
    window.addEventListener('chakrapp_series_updated', handleCustomUpdate);

    // 4. Throttled Focus & Tab Visibility check (prevents redundant sync while interacting with modals)
    let lastFocusSyncTs = Date.now();
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        const now = Date.now();
        if (now - lastFocusSyncTs < 30000) return;
        lastFocusSyncTs = now;
        if (userId && !userId.startsWith('anon-') && localStorage.getItem('chakrapp_google_user')) {
          syncLocalSubscriptionStatus(userId, googleUser?.email);
        }
        loadSeriesData(true);
      }
    };
    window.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('focus', handleVisibility);

    const handleOnline = () => {
      loadSeriesData(seriesList.length > 0);
    };
    window.addEventListener('online', handleOnline);

    // 5. Periodic background sync every ~5 minutes (+ random 0-30s jitter so hundreds of concurrent viewers don't spike server together)
    const jitterMs = Math.floor(Math.random() * 30000);
    const interval = setInterval(() => {
      if (document.visibilityState === 'visible') {
        loadSeriesData(true);
      }
    }, 300000 + jitterMs);

    return () => {
      if (bc) bc.close();
      window.removeEventListener('storage', handleStorage);
      window.removeEventListener('chakrapp_series_updated', handleCustomUpdate);
      window.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('focus', handleVisibility);
      window.removeEventListener('online', handleOnline);
      clearInterval(interval);
    };
  }, [selectedSeries?.id, activeEpisode?.episodeNumber, userId, googleUser?.email]);

  // Lightweight background polling + instant app-return check for subscription updates
  useEffect(() => {
    if (!userId || userId.startsWith('anon-')) return;

    const runStatusPoll = async (forceCheck = false) => {
      if (document.visibilityState !== 'visible') return;
      if (!localStorage.getItem('chakrapp_google_user')) return;
      const targetEmail = googleUser?.email || userId;
      const capturedVersion = authSessionRef.current.version;
      if (!isAuthSessionValid(authSessionRef.current, capturedVersion, targetEmail)) return;
      try {
        const emailParam = googleUser?.email ? `&userEmail=${encodeURIComponent(googleUser.email)}` : '';
        const forceParam = forceCheck ? '&forceCheck=1' : '';
        const res = await fetch(`/api/subscription-status?userId=${encodeURIComponent(userId)}${emailParam}${forceParam}`);
        if (!localStorage.getItem('chakrapp_google_user') || !isAuthSessionValid(authSessionRef.current, capturedVersion, targetEmail)) return;
        if (res.ok) {
          const data = await res.json();
          if (!localStorage.getItem('chakrapp_google_user') || !isAuthSessionValid(authSessionRef.current, capturedVersion, targetEmail)) return;
          if (data?.subscriptionInfo) {
            if (isSubInfoActive(data.subscriptionInfo)) {
              const wasAlreadyActive = isSubInfoActive(subStatusRef.current);
              const merged = mergeSubscriptionStatus(data.subscriptionInfo, null, null);
              if (!wasAlreadyActive || merged.expiresAt !== subStatusRef.current.expiresAt) {
                setSubStatus(merged);
                subStatusRef.current = merged;
                try {
                  localStorage.setItem('chakrapp_cached_sub', JSON.stringify(merged));
                } catch (_) {}
                setGoogleUser((prev: any) => {
                  if (!prev || !localStorage.getItem('chakrapp_google_user') || !isAuthSessionValid(authSessionRef.current, capturedVersion, targetEmail)) return prev;
                  const updated = {
                    ...prev,
                    isVip: true,
                    isSubscribed: true,
                    subscriptionStatus: 'active',
                    subscriptionInfo: merged
                  };
                  try {
                    localStorage.setItem('chakrapp_google_user', JSON.stringify(updated));
                  } catch (_) {}
                  return updated;
                });
                markVipCongratsSeenSilently(userId, merged, localStorage);
                setShowSubscriptionModal(false);
                setIsExtendingVip(false);
                if (!wasAlreadyActive) {
                  loadSeriesData(true);
                }
              }
            } else if (!isSubInfoActive(data.subscriptionInfo) && isSubInfoActive(subStatusRef.current)) {
              if (Date.now() - lastClientVipActivationMsRef.current < 45_000) {
                return;
              }
              const revoked = {
                status: (data.subscriptionInfo.status === 'expired' ? 'expired' : 'none') as 'active' | 'expired' | 'none',
                expiresAt: '',
                timeLeftSeconds: 0
              };
              setSubStatus(revoked);
              subStatusRef.current = revoked;
              try {
                localStorage.removeItem('chakrapp_cached_sub');
              } catch (_) {}
              setGoogleUser((prev: any) => {
                if (!prev || !localStorage.getItem('chakrapp_google_user') || !isAuthSessionValid(authSessionRef.current, capturedVersion, targetEmail)) return prev;
                const updated = {
                  ...prev,
                  isVip: false,
                  isSubscribed: false,
                  subscriptionStatus: revoked.status,
                  subscriptionInfo: revoked
                };
                try {
                  localStorage.setItem('chakrapp_google_user', JSON.stringify(updated));
                } catch (_) {}
                return updated;
              });
              loadSeriesData(true);
            }
          }
        }
      } catch (_) {}
    };

    // When SubscriptionModal is open, SubscriptionModal owns payment verification exclusively
    // so Android never fires duplicate concurrent /api/subscription-status requests.
    if (showSubscriptionModal) {
      return;
    }

    let isBgPollInFlight = false;
    const safeRunStatusPoll = async (forceCheck: boolean) => {
      if (isBgPollInFlight) return;
      isBgPollInFlight = true;
      try {
        await runStatusPoll(forceCheck);
      } finally {
        isBgPollInFlight = false;
      }
    };

    const interval = setInterval(() => {
      safeRunStatusPoll(false);
    }, 120000);

    // When a non-VIP user returns to the browser tab after closing modal (e.g. from ABA Mobile), check pending QRs once!
    let lastFocusCheckAt = 0;
    const handleReturnToApp = () => {
      if (document.visibilityState !== 'visible') return;
      if (isSubInfoActive(subStatusRef.current)) return;
      const now = Date.now();
      if (now - lastFocusCheckAt < 5000) return;
      lastFocusCheckAt = now;
      safeRunStatusPoll(true);
    };
    document.addEventListener('visibilitychange', handleReturnToApp);
    window.addEventListener('focus', handleReturnToApp);

    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', handleReturnToApp);
      window.removeEventListener('focus', handleReturnToApp);
    };
  }, [userId, subStatus.status, subStatus.expiresAt, googleUser?.email, showSubscriptionModal]);

  const isLoadingSeriesInFlightRef = useRef<boolean>(false);

  const loadSeriesData = async (isSilent = false, overrideUserId?: string, overrideUserEmail?: string, retryCount = 0) => {
    // Prevent duplicate overlapping /api/series requests during mount + focus/visibility bursts
    if (isSilent && retryCount === 0 && isLoadingSeriesInFlightRef.current) {
      return;
    }
    isLoadingSeriesInFlightRef.current = true;

    // Show skeleton loader if we don't have any real cached series loaded yet
    if (!isSilent && seriesList.length === 0) {
      setLoading(true);
    }
    const safetyTimer = setTimeout(() => {
      setLoading(false);
    }, 20000);

    const controller = new AbortController();
    const timeoutId = setTimeout(() => {
      controller.abort();
    }, 35000); // 35 second timeout for cold-start / Facebook In-App Browser slow mobile connections

    try {
      const activeUid = overrideUserId !== undefined ? overrideUserId : userId;
      const activeEmail = overrideUserEmail !== undefined ? overrideUserEmail : (googleUser?.email || '');
      const emailParam = activeEmail ? `&userEmail=${encodeURIComponent(activeEmail)}` : '';
      // Only add cache-buster on retries; normal requests rely on server ETag + Cache-Control: no-cache for instant 304 bandwidth savings
      const cacheBust = retryCount > 0 ? `&_t=${Date.now()}` : '';
      const response = await fetch(`/api/series?userId=${encodeURIComponent(activeUid || '')}${emailParam}${cacheBust}`, {
        signal: controller.signal,
        cache: retryCount > 0 ? 'no-store' : 'no-cache'
      });
      clearTimeout(timeoutId);
      let data: any = null;
      if (response && response.ok) {
        const contentType = response.headers.get('content-type') || '';
        if (contentType.includes('application/json')) {
          data = await response.json().catch(() => null);
        } else {
          console.warn('[loadSeriesData] API returned non-JSON response (likely backend waking up):', contentType);
        }
      } else {
        console.warn('[loadSeriesData] API returned non-OK status:', response?.status);
      }

      let fetchedSeries: Series[] = [];
      let isFromAuthoritativeServer = false;
      if (data && Array.isArray(data.series)) {
        fetchedSeries = filterOutFakeSeedSeries(data.series);
        // Only treat as authoritative if non-empty (an empty [] during Render cold start or SW fallback should trigger retry!)
        if (fetchedSeries.length > 0) {
          isFromAuthoritativeServer = true;
        }
      }

      if (!isFromAuthoritativeServer) {
        // Resilient fallback: Recover ONLY real posted series from client cache (never fake sample stories)
        const backupStr = localStorage.getItem('chakrapp_cached_series') || localStorage.getItem('chakrapp_master_series_backup');
        if (backupStr) {
          try {
            const parsed = JSON.parse(backupStr);
            if (Array.isArray(parsed) && parsed.length > 0) {
              fetchedSeries = filterOutFakeSeedSeries(parsed);
            }
          } catch (e) {}
        }
        // Auto-retry if server returned 502/503/HTML or empty [] during Render cold start (critical for Facebook In-App Browser which has empty localStorage!)
        if (retryCount < 5) {
          const retryDelay = Math.min(6000, 1800 + retryCount * 1000);
          setTimeout(() => {
            loadSeriesData(fetchedSeries.length > 0, overrideUserId, overrideUserEmail, retryCount + 1);
          }, retryDelay);
        }
      }

      if (fetchedSeries.length > 0) {
        const finalSeriesList = filterOutFakeSeedSeries(fetchedSeries);
        const buildFingerprint = (arr: Series[]) => {
          if (!arr || arr.length === 0) return '0';
          let lockedCount = 0;
          let totalEps = 0;
          let viewSum = 0;
          let latestUpdated = '';
          for (const item of arr) {
            const eps = Array.isArray(item.episodes) ? item.episodes : [];
            totalEps += eps.length;
            viewSum += Number(item.views || item.totalViews || 0);
            if (item.updatedAt && item.updatedAt > latestUpdated) latestUpdated = item.updatedAt;
            for (const ep of eps) {
              if (ep?.isLocked) lockedCount++;
              viewSum += Number(ep?.views || 0);
            }
          }
          return `${arr.length}:${totalEps}:${lockedCount}:${viewSum}:${latestUpdated}:${arr[0]?.id || ''}:${arr[arr.length - 1]?.id || ''}`;
        };

        const nextFp = buildFingerprint(finalSeriesList);
        const prevFp = buildFingerprint(seriesList);

        if (!isSilent || nextFp !== prevFp || seriesList.length === 0) {
          setSeriesList(finalSeriesList);
          try {
            const serialized = JSON.stringify(finalSeriesList);
            localStorage.setItem('chakrapp_cached_series', serialized);
            try {
              localStorage.setItem('chakrapp_master_series_backup', serialized);
            } catch (_) {}
          } catch (_) {}
        }
      }

      // Always verify VIP status against the authoritative /api/subscription-status endpoint
      if (activeUid || userId) {
        syncLocalSubscriptionStatus(activeUid || userId, overrideUserEmail || googleUser?.email);
      }

      // Sync selected drama on refresh using latest ref values without interrupting video playback if unchanged
      const currentSel = selectedSeriesRef.current;
      const currentActive = activeEpisodeRef.current;
      if (currentSel) {
        const freshSeries = fetchedSeries.find((s: Series) => s.id === currentSel.id);
        if (freshSeries) {
          // Update selectedSeries state if episodes or any series settings changed
          const isSeriesChanged =
            !currentSel ||
            freshSeries.episodes?.length !== currentSel.episodes?.length ||
            freshSeries.title !== currentSel.title ||
            freshSeries.category !== currentSel.category ||
            freshSeries.subGenre !== currentSel.subGenre ||
            freshSeries.episodeLayout !== currentSel.episodeLayout ||
            freshSeries.vipStartEpisode !== currentSel.vipStartEpisode ||
            freshSeries.hideQualityBadge !== currentSel.hideQualityBadge ||
            freshSeries.quality !== currentSel.quality ||
            freshSeries.seasonNumber !== currentSel.seasonNumber ||
            freshSeries.isEnded !== currentSel.isEnded;
          if (isSeriesChanged || !isSilent) {
            setSelectedSeries(freshSeries);
            selectedSeriesRef.current = freshSeries;
          }
          const freshEps = Array.isArray(freshSeries.episodes) ? freshSeries.episodes : [];
          if (currentActive) {
            const freshEp = freshEps.find((e: Episode) => Number(e.episodeNumber) === Number(currentActive.episodeNumber));
            if (freshEp) {
              // Update activeEpisode if URL, server links, ID, or VIP lock state changed
              const isEpChanged =
                freshEp.videoUrl !== currentActive.videoUrl ||
                freshEp.serverKhmerUrl !== currentActive.serverKhmerUrl ||
                freshEp.serverEnglishUrl !== currentActive.serverEnglishUrl ||
                freshEp.hlsUrl !== currentActive.hlsUrl ||
                freshEp.id !== currentActive.id ||
                freshEp.isLocked !== currentActive.isLocked;
              if (isEpChanged || !isSilent) {
                setActiveEpisode(freshEp);
                activeEpisodeRef.current = freshEp;
              }
            }
          } else if (freshEps.length > 0) {
            // Auto-select Episode 1 if selectedSeries previously loaded without episodes (prevents blank missing video player!)
            const sorted = [...freshEps].sort((a, b) => (Number(a.episodeNumber) || 0) - (Number(b.episodeNumber) || 0));
            if (sorted[0]) {
              setActiveEpisode(sorted[0]);
              activeEpisodeRef.current = sorted[0];
            }
          }
        }
      }
    } catch (err) {
      console.warn('[Network Recovery] Error fetching dramas:', err);
      // Fallback: Recover ONLY real posted series from local storage cache (never fake sample stories)
      const cachedStr = localStorage.getItem('chakrapp_cached_series') || localStorage.getItem('chakrapp_master_series_backup');
      let fallbackList: Series[] = [];
      if (cachedStr) {
        try {
          const cached = JSON.parse(cachedStr);
          if (Array.isArray(cached) && cached.length > 0) {
            fallbackList = filterOutFakeSeedSeries(cached);
          }
        } catch (_) {}
      }
      setSeriesList(prev => {
        const cleanedPrev = filterOutFakeSeedSeries(prev || []);
        return cleanedPrev.length > 0 ? cleanedPrev : fallbackList;
      });
      // Auto-retry in the background if internet connection is slow/intermittent (up to 5 times)
      if (retryCount < 5) {
        const retryDelay = Math.min(6000, 2000 + retryCount * 1000);
        setTimeout(() => {
          loadSeriesData(fallbackList.length > 0, overrideUserId, overrideUserEmail, retryCount + 1);
        }, retryDelay);
      }
    } finally {
      isLoadingSeriesInFlightRef.current = false;
      clearTimeout(timeoutId);
      clearTimeout(safetyTimer);
      setLoading(false);
    }
  };

  const handleResetPasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setResetError('');
    setResetSuccess('');

    const rawId = toAsciiNum(resetEmail || '').trim();
    const cleanTargetId = rawId.includes('@')
      ? rawId.toLowerCase()
      : normalizeCambodiaLocalPhone(rawId) || rawId.replace(/[\s\-\(\)]/g, '');

    if (!cleanTargetId) {
      setResetError('សូមមេត្តាបញ្ចូលលេខទូរសព្ទ ឬ គណនីរបស់អ្នក!');
      return;
    }

    if (newPassword.length < 4) {
      setResetError('លេខកូដសម្ងាត់ថ្មីត្រូវមានយ៉ាងតិច ៤ ខ្ទង់!');
      return;
    }

    if (newPassword !== confirmNewPassword) {
      setResetError('ការបញ្ជាក់លេខកូដសម្ងាត់មិនត្រូវគ្នាទេ!');
      return;
    }

    try {
      const response = await fetch('/api/reset-password', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          email: cleanTargetId,
          userid: cleanTargetId,
          vcode: toAsciiNum(resetVcode || '').trim(),
          newPassword
        })
      });

      const data = await response.json();
      if (response.ok && data.success) {
        try {
          sessionStorage.removeItem('chakrapp_pending_reset');
        } catch (_) {}
        setResetSuccess('✓ បង្កើត និងប្ដូរលេខកូដសម្ងាត់ថ្មីបានជោគជ័យ! ប្រព័ន្ធបានចូលប្រើប្រាស់គណនីជូនលោកអ្នកស្វ័យប្រវត្តិ...');
        if (data.user) {
          authSessionRef.current = advanceAuthSession(authSessionRef.current, data.user.email || cleanTargetId);
          const u = {
            email: data.user.email || cleanTargetId,
            name: data.user.name || data.user.email || cleanTargetId,
            picture: data.user.picture || `https://api.dicebear.com/7.x/identicon/svg?seed=${encodeURIComponent(data.user.email || cleanTargetId)}`,
            phone: data.user.phone || (cleanTargetId.includes('@') ? '' : cleanTargetId),
            chakraId: data.user.chakraId,
            adminToken: data.user.adminToken
          };
          localStorage.setItem('chakrapp_google_user', JSON.stringify(u));
          setGoogleUser(u);
          setUserId(u.email);
          setUsername(u.name);
          syncLocalSubscriptionStatus(u.email, u.email);
        }
        setNewPassword('');
        setConfirmNewPassword('');
        setForgotPasswordActive(false);
        setTimeout(() => {
          setShowResetPasswordModal(false);
          setResetSuccess('');
          setShowGoogleModal(false);
        }, 1200);
      } else {
        setResetError(sanitizePasswordErrorMessage(data.error) || 'មានបញ្ហាក្នុងការប្ដូរពាក្យសម្ងាត់។');
      }
    } catch (err) {
      setResetError('មិនអាចភ្ជាប់ទៅកាន់ម៉ាស៊ីនបម្រើបានឡើយ។');
    }
  };

  const executeAuthSubmit = async () => {
    if (isSubmittingAuth) return;
    setErrorGoogleLogin('');

    if (authMode === 'login') {
      const trimmedRaw = (loginPhone || '').trim();
      const isEmailInput = trimmedRaw.includes('@');
      const asciiInput = isEmailInput ? trimmedRaw.toLowerCase() : toAsciiNum(trimmedRaw).replace(/[\s\-\(\)]/g, '');
      if (!asciiInput) {
        setErrorGoogleLogin('សូមមេត្តាបញ្ចូលលេខទូរសព្ទ ឬ អាសយដ្ឋាន Email របស់អ្នក!');
        return;
      }
      if (!loginPassword || loginPassword.length < 4) {
        setErrorGoogleLogin('លេខកូដសម្ងាត់ (Password) ត្រូវមានយ៉ាងហោចណាស់ ៤ តួអក្សរ!');
        return;
      }

      setIsSubmittingAuth(true);
      try {
        const res = await fetch('/api/auth/google-login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ 
            email: asciiInput, 
            name: asciiInput,
            password: loginPassword,
            action: 'login',
            phone: isEmailInput ? '' : asciiInput
          })
        });

        let data: any = {};
        try {
          data = await res.json();
        } catch (jsonErr) {}

        if (res.ok && data.success) {
          authSessionRef.current = advanceAuthSession(authSessionRef.current, data.email || '');
          const nextSub = data.subscriptionInfo && isSubInfoActive(data.subscriptionInfo)
            ? mergeSubscriptionStatus(data.subscriptionInfo, null, null)
            : { status: (data.subscriptionInfo?.status === 'expired' ? 'expired' : 'none') as 'active' | 'expired' | 'none', expiresAt: '', timeLeftSeconds: 0 };
          const isVipNow = isSubInfoActive(nextSub);
          const uObj = {
            email: data.email,
            name: data.name,
            picture: data.picture,
            phone: data.phone,
            chakraId: data.chakraId,
            adminToken: data.adminToken,
            isVip: isVipNow,
            isSubscribed: isVipNow,
            subscriptionStatus: nextSub.status,
            subscriptionInfo: nextSub
          };

          localStorage.setItem('chakrapp_google_user', JSON.stringify(uObj));
          if (data.adminToken) {
            localStorage.setItem('chakrapp_admin_user', JSON.stringify({
              email: data.email,
              name: data.name,
              picture: data.picture,
              adminToken: data.adminToken
            }));
          }

          setSubStatus(nextSub);
          subStatusRef.current = nextSub;
          try {
            if (isVipNow) {
              localStorage.setItem('chakrapp_cached_sub', JSON.stringify(nextSub));
            } else {
              localStorage.removeItem('chakrapp_cached_sub');
            }
          } catch (_) {}
          if (isVipNow) {
            markVipCongratsSeenSilently(data.email, nextSub, localStorage);
            setShowSubscriptionModal(false);
            setShowVipSuccessModal(false);
          }

          setGoogleUser(uObj);
          setUserId(data.email);
          setUsername(data.name);
          setShowGoogleModal(false);
          setLoginPhone('');
          setLoginPassword('');
        } else {
          setErrorGoogleLogin(sanitizePasswordErrorMessage(data.error));
        }
      } catch (err: any) {
        setErrorGoogleLogin('មានបញ្ហាក្នុងការតភ្ជាប់គណនីរបស់អ្នក! សូមពិនិត្យអ៊ីនធឺណិត ឬព្យាយាមម្ដងទៀត។');
      } finally {
        setIsSubmittingAuth(false);
      }
      return;
    }

    // REGISTRATION MODE SUBMISSION
    if (authMode === 'register') {
      const asciiPhone = toAsciiNum(customPhone || '').trim().replace(/[\s\-\(\)]/g, '');
      if (!asciiPhone) {
        setErrorGoogleLogin('សូមមេត្តាបញ្ចូលលេខទូរសព្ទរបស់អ្នក!');
        return;
      }
      const cleanPhone = asciiPhone.replace(/[^0-9+]/g, '');
      const isPhone = /^[+]?[0-9]{8,15}$/.test(cleanPhone);
      if (!isPhone) {
        setErrorGoogleLogin('សូមមេត្តាបញ្ចូលលេខទូរសព្ទឱ្យបានត្រឹមត្រូវ! (ឧទាហរណ៍៖ 0961234567)');
        return;
      }

      const displayName = (customFirstName || '').trim();
      if (!displayName) {
        setErrorGoogleLogin('សូមមេត្តាបញ្ចូលឈ្មោះរបស់អ្នក!');
        return;
      }

      const hasLetter = /[a-zA-Z]/.test(customPassword);
      const hasNumber = /[0-9]/.test(customPassword);
      if (!customPassword || customPassword.length < 6 || !hasLetter || !hasNumber) {
        setErrorGoogleLogin('លេខកូដសម្ងាត់ត្រូវមានយ៉ាងតិច ៦ ខ្ទង់ និងមានផ្សំឡើងដោយអក្សរ (A-Z) និងលេខ (0-9) លាយគ្នា!');
        return;
      }

      if (customPassword !== customConfirmPassword) {
        setErrorGoogleLogin('ការបញ្ជាក់លេខកូដសម្ងាត់មិនត្រូវគ្នាឡើយ! សូមពិនិត្យឡើងវិញ។');
        return;
      }

      setIsSubmittingAuth(true);
      try {
        const res = await fetch('/api/auth/google-login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ 
            email: asciiPhone, 
            name: displayName,
            password: customPassword,
            action: 'register',
            phone: asciiPhone
          })
        });

        let data: any = {};
        try {
          data = await res.json();
        } catch (jsonErr) {}

        if (res.ok && data.success) {
          authSessionRef.current = advanceAuthSession(authSessionRef.current, data.email || '');
          const noneSub = { status: 'none' as const, expiresAt: '', timeLeftSeconds: 0 };
          const uObj = {
            email: data.email,
            name: data.name,
            picture: data.picture,
            phone: data.phone,
            chakraId: data.chakraId,
            isVip: false,
            isSubscribed: false,
            subscriptionStatus: 'none' as const,
            subscriptionInfo: noneSub
          };
          localStorage.setItem('chakrapp_google_user', JSON.stringify(uObj));
          localStorage.removeItem('chakrapp_cached_sub');
          setSubStatus(noneSub);
          subStatusRef.current = noneSub;
          setGoogleUser(uObj);
          setUserId(data.email);
          setUsername(data.name);
          setShowGoogleModal(false);
          setCustomFirstName('');
          setCustomPhone('');
          setCustomPassword('');
          setCustomConfirmPassword('');
        } else {
          setErrorGoogleLogin(data.error || 'ការចុះឈ្មោះបានបរាជ័យ។');
        }
      } catch (err: any) {
        setErrorGoogleLogin('មានបញ្ហាក្នុងការតភ្ជាប់គណនីរបស់អ្នក! សូមពិនិត្យអ៊ីនធឺណិត ឬព្យាយាមម្ដងទៀត។');
      } finally {
        setIsSubmittingAuth(false);
      }
    }
  };

  const handleGoogleSignIn = () => {
    setErrorGoogleLogin('');
    
    // Get client ID from environment or use fallback client ID
    const clientId = (import.meta as any).env.VITE_GOOGLE_CLIENT_ID || "291879977344-ufcj65s2jc046boq1hkg6c80lusvs8jb.apps.googleusercontent.com";
    
    // Auto detect current website origin as redirect URI
    const redirectUri = window.location.origin.replace(/\/+$/, '');

    // Detect if mobile/tablet screen or iOS/Android
    const isMobile = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent) || 
                     window.innerWidth < 768;

    if (isMobile) {
      // On mobile devices, popup windows fail in iOS Safari & Android browsers.
      // ALWAYS use clean full-page redirect with state=mobile for 100% reliable login!
      const googleAuthUrl = `https://accounts.google.com/o/oauth2/v2/auth?client_id=${clientId}&redirect_uri=${encodeURIComponent(redirectUri)}&response_type=token&scope=email%20profile&prompt=select_account&state=mobile`;
      window.location.href = googleAuthUrl;
      return;
    }

    // Desktop: centered popup window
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

  const handleFormSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await executeAuthSubmit();
  };

  const handleLogout = () => {
    // 1. Advance session version FIRST so any in-flight profile/subscription fetches are immediately ignored
    authSessionRef.current = advanceAuthSession(authSessionRef.current, '');

    // 2. Synchronously clear client storage & cookies for 0ms instantaneous UI response
    localStorage.removeItem('chakrapp_google_user');
    localStorage.removeItem('chakrapp_cached_sub');
    localStorage.removeItem('chakrapp_admin_user');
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
      const cleanUrl = new URL(window.location.href);
      let changed = false;
      if (cleanUrl.searchParams.has('access_token')) {
        cleanUrl.searchParams.delete('access_token');
        changed = true;
      }
      if (cleanUrl.hash && cleanUrl.hash.includes('access_token')) {
        cleanUrl.hash = '';
        changed = true;
      }
      if (changed) {
        window.history.replaceState({}, document.title, cleanUrl.toString());
      }
    } catch (_) {}

    // 3. Create or retrieve clean guest anonymous identification key
    let anonId = localStorage.getItem('chakrapp_anon_id');
    if (!anonId || !anonId.startsWith('anon-')) {
      anonId = 'anon-' + Math.floor(100000 + Math.random() * 900000);
      localStorage.setItem('chakrapp_anon_id', anonId);
    }

    const clearedSub = { status: 'none' as const, expiresAt: '', timeLeftSeconds: 0 };
    subStatusRef.current = clearedSub;

    // 4. Update all React states in a single synchronous batch (no page jump!)
    setShowLogoutModal(false);
    setShowGoogleModal(false);
    setShowSubscriptionModal(false);
    setShowVipSuccessModal(false);
    setGoogleUser(null);
    setSubStatus(clearedSub);
    setUserId(anonId);
    setUsername('ភ្ញៀវសាកល្បង');

    // Only close active episode if the user was watching a VIP-locked episode (> 2)
    if (activeEpisode && Number(activeEpisode.episodeNumber) > 2) {
      setActiveEpisode(null);
    }

    // 5. Broadcast logout signal to other tabs and notify backend asynchronously in background
    try {
      const bc = new BroadcastChannel('chakrapp_oauth_channel');
      bc.postMessage({ type: 'AUTH_LOGOUT' });
      setTimeout(() => bc.close(), 100);
    } catch (_) {}

    fetch('/api/auth/logout', { method: 'POST' }).catch(() => {});
  };

  const handleUpdateProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setProfileError('');
    setProfileSuccess('');

    const lastNameStr = profileEditLastName.trim();
    const firstNameStr = profileEditFirstName.trim();

    if (!lastNameStr || !firstNameStr) {
      setProfileError('សូមបំពេញទាំងនាមត្រកូល និងនាមខ្លួនរបស់អ្នក!');
      return;
    }

    const combinedName = `${lastNameStr} ${firstNameStr}`;

    try {
      const res = await fetch('/api/auth/update-profile', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: googleUser?.email,
          name: combinedName,
          picture: profileEditPicture,
          phone: profileEditPhone.trim()
        })
      });
      const data = await res.json();

      if (res.ok && data.success) {
        const updatedUser = {
          email: data.email,
          name: data.name,
          picture: data.picture,
          phone: data.phone,
          chakraId: data.chakraId || googleUser?.chakraId,
          pictureLastUpdatedAt: data.pictureLastUpdatedAt || googleUser?.pictureLastUpdatedAt
        };
        setGoogleUser(updatedUser);
        setUsername(data.name);
        localStorage.setItem('chakrapp_google_user', JSON.stringify(updatedUser));
        setProfileSuccess('រក្សាទុកព័ត៌មានគណនីបានជោគជ័យ!');
      } else {
        setProfileError(data.error || 'ការកែប្រែគណនីបានបរាជ័យ។');
      }
    } catch (err) {
      setProfileError('មានបញ្ហាក្នុងការតភ្ជាប់ទៅកាន់ម៉ាស៊ីនបម្រើ!');
    }
  };

  const handleUpdatePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setProfileError('');
    setProfileSuccess('');

    if (!profileNewPassword || profileNewPassword.length < 4) {
      setProfileError('លេខកូដសម្ងាត់ថ្មីត្រូវមានយ៉ាងតិច ៤ ខ្ទង់!');
      return;
    }

    if (profileNewPassword !== profileConfirmNewPassword) {
      setProfileError('ការបញ្ជាក់លេខកូដសម្ងាត់មិនត្រូវគ្នាឡើយ!');
      return;
    }

    try {
      const res = await fetch('/api/auth/update-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: googleUser?.email,
          newPassword: profileNewPassword
        })
      });
      const data = await res.json();

      if (res.ok && data.success) {
        setProfileSuccess('លេខកូដសម្ងាត់ត្រូវបានផ្លាស់ប្ដូរដោយជោគជ័យ!');
        setProfileNewPassword('');
        setProfileConfirmNewPassword('');
      } else {
        // Fallback to /api/reset-password if remote backend had a legacy cooldown restriction
        const fallbackRes = await fetch('/api/reset-password', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            email: googleUser?.email,
            userid: googleUser?.email,
            newPassword: profileNewPassword
          })
        });
        const fallbackData = await fallbackRes.json();
        if (fallbackRes.ok && fallbackData.success) {
          setProfileSuccess('លេខកូដសម្ងាត់ត្រូវបានផ្លាស់ប្ដូរដោយជោគជ័យ!');
          setProfileNewPassword('');
          setProfileConfirmNewPassword('');
        } else {
          setProfileError(fallbackData.error || data.error || 'ការផ្លាស់ប្ដូរលេខកូដសម្ងាត់បានបរាជ័យ។');
        }
      }
    } catch (err) {
      setProfileError('មានបញ្ហាក្នុងការតភ្ជាប់ទៅកាន់ម៉ាស៊ីនបម្រើ!');
    }
  };

  // Human Time Tick Formatter for Expiration Countdown
  const formatCountdown = (totalSeconds: number) => {
    if (totalSeconds <= 0) return 'ផុតកំណត់សាកល្បង VIP';
    const days = Math.floor(totalSeconds / (24 * 3600));
    const hours = Math.floor((totalSeconds % (24 * 3600)) / 3600);
    const mins = Math.floor((totalSeconds % 3600) / 60);
    const secs = totalSeconds % 60;

    let text = '';
    if (days > 0) text += `${days}ថ្ងៃ `;
    text += `${hours.toString().padStart(2, '0')}:${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
    return text;
  };

  const cleanedSeriesList = useMemo(() => filterOutFakeSeedSeries(seriesList || []), [seriesList]);

  // Precompute domain & category counts once per seriesList change (eliminates 50+ redundant loops per render on mobile)
  const domainCountsMap = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const tab of DOMAIN_TABS) {
      counts[tab.id] = getSeriesForDomainAndCategory(cleanedSeriesList, tab.id, 'ទាំងអស់').length;
    }
    return counts;
  }, [cleanedSeriesList]);

  const categoryCountsMap = useMemo(() => {
    const counts: Record<string, number> = {};
    const cats = DOMAIN_CATEGORIES[mainDomainTab] || DOMAIN_CATEGORIES.series;
    for (const cat of cats) {
      counts[cat] = getSeriesForDomainAndCategory(cleanedSeriesList, mainDomainTab, cat).length;
    }
    return counts;
  }, [cleanedSeriesList, mainDomainTab]);

  const khmerSubGenreCountsMap = useMemo(() => {
    if (mainDomainTab !== 'series') return {} as Record<string, number>;
    const counts: Record<string, number> = {};
    for (const genre of KHMER_SUB_GENRES) {
      counts[genre] = getSeriesForDomainAndCategory(cleanedSeriesList, 'series', activeCategory, genre).length;
    }
    return counts;
  }, [cleanedSeriesList, mainDomainTab, activeCategory]);

  // Top 10 Most Viewed Series across the entire website calculated by sum of all episode views + direct views
  const top10HotSeries = useMemo(() => {
    if (cleanedSeriesList.length === 0) return [];
    const domainFiltered = cleanedSeriesList.filter(s => getSeriesDomain(s) === mainDomainTab && s.episodes && s.episodes.length > 0);
    return [...domainFiltered]
      .sort((a, b) => {
        const viewsA = getSeriesTotalViews(a);
        const viewsB = getSeriesTotalViews(b);
        if (viewsB !== viewsA) return viewsB - viewsA;
        return (b.likes?.length || 0) - (a.likes?.length || 0);
      })
      .slice(0, 10);
  }, [cleanedSeriesList, mainDomainTab]);

  // All series in the current domain, optimally sorted
  const currentDomainAllSeries = useMemo(() => {
    const raw = cleanedSeriesList.filter(s => getSeriesDomain(s) === mainDomainTab);
    return sortSeriesOptimally(raw, catalogSortMode);
  }, [cleanedSeriesList, mainDomainTab, catalogSortMode]);

  // Multi-filter client-side searching & category scoping with useMemo for high performance
  const filteredSeries = useMemo(() => {
    const query = searchText.toLowerCase().trim();
    const rawDomainSeries = getSeriesForDomainAndCategory(
      cleanedSeriesList,
      mainDomainTab,
      activeCategory,
      mainDomainTab === 'series' ? activeSubGenre : undefined
    );
    const letterScoped = selectedLetter
      ? rawDomainSeries.filter(s => matchesAlphabetFilter(s, selectedLetter))
      : rawDomainSeries;
    const domainSeries = sortSeriesOptimally(letterScoped, catalogSortMode);

    if (!query) {
      if (activeCategory === 'កំពុងពេញនិយម' && catalogSortMode === 'best') {
        return [...domainSeries].sort((a, b) => (getSeriesTotalViews(b) - getSeriesTotalViews(a)) || ((b.likes?.length || 0) - (a.likes?.length || 0)));
      }
      return domainSeries;
    }

    // Advanced Khmer & English approximate/similarity search matching engine with relevance scoring
    const normalizeTextForSearch = (val: string) => {
      if (!val) return '';
      return val
        .toLowerCase()
        .replace(/\s+/g, '') // remove spaces for space-insensitive matching
        .replace(/[.,\/#!$%\^&\*;:{}=\-_`~()?"'៕]/g, ''); // remove punctuation
    };

    const normQuery = normalizeTextForSearch(query);
    const queryWords = query.split(/\s+/).filter(w => w.length > 0);

    const scoredItems = domainSeries.map(s => {
      let score = 0;
      const title = s.title ? s.title.toLowerCase() : '';
      const desc = s.description ? s.description.toLowerCase() : '';
      const normTitle = normalizeTextForSearch(s.title || '');
      const normDesc = normalizeTextForSearch(s.description || '');

      // Exact title match gets highest score
      if (title === query) {
        score += 1000;
      }
      // Direct title substring match
      else if (title.includes(query)) {
        score += 500;
      }
      // Space-insensitive title match (extremely robust for Khmer which doesn't always have spacing)
      else if (normTitle.includes(normQuery)) {
        score += 400;
      }

      // Word-by-word matches in title
      queryWords.forEach(word => {
        if (title.includes(word) || normTitle.includes(normalizeTextForSearch(word))) {
          score += 150;
        }
      });

      // Starts with query
      if (normTitle.startsWith(normQuery)) {
        score += 200;
      }

      // Exact / substring matching in description
      if (desc.includes(query)) {
        score += 100;
      } else if (normDesc.includes(normQuery)) {
        score += 80;
      }

      // Word-by-word matches in description
      queryWords.forEach(word => {
        if (desc.includes(word) || normDesc.includes(normalizeTextForSearch(word))) {
          score += 30;
        }
      });

      // Category matching
      const cat = s.category ? s.category.toLowerCase() : '';
      if (cat.includes(query) || normalizeTextForSearch(cat).includes(normQuery)) {
        score += 50;
      }

      return { series: s, score };
    });

    // Filter items with score > 0, and sort them descending by score
    return scoredItems
      .filter(item => item.score > 0)
      .sort((a, b) => b.score - a.score)
      .map(item => item.series);
  }, [seriesList, mainDomainTab, activeCategory, activeSubGenre, searchText, selectedLetter, catalogSortMode]);

  const handleSelectSeries = useCallback((s: Series) => {
    if (!s) return;
    if (!selectedSeriesRef.current && typeof window !== 'undefined') {
      homeScrollYRef.current = window.scrollY || window.pageYOffset || 0;
    }
    prewarmImage(s.coverUrl);
    const targetDomain = getSeriesDomain(s);
    setMainDomainTab(targetDomain);
    setSelectedSeriesByDomain(prev => ({ ...prev, [targetDomain]: s }));
    selectedSeriesRef.current = s;
    const episodes = Array.isArray(s.episodes) ? s.episodes : [];
    const firstEp = episodes.length > 0
      ? [...episodes].sort((a, b) => (Number(a.episodeNumber) || 0) - (Number(b.episodeNumber) || 0))[0]
      : null;

    if (firstEp) {
      setActiveEpisodeByDomain(prev => ({ ...prev, [targetDomain]: firstEp }));
      activeEpisodeRef.current = firstEp;
      try {
        const url = new URL(window.location.href);
        url.searchParams.set('tab', targetDomain);
        url.searchParams.set('series', s.id);
        url.searchParams.set('ep', firstEp.episodeNumber.toString());
        window.history.replaceState({}, '', url.toString());
      } catch (_) {}
    } else {
      setActiveEpisodeByDomain(prev => ({ ...prev, [targetDomain]: null }));
      activeEpisodeRef.current = null;
      try {
        const url = new URL(window.location.href);
        url.searchParams.set('tab', targetDomain);
        url.searchParams.set('series', s.id);
        url.searchParams.delete('ep');
        window.history.replaceState({}, '', url.toString());
      } catch (_) {}
    }

    // Jump cleanly to top so the video player opens immediately in view
    try {
      window.scrollTo(0, 0);
    } catch (_) {}
  }, []);

  const renderSeriesCard = (s: Series, index: number, shelfIndex: number = 0, isGrid: boolean = false, hotRank?: number) => {
    return (
      <SeriesCard
        key={s.id}
        series={s}
        appTheme={appTheme}
        index={index}
        shelfIndex={shelfIndex}
        isGrid={isGrid}
        hotRank={hotRank}
        onClick={() => handleSelectSeries(s)}
      />
    );
  };

  return (
    <div 
      className={`min-h-screen flex flex-col selection:bg-cyan-400 selection:text-black antialiased font-sans relative overflow-x-hidden transition-colors duration-300 ${
        appTheme === 'light'
          ? 'bg-slate-50 text-zinc-900'
          : appTheme === 'cosmic'
            ? 'bg-[#05060f] text-zinc-100'
            : 'bg-black text-zinc-100'
      }`}
      style={{
        backgroundImage: 'none',
        backgroundColor: appTheme === 'light' ? '#f8fafc' : appTheme === 'cosmic' ? '#05060f' : '#000000'
      }}
    >
      {/* 1. Sticky Header Hero Bar - Translucent Glassmorphism on desktop, crisp fast backdrop on mobile */}
      <header className={`sticky top-0 z-40 border-b sm:backdrop-blur-xl transition-all duration-200 transform-gpu will-change-transform ${
        appTheme === 'cosmic'
          ? 'bg-[#0e0f2b]/95 sm:bg-[#0e0f2b]/60 border-[#c19a49]/20 shadow-lg shadow-black/25 text-zinc-100'
          : appTheme === 'dark'
            ? 'bg-black/95 sm:bg-black/55 border-zinc-800/40 shadow-lg shadow-black/30 text-zinc-100'
            : 'bg-white/95 sm:bg-white/65 border-zinc-200/60 shadow-sm text-zinc-900'
      }`}>
        <div className="max-w-7xl xl:max-w-[1820px] 2xl:max-w-[1920px] mx-auto px-2.5 sm:px-6 lg:px-8 xl:px-12 h-14 sm:h-18 flex items-center justify-between relative z-10 gap-1.5 sm:gap-3">
          
          {/* Logo Brand */}
          <div 
            className="flex items-center gap-1.5 sm:gap-2.5 cursor-pointer group flex-shrink-0"
            onClick={() => {
              // If currently viewing or playing a series/episode, go back to home on logo click
              if (selectedSeries) {
                setSelectedSeries(null);
                setActiveEpisode(null);
              }
            }}
          >
            <div className="transition-transform duration-300 group-hover:scale-105 active:scale-95 flex-shrink-0">
              <ImperialLogo className="w-8 h-8 sm:w-11 sm:h-11" />
            </div>
            <div className="flex flex-col flex-shrink-0">
              <span className={`text-sm sm:text-lg font-black tracking-widest font-sans leading-none uppercase flex items-center gap-1.5 transition-colors ${
                appTheme === 'light' ? 'text-zinc-900' : 'rainbow-text-glow'
              }`}>
                ចក្រភព
              </span>
            </div>
          </div>

          {/* Desktop Search Bar (Centered in Header) */}
          <div className="hidden md:flex flex-1 max-w-sm lg:max-w-md xl:max-w-lg mx-2.5 sm:mx-4 relative z-30">
            <div className="relative w-full">
              <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-cyan-400 pointer-events-none" />
              <input
                ref={desktopSearchInputRef}
                type="text"
                placeholder="ស្វែងរករឿងភាគ ឬភាពយន្ត..."
                value={searchText}
                onChange={(e) => {
                  setSearchText(e.target.value);
                  if (selectedSeries && e.target.value.trim()) {
                    setSelectedSeries(null);
                    setActiveEpisode(null);
                  }
                }}
                onFocus={() => setIsSearchFocused(true)}
                onBlur={() => {
                  setTimeout(() => setIsSearchFocused(false), 250);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && searchText.trim()) {
                    saveToSearchHistory(searchText.trim());
                    setIsSearchFocused(false);
                    if (selectedSeries) {
                      setSelectedSeries(null);
                      setActiveEpisode(null);
                    }
                  }
                }}
                className={`w-full pl-10 pr-9 py-2 text-xs sm:text-sm rounded-xl focus:outline-none transition-all font-sans shadow-xs ${
                  appTheme === 'light'
                    ? 'bg-zinc-100/90 text-zinc-900 placeholder-zinc-400 border border-zinc-250 focus:bg-white focus:border-cyan-500/80 focus:ring-2 focus:ring-cyan-500/20'
                    : 'bg-zinc-900/85 text-white placeholder-zinc-500 border border-zinc-800 focus:border-cyan-500/50 focus:ring-2 focus:ring-cyan-500/20'
                }`}
              />
              {searchText && (
                <button
                  type="button"
                  onClick={() => setSearchText('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-zinc-400 hover:text-white rounded-full transition-colors cursor-pointer"
                  title="សម្អាត"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {/* Search History Dropdown Desktop */}
            {isSearchFocused && searchHistory.length > 0 && (
              <div 
                className={`absolute top-full left-0 right-0 mt-1.5 rounded-2xl border shadow-2xl z-50 overflow-hidden py-2 ${
                  appTheme === 'light' 
                    ? 'bg-white border-zinc-250 text-zinc-800' 
                    : 'bg-[#121216]/95 backdrop-blur-md border-zinc-800 text-zinc-200'
                }`}
              >
                <div className={`px-3.5 py-1.5 text-[10px] font-bold tracking-wider font-sans uppercase mb-1 ${
                  appTheme === 'light' ? 'text-zinc-400' : 'text-zinc-500'
                }`}>
                  ប្រវត្តិស្វែងរកថ្មីៗ
                </div>
                <div className="max-h-56 overflow-y-auto scrollbar-none">
                  {searchHistory.map((item, idx) => (
                    <div
                      key={idx}
                      onMouseDown={(e) => {
                        e.preventDefault();
                        setSearchText(item);
                        saveToSearchHistory(item);
                        setIsSearchFocused(false);
                        if (selectedSeries) {
                          setSelectedSeries(null);
                          setActiveEpisode(null);
                        }
                      }}
                      className={`flex items-center justify-between px-3.5 py-2 text-xs font-sans cursor-pointer transition-colors ${
                        appTheme === 'light' 
                          ? 'hover:bg-zinc-100 text-zinc-800' 
                          : 'hover:bg-zinc-800/60 text-zinc-200'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 flex-1 min-w-0 pr-2">
                        <History className="w-3.5 h-3.5 text-zinc-400 flex-shrink-0" />
                        <span className="truncate font-medium">{item}</span>
                      </div>
                      <button
                        type="button"
                        onClick={(e) => deleteFromSearchHistory(item, e)}
                        className="p-1 rounded-full hover:bg-red-500/10 text-zinc-400 hover:text-red-500 transition-colors"
                        title="លុបពីប្រវត្តិ"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Right side settings, controls & user profile */}
          <div className="flex items-center gap-1.5 sm:gap-2.5 flex-shrink-0">
            {/* Mobile Search Toggle Button */}
            <button
              onClick={() => {
                setShowMobileSearchHeader(!showMobileSearchHeader);
                if (!showMobileSearchHeader) {
                  setTimeout(() => mobileSearchInputRef.current?.focus(), 150);
                }
              }}
              className={`md:hidden relative flex items-center justify-center p-2 sm:px-2.5 sm:py-1.5 rounded-xl border text-xs font-bold transition-all duration-200 cursor-pointer flex-shrink-0 backdrop-blur-md active:scale-95 ${
                showMobileSearchHeader || searchText
                  ? 'bg-cyan-500/20 text-cyan-400 border-cyan-500/50 shadow-md shadow-cyan-500/10'
                  : appTheme === 'light'
                  ? 'bg-white/80 hover:bg-white text-zinc-700 border-zinc-250 shadow-xs'
                  : 'bg-zinc-900/80 hover:bg-zinc-800 text-zinc-200 border-zinc-800 shadow-xs'
              }`}
              title="ស្វែងរករឿង"
            >
              <Search className="w-4 h-4 text-cyan-400" />
              {searchText && (
                <span className="absolute -top-1 -right-1 w-2 h-2 rounded-full bg-cyan-400 animate-pulse ring-2 ring-zinc-950" />
              )}
            </button>

            {/* Dedicated Saved Videos & Watch History Button (ផ្ទាំងបិទបើកវីដេអូផ្ទាល់ខ្លួន) */}
            <button
              id="header-saved-history-btn"
              onClick={() => {
                setSavedAndHistoryModalTab(bookmarks.length > 0 ? 'bookmarks' : 'history');
                setShowSavedAndHistoryModal(true);
              }}
              className={`relative flex items-center gap-1.5 px-2.5 sm:px-3.5 py-1.5 rounded-xl border text-xs font-black font-sans tracking-wide uppercase transition-all duration-200 cursor-pointer flex-shrink-0 backdrop-blur-md ${
                showSavedAndHistoryModal
                  ? 'bg-amber-500/25 text-amber-400 border-amber-500/50 shadow-md shadow-amber-500/10'
                  : appTheme === 'light'
                  ? 'bg-white/70 hover:bg-white/90 text-zinc-700 border-zinc-250/70 shadow-xs'
                  : 'bg-zinc-900/60 hover:bg-zinc-800/80 text-zinc-300 border-zinc-800/60 shadow-xs'
              }`}
              title="ផ្ទាំងបិទបើកវីដេអូបានរក្សាទុក និងប្រវត្តិទស្សនា (My Saved & History)"
            >
              <Bookmark className="w-3.5 h-3.5 text-amber-400 flex-shrink-0" />
              <span className="hidden md:inline">វីដេអូខ្ញុំ</span>
              {(bookmarks.length > 0 || watchHistory.length > 0) && (
                <span className="w-1.5 h-1.5 rounded-full bg-amber-400 animate-pulse"></span>
              )}
            </button>

            {/* Sun / Moon Theme Toggle (ព្រះអាទិត្យ និង ព្រះចន្ទ) */}
            <button
              onClick={() => {
                const targetTheme = appTheme === 'light' ? 'dark' : 'light';
                handleThemeChange(targetTheme);
              }}
              className={`flex items-center gap-1 sm:gap-1.5 px-2.5 sm:px-3.5 py-1.5 rounded-xl border text-xs font-bold font-sans transition-all duration-200 cursor-pointer flex-shrink-0 backdrop-blur-md active:scale-95 ${
                appTheme === 'light'
                  ? 'bg-white/80 hover:bg-white text-amber-700 border-zinc-250 shadow-xs'
                  : 'bg-zinc-900/80 hover:bg-zinc-800 text-cyan-400 border-zinc-800 shadow-xs'
              }`}
              title={appTheme === 'light' ? "ប្ដូរទៅកាន់របៀបយប់ (Moon / ព្រះចន្ទ)" : "ប្ដូរទៅកាន់របៀបថ្ងៃ (Sun / ព្រះអាទិត្យ)"}
            >
              {appTheme === 'light' ? (
                <>
                  <Sun className="w-3.5 h-3.5 text-amber-500 flex-shrink-0" />
                  <span className="hidden sm:inline">ព្រះអាទិត្យ</span>
                </>
              ) : (
                <>
                  <Moon className="w-3.5 h-3.5 text-cyan-400 flex-shrink-0" />
                  <span className="hidden sm:inline">ព្រះចន្ទ</span>
                </>
              )}
            </button>

            {/* Progressive Web App (PWA) Install Prompt */}
            <PWAInstallBanner appTheme={appTheme} compact={true} />

            {/* User State & Google SSO Panel */}
            <div className="flex items-center flex-shrink-0">
              {!googleUser ? (
                <button
                  id="header-account-btn"
                  onClick={() => {
                    setAuthMode('register');
                    setForgotPasswordActive(false);
                    setErrorGoogleLogin('');
                    setShowGoogleModal(true);
                  }}
                  className="flex items-center gap-1 sm:gap-1.5 px-3 sm:px-3.5 py-1.5 text-xs font-black rounded-xl bg-gradient-to-r from-cyan-500 via-blue-500 to-cyan-500 text-black hover:from-cyan-400 hover:to-blue-400 transition-all duration-300 cursor-pointer shadow-lg shadow-cyan-550/25 active:scale-95 font-sans flex-shrink-0 whitespace-nowrap"
                >
                  <User className="w-3.5 h-3.5 text-black flex-shrink-0" />
                  <span>គណនី</span>
                </button>
              ) : (
                <div 
                  id="header-user-panel"
                  onClick={() => {
                    if (googleUser) {
                      const parts = (googleUser.name || '').trim().split(/\s+/);
                      if (parts.length > 1) {
                        setProfileEditLastName(parts[0]);
                        setProfileEditFirstName(parts.slice(1).join(' '));
                      } else {
                        setProfileEditLastName('');
                        setProfileEditFirstName(googleUser.name || '');
                      }
                      const phoneVal = googleUser.phone || 
                        ((/^[+]?[0-9]{8,15}$/.test((googleUser.email || '').replace(/[^0-9+]/g, ''))) 
                          ? googleUser.email 
                          : '');
                      setProfileEditPhone(phoneVal);
                      setProfileEditPicture(googleUser.picture);
                      setProfileNewPassword('');
                      setProfileConfirmNewPassword('');
                      setProfileError('');
                      setProfileSuccess('');
                      setProfileModalTab('info');
                      // Trigger database synchronization for profile details
                      refreshUserProfile(googleUser.email);
                    }
                    setShowLogoutModal(true);
                  }}
                  className={`flex items-center gap-1.5 sm:gap-2 p-1 sm:p-1 pr-2.5 sm:pr-3.5 rounded-full cursor-pointer transition-all border shadow-sm hover:scale-102 active:scale-98 flex-shrink-0 backdrop-blur-md ${
                    appTheme === 'light'
                      ? 'bg-white/70 hover:bg-white/90 border-zinc-250/70 text-zinc-900'
                      : 'bg-zinc-950/70 hover:bg-zinc-900/85 border-zinc-800/60 text-zinc-100'
                  }`}
                  title="ចុចដើម្បីគ្រប់គ្រងព័ត៌មានគណនី និងផ្លាស់ប្ដូរលេខសម្ងាត់"
                >
                  <img 
                    src={googleUser.picture || undefined} 
                    alt={googleUser.name || 'User'} 
                    className="w-7 h-7 sm:w-8 sm:h-8 rounded-full shadow-inner object-cover border border-zinc-850 flex-shrink-0"
                    referrerPolicy="no-referrer"
                  />
                  <div className="text-left hidden md:block max-w-[115px]">
                    <p className="text-xs font-bold truncate leading-none mb-0.5">{googleUser.name}</p>
                    {googleUser.chakraId && (
                      <p className="text-[10px] text-cyan-400 font-bold font-mono tracking-wider leading-none">ID: {googleUser.chakraId}</p>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>

        </div>

        {/* Mobile Search Bar Dropdown / Expansion (When toggled on mobile) */}
        {showMobileSearchHeader && (
          <div className={`md:hidden px-3.5 py-2.5 border-t backdrop-blur-xl transition-all animate-fade-in ${
            appTheme === 'light' ? 'bg-white/95 border-zinc-250 shadow-sm' : 'bg-black/90 border-zinc-800/80 shadow-md'
          }`}>
            <div className="relative w-full">
              <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-cyan-400 pointer-events-none" />
              <input
                ref={mobileSearchInputRef}
                type="text"
                placeholder="ស្វែងរករឿងភាគ ឬភាពយន្ត..."
                value={searchText}
                onChange={(e) => {
                  setSearchText(e.target.value);
                  if (selectedSeries && e.target.value.trim()) {
                    setSelectedSeries(null);
                    setActiveEpisode(null);
                  }
                }}
                onFocus={() => setIsSearchFocused(true)}
                onBlur={() => {
                  setTimeout(() => setIsSearchFocused(false), 250);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && searchText.trim()) {
                    saveToSearchHistory(searchText.trim());
                    setIsSearchFocused(false);
                    if (selectedSeries) {
                      setSelectedSeries(null);
                      setActiveEpisode(null);
                    }
                  }
                }}
                className={`w-full pl-10 pr-16 py-2 text-xs sm:text-sm rounded-xl focus:outline-none transition-all font-sans shadow-xs ${
                  appTheme === 'light'
                    ? 'bg-zinc-100 text-zinc-900 placeholder-zinc-400 border border-zinc-300 focus:border-cyan-500 focus:ring-1 focus:ring-cyan-500/30'
                    : 'bg-zinc-900 text-white placeholder-zinc-500 border border-zinc-800 focus:border-cyan-500 focus:ring-1 focus:ring-cyan-500/30'
                }`}
              />
              <div className="absolute right-2 top-1/2 -translate-y-1/2 flex items-center gap-1.5">
                {searchText && (
                  <button
                    type="button"
                    onClick={() => setSearchText('')}
                    className="p-1 text-zinc-400 hover:text-white rounded-full transition-colors cursor-pointer"
                    title="សម្អាត"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setShowMobileSearchHeader(false)}
                  className="text-[10px] font-bold text-zinc-400 hover:text-white px-2 py-0.5 rounded-lg border border-zinc-700/80 bg-zinc-800/80 cursor-pointer"
                >
                  បិទ
                </button>
              </div>
            </div>

            {/* Mobile Search History Dropdown */}
            {isSearchFocused && searchHistory.length > 0 && (
              <div 
                className={`mt-2 rounded-xl border shadow-xl z-50 overflow-hidden py-1.5 ${
                  appTheme === 'light' 
                    ? 'bg-white border-zinc-250 text-zinc-800' 
                    : 'bg-[#121216]/95 border-zinc-800 text-zinc-200'
                }`}
              >
                <div className="px-3 py-1 text-[9px] font-bold text-zinc-400 uppercase">
                  ប្រវត្តិស្វែងរកថ្មីៗ
                </div>
                <div className="max-h-44 overflow-y-auto scrollbar-none">
                  {searchHistory.map((item, idx) => (
                    <div
                      key={idx}
                      onMouseDown={(e) => {
                        e.preventDefault();
                        setSearchText(item);
                        saveToSearchHistory(item);
                        setIsSearchFocused(false);
                        if (selectedSeries) {
                          setSelectedSeries(null);
                          setActiveEpisode(null);
                        }
                      }}
                      className="flex items-center justify-between px-3 py-1.5 text-xs hover:bg-zinc-800/50 cursor-pointer"
                    >
                      <div className="flex items-center gap-2 truncate">
                        <History className="w-3 h-3 text-zinc-400 flex-shrink-0" />
                        <span className="truncate">{item}</span>
                      </div>
                      <button
                        type="button"
                        onClick={(e) => deleteFromSearchHistory(item, e)}
                        className="p-0.5 text-zinc-400 hover:text-red-400 cursor-pointer"
                        title="លុបពីប្រវត្តិ"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* Compact Domain & Category Tabs Bar */}
        <div className={`w-full border-t sm:backdrop-blur-xl transition-colors duration-200 py-1.5 sm:py-2 px-2.5 sm:px-6 lg:px-8 xl:px-12 ${
          appTheme === 'light'
            ? 'bg-white/95 sm:bg-white/50 border-zinc-200/50 shadow-xs'
            : appTheme === 'cosmic'
              ? 'bg-[#090a21]/95 sm:bg-[#090a21]/50 border-[#c19a49]/15 shadow-inner'
              : 'bg-black/95 sm:bg-black/50 border-zinc-850/40 shadow-inner'
        }`}>
          <div className="max-w-7xl xl:max-w-[1820px] 2xl:max-w-[1920px] mx-auto flex items-center gap-1.5 sm:gap-2 overflow-x-auto scrollbar-none py-0.5">
            {DOMAIN_TABS.map((tab) => {
              const isActive = mainDomainTab === tab.id;
              const theme = DOMAIN_THEME_STYLES[tab.id] || DOMAIN_THEME_STYLES.movie;
              const domainTotalCount = domainCountsMap[tab.id] ?? 0;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={(e) => {
                    handleDomainTabChange(tab.id, e);
                  }}
                  className={`flex items-center gap-1.5 px-3.5 sm:px-4.5 py-1.5 sm:py-2.5 rounded-xl text-[13px] sm:text-sm font-bold font-sans transition-all duration-200 cursor-pointer shrink-0 snap-start select-none whitespace-nowrap border backdrop-blur-md ${
                    isActive
                      ? `${theme.activeCategoryBtn} ${theme.activeBorder} shadow-sm font-black scale-100`
                      : appTheme === 'light'
                        ? 'bg-white/60 hover:bg-white/90 text-zinc-700 hover:text-zinc-950 border-zinc-200/70 shadow-xs'
                        : 'bg-zinc-900/50 hover:bg-zinc-800/75 text-zinc-200 hover:text-white border-white/10 hover:border-white/20 shadow-xs'
                  }`}
                  title={`${tab.description} (សរុប ${domainTotalCount} រឿង)`}
                >
                  <span className={`transition-transform duration-200 flex-shrink-0 ${isActive ? 'scale-110 text-white' : 'text-zinc-400'}`}>
                    {tab.icon}
                  </span>
                  <span>{tab.label}</span>
                  <span className={`px-1.5 py-0.5 rounded-md text-[11px] font-mono font-extrabold leading-none transition-colors ${
                    isActive
                      ? 'bg-black/25 text-white border border-white/25'
                      : appTheme === 'light'
                        ? 'bg-zinc-200/80 text-zinc-700'
                        : 'bg-zinc-800/90 text-amber-300 border border-white/10'
                  }`}>
                    {domainTotalCount}
                  </span>
                  {isActive && (
                    <span className="w-1.5 h-1.5 rounded-full bg-white/90 animate-pulse ml-0.5" />
                  )}
                </button>
              );
            })}
          </div>
        </div>
      </header>

      {/* 2. Main Content Canvas */}
      <main className={`w-full flex flex-col transition-all duration-300 max-w-none px-0 py-0 ${
        selectedSeries ? 'flex-grow min-h-0' : 'flex-grow min-h-[calc(100dvh-4.5rem)]'
      }`}>
        
        {/* Breadcrumb back list inside Cinema mode */}
        {selectedSeries && (
          <div className="w-full flex flex-col pt-0">
            <VideoPlayerErrorBoundary
              onReset={() => {
                setSelectedSeriesByDomain(prev => ({ ...prev, [mainDomainTab]: null }));
                setActiveEpisodeByDomain(prev => ({ ...prev, [mainDomainTab]: null }));
                selectedSeriesRef.current = null;
                activeEpisodeRef.current = null;
                try {
                  const url = new URL(window.location.href);
                  url.searchParams.set('tab', mainDomainTab);
                  url.searchParams.delete('series');
                  url.searchParams.delete('ep');
                  window.history.replaceState({}, '', url.toString());
                } catch (_) {}
              }}
            >
              <VideoPlayer 
                series={selectedSeries}
                activeEpisode={activeEpisode}
                bookmarks={bookmarks}
                setBookmarks={setBookmarks}
                appTheme={appTheme}
                onEpisodeSelect={(ep) => {
                  setActiveEpisodeByDomain(prev => ({ ...prev, [mainDomainTab]: ep }));
                  activeEpisodeRef.current = ep;
                  try {
                    const url = new URL(window.location.href);
                    url.searchParams.set('tab', mainDomainTab);
                    url.searchParams.set('series', selectedSeries.id);
                    url.searchParams.set('ep', ep.episodeNumber.toString());
                    window.history.replaceState({}, '', url.toString());
                  } catch (_) {}
                }}
                onBack={() => {
                  setSelectedSeriesByDomain(prev => ({ ...prev, [mainDomainTab]: null }));
                  setActiveEpisodeByDomain(prev => ({ ...prev, [mainDomainTab]: null }));
                  selectedSeriesRef.current = null;
                  activeEpisodeRef.current = null;
                  try {
                    const url = new URL(window.location.href);
                    url.searchParams.set('tab', mainDomainTab);
                    url.searchParams.delete('series');
                    url.searchParams.delete('ep');
                    window.history.replaceState({}, '', url.toString());
                  } catch (_) {}
                }}
                userId={userId}
                onSubscribed={loadSeriesData}
                googleUser={googleUser}
                subStatus={subStatus}
                onViewRecorded={(seriesId, episodeNumber, updatedSeries) => {
                  setSeriesList(prev =>
                    prev.map(item => (item.id === seriesId ? updatedSeries : item))
                  );
                  setSelectedSeriesByDomain(prev => {
                    const cur = prev[mainDomainTab];
                    if (cur && cur.id === seriesId) {
                      selectedSeriesRef.current = updatedSeries;
                      return { ...prev, [mainDomainTab]: updatedSeries };
                    }
                    return prev;
                  });
                  if (episodeNumber !== undefined && Array.isArray(updatedSeries.episodes)) {
                    const updatedEp = updatedSeries.episodes.find(
                      e => Number(e.episodeNumber) === Number(episodeNumber)
                    );
                    if (updatedEp) {
                      setActiveEpisodeByDomain(prev => {
                        const curEp = prev[mainDomainTab];
                        if (curEp && Number(curEp.episodeNumber) === Number(episodeNumber)) {
                          activeEpisodeRef.current = updatedEp;
                          return { ...prev, [mainDomainTab]: updatedEp };
                        }
                        return prev;
                      });
                    }
                  }
                }}
                onRequireSubscription={async () => {
                  if (isCurrentUserVip()) {
                    setShowSubscriptionModal(false);
                    setShowVipSuccessModal(false);
                    loadSeriesData(true);
                    return;
                  }
                  handleOpenAbaAndModal();
                  try {
                    await fetch('/api/payment/attempt', {
                      method: 'POST',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify({ userId, userEmail: googleUser?.email })
                    });
                  } catch (e) {
                    console.error('[Payment Attempt Error]', e);
                  }
                }}
                seriesList={seriesList}
                onSeriesSelect={handleSelectSeries}
              />
            </VideoPlayerErrorBoundary>
          </div>
        )}

          {/* Dramas Search & Directory Grid (kept mounted while watching so exiting back to home never reloads posters or loses scroll) */}
          <div className={selectedSeries ? 'hidden' : 'flex flex-col w-full'} aria-hidden={Boolean(selectedSeries)}>
            
            {/* --- Chakrapub Style Cinematic Hero Spotlight Carousel (Top 10 Most Viewed) --- */}
            {top10HotSeries.length > 0 && (
              <CinematicHeroCarousel
                seriesList={top10HotSeries}
                appTheme={appTheme}
                setSelectedSeries={setSelectedSeries}
                setActiveEpisode={setActiveEpisode}
                onSelectSeries={handleSelectSeries}
                isPaused={Boolean(selectedSeries)}
              />
            )}

              {/* Centered container for Search and Feed elements */}
              <div className="max-w-7xl xl:max-w-[1820px] 2xl:max-w-[1920px] mx-auto px-2.5 sm:px-6 lg:px-8 xl:px-12 pt-1.5 pb-5 md:pt-3 md:pb-8 w-full space-y-2.5 sm:space-y-4 md:space-y-5">
                
                {/* Social Media Quick Links directly above the Search Bar */}
                <div className="w-full flex justify-center items-center gap-1.5 sm:gap-3 md:gap-4 flex-wrap pt-0.5">
                  <span className="hidden sm:flex text-xs sm:text-sm font-black text-amber-400/90 font-sans tracking-wide mr-1 items-center gap-1">
                    <span>ចូលរួមតាមរយៈ ៖</span>
                  </span>

                  {/* Facebook */}
                  <a
                    href="https://www.facebook.com/share/1HycfmnWLt/?mibextid=wwXIfr"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center gap-1 sm:gap-1.5 px-2.5 py-1 sm:px-3.5 sm:py-1.5 rounded-xl bg-blue-600/15 hover:bg-blue-600/30 border border-blue-500/30 text-blue-400 hover:text-white transition-all shadow-md hover:scale-105 active:scale-95 group cursor-pointer"
                    title="Facebook"
                  >
                    <svg className="w-3.5 h-3.5 sm:w-4.5 sm:h-4.5 fill-current text-blue-500 group-hover:text-blue-400 group-hover:scale-110 transition-transform" viewBox="0 0 24 24">
                      <path d="M24 12.073c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.47h3.047V9.43c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.47h-2.796v8.385C19.612 23.027 24 18.062 24 12.073z"/>
                    </svg>
                    <span className="text-[11px] sm:text-xs font-extrabold font-sans">Facebook</span>
                  </a>

                  {/* TikTok */}
                  <a
                    href="https://www.tiktok.com/@qinshihuang491"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center gap-1 sm:gap-1.5 px-2.5 py-1 sm:px-3.5 sm:py-1.5 rounded-xl bg-zinc-800/80 hover:bg-zinc-700/90 border border-zinc-700/60 text-zinc-200 hover:text-white transition-all shadow-md hover:scale-105 active:scale-95 group cursor-pointer"
                    title="TikTok"
                  >
                    <svg className="w-3.5 h-3.5 sm:w-4.5 sm:h-4.5 fill-current text-cyan-400 group-hover:scale-110 transition-transform" viewBox="0 0 24 24">
                      <path d="M19.59 6.69a4.83 4.83 0 01-3.77-4.25V2h-3.45v13.67a2.89 2.89 0 01-5.2 1.74 2.89 2.89 0 012.31-4.64c.29 0 .56.05.82.13V9.4a6.84 6.84 0 00-1-.05A6.33 6.33 0 003 15.68 6.34 6.34 0 009.34 22a6.34 6.34 0 006.34-6.34V8.72A8.18 8.18 0 0021 10.07V6.62a4.85 4.85 0 01-1.41.07z"/>
                    </svg>
                    <span className="text-[11px] sm:text-xs font-extrabold font-sans">TikTok</span>
                  </a>

                  {/* YouTube */}
                  <a
                    href="https://youtube.com/@engpor2000?si=M09QulSyB3YlxHvf"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center gap-1 sm:gap-1.5 px-2.5 py-1 sm:px-3.5 sm:py-1.5 rounded-xl bg-red-600/15 hover:bg-red-600/30 border border-red-500/30 text-red-400 hover:text-white transition-all shadow-md hover:scale-105 active:scale-95 group cursor-pointer"
                    title="YouTube"
                  >
                    <svg className="w-3.5 h-3.5 sm:w-4.5 sm:h-4.5 fill-current text-red-500 group-hover:text-red-400 group-hover:scale-110 transition-transform" viewBox="0 0 24 24">
                      <path d="M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814zM9.545 15.568V8.432L15.818 12l-6.273 3.568z"/>
                    </svg>
                    <span className="text-[11px] sm:text-xs font-extrabold font-sans">YouTube</span>
                  </a>

                  {/* Telegram */}
                  <a
                    href="https://t.me/por103"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center gap-1 sm:gap-1.5 px-2.5 py-1 sm:px-3.5 sm:py-1.5 rounded-xl bg-sky-500/15 hover:bg-sky-500/30 border border-sky-400/30 text-sky-400 hover:text-white transition-all shadow-md hover:scale-105 active:scale-95 group cursor-pointer"
                    title="Telegram"
                  >
                    <svg className="w-3.5 h-3.5 sm:w-4.5 sm:h-4.5 fill-current text-sky-400 group-hover:scale-110 transition-transform" viewBox="0 0 24 24">
                      <path d="M11.944 0A12 12 0 0 0 0 12a12 12 0 0 0 12 12 12 12 0 0 0 12-12A12 12 0 0 0 12 0a12 12 0 0 0-.056 0zm4.962 7.224c.1-.002.321.023.465.14a.506.506 0 0 1 .171.325c.016.093.036.306.02.472-.18 1.898-.962 6.502-1.36 8.627-.168.9-.499 1.201-.82 1.23-.696.065-1.225-.46-1.9-.902-1.056-.693-1.653-1.124-2.678-1.8-1.185-.78-.417-1.21.258-1.91.177-.184 3.247-2.977 3.307-3.23.007-.032.014-.15-.056-.212s-.174-.041-.249-.024c-.106.024-1.793 1.14-5.061 3.345-.48.33-.913.49-1.302.48-.428-.008-1.252-.241-1.865-.44-.752-.245-1.349-.374-1.297-.789.027-.216.325-.437.893-.663 3.498-1.524 5.831-2.529 6.998-3.014 3.332-1.386 4.025-1.627 4.476-1.635z"/>
                    </svg>
                    <span className="text-[11px] sm:text-xs font-extrabold font-sans">Telegram</span>
                  </a>
                </div>

            {/* Main Content Feed Area */}
            <div className="space-y-4 sm:space-y-6 w-full animate-fade-in">

              {/* WeTV Hot styled section (ចក្រភព HOT ប្រចាំផ្នែក) for all screen sizes */}
              {top10HotSeries.length > 0 && (() => {
                const sig = DOMAIN_SIGNATURE_PROFILES[mainDomainTab] || DOMAIN_SIGNATURE_PROFILES.series;
                const activeDomainLabel = DOMAIN_TABS.find(t => t.id === mainDomainTab)?.label || 'រឿង';
                return (
                  <div className="space-y-3 sm:space-y-4 pt-1 pb-3">
                    <div className="flex items-center justify-between gap-2.5 pl-1 pr-1 flex-wrap">
                      <div className="flex items-center gap-2.5 flex-wrap">
                        <h3 className={`text-base sm:text-lg font-extrabold tracking-wide font-sans flex items-center gap-2 ${
                          appTheme === 'light' ? 'text-zinc-900' : 'rainbow-text-glow'
                        }`}>
                          <span>🔥 ចក្រភព HOT — {activeDomainLabel}</span>
                        </h3>
                        <span className={`text-xs font-sans font-extrabold px-2.5 py-0.5 rounded-lg border tabular-nums ${sig.badgeClass}`}>
                          Top {top10HotSeries.length} ពេញនិយមបំផុត
                        </span>
                      </div>
                    </div>
                    <div className="relative h-[2.5px] w-full mt-2 mb-4">
                      <div className={`absolute inset-0 bg-gradient-to-r ${sig.dividerGradient} rounded-full`} />
                    </div>
                    <div className="flex overflow-x-auto gap-3 sm:gap-4 md:gap-5 pb-4 scrollbar-none select-none touch-auto scroll-smooth snap-x snap-proximity">
                      {top10HotSeries.map((s, idx) => (
                        <div 
                          key={s.id} 
                          className="flex-shrink-0 group/hot cursor-pointer snap-start transition-transform duration-300 hover:scale-[1.03] animate-domain-seq-pop" 
                          onClick={() => handleSelectSeries(s)}
                          style={{ animationDelay: `${idx * 0.08}s` }}
                        >
                          {renderSeriesCard(s, idx, 99, false, idx + 1)}
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })()}
                
              {/* Sub-Category Tabs + Optimal Sort Bar */}
              <div className="w-full space-y-2.5">

                <div className="w-full flex items-center gap-2 group/tabs">
                  {/* Scroll hint badge on left side */}
                  {canScrollTabsLeft && (
                    <div className="flex-shrink-0 flex items-center">
                      <button
                        type="button"
                        onClick={scrollCategoryTabsLeft}
                        className={`p-1.5 rounded-xl text-white shadow-lg hover:scale-110 active:scale-95 border flex items-center justify-center cursor-pointer transition-all duration-200 ${(DOMAIN_THEME_STYLES[mainDomainTab] || DOMAIN_THEME_STYLES.movie).scrollBtn}`}
                        title="អូសទៅឆ្វេង"
                      >
                        <ChevronLeft className="w-4 h-4 stroke-[3]" />
                      </button>
                    </div>
                  )}

                  <div 
                    ref={categoryTabsRef}
                    onScroll={checkCategoryTabsScroll}
                    className="flex-1 flex items-center gap-2 overflow-x-auto pb-2 scrollbar-none border-b border-zinc-200/50 dark:border-zinc-800/50 scroll-smooth px-1"
                  >
                    {(() => {
                      const activeDomainTheme = DOMAIN_THEME_STYLES[mainDomainTab] || DOMAIN_THEME_STYLES.movie;
                      return (DOMAIN_CATEGORIES[mainDomainTab] || DOMAIN_CATEGORIES.series).map((cat) => {
                        const isActive = activeCategory === cat;
                        const catCount = categoryCountsMap[cat] ?? 0;
                        return (
                          <button
                            key={cat}
                            type="button"
                            onClick={() => {
                              setActiveCategory(cat);
                              setActiveSubGenre('ទាំងអស់');
                              try {
                                localStorage.setItem('chakrapub_active_category', cat);
                                const url = new URL(window.location.href);
                                if (cat === 'ទាំងអស់') {
                                  url.searchParams.delete('cat');
                                } else {
                                  url.searchParams.set('cat', cat);
                                }
                                url.searchParams.delete('subgenre');
                                window.history.replaceState({}, '', url.toString());
                              } catch (_) {}
                            }}
                            className={`flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs sm:text-sm font-black transition-all duration-300 flex-shrink-0 cursor-pointer ${
                              isActive
                                ? `${activeDomainTheme.activeCategoryBtn}`
                                : appTheme === 'light'
                                  ? 'bg-zinc-100 hover:bg-zinc-200 text-zinc-700'
                                  : 'bg-zinc-900/60 hover:bg-zinc-850 text-zinc-300 hover:text-white'
                            }`}
                          >
                            <span>{cat}</span>
                            <span className={`px-1.5 py-0.5 rounded-md text-[10px] sm:text-[11px] font-mono font-extrabold leading-none ${
                              isActive
                                ? 'bg-black/25 text-white border border-white/20'
                                : appTheme === 'light'
                                  ? 'bg-zinc-200/90 text-zinc-700'
                                  : 'bg-zinc-800 text-amber-300 border border-white/10'
                            }`}>
                              {catCount}
                            </span>
                          </button>
                        );
                      });
                    })()}
                  </div>

                  {/* Scroll hint badge on right side */}
                  {canScrollTabsRight && (
                    <div className="flex-shrink-0 flex items-center">
                      <button
                        type="button"
                        onClick={scrollCategoryTabsRight}
                        className={`p-1.5 rounded-xl text-white shadow-lg hover:scale-110 active:scale-95 border flex items-center justify-center cursor-pointer transition-all duration-200 ${(DOMAIN_THEME_STYLES[mainDomainTab] || DOMAIN_THEME_STYLES.movie).scrollBtn}`}
                        title="អូសទៅស្តាំ"
                      >
                        <ChevronRight className="w-4 h-4 stroke-[3]" />
                      </button>
                    </div>
                  )}
                </div>

                {/* 9 Sub-Genre Filter Bar for Khmer Dubbed (រឿងនិយាយខ្មែរ) */}
                {mainDomainTab === 'series' && (
                  <div className="flex items-center gap-1.5 sm:gap-2 px-3 py-2.5 rounded-2xl bg-zinc-900/80 border border-amber-500/30 shadow-md backdrop-blur-sm overflow-x-auto scrollbar-none animate-fade-in">
                    <span className="text-xs sm:text-sm font-black text-amber-400 flex items-center gap-1.5 flex-shrink-0 mr-1">
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>ប្រភេទ៖</span>
                    </span>
                    <div className="flex items-center gap-1.5 flex-nowrap sm:flex-wrap">
                      {KHMER_SUB_GENRES.map((genre) => {
                        const isSelected = activeSubGenre === genre;
                        const genreCount = khmerSubGenreCountsMap[genre] ?? 0;
                        return (
                          <button
                            key={`khmer-subgenre-${genre}`}
                            type="button"
                            onClick={() => {
                              setActiveSubGenre(genre);
                              try {
                                const url = new URL(window.location.href);
                                if (genre === 'ទាំងអស់') {
                                  url.searchParams.delete('subgenre');
                                } else {
                                  url.searchParams.set('subgenre', genre);
                                }
                                window.history.replaceState({}, '', url.toString());
                              } catch (_) {}
                            }}
                            className={`flex items-center gap-1.5 px-3 py-1 rounded-xl text-xs font-black transition-all cursor-pointer border flex-shrink-0 ${
                              isSelected
                                ? 'bg-gradient-to-r from-amber-500 to-yellow-400 text-black border-amber-300 shadow-md shadow-amber-500/25 scale-[1.04]'
                                : appTheme === 'light'
                                  ? 'bg-zinc-100 hover:bg-zinc-200 text-zinc-700 border-zinc-200'
                                  : 'bg-zinc-800/80 hover:bg-zinc-750 text-zinc-300 hover:text-white border-zinc-700/60'
                            }`}
                          >
                            <span>{genre}</span>
                            <span className={`px-1.5 py-0.5 rounded-md text-[10px] font-mono font-extrabold leading-none ${
                              isSelected
                                ? 'bg-black/25 text-white'
                                : appTheme === 'light'
                                  ? 'bg-zinc-200 text-zinc-700'
                                  : 'bg-zinc-900/90 text-amber-300 border border-white/10'
                            }`}>
                              {genreCount}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Optimal Sorting Selector & Active Alphabet Filter Indicator */}
                <div className="flex flex-wrap items-center justify-between gap-2 px-0.5 sm:px-1">
                  <div className="w-full sm:w-auto flex items-center gap-1.5 sm:gap-2 overflow-x-auto scrollbar-none pb-0.5 flex-nowrap sm:flex-wrap">
                    <span className={`hidden sm:inline text-xs sm:text-sm font-bold font-sans shrink-0 ${appTheme === 'light' ? 'text-zinc-600' : 'text-zinc-400'}`}>
                      តម្រៀបរឿង៖
                    </span>
                    {([
                      { id: 'best', label: '⭐ ល្អបំផុត & ពេញនិយម' },
                      { id: 'latest', label: '🆕 ថ្មីៗបំផុត' },
                      { id: 'alphabetical', label: '🔤 លំដាប់អក្សរ' },
                      { id: 'episodes', label: '🎞️ ចំនួនភាគច្រើន' }
                    ] as { id: CatalogSortMode; label: string }[]).map((opt) => {
                      const isSel = catalogSortMode === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setCatalogSortMode(opt.id)}
                          className={`px-2.5 sm:px-3 py-1.5 rounded-xl text-[11px] sm:text-sm font-bold font-sans transition-all cursor-pointer border shrink-0 whitespace-nowrap ${
                            isSel
                              ? 'bg-cyan-500/20 text-cyan-300 border-cyan-400/50 font-black shadow-xs'
                              : appTheme === 'light'
                                ? 'bg-zinc-100 hover:bg-zinc-200 text-zinc-700 border-zinc-200'
                                : 'bg-zinc-900/60 hover:bg-zinc-800 text-zinc-400 hover:text-zinc-200 border-zinc-800'
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>

                  {selectedLetter && (
                    <div className="flex items-center gap-2 bg-cyan-500/15 border border-cyan-500/35 px-3 py-1 rounded-xl text-xs sm:text-sm font-bold text-cyan-300">
                      <span>កំពុងបង្ហាញតួអក្សរ៖ <strong className="text-amber-400 text-sm sm:text-base">«{selectedLetter}»</strong> ({filteredSeries.length} រឿង)</span>
                      <button
                        type="button"
                        onClick={() => setSelectedLetter('')}
                        className="text-red-400 hover:text-red-300 font-black cursor-pointer ml-1"
                        title="សម្អាតតួអក្សរ"
                      >
                        ✕
                      </button>
                    </div>
                  )}
                </div>
              </div>

              {/* Drama Grid or Category Shelf Section */}
              {loading ? (
                <div className="space-y-6 sm:space-y-7 animate-pulse">
                  {['ភាពយន្ត', 'រឿងភាគ', 'donghua'].map((catTitle, shelfIdx) => (
                    <div key={`sk-shelf-${shelfIdx}`} className="space-y-3 sm:space-y-4 pb-3">
                      <div className="flex items-center gap-3 pl-1 pt-1">
                        <div className="h-5 w-28 bg-zinc-800/80 rounded-lg animate-pulse" />
                        <div className="h-3.5 w-8 bg-zinc-900 rounded" />
                      </div>
                      <div className="relative h-[2.5px] w-full bg-gradient-to-r from-red-650/40 via-purple-600/40 to-blue-600/40 rounded-full" />
                      <div className="flex overflow-x-auto gap-2 sm:gap-3 pb-2 scrollbar-none">
                        {[1, 2, 3, 4, 5, 6].map((item) => (
                          <div key={`sk-card-${shelfIdx}-${item}`} className="w-28 sm:w-36 flex-shrink-0 rounded-2xl overflow-hidden bg-zinc-900/60 border border-zinc-800/80 shadow-lg">
                            <div className="relative aspect-[3/4] bg-gradient-to-b from-zinc-800/60 via-zinc-900 to-zinc-950 flex flex-col justify-between p-2.5">
                              <div className="h-3 w-10 bg-cyan-500/20 rounded border border-cyan-500/30" />
                              <div className="flex flex-col items-center justify-center text-center">
                                <Film className="w-8 h-8 text-zinc-700/80 animate-bounce-subtle mb-1" />
                                <div className="h-2 w-16 bg-zinc-800/80 rounded" />
                              </div>
                              <div className="self-end h-3 w-12 bg-purple-500/20 rounded-full" />
                            </div>
                            <div className="p-2.5 space-y-1.5 bg-zinc-950/90">
                              <div className="h-3.5 w-4/5 bg-zinc-800 rounded" />
                              <div className="h-2.5 w-1/2 bg-zinc-900 rounded" />
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              ) : filteredSeries.length === 0 ? (
                <div className={`flex flex-col items-center justify-center py-20 p-6 rounded-3xl text-center animate-fade-in border ${
                  appTheme === 'light' ? 'bg-zinc-100/90 border-zinc-250 text-zinc-800' : 'bg-zinc-950/20 border-white/[0.03] text-zinc-100'
                }`}>
                  <Film className={`w-12 h-12 mb-4 stroke-[1.5] ${appTheme === 'light' ? 'text-zinc-400' : 'text-zinc-800'}`} />
                  <h3 className={`text-lg sm:text-xl font-black font-sans tracking-wide ${appTheme === 'light' ? 'text-zinc-800' : 'text-zinc-300'}`}>មិនទាន់មានរឿងភាគឡើយ</h3>
                  <p className={`text-xs sm:text-sm max-w-sm mt-2 font-sans leading-relaxed ${appTheme === 'light' ? 'text-zinc-600' : 'text-zinc-400'}`}>
                    {selectedLetter
                      ? `គ្មានរឿងណាដែលផ្ដើមដោយតួអក្សរ "${selectedLetter}" នៅក្នុងផ្នែកនេះឡើយ។`
                      : searchText 
                        ? `គ្មានភាពយន្តភាគណាត្រូវគ្នានឹងការស្វែងរក "${searchText}" ឡើយ។`
                        : `មិនទាន់មានរឿងភាគឡើយ។ សូមរង់ចាំការបង្ហោះពីអ្នកគ្រប់គ្រង។`
                    }
                  </p>
                  {(selectedLetter || searchText || activeCategory !== 'ទាំងអស់') && (
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedLetter('');
                        setSearchText('');
                        setActiveCategory('ទាំងអស់');
                      }}
                      className="mt-4 px-5 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-black font-black text-xs sm:text-sm font-sans transition-all cursor-pointer shadow-md"
                    >
                      បង្ហាញគ្រប់រឿងទាំងអស់វិញ
                    </button>
                  )}
                </div>
              ) : (
                (activeCategory === 'Grid' || (((activeCategory === 'ទាំងអស់' || activeCategory === 'All') || (mainDomainTab === 'series' && activeSubGenre === 'ទាំងអស់')) && (mainDomainTab !== 'series' || activeSubGenre === 'ទាំងអស់') && searchText === '' && !selectedLetter && catalogSortMode === 'best')) ? (
                  /* Categorized Home Shelves (ជួរតាមប្រភេទរឿងពិតប្រាកដពីលើចុះក្រោម) */
                  <div className="space-y-4 sm:space-y-7">
                    {(() => {
                      const sig = DOMAIN_SIGNATURE_PROFILES[mainDomainTab] || DOMAIN_SIGNATURE_PROFILES.series;
                      const currentDomainSeries = mainDomainTab === 'series' && activeCategory !== 'ទាំងអស់' && activeCategory !== 'All'
                        ? getSeriesForDomainAndCategory(seriesList, 'series', activeCategory)
                        : currentDomainAllSeries;
                      const domainTabObj = DOMAIN_TABS.find(t => t.id === mainDomainTab);
                      const domainKhmerName = domainTabObj?.subLabel || domainTabObj?.label || 'រឿង';

                      const allDomainSorted = sortSeriesOptimally<Series>(currentDomainSeries as Series[], catalogSortMode);

                      // For Khmer Dubbed (mainDomainTab === 'series'), organize stacked shelves by sub-genres (វាយប្រហារ, បុរាណ, បណ្ដុះធាតុ, etc.)
                      if (mainDomainTab === 'series') {
                        const subGenreKeys = KHMER_SUB_GENRES.filter(g => g !== 'ទាំងអស់' && g !== 'All');
                        const renderedSeriesIds = new Set<string>();
                        const subGenreShelves = subGenreKeys.map((gKey) => {
                          const rawItems = getSeriesForDomainAndCategory(seriesList, 'series', activeCategory, gKey);
                          const items = sortSeriesOptimally(rawItems, catalogSortMode).filter(s => !renderedSeriesIds.has(s.id));
                          items.forEach(s => renderedSeriesIds.add(s.id));
                          return { key: gKey, label: gKey, items };
                        }).filter(s => s.items.length > 0);

                        const remaining = currentDomainSeries.filter(s => !renderedSeriesIds.has(s.id));

                        if (subGenreShelves.length > 0) {
                          return (
                            <>
                              {subGenreShelves.map((shelf, shelfIdx) => (
                                <CategoryPosterShelf
                                  key={`series-subgenre-${shelf.key}`}
                                  title={shelf.label}
                                  count={shelf.items.length}
                                  appTheme={appTheme}
                                  dividerGradient={sig.dividerGradient}
                                  badgeClass={appTheme === 'light' ? undefined : sig.badgeClass}
                                  onViewAll={() => {
                                    setActiveSubGenre(shelf.key);
                                    try {
                                      const url = new URL(window.location.href);
                                      url.searchParams.set('subgenre', shelf.key);
                                      window.history.replaceState({}, '', url.toString());
                                    } catch (_) {}
                                  }}
                                >
                                  {shelf.items.map((s, idx) => renderSeriesCard(s, idx, shelfIdx, false))}
                                </CategoryPosterShelf>
                              ))}
                              {remaining.length > 0 && (
                                <CategoryPosterShelf
                                  key="series-remaining-all"
                                  title={`${domainTabObj?.label || domainKhmerName}`}
                                  count={remaining.length}
                                  appTheme={appTheme}
                                  dividerGradient={sig.dividerGradient}
                                  badgeClass={appTheme === 'light' ? undefined : sig.badgeClass}
                                >
                                  {remaining.map((s, idx) => renderSeriesCard(s, idx, subGenreShelves.length, false))}
                                </CategoryPosterShelf>
                              )}
                            </>
                          );
                        }
                      }

                      // 1. Get subcategories defined for current domain (excluding 'ទាំងអស់', 'All', and 'កំពុងពេញនិយម')
                      const domainCats = (DOMAIN_CATEGORIES[mainDomainTab] || DOMAIN_CATEGORIES.series).filter(
                        c => c !== 'ទាំងអស់' && c !== 'All' && c !== 'កំពុងពេញនិយម'
                      );
                      
                      // 2. Discover actual categories present in the current domain's series
                      const domainKeysToIgnore = new Set([
                        'movie', 'series', 'anime', 'donghua', 'recap', 'ai', 'all', 'ទាំងអស់', 'ភាពយន្ត', 'រឿងភាគ', 'រឿងនិយាយខ្មែរ', 'សម្រាយរឿង', 'រឿងai', 'កំពុងពេញនិយម',
                        ...(mainDomainTab !== 'series' ? ['donghua 3d', 'donghua 2d'] : [])
                      ]);
                      const existingCatKeys = new Set(domainCats.map(c => c.toLowerCase()));
                      const customShelves: string[] = [];
                      
                      currentDomainSeries.forEach(s => {
                        const cat = (s.category || '').trim();
                        if (cat && !existingCatKeys.has(cat.toLowerCase()) && !domainKeysToIgnore.has(cat.toLowerCase())) {
                          existingCatKeys.add(cat.toLowerCase());
                          customShelves.push(cat);
                        }
                      });
                      
                      const allCatList = [...domainCats, ...customShelves];
                      const renderedSeriesIds = new Set<string>();

                      // Assign each series to its primary category first so earlier shelves don't steal from later shelves
                      const primaryShelfMap = new Map<string, Series[]>();
                      allCatList.forEach(catKey => primaryShelfMap.set(catKey, []));

                      const assignedPrimaryIds = new Set<string>();
                      allDomainSorted.forEach(s => {
                        const catLower = (s.category || '').trim().toLowerCase();
                        if (!catLower) return;
                        const matchedKey = allCatList.find(k => k.toLowerCase() === catLower || catLower.includes(k.toLowerCase()));
                        if (matchedKey) {
                          primaryShelfMap.get(matchedKey)!.push(s);
                          assignedPrimaryIds.add(s.id);
                        }
                      });

                      // Find which category shelves actually have series in database
                      const activeShelves = allCatList.map((catKey) => {
                        const primaryItems = primaryShelfMap.get(catKey) || [];
                        const fallbackRaw = (getSeriesForDomainAndCategory(seriesList, mainDomainTab, catKey) as Series[])
                          .filter(s => !assignedPrimaryIds.has(s.id));
                        const combined = sortSeriesOptimally<Series>([...primaryItems, ...fallbackRaw], catalogSortMode);
                        return { key: catKey, label: catKey, items: combined };
                      }).filter(s => s.items.length > 0);

                      // If there are specific category shelves with series
                      if (activeShelves.length > 0) {
                        return (
                          <>
                            {activeShelves.map((shelf, shelfIdx) => {
                              // Filter out items already rendered in an earlier shelf to prevent duplicate rows
                              const uniqueItems = shelf.items.filter(s => !renderedSeriesIds.has(s.id));
                              if (uniqueItems.length === 0) return null;
                              uniqueItems.forEach(s => renderedSeriesIds.add(s.id));

                              return (
                                <CategoryPosterShelf
                                  key={`${mainDomainTab}-${shelf.key}`}
                                  title={shelf.label}
                                  count={uniqueItems.length}
                                  appTheme={appTheme}
                                  dividerGradient={sig.dividerGradient}
                                  badgeClass={appTheme === 'light' ? undefined : sig.badgeClass}
                                  onViewAll={() => {
                                    setActiveCategory(shelf.key);
                                    try {
                                      localStorage.setItem('chakrapub_active_category', shelf.key);
                                      const url = new URL(window.location.href);
                                      url.searchParams.set('cat', shelf.key);
                                      window.history.replaceState({}, '', url.toString());
                                    } catch (_) {}
                                  }}
                                >
                                  {uniqueItems.map((s, idx) => renderSeriesCard(s, idx, shelfIdx, false))}
                                </CategoryPosterShelf>
                              );
                            })}

                            {/* Any remaining series in this domain not captured in category shelves */}
                            {(() => {
                              const remaining = currentDomainSeries.filter(s => !renderedSeriesIds.has(s.id));
                              if (remaining.length === 0) return null;
                              return (
                                <CategoryPosterShelf
                                  key={`${mainDomainTab}-remaining-all`}
                                  title={`${domainTabObj?.label || domainKhmerName}`}
                                  count={remaining.length}
                                  appTheme={appTheme}
                                  dividerGradient={sig.dividerGradient}
                                  badgeClass={appTheme === 'light' ? undefined : sig.badgeClass}
                                >
                                  {remaining.map((s, idx) => renderSeriesCard(s, idx, activeShelves.length, false))}
                                </CategoryPosterShelf>
                              );
                            })()}
                          </>
                        );
                      }

                      // Fallback: If no subcategories matched, render all series in this domain in a single shelf
                      return allDomainSorted.length > 0 ? (
                        <CategoryPosterShelf
                          key={`${mainDomainTab}-fallback-all`}
                          title={`${domainTabObj?.label || domainKhmerName}`}
                          count={allDomainSorted.length}
                          appTheme={appTheme}
                          dividerGradient={sig.dividerGradient}
                          badgeClass={appTheme === 'light' ? undefined : sig.badgeClass}
                        >
                          {allDomainSorted.map((s, idx) => renderSeriesCard(s, idx, 0, false))}
                        </CategoryPosterShelf>
                      ) : null;
                    })()}
                  </div>
                ) : (
                  /* Searched, Alphabet-Filtered, Sorted, or specific Category / Sub-Genre filtered view -> Vertical Multi-Column Grid (ជួរឈរ) */
                  <div id="filtered-catalog-results" className="space-y-6 sm:space-y-7">
                    <div className="space-y-3 sm:space-y-4 pb-3">
                      <div className="flex items-center justify-between gap-3 pl-1 pt-1 flex-wrap">
                        <h3 className={`text-base sm:text-lg md:text-xl font-extrabold tracking-wide font-sans ${
                          appTheme === 'light' ? 'text-zinc-900' : 'rainbow-text-glow'
                        }`}>
                          {selectedLetter
                            ? `លទ្ធផលស្វែងរកតាមតួអក្សរ «${selectedLetter}»`
                            : searchText
                              ? `លទ្ធផលស្វែងរក: "${searchText}"`
                              : mainDomainTab === 'series' && activeSubGenre !== 'ទាំងអស់'
                                ? `${DOMAIN_TABS.find(t => t.id === mainDomainTab)?.label || ''}${activeCategory !== 'ទាំងអស់' ? ` (${activeCategory})` : ''} - ${activeSubGenre}`
                                : `${DOMAIN_TABS.find(t => t.id === mainDomainTab)?.label || ''} - ${activeCategory}`}
                        </h3>
                        <span className={`text-xs sm:text-sm font-mono font-bold ${appTheme === 'light' ? 'text-zinc-600' : 'text-zinc-400'}`}>
                          {filteredSeries.length} រឿង
                        </span>
                      </div>
                      
                      <div className="relative h-[2.5px] w-full mt-3.5 sm:mt-4 mb-4 sm:mb-5">
                        <div className="absolute inset-0 bg-gradient-to-r from-red-650 via-purple-600 to-blue-600 rounded-full" />
                        <div className="absolute inset-0 bg-gradient-to-r from-red-650 via-purple-650 to-blue-650 rounded-full blur-sm opacity-50" />
                      </div>

                      <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 gap-2 sm:gap-3 md:gap-3.5 items-start">
                        {filteredSeries.slice(0, visibleGridLimit).map((s, idx) => renderSeriesCard(s, idx, 0, true))}
                      </div>

                      {filteredSeries.length > visibleGridLimit && (
                        <div className="flex justify-center pt-6 pb-3">
                          <button
                            type="button"
                            onClick={() => setVisibleGridLimit(prev => prev + 60)}
                            className="px-6 py-3 rounded-2xl bg-gradient-to-r from-cyan-600 via-sky-500 to-indigo-600 hover:from-cyan-500 hover:to-indigo-500 text-white font-bold text-xs sm:text-sm shadow-xl hover:scale-105 active:scale-95 transition-all cursor-pointer flex items-center gap-2 border border-white/20"
                          >
                            <ChevronDown className="w-4 h-4 animate-bounce" />
                            <span>បង្ហាញរឿងបន្ថែម ({toKhmerNum(filteredSeries.length - visibleGridLimit)} រឿងទៀត)</span>
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                )
              )}

              {/* Bottom Alphabetical Search Bar (ក ដល់ អ for Khmer tabs / A ដល់ Z for Donghua, Anime, Multiple Movie) */}
              <AlphabetFilterBar
                domain={mainDomainTab}
                seriesInDomain={currentDomainAllSeries}
                selectedLetter={selectedLetter}
                onSelectLetter={(letter) => {
                  setSelectedLetter(letter);
                  if (letter) {
                    setTimeout(() => {
                      const el = document.getElementById('filtered-catalog-results');
                      if (el) {
                        el.scrollIntoView({ behavior: 'smooth', block: 'start' });
                      }
                    }, 50);
                  }
                }}
                appTheme={appTheme}
              />

            </div>

          </div>

        </div>

      {/* 3. Bottom Footer Bar */}
      <footer className={`w-full border-t transition-all duration-300 py-5 sm:py-6 relative z-10 ${
        selectedSeries ? 'mt-4 sm:mt-6' : 'mt-auto'
      } ${
        appTheme === 'cosmic'
          ? 'bg-[#0a0a22]/80 border-cyan-500/15 text-zinc-300'
          : appTheme === 'dark'
            ? 'bg-[#0a0a0a]/90 border-zinc-900 text-zinc-400'
            : 'bg-zinc-50 border-zinc-200 text-zinc-600 shadow-inner'
      }`}>
        <div className="max-w-7xl xl:max-w-[1820px] 2xl:max-w-[1920px] mx-auto px-4 sm:px-6 lg:px-8 xl:px-12 flex flex-col items-center justify-center text-center space-y-4">
          
          {/* Copyright & Links Section */}
          <div className="w-full flex flex-col sm:flex-row items-center justify-between gap-4 text-xs sm:text-sm font-sans opacity-85">
            <p>© ចក្រភព ស្ទូឌីយោ (Chakrapub Studio)។ រក្សាសិទ្ធិគ្រប់យ៉ាង។</p>
            <div className="flex items-center gap-4 flex-wrap justify-center">
              <a 
                href="https://t.me/chakrapub" 
                target="_blank" 
                rel="noreferrer" 
                className="flex items-center gap-1.5 font-medium transition-all duration-200 group"
                title="ទំនាក់ទំនងតាមរយៈ Telegram"
              >
                <span className={appTheme === 'light' ? 'text-zinc-600' : 'text-zinc-400'}>ទំនាក់ទំនងតាមរយៈ</span>
                <svg className="w-4 h-4 text-[#24A1DE] fill-current shrink-0 transform group-hover:scale-110 transition-transform" viewBox="0 0 24 24">
                  <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm4.64 6.8l-1.68 7.92c-.12.56-.46.7-.93.43l-2.57-1.89-1.24 1.2c-.14.14-.25.25-.52.25l.18-2.62 4.77-4.31c.21-.18-.05-.29-.32-.1l-5.9 3.72-2.54-.79c-.55-.17-.56-.55.12-.82l9.94-3.83c.46-.17.86.11.69.84z"/>
                </svg>
                <span className="font-bold text-[#24A1DE] group-hover:underline">Telegram: @chakrapub</span>
              </a>
              <button 
                type="button"
                onClick={() => setShowTermsModal(true)}
                className="hover:text-cyan-400 cursor-pointer transition-colors"
              >
                លក្ខខណ្ឌប្រើប្រាស់
              </button>
              <button 
                type="button"
                onClick={() => setShowPrivacyModal(true)}
                className="hover:text-cyan-400 cursor-pointer transition-colors"
              >
                គោលការណ៍ឯកជនភាព
              </button>
            </div>
          </div>

        </div>
      </footer>

      </main>



      {/* --- MODAL 1: Subscriber Payment Gateway ($1.99) --- */}
      {showSubscriptionModal && (!isCurrentUserVip() || isExtendingVip) && (
        <SubscriptionModal
          userId={userId}
          userEmail={googleUser?.email || ''}
          username={username}
          isExtending={isExtendingVip}
          existingExpiresAt={subStatus.expiresAt}
          onActivated={async (activatedSubInfo) => {
            lastClientVipActivationMsRef.current = Date.now();
            try {
              sessionStorage.setItem('chakrapp_last_vip_activation_ms', String(lastClientVipActivationMsRef.current));
            } catch (_) {}
            setShowSubscriptionModal(false);
            setIsExtendingVip(false);
            const activeSub = mergeSubscriptionStatus(
              activatedSubInfo || {
                status: 'active',
                expiresAt: new Date(Date.now() + 30 * 24 * 3600 * 1000).toISOString(),
                timeLeftSeconds: 30 * 24 * 3600
              },
              subStatusRef.current,
              null
            );
            setSubStatus(activeSub);
            subStatusRef.current = activeSub;
            try {
              localStorage.setItem('chakrapp_cached_sub', JSON.stringify(activeSub));
            } catch (_) {}

            setGoogleUser((prev: any) => {
              if (!prev) return prev;
              const updated = {
                ...prev,
                isVip: true,
                isSubscribed: true,
                subscriptionStatus: 'active',
                subscriptionInfo: activeSub
              };
              try {
                localStorage.setItem('chakrapp_google_user', JSON.stringify(updated));
              } catch (_) {}
              return updated;
            });

            // Only show the celebratory modal AT MOST ONCE per subscription activation!
            if (
              !activatedSubInfo?.alreadyActiveOnOpen &&
              shouldTriggerVipCongratsModal(userId, activeSub, localStorage)
            ) {
              setShowVipSuccessModal(true);
            } else {
              markVipCongratsSeenSilently(userId, activeSub, localStorage);
              setShowVipSuccessModal(false);
            }

            await loadSeriesData(true);
          }}
          onClose={() => {
            setShowSubscriptionModal(false);
            setIsExtendingVip(false);
          }}
        />
      )}

      {/* --- MODAL 1.5: Celebratory VIP Activation Success Pop-up (Shown strictly ONCE) --- */}
      {showVipSuccessModal && (
        <div 
          id="vip-congrats-modal"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              markVipCongratsSeenSilently(userId, subStatusRef.current, localStorage);
              setShowVipSuccessModal(false);
            }
          }}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/90 backdrop-blur-lg cursor-pointer"
        >
          <motion.div 
            initial={{ opacity: 0, scale: 0.9, y: 20 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.9, y: 20 }}
            transition={{ type: "spring", duration: 0.3 }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-[32px] bg-gradient-to-b from-zinc-900 to-black border border-[#c19a49]/30 text-white p-8 relative overflow-hidden shadow-2xl shadow-[#c19a49]/10 text-center cursor-default"
          >
            {/* Top-Right Close Button */}
            <button
              id="vip-congrats-close-btn"
              type="button"
              onClick={() => {
                markVipCongratsSeenSilently(userId, subStatusRef.current, localStorage);
                setShowVipSuccessModal(false);
              }}
              className="absolute top-4 right-4 w-8 h-8 rounded-full bg-zinc-800/80 hover:bg-zinc-700 text-zinc-400 hover:text-white flex items-center justify-center text-xs transition-all cursor-pointer z-20"
            >
              ✕
            </button>

            {/* Ambient gold glow */}
            <div className="absolute -top-24 -left-24 w-48 h-48 bg-amber-500/20 blur-3xl rounded-full"></div>
            <div className="absolute -bottom-24 -right-24 w-48 h-48 bg-[#c19a49]/10 blur-3xl rounded-full"></div>

            <div className="relative z-10 flex flex-col items-center">
              {/* Giant Crown with rotating sparkle */}
              <div className="relative w-24 h-24 bg-gradient-to-tr from-[#c19a49]/20 to-amber-500/20 rounded-full flex items-center justify-center border border-[#c19a49]/40 mb-6 shadow-inner animate-pulse">
                <span className="text-5xl filter drop-shadow-md">👑</span>
                <div className="absolute inset-0 border border-amber-400/30 rounded-full animate-ping pointer-events-none" style={{ animationDuration: '3s' }} />
              </div>

              {/* Spectacular success typography */}
              <h3 className="text-2xl sm:text-3xl font-black tracking-tight bg-gradient-to-r from-amber-200 via-amber-400 to-[#c19a49] bg-clip-text text-transparent font-sans mb-3">
                លោកអ្នកជា VIP 🌟
              </h3>
              
              <div className="w-16 h-1 bg-gradient-to-r from-transparent via-[#c19a49]/50 to-transparent rounded-full mb-5" />

              <p className="text-sm text-zinc-300 leading-relaxed font-sans mb-6">
                អបអរសាទរ! គណនីរបស់អ្នកត្រូវបានដោះសោសមាជិកភាព <strong className="text-amber-400">VIP</strong> រួចរាល់ហើយ។ លោកអ្នកអាចរីករាយទស្សនាខ្សែភាពយន្តភាគល្បីៗ និងភាគថ្មីៗបំផុតដោយគ្មានដែនកំណត់!
              </p>

              <div className="w-full space-y-3">
                <button
                  id="vip-congrats-confirm-btn"
                  type="button"
                  onClick={() => {
                    markVipCongratsSeenSilently(userId, subStatusRef.current, localStorage);
                    setShowVipSuccessModal(false);
                  }}
                  className="w-full py-3.5 bg-gradient-to-r from-[#c19a49] to-amber-500 hover:from-amber-500 hover:to-[#c19a49] text-black font-black text-xs uppercase tracking-wider rounded-2xl shadow-xl shadow-[#c19a49]/20 active:scale-98 transition-all cursor-pointer font-sans"
                >
                  ចូលទស្សនាភាពយន្ត VIP 🍿
                </button>
              </div>
            </div>
          </motion.div>
        </div>
      )}

      {/* --- MODAL 2: Simulated Account Login/Register dialog --- */}
      {showGoogleModal && (
        <div 
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setShowGoogleModal(false);
              setErrorGoogleLogin('');
            }
          }}
          className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-black/85 backdrop-blur-md overflow-y-auto md:p-6 overscroll-contain"
        >
          <motion.div 
            initial={{ opacity: 0, scale: 0.98 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.98 }}
            transition={{ duration: 0.12 }}
            onClick={(e) => e.stopPropagation()}
            className={`w-full relative max-w-[390px] rounded-[32px] max-h-[calc(100dvh-2.5rem)] overflow-hidden flex flex-col md:max-w-[920px] md:h-auto md:min-h-[720px] md:max-h-[94vh] md:rounded-[40px] md:p-0 md:flex-row ${
              appTheme === 'light' 
                ? 'border border-zinc-200/60 text-zinc-900 shadow-xl bg-white' 
                : 'text-white border border-cyan-500/20 shadow-2xl shadow-cyan-950/25 bg-zinc-950/45'
            }`}
          >
            {/* Background for Mobile Only */}
            <div 
              className="absolute inset-0 -z-10 md:hidden bg-cover bg-center"
              style={{
                backgroundImage: authMode === 'register'
                  ? (appTheme === 'light' 
                      ? `linear-gradient(to bottom, rgba(255, 255, 255, 0.55), rgba(240, 243, 250, 0.75)), url(${registerMagicBg})`
                      : `linear-gradient(to bottom, rgba(10, 10, 12, 0.88), rgba(6, 6, 8, 0.96)), url(${registerMagicBg})`)
                  : (appTheme === 'light'
                      ? `linear-gradient(to bottom, rgba(255, 255, 255, 0.55), rgba(240, 243, 250, 0.75)), url(${harborSunsetBg})`
                      : `linear-gradient(to bottom, rgba(10, 10, 12, 0.88), rgba(6, 6, 8, 0.96)), url(${harborSunsetBg})`),
              }}
            />

            {/* Left Column for Desktop (Cinematic Poster) */}
            <div 
              className="hidden md:flex md:flex-col md:justify-between p-8 lg:p-10 relative overflow-hidden shrink-0 select-none md:w-[42%] md:min-h-[720px]"
              style={{
                backgroundImage: authMode === 'register'
                  ? `linear-gradient(to bottom, rgba(0, 0, 0, 0.05), rgba(0, 0, 0, 0.35)), url(${registerMagicBg})`
                  : `linear-gradient(to bottom, rgba(0, 0, 0, 0.05), rgba(0, 0, 0, 0.35)), url(${harborSunsetBg})`,
                backgroundSize: 'cover',
                backgroundPosition: 'center',
                backgroundRepeat: 'no-repeat'
              }}
            >
              {/* Blur accent glow */}
              <div className="absolute -top-12 -left-12 w-48 h-48 bg-cyan-400/20 rounded-full blur-3xl opacity-60" />

              {/* Top Branding */}
              <div className="flex items-center gap-3 relative z-10">
                <div className="w-12 h-12 rounded-2xl overflow-hidden border border-[#c19a49]/40 shadow-md bg-zinc-900 p-0.5 flex items-center justify-center">
                  <ImperialLogo className="w-full h-full" />
                </div>
                <div className="text-left">
                  <h2 className="text-base lg:text-lg font-black tracking-wider text-[#c19a49] font-sans leading-none">
                    ចក្រភព <span className="text-xs lg:text-sm font-semibold text-zinc-400">Chakrapub</span>
                  </h2>
                  <p className="text-[10px] lg:text-xs text-zinc-400 font-sans mt-0.5">
                    ប្រព័ន្ធកម្សាន្តភាពយន្តភាគ
                  </p>
                </div>
              </div>

              {/* Bottom Cinematic Welcome Intro */}
              <div className="space-y-3.5 relative z-10 max-w-sm mt-auto pb-1">
                {authMode === 'login' ? (
                  <>
                    <span className="inline-flex items-center px-3 py-1 rounded-full text-[9px] font-bold font-mono tracking-widest bg-cyan-400/15 text-cyan-300 border border-cyan-400/25 uppercase">
                      Cine Experience
                    </span>
                    <h1 className="text-2xl lg:text-3xl font-extrabold font-sans text-white leading-tight">
                      ពិភពកម្សាន្តភាពយន្តភាគ<br />គ្មានដែនកំណត់
                    </h1>
                    <p className="text-xs text-zinc-300 leading-relaxed">
                      ស្វែងរក និងទស្សនារឿងភាគដែលពេញនិយមបំផុត ជាមួយរូបភាពកម្រិតច្បាស់ខ្ពស់ និងសំឡេងពិរោះរលូនឥតទាក់។
                    </p>
                  </>
                ) : (
                  <>
                    <span className="inline-flex items-center px-3 py-1 rounded-full text-[9px] font-bold font-mono tracking-widest bg-amber-500/15 text-amber-300 border border-amber-500/25 uppercase">
                      Join Chakrapub
                    </span>
                    <h1 className="text-2xl lg:text-3xl font-extrabold font-sans text-white leading-tight">
                      បង្កើតគណនី<br />ដើម្បីទទួលបទពិសោធន៍ថ្មី
                    </h1>
                    <p className="text-xs text-zinc-300 leading-relaxed">
                      ចុះឈ្មោះឥឡូវនេះ ដើម្បីទទួលបានការណែនាំរឿងល្អៗ រក្សាទុកវីដេអូដែលចូលចិត្ត និងបន្តការទស្សនាពីឧបករណ៍ណាក៏បាន។
                    </p>
                  </>
                )}
              </div>
            </div>

            {/* Right Column for Form Container */}
            <div className={`w-full flex flex-col justify-between overflow-y-auto overscroll-contain scrollbar-none relative z-10 md:w-[58%] md:min-h-[720px] p-6 sm:p-7 md:p-8 lg:p-10 ${
              appTheme === 'light' ? 'bg-white' : 'bg-zinc-950/20 md:bg-zinc-950/60 backdrop-blur-xl'
            }`}>
              
              {/* Visual Pull Indicator Bar (Mobile only, non-blocking) */}
              <div 
                className="w-full flex items-center justify-center pt-1 pb-1 md:hidden pointer-events-none select-none"
              >
                <div className={`w-12 h-1 rounded-full ${
                  appTheme === 'light' ? 'bg-zinc-300' : 'bg-zinc-750'
                }`} />
              </div>
              
              <button 
                id="google-login-modal-close"
                onClick={() => {
                  setShowGoogleModal(false);
                  setErrorGoogleLogin('');
                }}
                className={`absolute top-4 right-4 text-md w-8 h-8 flex items-center justify-center rounded-full transition-all active:scale-95 cursor-pointer z-30 ${
                  appTheme === 'light'
                    ? 'bg-zinc-100 border border-zinc-200 text-zinc-650 hover:text-zinc-900'
                    : 'bg-zinc-900 border border-zinc-800 text-zinc-400 hover:text-white'
                }`}
              >
                ✕
              </button>

            {forgotPasswordActive ? (
              <div className="space-y-4 pt-4 animate-fade-in">
                <div className="text-center space-y-2 mb-4">
                  <div className="mx-auto w-10 h-10 rounded-full bg-cyan-400/10 text-cyan-400 border border-cyan-400/20 flex items-center justify-center">
                    <User className="w-5 h-5" />
                  </div>
                  <h3 className={`text-base font-bold font-sans ${appTheme === 'light' ? 'text-zinc-900' : 'text-white'}`}>
                    កំណត់លេខកូដសម្ងាត់ឡើងវិញ
                  </h3>
                  <p className={`text-[11px] max-w-xs mx-auto leading-relaxed ${appTheme === 'light' ? 'text-zinc-500' : 'text-zinc-400'}`}>
                    សូមស្វែងរក និងកំណត់លេខកូដសម្ងាត់ឡើងវិញដោយសុវត្ថិភាពបំផុតជាមួយ Telegram Bot
                  </p>
                </div>

                <div className={`p-4 rounded-xl space-y-2 text-[11px] leading-relaxed ${
                  appTheme === 'light' ? 'bg-zinc-50 border border-zinc-200 text-zinc-700' : 'bg-zinc-900/40 border border-zinc-850 text-zinc-300'
                }`}>
                  <p className="font-bold text-cyan-400">សេចក្តីណែនាំអំពីរបៀបធ្វើ៖</p>
                  <ol className="list-decimal list-inside space-y-2 font-sans">
                    <li>បើក Telegram រួចស្វែងរកឈ្មោះ Bot: <span className="font-mono text-cyan-400 font-bold">@{telegramBotInfo.username}</span></li>
                    <li>ចុចប៊ូតុង <span className="px-1.5 py-0.5 bg-zinc-800 rounded font-mono text-[10px] text-zinc-300">/start</span> ឬវាយ <span className="px-1.5 py-0.5 bg-zinc-800 rounded font-mono text-[10px] text-zinc-300">/resetpassword</span></li>
                    <li>ចុចប៊ូតុង <span className="font-bold text-cyan-400">"បង្ហាញលេខទូរសព្ទ"</span> រួចចុច <span className="font-bold text-cyan-400">Share Contact</span> ដើម្បីផ្ទៀងផ្ទាត់គណនី</li>
                    <li>Telegram Bot នឹងផ្ញើតំណភ្ជាប់ (Reset Link) កំណត់ពាក្យសម្ងាត់ថ្មីជូនលោកអ្នកភ្លាមៗ!</li>
                    <li>ចុចលើ Link រួចបញ្ចូលពាក្យសម្ងាត់ថ្មី ហើយចុច <span className="font-bold text-cyan-400">"រក្សាទុក"</span> ដើម្បីចូលប្រើប្រាស់បានភ្លាមៗ!</li>
                  </ol>
                </div>

                <div className="space-y-2.5 pt-2">
                  <a
                    href={`${telegramBotInfo.botUrl}?start=resetpassword`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-full py-3 bg-cyan-500 hover:bg-cyan-400 text-black font-extrabold rounded-xl shadow-lg transition-all text-xs font-sans block text-center cursor-pointer"
                  >
                    💬 បើកកម្មវិធី Telegram ទៅកាន់ Bot (@{telegramBotInfo.username}) ➔
                  </a>
                  <button
                    type="button"
                    onClick={() => {
                      if (!resetEmail && loginPhone) {
                        setResetEmail(loginPhone.trim());
                      }
                      setResetError('');
                      setResetSuccess('');
                      setShowGoogleModal(false);
                      setShowResetPasswordModal(true);
                    }}
                    className={`w-full py-3 text-xs font-extrabold font-sans rounded-xl border transition-all cursor-pointer ${
                      appTheme === 'light'
                        ? 'border-cyan-500/40 text-cyan-700 bg-cyan-50 hover:bg-cyan-100'
                        : 'border-cyan-500/35 text-cyan-300 bg-cyan-950/30 hover:bg-cyan-950/50'
                    }`}
                  >
                    🔑 បង្កើត ឬបញ្ចូលលេខកូដសម្ងាត់ថ្មីផ្ទាល់នៅទីនេះ ➔
                  </button>
                  <button
                    type="button"
                    onClick={() => setForgotPasswordActive(false)}
                    className={`w-full py-3 text-xs font-black font-sans rounded-xl border transition-all cursor-pointer ${
                      appTheme === 'light'
                        ? 'border-zinc-300 text-zinc-750 bg-zinc-50 hover:bg-zinc-100'
                        : 'border-zinc-800 text-zinc-300 bg-zinc-900 hover:bg-zinc-850'
                    }`}
                  >
                    ⬅ ត្រឡប់ទៅទំព័រ Login វិញ
                  </button>
                </div>
              </div>
            ) : (
              <>
                {/* Tab Selector */}
                <div className={`flex border-b mb-4 pt-2.5 ${
                  appTheme === 'light' ? 'border-zinc-200' : 'border-zinc-900'
                }`}>
                  <button
                    type="button"
                    onClick={() => {
                      setAuthMode('register');
                      setErrorGoogleLogin('');
                    }}
                    className={`flex-1 pb-3 text-xs font-black text-center border-b-2 transition-colors cursor-pointer ${
                      authMode === 'register'
                        ? 'border-cyan-500 text-cyan-450 font-sans'
                        : 'border-transparent text-zinc-500 hover:text-zinc-350 font-sans'
                    }`}
                  >
                    បង្កើតគណនីថ្មី (Register)
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setAuthMode('login');
                      setErrorGoogleLogin('');
                    }}
                    className={`flex-1 pb-3 text-xs font-black text-center border-b-2 transition-colors cursor-pointer ${
                      authMode === 'login'
                        ? 'border-cyan-500 text-cyan-450 font-sans'
                        : 'border-transparent text-zinc-500 hover:text-zinc-350 font-sans'
                    }`}
                  >
                    ភ្ជាប់គណនីដែលមានហើយ (Login)
                  </button>
                </div>

                <div className="text-center space-y-2 mb-3.5">
                  <div className="flex items-center justify-center gap-2.5 mb-1">
                    <div className="w-11 h-11 rounded-2xl overflow-hidden border border-[#c19a49]/40 shadow-md bg-zinc-900 p-0.5 flex items-center justify-center">
                      <ImperialLogo className="w-full h-full" />
                    </div>
                    <div className="text-left">
                      <h2 className="text-base font-black tracking-tight text-[#c19a49] font-sans leading-none">
                        ចក្រភព <span className="text-xs font-semibold text-zinc-400">Chakrapub</span>
                      </h2>
                      <p className="text-[10px] text-zinc-400 font-sans">
                        ប្រព័ន្ធកម្សាន្តភាពយន្តភាគ
                      </p>
                    </div>
                  </div>
                  <h3 className={`text-sm font-extrabold font-sans ${appTheme === 'light' ? 'text-zinc-900' : 'text-white'}`}>
                    {authMode === 'register' ? 'ចុះឈ្មោះបង្កើតគណនីចក្រភព' : 'ចូលប្រើប្រាស់គណនីចក្រភព'}
                  </h3>
                  <p className={`text-[11px] max-w-xs mx-auto leading-relaxed ${appTheme === 'light' ? 'text-zinc-500' : 'text-zinc-400'}`}>
                    {authMode === 'register' 
                      ? 'សូមបំពេញព័ត៌មានខាងក្រោម ដើម្បីបង្កើតគណនីថ្មីរបស់អ្នក។' 
                      : 'សូមបំពេញលេខទូរសព្ទ និងលេខកូដសម្ងាត់របស់អ្នកដើម្បីចូលទស្សនា។'}
                  </p>
                </div>

                <form onSubmit={handleFormSubmit} className="space-y-4">
                  {/* LOGIN MODE - Show Phone and Password together */}
                  {authMode === 'login' && (
                    <>
                      <div className="space-y-1.5">
                        <label className={`block text-xs font-bold ${appTheme === 'light' ? 'text-zinc-600' : 'text-zinc-350'}`}>
                          លេខទូរសព្ទ ឬ អ៊ីមែល Google (Phone or Google Email)
                        </label>
                        <input 
                          type="text"
                          required
                          autoComplete="username"
                          autoCapitalize="none"
                          autoCorrect="off"
                          spellCheck={false}
                          placeholder="ឧទាហរណ៍៖ 0961234567 ឬ yourname@gmail.com"
                          value={loginPhone}
                          onChange={(e) => setLoginPhone(e.target.value)}
                          className={`w-full px-4 py-3 rounded-xl focus:outline-none focus:border-cyan-500 font-sans text-[16px] sm:text-sm font-mono transition-all ${
                            appTheme === 'light'
                              ? 'bg-zinc-50 border border-zinc-250 text-zinc-900 placeholder-zinc-400 focus:bg-white'
                              : 'bg-zinc-900 border border-zinc-850 text-white placeholder-zinc-650'
                          }`}
                        />
                      </div>

                      <div className="space-y-1.5">
                        <label className={`block text-xs font-bold ${appTheme === 'light' ? 'text-zinc-600' : 'text-zinc-350'}`}>
                          លេខកូដសម្ងាត់ (Password)
                        </label>
                        <input 
                          type={showPassword ? 'text' : 'password'}
                          required
                          autoComplete="current-password"
                          placeholder="បំពេញលេខសម្ងាត់"
                          value={loginPassword}
                          onChange={(e) => setLoginPassword(e.target.value)}
                          className={`w-full px-4 py-3 rounded-xl focus:outline-none focus:border-cyan-500 font-sans text-[16px] sm:text-sm font-mono transition-all ${
                            appTheme === 'light'
                              ? 'bg-zinc-50 border border-zinc-250 text-zinc-900 placeholder-zinc-400 focus:bg-white'
                              : 'bg-zinc-900 border border-zinc-850 text-white placeholder-zinc-650'
                          }`}
                        />
                        <div className="flex justify-between items-center pt-1.5">
                          <label className={`flex items-center gap-2 text-[11px] font-sans font-black select-none cursor-pointer ${
                            appTheme === 'light' ? 'text-zinc-600' : 'text-zinc-350'
                          }`}>
                            <input 
                              type="checkbox" 
                              checked={showPassword} 
                              onChange={(e) => setShowPassword(e.target.checked)}
                              className="w-3.5 h-3.5 rounded border-zinc-350 text-cyan-500 focus:ring-cyan-500 accent-[#c19a49] cursor-pointer"
                            />
                            <span>បង្ហាញពាក្យសម្ងាត់</span>
                          </label>
                          <button
                            type="button"
                            onClick={() => setForgotPasswordActive(true)}
                            className="text-[11px] text-cyan-400 hover:text-cyan-300 transition-colors font-sans cursor-pointer"
                          >
                            ភ្លេចលេខកូដសម្ងាត់? (Forgot Password?)
                          </button>
                        </div>
                      </div>
                    </>
                  )}

                  {/* REGISTER MODE - Single direct form layout */}
                  {authMode === 'register' && (
                    <div className="space-y-2.5 flex flex-col justify-center">
                      <div className="space-y-1.5">
                        <label className={`block text-xs font-bold ${appTheme === 'light' ? 'text-zinc-600' : 'text-zinc-350'}`}>
                          លេខទូរសព្ទរបស់អ្នក (Phone Number)
                        </label>
                        <input 
                          type="tel"
                          required
                          autoComplete="off"
                          autoCapitalize="none"
                          autoCorrect="off"
                          spellCheck={false}
                          placeholder="ឧទាហរណ៍៖ `0961234567`"
                          value={customPhone}
                          onChange={(e) => setCustomPhone(e.target.value)}
                          className={`w-full px-4 py-2.5 rounded-xl focus:outline-none focus:border-cyan-500 font-sans text-[16px] sm:text-sm font-mono transition-all ${
                            appTheme === 'light'
                              ? 'bg-zinc-50 border border-zinc-250 text-zinc-900 placeholder-zinc-400 focus:bg-white'
                              : 'bg-zinc-900 border border-zinc-850 text-white placeholder-zinc-650'
                          }`}
                        />
                      </div>

                      <div className="space-y-1.5">
                        <label className={`block text-xs font-bold ${appTheme === 'light' ? 'text-zinc-600' : 'text-zinc-350'}`}>
                          ឈ្មោះរបស់អ្នក (Your Name)
                        </label>
                        <input 
                          type="text"
                          required
                          autoComplete="off"
                          autoCorrect="off"
                          spellCheck={false}
                          placeholder="ឧទាហរណ៍៖ `សុខ ជា`"
                          value={customFirstName}
                          onChange={(e) => setCustomFirstName(e.target.value)}
                          className={`w-full px-4 py-2.5 rounded-xl focus:outline-none focus:border-cyan-500 font-sans text-[16px] sm:text-sm transition-all ${
                            appTheme === 'light'
                              ? 'bg-zinc-50 border border-zinc-250 text-zinc-900 placeholder-zinc-400 focus:bg-white'
                              : 'bg-zinc-900 border border-zinc-850 text-white placeholder-zinc-650'
                          }`}
                        />
                      </div>

                      <div className="space-y-1.5">
                        <label className={`block text-xs font-bold ${appTheme === 'light' ? 'text-zinc-600' : 'text-zinc-350'}`}>
                          លេខកូដសម្ងាត់ (Password)
                        </label>
                        <input 
                          type={showPassword ? 'text' : 'password'}
                          required
                          autoComplete="new-password"
                          placeholder="បំពេញលេខសម្ងាត់យ៉ាងតិច ៦ ខ្ទង់ (មានទាំងអក្សរ និងលេខ)"
                          value={customPassword}
                          onChange={(e) => setCustomPassword(e.target.value)}
                          className={`w-full px-4 py-2.5 rounded-xl focus:outline-none focus:border-cyan-500 font-sans text-[16px] sm:text-sm font-mono transition-all ${
                            appTheme === 'light'
                              ? 'bg-zinc-50 border border-zinc-250 text-zinc-900 placeholder-zinc-400 focus:bg-white'
                              : 'bg-zinc-900 border border-zinc-850 text-white placeholder-zinc-650'
                          }`}
                        />
                      </div>

                      <div className="space-y-1.5">
                        <label className={`block text-xs font-bold ${appTheme === 'light' ? 'text-zinc-600' : 'text-zinc-350'}`}>
                          បញ្ជាក់លេខកូដសម្ងាត់ (Confirm Password)
                        </label>
                        <input 
                          type={showPassword ? 'text' : 'password'}
                          required
                          autoComplete="new-password"
                          placeholder="វាយលេខកូដសម្ងាត់ម្តងទៀត"
                          value={customConfirmPassword}
                          onChange={(e) => setCustomConfirmPassword(e.target.value)}
                          className={`w-full px-4 py-2.5 rounded-xl focus:outline-none focus:border-cyan-500 font-sans text-[16px] sm:text-sm font-mono transition-all ${
                            appTheme === 'light'
                              ? 'bg-zinc-50 border border-zinc-250 text-zinc-900 placeholder-zinc-400 focus:bg-white'
                              : 'bg-zinc-900 border border-zinc-850 text-white placeholder-zinc-650'
                          }`}
                        />
                        <div className="pt-1.5">
                          <label className={`flex items-center gap-2 text-[11px] font-sans font-black select-none cursor-pointer ${
                            appTheme === 'light' ? 'text-zinc-600' : 'text-zinc-350'
                          }`}>
                            <input 
                              type="checkbox" 
                              checked={showPassword} 
                              onChange={(e) => setShowPassword(e.target.checked)}
                              className="w-3.5 h-3.5 rounded border-zinc-350 text-cyan-500 focus:ring-cyan-500 accent-[#c19a49] cursor-pointer"
                            />
                            <span>បង្ហាញពាក្យសម្ងាត់</span>
                          </label>
                        </div>
                      </div>
                    </div>
                  )}

                  {errorGoogleLogin && (
                    <p className="text-xs text-red-500 bg-red-950/20 border border-red-900/30 p-2.5 rounded-lg animate-pulse font-sans">
                      ⚠️ {errorGoogleLogin}
                    </p>
                  )}

                  {/* Action buttons */}
                  {authMode === 'login' ? (
                    <button
                      id="google-login-submit"
                      type="submit"
                      disabled={isSubmittingAuth}
                      className="w-full py-3 bg-[#c19a49] hover:bg-[#b08a3f] text-white font-extrabold rounded-xl shadow-lg transition-all text-xs font-sans cursor-pointer mt-2 disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
                    >
                      {isSubmittingAuth ? (
                        <>
                          <RefreshCw className="w-4 h-4 animate-spin" />
                          <span>កំពុងចូលប្រើប្រាស់...</span>
                        </>
                      ) : (
                        <span>ភ្ជាប់គណនីឥឡូវនេះ ➔</span>
                      )}
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={executeAuthSubmit}
                      disabled={isSubmittingAuth}
                      className="w-full py-3 bg-[#c19a49] hover:bg-[#b08a3f] text-white font-extrabold rounded-xl shadow-lg transition-all text-xs font-sans cursor-pointer mt-2 disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
                    >
                      {isSubmittingAuth ? (
                        <>
                          <RefreshCw className="w-4 h-4 animate-spin" />
                          <span>កំពុងចុះឈ្មោះ...</span>
                        </>
                      ) : (
                        <span>ចុះឈ្មោះបង្កើតគណនី ➔</span>
                      )}
                    </button>
                  )}
                </form>

                {/* --- Google Sign-In Option --- */}
                <div className="relative flex py-3.5 items-center">
                  <div className={`flex-grow border-t ${appTheme === 'light' ? 'border-zinc-200' : 'border-zinc-800'}`}></div>
                  <span className={`flex-shrink mx-4 text-[11px] font-sans font-bold ${appTheme === 'light' ? 'text-zinc-400' : 'text-zinc-500'}`}>
                    {authMode === 'register' ? 'ឬចុះឈ្មោះជាមួយ' : 'ឬភ្ជាប់ជាមួយ'}
                  </span>
                  <div className={`flex-grow border-t ${appTheme === 'light' ? 'border-zinc-200' : 'border-zinc-800'}`}></div>
                </div>

                <button
                  type="button"
                  onClick={handleGoogleSignIn}
                  className={`w-full py-3 flex items-center justify-center gap-2.5 rounded-xl border font-sans text-xs cursor-pointer transition-all active:scale-[0.98] ${
                    appTheme === 'light'
                      ? 'border-zinc-300 hover:bg-zinc-50 text-zinc-800 bg-white shadow-sm'
                      : 'border-zinc-800 hover:bg-zinc-900 text-white bg-zinc-950 shadow-inner'
                  }`}
                >
                  <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" fill="none">
                    <path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" fill="#4285F4"/>
                    <path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#34A853"/>
                    <path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z" fill="#FBBC05"/>
                    <path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z" fill="#EA4335"/>
                  </svg>
                  <span className="font-extrabold">បន្តជាមួយ <span className="text-[#4285F4]">G</span><span className="text-[#EA4335]">o</span><span className="text-[#FBBC05]">o</span><span className="text-[#4285F4]">g</span><span className="text-[#34A853]">l</span><span className="text-[#EA4335]">e</span></span>
                </button>

                {/* --- Footer Branding & Policy Links --- */}
                <div className={`mt-4 pt-3 border-t text-center space-y-2 ${
                  appTheme === 'light' ? 'border-zinc-200' : 'border-zinc-850'
                }`}>
                  <div className="flex items-center justify-center gap-2">
                    <div className="w-6 h-6 flex items-center justify-center">
                      <ImperialLogo className="w-full h-full" />
                    </div>
                    <span className="text-xs font-black tracking-wide text-[#c19a49] font-sans">
                      ចក្រភព (Chakrapub)
                    </span>
                  </div>
                  <div className="flex items-center justify-center gap-2.5 text-[11px] font-sans">
                    <button
                      type="button"
                      onClick={() => setShowPrivacyModal(true)}
                      className={`hover:underline cursor-pointer transition-colors ${
                        appTheme === 'light' ? 'text-zinc-600 hover:text-zinc-900' : 'text-zinc-400 hover:text-white'
                      }`}
                    >
                      គោលការណ៍ឯកជនភាព
                    </button>
                    <span className={`${appTheme === 'light' ? 'text-zinc-300' : 'text-zinc-700'}`}>•</span>
                    <button
                      type="button"
                      onClick={() => setShowTermsModal(true)}
                      className={`hover:underline cursor-pointer transition-colors ${
                        appTheme === 'light' ? 'text-zinc-600 hover:text-zinc-900' : 'text-zinc-400 hover:text-white'
                      }`}
                    >
                      លក្ខខណ្ឌប្រើប្រាស់
                    </button>
                  </div>
                  <p className={`text-[10px] ${appTheme === 'light' ? 'text-zinc-400' : 'text-zinc-500'}`}>
                    © Chakrapub. រក្សាសិទ្ធិគ្រប់យ៉ាង។
                  </p>
                </div>
              </>
            )}

            </div> {/* Close Right Column Form Container */}
          </motion.div>
        </div>
      )}

      {/* --- MODAL 2.5: Dedicated Reset Password Modal --- */}
      {showResetPasswordModal && (
        <div 
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setShowResetPasswordModal(false);
            }
          }}
          className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-black/85 backdrop-blur-md overflow-y-auto cursor-pointer"
        >
          <div 
            onClick={(e) => e.stopPropagation()}
            className={`w-full max-w-[390px] rounded-[32px] shadow-2xl p-6 sm:p-7 relative transition-all duration-200 max-h-[calc(100dvh-2.5rem)] overflow-y-auto scrollbar-none cursor-default ${
              appTheme === 'light' 
                ? 'bg-white border border-zinc-200/60 text-zinc-900 shadow-xl' 
                : 'bg-zinc-950 text-white border border-cyan-500/20 shadow-2xl shadow-cyan-950/25'
            }`}>
            <button 
              onClick={() => {
                try {
                  sessionStorage.removeItem('chakrapp_pending_reset');
                } catch (_) {}
                setShowResetPasswordModal(false);
              }}
              className={`absolute top-4 right-4 text-md w-8 h-8 flex items-center justify-center rounded-full transition-all active:scale-95 cursor-pointer z-30 ${
                appTheme === 'light'
                  ? 'bg-zinc-100 border border-zinc-200 text-zinc-650 hover:text-zinc-900'
                  : 'bg-zinc-900 border border-zinc-800 text-zinc-400 hover:text-white'
              }`}
            >
              ✕
            </button>

            <div className="text-center space-y-2 mb-5">
              <div className="flex items-center justify-center gap-2.5 mb-1">
                <div className="w-11 h-11 rounded-2xl overflow-hidden border border-[#c19a49]/40 shadow-md bg-zinc-900 p-0.5 flex items-center justify-center">
                  <ImperialLogo className="w-full h-full" />
                </div>
                <div className="text-left">
                  <h2 className="text-base font-black tracking-tight text-[#c19a49] font-sans leading-none">
                    ចក្រភព <span className="text-xs font-semibold text-zinc-400">Chakrapub</span>
                  </h2>
                  <p className="text-[10px] text-zinc-400 font-sans">
                    កំណត់ពាក្យសម្ងាត់ឡើងវិញ
                  </p>
                </div>
              </div>
              <h3 className={`text-base font-bold font-sans ${appTheme === 'light' ? 'text-zinc-900' : 'text-white'}`}>
                កំណត់លេខកូដសម្ងាត់ថ្មី
              </h3>
              <p className={`text-[11px] max-w-xs mx-auto leading-relaxed ${appTheme === 'light' ? 'text-zinc-500' : 'text-zinc-400'}`}>
                បង្កើតលេខកូដសម្ងាត់ថ្មីសម្រាប់គណនីរបស់អ្នក
              </p>
            </div>

            <form onSubmit={handleResetPasswordSubmit} className="space-y-3.5">
              <div className="space-y-1.5 animate-fade-in">
                <label className={`block text-xs font-extrabold ${appTheme === 'light' ? 'text-zinc-700' : 'text-zinc-200'}`}>
                  លេខទូរសព្ទ ឬ គណនី (Phone / Account)
                </label>
                <input 
                  type="text"
                  required
                  placeholder="ឧទាហរណ៍៖ 0961234567"
                  value={resetEmail}
                  onChange={(e) => setResetEmail(e.target.value)}
                  className="w-full px-4 py-3 rounded-xl border-2 border-zinc-200 bg-white text-zinc-900 placeholder-zinc-400 font-mono font-bold text-[16px] sm:text-sm focus:outline-none focus:border-cyan-500 shadow-sm transition-all"
                />
              </div>

              {resetVcode && (
                <div className="px-3.5 py-2 rounded-xl bg-cyan-500/10 border border-cyan-500/30 flex items-center justify-between text-xs">
                  <span className="text-cyan-300 font-sans font-bold">✓ បានភ្ជាប់កូដផ្ទៀងផ្ទាត់ Telegram៖</span>
                  <span className="font-mono font-black text-cyan-400">{resetVcode}</span>
                </div>
              )}

              <div className="space-y-1.5 animate-fade-in">
                <label className={`block text-xs font-extrabold ${appTheme === 'light' ? 'text-zinc-700' : 'text-zinc-200'}`}>
                  លេខកូដសម្ងាត់ថ្មី
                </label>
                <div className="relative flex items-center">
                  <input 
                    type={showPassword ? 'text' : 'password'}
                    required
                    placeholder="បំពេញលេខកូដសម្ងាត់ថ្មី (យ៉ាងតិច ៤ ខ្ទង់)"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    className="w-full pl-4 pr-11 py-3.5 rounded-xl border-2 border-zinc-200 bg-white text-zinc-900 placeholder-zinc-400 font-sans font-bold text-[16px] sm:text-sm focus:outline-none focus:border-cyan-500 shadow-sm transition-all"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    className="absolute right-3 p-1.5 text-zinc-500 hover:text-zinc-800 transition-colors cursor-pointer"
                    title={showPassword ? "លាក់ពាក្យសម្ងាត់" : "បង្ហាញពាក្យសម្ងាត់"}
                  >
                    {showPassword ? <EyeOff className="w-4 h-4 text-cyan-600" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div className="space-y-1.5 animate-fade-in">
                <label className={`block text-xs font-extrabold ${appTheme === 'light' ? 'text-zinc-700' : 'text-zinc-200'}`}>
                  បញ្ជាក់លេខកូដសម្ងាត់ថ្មី (Confirm Password)
                </label>
                <div className="relative flex items-center">
                  <input 
                    type={showPassword ? 'text' : 'password'}
                    required
                    placeholder="បញ្ចូលលេខកូដសម្ងាត់ម្តងទៀត"
                    value={confirmNewPassword}
                    onChange={(e) => setConfirmNewPassword(e.target.value)}
                    className="w-full pl-4 pr-11 py-3.5 rounded-xl border-2 border-zinc-200 bg-white text-zinc-900 placeholder-zinc-400 font-sans font-bold text-[16px] sm:text-sm focus:outline-none focus:border-cyan-500 shadow-sm transition-all"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    className="absolute right-3 p-1.5 text-zinc-500 hover:text-zinc-800 transition-colors cursor-pointer"
                    title={showPassword ? "លាក់ពាក្យសម្ងាត់" : "បង្ហាញពាក្យសម្ងាត់"}
                  >
                    {showPassword ? <EyeOff className="w-4 h-4 text-cyan-600" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>

                {/* "បង្ហាញពាក្យសម្ងាត់" Checkbox / Label toggle */}
                <div className="pt-1 flex items-center justify-between">
                  <label className={`flex items-center gap-2 text-[11px] font-sans font-black select-none cursor-pointer ${
                    appTheme === 'light' ? 'text-zinc-700' : 'text-zinc-300'
                  }`}>
                    <input 
                      type="checkbox" 
                      checked={showPassword} 
                      onChange={(e) => setShowPassword(e.target.checked)}
                      className="w-4 h-4 rounded border-zinc-300 text-cyan-600 focus:ring-cyan-500 accent-[#c19a49] cursor-pointer"
                    />
                    <span>បង្ហាញពាក្យសម្ងាត់ (Show Password)</span>
                  </label>
                </div>
              </div>

              {resetError && (
                <p className="text-xs text-red-500 bg-red-950/20 border border-red-900/30 p-2.5 rounded-lg animate-pulse font-sans">
                  ⚠️ {resetError}
                </p>
              )}

              {resetSuccess && (
                <p className="text-xs text-emerald-400 bg-emerald-950/20 border border-emerald-900/30 p-2.5 rounded-lg font-sans">
                  {resetSuccess}
                </p>
              )}

              <button
                type="submit"
                className="w-full py-3 bg-cyan-500 hover:bg-cyan-400 text-black font-extrabold rounded-xl shadow-lg transition-all text-xs font-sans cursor-pointer mt-2"
              >
                រក្សាទុកលេខកូដសម្ងាត់ថ្មី ➔
              </button>
            </form>

            {/* --- Footer Branding & Policy Links --- */}
            <div className={`mt-6 pt-4 border-t text-center space-y-2 ${
              appTheme === 'light' ? 'border-zinc-200' : 'border-zinc-850'
            }`}>
              <div className="flex items-center justify-center gap-2">
                <div className="w-6 h-6 flex items-center justify-center">
                  <ImperialLogo className="w-full h-full" />
                </div>
                <span className="text-xs font-black tracking-wide text-[#c19a49] font-sans">
                  ចក្រភព (Chakrapub)
                </span>
              </div>
              <div className="flex items-center justify-center gap-2.5 text-[11px] font-sans">
                <button
                  type="button"
                  onClick={() => setShowPrivacyModal(true)}
                  className={`hover:underline cursor-pointer transition-colors ${
                    appTheme === 'light' ? 'text-zinc-600 hover:text-zinc-900' : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  គោលការណ៍ឯកជនភាព
                </button>
                <span className={`${appTheme === 'light' ? 'text-zinc-300' : 'text-zinc-700'}`}>•</span>
                <button
                  type="button"
                  onClick={() => setShowTermsModal(true)}
                  className={`hover:underline cursor-pointer transition-colors ${
                    appTheme === 'light' ? 'text-zinc-600 hover:text-zinc-900' : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  លក្ខខណ្ឌប្រើប្រាស់
                </button>
              </div>
              <p className={`text-[10px] ${appTheme === 'light' ? 'text-zinc-400' : 'text-zinc-500'}`}>
                © Chakrapub. រក្សាសិទ្ធិគ្រប់យ៉ាង។
              </p>
            </div>
          </div>
        </div>
      )}

      {/* --- MODAL 3: Dedicated Logout & User Profile Panel --- */}
      {showLogoutModal && googleUser && (
        <div 
          onClick={() => setShowLogoutModal(false)}
          className="fixed inset-0 z-50 flex items-start sm:items-center justify-center p-3 sm:p-4 bg-black/85 backdrop-blur-md overflow-y-auto py-5 sm:py-8 overscroll-contain animate-fade-in"
        >
          <div 
            onClick={(e) => e.stopPropagation()}
            className={`w-full max-w-[520px] my-auto rounded-[28px] sm:rounded-[32px] shadow-2xl p-4.5 sm:p-7 relative transition-all duration-300 max-h-[92dvh] sm:max-h-[88vh] overflow-y-auto overscroll-contain ${
              appTheme === 'light' 
                ? 'border border-zinc-250/90 text-zinc-900 shadow-2xl bg-white/70 backdrop-blur-md' 
                : 'text-white border border-cyan-500/20 shadow-2xl shadow-cyan-950/25'
            }`}
            style={{
              backgroundImage: appTheme === 'light'
                ? `linear-gradient(to bottom, rgba(255, 255, 255, 0.55), rgba(240, 243, 250, 0.75)), url(${profileSnowyBg})`
                : `linear-gradient(to bottom, rgba(10, 10, 12, 0.88), rgba(6, 6, 8, 0.96)), url(${profileSnowyBg})`,
              backgroundSize: 'cover',
              backgroundPosition: 'center',
              WebkitOverflowScrolling: 'touch'
            }}
          >
            
            <button 
              id="logout-modal-close"
              onClick={() => setShowLogoutModal(false)}
              className={`absolute top-3.5 right-3.5 sm:top-4 sm:right-4 text-sm w-7.5 h-7.5 sm:w-8 sm:h-8 flex items-center justify-center rounded-full transition-all cursor-pointer z-10 ${
                appTheme === 'light' 
                  ? 'text-zinc-500 hover:text-zinc-950 bg-zinc-100 hover:bg-zinc-200' 
                  : 'text-zinc-400 hover:text-white bg-zinc-900 hover:bg-zinc-800 border border-zinc-800'
              }`}
            >
              ✕
            </button>
            {/* Modal Title */}
            <div className="text-center mb-5 flex flex-col items-center justify-center">
              <h2 className="text-base sm:text-lg font-black font-sans flex items-center justify-center gap-2 mb-3.5">
                <User className="w-5 h-5 text-cyan-400" />
                <span className="tracking-wide">គ្រប់គ្រងព័ត៌មានគណនី</span>
              </h2>

              {/* Circular User Avatar with Glowing Halo Ring */}
              <div className="relative mb-3.5 group">
                <div className={`w-18 h-18 sm:w-22 sm:h-22 rounded-full p-1 transition-all duration-500 flex items-center justify-center relative ${
                  isCurrentUserVip()
                    ? 'bg-gradient-to-tr from-amber-500 via-yellow-300 to-amber-600 shadow-[0_0_20px_rgba(245,158,11,0.5)] animate-pulse'
                    : 'bg-gradient-to-tr from-cyan-550 via-blue-400 to-indigo-600 shadow-[0_0_15px_rgba(6,182,212,0.3)]'
                }`}>
                  <div className="w-full h-full rounded-full overflow-hidden bg-zinc-950 border border-black/40">
                    <img 
                      src={profileEditPicture || googleUser.picture || undefined} 
                      alt="User Profile" 
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                      referrerPolicy="no-referrer"
                    />
                  </div>

                  {/* Golden Premium Crown Floating Badge */}
                  {isCurrentUserVip() && (
                    <div className="absolute -top-1.5 -right-1.5 bg-gradient-to-r from-amber-500 to-yellow-400 text-black text-[9px] font-black px-1.5 py-0.5 rounded-full shadow-md border border-amber-300 flex items-center gap-0.5 select-none animate-bounce">
                      <span>👑 VIP</span>
                    </div>
                  )}
                </div>
              </div>

              <div className="flex flex-col items-center justify-center gap-1">
                <p className={`text-sm sm:text-base font-black font-sans tracking-wide ${appTheme === 'light' ? 'text-zinc-850' : 'text-zinc-100'}`}>
                  {googleUser.name}
                </p>
                {googleUser.email && googleUser.email.includes('@') && googleUser.email !== googleUser.name && (
                  <p className={`text-[11px] sm:text-xs font-mono tracking-normal opacity-80 ${appTheme === 'light' ? 'text-zinc-500' : 'text-zinc-450'}`}>
                    {googleUser.email}
                  </p>
                )}
                {googleUser.chakraId && (
                  <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[9px] sm:text-[10px] font-bold font-mono tracking-widest bg-cyan-400/10 text-cyan-400 border border-cyan-400/20 mt-0.5">
                    ID: {googleUser.chakraId}
                  </span>
                )}

                {/* VIP Real-Time Live Countdown Card inside Profile */}
                {isCurrentUserVip() && (
                  <div className="mt-3.5 sm:mt-4 w-full max-w-sm flex flex-col items-center p-3.5 sm:p-4 rounded-2xl bg-gradient-to-br from-amber-500/15 via-yellow-500/10 to-amber-600/15 text-amber-300 border border-amber-500/30 shadow-xl backdrop-blur-xl relative overflow-hidden group">
                    <div className="absolute -top-10 -right-10 w-24 h-24 bg-amber-500/10 rounded-full blur-2xl group-hover:scale-125 transition-transform duration-700" />
                    
                    <div className="flex items-center gap-1.5 font-sans font-black text-[10px] sm:text-[11px] text-amber-400 uppercase tracking-widest relative z-10">
                      <Sparkles className="w-3.5 h-3.5 text-amber-300 animate-pulse" />
                      <span>សមាជិកភាព VIP សកម្ម</span>
                      <span className="text-sm">👑</span>
                    </div>

                    <div className="w-full mt-2 space-y-1.5 text-center relative z-10">
                      <div className="text-[10px] sm:text-[11px] font-mono font-bold text-amber-100 py-1.5 sm:py-2 px-3 rounded-xl bg-black/60 border border-amber-500/20 flex items-center justify-center gap-2 shadow-inner">
                        <span className="text-amber-400 font-sans font-extrabold text-[10px] sm:text-[11px]">⏳ រយៈពេលនៅសល់៖</span>
                        <span className="text-amber-300 font-extrabold tracking-wider text-xs sm:text-sm">
                          {formatCountdown(
                            subStatus.timeLeftSeconds > 0
                              ? subStatus.timeLeftSeconds
                              : subStatus.expiresAt
                                ? Math.max(0, Math.floor((new Date(subStatus.expiresAt).getTime() - Date.now()) / 1000))
                                : 0
                          )}
                        </span>
                      </div>

                      {subStatus.expiresAt && !isNaN(new Date(subStatus.expiresAt).getTime()) && (
                        <div className="text-[9px] sm:text-[10px] text-amber-300/80 font-mono">
                          📅 ផុតកំណត់នៅ៖ <span className="font-bold text-amber-200">{new Date(subStatus.expiresAt).toLocaleDateString('km-KH', { day: '2-digit', month: '2-digit', year: 'numeric' })}</span>
                        </div>
                      )}

                      <button
                        id="profile-extend-vip-modal-btn"
                        type="button"
                        onClick={() => {
                          setShowLogoutModal(false);
                          setIsExtendingVip(true);
                          setShowSubscriptionModal(true);
                        }}
                        className="mt-2 w-full px-3 py-1.5 rounded-xl bg-amber-500/20 hover:bg-amber-500/35 border border-amber-400/40 text-amber-200 font-bold text-[11px] font-sans transition-all active:scale-95 cursor-pointer"
                      >
                        ➕ ទិញបន្ថែមថ្ងៃ VIP (បូកថ្ងៃបន្ត)
                      </button>
                    </div>
                  </div>
                )}

                {!isCurrentUserVip() && (
                  <button
                    id="profile-open-vip-modal-btn"
                    type="button"
                    onClick={() => {
                      setShowLogoutModal(false);
                      setShowSubscriptionModal(true);
                    }}
                    className="mt-3 px-4 py-2 rounded-xl bg-gradient-to-r from-[#c19a49] via-amber-400 to-[#c19a49] text-black font-black text-xs font-sans shadow-lg hover:brightness-110 active:scale-95 transition-all cursor-pointer flex items-center gap-1.5"
                  >
                    <span>👑 ជាវសមាជិកភាព VIP ($1.99 / ៣០ថ្ងៃ)</span>
                  </button>
                )}
              </div>
            </div>

            {/* Sub-tabs inside the Profile Modal (Segmented Control style) */}
            <div className={`p-1 rounded-2xl flex gap-1 mb-5 sm:mb-6 border ${
              appTheme === 'light' 
                ? 'bg-zinc-100/85 border-zinc-200/60' 
                : 'bg-zinc-950/80 border-zinc-850/80'
            }`}>
              <button
                type="button"
                onClick={() => {
                  setProfileModalTab('info');
                  setProfileError('');
                  setProfileSuccess('');
                }}
                className={`flex-1 py-2 text-[11px] sm:text-xs font-black font-sans transition-all duration-300 rounded-xl cursor-pointer flex items-center justify-center gap-1.5 ${
                  profileModalTab === 'info'
                    ? appTheme === 'light'
                      ? 'bg-white text-zinc-900 shadow-md font-extrabold border border-zinc-200/50'
                      : 'bg-gradient-to-r from-cyan-550/20 to-blue-600/20 border border-cyan-500/30 text-cyan-400 font-extrabold shadow-lg shadow-cyan-950/20'
                    : appTheme === 'light'
                      ? 'text-zinc-500 hover:text-zinc-900 hover:bg-white/50'
                      : 'text-zinc-400 hover:text-zinc-200 hover:bg-zinc-900/30'
                }`}
              >
                <span>📝</span>
                <span className="truncate">កែប្រែប្រូហ្វាល់</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setProfileModalTab('password');
                  setProfileError('');
                  setProfileSuccess('');
                }}
                className={`flex-1 py-2 text-[11px] sm:text-xs font-black font-sans transition-all duration-300 rounded-xl cursor-pointer flex items-center justify-center gap-1.5 ${
                  profileModalTab === 'password'
                    ? appTheme === 'light'
                      ? 'bg-white text-zinc-900 shadow-md font-extrabold border border-zinc-200/50'
                      : 'bg-gradient-to-r from-cyan-550/20 to-blue-600/20 border border-cyan-500/30 text-cyan-400 font-extrabold shadow-lg shadow-cyan-950/20'
                    : appTheme === 'light'
                      ? 'text-zinc-500 hover:text-zinc-900 hover:bg-white/50'
                      : 'text-zinc-400 hover:text-zinc-200 hover:bg-zinc-900/30'
                }`}
              >
                <span>🔑</span>
                <span className="truncate">លេខសម្ងាត់</span>
              </button>
            </div>

            {/* Display success/error feedback inside modal */}
            {profileError && (
              <div className="mb-4 text-xs text-red-400 bg-red-950/30 border border-red-900/40 p-3 rounded-xl animate-pulse font-sans flex items-center gap-2">
                <span>⚠️</span> <span>{profileError}</span>
              </div>
            )}
            {profileSuccess && (
              <div className="mb-4 text-xs text-emerald-400 bg-emerald-950/30 border border-emerald-900/40 p-3 rounded-xl font-sans flex items-center gap-2 animate-fade-in">
                <span>✅</span> <span>{profileSuccess}</span>
              </div>
            )}

            {/* TAB CONTENT: Personal Info */}
            {profileModalTab === 'info' && (() => {
              // Calculate 3-day restriction
              const lastUpdated = googleUser?.pictureLastUpdatedAt ? new Date(googleUser.pictureLastUpdatedAt).getTime() : 0;
              const threeDaysMs = 3 * 24 * 60 * 60 * 1000;
              const now = Date.now();
              const elapsed = now - lastUpdated;
              const isPicChangeAllowed = !googleUser?.pictureLastUpdatedAt || elapsed >= threeDaysMs;
              
              let remainingTimeString = '';
              if (!isPicChangeAllowed) {
                const remainingMs = threeDaysMs - elapsed;
                const days = Math.floor(remainingMs / (24 * 60 * 60 * 1000));
                const hours = Math.floor((remainingMs % (24 * 60 * 60 * 1000)) / (60 * 60 * 1000));
                const mins = Math.floor((remainingMs % (60 * 60 * 1000)) / (60 * 1000));
                
                if (days > 0) remainingTimeString += `${days} ថ្ងៃ `;
                if (hours > 0) remainingTimeString += `${hours} ម៉ោង `;
                if (mins > 0) remainingTimeString += `${mins} នាទី`;
                if (!remainingTimeString) remainingTimeString = 'បន្តិចទៀត';
              }

              return (
                <form onSubmit={handleUpdateProfile} className="space-y-4.5 text-left">
                  {/* Current Avatar & Avatar selector presets */}
                  <div className="space-y-2">
                    <button
                      type="button"
                      onClick={() => setShowSampleAvatars(!showSampleAvatars)}
                      className={`w-full flex items-center justify-between text-[11px] font-bold py-2.5 px-3 rounded-xl border transition-all cursor-pointer ${
                        appTheme === 'light'
                          ? 'bg-zinc-100 hover:bg-zinc-200 border-zinc-200 text-zinc-700'
                          : 'bg-zinc-900/60 hover:bg-zinc-850 border-zinc-800 text-zinc-300'
                      }`}
                    >
                      <span className="flex items-center gap-1.5">
                        🎨 ជ្រើសរើសរូបថតប្រូហ្វាល់គំរូ (Select Sample Avatar)
                      </span>
                      <span className="text-[10px] opacity-75">
                        {showSampleAvatars ? '✕ បិទ' : '👁️ បង្ហាញ'}
                      </span>
                    </button>
                    
                    {showSampleAvatars && (
                      <div className={`grid grid-cols-6 gap-2 p-2.5 rounded-2xl border animate-fade-in ${
                        appTheme === 'light' ? 'bg-zinc-50 border-zinc-200' : 'bg-zinc-900/50 border-zinc-800/80'
                      }`}>
                        {[
                          'Felix', 'Aneka', 'Buster', 'Jack', 'Luna', 'Shadow'
                        ].map((seed) => {
                          const url = `https://api.dicebear.com/7.x/adventurer/svg?seed=${seed}`;
                          const isSelected = profileEditPicture === url;
                          return (
                            <button
                              key={seed}
                              type="button"
                              onClick={() => {
                                if (!isPicChangeAllowed) {
                                  setProfileError(`🔒 រូបភាពប្រូហ្វាល់មិនទាន់អាចប្ដូរបានទេ (អាចប្ដូរបានម្ដងទៀតក្នុងរយៈពេល៖ ${remainingTimeString} ទៀត)`);
                                  return;
                                }
                                setProfileEditPicture(url);
                              }}
                              className={`relative aspect-square rounded-xl overflow-hidden border-2 transition-all p-0.5 bg-zinc-950/20 hover:scale-105 active:scale-95 cursor-pointer ${
                                isSelected ? 'border-cyan-400 scale-105 shadow-md shadow-cyan-500/20' : 'border-transparent opacity-70 hover:opacity-100'
                              }`}
                              title={`រូបតំណាង៖ ${seed}`}
                            >
                              <img src={url || undefined} alt={seed} className="w-full h-full object-cover" referrerPolicy="no-referrer" />
                              {isSelected && (
                                <div className="absolute inset-0 bg-cyan-500/10 flex items-center justify-center">
                                  <span className="text-[9px] text-cyan-450 font-black bg-zinc-950/90 px-1 rounded-md">✓</span>
                                </div>
                              )}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {/* Display Name Input */}
                  <div className="space-y-2">
                    <label className={`block text-[11px] font-bold ${appTheme === 'light' ? 'text-zinc-600' : 'text-zinc-400'}`}>
                      ឈ្មោះគណនីថ្មីរបស់អ្នក (New Display Name)
                    </label>
                    <div className="grid grid-cols-2 gap-3">
                      <div className="space-y-1">
                        <span className={`block text-[10px] font-bold ${appTheme === 'light' ? 'text-zinc-500' : 'text-zinc-450'}`}>
                          នាមត្រកូល (Last Name)
                        </span>
                        <input
                          type="text"
                          required
                          placeholder="នាមត្រកូល"
                          value={profileEditLastName}
                          onChange={(e) => setProfileEditLastName(e.target.value)}
                          className={`w-full px-3.5 py-2.5 rounded-xl focus:outline-none focus:ring-1 focus:ring-cyan-500 font-sans text-xs sm:text-sm transition-all ${
                            appTheme === 'light'
                              ? 'bg-white/90 border border-zinc-300 text-zinc-900 placeholder-zinc-400 focus:bg-white focus:border-cyan-500 shadow-sm'
                              : 'bg-zinc-900 border border-zinc-800 text-white placeholder-zinc-650 focus:border-cyan-550'
                          }`}
                        />
                      </div>
                      <div className="space-y-1">
                        <span className={`block text-[10px] font-bold ${appTheme === 'light' ? 'text-zinc-500' : 'text-zinc-455'}`}>
                          នាមខ្លួន (First Name)
                        </span>
                        <input
                          type="text"
                          required
                          placeholder="នាមខ្លួន"
                          value={profileEditFirstName}
                          onChange={(e) => setProfileEditFirstName(e.target.value)}
                          className={`w-full px-3.5 py-2.5 rounded-xl focus:outline-none focus:ring-1 focus:ring-cyan-500 font-sans text-xs sm:text-sm transition-all ${
                            appTheme === 'light'
                              ? 'bg-zinc-50 border border-zinc-250 text-zinc-900 placeholder-zinc-400 focus:bg-white focus:border-cyan-500'
                              : 'bg-zinc-900 border border-zinc-800 text-white placeholder-zinc-650 focus:border-cyan-550'
                          }`}
                        />
                      </div>
                    </div>
                  </div>

                  {/* Phone Number Input */}
                  <div className="space-y-1.5">
                    <label className={`block text-[11px] font-bold ${appTheme === 'light' ? 'text-zinc-600' : 'text-zinc-400'}`}>
                      លេខទូរសព្ទ (Phone Number)
                    </label>
                    <input
                      type="tel"
                      placeholder="បញ្ចូលលេខទូរសព្ទរបស់អ្នក"
                      value={profileEditPhone}
                      onChange={(e) => setProfileEditPhone(e.target.value)}
                      className={`w-full px-3.5 py-2.5 rounded-xl focus:outline-none focus:ring-1 focus:ring-cyan-500 font-sans text-xs sm:text-sm font-mono transition-all ${
                        appTheme === 'light'
                          ? 'bg-zinc-50 border border-zinc-250 text-zinc-900 placeholder-zinc-400 focus:bg-white focus:border-cyan-500'
                          : 'bg-zinc-900 border border-zinc-800 text-white placeholder-zinc-650 focus:border-cyan-550'
                      }`}
                    />
                  </div>

                  <button
                    type="submit"
                    className="w-full py-3 bg-gradient-to-r from-cyan-500 to-blue-600 hover:from-cyan-400 hover:to-blue-500 text-black font-extrabold rounded-xl shadow-lg transition-all text-xs font-sans cursor-pointer active:scale-[0.98] mt-1"
                  >
                    រក្សាទុកការផ្លាស់ប្ដូរប្រូហ្វាល់ ➔
                  </button>
                </form>
              );
            })()}

            {/* TAB CONTENT: Change Password */}
            {profileModalTab === 'password' && (
              <form onSubmit={handleUpdatePassword} className="space-y-4.5 text-left">
                {/* New Password */}
                <div className="space-y-1.5">
                  <label className={`block text-[11px] font-bold ${appTheme === 'light' ? 'text-zinc-600' : 'text-zinc-400'}`}>
                    លេខសម្ងាត់ថ្មី (New Password)
                  </label>
                  <input
                    type="password"
                    required
                    placeholder="លេខកូដសម្ងាត់ថ្មី"
                    value={profileNewPassword}
                    onChange={(e) => setProfileNewPassword(e.target.value)}
                    className={`w-full px-3.5 py-2.5 rounded-xl focus:outline-none focus:ring-1 focus:ring-cyan-500 font-sans text-xs sm:text-sm transition-all ${
                      appTheme === 'light'
                        ? 'bg-zinc-50 border border-zinc-250 text-zinc-900 placeholder-zinc-400 focus:bg-white focus:border-cyan-500'
                        : 'bg-zinc-900 border border-zinc-800 text-white placeholder-zinc-650 focus:border-cyan-550'
                    }`}
                  />
                </div>

                {/* Confirm New Password */}
                <div className="space-y-1.5">
                  <label className={`block text-[11px] font-bold ${appTheme === 'light' ? 'text-zinc-600' : 'text-zinc-400'}`}>
                    បញ្ជាក់លេខសម្ងាត់ថ្មី (Confirm New Password)
                  </label>
                  <input
                    type="password"
                    required
                    placeholder="បញ្ចូលលេខសម្ងាត់ថ្មីម្តងទៀត"
                    value={profileConfirmNewPassword}
                    onChange={(e) => setProfileConfirmNewPassword(e.target.value)}
                    className={`w-full px-3.5 py-2.5 rounded-xl focus:outline-none focus:ring-1 focus:ring-cyan-500 font-sans text-xs sm:text-sm transition-all ${
                      appTheme === 'light'
                        ? 'bg-zinc-50 border border-zinc-250 text-zinc-900 placeholder-zinc-400 focus:bg-white focus:border-cyan-500'
                        : 'bg-zinc-900 border border-zinc-800 text-white placeholder-zinc-650 focus:border-cyan-550'
                    }`}
                  />
                </div>

                <button
                  type="submit"
                  className="w-full py-3 bg-gradient-to-r from-emerald-500 to-teal-600 hover:from-emerald-400 hover:to-teal-500 text-black font-extrabold rounded-xl shadow-lg transition-all text-xs font-sans cursor-pointer active:scale-[0.98] mt-1"
                >
                  ផ្លាស់ប្ដូរលេខសម្ងាត់ថ្មី ➔
                </button>
              </form>
            )}

            {/* Self-contained Logout option with mobile-optimized touch target */}
            <div className="mt-6 pt-4.5 border-t border-zinc-500/15 flex justify-center w-full">
              <button
                id="logout-modal-submit"
                onClick={() => {
                  handleLogout();
                  setShowLogoutModal(false);
                }}
                className="w-full py-2.5 px-4 bg-red-500/10 hover:bg-red-650 hover:text-white border border-red-500/20 hover:border-transparent text-red-400 rounded-xl transition-all text-xs font-bold font-sans cursor-pointer flex items-center justify-center gap-2 active:scale-95 shadow-sm min-h-[44px]"
                title="ចាកចេញពីគណនី (Logout)"
              >
                <LogOut className="w-4 h-4" />
                <span>ចាកចេញពីគណនី (Log Out)</span>
              </button>
            </div>

          </div>
        </div>
      )}

      {/* --- MODAL: Privacy Policy Modal --- */}
      {showPrivacyModal && (
        <div 
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setShowPrivacyModal(false);
            }
          }}
          className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-black/85 backdrop-blur-md overflow-y-auto animate-fade-in cursor-pointer"
        >
          <div 
            onClick={(e) => e.stopPropagation()}
            className={`w-full max-w-[500px] rounded-[28px] shadow-2xl p-6 relative transition-all duration-200 max-h-[85vh] overflow-y-auto cursor-default ${
              appTheme === 'light'
                ? 'bg-white border border-zinc-200 text-zinc-900 shadow-xl'
                : 'bg-zinc-950 text-white border border-[#c19a49]/30 shadow-2xl shadow-black'
            }`}>
            <button
              onClick={() => setShowPrivacyModal(false)}
              className={`absolute top-4 right-4 text-sm w-8 h-8 flex items-center justify-center rounded-full transition-all active:scale-95 cursor-pointer z-30 ${
                appTheme === 'light'
                  ? 'bg-zinc-100 border border-zinc-200 text-zinc-650 hover:text-zinc-900'
                  : 'bg-zinc-900 border border-zinc-800 text-zinc-400 hover:text-white'
              }`}
            >
              ✕
            </button>

            <div className="flex items-center gap-3 mb-4 pb-3 border-b border-zinc-800">
              <div className="w-10 h-10 flex items-center justify-center">
                <ImperialLogo className="w-full h-full" />
              </div>
              <div>
                <h3 className="text-base font-black text-[#c19a49] font-sans">
                  គោលការណ៍ឯកជនភាព (Privacy Policy)
                </h3>
                <p className={`text-[11px] ${appTheme === 'light' ? 'text-zinc-500' : 'text-zinc-400'}`}>
                  ចក្រភព (Chakrapub)
                </p>
              </div>
            </div>

            <div className={`space-y-3.5 text-xs font-sans leading-relaxed ${appTheme === 'light' ? 'text-zinc-700' : 'text-zinc-300'}`}>
              <p>
                សូមស្វាគមន៍មកកាន់ប្រព័ន្ធកម្សាន្ត <strong>ចក្រភព (Chakrapub)</strong>។ យើងខ្ញុំប្តេជ្ញាចិត្តយ៉ាងមុតមាំក្នុងការការពារឯកជនភាព និងសុវត្ថិភាពទិន្នន័យផ្ទាល់ខ្លួនរបស់សមាជិកគ្រប់រូប។
              </p>

              <div className="space-y-1.5">
                <h4 className="font-bold text-[#c19a49] text-xs">១. ការប្រមូល និងប្រើប្រាស់ទិន្នន័យ</h4>
                <p className="text-[11px]">
                  យើងខ្ញុំប្រមូលព័ត៌មានដូចជា៖ លេខទូរសព្ទ, ឈ្មោះគណនី, និងប្រវត្តិទស្សនា ក្នុងគោលបំណងផ្តល់ជូនបទពិសោធន៍ទស្សនាភាពយន្តរលូន និងផ្ទៀងផ្ទាត់សមាជិកភាព VIP តែប៉ុណ្ណោះ។
                </p>
              </div>

              <div className="space-y-1.5">
                <h4 className="font-bold text-[#c19a49] text-xs">២. ការរក្សាការសម្ងាត់</h4>
                <p className="text-[11px]">
                  ព័ត៌មានផ្ទាល់ខ្លួនរបស់អ្នកត្រូវបានការពារដោយប្រព័ន្ធកូដនីយកម្មសុវត្ថិភាពខ្ពស់។ ចក្រភព មិនលក់ ដោះដូរ ឬចែករំលែកទិន្នន័យរបស់អ្នកទៅកាន់ភាគីទីបីដោយគ្មានការអនុញ្ញាតឡើយ។
                </p>
              </div>

              <div className="space-y-1.5">
                <h4 className="font-bold text-[#c19a49] text-xs">៣. សិទ្ធិគ្រប់គ្រងគណនី</h4>
                <p className="text-[11px]">
                  សមាជិកអាចផ្លាស់ប្តូរលេខសម្ងាត់ ឬកែប្រែព័ត៌មានប្រូហ្វាល់ផ្ទាល់ខ្លួនបានគ្រប់ពេលវេលា តាមរយៈផ្ទាំងគ្រប់គ្រងគណនី។
                </p>
              </div>
            </div>

            <button
              onClick={() => setShowPrivacyModal(false)}
              className="w-full mt-6 py-2.5 bg-[#c19a49] hover:bg-[#b08a3f] text-white font-extrabold rounded-xl shadow-md transition-all text-xs font-sans cursor-pointer"
            >
              យល់ព្រម និងបិទ ➔
            </button>
          </div>
        </div>
      )}

      {/* --- MODAL: Terms of Service Modal --- */}
      {showTermsModal && (
        <div 
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setShowTermsModal(false);
            }
          }}
          className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-black/85 backdrop-blur-md overflow-y-auto animate-fade-in cursor-pointer"
        >
          <div 
            onClick={(e) => e.stopPropagation()}
            className={`w-full max-w-[500px] rounded-[28px] shadow-2xl p-6 relative transition-all duration-200 max-h-[85vh] overflow-y-auto cursor-default ${
              appTheme === 'light'
                ? 'bg-white border border-zinc-200 text-zinc-900 shadow-xl'
                : 'bg-zinc-950 text-white border border-[#c19a49]/30 shadow-2xl shadow-black'
            }`}>
            <button
              onClick={() => setShowTermsModal(false)}
              className={`absolute top-4 right-4 text-sm w-8 h-8 flex items-center justify-center rounded-full transition-all active:scale-95 cursor-pointer z-30 ${
                appTheme === 'light'
                  ? 'bg-zinc-100 border border-zinc-200 text-zinc-650 hover:text-zinc-900'
                  : 'bg-zinc-900 border border-zinc-800 text-zinc-400 hover:text-white'
              }`}
            >
              ✕
            </button>

            <div className="flex items-center gap-3 mb-4 pb-3 border-b border-zinc-800">
              <div className="w-10 h-10 flex items-center justify-center">
                <ImperialLogo className="w-full h-full" />
              </div>
              <div>
                <h3 className="text-base font-black text-[#c19a49] font-sans">
                  លក្ខខណ្ឌប្រើប្រាស់ (Terms of Service)
                </h3>
                <p className={`text-[11px] ${appTheme === 'light' ? 'text-zinc-500' : 'text-zinc-400'}`}>
                  ចក្រភព (Chakrapub)
                </p>
              </div>
            </div>

            <div className={`space-y-3.5 text-xs font-sans leading-relaxed ${appTheme === 'light' ? 'text-zinc-700' : 'text-zinc-300'}`}>
              <p>
                សូមអានលក្ខខណ្ឌនៃការប្រើប្រាស់ប្រព័ន្ធ <strong>ចក្រភព (Chakrapub)</strong> ខាងក្រោម មុននឹងបន្តប្រើប្រាស់សេវាកម្ម៖
              </p>

              <div className="space-y-1.5">
                <h4 className="font-bold text-[#c19a49] text-xs">១. គោលការណ៍ប្រើប្រាស់គណនី</h4>
                <p className="text-[11px]">
                  គណនីសមាជិកនីមួយៗគឺសម្រាប់តែការទស្សនាផ្ទាល់ខ្លួន។ សមាជិកត្រូវទទួលខុសត្រូវលើការរក្សាការសម្ងាត់នៃលេខកូដសម្ងាត់គណនីរបស់ខ្លួន។
                </p>
              </div>

              <div className="space-y-1.5">
                <h4 className="font-bold text-[#c19a49] text-xs">២. សមាជិកភាព VIP និងការទូទាត់</h4>
                <p className="text-[11px]">
                  សមាជិកភាព VIP ផ្តល់សិទ្ធិទស្សនាវីដេអូកម្រិតច្បាស់ HD និងគ្មានការរំខាន។ ប្រតិបត្តិការទូទាត់ត្រូវបានផ្ទៀងផ្ទាត់ដោយស្វ័យប្រវត្តិ និងសុវត្ថិភាព។
                </p>
              </div>

              <div className="space-y-1.5">
                <h4 className="font-bold text-[#c19a49] text-xs">៣. កម្មសិទ្ធិបញ្ញា និងការរក្សាសិទ្ធិ</h4>
                <p className="text-[11px]">
                  មាតិកា និងសេវាកម្មទាំងអស់នៅលើគេហទំព័រ ចក្រភព ត្រូវបានរក្សាសិទ្ធិ។ រាល់ការចម្លង ថតចម្លង ឬចែកចាយបន្តដោយគ្មានការអនុញ្ញាត ត្រូវបានហាមឃាត់យ៉ាងម៉ឺងម៉ាត់។
                </p>
              </div>
            </div>

            <button
              onClick={() => setShowTermsModal(false)}
              className="w-full mt-6 py-2.5 bg-[#c19a49] hover:bg-[#b08a3f] text-white font-extrabold rounded-xl shadow-md transition-all text-xs font-sans cursor-pointer"
            >
              យល់ព្រម និងបិទ ➔
            </button>
          </div>
        </div>
      )}

      {/* --- MODAL: Dedicated Saved Videos & Watch History Modal (ផ្ទាំងបិទបើកវីដេអូផ្ទាល់ខ្លួន) --- */}
      <SavedAndHistoryModal
        isOpen={showSavedAndHistoryModal}
        onClose={() => setShowSavedAndHistoryModal(false)}
        initialTab={savedAndHistoryModalTab}
        bookmarks={bookmarks}
        watchHistory={watchHistory}
        onPlay={(seriesId, episodeNumber, initialTime) => {
          playFromHistoryOrBookmark(seriesId, episodeNumber, initialTime);
        }}
        onRemoveBookmark={handleRemoveBookmark}
        onClearBookmarks={handleClearBookmarks}
        onRemoveHistory={handleRemoveHistory}
        onClearHistory={handleClearHistory}
        appTheme={appTheme}
        userId={userId}
      />

      {/* --- MODAL: Admin Server & Video Upload Modal --- */}
      <AdminModal
        isOpen={showAdminModal}
        onClose={() => setShowAdminModal(false)}
        seriesList={seriesList}
        onRefreshSeries={loadSeriesData}
        appTheme={appTheme}
      />

    </div>
  );
}
