import React, { useState } from 'react';
import { Bookmark, Clock, Play, Trash2, X, Film, Check, AlertCircle } from 'lucide-react';
import { getAbsoluteUrl } from '../interceptor';
import { getCachedOrInitialImageSrc, getNextFallbackImageSrc, markImageAsLoaded } from '../utils/imageCache';
import { toKhmerNum } from '../utils';

interface SavedItem {
  seriesId: string;
  seriesTitle: string;
  coverUrl?: string;
  episodeNumber: number;
  episodeTitle?: string;
  currentTime?: number;
  duration?: number;
  updatedAt?: string;
}

interface SavedAndHistoryModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialTab?: 'bookmarks' | 'history';
  bookmarks: SavedItem[];
  watchHistory: SavedItem[];
  onPlay: (seriesId: string, episodeNumber: number, initialTime?: number) => void;
  onRemoveBookmark: (seriesId: string, episodeNumber: number) => Promise<void> | void;
  onClearBookmarks: () => Promise<void> | void;
  onRemoveHistory: (seriesId: string, episodeNumber: number) => Promise<void> | void;
  onClearHistory: () => Promise<void> | void;
  appTheme: 'light' | 'dark' | 'cosmic';
  userId?: string;
}

export const SavedAndHistoryModal: React.FC<SavedAndHistoryModalProps> = ({
  isOpen,
  onClose,
  initialTab = 'bookmarks',
  bookmarks,
  watchHistory,
  onPlay,
  onRemoveBookmark,
  onClearBookmarks,
  onRemoveHistory,
  onClearHistory,
  appTheme,
  userId
}) => {
  const [activeTab, setActiveTab] = useState<'bookmarks' | 'history'>(initialTab);
  const [confirmClear, setConfirmClear] = useState(false);
  const [feedbackMsg, setFeedbackMsg] = useState('');

  // Keep activeTab in sync if initialTab changes
  React.useEffect(() => {
    setActiveTab(initialTab);
    setConfirmClear(false);
    setFeedbackMsg('');
  }, [initialTab, isOpen]);

  if (!isOpen) return null;

  const currentList = activeTab === 'bookmarks' ? bookmarks : watchHistory;

  const handleClearAll = async () => {
    if (!confirmClear) {
      setConfirmClear(true);
      return;
    }
    if (activeTab === 'bookmarks') {
      await onClearBookmarks();
      setFeedbackMsg('✓ បានសម្អាតវីដេអូដែលបានរក្សាទុកទាំងអស់');
    } else {
      await onClearHistory();
      setFeedbackMsg('✓ បានសម្អាតប្រវត្តិទស្សនាទាំងអស់');
    }
    setConfirmClear(false);
    setTimeout(() => setFeedbackMsg(''), 3000);
  };

  const formatTime = (seconds?: number) => {
    if (!seconds || seconds <= 0) return '0s';
    const mins = Math.floor(seconds / 60);
    const secs = Math.floor(seconds % 60);
    if (mins >= 60) {
      const hrs = Math.floor(mins / 60);
      const remMins = mins % 60;
      return `${hrs}h ${remMins}m`;
    }
    return `${mins}m ${secs}s`;
  };

  return (
    <div
      id="saved-history-modal-overlay"
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-black/85 backdrop-blur-md overflow-hidden animate-fade-in"
    >
      <div
        id="saved-history-modal-container"
        onClick={(e) => e.stopPropagation()}
        className={`w-full max-w-4xl sm:max-w-5xl rounded-3xl shadow-2xl border transition-all duration-300 flex flex-col max-h-[90vh] overflow-hidden ${
          appTheme === 'light'
            ? 'bg-white border-zinc-250 text-zinc-900 shadow-zinc-400/30'
            : appTheme === 'cosmic'
            ? 'bg-[#0a0a24]/95 border-cyan-500/30 text-white shadow-cyan-950/40 backdrop-blur-xl'
            : 'bg-zinc-950/95 border-zinc-800 text-zinc-100 shadow-black/80 backdrop-blur-xl'
        }`}
      >
        {/* Header bar */}
        <div className={`flex items-center justify-between px-5 py-4 border-b ${
          appTheme === 'light' ? 'border-zinc-200' : 'border-zinc-850'
        }`}>
          <div className="flex items-center gap-2.5">
            <div className={`p-2 rounded-2xl ${
              activeTab === 'bookmarks'
                ? 'bg-amber-500/15 text-amber-500 border border-amber-500/30'
                : 'bg-cyan-500/15 text-cyan-400 border border-cyan-500/30'
            }`}>
              {activeTab === 'bookmarks' ? (
                <Bookmark className="w-5 h-5 fill-current" />
              ) : (
                <Clock className="w-5 h-5" />
              )}
            </div>
            <div>
              <h2 className="text-base sm:text-lg font-black font-sans tracking-wide">
                ផ្ទាំងវីដេអូផ្ទាល់ខ្លួន
              </h2>
              <p className="text-[11px] text-zinc-400 font-sans">
                គ្រប់គ្រងវីដេអូដែលបានរក្សាទុក និងប្រវត្តិទស្សនារបស់អ្នក
              </p>
            </div>
          </div>

          <button
            id="saved-history-modal-close-btn"
            onClick={onClose}
            className={`w-8 h-8 rounded-full flex items-center justify-center transition-all cursor-pointer ${
              appTheme === 'light'
                ? 'bg-zinc-100 hover:bg-zinc-200 text-zinc-600'
                : 'bg-zinc-900 hover:bg-zinc-800 text-zinc-400 hover:text-white border border-zinc-800'
            }`}
            title="បិទផ្ទាំង"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Tab switch bar */}
        <div className={`flex items-center justify-between px-5 pt-3 pb-2 border-b ${
          appTheme === 'light' ? 'border-zinc-200 bg-zinc-50' : 'border-zinc-850 bg-zinc-900/40'
        }`}>
          <div className="flex items-center gap-2">
            <button
              id="tab-btn-bookmarks"
              type="button"
              onClick={() => {
                setActiveTab('bookmarks');
                setConfirmClear(false);
              }}
              className={`flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-black font-sans transition-all cursor-pointer ${
                activeTab === 'bookmarks'
                  ? 'bg-amber-500 text-black shadow-md shadow-amber-500/20'
                  : appTheme === 'light'
                  ? 'text-zinc-600 hover:bg-zinc-200/70'
                  : 'text-zinc-400 hover:text-zinc-200 hover:bg-zinc-850'
              }`}
            >
              <Bookmark className={`w-3.5 h-3.5 ${activeTab === 'bookmarks' ? 'fill-current' : ''}`} />
              <span>វីដេអូបានរក្សាទុក</span>
              <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-mono ${
                activeTab === 'bookmarks' ? 'bg-black/20 text-black' : 'bg-zinc-800 text-zinc-300'
              }`}>
                {bookmarks.length}
              </span>
            </button>

            <button
              id="tab-btn-history"
              type="button"
              onClick={() => {
                setActiveTab('history');
                setConfirmClear(false);
              }}
              className={`flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-black font-sans transition-all cursor-pointer ${
                activeTab === 'history'
                  ? 'bg-cyan-500 text-black shadow-md shadow-cyan-500/20'
                  : appTheme === 'light'
                  ? 'text-zinc-600 hover:bg-zinc-200/70'
                  : 'text-zinc-400 hover:text-zinc-200 hover:bg-zinc-850'
              }`}
            >
              <Clock className="w-3.5 h-3.5" />
              <span>ប្រវត្តិទស្សនា</span>
              <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-mono ${
                activeTab === 'history' ? 'bg-black/20 text-black' : 'bg-zinc-800 text-zinc-300'
              }`}>
                {watchHistory.length}
              </span>
            </button>
          </div>

          {/* Clear Action Button */}
          {currentList.length > 0 && (
            <button
              type="button"
              onClick={handleClearAll}
              className={`px-3 py-1.5 rounded-xl text-[11px] font-bold font-sans transition-all flex items-center gap-1.5 cursor-pointer border ${
                confirmClear
                  ? 'bg-red-600 hover:bg-red-500 text-white border-red-500 animate-pulse'
                  : appTheme === 'light'
                  ? 'bg-zinc-100 hover:bg-red-50 hover:text-red-600 text-zinc-600 border-zinc-200'
                  : 'bg-zinc-900 hover:bg-red-950/30 hover:text-red-400 text-zinc-400 border-zinc-800'
              }`}
              title={confirmClear ? "ចុចម្ដងទៀតដើម្បីបញ្ជាក់ការសម្អាត" : "សម្អាតបញ្ជីទាំងអស់"}
            >
              <Trash2 className="w-3 h-3" />
              <span>{confirmClear ? 'បញ្ជាក់សម្អាត?' : 'សម្អាតទាំងអស់'}</span>
            </button>
          )}
        </div>

        {/* Feedback message banner */}
        {feedbackMsg && (
          <div className="mx-5 mt-3 p-2.5 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 text-xs font-sans font-bold flex items-center gap-2 animate-fade-in">
            <Check className="w-4 h-4" />
            <span>{feedbackMsg}</span>
          </div>
        )}

        {/* Main Content Area / List */}
        <div 
          className="flex-1 overflow-y-auto custom-scrollbar p-4 sm:p-5 space-y-3 overscroll-contain"
          style={{ WebkitOverflowScrolling: 'touch' }}
        >
          {!userId ? (
            <div className="text-center py-12 px-4 space-y-3">
              <div className="w-12 h-12 rounded-2xl bg-amber-500/10 border border-amber-500/20 text-amber-500 mx-auto flex items-center justify-center">
                <AlertCircle className="w-6 h-6" />
              </div>
              <h3 className="text-sm font-black font-sans">សូមចូលគណនីជាមុនសិន</h3>
              <p className="text-xs text-zinc-400 max-w-sm mx-auto font-sans leading-relaxed">
                ដើម្បីរក្សាទុកវីដេអូ ឬកត់ត្រាប្រវត្តិទស្សនាលើគ្រប់ឧបករណ៍ សូមចូលគណនីរបស់អ្នក។
              </p>
            </div>
          ) : currentList.length === 0 ? (
            <div className="text-center py-14 px-4 space-y-3">
              <div className={`w-14 h-14 rounded-3xl mx-auto flex items-center justify-center ${
                activeTab === 'bookmarks'
                  ? 'bg-amber-500/10 border border-amber-500/20 text-amber-500'
                  : 'bg-cyan-500/10 border border-cyan-500/20 text-cyan-400'
              }`}>
                {activeTab === 'bookmarks' ? (
                  <Bookmark className="w-7 h-7" />
                ) : (
                  <Clock className="w-7 h-7" />
                )}
              </div>
              <h3 className="text-sm font-black font-sans">
                {activeTab === 'bookmarks'
                  ? 'មិនទាន់មានវីដេអូបានរក្សាទុកនៅឡើយទេ'
                  : 'មិនទាន់មានប្រវត្តិទស្សនានៅឡើយទេ'}
              </h3>
              <p className="text-xs text-zinc-400 max-w-xs mx-auto font-sans leading-relaxed">
                {activeTab === 'bookmarks'
                  ? 'អ្នកអាចចុចលើរូបសញ្ញា ⭐ ឬ 🔖 លើវីដេអូនីមួយៗ ដើម្បីរក្សាទុកមើលពេលក្រោយ។'
                  : 'នៅពេលអ្នកទស្សនាវីដេអូ ប្រព័ន្ធនឹងកត់ត្រាភាគ និងនាទីដែលបានទស្សនាដោយស្វ័យប្រវត្តិនៅទីនេះ។'}
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {currentList.map((item, idx) => {
                const isBookmark = activeTab === 'bookmarks';
                return (
                  <div
                    key={`${item.seriesId}-${item.episodeNumber}-${idx}`}
                    className={`group relative flex gap-3 p-2.5 rounded-2xl border transition-all duration-200 ${
                      appTheme === 'light'
                        ? 'bg-zinc-50 hover:bg-zinc-100/90 border-zinc-200 shadow-sm'
                        : 'bg-zinc-900/60 hover:bg-zinc-900 border-zinc-850 hover:border-zinc-700'
                    }`}
                  >
                    {/* Thumbnail */}
                    <div
                      onClick={() => {
                        onPlay(item.seriesId, item.episodeNumber, item.currentTime);
                        onClose();
                      }}
                      className="relative w-28 sm:w-32 aspect-video rounded-xl overflow-hidden border border-zinc-800 shrink-0 cursor-pointer shadow-md group/thumb"
                    >
                      <img
                        src={getCachedOrInitialImageSrc(item.coverUrl) || getAbsoluteUrl(item.coverUrl) || 'https://images.unsplash.com/photo-1536440136628-849c177e76a1?w=400&q=80&fm=webp'}
                        alt={item.seriesTitle}
                        className="w-full h-full object-cover transition-transform duration-300 group-hover/thumb:scale-105"
                        loading="eager"
                        decoding="async"
                        referrerPolicy="no-referrer"
                        onLoad={(e) => {
                          markImageAsLoaded(item.coverUrl, e.currentTarget.currentSrc || e.currentTarget.src);
                        }}
                        onError={(e) => {
                          const target = e.currentTarget;
                          const attempt = Number(target.dataset.attempt || '0');
                          const { nextSrc, nextAttempt } = getNextFallbackImageSrc(item.coverUrl, target.src, attempt);
                          if (nextSrc) {
                            target.dataset.attempt = String(nextAttempt);
                            target.src = nextSrc;
                          }
                        }}
                      />
                      <div className="absolute inset-0 bg-black/40 flex items-center justify-center opacity-0 group-hover/thumb:opacity-100 transition-opacity">
                        <div className={`p-2 rounded-full text-black shadow-lg ${
                          isBookmark ? 'bg-amber-400' : 'bg-cyan-400'
                        }`}>
                          <Play className="w-3.5 h-3.5 fill-current pl-0.5" />
                        </div>
                      </div>
                      <span className="absolute bottom-1 right-1 px-1.5 py-0.5 rounded bg-black/80 border border-zinc-800 text-[9px] font-black font-sans text-zinc-200">
                        ភាគទី {toKhmerNum(item.episodeNumber)}
                      </span>
                    </div>

                    {/* Information */}
                    <div className="flex-1 flex flex-col justify-between min-w-0 py-0.5">
                      <div
                        onClick={() => {
                          onPlay(item.seriesId, item.episodeNumber, item.currentTime);
                          onClose();
                        }}
                        className="cursor-pointer"
                      >
                        <h4 className={`text-xs font-extrabold line-clamp-1 font-sans transition-colors ${
                          isBookmark ? 'group-hover:text-amber-400' : 'group-hover:text-cyan-400'
                        }`}>
                          {item.seriesTitle}
                        </h4>
                        <p className="text-[10.5px] text-zinc-400 line-clamp-1 font-sans mt-0.5">
                          ភាគទី {toKhmerNum(item.episodeNumber)}
                        </p>

                        {!isBookmark && (
                          <div className="flex items-center gap-1.5 mt-1 text-[9px] text-zinc-400 font-sans">
                            <span>ទស្សនាដល់៖</span>
                            <span className="text-cyan-400 font-bold font-mono">
                              {formatTime(item.currentTime)}
                            </span>
                          </div>
                        )}
                      </div>

                      {/* Bottom control actions */}
                      <div className="flex items-center justify-between gap-2 mt-2 pt-1.5 border-t border-zinc-800/40">
                        <button
                          type="button"
                          onClick={() => {
                            onPlay(item.seriesId, item.episodeNumber, item.currentTime);
                            onClose();
                          }}
                          className={`flex items-center gap-1 text-[10px] font-extrabold font-sans transition-colors cursor-pointer ${
                            isBookmark
                              ? 'text-amber-400 hover:text-amber-300'
                              : 'text-cyan-400 hover:text-cyan-300'
                          }`}
                        >
                          <Play className="w-3 h-3 fill-current" />
                          <span>{isBookmark ? 'ទស្សនា' : 'ទស្សនាបន្ត'}</span>
                        </button>

                        <button
                          type="button"
                          onClick={async () => {
                            if (isBookmark) {
                              await onRemoveBookmark(item.seriesId, item.episodeNumber);
                            } else {
                              await onRemoveHistory(item.seriesId, item.episodeNumber);
                            }
                          }}
                          className="p-1 rounded-lg text-zinc-500 hover:text-red-400 hover:bg-red-500/10 transition-colors cursor-pointer"
                          title="ដកចេញពីបញ្ជី"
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
        </div>

        {/* Footer */}
        <div className={`px-5 py-3 border-t flex items-center justify-between text-[11px] ${
          appTheme === 'light' ? 'border-zinc-200 bg-zinc-50 text-zinc-500' : 'border-zinc-850 bg-zinc-900/50 text-zinc-400'
        }`}>
          <div className="flex items-center gap-1.5 font-sans">
            <Film className="w-3.5 h-3.5 text-zinc-500" />
            <span>ចក្រភព • បណ្តុំភាពយន្ត និងរឿងភាគ</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className={`px-3 py-1 rounded-xl font-bold font-sans transition-all cursor-pointer ${
              appTheme === 'light'
                ? 'bg-zinc-200 hover:bg-zinc-300 text-zinc-800'
                : 'bg-zinc-800 hover:bg-zinc-750 text-zinc-200'
            }`}
          >
            បិទផ្ទាំង
          </button>
        </div>
      </div>
    </div>
  );
};
export default SavedAndHistoryModal;
