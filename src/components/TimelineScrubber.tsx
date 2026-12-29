import React, { useMemo, useRef, useState } from 'react';
import { Calendar, ChevronLeft, ChevronRight, Flag } from 'lucide-react';
import type { DatePreset, NewsItem, TimelineMilestone } from '../types';
import { formatShortDay } from '../lib/exports';

interface TimelineScrubberProps {
  items: NewsItem[];
  milestones: TimelineMilestone[];
  windowStart: string;
  windowEnd: string;
  brushStart: string;
  brushEnd: string;
  preset: DatePreset;
  onPresetChange: (preset: DatePreset) => void;
  onBrushChange: (start: string, end: string) => void;
  onSnapToDate: (date: string) => void;
}

function buildDaySeries(start: string, end: string): string[] {
  const days: string[] = [];
  const cur = new Date(`${start}T00:00:00Z`);
  const last = new Date(`${end}T00:00:00Z`);
  if (Number.isNaN(cur.getTime()) || Number.isNaN(last.getTime()) || cur > last) {
    return [end];
  }
  let guard = 0;
  while (cur <= last && guard < 367) {
    days.push(cur.toISOString().slice(0, 10));
    cur.setUTCDate(cur.getUTCDate() + 1);
    guard += 1;
  }
  return days;
}

const PRESETS: Array<{ id: DatePreset; label: string }> = [
  { id: '24h', label: '24h' },
  { id: '7d', label: '7d' },
  { id: '30d', label: '30d' },
  { id: '90d', label: '90d' },
];

export const TimelineScrubber: React.FC<TimelineScrubberProps> = ({
  items,
  milestones,
  windowStart,
  windowEnd,
  brushStart,
  brushEnd,
  preset,
  onPresetChange,
  onBrushChange,
  onSnapToDate,
}) => {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const [dragging, setDragging] = useState<'start' | 'end' | null>(null);
  const [hoveredDay, setHoveredDay] = useState<string | null>(null);

  const days = useMemo(() => buildDaySeries(windowStart, windowEnd), [windowStart, windowEnd]);

  const countsByDay = useMemo(() => {
    const map = new Map<string, { en_bm: number; chinese: number; hansard: number; social: number; total: number }>();
    for (const d of days) {
      map.set(d, { en_bm: 0, chinese: 0, hansard: 0, social: 0, total: 0 });
    }
    for (const item of items) {
      const d = item.publishedAt.slice(0, 10);
      const bucket = map.get(d);
      if (!bucket) continue;
      if (item.sourceGroup === 'en_bm_media') bucket.en_bm += 1;
      else if (item.sourceGroup === 'chinese_media') bucket.chinese += 1;
      else if (item.sourceGroup === 'social_unverified') bucket.social += 1;
      else bucket.hansard += 1;
      bucket.total += 1;
    }
    return map;
  }, [days, items]);

  const maxTotal = useMemo(() => {
    let m = 1;
    countsByDay.forEach((b) => {
      if (b.total > m) m = b.total;
    });
    return m;
  }, [countsByDay]);

  const startIdx = Math.max(0, days.indexOf(brushStart) === -1 ? 0 : days.indexOf(brushStart));
  const endIdx = Math.max(
    startIdx,
    days.indexOf(brushEnd) === -1 ? days.length - 1 : days.indexOf(brushEnd)
  );

  const totalSpan = Math.max(1, days.length - 1);
  const leftPct = (startIdx / totalSpan) * 100;
  const rightPct = (endIdx / totalSpan) * 100;

  const indexFromClientX = (clientX: number): number => {
    const rect = trackRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0) return 0;
    const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
    return Math.round(ratio * (days.length - 1));
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragging || days.length <= 1) return;
    const idx = indexFromClientX(e.clientX);
    if (dragging === 'start') {
      const next = Math.min(idx, endIdx);
      onBrushChange(days[next], days[endIdx]);
    } else {
      const next = Math.max(idx, startIdx);
      onBrushChange(days[startIdx], days[next]);
    }
  };

  const handlePointerUp = () => {
    setDragging(null);
  };

  const handleSliderKey = (handle: 'start' | 'end') => (e: React.KeyboardEvent) => {
    const current = handle === 'start' ? startIdx : endIdx;
    const targets: Record<string, number> = {
      ArrowLeft: current - 1,
      ArrowDown: current - 1,
      ArrowRight: current + 1,
      ArrowUp: current + 1,
      PageDown: current - 7,
      PageUp: current + 7,
      Home: 0,
      End: days.length - 1,
    };
    if (!(e.key in targets)) return;
    e.preventDefault();
    const [min, max] = handle === 'start' ? [0, endIdx] : [startIdx, days.length - 1];
    const next = Math.min(max, Math.max(min, targets[e.key]));
    if (handle === 'start') onBrushChange(days[next], days[endIdx]);
    else onBrushChange(days[startIdx], days[next]);
  };

  const shiftWindow = (direction: -1 | 1) => {
    const span = Math.max(1, endIdx - startIdx + 1);
    const step = Math.max(1, Math.round(span / 2));
    if (direction === -1) {
      const nextStart = Math.max(0, startIdx - step);
      const nextEnd = Math.min(days.length - 1, nextStart + span - 1);
      onBrushChange(days[nextStart], days[nextEnd]);
    } else {
      const nextEnd = Math.min(days.length - 1, endIdx + step);
      const nextStart = Math.max(0, nextEnd - span + 1);
      onBrushChange(days[nextStart], days[nextEnd]);
    }
  };

  const visibleMilestones = useMemo(() => {
    return milestones.filter((m) => days.includes(m.date)).slice(0, 8);
  }, [milestones, days]);

  const hoveredBucket = hoveredDay ? countsByDay.get(hoveredDay) : null;

  return (
    <section
      aria-label="Political timeline scrubber"
      className="bg-white border border-[#202020]/12 rounded-[10px] p-4 sm:p-6"
    >
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="inline-flex items-center gap-2 text-lg font-semibold tracking-[-0.02em] text-[#202020] whitespace-nowrap shrink-0">
            <Calendar className="w-4 h-4 text-[#202020]" aria-hidden="true" />
            <span>Timeline Scrubber</span>
          </div>
          <span className="text-[#bbbbbb] hidden sm:inline" aria-hidden="true">·</span>
          <span className="text-xs font-mono tabular-nums text-[#575757] truncate">
            {formatShortDay(brushStart)} — {formatShortDay(brushEnd)}
          </span>
        </div>

        <div className="flex items-center justify-between sm:justify-end gap-2">
          <div className="inline-flex items-center p-1 bg-[#f3f0e8] rounded-full gap-0.5 border border-[#202020]/8">
            {PRESETS.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => onPresetChange(p.id)}
                className={`min-h-[34px] px-3.5 text-sm font-semibold rounded-full transition-colors whitespace-nowrap shrink-0 ${
                  preset === p.id
                    ? 'bg-[#202020] text-[#fcfcfc]'
                    : 'text-[#575757] hover:text-[#202020]'
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>

          <div className="inline-flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => shiftWindow(-1)}
              disabled={startIdx <= 0}
              className="w-9 h-9 min-w-[36px] min-h-[36px] flex items-center justify-center rounded-full border border-[#202020]/15 bg-white text-[#202020] hover:bg-[#f3f0e8] disabled:opacity-35 transition-colors"
              aria-label="Shift timeline window earlier"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => shiftWindow(1)}
              disabled={endIdx >= days.length - 1}
              className="w-9 h-9 min-w-[36px] min-h-[36px] flex items-center justify-center rounded-full border border-[#202020]/15 bg-white text-[#202020] hover:bg-[#f3f0e8] disabled:opacity-35 transition-colors"
              aria-label="Shift timeline window later"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>

      {/* Bone Scrub Track & Histogram */}
      <div className="mt-5 select-none">
        <div
          ref={trackRef}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          onPointerLeave={() => {
            setDragging(null);
            setHoveredDay(null);
          }}
          className="relative h-22 w-full touch-none bg-[#f3f0e8] rounded-[10px] border border-[#202020]/10 px-1.5 pt-2.5 pb-1.5 overflow-visible"
        >
          {/* Active Brushed Window Highlight */}
          <div
            className="absolute top-0 bottom-0 bg-[#202020]/[0.07] border-x-2 border-[#202020] pointer-events-none rounded-[2px]"
            style={{
              left: `${leftPct}%`,
              width: `${Math.max(2, rightPct - leftPct)}%`,
            }}
          />

          {/* Stacked Daily Volume Bars */}
          <div className="relative z-10 h-full w-full flex items-end gap-[2px]">
            {days.map((day, idx) => {
              const bucket = countsByDay.get(day) ?? { en_bm: 0, chinese: 0, hansard: 0, social: 0, total: 0 };
              const inWindow = idx >= startIdx && idx <= endIdx;
              const enPct = (bucket.en_bm / maxTotal) * 100;
              const zhPct = (bucket.chinese / maxTotal) * 100;
              const hanPct = (bucket.hansard / maxTotal) * 100;
              const socPct = (bucket.social / maxTotal) * 100;
              return (
                <button
                  key={day}
                  type="button"
                  onMouseEnter={() => setHoveredDay(day)}
                  onClick={() => onSnapToDate(day)}
                  className={`flex-1 h-full flex flex-col justify-end items-stretch rounded-t-[2px] transition-opacity ${
                    inWindow ? 'opacity-100' : 'opacity-25 hover:opacity-60'
                  }`}
                  aria-label={`${day}: ${bucket.total} items`}
                >
                  {bucket.social > 0 && (
                    <span
                      className="w-full bg-[#8d6e48] block rounded-t-[2px]"
                      style={{ height: `${Math.max(socPct, 10)}%` }}
                    />
                  )}
                  {bucket.hansard > 0 && (
                    <span
                      className="w-full bg-[#ea2804] block"
                      style={{ height: `${Math.max(hanPct, 10)}%` }}
                    />
                  )}
                  {bucket.chinese > 0 && (
                    <span
                      className="w-full bg-[#2b9a66] block"
                      style={{ height: `${Math.max(zhPct, 10)}%` }}
                    />
                  )}
                  {bucket.en_bm > 0 && (
                    <span
                      className="w-full bg-[#202020] block"
                      style={{ height: `${Math.max(enPct, 10)}%` }}
                    />
                  )}
                </button>
              );
            })}
          </div>

          {/* Draggable Start Handle */}
          <div
            role="slider"
            tabIndex={0}
            aria-label="Timeline window start date"
            aria-valuemin={0}
            aria-valuemax={endIdx}
            aria-valuenow={startIdx}
            aria-valuetext={formatShortDay(days[startIdx])}
            onKeyDown={handleSliderKey('start')}
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId);
              setDragging('start');
            }}
            style={{ left: `${leftPct}%` }}
            className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 z-20 w-7 h-11 flex items-center justify-center cursor-ew-resize touch-none"
          >
            <span className="w-3 h-8 rounded-full bg-[#202020] ring-2 ring-white" />
          </div>

          {/* Draggable End Handle */}
          <div
            role="slider"
            tabIndex={0}
            aria-label="Timeline window end date"
            aria-valuemin={startIdx}
            aria-valuemax={days.length - 1}
            aria-valuenow={endIdx}
            aria-valuetext={formatShortDay(days[endIdx])}
            onKeyDown={handleSliderKey('end')}
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId);
              setDragging('end');
            }}
            style={{ left: `${rightPct}%` }}
            className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 z-20 w-7 h-11 flex items-center justify-center cursor-ew-resize touch-none"
          >
            <span className="w-3 h-8 rounded-full bg-[#202020] ring-2 ring-white" />
          </div>
        </div>

        {/* Axis labels & Hover readout */}
        <div className="mt-2.5 flex items-center justify-between gap-2 text-[11px] font-mono tabular-nums text-[#646464]">
          <span>{formatShortDay(windowStart)}</span>
          <span className="text-[#3a3a3a] truncate text-center">
            {hoveredDay && hoveredBucket
              ? `${formatShortDay(hoveredDay)} · ${hoveredBucket.total} items (EN/BM ${hoveredBucket.en_bm}, ZH ${hoveredBucket.chinese}, Official ${hoveredBucket.hansard}, Social ${hoveredBucket.social})`
              : 'Drag handles to scrub window · Tap any bar to focus day'}
          </span>
          <span>{formatShortDay(windowEnd)}</span>
        </div>

        {/* Legend & Milestone Quick Ticks */}
        <div className="mt-3.5 pt-3.5 border-t border-[#202020]/10 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-[#575757]">
            <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
              <span className="w-2.5 h-2.5 rounded-full bg-[#202020]" aria-hidden="true" />
              EN &amp; BM Media
            </span>
            <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
              <span className="w-2.5 h-2.5 rounded-full bg-[#2b9a66]" aria-hidden="true" />
              Chinese Dailies
            </span>
            <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
              <span className="w-2.5 h-2.5 rounded-full bg-[#ea2804]" aria-hidden="true" />
              Hansard &amp; Official
            </span>
            <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
              <span className="w-2.5 h-2.5 rounded-full bg-[#8d6e48]" aria-hidden="true" />
              Social (Unverified)
            </span>
          </div>

          {visibleMilestones.length > 0 && (
            <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
              {visibleMilestones.slice(0, 4).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => onSnapToDate(m.date)}
                  className="inline-flex items-center gap-1.5 min-h-[34px] px-3 py-1 rounded-full bg-[#f9f7f3] border border-[#202020]/12 hover:border-[#202020] text-xs text-[#202020] whitespace-nowrap shrink-0 transition-colors"
                  title={m.summary}
                >
                  <Flag className="w-3 h-3 text-[#ea2804]" aria-hidden="true" />
                  <span className="font-mono tabular-nums text-[11px] text-[#646464]">
                    {formatShortDay(m.date)}
                  </span>
                  <span className="max-w-[140px] truncate">{m.label}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </section>
  );
};
