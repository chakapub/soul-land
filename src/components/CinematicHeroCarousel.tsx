import React, { useState, useRef, useEffect, useCallback } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Series, Episode } from '../types';
import { getCachedOrInitialImageSrc, getNextFallbackImageSrc, markImageAsLoaded } from '../utils/imageCache';

interface CinematicHeroCarouselProps {
  seriesList: Series[];
  featuredIndex?: number;
  setFeaturedIndex?: React.Dispatch<React.SetStateAction<number>>;
  appTheme: 'light' | 'dark' | 'cosmic';
  setSelectedSeries: (series: Series) => void;
  setActiveEpisode: (ep: Episode | null) => void;
  onSelectSeries?: (series: Series) => void;
  isPaused?: boolean;
}

export const CinematicHeroCarousel: React.FC<CinematicHeroCarouselProps> = React.memo(({
  seriesList,
  featuredIndex: controlledIndex,
  setFeaturedIndex: setControlledIndex,
  appTheme,
  setSelectedSeries,
  setActiveEpisode,
  onSelectSeries,
  isPaused = false,
}) => {
  const [localIndex, setLocalIndex] = useState(0);
  const featuredIndex = controlledIndex !== undefined ? controlledIndex : localIndex;
  const setFeaturedIndex = setControlledIndex || setLocalIndex;
  const containerRef = useRef<HTMLDivElement>(null);
  const [isInteracting, setIsInteracting] = useState(false);
  const [dragOffset, setDragOffset] = useState(0);
  const startXRef = useRef<number | null>(null);
  const isDraggingRef = useRef(false);

  const total = seriesList ? seriesList.length : 0;
  const currIndex = total > 0 ? ((featuredIndex % total) + total) % total : 0;

  // Auto scroll from right to left every 4.5 seconds (paused while user interacts or watches a video)
  useEffect(() => {
    if (total <= 1 || isInteracting || isPaused) return;

    const timer = setInterval(() => {
      setFeaturedIndex((prev) => (prev + 1) % total);
    }, 4500);

    return () => clearInterval(timer);
  }, [total, isInteracting, isPaused, setFeaturedIndex]);

  const handleNext = useCallback(() => {
    if (total <= 1) return;
    setFeaturedIndex((prev) => (prev + 1) % total);
  }, [total, setFeaturedIndex]);

  const handlePrev = useCallback(() => {
    if (total <= 1) return;
    setFeaturedIndex((prev) => (prev - 1 + total) % total);
  }, [total, setFeaturedIndex]);

  // Touch & Pointer Gesture Handlers (Smooth drag without any shaking/jitter)
  const handleTouchStart = (e: React.TouchEvent) => {
    setIsInteracting(true);
    startXRef.current = e.touches[0].clientX;
    isDraggingRef.current = true;
    setDragOffset(0);
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    if (!isDraggingRef.current || startXRef.current === null) return;
    const currentX = e.touches[0].clientX;
    const diff = currentX - startXRef.current;
    // Bound drag offset for smooth resistance
    setDragOffset(diff);
  };

  const handleTouchEnd = () => {
    if (isDraggingRef.current) {
      if (dragOffset < -40) {
        handleNext();
      } else if (dragOffset > 40) {
        handlePrev();
      }
    }
    isDraggingRef.current = false;
    startXRef.current = null;
    setDragOffset(0);
    // Brief delay before resuming auto-play to allow gentle tap
    setTimeout(() => {
      setIsInteracting(false);
    }, 400);
  };

  // Mouse Drag handlers for desktop
  const handleMouseDown = (e: React.MouseEvent) => {
    setIsInteracting(true);
    startXRef.current = e.clientX;
    isDraggingRef.current = true;
    setDragOffset(0);
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    if (!isDraggingRef.current || startXRef.current === null) return;
    const diff = e.clientX - startXRef.current;
    setDragOffset(diff);
  };

  const handleMouseUp = () => {
    if (isDraggingRef.current) {
      if (dragOffset < -50) {
        handleNext();
      } else if (dragOffset > 50) {
        handlePrev();
      }
    }
    isDraggingRef.current = false;
    startXRef.current = null;
    setDragOffset(0);
    setTimeout(() => {
      setIsInteracting(false);
    }, 300);
  };

  if (!seriesList || total === 0) return null;

  return (
    <div 
      className="w-full relative overflow-hidden py-2.5 sm:py-5 select-none"
      onMouseEnter={() => setIsInteracting(true)}
      onMouseLeave={() => {
        if (isDraggingRef.current) handleMouseUp();
        setIsInteracting(false);
      }}
    >
      {/* 3D Peek Carousel Track Container - Balanced aspect ratio for mobile & desktop */}
      <div
        ref={containerRef}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onTouchCancel={handleTouchEnd}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        className="relative w-full h-[215px] xs:h-[245px] sm:h-[430px] md:h-[540px] lg:h-[620px] xl:h-[680px] flex items-center justify-center cursor-grab active:cursor-grabbing touch-pan-y"
      >
        {seriesList.map((series, idx) => {
          // Calculate cyclic shortest distance to currIndex (-1 for left peek, 0 for active, 1 for right peek)
          let diff = idx - currIndex;
          if (diff > total / 2) diff -= total;
          if (diff < -total / 2) diff += total;

          // Only render visible items (current, immediate left peek, immediate right peek, and secondary out-of-frame cards)
          const isVisible = Math.abs(diff) <= 2;
          if (!isVisible) return null;

          const isActive = diff === 0;

          // Calculate center offset percentage:
          // Active = 0, Left = -82%, Right = +82% for seamless connected side peeks
          const stepPercent = 82; // Distance percentage between card centers
          const baseOffset = diff * stepPercent;
          
          return (
            <div
              key={`${series.id}-${idx}`}
              onClick={(e) => {
                // If clicked on any card (and not dragging), directly open and play the drama
                if (Math.abs(dragOffset) < 10) {
                  e.stopPropagation();
                  if (onSelectSeries) {
                    onSelectSeries(series);
                  } else {
                    setSelectedSeries(series);
                    if (series.episodes && series.episodes.length > 0) {
                      const sorted = [...series.episodes].sort((a, b) => Number(a.episodeNumber) - Number(b.episodeNumber));
                      setActiveEpisode(sorted[0]);
                    } else {
                      setActiveEpisode(null);
                    }
                  }
                }
              }}
              className={`absolute top-0 bottom-0 w-[86%] sm:w-[80%] md:w-[76%] lg:w-[72%] xl:w-[70%] transition-transform duration-500 ease-out will-change-transform rounded-none overflow-hidden border shadow-2xl cursor-pointer ${
                isActive 
                  ? 'z-20 scale-100 opacity-100' 
                  : 'z-10 scale-[0.88] sm:scale-[0.91] opacity-75 hover:opacity-100 brightness-[0.85]'
              } ${
                appTheme === 'light'
                  ? isActive ? 'border-amber-400/50 ring-1 ring-amber-300/40 shadow-amber-900/10' : 'border-zinc-300 bg-zinc-200'
                  : isActive ? 'border-amber-500/40 ring-1 ring-amber-400/30 shadow-black/80' : 'border-zinc-800 bg-zinc-950'
              }`}
              style={{
                left: '50%',
                transform: `translateX(calc(-50% + ${baseOffset}% + ${dragOffset}px)) scale(${isActive ? (Math.abs(dragOffset) > 0 ? 0.98 : 1) : 0.90})`,
                transition: isDraggingRef.current ? 'none' : 'transform 0.5s cubic-bezier(0.2, 0.9, 0.3, 1), opacity 0.5s ease',
              }}
            >
              {/* Background Poster Image (Clean Display with graceful backdrop) */}
              <div className="absolute inset-0 bg-gradient-to-br from-zinc-900 via-zinc-950 to-cyan-950/30">
                <img
                  src={getCachedOrInitialImageSrc(series.coverUrl) || undefined}
                  alt={series.title || 'រឿងថ្មី'}
                  draggable={false}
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
                      return;
                    }
                    target.style.display = 'none';
                  }}
                  className="w-full h-full object-cover select-none pointer-events-none transition-transform duration-700 hover:scale-105"
                  decoding="async"
                  loading="eager"
                  referrerPolicy="no-referrer"
                />
              </div>
            </div>
          );
        })}

        {/* Navigation Arrows for Desktop */}
        {total > 1 && (
          <>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                handlePrev();
              }}
              className="hidden md:flex absolute left-4 lg:left-8 top-1/2 -translate-y-1/2 z-30 w-11 h-11 sm:w-13 sm:h-13 rounded-full bg-black/70 hover:bg-amber-500 hover:text-black text-white backdrop-blur-md border border-white/20 items-center justify-center shadow-2xl transition-all hover:scale-110 active:scale-95 cursor-pointer"
              title="មុន"
            >
              <ChevronLeft className="w-6 h-6 stroke-[2.5]" />
            </button>

            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                handleNext();
              }}
              className="hidden md:flex absolute right-4 lg:right-8 top-1/2 -translate-y-1/2 z-30 w-11 h-11 sm:w-13 sm:h-13 rounded-full bg-black/70 hover:bg-amber-500 hover:text-black text-white backdrop-blur-md border border-white/20 items-center justify-center shadow-2xl transition-all hover:scale-110 active:scale-95 cursor-pointer"
              title="បន្ទាប់"
            >
              <ChevronRight className="w-6 h-6 stroke-[2.5]" />
            </button>
          </>
        )}
      </div>

      {/* Bottom Pagination Dots Indicator */}
      {total > 1 && (
        <div className="flex items-center justify-center gap-1.5 sm:gap-2 mt-2.5 sm:mt-4">
          {seriesList.map((_, i) => (
            <button
              key={`dot-${i}`}
              type="button"
              onClick={() => setFeaturedIndex(i)}
              className={`h-1.5 sm:h-2 rounded-full transition-all duration-300 cursor-pointer ${
                i === currIndex 
                  ? 'w-6 sm:w-8 bg-gradient-to-r from-amber-400 to-yellow-500 shadow-[0_0_8px_rgba(245,158,11,0.6)]' 
                  : 'w-1.5 sm:w-2 bg-zinc-600/60 hover:bg-zinc-400'
              }`}
              title={`Poster ${i + 1}`}
            />
          ))}
        </div>
      )}
    </div>
  );
});

CinematicHeroCarousel.displayName = 'CinematicHeroCarousel';
