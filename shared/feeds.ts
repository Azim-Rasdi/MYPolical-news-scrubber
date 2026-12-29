import { XMLParser } from 'fast-xml-parser';
import type { ChannelStatus, NewsItem, NewsLanguage, SourceGroup } from '../src/types.ts';
import { toIsoDate } from './dates.ts';
import { extractTopicGuess, isPoliticallyRelevant } from './relevance.ts';
import { stripHtml } from './text.ts';

export const FEED_ACCEPT = 'application/rss+xml, application/xml, text/xml;q=0.9, */*;q=0.8';
const ITEMS_PER_FEED = 10;

const xmlParser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  trimValues: true,
});

export interface FeedSourceConfig {
  name: string;
  url: string;
  sourceGroup: SourceGroup;
  language: NewsLanguage;
}

export const RSS_FEEDS: FeedSourceConfig[] = [
  // English — Open Access & Mainstream
  {
    name: 'Malay Mail',
    url: 'https://www.malaymail.com/feed/rss/malaysia',
    sourceGroup: 'en_bm_media',
    language: 'EN',
  },
  {
    name: 'Free Malaysia Today',
    url: 'https://www.freemalaysiatoday.com/category/nation/feed/',
    sourceGroup: 'en_bm_media',
    language: 'EN',
  },
  {
    name: 'The Vibes',
    url: 'https://www.thevibes.com/rss',
    sourceGroup: 'en_bm_media',
    language: 'EN',
  },
  {
    name: 'MalaysiaNow',
    url: 'https://www.malaysianow.com/feed',
    sourceGroup: 'en_bm_media',
    language: 'EN',
  },
  {
    name: 'Malaysiakini EN',
    url: 'https://www.malaysiakini.com/en/rss/news.rss',
    sourceGroup: 'en_bm_media',
    language: 'EN',
  },
  // Bahasa Malaysia — Open Access & Mainstream
  {
    name: 'Berita Harian',
    url: 'https://www.bharian.com.my/feed',
    sourceGroup: 'en_bm_media',
    language: 'BM',
  },
  {
    name: 'Astro Awani BM',
    url: 'https://www.astroawani.com/rss/national/public',
    sourceGroup: 'en_bm_media',
    language: 'BM',
  },
  {
    name: 'Sinar Harian',
    url: 'https://beta.sinarharian.com.my/rssKaiFeed/212',
    sourceGroup: 'en_bm_media',
    language: 'BM',
  },
  {
    name: 'FMT Bahasa',
    url: 'https://www.freemalaysiatoday.com/category/bahasa/feed/',
    sourceGroup: 'en_bm_media',
    language: 'BM',
  },
  {
    name: 'Utusan Malaysia',
    url: 'https://www.utusan.com.my/feed/',
    sourceGroup: 'en_bm_media',
    language: 'BM',
  },
  {
    name: 'Malaysiakini BM',
    url: 'https://www.malaysiakini.com/my/rss/news.rss',
    sourceGroup: 'en_bm_media',
    language: 'BM',
  },
  // Chinese Dailies (auto-translated to EN & BM)
  {
    name: 'Oriental Daily ZH',
    url: 'https://www.orientaldaily.com.my/rss/nation',
    sourceGroup: 'chinese_media',
    language: 'ZH',
  },
  {
    name: 'Malaysiakini ZH',
    url: 'https://www.malaysiakini.com/zh/rss/news.rss',
    sourceGroup: 'chinese_media',
    language: 'ZH',
  },
];

const LIKELY_PAYWALL_DOMAINS = [
  'malaysiakini.com',
  'theedgemalaysia.com',
  'straitstimes.com',
  'scmp.com',
  'bloomberg.com',
  'ft.com',
];

export function isLikelyPaywalled(url: string): boolean {
  try {
    const host = new URL(url).hostname.toLowerCase();
    return LIKELY_PAYWALL_DOMAINS.some((d) => host === d || host.endsWith(`.${d}`));
  } catch {
    return false;
  }
}

/** Same id on the server and in the Android app, so saved stories match in both. */
async function storyId(url: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(url));
  const hex = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
  return `pm_${hex.slice(0, 18)}`;
}

async function parseFeed(
  xml: string,
  feed: FeedSourceConfig,
  query: string,
  cleanUrl: (raw: string) => string
): Promise<{ items: NewsItem[]; undated: number }> {
  const parsed = xmlParser.parse(xml) as Record<string, unknown>;

  const rssChannel = (parsed?.rss as Record<string, unknown> | undefined)?.channel as Record<string, unknown> | undefined;
  const atomFeed = parsed?.feed as Record<string, unknown> | undefined;
  // Some sites answer with a "verify you are human" page instead of the feed.
  if (!rssChannel && !atomFeed) throw new Error('Not a news feed');
  let rawItems: unknown[] = [];

  if (rssChannel?.item) {
    rawItems = Array.isArray(rssChannel.item) ? rssChannel.item : [rssChannel.item];
  } else if (atomFeed?.entry) {
    rawItems = Array.isArray(atomFeed.entry) ? atomFeed.entry : [atomFeed.entry];
  }

  const collected: NewsItem[] = [];
  let undated = 0;
  for (const raw of rawItems.slice(0, 35)) {
    if (!raw || typeof raw !== 'object') continue;
    const entry = raw as Record<string, unknown>;
    const titleRaw =
      typeof entry.title === 'object' && entry.title !== null
        ? (entry.title as Record<string, unknown>)['#text']
        : entry.title;
    const title = stripHtml(titleRaw);
    const desc = stripHtml(entry.description ?? entry.summary ?? entry['content:encoded'] ?? '');
    let link = '';
    if (typeof entry.link === 'string') {
      link = entry.link;
    } else if (entry.link && typeof entry.link === 'object') {
      const linkObj = entry.link as Record<string, unknown>;
      link = String(linkObj['@_href'] ?? linkObj['#text'] ?? '');
    }
    const url = cleanUrl(link);
    if (!title || !url) continue;
    if (!isPoliticallyRelevant(title, desc, query)) continue;

    const publishedAt = toIsoDate(entry.pubDate ?? entry.published ?? entry.updated ?? entry['dc:date']);
    // Guessing today's date would make old stories look new.
    if (!publishedAt) {
      undated += 1;
      continue;
    }
    collected.push({
      id: await storyId(url),
      titleOriginal: title.slice(0, 380),
      titleEn: title.slice(0, 380),
      summary: (desc || 'Headline from the news feed. Open the source to read more.').slice(0, 900),
      outlet: feed.name,
      sourceGroup: feed.sourceGroup,
      language: feed.language,
      publishedAt,
      url,
      topics: extractTopicGuess(`${title} ${desc}`),
      entities: [],
      ingestionMethod: 'rss',
      paywalled: isLikelyPaywalled(url),
      verificationStatus: 'verified_source',
    });
  }
  return { items: collected.slice(0, ITEMS_PER_FEED), undated };
}

function feedErrorText(err: unknown): string {
  if (!(err instanceof Error)) return 'Feed unavailable';
  if (err.name === 'AbortError' || err.name === 'TimeoutError') return 'Timed out';
  return /^(?:HTTP \d{3}|Feed is too large|Not a news feed)$/.test(err.message) ? err.message : 'Feed unavailable';
}

/**
 * Downloads one feed and keeps its political stories. The server and the Android
 * app each supply their own download function and link check.
 */
export async function readFeed(
  feed: FeedSourceConfig,
  query: string,
  download: (url: string) => Promise<string>,
  cleanUrl: (raw: string) => string
): Promise<{ items: NewsItem[]; status: ChannelStatus }> {
  const channel = {
    name: feed.name,
    method: 'rss' as const,
    sourceGroup: feed.sourceGroup,
    language: feed.language,
  };
  try {
    const { items, undated } = await parseFeed(await download(feed.url), feed, query, cleanUrl);
    const allUndated = items.length === 0 && undated > 0;
    return {
      items,
      status: {
        ...channel,
        ok: !allUndated,
        count: items.length,
        error: allUndated ? `${undated} item(s) skipped: no readable date` : undefined,
      },
    };
  } catch (err) {
    console.warn(`${feed.name} feed failed:`, err);
    return { items: [], status: { ...channel, ok: false, count: 0, error: feedErrorText(err) } };
  }
}
