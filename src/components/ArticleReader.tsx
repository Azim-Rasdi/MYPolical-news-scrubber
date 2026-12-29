import React, { useEffect, useState } from 'react';
import {
  Bookmark,
  BookmarkCheck,
  ExternalLink,
  FileSearch,
  Layers,
  Loader2,
  X,
} from 'lucide-react';
import type { DeepDiveAnalysis, NewsItem, TranslationTarget } from '../types';
import {
  formatDisplayDate,
  formatSourceGroupLabel,
  getDisplaySummary,
  getDisplayTitle,
  sanitizeHttpUrl,
} from '../lib/exports';

interface ArticleReaderProps {
  item: NewsItem | null;
  zhTarget: TranslationTarget;
  relatedItems: NewsItem[];
  isBookmarked: boolean;
  bookmarkNote?: string;
  deepDive: DeepDiveAnalysis | null;
  isDeepDiving: boolean;
  deepDiveError: string | null;
  onSelectRelated: (item: NewsItem) => void;
  onToggleBookmark: (item: NewsItem) => void;
  onSaveNote: (item: NewsItem, note: string) => void;
  onRunDeepDive: (item: NewsItem) => void;
  onCloseMobile?: () => void;
}

export const ArticleReader: React.FC<ArticleReaderProps> = ({
  item,
  zhTarget,
  relatedItems,
  isBookmarked,
  bookmarkNote = '',
  deepDive,
  isDeepDiving,
  deepDiveError,
  onSelectRelated,
  onToggleBookmark,
  onSaveNote,
  onRunDeepDive,
  onCloseMobile,
}) => {
  const [noteDraft, setNoteDraft] = useState(bookmarkNote);
  const [editingNote, setEditingNote] = useState(false);

  useEffect(() => {
    setNoteDraft(bookmarkNote);
    setEditingNote(false);
  }, [item?.id, bookmarkNote]);

  if (!item) {
    return (
      <div className="bg-white border border-[#202020]/12 rounded-[10px] p-8 text-center h-full min-h-[320px] flex flex-col items-center justify-center">
        <p className="text-lg font-semibold text-[#202020]">Select a story to inspect</p>
        <p className="mt-2 text-sm text-[#575757] max-w-xs leading-relaxed">
          Chinese dailies are translated to your selected language (EN or BM). English and BM reports stay as published.
        </p>
      </div>
    );
  }

  const displayTitle = getDisplayTitle(item, zhTarget);
  const displaySummary = getDisplaySummary(item, zhTarget);
  const isTranslatedChinese = item.language === 'ZH' && displayTitle !== item.titleOriginal;
  const safeItemUrl = sanitizeHttpUrl(item.url);

  const content = (
    <div className="flex flex-col h-full">
      {/* Header metadata row */}
      <div className="flex items-start justify-between gap-3 pb-4 border-b border-[#202020]/12">
        <div className="text-xs text-[#575757] flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono">
          <span className="font-semibold text-[#202020] font-sans">{item.outlet}</span>
          <span aria-hidden="true">·</span>
          <span>{item.language}</span>
          <span aria-hidden="true">·</span>
          <span className="tabular-nums">{formatDisplayDate(item.publishedAt)}</span>
          <span aria-hidden="true">·</span>
          <span className="font-sans">{formatSourceGroupLabel(item.sourceGroup)}</span>
        </div>
        {onCloseMobile && (
          <button
            type="button"
            onClick={onCloseMobile}
            className="min-w-[40px] min-h-[40px] -mr-2 -mt-2 flex items-center justify-center rounded-full border border-[#202020]/12 bg-[#f9f7f3] text-[#202020] hover:bg-[#f3f0e8] shrink-0 lg:hidden"
            aria-label="Close reader"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 overflow-y-auto py-5 space-y-5">
        <div>
          <h2 className="text-2xl font-semibold text-[#202020] leading-[1.15] tracking-[-0.02em]">
            {displayTitle}
          </h2>
          {isTranslatedChinese && (
            <p className="mt-2.5 text-xs text-[#575757] leading-relaxed">
              <span className="font-mono text-[#2b9a66] font-medium">
                ZH→{zhTarget}
              </span>
              <span className="mx-1.5 text-[#bbbbbb]" aria-hidden="true">·</span>
              <span>{item.titleOriginal}</span>
            </p>
          )}
          {item.verificationStatus === 'unverified' || item.sourceGroup === 'social_unverified' ? (
            <p className="mt-2.5 text-xs font-medium text-[#8d6e48]">
              Unverified · Social media context{item.platform ? ` (${item.platform})` : ''} — confirm against official or news reporting
            </p>
          ) : null}
          {item.paywalled ? (
            <p className="mt-2.5 text-xs text-[#575757]">
              <span className="font-semibold text-[#202020]">Paywalled source</span>
              <span className="mx-1.5 text-[#bbbbbb]" aria-hidden="true">·</span>
              <span>Full text may require a subscription. Use Deep Dive to cross-reference open-access coverage.</span>
            </p>
          ) : null}
          {item.parliamentSitting && (
            <p className="mt-2.5 text-xs font-mono font-medium text-[#ea2804]">
              {item.parliamentSitting}
            </p>
          )}
        </div>

        <p className="text-base text-[#3a3a3a] leading-relaxed max-w-[68ch]">
          {displaySummary}
        </p>

        {/* Unboxed Metadata */}
        <div className="text-xs text-[#575757] space-y-1.5 pt-3 border-t border-[#202020]/10">
          <div>
            <span className="font-mono text-[#8d8d8d] mr-2">TOPICS</span>
            <span>{item.topics.join(' · ')}</span>
          </div>
          {item.entities.length > 0 && (
            <div>
              <span className="font-mono text-[#8d8d8d] mr-2">MENTIONED</span>
              <span>{item.entities.join(' · ')}</span>
            </div>
          )}
          <div>
            <span className="font-mono text-[#8d8d8d] mr-2">SOURCE</span>
            <span>{item.ingestionMethod === 'rss' ? 'Live RSS Feed' : 'Grounded Web Search'}</span>
          </div>
        </div>

        {/* Pill Action Row — Dark CTA keeps orange stamp rare */}
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <button
            type="button"
            onClick={() => onRunDeepDive(item)}
            disabled={isDeepDiving}
            className="inline-flex items-center justify-center gap-2 min-h-[44px] px-5 rounded-full bg-[#202020] text-[#fcfcfc] text-sm font-semibold hover:bg-black disabled:opacity-60 transition-colors"
          >
            {isDeepDiving ? (
              <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
            ) : (
              <FileSearch className="w-4 h-4" aria-hidden="true" />
            )}
            <span>{isDeepDiving ? 'Analyzing…' : 'Deep Dive'}</span>
          </button>

          <button
            type="button"
            onClick={() => onToggleBookmark(item)}
            className={`inline-flex items-center justify-center gap-1.5 min-h-[44px] px-4 rounded-full border text-sm font-semibold transition-colors ${
              isBookmarked
                ? 'border-[#202020] bg-[#f3f0e8] text-[#202020]'
                : 'border-[#202020]/20 bg-white text-[#202020] hover:border-[#202020]'
            }`}
          >
            {isBookmarked ? <BookmarkCheck className="w-4 h-4 text-[#2b9a66]" /> : <Bookmark className="w-4 h-4" />}
            <span>{isBookmarked ? 'Saved' : 'Save'}</span>
          </button>

          {safeItemUrl && (
            <a
              href={safeItemUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-4 rounded-full border border-[#202020]/20 bg-white text-sm font-semibold text-[#202020] hover:border-[#202020] transition-colors"
            >
              <span>Open Source</span>
              <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
            </a>
          )}
        </div>

        {/* Research Note Editor (when bookmarked) */}
        {isBookmarked && (
          <div className="pt-4 border-t border-[#202020]/10">
            <div className="flex items-center justify-between gap-2 mb-2">
              <span className="text-xs font-mono uppercase tracking-wider text-[#646464]">Research Note</span>
              <button
                type="button"
                onClick={() => {
                  setNoteDraft(bookmarkNote);
                  setEditingNote((v) => !v);
                }}
                className="text-xs font-semibold text-[#ea2804] hover:underline"
              >
                {editingNote ? 'Cancel' : bookmarkNote ? 'Edit' : 'Add note'}
              </button>
            </div>
            {editingNote ? (
              <div className="space-y-2.5">
                <textarea
                  value={noteDraft}
                  onChange={(e) => setNoteDraft(e.target.value)}
                  rows={3}
                  placeholder="Add neutral briefing notes or follow-up links..."
                  className="w-full rounded-[10px] border border-[#202020]/20 bg-[#f9f7f3] px-3.5 py-2.5 text-sm text-[#202020] focus:bg-white"
                />
                <button
                  type="button"
                  onClick={() => {
                    onSaveNote(item, noteDraft);
                    setEditingNote(false);
                  }}
                  className="min-h-[40px] px-5 rounded-full bg-[#202020] text-[#fcfcfc] text-sm font-semibold hover:bg-black"
                >
                  Save Note
                </button>
              </div>
            ) : (
              <p className="text-sm text-[#575757] leading-relaxed">
                {bookmarkNote || 'No note attached yet.'}
              </p>
            )}
          </div>
        )}

        {/* Deep Dive Error */}
        {deepDiveError && (
          <div className="rounded-[10px] bg-[#f3f0e8] border border-[#ea2804]/40 px-4 py-3 text-xs text-[#202020] font-mono">
            {deepDiveError}
          </div>
        )}

        {/* Deep Dive Dark Inversion Briefing Well (code-block pull-quote treatment) */}
        {deepDive && (
          <div className="rounded-[10px] bg-[#202020] text-[#fcfcfc] overflow-hidden border border-[#202020]">
            <div className="bg-black px-4 py-2 flex items-center justify-between border-b border-white/15">
              <span className="font-mono text-[11px] uppercase tracking-wider text-[#fcfcfc] border-b-2 border-[#ea2804] pb-1 -mb-[9px]">
                briefing.summary
              </span>
              <span className="font-mono text-[11px] text-[#fcfcfc]/60">
                {item.language === 'ZH' ? `ZH→${zhTarget}` : item.language}
              </span>
            </div>

            <div className="p-5 space-y-4">
              {deepDive.paywallNote && (
                <p className="text-xs font-mono text-[#fcfcfc]/75 leading-relaxed pb-3 border-b border-white/12">
                  // Paywall notice: {deepDive.paywallNote}
                </p>
              )}

              {deepDive.keyTakeaways.length > 0 && (
                <div>
                  <div className="font-mono text-[11px] uppercase tracking-wider text-[#fcfcfc]/60 mb-2">
                    Key Takeaways
                  </div>
                  <ul className="space-y-2 text-sm text-[#fcfcfc] leading-relaxed list-disc pl-4 marker:text-[#ff6a3d]">
                    {deepDive.keyTakeaways.map((pt, idx) => (
                      <li key={idx}>{pt}</li>
                    ))}
                  </ul>
                </div>
              )}

              {deepDive.stakeholders.length > 0 && (
                <div>
                  <div className="font-mono text-[11px] uppercase tracking-wider text-[#fcfcfc]/60 mb-2">
                    Stakeholder Positions
                  </div>
                  <dl className="divide-y divide-white/12 border border-white/12 rounded-[6px] overflow-hidden">
                    {deepDive.stakeholders.map((st, idx) => (
                      <div key={idx} className="px-3.5 py-2.5 bg-black/40">
                        <dt className="text-xs font-semibold text-[#fcfcfc]">{st.actor}</dt>
                        <dd className="mt-0.5 text-xs text-[#fcfcfc]/75 leading-relaxed">{st.position}</dd>
                      </div>
                    ))}
                  </dl>
                </div>
              )}

              {deepDive.policyContext && (
                <div>
                  <div className="font-mono text-[11px] uppercase tracking-wider text-[#fcfcfc]/60 mb-1.5">
                    Policy Context
                  </div>
                  <p className="text-xs text-[#fcfcfc]/85 leading-relaxed">{deepDive.policyContext}</p>
                </div>
              )}

              {deepDive.watchNext.length > 0 && (
                <div>
                  <div className="font-mono text-[11px] uppercase tracking-wider text-[#fcfcfc]/60 mb-1.5">
                    Watch Next
                  </div>
                  <ul className="space-y-1 text-xs text-[#fcfcfc]/85 list-disc pl-4 marker:text-[#2b9a66]">
                    {deepDive.watchNext.map((w, idx) => (
                      <li key={idx}>{w}</li>
                    ))}
                  </ul>
                </div>
              )}

              {deepDive.openSources && deepDive.openSources.length > 0 && (
                <div className="pt-3 border-t border-white/12">
                  <div className="font-mono text-[11px] uppercase tracking-wider text-[#2b9a66] mb-1.5">
                    Open-Access Corroboration
                  </div>
                  <ul className="space-y-1 text-xs">
                    {deepDive.openSources.map((src, idx) => {
                      const href = sanitizeHttpUrl(src.url);
                      return (
                        <li key={idx} className="truncate">
                          {href ? (
                            <a
                              href={href}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-[#ff6a3d] hover:underline"
                            >
                              {src.outlet ? `${src.outlet}: ` : ''}{src.title}
                            </a>
                          ) : (
                            <span className="text-[#fcfcfc]/75">{src.outlet ? `${src.outlet}: ` : ''}{src.title}</span>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}

              {deepDive.socialContext && deepDive.socialContext.length > 0 && (
                <div className="rounded-[6px] bg-black/50 border border-[#ff6a3d]/35 px-3.5 py-3 space-y-2">
                  <div className="font-mono text-[11px] uppercase tracking-wider text-[#f4a8a0]">
                    Social Context · Unverified
                  </div>
                  <ul className="space-y-2 text-xs text-[#fcfcfc]/85 leading-relaxed">
                    {deepDive.socialContext.map((sc, idx) => {
                      const href = sc.url ? sanitizeHttpUrl(sc.url) : '';
                      return (
                        <li key={idx}>
                          <span className="font-semibold text-[#fcfcfc]">{sc.platform}:</span>{' '}
                          <span>{sc.summary}</span>
                          {href && (
                            <>
                              {' '}
                              <a
                                href={href}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-[#ff6a3d] underline"
                              >
                                Link
                              </a>
                            </>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}

              {deepDive.citations.length > 0 && (
                <div className="pt-3 border-t border-white/12">
                  <div className="font-mono text-[11px] uppercase tracking-wider text-[#fcfcfc]/60 mb-1.5">
                    Sources Referenced
                  </div>
                  <ul className="space-y-1 text-xs font-mono">
                    {deepDive.citations.map((c, idx) => {
                      const href = sanitizeHttpUrl(c.url);
                      return (
                        <li key={idx} className="truncate">
                          {href ? (
                            <a
                              href={href}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-[#ff6a3d] hover:underline"
                            >
                              {c.title}
                            </a>
                          ) : (
                            <span className="text-[#fcfcfc]/70">{c.title}</span>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Cross-Language / Multi-Outlet Cluster */}
        {relatedItems.length > 0 && (
          <div className="pt-4 border-t border-[#202020]/12 space-y-2.5">
            <div className="inline-flex items-center gap-1.5 text-xs font-mono uppercase tracking-wider text-[#202020]">
              <Layers className="w-3.5 h-3.5 text-[#2b9a66]" aria-hidden="true" />
              <span>Related Coverage ({relatedItems.length})</span>
            </div>
            <div className="divide-y divide-[#202020]/10">
              {relatedItems.map((rel) => (
                <button
                  key={rel.id}
                  type="button"
                  onClick={() => onSelectRelated(rel)}
                  className="w-full py-3 text-left hover:bg-[#f9f7f3] rounded-[6px] px-2 -mx-2 transition-colors"
                >
                  <div className="text-xs font-mono text-[#646464]">
                    {rel.outlet} · {rel.language} ·{' '}
                    <span className="tabular-nums">{formatDisplayDate(rel.publishedAt)}</span>
                  </div>
                  <div className="mt-1 text-sm font-semibold text-[#202020] leading-snug">
                    {getDisplayTitle(rel, zhTarget)}
                  </div>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );

  return (
    <div className="bg-white border border-[#202020]/12 rounded-[10px] p-5 sm:p-6 h-full max-h-[82vh] lg:max-h-[calc(100vh-140px)] flex flex-col">
      {content}
    </div>
  );
};
