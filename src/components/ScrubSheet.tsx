import React, { useState } from 'react';
import { Check, RefreshCw, Search, X } from 'lucide-react';
import { HEADLINES_ONLY } from '../lib/api';
import { ModalOverlay } from './ModalOverlay';
import type { ChannelStatus, NewsLanguage, SourceGroup, TranslationTarget } from '../types';

interface ScrubSheetProps {
  onClose: () => void;
  isScrubbing: boolean;
  initialQuery: string;
  initialStart: string;
  initialEnd: string;
  initialGroups: SourceGroup[];
  initialLanguages: NewsLanguage[];
  zhTarget: TranslationTarget;
  onZhTargetChange: (target: TranslationTarget) => void;
  channelStatuses: ChannelStatus[];
  onRunScrub: (params: {
    query: string;
    dateStart: string;
    dateEnd: string;
    sourceGroups: SourceGroup[];
    languages: NewsLanguage[];
  }) => void;
  onSaveWatchlist?: (params: {
    name: string;
    query: string;
    sourceGroups: SourceGroup[];
    languages: NewsLanguage[];
  }) => void;
}

const SUGGESTIONS = [
  'Dewan Rakyat bill',
  'Subsidy rationalization',
  'Sabah & Sarawak MA63',
  'Budget implementation',
  'Cabinet reshuffle',
  'Electoral reform',
];

const GROUP_OPTIONS: Array<{ id: SourceGroup; label: string; detail: string }> = [
  { id: 'en_bm_media', label: 'EN & BM Media', detail: 'Malaysiakini, The Star, Astro Awani, Sinar Harian, FMT, BH' },
  { id: 'chinese_media', label: 'Chinese Dailies', detail: 'Malaysiakini ZH, Sin Chew, China Press, Oriental Daily' },
  { id: 'hansard_official', label: 'Hansard & Official', detail: 'Parliament Digital Hansard, PMO & Ministry releases' },
  { id: 'social_unverified', label: 'Social Signals (Unverified)', detail: 'Public discussion on X, Reddit r/malaysia, Threads, TikTok — tagged unverified' },
];

// Hansard and social posts come from AI search, which needs a server.
const VISIBLE_GROUPS = GROUP_OPTIONS.filter(
  (g) => !HEADLINES_ONLY || g.id === 'en_bm_media' || g.id === 'chinese_media'
);

const LANG_OPTIONS: Array<{ id: NewsLanguage; label: string }> = [
  { id: 'EN', label: 'English (EN)' },
  { id: 'BM', label: 'Bahasa Malaysia (BM)' },
  { id: 'ZH', label: 'Chinese (中文)' },
];

export const ScrubSheet: React.FC<ScrubSheetProps> = ({
  onClose,
  isScrubbing,
  initialQuery,
  initialStart,
  initialEnd,
  initialGroups,
  initialLanguages,
  zhTarget,
  onZhTargetChange,
  channelStatuses,
  onRunScrub,
  onSaveWatchlist,
}) => {
  const [query, setQuery] = useState(initialQuery);
  const [dateStart, setDateStart] = useState(initialStart);
  const [dateEnd, setDateEnd] = useState(initialEnd);
  const [sourceGroups, setSourceGroups] = useState<SourceGroup[]>(initialGroups);
  const [languages, setLanguages] = useState<NewsLanguage[]>(initialLanguages);
  const [watchlistName, setWatchlistName] = useState('');

  const toggleGroup = (g: SourceGroup) => {
    setSourceGroups((prev) =>
      prev.includes(g) ? (prev.length > 1 ? prev.filter((x) => x !== g) : prev) : [...prev, g]
    );
  };

  const toggleLang = (l: NewsLanguage) => {
    setLanguages((prev) =>
      prev.includes(l) ? (prev.length > 1 ? prev.filter((x) => x !== l) : prev) : [...prev, l]
    );
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onRunScrub({ query, dateStart, dateEnd, sourceGroups, languages });
  };

  const handleSave = () => {
    if (!onSaveWatchlist) return;
    const name = watchlistName.trim() || query.trim() || 'Malaysia Politics Brief';
    onSaveWatchlist({ name, query, sourceGroups, languages });
    setWatchlistName('');
  };

  return (
    <ModalOverlay
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#202020]/55 backdrop-blur-[2px] p-0 sm:p-4"
      labelledBy="scrub-sheet-title"
      onClose={onClose}
    >
      <div className="w-full sm:max-w-xl max-h-[90vh] flex flex-col bg-[#f9f7f3] rounded-t-[16px] sm:rounded-[16px] border border-[#202020]/15 overflow-hidden">
        {/* Android Grab Handle */}
        <div className="sm:hidden pt-2.5 flex justify-center">
          <span className="w-10 h-1 rounded-full bg-[#bbbbbb]" aria-hidden="true" />
        </div>

        <div className="flex items-start justify-between gap-4 px-5 sm:px-6 pt-5 pb-4 border-b border-[#202020]/12">
          <div>
            <h2 id="scrub-sheet-title" className="text-2xl font-bold leading-none tracking-[-0.02em] text-[#202020]">
              Run Live Scrub
            </h2>
            <p className="mt-1.5 text-sm text-[#575757]">
              Pulls live Malaysian RSS feeds and grounded web search across selected channels.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 min-w-[36px] min-h-[36px] -mr-1 flex items-center justify-center rounded-full border border-[#202020]/15 bg-white text-[#202020] hover:bg-[#f3f0e8]"
            aria-label="Close scrub controls"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto px-5 sm:px-6 py-5 space-y-5">
          <div>
            <label htmlFor="scrub-topic-input" className="block text-xs font-mono uppercase tracking-wider text-[#575757] mb-2">
              Topic, Bill, Minister, or State
            </label>
            <div className="relative">
              <Search className="w-4 h-4 text-[#8d8d8d] absolute left-4 top-1/2 -translate-y-1/2" aria-hidden="true" />
              <input
                id="scrub-topic-input"
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="e.g., RON95 subsidy, Sabah polls, Dewan Rakyat"
                className="w-full h-[44px] pl-11 pr-4 rounded-full border border-[#202020]/15 bg-white text-sm text-[#202020] placeholder:text-[#8d8d8d]"
              />
            </div>
            <div className="mt-2.5 flex flex-wrap gap-1.5">
              {SUGGESTIONS.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => setQuery(s)}
                  className="min-h-[32px] px-3 py-1 text-xs rounded-full border border-[#202020]/12 bg-[#f3f0e8] text-[#202020] hover:border-[#202020] transition-colors"
                >
                  {s}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="scrub-start-date" className="block text-xs font-mono uppercase tracking-wider text-[#575757] mb-2">
                Start Date
              </label>
              <input
                id="scrub-start-date"
                type="date"
                value={dateStart}
                onChange={(e) => setDateStart(e.target.value)}
                className="w-full h-[44px] px-4 rounded-full border border-[#202020]/15 bg-white text-sm font-mono tabular-nums text-[#202020]"
              />
            </div>
            <div>
              <label htmlFor="scrub-end-date" className="block text-xs font-mono uppercase tracking-wider text-[#575757] mb-2">
                End Date
              </label>
              <input
                id="scrub-end-date"
                type="date"
                value={dateEnd}
                onChange={(e) => setDateEnd(e.target.value)}
                className="w-full h-[44px] px-4 rounded-full border border-[#202020]/15 bg-white text-sm font-mono tabular-nums text-[#202020]"
              />
            </div>
          </div>

          <div>
            <span className="block text-xs font-mono uppercase tracking-wider text-[#575757] mb-2">
              Source Channels
            </span>
            <div className="divide-y divide-[#202020]/10 border border-[#202020]/12 rounded-[10px] overflow-hidden bg-white">
              {VISIBLE_GROUPS.map((opt) => {
                const active = sourceGroups.includes(opt.id);
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => toggleGroup(opt.id)}
                    className={`w-full min-h-[54px] px-4 py-3 flex items-center justify-between gap-3 text-left transition-colors ${
                      active ? 'bg-[#f3f0e8]' : 'bg-white hover:bg-[#f9f7f3]'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-[#202020]">{opt.label}</div>
                      <div className="text-xs text-[#575757] truncate">{opt.detail}</div>
                    </div>
                    <span
                      className={`w-5 h-5 rounded-full flex items-center justify-center shrink-0 border transition-colors ${
                        active ? 'bg-[#202020] border-[#202020] text-[#fcfcfc]' : 'border-[#202020]/25 bg-white'
                      }`}
                    >
                      {active && <Check className="w-3 h-3" />}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <span className="block text-xs font-mono uppercase tracking-wider text-[#575757] mb-2">
              Languages
            </span>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              {LANG_OPTIONS.map((opt) => {
                const active = languages.includes(opt.id);
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => toggleLang(opt.id)}
                    className={`min-h-[42px] px-4 rounded-full border text-xs font-semibold transition-colors ${
                      active
                        ? 'border-[#202020] bg-[#202020] text-[#fcfcfc]'
                        : 'border-[#202020]/15 bg-white text-[#575757] hover:border-[#202020]'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
            <div className="mt-3.5 pt-3.5 border-t border-[#202020]/10 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
              <div className="text-xs text-[#575757]">
                <span className="font-semibold text-[#202020]">Chinese translation:</span>{' '}
                BM &amp; EN stay as published.
              </div>
              <div className="inline-flex items-center p-1 bg-[#f3f0e8] border border-[#202020]/10 rounded-full gap-0.5 self-start sm:self-auto shrink-0">
                {(['EN', 'BM'] as TranslationTarget[]).map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => onZhTargetChange(t)}
                    className={`min-h-[32px] px-3 text-xs font-semibold rounded-full transition-colors whitespace-nowrap ${
                      zhTarget === t ? 'bg-[#202020] text-[#fcfcfc]' : 'text-[#575757] hover:text-[#202020]'
                    }`}
                  >
                    {t === 'EN' ? 'English' : 'Bahasa Malaysia'}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {onSaveWatchlist && (
            <div className="pt-3.5 border-t border-[#202020]/10">
              <label htmlFor="watchlist-name-input" className="block text-xs font-mono uppercase tracking-wider text-[#575757] mb-2">
                Save Query as Watchlist
              </label>
              <div className="flex gap-2">
                <input
                  id="watchlist-name-input"
                  type="text"
                  value={watchlistName}
                  onChange={(e) => setWatchlistName(e.target.value)}
                  placeholder="Watchlist label"
                  className="flex-1 h-[44px] px-4 rounded-full border border-[#202020]/15 bg-white text-sm text-[#202020]"
                />
                <button
                  type="button"
                  onClick={handleSave}
                  className="min-h-[44px] px-5 rounded-full border border-[#202020] bg-white text-sm font-semibold text-[#202020] hover:bg-[#f3f0e8] whitespace-nowrap shrink-0"
                >
                  Save
                </button>
              </div>
            </div>
          )}

          {channelStatuses.length > 0 && (
            <div className="pt-3.5 border-t border-[#202020]/10">
              <div className="text-xs font-mono uppercase tracking-wider text-[#575757] mb-2">
                Last Scrub Channel Results
              </div>
              <div className="rounded-[10px] bg-[#202020] text-[#fcfcfc] divide-y divide-white/10 text-xs font-mono overflow-hidden">
                {channelStatuses.map((st) => (
                  <div key={`${st.name}-${st.method}`} className="px-3.5 py-2 flex items-center justify-between gap-3">
                    <span className="text-[#fcfcfc]/90 truncate">
                      {st.name} <span className="text-[#fcfcfc]/50">· {st.method === 'rss' ? 'RSS' : 'Search'}</span>
                    </span>
                    <span className={`tabular-nums shrink-0 ${st.ok ? 'text-[#2b9a66]' : 'text-[#ff6a3d]'}`}>
                      {st.ok ? `${st.count} items` : st.error || 'Unavailable'}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </form>

        <div className="px-5 sm:px-6 py-4 border-t border-[#202020]/12 bg-[#f3f0e8] pb-[calc(1rem+env(safe-area-inset-bottom,0px))] flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] px-5 rounded-full border border-[#202020] bg-white text-sm font-semibold text-[#202020] hover:bg-[#f9f7f3]"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={isScrubbing}
            onClick={handleSubmit}
            className="inline-flex items-center justify-center gap-2 min-h-[44px] px-6 rounded-full bg-[#ea2804] text-white text-sm font-semibold hover:bg-[#c01f00] disabled:opacity-60 transition-colors"
          >
            <RefreshCw className={`w-4 h-4 ${isScrubbing ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>{isScrubbing ? 'Scrubbing…' : 'Start Scrub'}</span>
          </button>
        </div>
      </div>
    </ModalOverlay>
  );
};
