/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useMemo } from 'react';
import { 
  X, 
  Upload, 
  Plus, 
  Trash2, 
  Edit3, 
  Tv, 
  Check, 
  Sparkles, 
  RefreshCw, 
  Server, 
  AlertCircle,
  Search,
  Layers,
  FolderOpen
} from 'lucide-react';
import { Series, Episode, DomainTab } from '../types';
import { getAbsoluteUrl } from '../interceptor';
import { getCachedOrInitialImageSrc, getNextFallbackImageSrc, markImageAsLoaded } from '../utils/imageCache';
import {
  toKhmerNum,
  parseEpisodeNumberFromTitle,
  extractEpisodeRangeText,
  formatEpisodeInputToTitle,
  formatEpisodeLabel,
  formatSeasonLabel,
  normalizeSeasonInput,
  getRawSeasonString,
  encodeSeasonIntoGenres,
  getNextEpisodeNumberForSeries,
  resolveNewEpisodeSubmission
} from '../utils';
import { KHMER_SUB_GENRES, DOMAIN_CATEGORIES, UNIFIED_GENRE_CATEGORIES } from '../utils/catalog';
import { sortVipSubscribersNewestFirst } from '../utils/vip';

interface AdminModalProps {
  isOpen: boolean;
  onClose: () => void;
  seriesList: Series[];
  onRefreshSeries: () => void;
  appTheme?: 'dark' | 'light' | 'cosmic';
}

export const STANDARD_SECTIONS = UNIFIED_GENRE_CATEGORIES.filter(c => c !== 'ទាំងអស់' && c !== 'កំពុងពេញនិយម');

const CLEAN_GENRES = UNIFIED_GENRE_CATEGORIES.filter(c => c !== 'ទាំងអស់' && c !== 'កំពុងពេញនិយម');

export const DOMAIN_STANDARD_CATEGORIES: Record<string, string[]> = {
  movie: CLEAN_GENRES,
  series: (DOMAIN_CATEGORIES.series || []).filter(c => c !== 'ទាំងអស់'),
  anime: CLEAN_GENRES,
  donghua: CLEAN_GENRES,
  recap: CLEAN_GENRES,
  ai: CLEAN_GENRES
};

/**
 * Smart section resolution for a given series
 */
export function resolveSeriesSection(s: Series): string {
  const cat = (s.category || '').trim();
  const domain = s.domain;
  const title = (s.title || '').toLowerCase();

  if (cat && cat !== 'រឿងភាគ' && cat !== 'រឿងភាគទូទៅ') {
    return cat;
  }

  if (domain === 'anime' || cat.includes('anime') || cat.includes('គំនូរជីវចល') || title.includes('anime') || title.includes('គំនូរជីវចល') || title.includes('naruto') || title.includes('one piece')) {
    return 'គំនូរជីវចល';
  }
  if (domain === 'movie' || cat.includes('movie') || cat.includes('ភាពយន្ត') || title.includes('ភាពយន្ត')) {
    return 'ភាពយន្ត';
  }
  if (domain === 'short' || cat.includes('short') || cat.includes('ខ្លី')) {
    return 'ភាពយន្តខ្លី';
  }
  if (domain === 'khmer' || cat.includes('ខ្មែរ') || title.includes('ខ្មែរ') || title.includes('khmer')) {
    return 'រឿងភាគខ្មែរ';
  }
  if (cat.includes('ចិន') || title.includes('ចិន') || title.includes('chinese') || title.includes('sword') || title.includes('យុទ្ធសិល្ប៍')) {
    return 'ភាគចិន';
  }
  if (cat.includes('កូរ៉េ') || title.includes('កូរ៉េ') || title.includes('korean') || title.includes('k-drama')) {
    return 'ភាគកូរ៉េ';
  }
  if (cat.includes('ថៃ') || title.includes('ថៃ') || title.includes('thai')) {
    return 'ភាគថៃ';
  }

  return cat || 'រឿងភាគទូទៅ';
}

export default function AdminModal({
  isOpen,
  onClose,
  seriesList,
  onRefreshSeries,
  appTheme = 'dark'
}: AdminModalProps) {
  const [activeTab, setActiveTab] = useState<'server_khmer' | 'server_english' | 'series_manage' | 'vip_history'>('server_khmer');
  const [selectedSeriesId, setSelectedSeriesId] = useState<string>('');
  
  // VIP Purchase History State
  const [purchaseHistory, setPurchaseHistory] = useState<any[]>([]);
  const [historySearchQuery, setHistorySearchQuery] = useState<string>('');
  const [historyStatusFilter, setHistoryStatusFilter] = useState<'all' | 'active' | 'expired'>('all');
  const [isLoadingHistory, setIsLoadingHistory] = useState<boolean>(false);

  const fetchPurchaseHistory = async () => {
    setIsLoadingHistory(true);
    try {
      const res = await fetch('/api/admin/purchase-history');
      if (res.ok) {
        const data = await res.json();
        if (data && Array.isArray(data.history)) {
          setPurchaseHistory(data.history);
        }
      }
    } catch (e) {
      console.error('[AdminModal] Error fetching purchase history:', e);
    } finally {
      setIsLoadingHistory(false);
    }
  };

  useEffect(() => {
    if (activeTab === 'vip_history' && isOpen) {
      fetchPurchaseHistory();
    }
  }, [activeTab, isOpen]);

  const handleDeletePurchaseRecord = async (id: string) => {
    try {
      const res = await fetch(`/api/admin/purchase-history/${encodeURIComponent(id)}`, { method: 'DELETE' });
      if (res.ok) {
        setPurchaseHistory(prev => prev.filter(p => p.id !== id && p.transactionCode !== id));
        setStatusMsg({ type: 'success', text: 'បានលុបប្រវត្តិទិញនេះចេញពីប្រព័ន្ធរួចរាល់' });
      }
    } catch (e) {
      setStatusMsg({ type: 'error', text: 'បរាជ័យក្នុងការលុបប្រវត្តិ' });
    }
  };

  const handlePurgeExpiredVips = async () => {
    try {
      const res = await fetch('/api/admin/purge-expired-vips', { method: 'POST' });
      if (res.ok) {
        const data = await res.json();
        setStatusMsg({ type: 'success', text: data.message || 'បានជម្រះគណនីផុតកំណត់ VIP ដោយជោគជ័យ' });
        fetchPurchaseHistory();
      }
    } catch (e) {
      setStatusMsg({ type: 'error', text: 'បរាជ័យក្នុងការជម្រះ VIP ផុតកំណត់' });
    }
  };
  
  // Section / Category Filter State for Selecting Series
  const [selectedSection, setSelectedSection] = useState<string>('all');
  const [seriesSearchQuery, setSeriesSearchQuery] = useState<string>('');
  const [showVisualPicker, setShowVisualPicker] = useState<boolean>(true);

  // Episode Form State
  const [editingEpisode, setEditingEpisode] = useState<Episode | null>(null);
  const [epNumber, setEpNumber] = useState<number | string>(1);
  const [epTitle, setEpTitle] = useState<string>('');
  const [epKhmerUrl, setEpKhmerUrl] = useState<string>('');
  const [epEnglishUrl, setEpEnglishUrl] = useState<string>('');
  const [epDuration, setEpDuration] = useState<string>('00:00');
  const [epSeason, setEpSeason] = useState<number | string>(0);
  
  // File Upload State
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [isUploading, setIsUploading] = useState<boolean>(false);
  const [uploadProgress, setUploadProgress] = useState<number>(0);
  
  // Series Form State
  const [showAddSeriesForm, setShowAddSeriesForm] = useState<boolean>(false);
  const [editingSeriesObj, setEditingSeriesObj] = useState<Series | null>(null);
  const [seriesTitle, setSeriesTitle] = useState<string>('');
  const [seriesCategory, setSeriesCategory] = useState<string>('ភាគចិន');
  const [seriesSubGenre, setSeriesSubGenre] = useState<string>('');
  const [seriesSubGenres, setSeriesSubGenres] = useState<string[]>([]);
  const [seriesDomain, setSeriesDomain] = useState<DomainTab>('series');
  const [seriesCoverUrl, setSeriesCoverUrl] = useState<string>('');
  const [seriesDesc, setSeriesDesc] = useState<string>('');
  const [seriesSeason, setSeriesSeason] = useState<number | string>(0);
  const [isCustomCategory, setIsCustomCategory] = useState<boolean>(false);
  const [seriesEpisodeLayout, setSeriesEpisodeLayout] = useState<'playlist' | 'grid' | 'none'>('playlist');
  
  // UI Status State
  const [statusMsg, setStatusMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);

  // Extract all unique sections/categories from series list dynamically
  const sectionCategories = useMemo(() => {
    const dynamicSections = seriesList.map(s => resolveSeriesSection(s)).filter(Boolean);
    const combined = Array.from(new Set([...STANDARD_SECTIONS, ...dynamicSections]));
    return combined;
  }, [seriesList]);

  // Filter series strictly by resolved section category and search query
  const filteredSeriesList = useMemo(() => {
    return seriesList.filter(s => {
      const sectionName = resolveSeriesSection(s);
      const matchSection = selectedSection === 'all' || sectionName === selectedSection;
      const q = seriesSearchQuery.toLowerCase().trim();
      const matchQuery = !q || s.title.toLowerCase().includes(q) || sectionName.toLowerCase().includes(q);
      return matchSection && matchQuery;
    });
  }, [seriesList, selectedSection, seriesSearchQuery]);

  // Group all series by resolved section for grouped dropdowns
  const groupedSeriesBySection = useMemo(() => {
    const groups: { [key: string]: Series[] } = {};
    seriesList.forEach(s => {
      const sec = resolveSeriesSection(s);
      if (!groups[sec]) groups[sec] = [];
      groups[sec].push(s);
    });
    return groups;
  }, [seriesList]);

  // Auto-select first series if available
  useEffect(() => {
    if (seriesList.length > 0 && !selectedSeriesId) {
      setSelectedSeriesId(seriesList[0].id);
    }
  }, [seriesList, selectedSeriesId]);

  const currentSeries = seriesList.find(s => s.id === selectedSeriesId);

  // Update form inputs when selected series or episode changes
  useEffect(() => {
    if (currentSeries) {
      if (!editingEpisode) {
        const nextNum = getNextEpisodeNumberForSeries(currentSeries.episodes);
        setEpNumber(nextNum);
        setEpTitle(`ភាគទី ${nextNum}`);
        setEpKhmerUrl('');
        setEpEnglishUrl('');
        setEpDuration('00:00');
        setEpSeason(getRawSeasonString(currentSeries) || 0);
      }
    }
  }, [selectedSeriesId, currentSeries, editingEpisode]);

  if (!isOpen) return null;

  const handleEditEpisodeClick = (ep: Episode) => {
    setEditingEpisode(ep);
    const rangeTxt = extractEpisodeRangeText(ep);
    setEpNumber(rangeTxt || ep.episodeNumber);
    setEpTitle(ep.title || `ភាគទី ${ep.episodeNumber}`);
    const s2Link = ep.serverEnglishUrl || ep.videoUrlEn || '';
    const s1Link = ep.serverKhmerUrl || (ep.videoUrl !== s2Link ? ep.videoUrl : '') || '';
    setEpKhmerUrl(s1Link);
    setEpEnglishUrl(s2Link);
    setEpDuration(ep.duration || '00:00');
    setEpSeason(getRawSeasonString(ep, currentSeries) || 0);
    setStatusMsg(null);
  };

  const handleResetEpisodeForm = () => {
    setEditingEpisode(null);
    if (currentSeries) {
      const nextNum = getNextEpisodeNumberForSeries(currentSeries.episodes);
      setEpNumber(nextNum);
      setEpTitle(`ភាគទី ${nextNum}`);
      setEpSeason(getRawSeasonString(currentSeries) || 0);
    } else {
      setEpNumber(1);
      setEpTitle('ភាគទី ១');
      setEpSeason(0);
    }
    setEpKhmerUrl('');
    setEpEnglishUrl('');
    setEpDuration('00:00');
    setSelectedFile(null);
    setStatusMsg(null);
  };

  // Upload video file directly to server
  const handleFileUpload = async (targetServer: 'khmer' | 'english') => {
    if (!selectedFile) {
      setStatusMsg({ type: 'error', text: 'សូមជ្រើសរើសឯកសារវីដេអូជាមុនសិន' });
      return;
    }

    setIsUploading(true);
    setUploadProgress(10);
    setStatusMsg(null);

    try {
      const formData = new FormData();
      formData.append('video', selectedFile);

      const res = await fetch('/api/upload-video', {
        method: 'POST',
        body: formData
      });

      setUploadProgress(80);
      const data = await res.json();

      if (res.ok && data.success && data.videoUrl) {
        setUploadProgress(100);
        if (targetServer === 'khmer') {
          setEpKhmerUrl(data.videoUrl);
          setStatusMsg({ type: 'success', text: 'បាន Upload វីដេអូចូល Server ខ្មែរ ដោយជោគជ័យ!' });
        } else {
          setEpEnglishUrl(data.videoUrl);
          setStatusMsg({ type: 'success', text: 'បាន Upload វីដេអូចូល Server អង់គ្លេស ដោយជោគជ័យ!' });
        }
        setSelectedFile(null);
      } else {
        setStatusMsg({ type: 'error', text: data.error || 'ការ Upload វីដេអូបានបរាជ័យ' });
      }
    } catch (err) {
      setStatusMsg({ type: 'error', text: 'មានបញ្ហាក្នុងការ Upload វីដេអូទៅកាន់ Server' });
    } finally {
      setIsUploading(false);
      setTimeout(() => setUploadProgress(0), 1000);
    }
  };

  // Save Episode (Add or Edit)
  const handleSaveEpisode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSeriesId) {
      setStatusMsg({ type: 'error', text: 'សូមជ្រើសរើសរឿងភាគជាមុនសិន' });
      return;
    }

    if (!epKhmerUrl && !epEnglishUrl) {
      setStatusMsg({ type: 'error', text: 'សូមបញ្ចូលតំណភ្ជាប់វីដេអូយ៉ាងហោចណាស់មួយ (Server ខ្មែរ ឬ Server អង់គ្លេស)' });
      return;
    }

    setIsSubmitting(true);
    setStatusMsg(null);

    try {
      let resolvedEpNum: number;
      let formattedTitle: string;
      let epRangeStr: string;

      if (editingEpisode) {
        formattedTitle = formatEpisodeInputToTitle(epTitle || String(epNumber), Number(epNumber) || 1);
        const parsedEpNum = parseEpisodeNumberFromTitle(epNumber) ?? parseEpisodeNumberFromTitle(formattedTitle);
        resolvedEpNum = parsedEpNum !== null ? parsedEpNum : Number(editingEpisode.episodeNumber);
        epRangeStr = extractEpisodeRangeText({ title: formattedTitle, episodeRange: String(epNumber) });
      } else {
        const resolved = resolveNewEpisodeSubmission(currentSeries?.episodes, epTitle || epNumber, epNumber);
        resolvedEpNum = resolved.episodeNumber;
        formattedTitle = resolved.title;
        epRangeStr = resolved.episodeRange;
      }

      const normalizedEpSeason = normalizeSeasonInput(epSeason);

      const payload = {
        title: formattedTitle,
        episodeNumber: resolvedEpNum,
        newEpisodeNumber: resolvedEpNum,
        episodeRange: epRangeStr || undefined,
        seasonNumber: normalizedEpSeason,
        seasonLabel: typeof normalizedEpSeason === 'string' ? normalizedEpSeason : undefined,
        videoUrl: epKhmerUrl,
        serverKhmerUrl: epKhmerUrl,
        serverEnglishUrl: epEnglishUrl,
        videoUrlEn: epEnglishUrl,
        duration: epDuration || '00:00'
      };

      let res: Response;
      if (editingEpisode) {
        res = await fetch(`/api/series/${encodeURIComponent(selectedSeriesId)}/episodes/${editingEpisode.episodeNumber}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });
      } else {
        res = await fetch(`/api/series/${encodeURIComponent(selectedSeriesId)}/episodes`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });
      }

      const data = await res.json();
      if (res.ok && data.success) {
        setStatusMsg({ 
          type: 'success', 
          text: editingEpisode ? 'បានកែប្រែភាគរឿងរាល់!' : 'បានបញ្ចូលភាគថ្មីដោយជោគជ័យ!' 
        });
        handleResetEpisodeForm();
        onRefreshSeries();
      } else {
        setStatusMsg({ type: 'error', text: data.error || 'ការរក្សាទុកភាគបរាជ័យ' });
      }
    } catch (err) {
      setStatusMsg({ type: 'error', text: 'មានបញ្ហាក្នុងការតភ្ជាប់ទៅកាន់ Server' });
    } finally {
      setIsSubmitting(false);
    }
  };

  // Delete Episode
  const handleDeleteEpisode = async (epNumToDelete: number) => {
    if (!selectedSeriesId) return;

    try {
      const res = await fetch(`/api/series/${encodeURIComponent(selectedSeriesId)}/episodes/${epNumToDelete}`, {
        method: 'DELETE'
      });
      if (res.ok) {
        setStatusMsg({ type: 'success', text: `បានលុបភាគទី ${epNumToDelete} រួចរាល់` });
        if (editingEpisode?.episodeNumber === epNumToDelete) {
          handleResetEpisodeForm();
        }
        onRefreshSeries();
      } else {
        const data = await res.json();
        setStatusMsg({ type: 'error', text: data.error || 'ការលុបភាគបរាជ័យ' });
      }
    } catch (err) {
      setStatusMsg({ type: 'error', text: 'មានបញ្ហាក្នុងការលុបភាគ' });
    }
  };

  // Prepare to create or edit series
  const handleStartCreateSeries = () => {
    setEditingSeriesObj(null);
    setSeriesTitle('');
    setSeriesCategory('រឿងភាគនិយាយខ្មែរ');
    setSeriesSubGenre('');
    setSeriesSubGenres([]);
    setSeriesDomain('series');
    setSeriesCoverUrl('');
    setSeriesDesc('');
    setSeriesSeason(0);
    setIsCustomCategory(false);
    setSeriesEpisodeLayout('playlist');
    setShowAddSeriesForm(true);
  };

  const handleStartEditSeries = (s: Series) => {
    const dom = s.domain || 'series';
    setEditingSeriesObj(s);
    setSeriesTitle(s.title || '');
    const cat = s.category || resolveSeriesSection(s);
    setSeriesCategory(cat);
    setSeriesSubGenre(s.subGenre || (s.genres && s.genres[0]) || '');
    setSeriesSubGenres(s.genres || (s.subGenre ? [s.subGenre] : []));
    
    const standardCatsForDomain = DOMAIN_STANDARD_CATEGORIES[dom] || [];
    setIsCustomCategory(!standardCatsForDomain.includes(cat));
    setSeriesDomain(dom);
    setSeriesCoverUrl(s.coverUrl || '');
    setSeriesDesc(s.description || '');
    setSeriesSeason(getRawSeasonString(s) || 0);
    setSeriesEpisodeLayout(s.episodeLayout || 'playlist');
    setShowAddSeriesForm(true);
  };

  // Save / Add / Edit Series
  const handleSaveSeries = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!seriesTitle.trim()) {
      setStatusMsg({ type: 'error', text: 'សូមបញ្ចូលចំណងជើងរឿងភាគ' });
      return;
    }

    if (!seriesCategory.trim()) {
      setStatusMsg({ type: 'error', text: 'សូមជ្រើសរើស ឬបញ្ចូលផ្នែក/ប្រភេទរឿង' });
      return;
    }

    setIsSubmitting(true);
    setStatusMsg(null);
    const normalizedSeriesSeason = normalizeSeasonInput(seriesSeason);
    const encodedGenres = encodeSeasonIntoGenres(
      seriesSubGenres.length > 0 ? seriesSubGenres : (seriesSubGenre ? [seriesSubGenre] : []),
      seriesSeason
    );

    try {
      const payload = {
        title: seriesTitle,
        category: seriesCategory,
        subGenre: seriesSubGenre,
        genres: encodedGenres,
        domain: seriesDomain,
        coverUrl: seriesCoverUrl,
        description: seriesDesc,
        seasonNumber: normalizedSeriesSeason,
        seasonLabel: typeof normalizedSeriesSeason === 'string' ? normalizedSeriesSeason : undefined,
        episodeLayout: seriesEpisodeLayout
      };

      let res: Response;
      if (editingSeriesObj) {
        res = await fetch(`/api/series/${encodeURIComponent(editingSeriesObj.id)}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });
      } else {
        res = await fetch('/api/series', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });
      }

      const data = await res.json();
      if (res.ok && (data.success || data.id)) {
        const savedId = editingSeriesObj?.id || data.series?.id || data.id;
        if (savedId) {
          try {
            const rawOv = localStorage.getItem('chakrapp_series_settings_overrides');
            const ovMap = rawOv ? JSON.parse(rawOv) : {};
            ovMap[savedId] = {
              ...(ovMap[savedId] || {}),
              ...payload,
              updatedAt: new Date().toISOString(),
              _updatedAt: Date.now()
            };
            localStorage.setItem('chakrapp_series_settings_overrides', JSON.stringify(ovMap));
            localStorage.setItem('chakrapp_series_sync_ts', String(Date.now()));
          } catch (_) {}
        }
        setStatusMsg({ 
          type: 'success', 
          text: editingSeriesObj ? 'បានបច្ចុប្បន្នភាពរឿងភាគដោយជោគជ័យ!' : `បានបង្កើតរឿងភាគថ្មីក្នុងផ្នែក "${seriesCategory}" ដោយជោគជ័យ!` 
        });
        setShowAddSeriesForm(false);
        setEditingSeriesObj(null);
        setSeriesTitle('');
        setSeriesSubGenre('');
        setSeriesSubGenres([]);
        setSeriesCoverUrl('');
        setSeriesDesc('');
        onRefreshSeries();
      } else {
        setStatusMsg({ type: 'error', text: data.error || 'ការរក្សាទុកបរាជ័យ' });
      }
    } catch (err) {
      setStatusMsg({ type: 'error', text: 'មានបញ្ហាក្នុងការតភ្ជាប់ទៅកាន់ Server' });
    } finally {
      setIsSubmitting(false);
    }
  };

  // Delete Series
  const handleDeleteSeries = async (sId: string) => {
    try {
      const res = await fetch(`/api/series/${encodeURIComponent(sId)}`, {
        method: 'DELETE'
      });
      if (res.ok) {
        setStatusMsg({ type: 'success', text: 'បានលុបរឿងភាគរួចរាល់' });
        onRefreshSeries();
      } else {
        const data = await res.json();
        setStatusMsg({ type: 'error', text: data.error || 'ការលុបបរាជ័យ' });
      }
    } catch (err) {
      setStatusMsg({ type: 'error', text: 'មានបញ្ហាក្នុងការលុបរឿង' });
    }
  };

  const isLight = appTheme === 'light';

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-2 sm:p-4 bg-black/85 backdrop-blur-md overflow-y-auto font-sans">
      <div className={`w-full max-w-5xl rounded-2xl sm:rounded-3xl shadow-2xl overflow-hidden border flex flex-col max-h-[92vh] ${
        isLight
          ? 'bg-slate-50 text-slate-900 border-slate-300 shadow-slate-400/20'
          : 'bg-[#0f0f15] text-white border-amber-500/30'
      }`}>

        {/* Modal Header Bar */}
        <div className={`px-4 sm:px-6 py-3.5 border-b flex items-center justify-between shrink-0 ${
          isLight
            ? 'bg-slate-200/90 text-slate-900 border-slate-300'
            : 'bg-gradient-to-r from-zinc-900 via-zinc-950 to-zinc-900 border-zinc-800'
        }`}>
          <div className="flex items-center gap-2.5">
            <div className={`w-8 h-8 rounded-xl border flex items-center justify-center font-bold ${
              isLight
                ? 'bg-amber-500/15 border-amber-600/30 text-amber-700'
                : 'bg-amber-500/20 border-amber-500/40 text-amber-400'
            }`}>
              <Server className="w-4 h-4" />
            </div>
            <div>
              <h2 className={`text-sm sm:text-base font-black uppercase tracking-wider flex items-center gap-2 ${
                isLight ? 'text-slate-900' : 'text-amber-400'
              }`}>
                <span>ផ្ទាំង Admin គ្រប់គ្រងវីដេអូ (Server Manager)</span>
              </h2>
              <p className={`text-[10px] sm:text-xs font-bold ${isLight ? 'text-slate-600' : 'text-zinc-400'}`}>
                បញ្ចូល / កែប្រែវីដេអូសម្រាប់ Server ខ្មែរ និង Server អង់គ្លេស តាមផ្នែកនីមួយៗ
              </p>
            </div>
          </div>

          <button
            onClick={onClose}
            className={`p-1.5 rounded-full transition-all cursor-pointer ${
              isLight ? 'bg-slate-300 hover:bg-slate-400 text-slate-800' : 'bg-zinc-800/80 hover:bg-zinc-700 text-zinc-400 hover:text-white'
            }`}
            title="បិទ"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Modal Main Navigation Tabs */}
        <div className={`px-4 sm:px-6 py-2.5 border-b flex items-center gap-2 overflow-x-auto scrollbar-none shrink-0 ${
          isLight ? 'bg-slate-100/80 border-slate-300' : 'bg-zinc-900/60 border-zinc-800'
        }`}>
          <button
            type="button"
            onClick={() => {
              setActiveTab('server_khmer');
            }}
            className={`flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-black font-sans transition-all cursor-pointer border ${
              activeTab === 'server_khmer'
                ? 'bg-gradient-to-r from-amber-500 to-amber-600 text-zinc-950 border-amber-400 shadow-md scale-[1.02]'
                : isLight ? 'bg-white text-slate-800 border-slate-300 hover:bg-slate-200' : 'bg-zinc-950/80 text-zinc-300 border-zinc-800 hover:bg-zinc-800'
            }`}
          >
            <span className="text-sm">🇰🇭</span>
            <span> Upload ចូល Server ខ្មែរ</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setActiveTab('server_english');
            }}
            className={`flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-black font-sans transition-all cursor-pointer border ${
              activeTab === 'server_english'
                ? 'bg-gradient-to-r from-blue-600 to-cyan-500 text-white border-cyan-400 shadow-md scale-[1.02]'
                : isLight ? 'bg-white text-slate-800 border-slate-300 hover:bg-slate-200' : 'bg-zinc-950/80 text-zinc-300 border-zinc-800 hover:bg-zinc-800'
            }`}
          >
            <span className="text-sm">🇬🇧</span>
            <span> Upload ចូល Server អង់គ្លេស</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('series_manage')}
            className={`flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-black font-sans transition-all cursor-pointer border ${
              activeTab === 'series_manage'
                ? 'bg-amber-400 text-black border-amber-300 shadow-md scale-[1.02]'
                : isLight ? 'bg-white text-slate-800 border-slate-300 hover:bg-slate-200' : 'bg-zinc-950/80 text-zinc-300 border-zinc-800 hover:bg-zinc-800'
            }`}
          >
            <Tv className="w-3.5 h-3.5 text-amber-500" />
            <span>គ្រប់គ្រងបញ្ជីរឿងភាគ</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setActiveTab('vip_history');
              fetchPurchaseHistory();
            }}
            className={`flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-black font-sans transition-all cursor-pointer border ${
              activeTab === 'vip_history'
                ? 'bg-gradient-to-r from-emerald-500 to-teal-600 text-white border-emerald-400 shadow-md scale-[1.02]'
                : isLight ? 'bg-white text-slate-800 border-slate-300 hover:bg-slate-200' : 'bg-zinc-950/80 text-zinc-300 border-zinc-800 hover:bg-zinc-800'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5 text-emerald-400" />
            <span>💳 ប្រវត្តិទិញ & ទូទាត់ VIP</span>
          </button>
        </div>

        {/* Status Message Notification */}
        {statusMsg && (
          <div className={`mx-4 sm:mx-6 mt-3 p-3 rounded-xl border text-xs font-extrabold flex items-center justify-between shrink-0 ${
            statusMsg.type === 'success'
              ? isLight ? 'bg-emerald-100 border-emerald-400 text-emerald-900' : 'bg-emerald-950/40 border-emerald-500/50 text-emerald-300'
              : isLight ? 'bg-red-100 border-red-400 text-red-900' : 'bg-red-950/40 border-red-500/50 text-red-300'
          }`}>
            <div className="flex items-center gap-2">
              {statusMsg.type === 'success' ? <Check className="w-4 h-4 text-emerald-600" /> : <AlertCircle className="w-4 h-4 text-red-600" />}
              <span>{statusMsg.text}</span>
            </div>
            <button onClick={() => setStatusMsg(null)} className="text-slate-500 hover:text-slate-900">✕</button>
          </div>
        )}

        {/* Modal Scrollable Body */}
        <div className="p-4 sm:p-6 overflow-y-auto space-y-6 flex-grow scrollbar-thin">

          {/* TAB 1 & 2: EPISODE & SERVER MANAGEMENT FOR SELECTED SERIES */}
          {(activeTab === 'server_khmer' || activeTab === 'server_english') && (
            <div className="space-y-6">
              
              {/* SECTION FILTERING & SERIES SELECTION PANEL */}
              <div className={`p-4 sm:p-5 rounded-2xl border space-y-4 ${
                isLight ? 'bg-white border-slate-300 shadow-sm' : 'bg-zinc-900/80 border-zinc-800'
              }`}>
                
                {/* Header Title + View Toggle */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b pb-3 border-slate-200 dark:border-zinc-800">
                  <div className="flex items-center gap-2">
                    <FolderOpen className="w-4 h-4 text-amber-500" />
                    <label className={`text-xs sm:text-sm font-black uppercase tracking-wider ${
                      isLight ? 'text-amber-800' : 'text-amber-400'
                    }`}>
                      ជ្រើសរើសផ្នែក (Section) និង រឿងភាគដែលត្រូវបន្ថែមភាគ៖
                    </label>
                  </div>

                  <div className="flex items-center gap-2 self-start sm:self-auto">
                    <button
                      type="button"
                      onClick={() => setShowVisualPicker(!showVisualPicker)}
                      className={`text-[11px] font-bold px-2.5 py-1 rounded-lg border transition-all cursor-pointer ${
                        showVisualPicker 
                          ? 'bg-amber-500/20 border-amber-500/40 text-amber-600 dark:text-amber-400' 
                          : isLight ? 'bg-slate-100 border-slate-300 text-slate-700' : 'bg-zinc-800 border-zinc-700 text-zinc-300'
                      }`}
                    >
                      {showVisualPicker ? '👁️ លាក់កាតPoster' : '🖼️ បង្ហាញកាតPosterរឿង'}
                    </button>
                  </div>
                </div>

                {/* Section Filter Switcher Tabs (ភាគចិន, ភាគកូរ៉េ, ភាគថៃ, គំនូរជីវចល, ភាពយន្ត...) */}
                <div className="space-y-2">
                  <div className="text-[11px] font-bold text-slate-600 dark:text-zinc-400 flex items-center gap-1.5">
                    <Layers className="w-3.5 h-3.5 text-amber-500" />
                    <span>ចុចប្តូរផ្នែករឿង (Categories / Sections):</span>
                  </div>

                  <div className="flex items-center gap-1.5 overflow-x-auto pb-1 scrollbar-none">
                    <button
                      type="button"
                      onClick={() => setSelectedSection('all')}
                      className={`px-3 py-1.5 rounded-xl text-xs font-black whitespace-nowrap transition-all cursor-pointer border shrink-0 ${
                        selectedSection === 'all'
                          ? 'bg-amber-500 text-zinc-950 border-amber-400 shadow-sm scale-105'
                          : isLight
                            ? 'bg-slate-100 text-slate-800 border-slate-300 hover:bg-slate-200'
                            : 'bg-zinc-950 text-zinc-300 border-zinc-800 hover:bg-zinc-800'
                      }`}
                    >
                      <span>ទាំងអស់ ({toKhmerNum(seriesList.length)})</span>
                    </button>

                    {sectionCategories.map((cat) => {
                      const count = seriesList.filter(s => resolveSeriesSection(s) === cat).length;
                      return (
                        <button
                          key={`sec-filter-${cat}`}
                          type="button"
                          onClick={() => setSelectedSection(cat)}
                          className={`px-3 py-1.5 rounded-xl text-xs font-black whitespace-nowrap transition-all cursor-pointer border shrink-0 flex items-center gap-1.5 ${
                            selectedSection === cat
                              ? 'bg-gradient-to-r from-amber-500 to-amber-600 text-zinc-950 border-amber-400 shadow-md scale-105'
                              : isLight
                                ? 'bg-slate-100 text-slate-800 border-slate-300 hover:bg-slate-200'
                                : 'bg-zinc-950 text-zinc-300 border-zinc-800 hover:bg-zinc-800'
                          }`}
                        >
                          <span>{cat}</span>
                          <span className="px-1.5 py-0.2 rounded-md bg-black/20 text-[10px]">
                            {toKhmerNum(count)}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Search & Dropdown Controls */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                  
                  {/* Categorized Dropdown Selector */}
                  <div>
                    <label className={`block text-[11px] font-bold mb-1 ${isLight ? 'text-slate-700' : 'text-zinc-300'}`}>
                      ជ្រើសរើសឈ្មោះរឿងភាគក្នុងផ្នែកនេះ៖
                    </label>
                    <select
                      value={selectedSeriesId}
                      onChange={(e) => {
                        setSelectedSeriesId(e.target.value);
                        handleResetEpisodeForm();
                      }}
                      className={`w-full px-3.5 py-2.5 rounded-xl font-bold text-xs sm:text-sm focus:outline-none focus:border-amber-400 cursor-pointer border ${
                        isLight ? 'bg-white border-slate-300 text-slate-900 shadow-sm' : 'bg-zinc-950 border-zinc-700 text-white'
                      }`}
                    >
                      {filteredSeriesList.length === 0 ? (
                        <option value="">គ្មានរឿងភាគក្នុងផ្នែកនេះទេ</option>
                      ) : (
                        Object.keys(groupedSeriesBySection)
                          .filter(cat => selectedSection === 'all' || cat === selectedSection)
                          .map(cat => (
                            <optgroup key={`optgrp-${cat}`} label={`--- ផ្នែក៖ ${cat} ---`}>
                              {groupedSeriesBySection[cat].map(s => (
                                <option key={s.id} value={s.id}>
                                  {s.title} ({toKhmerNum(s.episodes?.length || 0)} ភាគ)
                                </option>
                              ))}
                            </optgroup>
                          ))
                      )}
                    </select>
                  </div>

                  {/* Search Series Input */}
                  <div>
                    <label className={`block text-[11px] font-bold mb-1 ${isLight ? 'text-slate-700' : 'text-zinc-300'}`}>
                      ស្វែងរករឿងតាមឈ្មោះ៖
                    </label>
                    <div className="relative">
                      <input
                        type="text"
                        value={seriesSearchQuery}
                        onChange={(e) => setSeriesSearchQuery(e.target.value)}
                        placeholder="វាយបញ្ចូលចំណងជើងរឿង..."
                        className={`w-full pl-9 pr-3 py-2.5 rounded-xl text-xs font-bold focus:outline-none focus:border-amber-400 border ${
                          isLight ? 'bg-white border-slate-300 text-slate-900 placeholder:text-slate-400' : 'bg-zinc-950 border-zinc-700 text-white'
                        }`}
                      />
                      <Search className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
                    </div>
                  </div>

                </div>

                {/* Visual Series Poster Grid Cards (Click poster to pick series) */}
                {showVisualPicker && (
                  <div className="pt-2 border-t border-slate-200 dark:border-zinc-800">
                    <div className="text-[11px] font-bold text-slate-600 dark:text-zinc-400 mb-2">
                      ចុចលើរូប Poster ខាងក្រោមដើម្បីជ្រើសរើសរឿង៖
                    </div>

                    {filteredSeriesList.length === 0 ? (
                      <div className="p-4 text-center text-xs text-slate-500">
                        គ្មានរឿងភាគក្នុងផ្នែកនេះទេ
                      </div>
                    ) : (
                      <div className="grid grid-cols-2 xs:grid-cols-3 sm:grid-cols-4 md:grid-cols-6 gap-2.5 max-h-56 overflow-y-auto p-1 scrollbar-thin">
                        {filteredSeriesList.map((s) => {
                          const isSelected = selectedSeriesId === s.id;
                          const sectionTag = resolveSeriesSection(s);
                          return (
                            <button
                              key={`visual-card-${s.id}`}
                              type="button"
                              onClick={() => {
                                setSelectedSeriesId(s.id);
                                handleResetEpisodeForm();
                              }}
                              className={`p-1.5 rounded-none text-left transition-all cursor-pointer border flex flex-col items-center group relative overflow-hidden ${
                                isSelected
                                  ? 'bg-amber-500/15 border-amber-500 ring-2 ring-amber-400/50 scale-[1.02]'
                                  : isLight
                                    ? 'bg-slate-100 hover:bg-slate-200 border-slate-200 text-slate-900'
                                    : 'bg-zinc-950/80 hover:bg-zinc-800/80 border-zinc-800 text-white'
                              }`}
                            >
                              <div className="w-full aspect-[2/3] rounded-none overflow-hidden relative bg-slate-200 dark:bg-zinc-900 border border-slate-300 dark:border-zinc-700">
                                {s.coverUrl ? (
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
                                ) : (
                                  <div className="w-full h-full flex items-center justify-center text-zinc-500 text-xs font-bold">
                                    No Image
                                  </div>
                                )}
                                
                                {isSelected && (
                                  <div className="absolute top-1 right-1 w-5 h-5 rounded-full bg-amber-500 text-zinc-950 flex items-center justify-center shadow-md">
                                    <Check className="w-3.5 h-3.5 stroke-[3]" />
                                  </div>
                                )}

                                <div className="absolute bottom-1 left-1 px-1.5 py-0.5 rounded bg-black/70 text-white text-[9px] font-black font-sans">
                                  {toKhmerNum(s.episodes?.length || 0)} ភាគ
                                </div>
                              </div>

                              <div className="w-full mt-1.5 text-center">
                                <div className={`text-[11px] font-black truncate ${
                                  isSelected ? 'text-amber-600 dark:text-amber-400' : isLight ? 'text-slate-900' : 'text-white'
                                }`}>
                                  {s.title}
                                </div>
                                <div className="text-[9px] text-amber-600 dark:text-amber-400 font-extrabold truncate">
                                  {sectionTag}
                                </div>
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}

              </div>

              {/* Episode Add / Edit Form */}
              <div className={`p-4 sm:p-5 rounded-2xl border space-y-4 ${
                isLight ? 'bg-white border-slate-300 shadow-sm' : 'bg-zinc-900/60 border-zinc-800'
              }`}>
                <div className="flex items-center justify-between border-b pb-3 border-slate-200 dark:border-zinc-800">
                  <h3 className={`text-xs sm:text-sm font-black uppercase tracking-wider flex items-center gap-2 ${
                    isLight ? 'text-slate-900' : 'text-white'
                  }`}>
                    {activeTab === 'server_khmer' ? <span className="text-base">🇰🇭</span> : <span className="text-base">🇬🇧</span>}
                    <span>
                      {editingEpisode 
                        ? `កែប្រែភាគទី ${editingEpisode.episodeNumber} (${activeTab === 'server_khmer' ? 'Server ខ្មែរ' : 'Server អង់គ្លេស'})` 
                        : `បញ្ចូលភាគថ្មីសម្រាប់ "${currentSeries?.title || 'រឿងនេះ'}" (${activeTab === 'server_khmer' ? 'Server ខ្មែរ' : 'Server អង់គ្លេស'})`
                      }
                    </span>
                  </h3>

                  {editingEpisode && (
                    <button
                      type="button"
                      onClick={handleResetEpisodeForm}
                      className="text-xs text-amber-600 dark:text-amber-400 hover:underline font-bold"
                    >
                      + បង្កើតភាគថ្មីជំនួសវិញ
                    </button>
                  )}
                </div>

                {/* Direct Video File Upload Box */}
                <div className={`p-3.5 rounded-xl border border-dashed space-y-2 ${
                  isLight ? 'bg-slate-100 border-slate-300' : 'bg-zinc-950 border-zinc-700'
                }`}>
                  <label className={`block text-xs font-bold ${isLight ? 'text-slate-800' : 'text-zinc-300'}`}>
                    📁 ជ្រើសរើសឯកសារវីដេអូពីកុំព្យូទ័រ/ទូរស័ព្ទ Upload ផ្ទាល់ចូល Server:
                  </label>
                  <div className="flex flex-col sm:flex-row items-center gap-2.5">
                    <input 
                      type="file"
                      accept="video/*"
                      onChange={(e) => setSelectedFile(e.target.files?.[0] || null)}
                      className="w-full text-xs text-slate-600 dark:text-zinc-400 file:mr-3 file:py-2 file:px-3 file:rounded-xl file:border-0 file:text-xs file:font-black file:bg-amber-500/20 file:text-amber-700 dark:file:text-amber-400 hover:file:bg-amber-500/30 cursor-pointer"
                    />
                    <button
                      type="button"
                      disabled={!selectedFile || isUploading}
                      onClick={() => handleFileUpload(activeTab === 'server_khmer' ? 'khmer' : 'english')}
                      className="w-full sm:w-auto px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-zinc-950 font-black text-xs transition-all cursor-pointer disabled:opacity-50 flex items-center justify-center gap-2 shrink-0 shadow-sm"
                    >
                      {isUploading ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
                      <span>{isUploading ? 'កំពុង Upload...' : `Upload ចូល Server ${activeTab === 'server_khmer' ? 'ខ្មែរ' : 'អង់គ្លេស'}`}</span>
                    </button>
                  </div>

                  {isUploading && (
                    <div className="w-full bg-slate-300 dark:bg-zinc-800 rounded-full h-2 overflow-hidden mt-2">
                      <div className="bg-amber-500 h-full transition-all duration-300" style={{ width: `${uploadProgress}%` }} />
                    </div>
                  )}
                </div>

                {/* Video Link Form */}
                <form onSubmit={handleSaveEpisode} className="space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                    <div>
                      <label className={`block text-xs font-bold mb-1 ${isLight ? 'text-slate-800' : 'text-zinc-300'}`}>លេខភាគ (ឧ. 1 ឬ 1-19)</label>
                      <input 
                        type="text"
                        required
                        value={epNumber}
                        onChange={(e) => {
                          const val = e.target.value;
                          setEpNumber(val);
                          if (!epTitle || /^ភាគ(?:ទី)?\s*[០-៩0-9\s\-–—~ដល់to]*$/i.test(epTitle.trim())) {
                            setEpTitle(formatEpisodeInputToTitle(val, 1));
                          }
                        }}
                        placeholder="ឧ. 1 ឬ ១-១៩"
                        className={`w-full px-3 py-2 rounded-xl font-bold text-xs focus:outline-none focus:border-amber-400 border ${
                          isLight ? 'bg-white border-slate-300 text-slate-900' : 'bg-zinc-950 border-zinc-800 text-white'
                        }`}
                      />
                    </div>

                    <div>
                      <label className={`block text-xs font-bold mb-1 ${isLight ? 'text-slate-800' : 'text-zinc-300'}`}>រដូវកាល (ឧ. 0, 1, ១-២)</label>
                      <input 
                        type="text"
                        value={epSeason}
                        onChange={(e) => setEpSeason(e.target.value)}
                        placeholder="0 ឬ ១-២"
                        className={`w-full px-3 py-2 rounded-xl font-bold text-xs focus:outline-none focus:border-amber-400 border ${
                          isLight ? 'bg-white border-slate-300 text-slate-900' : 'bg-zinc-950 border-zinc-800 text-white'
                        }`}
                      />
                    </div>

                    <div className="sm:col-span-2">
                      <label className={`block text-xs font-bold mb-1 ${isLight ? 'text-slate-800' : 'text-zinc-300'}`}>ចំណងជើងភាគ (ឧ. ភាគទី ១ ឬ ភាគ១-១៩)</label>
                      <input 
                        type="text"
                        required
                        value={epTitle}
                        onChange={(e) => {
                          const val = e.target.value;
                          setEpTitle(val);
                          const rangeText = extractEpisodeRangeText({ title: val });
                          if (rangeText) {
                            setEpNumber(rangeText);
                          } else {
                            const parsed = parseEpisodeNumberFromTitle(val);
                            if (parsed !== null && parsed > 0) {
                              setEpNumber(parsed);
                            }
                          }
                        }}
                        placeholder="ឧ. ភាគទី ១ ឬ ភាគ១-១៩"
                        className={`w-full px-3 py-2 rounded-xl font-bold text-xs focus:outline-none focus:border-amber-400 font-sans border ${
                          isLight ? 'bg-white border-slate-300 text-slate-900' : 'bg-zinc-950 border-zinc-800 text-white'
                        }`}
                      />
                    </div>
                  </div>

                  {/* Khmer Server Video Link */}
                  <div>
                    <label className="block text-xs font-bold text-amber-600 dark:text-amber-400 mb-1 flex items-center gap-1">
                      <span>🇰🇭 តំណភ្ជាប់វីដេអូ Server ខ្មែរ (Video URL / YouTube / OK.ru / Dailymotion / Drive)</span>
                    </label>
                    <input 
                      type="text"
                      value={epKhmerUrl}
                      onChange={(e) => setEpKhmerUrl(e.target.value)}
                      placeholder="https://..."
                      className={`w-full px-3 py-2.5 rounded-xl font-mono text-xs focus:outline-none focus:border-amber-400 border ${
                        isLight ? 'bg-white border-slate-300 text-slate-900' : 'bg-zinc-950 border-amber-500/30 text-white'
                      }`}
                    />
                  </div>

                  {/* English Server Video Link */}
                  <div>
                    <label className="block text-xs font-bold text-cyan-600 dark:text-cyan-400 mb-1 flex items-center gap-1">
                      <span>🇬🇧 តំណភ្ជាប់វីដេអូ Server អង់គ្លេស (English Dubbed / Subtitle Link)</span>
                    </label>
                    <input 
                      type="text"
                      value={epEnglishUrl}
                      onChange={(e) => setEpEnglishUrl(e.target.value)}
                      placeholder="https://..."
                      className={`w-full px-3 py-2.5 rounded-xl font-mono text-xs focus:outline-none focus:border-cyan-400 border ${
                        isLight ? 'bg-white border-slate-300 text-slate-900' : 'bg-zinc-950 border-cyan-500/30 text-white'
                      }`}
                    />
                  </div>

                  <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-200 dark:border-zinc-800">
                    {editingEpisode && (
                      <button
                        type="button"
                        onClick={handleResetEpisodeForm}
                        className={`px-4 py-2 rounded-xl font-bold text-xs cursor-pointer ${
                          isLight ? 'bg-slate-200 hover:bg-slate-300 text-slate-800' : 'bg-zinc-800 hover:bg-zinc-700 text-zinc-300'
                        }`}
                      >
                        បោះបង់
                      </button>
                    )}
                    <button
                      type="submit"
                      disabled={isSubmitting}
                      className="px-6 py-2.5 rounded-xl bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 hover:to-amber-500 text-zinc-950 font-black text-xs shadow-lg transition-all cursor-pointer flex items-center gap-2"
                    >
                      {isSubmitting ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
                      <span>{editingEpisode ? 'រក្សាទុកការកែប្រែ' : '+ បញ្ចូលភាគនេះ'}</span>
                    </button>
                  </div>
                </form>
              </div>

              {/* Episodes List Table for Selected Series */}
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className={`text-xs sm:text-sm font-black uppercase tracking-wider flex items-center gap-2 ${
                    isLight ? 'text-slate-900' : 'text-white'
                  }`}>
                    <Tv className="w-4 h-4 text-amber-500" />
                    <span>បញ្ជីភាគទាំងអស់ក្នុងរឿងនេះ ({toKhmerNum(currentSeries?.episodes?.length || 0)} ភាគ)</span>
                  </h3>
                </div>

                <div className={`border rounded-2xl overflow-hidden divide-y ${
                  isLight ? 'bg-white border-slate-300 divide-slate-200' : 'bg-zinc-900/60 border-zinc-800 divide-zinc-800'
                }`}>
                  {(!currentSeries?.episodes || currentSeries.episodes.length === 0) ? (
                    <div className="p-6 text-center text-slate-500 text-xs">
                      រឿងភាគនេះមិនទាន់មានភាគនៅឡើយទេ
                    </div>
                  ) : (
                    [...currentSeries.episodes].sort((a, b) => (Number(a.episodeNumber) || 0) - (Number(b.episodeNumber) || 0)).map((ep) => {
                      const hasEnglish = Boolean(ep.serverEnglishUrl || ep.videoUrlEn);
                      const hasKhmer = Boolean(ep.serverKhmerUrl || (ep.videoUrl && ep.videoUrl !== (ep.serverEnglishUrl || ep.videoUrlEn)));

                      return (
                        <div 
                          key={`admin-ep-row-${ep.episodeNumber}`}
                          className={`p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-colors ${
                            isLight ? 'hover:bg-slate-50' : 'hover:bg-zinc-800/40'
                          }`}
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <div className={`w-9 h-9 rounded-xl border flex items-center justify-center font-black text-xs shrink-0 ${
                              isLight ? 'bg-slate-100 border-slate-300 text-amber-700' : 'bg-zinc-950 border-zinc-800 text-amber-400'
                            }`}>
                              {toKhmerNum(ep.episodeNumber)}
                            </div>
                            <div className="min-w-0">
                              <div className={`text-xs font-bold truncate ${isLight ? 'text-slate-900' : 'text-white'}`}>
                                {formatEpisodeLabel(ep)}
                              </div>
                              <div className="flex items-center gap-2 mt-1">
                                <span className={`px-2 py-0.5 rounded text-[9.5px] font-black border flex items-center gap-1 ${
                                  hasKhmer ? 'bg-amber-500/15 border-amber-500/30 text-amber-600 dark:text-amber-400' : 'bg-slate-100 border-slate-200 text-slate-400 dark:bg-zinc-800 dark:border-zinc-700 dark:text-zinc-500'
                                }`}>
                                  <span>🇰🇭 Khmer:</span>
                                  <span>{hasKhmer ? 'មានវីដេអូ' : 'មិនទាន់មាន'}</span>
                                </span>

                                <span className={`px-2 py-0.5 rounded text-[9.5px] font-black border flex items-center gap-1 ${
                                  hasEnglish ? 'bg-cyan-500/15 border-cyan-500/30 text-cyan-600 dark:text-cyan-400' : 'bg-slate-100 border-slate-200 text-slate-400 dark:bg-zinc-800 dark:border-zinc-700 dark:text-zinc-500'
                                }`}>
                                  <span>🇬🇧 English:</span>
                                  <span>{hasEnglish ? 'មានវីដេអូ' : 'មិនទាន់មាន'}</span>
                                </span>
                              </div>
                            </div>
                          </div>

                          <div className="flex items-center gap-2 self-end sm:self-auto shrink-0">
                            <button
                              type="button"
                              onClick={() => handleEditEpisodeClick(ep)}
                              className="px-3 py-1.5 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 text-amber-700 dark:text-amber-300 text-xs font-bold transition-all cursor-pointer flex items-center gap-1"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                              <span>កែប្រែ</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => handleDeleteEpisode(ep.episodeNumber)}
                              className="px-2.5 py-1.5 rounded-xl bg-red-500/20 hover:bg-red-500/30 border border-red-500/40 text-red-600 dark:text-red-400 text-xs font-bold transition-all cursor-pointer"
                              title="លុបភាគនេះ"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>

            </div>
          )}

          {/* TAB 3: SERIES MANAGEMENT (ADD / EDIT / DELETE SERIES) */}
          {activeTab === 'series_manage' && (
            <div className="space-y-6">
              <div className="flex items-center justify-between">
                <h3 className={`text-xs sm:text-sm font-black uppercase tracking-wider ${isLight ? 'text-slate-900' : 'text-white'}`}>
                  បញ្ជីរឿងភាគទាំងអស់ ({toKhmerNum(seriesList.length)})
                </h3>
                <button
                  type="button"
                  onClick={handleStartCreateSeries}
                  className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-zinc-950 font-black text-xs transition-all cursor-pointer flex items-center gap-1.5 shadow-md"
                >
                  <Plus className="w-4 h-4" />
                  <span>+ បង្កើតរឿងភាគថ្មី</span>
                </button>
              </div>

              {/* Add / Edit Series Form */}
              {showAddSeriesForm && (
                <div className={`p-4 sm:p-5 rounded-2xl border space-y-4 animate-fade-in ${
                  isLight ? 'bg-white border-amber-500/50 shadow-md' : 'bg-zinc-900 border border-amber-500/40'
                }`}>
                  <div className="flex items-center justify-between border-b pb-3 border-slate-200 dark:border-zinc-800">
                    <h4 className="text-xs sm:text-sm font-black text-amber-600 dark:text-amber-400">
                      {editingSeriesObj ? `កែប្រែរឿង "${editingSeriesObj.title}"` : 'បង្កើតរឿងភាគថ្មី'}
                    </h4>
                    <button onClick={() => setShowAddSeriesForm(false)} className="text-slate-500 hover:text-slate-900">✕</button>
                  </div>

                   <form onSubmit={handleSaveSeries} className="space-y-3.5">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className={`block text-xs font-bold mb-1 ${isLight ? 'text-slate-800' : 'text-zinc-300'}`}>
                          ចំណងជើងរឿងភាគ
                        </label>
                        <input 
                          type="text"
                          required
                          value={seriesTitle}
                          onChange={(e) => setSeriesTitle(e.target.value)}
                          placeholder="ឧ. ស្តេចត្រាញ់យុទ្ធសិល្ប៍"
                          className={`w-full px-3 py-2 rounded-xl text-xs font-bold focus:outline-none focus:border-amber-400 border ${
                            isLight ? 'bg-white border-slate-300 text-slate-900' : 'bg-zinc-950 border-zinc-800 text-white'
                          }`}
                        />
                      </div>

                      {/* Explicit Domain Selection */}
                      <div>
                        <label className={`block text-xs font-bold mb-1 ${isLight ? 'text-slate-800' : 'text-zinc-300'}`}>
                          ផ្នែកមេ (Main Domain / Tab)
                        </label>
                        <select
                          value={seriesDomain}
                          onChange={(e) => {
                            const dom = e.target.value as DomainTab;
                            setSeriesDomain(dom);
                            const defaultCat = DOMAIN_STANDARD_CATEGORIES[dom]?.[0] || 'រឿងភាគទូទៅ';
                            setSeriesCategory(defaultCat);
                            setIsCustomCategory(false);
                          }}
                          className={`w-full px-3 py-2 rounded-xl text-xs font-bold focus:outline-none focus:border-amber-400 border cursor-pointer ${
                            isLight ? 'bg-white border-slate-300 text-slate-900' : 'bg-zinc-950 border-zinc-800 text-white'
                          }`}
                        >
                          <option value="movie">🎬 Multiple Movie (ភាពយន្តខ្នាតធំ)</option>
                          <option value="series">📺 រឿងភាគនិយាយខ្មែរ (Series)</option>
                          <option value="anime">🎌 Anime (គំនូរជីវចលជប៉ុន)</option>
                          <option value="donghua">☯️ Donghua (គំនូរជីវចលចិន)</option>
                          <option value="recap">🎙️ Recap (សម្រាយរឿង)</option>
                          <option value="ai">🤖 AI Story (រឿង AI)</option>
                        </select>
                      </div>

                      {/* SELECT DROP-DOWN FOR SECTION CATEGORY */}
                      <div className="sm:col-span-2">
                        <label className={`block text-xs font-bold mb-1 ${isLight ? 'text-slate-800' : 'text-zinc-300'}`}>
                          ជ្រើសរើសផ្នែករឿង (Section / Category)
                        </label>
                        <select
                          value={isCustomCategory ? 'custom' : seriesCategory}
                          onChange={(e) => {
                            const val = e.target.value;
                            if (val === 'custom') {
                              setIsCustomCategory(true);
                              setSeriesCategory('');
                            } else {
                              setIsCustomCategory(false);
                              setSeriesCategory(val);
                            }
                          }}
                          className={`w-full px-3 py-2 rounded-xl text-xs font-bold focus:outline-none focus:border-amber-400 border cursor-pointer ${
                            isLight ? 'bg-white border-slate-300 text-slate-900' : 'bg-zinc-950 border-zinc-800 text-white'
                          }`}
                        >
                          {(DOMAIN_STANDARD_CATEGORIES[seriesDomain] || []).map((cat) => (
                            <option key={cat} value={cat}>{cat}</option>
                          ))}
                          <option value="custom">✏️ ផ្សេងៗ (បញ្ចូលផ្នែកផ្ទាល់ខ្លួន...)</option>
                        </select>

                        {/* Custom Category Input field */}
                        {isCustomCategory && (
                          <input 
                            type="text"
                            required
                            value={seriesCategory}
                            onChange={(e) => setSeriesCategory(e.target.value)}
                            placeholder="វាយបញ្ចូលឈ្មោះផ្នែកថ្មី..."
                            className={`w-full mt-2 px-3 py-2 rounded-xl text-xs font-bold focus:outline-none focus:border-amber-400 border ${
                              isLight ? 'bg-white border-slate-300 text-slate-900' : 'bg-zinc-950 border-zinc-800 text-white'
                            }`}
                          />
                        )}
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div className="sm:col-span-2">
                        <label className={`block text-xs font-bold mb-1 ${isLight ? 'text-slate-800' : 'text-zinc-300'}`}>
                          តំណភ្ជាប់រូប Poster / Cover Image URL
                        </label>
                        <input 
                          type="text"
                          value={seriesCoverUrl}
                          onChange={(e) => setSeriesCoverUrl(e.target.value)}
                          placeholder="https://..."
                          className={`w-full px-3 py-2 rounded-xl font-mono text-xs focus:outline-none focus:border-amber-400 border ${
                            isLight ? 'bg-white border-slate-300 text-slate-900' : 'bg-zinc-950 border-zinc-800 text-white'
                          }`}
                        />
                      </div>

                      <div>
                        <label className={`block text-xs font-bold mb-1 ${isLight ? 'text-slate-800' : 'text-zinc-300'}`}>
                          រដូវកាលទី (ឧ. 0, 1, ឬ ១-២)
                        </label>
                        <input 
                          type="text"
                          value={seriesSeason}
                          onChange={(e) => setSeriesSeason(e.target.value)}
                          placeholder="0 ឬ រដូវកាលទី១-២"
                          className={`w-full px-3 py-2 rounded-xl text-xs font-bold focus:outline-none focus:border-amber-400 border ${
                            isLight ? 'bg-white border-slate-300 text-slate-900' : 'bg-zinc-950 border-zinc-800 text-white'
                          }`}
                        />
                      </div>
                    </div>

                    {/* Dedicated Sub-genre Selector */}
                    <div className={`p-3 rounded-xl border ${
                      isLight ? 'bg-amber-50/60 border-amber-200' : 'bg-zinc-950/70 border-zinc-800'
                    }`}>
                      <div className="flex items-center justify-between mb-2">
                        <label className={`block text-xs font-bold ${isLight ? 'text-amber-950 font-black' : 'text-amber-400'}`}>
                          🏷️ ប្រភេទរង (Sub-genre ទាំង ៩)
                        </label>
                        <span className={`text-[10px] font-bold ${isLight ? 'text-slate-600' : 'text-zinc-400'}`}>
                          {seriesSubGenre ? `បានជ្រើស៖ ${seriesSubGenre}` : 'ជ្រើសរើសប្រភេទរង (ស្រេចចិត្ត)'}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5 flex-wrap">
                        {KHMER_SUB_GENRES.filter(g => g !== 'ទាំងអស់').map((g) => {
                          const isSelected = seriesSubGenre === g || seriesSubGenres.includes(g);
                          return (
                            <button
                              key={`modal-subgenre-${g}`}
                              type="button"
                              onClick={() => {
                                if (isSelected) {
                                  setSeriesSubGenre('');
                                  setSeriesSubGenres(prev => prev.filter(x => x !== g));
                                } else {
                                  setSeriesSubGenre(g);
                                  setSeriesSubGenres(prev => prev.includes(g) ? prev : [...prev, g]);
                                }
                              }}
                              className={`px-2.5 py-1 rounded-lg text-xs font-bold border transition-all cursor-pointer flex items-center gap-1 ${
                                isSelected
                                  ? 'bg-amber-500 text-black border-amber-400 font-black shadow-sm ring-1 ring-amber-300'
                                  : isLight
                                    ? 'bg-white hover:bg-slate-100 text-slate-700 border-slate-300'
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

                    <div>
                      <label className={`block text-xs font-bold mb-1 ${isLight ? 'text-slate-800' : 'text-zinc-300'}`}>
                        ការពិពណ៌នារឿង (Description)
                      </label>
                      <textarea 
                        rows={3}
                        value={seriesDesc}
                        onChange={(e) => setSeriesDesc(e.target.value)}
                        placeholder="ការរៀបរាប់អំពីសាច់រឿង..."
                        className={`w-full px-3 py-2 rounded-xl text-xs focus:outline-none focus:border-amber-400 font-sans border ${
                          isLight ? 'bg-white border-slate-300 text-slate-900' : 'bg-zinc-950 border-zinc-800 text-white'
                        }`}
                      />
                    </div>

                    {/* Desktop Episode Layout Selector */}
                    <div className={`p-3 rounded-xl border ${
                      isLight ? 'bg-amber-50/50 border-amber-200' : 'bg-zinc-950/60 border-amber-500/20'
                    }`}>
                      <label className={`block text-xs font-black mb-2 flex items-center justify-between ${
                        isLight ? 'text-amber-900' : 'text-amber-400'
                      }`}>
                        <span>🖥️ ទម្រង់បង្ហាញបញ្ជីភាគលើកុំព្យូទ័រ (Desktop Episode Layout)</span>
                        <span className="text-[10px] font-normal text-zinc-400">ជ្រើសរើសទម្រង់សម្រាប់រឿងនេះ</span>
                      </label>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                        <button
                          type="button"
                          onClick={() => setSeriesEpisodeLayout('playlist')}
                          className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer flex items-center gap-2.5 ${
                            seriesEpisodeLayout === 'playlist'
                              ? isLight 
                                ? 'bg-amber-500 text-zinc-950 border-amber-600 shadow-sm ring-2 ring-amber-400/50' 
                                : 'bg-amber-500/20 text-white border-amber-400 shadow-[0_0_12px_rgba(245,158,11,0.25)] ring-2 ring-amber-400/50'
                              : isLight
                                ? 'bg-white hover:bg-slate-100 text-slate-700 border-slate-300'
                                : 'bg-zinc-900 hover:bg-zinc-800 text-zinc-300 border-zinc-800'
                          }`}
                        >
                          <div className="w-8 h-8 rounded-lg bg-black/20 flex items-center justify-center shrink-0 text-base">
                            📑
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="text-xs font-black">ទម្រង់បច្ចុប្បន្ន (Playlist)</div>
                            <div className={`text-[10px] truncate ${seriesEpisodeLayout === 'playlist' ? (isLight ? 'text-zinc-800 font-bold' : 'text-zinc-300') : 'text-zinc-400'}`}>
                              បញ្ជីមានរូបភាព & ឈ្មោះភាគ
                            </div>
                          </div>
                          {seriesEpisodeLayout === 'playlist' && (
                            <Check className="w-4 h-4 text-amber-300 shrink-0" />
                          )}
                        </button>

                        <button
                          type="button"
                          onClick={() => setSeriesEpisodeLayout('grid')}
                          className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer flex items-center gap-2.5 ${
                            seriesEpisodeLayout === 'grid'
                              ? isLight 
                                ? 'bg-amber-500 text-zinc-950 border-amber-600 shadow-sm ring-2 ring-amber-400/50' 
                                : 'bg-amber-500/20 text-white border-amber-400 shadow-[0_0_12px_rgba(245,158,11,0.25)] ring-2 ring-amber-400/50'
                              : isLight
                                ? 'bg-white hover:bg-slate-100 text-slate-700 border-slate-300'
                                : 'bg-zinc-900 hover:bg-zinc-800 text-zinc-300 border-zinc-800'
                          }`}
                        >
                          <div className="w-8 h-8 rounded-lg bg-black/20 flex items-center justify-center shrink-0 text-base">
                            🔲
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="text-xs font-black">ទម្រង់លេខភាគ (Grid)</div>
                            <div className={`text-[10px] truncate ${seriesEpisodeLayout === 'grid' ? (isLight ? 'text-zinc-800 font-bold' : 'text-zinc-300') : 'text-zinc-400'}`}>
                              ក្រឡាចត្រង្គប៊ូតុង [ 1 ] [ 2 ]...
                            </div>
                          </div>
                          {seriesEpisodeLayout === 'grid' && (
                            <Check className="w-4 h-4 text-amber-300 shrink-0" />
                          )}
                        </button>

                        <button
                          type="button"
                          onClick={() => setSeriesEpisodeLayout('none')}
                          className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer flex items-center gap-2.5 ${
                            seriesEpisodeLayout === 'none'
                              ? isLight 
                                ? 'bg-amber-500 text-zinc-950 border-amber-600 shadow-sm ring-2 ring-amber-400/50' 
                                : 'bg-amber-500/20 text-white border-amber-400 shadow-[0_0_12px_rgba(245,158,11,0.25)] ring-2 ring-amber-400/50'
                              : isLight
                                ? 'bg-white hover:bg-slate-100 text-slate-700 border-slate-300'
                                : 'bg-zinc-900 hover:bg-zinc-800 text-zinc-300 border-zinc-800'
                          }`}
                        >
                          <div className="w-8 h-8 rounded-lg bg-black/20 flex items-center justify-center shrink-0 text-base">
                            🚫
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="text-xs font-black">គ្មានភាគ (None / Movie)</div>
                            <div className={`text-[10px] truncate ${seriesEpisodeLayout === 'none' ? (isLight ? 'text-zinc-800 font-bold' : 'text-zinc-300') : 'text-zinc-400'}`}>
                              លាក់បញ្ជីភាគ បង្ហាញតែ Server & រឿង
                            </div>
                          </div>
                          {seriesEpisodeLayout === 'none' && (
                            <Check className="w-4 h-4 text-amber-300 shrink-0" />
                          )}
                        </button>
                      </div>
                    </div>

                    <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200 dark:border-zinc-800">
                      <button
                        type="button"
                        onClick={() => setShowAddSeriesForm(false)}
                        className={`px-4 py-2 rounded-xl text-xs font-bold cursor-pointer ${
                          isLight ? 'bg-slate-200 hover:bg-slate-300 text-slate-800' : 'bg-zinc-800 hover:bg-zinc-700 text-zinc-300'
                        }`}
                      >
                        បោះបង់
                      </button>
                      <button
                        type="submit"
                        disabled={isSubmitting}
                        className="px-6 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-zinc-950 font-black text-xs cursor-pointer shadow-sm"
                      >
                        {isSubmitting ? 'កំពុងរក្សាទុក...' : 'រក្សាទុក'}
                      </button>
                    </div>
                  </form>
                </div>
              )}

              {/* Series List Grid */}
              <div className="grid grid-cols-1 xs:grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
                {seriesList.map((s) => {
                  const sec = resolveSeriesSection(s);
                  return (
                    <div key={s.id} className={`p-3 rounded-xl border flex flex-col justify-between space-y-2 ${
                      isLight ? 'bg-white border-slate-300 shadow-sm' : 'bg-zinc-900 border-zinc-800'
                    }`}>
                      <div className="flex items-center gap-2.5">
                        {s.coverUrl && (
                          <img 
                            src={getCachedOrInitialImageSrc(s.coverUrl) || undefined} 
                            alt={s.title} 
                            className="w-12 h-16 rounded-lg object-cover border border-amber-500/30 shrink-0"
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
                        )}
                        <div className="min-w-0 flex-1">
                          <div className={`text-xs font-black truncate ${isLight ? 'text-slate-900' : 'text-white'}`}>{s.title}</div>
                          <div className="text-[10px] text-amber-600 dark:text-amber-400 font-bold mt-0.5">{toKhmerNum(s.episodes?.length || 0)} ភាគ</div>
                          <div className="flex items-center gap-1 mt-0.5 flex-wrap">
                            <span className="text-[9px] text-slate-500 dark:text-zinc-400 font-extrabold uppercase">ផ្នែក៖ {sec}</span>
                            <span className={`text-[8.5px] px-1.5 py-0.2 rounded font-extrabold ${
                              s.episodeLayout === 'none'
                                ? 'bg-rose-500/15 text-rose-400 border border-rose-500/30'
                                : s.episodeLayout === 'grid'
                                  ? 'bg-cyan-500/15 text-cyan-400 border border-cyan-500/30'
                                  : 'bg-amber-500/15 text-amber-400 border border-amber-500/30'
                            }`}>
                              {s.episodeLayout === 'none' ? '🚫 គ្មានភាគ' : s.episodeLayout === 'grid' ? '🔲 លេខភាគ' : '📑 Playlist'}
                            </span>
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 pt-2 border-t border-slate-200 dark:border-zinc-800">
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedSeriesId(s.id);
                            setActiveTab('server_khmer');
                          }}
                          className={`flex-1 py-1 rounded-lg text-[10px] font-bold transition-all text-center ${
                            isLight ? 'bg-slate-100 hover:bg-amber-500/20 text-slate-800' : 'bg-zinc-800 hover:bg-amber-500/20 text-amber-300'
                          }`}
                        >
                          + បន្ថែមភាគ
                        </button>

                        <button
                          type="button"
                          onClick={() => handleStartEditSeries(s)}
                          className="p-1.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 text-amber-700 dark:text-amber-300 text-[10px] transition-all"
                          title="កែប្រែព័ត៌មានរឿង"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>

                        <button
                          type="button"
                          onClick={() => handleDeleteSeries(s.id)}
                          className="p-1.5 rounded-lg bg-red-500/20 hover:bg-red-500/30 text-red-600 dark:text-red-400 text-[10px] transition-all"
                          title="លុបរឿង"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>

            </div>
          )}

          {/* TAB 4: VIP PURCHASE & PAYMENT HISTORY */}
          {activeTab === 'vip_history' && (
            <div className="space-y-5 animate-fade-in">
              {/* Header & Controls */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-200 dark:border-zinc-800">
                <div>
                  <h3 className={`text-xs sm:text-sm font-black uppercase tracking-wider flex items-center gap-2 ${
                    isLight ? 'text-slate-900' : 'text-white'
                  }`}>
                    <Sparkles className="w-4 h-4 text-emerald-500" />
                    <span>ប្រវត្តិទិញ និងទូទាត់ VIP តាមគណនីនីមួយៗ ({toKhmerNum(purchaseHistory.length)})</span>
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-zinc-400 mt-0.5 font-bold">
                    បង្ហាញកំណត់ត្រាទិញ VIP ទាំងគណនីសកម្ម និងផុតកំណត់ រួមជាមួយកូដប្រតិបត្តិការ ABA
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={fetchPurchaseHistory}
                    disabled={isLoadingHistory}
                    className="px-3 py-1.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-300 text-xs font-bold cursor-pointer transition-all flex items-center gap-1.5 shrink-0"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${isLoadingHistory ? 'animate-spin' : ''}`} />
                    <span>ទាញថ្មី</span>
                  </button>

                  <button
                    type="button"
                    onClick={handlePurgeExpiredVips}
                    className="px-3 py-1.5 rounded-xl bg-red-500/20 hover:bg-red-500/30 text-red-600 dark:text-red-400 border border-red-500/30 text-xs font-bold cursor-pointer transition-all flex items-center gap-1.5 shrink-0"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>ជម្រះ VIP ផុតកំណត់</span>
                  </button>
                </div>
              </div>

              {/* Search & Status Filter */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="relative">
                  <input
                    type="text"
                    value={historySearchQuery}
                    onChange={(e) => setHistorySearchQuery(e.target.value)}
                    placeholder="🔍 ស្វែងរកតាម អ៊ីមែល / លេខទូរសព្ទ / កូដប្រតិបត្តិការ ABA..."
                    className={`w-full pl-9 pr-3 py-2 rounded-xl text-xs font-bold focus:outline-none focus:border-emerald-400 border ${
                      isLight ? 'bg-white border-slate-300 text-slate-900' : 'bg-zinc-950 border-zinc-800 text-white'
                    }`}
                  />
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setHistoryStatusFilter('all')}
                    className={`px-3 py-2 rounded-xl text-xs font-bold border transition-all cursor-pointer ${
                      historyStatusFilter === 'all'
                        ? 'bg-emerald-500 text-zinc-950 border-emerald-400 font-black'
                        : isLight ? 'bg-slate-100 border-slate-300 text-slate-700' : 'bg-zinc-950 border-zinc-800 text-zinc-300'
                    }`}
                  >
                    ទាំងអស់
                  </button>
                  <button
                    type="button"
                    onClick={() => setHistoryStatusFilter('active')}
                    className={`px-3 py-2 rounded-xl text-xs font-bold border transition-all cursor-pointer ${
                      historyStatusFilter === 'active'
                        ? 'bg-emerald-500 text-zinc-950 border-emerald-400 font-black'
                        : isLight ? 'bg-slate-100 border-slate-300 text-slate-700' : 'bg-zinc-950 border-zinc-800 text-zinc-300'
                    }`}
                  >
                    🟢 តែសកម្ម (ACTIVE)
                  </button>
                  <button
                    type="button"
                    onClick={() => setHistoryStatusFilter('expired')}
                    className={`px-3 py-2 rounded-xl text-xs font-bold border transition-all cursor-pointer ${
                      historyStatusFilter === 'expired'
                        ? 'bg-red-500 text-white border-red-400 font-black'
                        : isLight ? 'bg-slate-100 border-slate-300 text-slate-700' : 'bg-zinc-950 border-zinc-800 text-zinc-300'
                    }`}
                  >
                    🔴 តែផុតកំណត់ (EXPIRED)
                  </button>
                </div>
              </div>

              {/* Purchase History Table */}
              <div className={`border rounded-2xl overflow-hidden ${
                isLight ? 'bg-white border-slate-300' : 'bg-zinc-900/80 border-zinc-800'
              }`}>
                {(() => {
                  const filtered = sortVipSubscribersNewestFirst(purchaseHistory.filter(item => {
                    const q = historySearchQuery.toLowerCase().trim();
                    const matchQ = !q || 
                      (item.userId || '').toLowerCase().includes(q) ||
                      (item.userEmail || '').toLowerCase().includes(q) ||
                      (item.userName || '').toLowerCase().includes(q) ||
                      (item.transactionCode || '').toLowerCase().includes(q);
                    
                    const isExp = item.status === 'EXPIRED' || (item.expiresAt && new Date() >= new Date(item.expiresAt));
                    const matchStatus = historyStatusFilter === 'all' ||
                      (historyStatusFilter === 'active' && !isExp) ||
                      (historyStatusFilter === 'expired' && isExp);

                    return matchQ && matchStatus;
                  }));

                  if (isLoadingHistory) {
                    return (
                      <div className="p-12 text-center text-xs font-bold text-slate-500 flex items-center justify-center gap-2">
                        <RefreshCw className="w-4 h-4 animate-spin text-emerald-500" />
                        <span>កំពុងទាញយកប្រវត្តិទិញ VIP...</span>
                      </div>
                    );
                  }

                  if (filtered.length === 0) {
                    return (
                      <div className="p-12 text-center text-xs font-bold text-slate-500">
                        មិនមានប្រវត្តិទិញ VIP ត្រូវតាមការស្វែងរកឡើយ
                      </div>
                    );
                  }

                  return (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead>
                          <tr className={`border-b ${isLight ? 'bg-slate-100 border-slate-300 text-slate-800' : 'bg-zinc-950 border-zinc-800 text-zinc-300'}`}>
                            <th className="p-3 font-black w-12">ល.រ</th>
                            <th className="p-3 font-black">គណនី / អ្នកប្រើប្រាស់ (Account)</th>
                            <th className="p-3 font-black">កូដប្រតិបត្តិការ (ABA Tran ID)</th>
                            <th className="p-3 font-black">កាលបរិច្ឆេទជាវ & ផុតកំណត់</th>
                            <th className="p-3 font-black">ស្ថានភាព (Status)</th>
                            <th className="p-3 font-black text-right">សកម្មភាព</th>
                          </tr>
                        </thead>
                        <tbody className={`divide-y ${isLight ? 'divide-slate-200' : 'divide-zinc-800'}`}>
                          {filtered.map((item, idx) => {
                            const isExp = item.status === 'EXPIRED' || (item.expiresAt && new Date() >= new Date(item.expiresAt));
                            const subDate = item.subscribedAt ? new Date(item.subscribedAt).toLocaleString('en-US') : 'N/A';
                            const expDate = item.expiresAt ? new Date(item.expiresAt).toLocaleString('en-US') : 'N/A';

                            return (
                              <tr key={`ph-row-${item.id || idx}`} className={`transition-colors ${isLight ? 'hover:bg-slate-50' : 'hover:bg-zinc-800/40'}`}>
                                <td className="p-3 font-mono font-black text-[11px] text-slate-400">
                                  <span className={idx === 0 ? 'text-emerald-400' : ''}>#{idx + 1}</span>
                                </td>
                                <td className="p-3 font-bold">
                                  <div className="text-emerald-500 font-mono text-[11px]">{item.userEmail || item.userId}</div>
                                  <div className="text-[10px] text-slate-400 font-normal">{item.userName || item.userPhone || 'សមាជិក VIP'}</div>
                                </td>
                                <td className="p-3 font-mono text-[11px] text-amber-500 font-bold">
                                  {item.transactionCode || 'N/A'}
                                </td>
                                <td className="p-3 text-[10.5px]">
                                  <div className="text-slate-700 dark:text-zinc-300 font-mono">ចាប់ផ្ដើម៖ {subDate}</div>
                                  <div className="text-slate-500 dark:text-zinc-400 font-mono">ផុតកំណត់៖ {expDate}</div>
                                </td>
                                <td className="p-3 font-bold">
                                  {isExp ? (
                                    <span className="px-2 py-0.5 rounded-md bg-red-500/15 border border-red-500/30 text-red-500 text-[10px] font-black">
                                      ⌛ ផុតកំណត់ (EXPIRED)
                                    </span>
                                  ) : (
                                    <span className="px-2 py-0.5 rounded-md bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 text-[10px] font-black">
                                      🟢 សកម្ម (ACTIVE VIP)
                                    </span>
                                  )}
                                </td>
                                <td className="p-3 text-right">
                                  <button
                                    type="button"
                                    onClick={() => handleDeletePurchaseRecord(item.id || item.transactionCode)}
                                    className="px-2.5 py-1 rounded-lg bg-red-500/20 hover:bg-red-500/30 text-red-400 border border-red-500/30 text-[10px] font-bold cursor-pointer transition-all"
                                    title="លុបប្រវត្តិនេះ"
                                  >
                                    🗑️ លុបប្រវត្តិ
                                  </button>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  );
                })()}
              </div>
            </div>
          )}

        </div>

      </div>
    </div>
  );
}
