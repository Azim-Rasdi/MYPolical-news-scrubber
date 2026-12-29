import type { NewsItem, TranslationTarget } from '../types';

export function getDisplayTitle(item: NewsItem, zhTarget: TranslationTarget): string {
  if (item.language === 'ZH') {
    if (zhTarget === 'BM' && item.titleBm?.trim()) return item.titleBm.trim();
    return item.titleEn || item.titleOriginal;
  }
  return item.titleOriginal || item.titleEn;
}

export function getDisplaySummary(item: NewsItem, zhTarget: TranslationTarget): string {
  if (item.language === 'ZH') {
    if (zhTarget === 'BM' && item.summaryBm?.trim()) return item.summaryBm.trim();
    if (item.summaryEn?.trim()) return item.summaryEn.trim();
  }
  return item.summary;
}

export function buildMarkdownBriefing(
  title: string,
  dateStart: string,
  dateEnd: string,
  items: NewsItem[],
  zhTarget: TranslationTarget = 'EN'
): string {
  const lines: string[] = [
    `# ${title}`,
    `Coverage window: ${dateStart} to ${dateEnd} (${items.length} items)`,
    `Chinese media translation: ${zhTarget === 'BM' ? 'Bahasa Malaysia' : 'English'}`,
    '',
  ];

  const byDate = new Map<string, NewsItem[]>();
  for (const item of items) {
    const d = item.publishedAt.slice(0, 10);
    const list = byDate.get(d) ?? [];
    list.push(item);
    byDate.set(d, list);
  }

  const dates = Array.from(byDate.keys()).sort((a, b) => b.localeCompare(a));
  for (const date of dates) {
    lines.push(`## ${date}`);
    lines.push('');
    for (const item of byDate.get(date) ?? []) {
      const displayTitle = getDisplayTitle(item, zhTarget);
      const displaySummary = getDisplaySummary(item, zhTarget);
      const headline =
        item.language === 'ZH' && displayTitle !== item.titleOriginal
          ? `${displayTitle} (${item.titleOriginal})`
          : displayTitle;
      lines.push(`- **${headline}**`);
      lines.push(`  ${item.outlet} · ${item.language} · ${item.topics.join(', ')}`);
      lines.push(`  ${displaySummary}`);
      lines.push(`  Source: ${item.url}`);
      lines.push('');
    }
  }

  return lines.join('\n').trim();
}

export function sanitizeHttpUrl(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.href.slice(0, 600);
    }
    return '';
  } catch {
    return '';
  }
}

export function downloadTextFile(filename: string, content: string, mime: string): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function escapeCsvCell(val: string): string {
  let s = val.replace(/\r?\n/g, ' ');
  if (/^[=+\-@\t\r]/.test(s)) {
    s = `'${s}`;
  }
  if (s.includes(',') || s.includes('"')) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function buildCsvBriefing(items: NewsItem[], zhTarget: TranslationTarget = 'EN'): string {
  const headers = ['Date', 'Outlet', 'SourceGroup', 'Language', 'DisplayTitle', 'TitleOriginal', 'Topics', 'Summary', 'URL'];
  const rows = items.map((it) => [
    it.publishedAt.slice(0, 10),
    it.outlet,
    it.sourceGroup,
    it.language,
    getDisplayTitle(it, zhTarget),
    it.titleOriginal,
    it.topics.join('; '),
    getDisplaySummary(it, zhTarget),
    it.url,
  ]);
  return [
    headers.join(','),
    ...rows.map((r) => r.map(escapeCsvCell).join(',')),
  ].join('\n');
}

export function formatSourceGroupLabel(group: string): string {
  if (group === 'en_bm_media') return 'EN & BM Media';
  if (group === 'chinese_media') return 'Chinese Dailies';
  if (group === 'hansard_official') return 'Hansard & Official';
  if (group === 'social_unverified') return 'Social (Unverified)';
  return group;
}

export function formatDisplayDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
  return d.toLocaleDateString('en-MY', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export function formatShortDay(isoDate: string): string {
  const d = new Date(`${isoDate}T00:00:00`);
  if (Number.isNaN(d.getTime())) return isoDate;
  return d.toLocaleDateString('en-MY', { day: 'numeric', month: 'short' });
}
