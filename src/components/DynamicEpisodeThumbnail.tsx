/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useRef } from 'react';
import { Film } from 'lucide-react';
import { getAbsoluteUrl } from '../interceptor';
import { getCachedOrInitialImageSrc, getNextFallbackImageSrc, markImageAsLoaded } from '../utils/imageCache';

// Simple session-level cache to keep already extracted thumbnail URLs
const thumbnailCache: { [key: string]: string } = {};

// Helper to resolve instant character image immediately without waiting
function getInstantThumbnail(vUrl: string, explicitThumb?: string): string | null {
  if (explicitThumb && explicitThumb.trim()) return explicitThumb.trim();
  const src = (vUrl || '').trim();
  if (!src) return null;
  if (thumbnailCache[src]) return thumbnailCache[src];

  // If the video URL is already an image URL
  if (src.match(/\.(jpeg|jpg|gif|png|webp)($|\?)/i)) {
    thumbnailCache[src] = src;
    return src;
  }

  // 1. YouTube instant video frame
  const ytMatch = src.match(/(?:youtube\.com\/(?:watch\?v=|embed\/|shorts\/)|youtu\.be\/)([a-zA-Z0-9_-]{11})/i);
  if (ytMatch && ytMatch[1]) {
    const ytThumb = `https://img.youtube.com/vi/${ytMatch[1]}/mqdefault.jpg`;
    thumbnailCache[src] = ytThumb;
    return ytThumb;
  }

  // 2. Google Drive instant video frame
  const driveMatch = src.match(/drive\.google\.com\/(?:file\/d\/|open\?id=)([a-zA-Z0-9_-]+)/i);
  if (driveMatch && driveMatch[1]) {
    const driveThumb = `https://drive.google.com/thumbnail?id=${driveMatch[1]}&sz=w360`;
    thumbnailCache[src] = driveThumb;
    return driveThumb;
  }

  return null;
}

interface DynamicEpisodeThumbnailProps {
  videoUrl: string;
  title: string;
  fallbackUrl: string;
  className?: string;
  episodeNumber?: number;
  thumbnailUrl?: string;
}

export default function DynamicEpisodeThumbnail({
  videoUrl,
  title,
  fallbackUrl,
  className = "w-20 h-12",
  episodeNumber,
  thumbnailUrl
}: DynamicEpisodeThumbnailProps) {
  const [thumbnail, setThumbnail] = useState<string | null>(() => getInstantThumbnail(videoUrl, thumbnailUrl));
  const [useVideoTag, setUseVideoTag] = useState<boolean>(() => !getInstantThumbnail(videoUrl, thumbnailUrl) && !!videoUrl);
  const [hasError, setHasError] = useState<boolean>(false);
  const epNum = episodeNumber || 1;
  const targetSeekTime = Math.max(8, ((epNum * 38) % 180) + 12);
  const videoRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    if (thumbnailUrl && thumbnailUrl.trim()) {
      setThumbnail(thumbnailUrl.trim());
      return;
    }

    const sourceUrl = (videoUrl || '').trim();
    if (!sourceUrl) {
      setThumbnail(fallbackUrl || null);
      return;
    }

    // Check cached version
    if (thumbnailCache[sourceUrl]) {
      setThumbnail(thumbnailCache[sourceUrl]);
      return;
    }

    // Fast-path for YouTube
    const ytMatch = sourceUrl.match(/(?:youtube\.com\/(?:watch\?v=|embed\/|shorts\/)|youtu\.be\/)([a-zA-Z0-9_-]{11})/i);
    if (ytMatch && ytMatch[1]) {
      const ytThumb = `https://img.youtube.com/vi/${ytMatch[1]}/mqdefault.jpg`;
      thumbnailCache[sourceUrl] = ytThumb;
      setThumbnail(ytThumb);
      return;
    }

    // Fast-path for Google Drive
    const driveMatch = sourceUrl.match(/drive\.google\.com\/(?:file\/d\/|open\?id=)([a-zA-Z0-9_-]+)/i);
    if (driveMatch && driveMatch[1]) {
      const driveThumb = `https://drive.google.com/thumbnail?id=${driveMatch[1]}&sz=w360`;
      thumbnailCache[sourceUrl] = driveThumb;
      setThumbnail(driveThumb);
      return;
    }

    // Embeds that block direct video frame extraction
    const isOtherEmbed = sourceUrl.includes('facebook.com') || 
                         sourceUrl.includes('fb.watch') || 
                         sourceUrl.includes('ok.ru') || 
                         sourceUrl.includes('vimeo.com');
    if (isOtherEmbed) {
      setThumbnail(fallbackUrl || null);
      return;
    }

    // For direct video URLs (mp4, webm, m3u8, direct streaming link):
    // Use video element rendering + canvas extraction
    setUseVideoTag(true);

    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.preload = 'metadata';
    videoRef.current = video;

    const handleLoadedMetadata = () => {
      const dur = video.duration || 100;
      const seek = dur > 20 ? Math.min(dur - 5, targetSeekTime) : Math.min(dur - 0.5, epNum * 2);
      try {
        video.currentTime = seek;
      } catch (_) {}
    };

    const handleSeeked = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = 320;
        canvas.height = 180;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
          const dataUrl = canvas.toDataURL('image/jpeg', 0.85);
          if (dataUrl && dataUrl.length > 500) {
            thumbnailCache[sourceUrl] = dataUrl;
            setThumbnail(dataUrl);
            setUseVideoTag(false);
          }
        }
      } catch (_) {
        // If Canvas CORS is restricted, native video tag continues to display frame!
        setUseVideoTag(true);
      } finally {
        cleanup();
      }
    };

    const handleError = () => {
      setHasError(true);
      cleanup();
    };

    const cleanup = () => {
      video.removeEventListener('loadedmetadata', handleLoadedMetadata);
      video.removeEventListener('seeked', handleSeeked);
      video.removeEventListener('error', handleError);
      video.removeAttribute('src');
    };

    video.addEventListener('loadedmetadata', handleLoadedMetadata);
    video.addEventListener('seeked', handleSeeked);
    video.addEventListener('error', handleError);

    video.src = sourceUrl;
    video.load();

    const timeout = setTimeout(() => {
      cleanup();
    }, 4000);

    return () => {
      clearTimeout(timeout);
      cleanup();
    };
  }, [videoUrl, fallbackUrl, episodeNumber, thumbnailUrl, targetSeekTime]);

  return (
    <div className={`relative overflow-hidden bg-zinc-950 flex-shrink-0 ${className}`}>
      {thumbnail && !hasError ? (
        <img 
          src={getCachedOrInitialImageSrc(thumbnail) || undefined} 
          alt={title} 
          onLoad={(e) => {
            markImageAsLoaded(thumbnail, e.currentTarget.currentSrc || e.currentTarget.src);
          }}
          onError={(e) => {
            const target = e.currentTarget;
            const attempt = Number(target.dataset.attempt || '0');
            const { nextSrc, nextAttempt } = getNextFallbackImageSrc(thumbnail, target.src, attempt);
            if (nextSrc) {
              target.dataset.attempt = String(nextAttempt);
              target.src = nextSrc;
              return;
            }
            if (fallbackUrl && thumbnail !== fallbackUrl) {
              target.dataset.attempt = '0';
              setThumbnail(fallbackUrl);
            } else {
              setHasError(true);
            }
          }}
          className="w-full h-full object-cover object-center transition-transform duration-300 group-hover/ep:scale-105"
          loading="eager"
          decoding="async"
          referrerPolicy="no-referrer"
        />
      ) : useVideoTag && videoUrl && !hasError ? (
        <video 
          src={`${getAbsoluteUrl(videoUrl)}#t=${targetSeekTime}`}
          muted 
          playsInline 
          preload="metadata" 
          onError={() => {
            setHasError(true);
          }}
          className="w-full h-full object-cover object-center pointer-events-none transition-transform duration-300 group-hover/ep:scale-105"
          onLoadedMetadata={(e) => {
            try {
              e.currentTarget.currentTime = targetSeekTime;
            } catch (_) {}
          }}
        />
      ) : fallbackUrl && !hasError ? (
        <img 
          src={getCachedOrInitialImageSrc(fallbackUrl) || undefined} 
          alt={title} 
          onLoad={(e) => {
            markImageAsLoaded(fallbackUrl, e.currentTarget.currentSrc || e.currentTarget.src);
          }}
          onError={(e) => {
            const target = e.currentTarget;
            const attempt = Number(target.dataset.attempt || '0');
            const { nextSrc, nextAttempt } = getNextFallbackImageSrc(fallbackUrl, target.src, attempt);
            if (nextSrc) {
              target.dataset.attempt = String(nextAttempt);
              target.src = nextSrc;
              return;
            }
            setHasError(true);
          }}
          className="w-full h-full object-cover object-center transition-transform duration-300 group-hover/ep:scale-105"
          loading="eager"
          decoding="async"
          referrerPolicy="no-referrer"
        />
      ) : (
        <div className="w-full h-full bg-zinc-900 flex flex-col items-center justify-center text-zinc-600">
          <Film className="w-4 h-4 mb-0.5" />
          <span className="text-[8px] font-sans font-bold text-zinc-500">{title}</span>
        </div>
      )}
      <div className="absolute inset-0 bg-gradient-to-t from-black/55 via-transparent to-transparent pointer-events-none" />
    </div>
  );
}
