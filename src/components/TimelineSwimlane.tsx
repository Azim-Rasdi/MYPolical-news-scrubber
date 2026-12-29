import React, { useMemo } from 'react';
import { Flag } from 'lucide-react';
import type { NewsItem, TimelineMilestone, TranslationTarget } from '../types';
import {
  formatDisplayDate,
  formatShortDay,
  formatSourceGroupLabel,
  getDisplaySummary,
  getDisplayTitle,
  splitIntoBulletPoints,
} from '../lib/exports';

interface TimelineSwimlaneProps {
  items: NewsItem[];
  milestones: TimelineMilestone[];
  selectedId: string | null;
  zhTarget: TranslationTarget;
  bulletMode?: boolean;
  onSelect: (item: NewsItem) => void;
}

export const TimelineSwimlane: React.FC<TimelineSwimlaneProps> = ({
  items,
  milestones,
  selectedId,
  zhTarget,
  bulletMode = false,
  onSelect,
}) => {
  const grouped = useMemo(() => {
    const map = new Map<string, NewsItem[]>();
    for (const item of items) {
      const day = item.publishedAt.slice(0, 10);
      const list = map.get(day) ?? [];
      list.push(item);
      map.set(day, list);
    }
    return Array.from(map.entries()).sort((a, b) => b[0].localeCompare(a[0]));
  }, [items]);

  const milestonesByDate = useMemo(() => {
    const map = new Map<string, TimelineMilestone[]>();
    for (const m of milestones) {
      const list = map.get(m.date) ?? [];
      list.push(m);
      map.set(m.date, list);
    }
    return map;
  }, [milestones]);

  if (grouped.length === 0) {
    return (
      <div className="bg-white border border-[#202020]/12 rounded-[10px] p-10 text-center">
        <p className="text-base font-semibold text-[#202020]">No developments in this window</p>
        <p className="mt-1.5 text-sm text-[#575757]">
          Widen the timeline scrubber handles or run a fresh scrub for this date range.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {grouped.map(([date, dayItems]) => {
        const dayMilestones = milestonesByDate.get(date) ?? [];
        const counts = {
          en_bm: dayItems.filter((i) => i.sourceGroup === 'en_bm_media').length,
          zh: dayItems.filter((i) => i.sourceGroup === 'chinese_media').length,
          han: dayItems.filter((i) => i.sourceGroup === 'hansard_official').length,
          soc: dayItems.filter((i) => i.sourceGroup === 'social_unverified').length,
        };
        return (
          <section key={date} className="bg-white border border-[#202020]/12 rounded-[10px] overflow-hidden">
            <header className="px-4 sm:px-5 py-3 bg-[#f3f0e8] border-b border-[#202020]/12 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <span className="font-mono tabular-nums text-sm font-medium text-[#202020]">
                  {formatShortDay(date)}
                </span>
                <span className="text-xs font-mono tabular-nums text-[#646464]">
                  {date}
                </span>
              </div>
              <div className="text-xs text-[#575757] font-mono tabular-nums">
                {dayItems.length} stories · EN/BM {counts.en_bm} · ZH {counts.zh} · Official {counts.han} · Social {counts.soc}
              </div>
            </header>

            {dayMilestones.length > 0 && (
              <div className="px-4 sm:px-5 py-3 border-b border-[#202020]/10 bg-[#f9f7f3] space-y-1.5">
                {dayMilestones.map((m) => (
                  <div key={m.id} className="flex items-start gap-2 text-xs text-[#3a3a3a]">
                    <Flag className="w-3.5 h-3.5 text-[#ea2804] shrink-0 mt-0.5" aria-hidden="true" />
                    <div>
                      <span className="font-semibold text-[#202020]">{m.label}</span>
                      <span className="text-[#bbbbbb] mx-1.5">·</span>
                      <span>{m.summary}</span>
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="divide-y divide-[#202020]/10">
              {dayItems.map((item) => {
                const isSelected = selectedId === item.id;
                const dotColor =
                  item.sourceGroup === 'social_unverified'
                    ? 'bg-[#8d6e48]'
                    : item.sourceGroup === 'chinese_media'
                      ? 'bg-[#2b9a66]'
                      : item.sourceGroup === 'hansard_official'
                        ? 'bg-[#ea2804]'
                        : 'bg-[#202020]';
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onSelect(item)}
                    className={`w-full px-4 sm:px-5 py-4 text-left transition-colors flex items-start gap-3 ${
                      isSelected ? 'bg-[#f3f0e8]' : 'hover:bg-[#f9f7f3]'
                    }`}
                  >
                    <span className={`w-2.5 h-2.5 rounded-full mt-1.5 shrink-0 ${dotColor}`} aria-hidden="true" />
                    <div className="min-w-0 flex-1">
                      <div className="text-xs text-[#646464] flex flex-wrap items-center gap-x-1.5 font-mono">
                        <span className="font-medium text-[#202020] font-sans">{item.outlet}</span>
                        <span aria-hidden="true">·</span>
                        <span>{item.language}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-sans">{formatSourceGroupLabel(item.sourceGroup)}</span>
                        {item.paywalled && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="text-[#202020] font-semibold font-sans">Paywalled</span>
                          </>
                        )}
                        {(item.verificationStatus === 'unverified' || item.sourceGroup === 'social_unverified') && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="text-[#8d6e48] font-semibold font-sans">Unverified</span>
                          </>
                        )}
                        <span aria-hidden="true">·</span>
                        <span className="tabular-nums">{formatDisplayDate(item.publishedAt)}</span>
                      </div>
                      <div className="mt-1 text-[15px] font-semibold text-[#202020] leading-snug">
                        {getDisplayTitle(item, zhTarget)}
                      </div>
                      {item.language === 'ZH' && getDisplayTitle(item, zhTarget) !== item.titleOriginal && (
                        <div className="mt-1 text-xs text-[#575757] truncate">
                          <span className="text-[#2b9a66] font-mono">ZH→{zhTarget}</span> · {item.titleOriginal}
                        </div>
                      )}
                      {bulletMode && (
                        <ul className="mt-2 space-y-1 text-xs text-[#3a3a3a] leading-relaxed list-disc pl-4 max-w-[68ch]">
                          {splitIntoBulletPoints(getDisplaySummary(item, zhTarget), 3).map((pt, idx) => (
                            <li key={idx}>{pt}</li>
                          ))}
                        </ul>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          </section>
        );
      })}
    </div>
  );
};
