import React, { useState, useRef, useEffect } from 'react';
import { Play, Film, Eye } from 'lucide-react';
import { Series } from '../types';
import { getAbsoluteUrl } from '../interceptor';
import { getCachedOrInitialImageSrc, getNextFallbackImageSrc, isImageAlreadyLoaded, markImageAsLoaded, prewarmImage } from '../utils/imageCache';
import { toKhmerNum, getSeriesTotalViews, formatViewCount, formatSeasonLabel, formatSeriesEpisodeBadge, isSeriesFreeAll, extractEpisodeRangeText } from '../utils';

interface SeriesCardProps {
  series: Series;
  appTheme: 'light' | 'dark' | 'cosmic';
  onClick: () => void;
  index?: number;
  shelfIndex?: number;
  isGrid?: boolean;
  hotRank?: number;
}

// Single shared passive scroll/resize listener pool so 150+ cards never attach 150 separate scroll listeners or timers
const viewportCheckListeners = new Set<() => void>();
let viewportCheckScheduled = false;
let sharedListenersBound = false;

export function triggerSharedViewportCheck() {
  if (viewportCheckScheduled) return;
  viewportCheckScheduled = true;
  const run = () => {
    viewportCheckScheduled = false;
    viewportCheckListeners.forEach((cb) => {
      try { cb(); } catch (_) {}
    });
  };
  if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
    window.requestAnimationFrame(run);
  } else {
    setTimeout(run, 80);
  }
}

function subscribeViewportCheck(cb: () => void): () => void {
  if (typeof window !== 'undefined' && !sharedListenersBound) {
    sharedListenersBound = true;
    window.addEventListener('scroll', triggerSharedViewportCheck, { passive: true, capture: true });
    window.addEventListener('resize', triggerSharedViewportCheck, { passive: true });
  }
  viewportCheckListeners.add(cb);
  return () => {
    viewportCheckListeners.delete(cb);
  };
}

export const SeriesCard: React.FC<SeriesCardProps> = React.memo(({ series, appTheme, onClick, index = 0, shelfIndex = 0, isGrid = false, hotRank }) => {
  const cardRef = useRef<HTMLDivElement>(null);
  const [tilt, setTilt] = useState({ rotateX: 0, rotateY: 0, glintX: 50, glintY: 50 });
  const [isHovered, setIsHovered] = useState(false);
  const [isTouchDevice, setIsTouchDevice] = useState(false);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      setIsTouchDevice('ontouchstart' in window || navigator.maxTouchPoints > 0);
    }
  }, []);

  const imgRef = useRef<HTMLImageElement>(null);
  const rawCover = (series.coverUrl || '').trim();
  const prevRawCoverRef = useRef<string>(rawCover);
  const initialImgSrc = getCachedOrInitialImageSrc(rawCover);
  const initialAlreadyLoaded = isImageAlreadyLoaded(initialImgSrc);

  const [hasError, setHasError] = useState(!rawCover);
  const [isLoaded, setIsLoaded] = useState(initialAlreadyLoaded);
  const isPriorityCard =
    shelfIndex === 99
      ? index < 6
      : isGrid
        ? index < 12
        : shelfIndex < 3 && index < 5;
  const [shouldLoad, setShouldLoad] = useState(isPriorityCard || initialAlreadyLoaded);

  const [imgSrc, setImgSrc] = useState(initialImgSrc);
  const [retryCount, setRetryCount] = useState(0);

  // Load posters immediately when near viewport AND guarantee staggered wave loading (so iOS Safari horizontal shelves never miss a card)
  useEffect(() => {
    if (shouldLoad) return;

    const checkIfNearViewport = () => {
      const el = cardRef.current;
      if (!el || typeof window === 'undefined') return false;
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) return false;
      const vw = window.innerWidth || 390;
      const vh = window.innerHeight || 844;
      const inVert = rect.top <= vh + 420 && rect.bottom >= -320;
      const inHoriz = rect.left <= vw + 320 && rect.right >= -240;
      if (inVert && inHoriz) {
        setShouldLoad(true);
        return true;
      }
      return false;
    };

    if (checkIfNearViewport()) return;

    let observer: IntersectionObserver | null = null;
    if (cardRef.current && typeof IntersectionObserver !== 'undefined') {
      observer = new IntersectionObserver(
        (entries) => {
          if (entries.some((e) => e.isIntersecting)) {
            setShouldLoad(true);
            observer?.disconnect();
          }
        },
        { rootMargin: '420px 320px', threshold: 0.01 }
      );
      observer.observe(cardRef.current);
    }

    const unsubscribe = subscribeViewportCheck(() => {
      if (checkIfNearViewport()) {
        observer?.disconnect();
        unsubscribe();
      }
    });

    // Staggered wave guarantee: even if iOS Safari skips IntersectionObserver inside overflow-x shelves, every card loads smoothly in waves
    const waveDelayMs = Math.min(2200, 140 + (Math.min(shelfIndex, 10) * 140) + (Math.min(index, 12) * 75));
    const waveTimer = window.setTimeout(() => {
      setShouldLoad(true);
    }, waveDelayMs);

    return () => {
      window.clearTimeout(waveTimer);
      observer?.disconnect();
      unsubscribe();
    };
  }, [shouldLoad, shelfIndex, index]);

  // Reset image state ONLY if series.coverUrl actually changed
  useEffect(() => {
    if (prevRawCoverRef.current === rawCover) return;
    prevRawCoverRef.current = rawCover;
    if (!rawCover) {
      setHasError(true);
      setIsLoaded(false);
      setImgSrc('');
      setRetryCount(0);
      return;
    }
    const nextInitial = getCachedOrInitialImageSrc(rawCover);
    const cachedReady = isImageAlreadyLoaded(nextInitial);
    setHasError(false);
    setIsLoaded(cachedReady);
    if (cachedReady) setShouldLoad(true);
    setImgSrc(nextInitial);
    setRetryCount(0);
  }, [rawCover]);

  const handleImageError = () => {
    if (!rawCover) {
      setHasError(true);
      return;
    }
    const { nextSrc, nextAttempt } = getNextFallbackImageSrc(rawCover, imgSrc, retryCount);
    if (nextSrc) {
      setRetryCount(nextAttempt);
      setImgSrc(nextSrc);
      return;
    }
    setHasError(true);
  };

  // Detect already-cached images immediately & recover stalled mobile WebKit/Facebook connections within ~4.5s
  useEffect(() => {
    if (!shouldLoad || hasError || isLoaded || !imgSrc) return;
    if (isImageAlreadyLoaded(imgSrc)) {
      setIsLoaded(true);
      return;
    }
    const imgEl = imgRef.current;
    if (imgEl && imgEl.complete && imgEl.naturalWidth > 0) {
      markImageAsLoaded(rawCover, imgSrc);
      setIsLoaded(true);
      return;
    }
    // If an image takes >8s on Stage 0, automatically switch to the next fallback stage
    const stallMs = 8000 + Math.floor(Math.random() * 1500);
    const timer = window.setTimeout(() => {
      const currentImg = imgRef.current;
      if (!currentImg || !currentImg.complete || currentImg.naturalWidth === 0) {
        handleImageError();
      } else {
        markImageAsLoaded(rawCover, imgSrc);
        setIsLoaded(true);
      }
    }, stallMs);
    return () => window.clearTimeout(timer);
  }, [shouldLoad, imgSrc, retryCount, hasError, isLoaded, rawCover]);

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (isTouchDevice || !cardRef.current) return;
    const card = cardRef.current;
    const rect = card.getBoundingClientRect();
    const width = rect.width;
    const height = rect.height;
    
    // Relative position inside element (0 to width/height)
    const mouseX = e.clientX - rect.left;
    const mouseY = e.clientY - rect.top;
    
    // Convert to range -0.5 to 0.5
    const xPct = (mouseX / width) - 0.5;
    const yPct = (mouseY / height) - 0.5;
    
    // Rotate amount (up to 22 degrees tilt)
    const rotateX = -yPct * 22; 
    const rotateY = xPct * 22;
    
    // Glint overlay percentage position
    const glintX = (mouseX / width) * 100;
    const glintY = (mouseY / height) * 100;
    
    setTilt({ rotateX, rotateY, glintX, glintY });
  };

  const handleMouseEnter = () => {
    if (!isTouchDevice) setIsHovered(true);
  };

  const handleMouseLeave = () => {
    if (!isTouchDevice) {
      setIsHovered(false);
      setTilt({ rotateX: 0, rotateY: 0, glintX: 50, glintY: 50 });
    }
  };

  // Determine dynamic borders and shadows based on theme
  const getThemeStyles = () => {
    if (appTheme === 'cosmic') {
      return {
        cardBg: 'bg-zinc-950/50 backdrop-blur-md border border-purple-500/30 text-zinc-100',
        hoverShadow: isHovered ? 'shadow-[0_20px_40px_rgba(168,85,247,0.25)]' : 'shadow-md',
        glintColor: 'rgba(168, 85, 247, 0.4)',
        glowBorder: 'group-hover:border-purple-400/60'
      };
    } else if (appTheme === 'dark') {
      return {
        cardBg: 'bg-[#121216]/95 border border-cyan-500/20 text-zinc-100',
        hoverShadow: isHovered ? 'shadow-[0_20px_40px_rgba(6,182,212,0.25)]' : 'shadow-md',
        glintColor: 'rgba(6, 182, 212, 0.35)',
        glowBorder: 'group-hover:border-cyan-400/60'
      };
    } else {
      // Clean light theme card background with crisp borders and shadows
      return {
        cardBg: 'bg-white border border-zinc-200/90 text-zinc-900 shadow-sm',
        hoverShadow: isHovered ? 'shadow-[0_12px_28px_rgba(0,0,0,0.12)]' : 'shadow-xs',
        glintColor: 'rgba(255, 255, 255, 0.7)',
        glowBorder: 'group-hover:border-amber-400/80'
      };
    }
  };

  const theme = getThemeStyles();

  const isEven = index % 2 === 0;
  const animationClass = isTouchDevice ? '' : (isEven ? 'animate-cover-wave-up' : 'animate-cover-wave-down');
  const isHot = shelfIndex === 99;
  const totalViews = getSeriesTotalViews(series);
  const active3D = isHovered && !isTouchDevice;

  return (
    <div 
      className={`${isGrid ? 'w-full min-w-0' : isHot ? 'shrink-0 w-[128px] xs:w-[136px] sm:w-[170px] md:w-[185px] lg:w-[200px]' : 'shrink-0 w-[120px] xs:w-[126px] sm:w-[152px] md:w-[168px] lg:w-[184px]'} ${animationClass}`}
    >
      <div
        ref={cardRef}
        onClick={() => {
          prewarmImage(rawCover);
          onClick();
        }}
        onMouseMove={isTouchDevice ? undefined : handleMouseMove}
        onMouseEnter={isTouchDevice ? undefined : handleMouseEnter}
        onMouseLeave={isTouchDevice ? undefined : handleMouseLeave}
        className={`group cursor-pointer rounded-none overflow-hidden transition-shadow duration-300 select-none relative w-full ${theme.cardBg} ${theme.hoverShadow} ${theme.glowBorder}`}
        style={active3D ? {
          perspective: '1000px',
          transformStyle: 'preserve-3d',
          transform: `perspective(1000px) rotateX(${tilt.rotateX}deg) rotateY(${tilt.rotateY}deg) scale3d(1.04, 1.04, 1.04)`,
          transition: 'transform 0.1s cubic-bezier(0.25, 1, 0.5, 1), box-shadow 0.3s'
        } : undefined}
      >
        {/* Dynamic Glossy Refraction Glint Layer */}
        {active3D && (
          <div 
            className="absolute inset-0 pointer-events-none z-30 mix-blend-overlay opacity-80 rounded-none transition-opacity duration-300"
            style={{
              background: `radial-gradient(circle 140px at ${tilt.glintX}% ${tilt.glintY}%, ${theme.glintColor} 0%, rgba(255,255,255,0) 80%)`
            }}
          />
        )}

        {/* Poster Image frame */}
        <div 
          className="relative aspect-[3/4] overflow-hidden bg-zinc-900 rounded-none"
          style={active3D ? {
            transform: 'translateZ(15px)',
            transition: 'transform 0.3s cubic-bezier(0.25, 1, 0.5, 1)',
            transformStyle: 'preserve-3d'
          } : undefined}
        >
          {/* Poster Fallback & Progressive Backdrop (Never renders an empty dark gray square while loading or on error) */}
          {(!isLoaded || hasError || !imgSrc) && (
            <div className="absolute inset-0 bg-gradient-to-br from-zinc-900 via-zinc-950 to-cyan-950/40 flex flex-col items-center justify-center p-2.5 sm:p-3.5 text-center border border-zinc-800/80">
              <div className="w-8 h-8 sm:w-11 sm:h-11 rounded-full bg-cyan-500/10 border border-cyan-500/30 flex items-center justify-center mb-1.5 sm:mb-2 text-cyan-400">
                <Film className="w-4 h-4 sm:w-5 sm:h-5" />
              </div>
              <span className="text-[11px] sm:text-sm font-extrabold text-zinc-200 line-clamp-2 leading-snug font-sans">
                {series.title || 'រឿងថ្មី'}
              </span>
              <span className="text-[10px] sm:text-xs text-cyan-400 mt-1 font-mono">
                {series.category || 'ចក្រភព'}
              </span>
            </div>
          )}

          {!hasError && imgSrc && shouldLoad && (
            <img
              ref={imgRef}
              src={imgSrc}
              alt={series.title || 'រឿងថ្មី'}
              onLoad={(e) => {
                markImageAsLoaded(rawCover, e.currentTarget.currentSrc || imgSrc);
                setIsLoaded(true);
              }}
              onError={handleImageError}
              className="relative z-[1] w-full h-full object-cover group-hover:scale-105 transition-transform duration-300 ease-out"
              loading="eager"
              decoding="async"
              referrerPolicy="no-referrer"
            />
          )}

          {/* Top Left Optional Quality Label - 3D Pop Out */}
          {(() => {
            const isHidden = series.hideQualityBadge === true || String(series.hideQualityBadge).toLowerCase() === 'true';
            if (isHidden) return null;
            if (!series.quality || !series.quality.trim() || series.quality.toLowerCase() === 'none' || series.quality.toLowerCase() === 'គ្មាន') return null;

            const qVal = series.quality.trim();
            const norm = qVal.toLowerCase();

            return (
              <div 
                className="absolute top-1 sm:top-2 left-1 sm:left-2 z-10"
                style={active3D ? {
                  transform: 'translateZ(25px)',
                  transition: 'transform 0.3s'
                } : undefined}
              >
                {(() => {
                  let badgeText = qVal.toUpperCase();
                  let badgeBg = 'bg-cyan-400 text-black border-cyan-300';
                  
                  if (norm.includes('4k')) {
                    badgeBg = 'bg-gradient-to-r from-amber-400 via-yellow-400 to-orange-400 text-black border-yellow-200';
                  } else if (norm.includes('2k')) {
                    badgeBg = 'bg-gradient-to-r from-purple-400 to-pink-400 text-black border-purple-300';
                  } else if (norm.includes('1080')) {
                    badgeBg = 'bg-gradient-to-r from-cyan-500 to-blue-600 text-white border-cyan-300 shadow-sm';
                    badgeText = '1080P';
                  } else if (norm.includes('720')) {
                    badgeBg = 'bg-blue-500 text-white border-blue-400';
                    badgeText = '720P';
                  } else if (norm.includes('480')) {
                    badgeBg = 'bg-zinc-700 text-zinc-100 border-zinc-600';
                    badgeText = '480P';
                  }

                  return (
                    <span className={`px-1 sm:px-1.5 py-[2px] sm:py-0.5 rounded text-[9px] sm:text-[11px] font-black uppercase tracking-wider border shadow-md leading-none ${badgeBg}`}>
                      {badgeText}
                    </span>
                  );
                })()}
              </div>
            );
          })()}

          {/* Top Right VIP / FREE Badge or Hot Rank Ribbon */}
          {(typeof hotRank === 'number' && hotRank >= 1 && hotRank <= 10) ? (
            <div
              className="absolute top-1 sm:top-2 right-1 sm:right-2 z-20 flex flex-col items-end gap-1"
              style={active3D ? {
                transform: 'translateZ(28px)',
                transition: 'transform 0.3s'
              } : undefined}
            >
              <span className={`px-1.5 sm:px-2 py-0.5 rounded text-[9px] sm:text-[11px] font-black uppercase tracking-wider border shadow-lg leading-none ${
                hotRank === 1
                  ? 'bg-gradient-to-r from-amber-300 via-yellow-400 to-amber-500 text-black border-yellow-100 shadow-amber-500/40'
                  : hotRank === 2
                    ? 'bg-gradient-to-r from-slate-200 via-zinc-300 to-slate-400 text-black border-white shadow-slate-400/30'
                    : hotRank === 3
                      ? 'bg-gradient-to-r from-amber-600 via-orange-500 to-amber-700 text-white border-amber-300/60 shadow-orange-500/30'
                      : 'bg-gradient-to-r from-red-600 to-rose-500 text-white border-rose-300/40 shadow-red-600/30'
              }`}>
                {hotRank === 1 ? '👑 TOP 1' : hotRank === 2 ? '🥈 TOP 2' : hotRank === 3 ? '🥉 TOP 3' : `🔥 #${hotRank}`}
              </span>
              {isSeriesFreeAll(series) ? (
                <span className="px-1 sm:px-1.5 py-[2px] sm:py-0.5 rounded bg-gradient-to-r from-emerald-500 to-green-500 text-black text-[8.5px] sm:text-[10px] font-black uppercase tracking-wider border border-emerald-300 shadow-md leading-none">
                  FREE
                </span>
              ) : (
                <span className="px-1 sm:px-1.5 py-[2px] sm:py-0.5 rounded bg-gradient-to-r from-amber-400 via-yellow-400 to-amber-500 text-zinc-950 text-[8.5px] sm:text-[10px] font-black uppercase tracking-wider border border-amber-200 shadow-md shadow-amber-500/30 leading-none">
                  👑 VIP
                </span>
              )}
            </div>
          ) : isSeriesFreeAll(series) ? (
            <div 
              className="absolute top-1 sm:top-2 right-1 sm:right-2 z-10"
              style={active3D ? {
                transform: 'translateZ(25px)',
                transition: 'transform 0.3s'
              } : undefined}
            >
              <span className="px-1 sm:px-1.5 py-[2px] sm:py-0.5 rounded bg-gradient-to-r from-emerald-500 to-green-500 text-black text-[9px] sm:text-[11px] font-black uppercase tracking-wider border border-emerald-300 shadow-md leading-none">
                FREE
              </span>
            </div>
          ) : (
            <div 
              className="absolute top-1 sm:top-2 right-1 sm:right-2 z-10"
              style={active3D ? {
                transform: 'translateZ(25px)',
                transition: 'transform 0.3s'
              } : undefined}
            >
              <span className="px-1 sm:px-1.5 py-[2px] sm:py-0.5 rounded bg-gradient-to-r from-amber-400 via-yellow-400 to-amber-500 text-zinc-950 text-[9px] sm:text-[11px] font-black uppercase tracking-wider border border-amber-200 shadow-md shadow-amber-500/30 leading-none">
                👑 VIP
              </span>
            </div>
          )}

          {/* Unified Bottom Badges Bar (Season & Ended on Left, Episode on Right - Never Overlaps on Mobile) */}
          {(() => {
            const seasonText = formatSeasonLabel(series);
            const eps = Array.isArray(series.episodes) ? series.episodes : [];
            const singleRange = eps.length === 1 ? extractEpisodeRangeText(eps[0]?.episodeRange || eps[0]?.title) : '';
            const showEpBadge = eps.length > 1 || Boolean(singleRange);
            const epBadgeText = showEpBadge ? formatSeriesEpisodeBadge(series) : '';
            if (!seasonText && !series.isEnded && !epBadgeText) return null;

            return (
              <div 
                className="absolute bottom-1 sm:bottom-2 inset-x-1 sm:inset-x-2 z-10 flex flex-wrap items-end justify-between gap-1 pointer-events-none"
                style={active3D ? {
                  transform: 'translateZ(25px)',
                  transition: 'transform 0.3s'
                } : undefined}
              >
                {(Boolean(seasonText) || Boolean(series.isEnded)) && (
                  <div className="flex items-center gap-0.5 sm:gap-1 flex-wrap max-w-full">
                    {Boolean(seasonText) && (
                      <span className="px-1 sm:px-1.5 py-[2px] sm:py-0.5 rounded bg-blue-600/95 text-white text-[8.5px] xs:text-[9px] sm:text-[11px] font-black uppercase tracking-tight sm:tracking-wide shadow-md border border-blue-400/30 backdrop-blur-sm font-sans leading-none whitespace-nowrap">
                        {seasonText}
                      </span>
                    )}
                    {Boolean(series.isEnded) && (
                      <span className="px-1 sm:px-1.5 py-[2px] sm:py-0.5 rounded bg-zinc-900/95 text-amber-300 text-[8.5px] xs:text-[9px] sm:text-[11px] font-black uppercase tracking-tight sm:tracking-wide shadow-md border border-amber-500/30 backdrop-blur-sm font-sans leading-none whitespace-nowrap">
                        ចប់
                      </span>
                    )}
                  </div>
                )}

                {Boolean(epBadgeText) && (
                  <span className="ml-auto px-1 sm:px-2 py-[2px] sm:py-0.5 rounded bg-black/90 backdrop-blur-xs text-white text-[8.5px] xs:text-[9px] sm:text-[11px] font-extrabold tracking-tight shadow-md border border-white/15 leading-none whitespace-nowrap">
                    {epBadgeText}
                  </span>
                )}
              </div>
            );
          })()}

          {/* Play Button Icon frame (Double Depth Pop) */}
          <div className="absolute inset-0 bg-black/30 opacity-0 group-hover:opacity-100 transition-opacity duration-300 flex items-center justify-center">
            <div 
              className="p-2.5 sm:p-3 bg-gradient-to-tr from-cyan-400 to-blue-400 text-black rounded-full shadow-2xl scale-75 group-hover:scale-100 transition-all duration-300 ease-out"
              style={active3D ? {
                transform: 'translateZ(35px)',
                boxShadow: '0 10px 25px rgba(6,182,212,0.4)'
              } : {
                boxShadow: '0 10px 25px rgba(6,182,212,0.4)'
              }}
            >
              <Play className="w-4 h-4 sm:w-4.5 sm:h-4.5 fill-current ml-0.5" />
            </div>
          </div>
        </div>

        {/* Card Info Container - Clean WeTV style typography with comfortable readable sizes */}
        <div 
          className="pt-2 pb-2.5 px-1.5 sm:px-2 space-y-1 select-text"
          style={active3D ? {
            transform: 'translateZ(10px)',
            transition: 'transform 0.3s cubic-bezier(0.25, 1, 0.5, 1)'
          } : undefined}
        >
          <h3 className={`text-xs sm:text-sm md:text-[15px] font-bold truncate transition-colors duration-250 font-sans leading-snug ${
            appTheme === 'light' ? 'text-zinc-900 group-hover:text-amber-600' : 'text-white group-hover:text-cyan-400'
          }`}>
            {series.title || 'រឿងថ្មី'}
          </h3>
          <div className="flex items-center justify-between gap-1.5">
            <p className={`text-[11px] sm:text-xs font-sans line-clamp-1 leading-normal min-w-0 flex-1 ${
              appTheme === 'light' ? 'text-zinc-600' : 'text-zinc-400'
            }`}>
              {series.description ? series.description : (series.category || 'ចក្រភព')}
            </p>
            <span
              data-testid={`series-card-views-${series.id}`}
              className={`inline-flex items-center gap-0.5 shrink-0 text-[10px] sm:text-[11px] font-extrabold font-mono ${
                appTheme === 'light' ? 'text-cyan-700' : 'text-cyan-400'
              }`}
              title={`${formatViewCount(totalViews)} ដងបានទស្សនា`}
            >
              <Eye className="w-2.5 h-2.5 sm:w-3 sm:h-3 shrink-0" />
              <span>{formatViewCount(totalViews)}</span>
            </span>
          </div>
        </div>
      </div>
    </div>
  );
});

SeriesCard.displayName = 'SeriesCard';
