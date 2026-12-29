import { Capacitor, CapacitorHttp } from '@capacitor/core';
import { buildMilestones, deduplicateAndCluster } from '../../shared/cluster.ts';
import { resolveDateRange } from '../../shared/dates.ts';
import { FEED_ACCEPT, RSS_FEEDS, readFeed } from '../../shared/feeds.ts';
import { createTranslator, requestTranslation, translateStories } from '../../shared/translate.ts';
import type { ScrubResponse } from '../types';
import { sanitizeHttpUrl } from './exports';

export const isAndroidApp = (): boolean => Capacitor.getPlatform() === 'android';

/** Android makes the request itself, because a web page may not read other sites. */
async function download(url: string, accept: string): Promise<unknown> {
  const res = await CapacitorHttp.get({
    url,
    headers: { Accept: accept, 'User-Agent': navigator.userAgent },
    responseType: 'text',
    connectTimeout: 10_000,
    readTimeout: 15_000,
  });
  if (res.status < 200 || res.status >= 300) throw new Error(`HTTP ${res.status}`);
  return res.data;
}

const translate = createTranslator((text, target) =>
  requestTranslation(text, target, async (url) => {
    const data = await download(url, 'application/json');
    return typeof data === 'string' ? JSON.parse(data) : data;
  })
);

/** Reads the news feeds directly on the phone. Covers headlines only: no AI search, Hansard or social posts. */
async function scrub(body: Record<string, unknown>): Promise<ScrubResponse> {
  const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
  const query = typeof body.query === 'string' ? body.query.trim() : '';
  const feeds = RSS_FEEDS.filter(
    (f) => list(body.sourceGroups).includes(f.sourceGroup) && list(body.languages).includes(f.language)
  );
  if (feeds.length === 0) throw new Error('No news site matches that mix of sources and languages.');

  const results = await Promise.all(
    feeds.map((feed) => readFeed(feed, query, async (url) => String(await download(url, FEED_ACCEPT)), sanitizeHttpUrl))
  );
  if (results.every((r) => !r.status.ok)) {
    throw new Error('Could not reach any news site. Check your internet connection and try again.');
  }
  const items = deduplicateAndCluster(results.flatMap((r) => r.items));
  return {
    items,
    milestones: buildMilestones(items, []),
    channelStatuses: results.map((r) => r.status),
    scrapedAt: new Date().toISOString(),
    query,
    ...resolveDateRange(body.dateStart, body.dateEnd),
  };
}

export async function handleOnDevice(path: string, body: Record<string, unknown>): Promise<unknown> {
  if (path === '/api/scrub') return scrub(body);
  if (path === '/api/translate') {
    return { translations: await translateStories(body.items as Array<Record<string, unknown>>, translate) };
  }
  throw new Error('This feature needs a PantauMY server.');
}
