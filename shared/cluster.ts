import type { NewsItem, TimelineMilestone } from '../src/types.ts';

const TRACKING_PARAM = /^(?:utm_.*|fbclid|gclid|igshid|mc_cid|mc_eid)$/i;

/** Key under which two links count as the same page. Meaningful query strings are kept. */
export function linkKey(cleanUrl: string): string {
  const url = new URL(cleanUrl);
  const params = [...url.searchParams]
    .filter(([name]) => !TRACKING_PARAM.test(name))
    .map(([name, value]) => `${encodeURIComponent(name)}=${encodeURIComponent(value)}`)
    .sort()
    .join('&');
  const host = url.host.replace(/^(?:www|m)\./, '');
  return `${host}${url.pathname.replace(/\/+$/, '')}${params ? `?${params}` : ''}`;
}

export function deduplicateAndCluster(items: NewsItem[]): NewsItem[] {
  const byUrl = new Map<string, NewsItem>();
  for (const item of items) {
    const key = linkKey(item.url);
    const existing = byUrl.get(key);
    if (!existing) {
      byUrl.set(key, item);
    } else if (existing.ingestionMethod === 'rss' && item.ingestionMethod === 'web_search') {
      byUrl.set(key, {
        ...item,
        summary: item.summary.length >= existing.summary.length ? item.summary : existing.summary,
      });
    }
  }

  const deduped = Array.from(byUrl.values()).sort(
    (a, b) => new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime()
  );

  // Simple cross-language / cross-outlet clustering by shared significant English terms
  const stopwords = new Set(['malaysia', 'malaysian', 'says', 'amid', 'over', 'after', 'with', 'from', 'that', 'will', 'have', 'been', 'into', 'more', 'govt', 'government', 'report', 'news', 'state', 'minister']);
  const tokensOf = (text: string): Set<string> => {
    return new Set(
      text
        .toLowerCase()
        .replace(/[^a-z0-9\s]/g, ' ')
        .split(/\s+/)
        .filter((w) => w.length >= 4 && !stopwords.has(w))
    );
  };

  const tokenCache = deduped.map((it) => tokensOf(it.titleEn));
  for (let i = 0; i < deduped.length; i += 1) {
    if (deduped[i].relatedGroupId) continue;
    const groupKey = `grp_${deduped[i].id.slice(3, 11)}`;
    let matches = 0;
    for (let j = i + 1; j < deduped.length; j += 1) {
      if (deduped[j].relatedGroupId) continue;
      if (deduped[j].outlet === deduped[i].outlet) continue;
      const dayDiff = Math.abs(new Date(deduped[i].publishedAt).getTime() - new Date(deduped[j].publishedAt).getTime()) / (1000 * 60 * 60 * 24);
      if (dayDiff > 4) continue;
      let overlap = 0;
      tokenCache[i].forEach((tok) => {
        if (tokenCache[j].has(tok)) overlap += 1;
      });
      if (overlap >= 3) {
        deduped[j].relatedGroupId = groupKey;
        matches += 1;
      }
    }
    if (matches > 0) {
      deduped[i].relatedGroupId = groupKey;
    }
  }

  return deduped;
}

export function buildMilestones(items: NewsItem[], seedMilestones: TimelineMilestone[]): TimelineMilestone[] {
  const countsByDate = new Map<string, number>();
  const sampleByDate = new Map<string, NewsItem>();
  for (const item of items) {
    const day = item.publishedAt.slice(0, 10);
    countsByDate.set(day, (countsByDate.get(day) ?? 0) + 1);
    if (!sampleByDate.has(day)) sampleByDate.set(day, item);
  }

  const byKey = new Map<string, TimelineMilestone>();
  for (const ms of seedMilestones) {
    const count = countsByDate.get(ms.date) ?? ms.itemCount;
    byKey.set(`${ms.date}|${ms.label.toLowerCase()}`, { ...ms, itemCount: Math.max(count, 1) });
  }

  // Add density spikes automatically if missing a milestone for that day
  const sortedDays = Array.from(countsByDate.entries()).sort((a, b) => b[1] - a[1]);
  for (const [date, count] of sortedDays.slice(0, 4)) {
    const hasForDate = Array.from(byKey.values()).some((m) => m.date === date);
    if (!hasForDate && count >= 2) {
      const top = sampleByDate.get(date);
      if (top) {
        const topic = top.topics[0] ?? 'Politics';
        const category: TimelineMilestone['category'] =
          topic === 'Parliament'
            ? 'parliament'
            : topic === 'Economy'
              ? 'economy'
              : topic === 'Elections'
                ? 'election'
                : topic === 'Governance'
                  ? 'governance'
                  : 'policy';
        byKey.set(`${date}|spike`, {
          id: `spike_${date}`,
          date,
          label: top.titleEn.split(/\s+/).slice(0, 6).join(' '),
          category,
          itemCount: count,
          summary: `${count} tracked developments — led by ${top.outlet}.`,
        });
      }
    }
  }

  return Array.from(byKey.values()).sort((a, b) => a.date.localeCompare(b.date));
}
