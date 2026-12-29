import { Capacitor, CapacitorHttp } from '@capacitor/core';
import { invoke } from '@tauri-apps/api/core';
import { ArticleError, buildArticle, paywalledArticle, type ArticleRequest } from '../../shared/article.ts';
import { buildMilestones, deduplicateAndCluster } from '../../shared/cluster.ts';
import { resolveDateRange } from '../../shared/dates.ts';
import { FEED_ACCEPT, RSS_FEEDS, isLikelyPaywalled, readFeed } from '../../shared/feeds.ts';
import { createTranslator, requestTranslation, translateStories } from '../../shared/translate.ts';
import type { ArticleFullTextResponse, ScrubResponse } from '../types';
import { sanitizeHttpUrl } from './exports';

export const isAndroidApp = (): boolean => Capacitor.getPlatform() === 'android';

export const isWindowsApp = (): boolean =>
  window.location.protocol === 'tauri:' || window.location.hostname === 'tauri.localhost';

/** Installed from a file, with the website's files packed inside. */
export const isPackagedApp = (): boolean => isAndroidApp() || isWindowsApp();

interface Page {
  status: number;
  url: string;
  data: unknown;
}

/** Android or Windows makes the request itself, because a web page may not read other sites. */
async function get(url: string, accept: string): Promise<Page> {
  if (isWindowsApp()) return invoke<Page>('http_get', { url, accept, userAgent: navigator.userAgent });
  return CapacitorHttp.get({
    url,
    headers: { Accept: accept, 'User-Agent': navigator.userAgent },
    responseType: 'text',
    connectTimeout: 10_000,
    readTimeout: 15_000,
  });
}

export async function download(url: string, accept: string): Promise<unknown> {
  const res = await get(url, accept);
  if (res.status < 200 || res.status >= 300) throw new Error(`HTTP ${res.status}`);
  return res.data;
}

const translate = createTranslator((text, target) =>
  requestTranslation(text, target, async (url) => {
    const data = await download(url, 'application/json');
    return typeof data === 'string' ? JSON.parse(data) : data;
  })
);

/** Reads the news feeds directly from the app. Covers headlines only: no AI search, Hansard or social posts. */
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

/** Downloads the publisher's page and keeps only the story text. */
async function readArticle(body: Record<string, unknown>): Promise<ArticleFullTextResponse> {
  const request: ArticleRequest = {
    url: sanitizeHttpUrl(String(body.url ?? '')),
    language: body.language === 'BM' || body.language === 'ZH' ? body.language : 'EN',
    translationTarget: body.translationTarget === 'BM' ? 'BM' : 'EN',
  };
  if (!request.url) throw new ArticleError('This story has no valid link.');
  if (body.paywalled || isLikelyPaywalled(request.url)) return paywalledArticle(request);

  let res: Page;
  try {
    res = await get(request.url, 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.8');
  } catch {
    throw new ArticleError('Could not load this story. Check your internet connection and try again.');
  }
  if (res.status < 200 || res.status >= 300) {
    throw new ArticleError(`The publisher refused the request (HTTP ${res.status}). Use "Open Source" to read it there.`);
  }
  const finalUrl = sanitizeHttpUrl(res.url) || request.url;
  if (isLikelyPaywalled(finalUrl)) return paywalledArticle({ ...request, url: finalUrl });
  return buildArticle({ ...request, url: finalUrl }, String(res.data).slice(0, 3_000_000), translate);
}

export async function handleOnDevice(path: string, body: Record<string, unknown>): Promise<unknown> {
  if (path === '/api/scrub') return scrub(body);
  if (path === '/api/article') return readArticle(body);
  if (path === '/api/translate') {
    return { translations: await translateStories(body.items as Array<Record<string, unknown>>, translate) };
  }
  throw new Error('This feature needs a PantauMY server.');
}
