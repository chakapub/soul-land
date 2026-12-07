import React, { useState, useEffect, useMemo } from 'react';
import { DomainTab, Series } from '../types';
import {
  KHMER_CONSONANTS,
  LATIN_ALPHABET,
  isLatinAlphabetDomain,
  matchesAlphabetFilter
} from '../utils/catalog';
import { toKhmerNum } from '../utils';

interface AlphabetFilterBarProps {
  domain: DomainTab;
  seriesInDomain?: Series[];
  seriesInScope?: Series[];
  selectedLetter?: string;
  selectedChar?: string;
  onSelectLetter?: (letter: string) => void;
  onSelectChar?: (letter: string) => void;
  appTheme?: 'light' | 'dark' | 'cosmic';
  compact?: boolean;
}

export const AlphabetFilterBar: React.FC<AlphabetFilterBarProps> = ({
  domain,
  seriesInDomain,
  seriesInScope,
  selectedLetter: selectedLetterProp,
  selectedChar,
  onSelectLetter: onSelectLetterProp,
  onSelectChar,
  appTheme = 'dark',
  compact = false
}) => {
  const effectiveSeries = seriesInDomain || seriesInScope || [];
  const selectedLetter = selectedLetterProp ?? selectedChar ?? '';
  const onSelectLetter = onSelectLetterProp || onSelectChar || (() => {});
  const isLatin = isLatinAlphabetDomain(domain);
  const letters = isLatin ? LATIN_ALPHABET : KHMER_CONSONANTS;

  // Precompute counts per letter for the active domain so users can see which letters have series
  const letterCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const ch of letters) {
      counts[ch] = effectiveSeries.filter((s) => matchesAlphabetFilter(s, ch)).length;
    }
    return counts;
  }, [letters, effectiveSeries]);

  const isLight = appTheme === 'light';

  return (
    <section
      id="alphabet-search-section"
      aria-label="ស្វែងរករឿងតាមតួអក្សរ"
      className={`w-full rounded-2xl border transition-all duration-300 ${
        compact ? 'p-3 sm:p-4' : 'p-3 sm:p-6 my-3 sm:my-6'
      } ${
        isLight
          ? 'bg-white/95 border-zinc-200/90 text-zinc-900 shadow-md'
          : appTheme === 'cosmic'
            ? 'bg-[#0b0d26]/90 border-cyan-500/25 text-zinc-100 shadow-xl'
            : 'bg-zinc-950/90 border-zinc-800/80 text-zinc-100 shadow-xl'
      }`}
    >
      {/* Header Row */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-3 mb-3 sm:mb-4 pb-2.5 sm:pb-3 border-b border-zinc-800/40 dark:border-zinc-800/60">
        <div className="flex items-center gap-2 sm:gap-2.5 flex-wrap">
          <div className="w-7 h-7 sm:w-9 sm:h-9 rounded-xl bg-gradient-to-br from-amber-500 to-cyan-500 text-black font-black text-xs sm:text-base flex items-center justify-center shadow-md shrink-0">
            {isLatin ? 'AZ' : 'កអ'}
          </div>
          <div>
            <h3 className={`text-xs sm:text-base md:text-lg font-extrabold font-sans leading-snug ${
              isLight ? 'text-zinc-900' : 'text-white'
            }`}>
              {isLatin
                ? 'ស្វែងរករឿងតាមតួអក្សរ (A ដល់ Z)'
                : 'ស្វែងរករឿងតាមតួអក្សរខ្មែរ (ក ដល់ អ)'}
            </h3>
            <p className={`text-[11px] sm:text-sm font-sans ${isLight ? 'text-zinc-600' : 'text-zinc-400'}`}>
              ចុចលើតួអក្សរណាមួយខាងក្រោមដើម្បីបង្ហាញរឿងភ្លាមៗ ({toKhmerNum(effectiveSeries.length)} រឿង)
            </p>
          </div>
        </div>

        {/* Reset Active Filter Button */}
        {selectedLetter && (
          <div className="flex items-center gap-2 self-start sm:self-auto">
            <button
              type="button"
              onClick={() => onSelectLetter('')}
              className="px-3 py-1 sm:px-3.5 sm:py-1.5 rounded-xl bg-red-600/20 hover:bg-red-600 text-red-300 hover:text-white border border-red-500/40 text-xs sm:text-sm font-bold font-sans transition-all cursor-pointer active:scale-95"
            >
              ✕ បង្ហាញគ្រប់រឿងវិញ
            </button>
          </div>
        )}
      </div>

      {/* Character Grid (All Button + ក-អ or A-Z) */}
      <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
        <button
          type="button"
          id="alphabet-btn-all"
          onClick={() => onSelectLetter('')}
          className={`px-2.5 sm:px-3.5 h-9 sm:h-11 rounded-xl text-xs sm:text-sm font-extrabold font-sans transition-all cursor-pointer flex items-center justify-center gap-1 sm:gap-1.5 border ${
            !selectedLetter
              ? 'bg-gradient-to-r from-amber-500 to-yellow-400 text-black border-amber-300 shadow-md scale-[1.02]'
              : isLight
                ? 'bg-zinc-100 hover:bg-zinc-200 text-zinc-800 border-zinc-200'
                : 'bg-zinc-900/90 hover:bg-zinc-800 text-zinc-200 border-zinc-800'
          }`}
        >
          <span>ទាំងអស់</span>
          <span className={`text-[10px] sm:text-[11px] font-mono px-1 sm:px-1.5 py-0.5 rounded-md ${
            !selectedLetter ? 'bg-black/15 text-black' : 'bg-zinc-800/80 text-zinc-400'
          }`}>
            {effectiveSeries.length}
          </span>
        </button>

        {letters.map((ch) => {
          const isSelected = selectedLetter === ch;
          const count = letterCounts[ch] || 0;
          const hasMatches = count > 0;

          return (
            <button
              key={ch}
              type="button"
              data-letter={ch}
              onClick={() => {
                if (isSelected) {
                  onSelectLetter('');
                } else {
                  onSelectLetter(ch);
                }
              }}
              title={`${ch} (${count} រឿង)`}
              className={`relative min-w-[35px] sm:min-w-[44px] h-9 sm:h-11 px-2 sm:px-2.5 rounded-xl text-xs sm:text-base font-extrabold font-sans transition-all duration-200 cursor-pointer flex items-center justify-center border select-none ${
                isSelected
                  ? 'bg-gradient-to-r from-cyan-500 to-blue-500 text-black border-cyan-300 shadow-lg shadow-cyan-500/25 scale-105 ring-2 ring-cyan-300/60'
                  : hasMatches
                    ? isLight
                      ? 'bg-zinc-100 hover:bg-amber-500/15 text-zinc-900 hover:text-amber-700 border-zinc-250 hover:border-amber-400'
                      : 'bg-zinc-900/90 hover:bg-zinc-800 text-white hover:text-cyan-300 border-zinc-800 hover:border-cyan-500/50'
                    : isLight
                      ? 'bg-zinc-50 text-zinc-400 border-zinc-200/60 hover:bg-zinc-100 hover:text-zinc-700'
                      : 'bg-zinc-950/50 text-zinc-500 border-zinc-900 hover:bg-zinc-900 hover:text-zinc-300'
              }`}
            >
              <span>{ch}</span>
              {hasMatches && (
                <span
                  className={`absolute -top-1 -right-1 min-w-[15px] h-[15px] sm:min-w-[16px] sm:h-[16px] px-1 rounded-full text-[9px] sm:text-[10px] font-mono font-bold flex items-center justify-center leading-none ${
                    isSelected
                      ? 'bg-amber-400 text-black border border-black/20'
                      : 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/30'
                  }`}
                >
                  {count}
                </span>
              )}
            </button>
          );
        })}
      </div>
    </section>
  );
};

export default AlphabetFilterBar;
