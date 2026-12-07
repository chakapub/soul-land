/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export interface Episode {
  id?: string;
  _id?: string;
  episodeNumber: number;
  episodeRange?: string;
  seasonNumber?: number | string;
  seasonLabel?: string;
  title: string;
  videoUrl: string;
  serverKhmerUrl?: string;
  serverEnglishUrl?: string;
  videoUrlEn?: string;
  hlsUrl?: string;
  hlsUrlEn?: string;
  duration: string;
  createdAt: string;
  isFree?: boolean;
  isLocked?: boolean;
  thumbnailUrl?: string;
  views?: number;
}

export type DomainTab = 'movie' | 'series' | 'anime' | 'donghua' | 'recap' | 'ai' | 'short' | 'khmer';

export interface Series {
  id: string;
  _id?: string;
  title: string;
  description: string;
  coverUrl: string;
  category: string;
  subGenre?: string;
  genres?: string[];
  domain?: DomainTab;
  createdAt: string;
  updatedAt?: string;
  episodes: Episode[];
  vipEpisodes?: number[];
  vipStartEpisode?: number;
  quality?: string;
  likes?: string[];
  views?: number;
  totalViews?: number;
  isTrending?: boolean;
  trendingOrder?: number;
  hideQualityBadge?: boolean;
  totalSeasons?: number | null;
  seasonNumber?: number | string;
  seasonLabel?: string;
  isEnded?: boolean;
  seasons?: { seasonNumber: number | string; title?: string }[];
  episodeLayout?: 'playlist' | 'grid' | 'none';
}

export interface Subscription {
  userId: string;
  username: string;
  subscribedAt: string;
  expiresAt: string; // ISO String
  status: 'active' | 'expired' | 'none';
  transactionCode?: string;
}

export interface UserSession {
  userId: string;
  username: string;
  isAdmin: boolean;
  subscription?: {
    status: 'active' | 'expired' | 'none';
    expiresAt: string;
    timeLeftSeconds: number;
  };
}

export interface Comment {
  id: string;
  seriesId: string;
  episodeNumber: number;
  userId: string;
  userName: string;
  userAvatar?: string;
  content: string;
  createdAt: string;
}

