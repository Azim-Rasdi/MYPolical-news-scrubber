import type { NewsItem, TranslationTarget } from '../types';

export function containsCjk(text?: string): boolean {
  if (!text) return false;
  return /[\u3400-\u9fff\uf900-\ufaff]/.test(text);
}

export function needsZhTranslation(item: NewsItem, target?: TranslationTarget): boolean {
  const isZh = item.language === 'ZH' || containsCjk(item.titleOriginal);
  if (!isZh) return false;
  const needEn = !item.titleEn?.trim() || containsCjk(item.titleEn);
  const needBm = !item.titleBm?.trim() || containsCjk(item.titleBm);
  if (target === 'EN') return needEn;
  if (target === 'BM') return needBm;
  return needEn || needBm;
}

export function splitIntoBulletPoints(text: string, maxBullets = 3): string[] {
  const cleaned = (text || '').replace(/\s+/g, ' ').trim();
  if (!cleaned) return [];
  const rawParts = cleaned
    .split(/(?<=[.!?。！？])\s+|;\s+/)
    .map((p) => p.trim())
    .filter((p) => p.length > 14);
  if (rawParts.length >= 2) {
    return rawParts.slice(0, maxBullets);
  }
  // Fallback: split on major clause dividers for single long sentences
  const clauseParts = cleaned
    .split(/\s+[—–-]\s+|,\s+(?=(?:while|whereas|and|but|after|before|including|meanwhile|manakala|sementara|selepas|sebelum)\b)/i)
    .map((p) => p.trim())
    .filter((p) => p.length > 16);
  if (clauseParts.length >= 2) {
    return clauseParts.slice(0, maxBullets);
  }
  return [cleaned];
}

export function getDisplayTitle(item: NewsItem, zhTarget: TranslationTarget): string {
  if (item.language === 'ZH' || containsCjk(item.titleOriginal)) {
    if (zhTarget === 'BM' && item.titleBm?.trim()) return item.titleBm.trim();
    if (item.titleEn?.trim()) return item.titleEn.trim();
  }
  return item.titleOriginal || item.titleEn;
}

export function getDisplaySummary(item: NewsItem, zhTarget: TranslationTarget): string {
  if (item.language === 'ZH' || containsCjk(item.titleOriginal)) {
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
        (item.language === 'ZH' || containsCjk(item.titleOriginal)) && displayTitle !== item.titleOriginal
          ? `${displayTitle} (${item.titleOriginal})`
          : displayTitle;
      lines.push(`- **${headline}**`);
      lines.push(`  ${item.outlet} · ${item.language} · ${item.topics.join(', ')}`);
      lines.push(`  ${displaySummary}`);
      const url = sanitizeHttpUrl(item.url);
      if (url) lines.push(`  Source: ${url}`);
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
  const d = new Date(`${isoDate}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return isoDate;
  return d.toLocaleDateString('en-MY', { day: 'numeric', month: 'short', timeZone: 'UTC' });
}
