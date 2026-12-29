import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express, { type Request, type Response } from 'express';
import { XMLParser } from 'fast-xml-parser';
import { GoogleGenAI } from '@google/genai';
import type {
  ChannelStatus,
  DeepDiveAnalysis,
  NewsItem,
  NewsLanguage,
  SourceGroup,
  TimelineMilestone,
} from './src/types.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

const xmlParser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  trimValues: true,
});

interface FeedSourceConfig {
  name: string;
  url: string;
  sourceGroup: SourceGroup;
  language: NewsLanguage;
}

const RSS_FEEDS: FeedSourceConfig[] = [
  {
    name: 'Malaysiakini EN',
    url: 'https://www.malaysiakini.com/en/rss/news.rss',
    sourceGroup: 'en_bm_media',
    language: 'EN',
  },
  {
    name: 'The Star Nation',
    url: 'https://www.thestar.com.my/rss/News/Nation/',
    sourceGroup: 'en_bm_media',
    language: 'EN',
  },
  {
    name: 'Astro Awani EN',
    url: 'https://english.astroawani.com/rss/national/public',
    sourceGroup: 'en_bm_media',
    language: 'EN',
  },
  {
    name: 'Sinar Harian',
    url: 'https://beta.sinarharian.com.my/rssKaiFeed/212',
    sourceGroup: 'en_bm_media',
    language: 'BM',
  },
  {
    name: 'Malaysiakini ZH',
    url: 'https://www.malaysiakini.com/zh/rss/news.rss',
    sourceGroup: 'chinese_media',
    language: 'ZH',
  },
];

const POLITICAL_KEYWORDS = [
  'parliament', 'parlimen', 'dewan rakyat', 'dewan negara', 'hansard', 'bill', 'ruu', 'act',
  'minister', 'menteri', 'pmx', 'anwar', 'cabinet', 'kabinet', 'madani', 'government', 'kerajaan',
  'election', 'prn', 'prk', 'pru', 'ge16', 'by-election', 'vote', 'undi', 'coalition', 'gabungan',
  'ph', 'pakatan', 'bn', 'barisan', 'umno', 'pn', 'perikatan', 'pas', 'bersatu', 'dap', 'pkr',
  'gps', 'grs', 'warisan', 'sabah', 'sarawak', 'penang', 'selangor', 'johor', 'kelantan', 'kedah',
  'macc', 'sprm', 'court', 'mahkamah', 'ag ', 'attorney', 'policy', 'dasar', 'subsidy', 'subsidi',
  'budget', 'belanjawan', 'tax', 'cukai', 'ron95', 'governance', 'tadbir urus', 'reform', 'reformasi',
  'mp ', 'mps', 'yb', 'adun', 'state assembly', 'dun', 'ag', 'agong', 'sultan', 'istana',
  '国会', '首相', '安华', '内阁', '部长', '政府', '团结政府', '选举', '州选', '补选', '法案',
  '沙巴', '砂拉越', '反贪会', '巫统', '行动党', '公正党', '伊党', '国盟', '希盟', '国阵', '土团党',
  '津贴', '财政预算', '改革', '议员', '上议院', '下议院',
];

function stripHtml(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/\s+/g, ' ')
    .trim();
}

function makeId(seed: string): string {
  return 'pm_' + crypto.createHash('sha256').update(seed).digest('hex').slice(0, 18);
}

function isBlockedHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) return true;
  if (
    host === 'localhost' ||
    host === '0.0.0.0' ||
    host === '::1' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.endsWith('.localhost')
  ) {
    return true;
  }
  const ipv4Match = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4Match) {
    const [a, b] = [Number(ipv4Match[1]), Number(ipv4Match[2])];
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
  }
  if (host.startsWith('fc') || host.startsWith('fd') || host.startsWith('fe80:')) {
    return true;
  }
  return false;
}

function safeUrl(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return '';
    if (parsed.username || parsed.password) return '';
    if (isBlockedHost(parsed.hostname)) return '';
    return parsed.href.slice(0, 600);
  } catch {
    return '';
  }
}

const LIKELY_PAYWALL_DOMAINS = [
  'malaysiakini.com',
  'theedgemalaysia.com',
  'straitstimes.com',
  'scmp.com',
  'bloomberg.com',
  'ft.com',
];

function isLikelyPaywalled(url: string): boolean {
  try {
    const host = new URL(url).hostname.toLowerCase();
    return LIKELY_PAYWALL_DOMAINS.some((d) => host === d || host.endsWith(`.${d}`));
  } catch {
    return false;
  }
}

function toIsoDate(raw: unknown): string {
  if (typeof raw === 'string' && raw.trim()) {
    const parsed = new Date(raw.trim());
    if (!Number.isNaN(parsed.getTime())) {
      return parsed.toISOString();
    }
  }
  return new Date().toISOString();
}

function extractTopicGuess(text: string): string[] {
  const lower = text.toLowerCase();
  const topics: string[] = [];
  if (/parliament|parlimen|dewan|hansard|bill|ruu|国会|下议院|上议院|法案/.test(lower)) topics.push('Parliament');
  if (/budget|belanjawan|subsid|ron95|tax|cukai|economy|ekonomi|ringgit|trade|tariff|津贴|预算|经济|税/.test(lower)) topics.push('Economy');
  if (/election|prn|prk|pru|ge16|by-election|spr|ec |voter|undi|选举|州选|补选/.test(lower)) topics.push('Elections');
  if (/sabah|sarawak|gps|grs|ma63|borneo|state|dun|adun|沙巴|砂拉越/.test(lower)) topics.push('Federal–State');
  if (/macc|sprm|court|mahkamah|reform|reformasi|governance|corruption|rasuah|integrity|反贪|改革|司法/.test(lower)) topics.push('Governance');
  if (/asean|china|us |foreign|diplom|trade|singapore|thailand|外交|东盟/.test(lower)) topics.push('Foreign Affairs');
  if (topics.length === 0) topics.push('Politics');
  return topics.slice(0, 3);
}

function extractJsonBlock(text: string): string {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced?.[1]) return fenced[1].trim();
  const firstArr = text.indexOf('[');
  const firstObj = text.indexOf('{');
  if (firstArr !== -1 && (firstObj === -1 || firstArr < firstObj)) {
    const lastArr = text.lastIndexOf(']');
    if (lastArr > firstArr) return text.slice(firstArr, lastArr + 1);
  }
  if (firstObj !== -1) {
    const lastObj = text.lastIndexOf('}');
    if (lastObj > firstObj) return text.slice(firstObj, lastObj + 1);
  }
  return text.trim();
}

function collectCitations(interaction: { steps?: Array<Record<string, unknown>> }): Array<{ url: string; title: string }> {
  const map = new Map<string, string>();
  for (const step of interaction.steps ?? []) {
    if (step?.type === 'model_output' && Array.isArray(step.content)) {
      for (const block of step.content as Array<Record<string, unknown>>) {
        if (block?.type === 'text' && Array.isArray(block.annotations)) {
          for (const ann of block.annotations as Array<Record<string, unknown>>) {
            if (ann?.type === 'url_citation' && typeof ann.url === 'string') {
              const clean = safeUrl(ann.url);
              if (clean && !map.has(clean)) {
                map.set(clean, typeof ann.title === 'string' && ann.title.trim() ? ann.title.trim() : clean);
              }
            }
          }
        }
      }
    }
  }
  return Array.from(map.entries()).map(([url, title]) => ({ url, title }));
}

function isPoliticallyRelevant(title: string, summary: string, query: string): boolean {
  const combined = `${title} ${summary}`.toLowerCase();
  if (query.trim()) {
    const tokens = query.toLowerCase().split(/\s+/).filter((t) => t.length >= 2);
    if (tokens.some((t) => combined.includes(t))) return true;
  }
  return POLITICAL_KEYWORDS.some((kw) => combined.includes(kw));
}

async function fetchRssFeed(
  feed: FeedSourceConfig,
  query: string
): Promise<{ items: NewsItem[]; status: ChannelStatus }> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 7500);
  try {
    const response = await fetch(feed.url, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'PantauMY-CivicMonitor/1.0 (+https://pantaumy.local)',
        Accept: 'application/rss+xml, application/xml, text/xml;q=0.9, */*;q=0.8',
      },
    });
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
    const xml = await response.text();
    const parsed = xmlParser.parse(xml) as Record<string, unknown>;

    const rssChannel = (parsed?.rss as Record<string, unknown> | undefined)?.channel as Record<string, unknown> | undefined;
    const atomFeed = parsed?.feed as Record<string, unknown> | undefined;
    let rawItems: unknown[] = [];

    if (rssChannel?.item) {
      rawItems = Array.isArray(rssChannel.item) ? rssChannel.item : [rssChannel.item];
    } else if (atomFeed?.entry) {
      rawItems = Array.isArray(atomFeed.entry) ? atomFeed.entry : [atomFeed.entry];
    }

    const collected: NewsItem[] = [];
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
      const url = safeUrl(link);
      if (!title || !url) continue;
      if (!isPoliticallyRelevant(title, desc, query)) continue;

      const publishedAt = toIsoDate(entry.pubDate ?? entry.published ?? entry.updated ?? entry['dc:date']);
      collected.push({
        id: makeId(url),
        titleOriginal: title.slice(0, 380),
        titleEn: title.slice(0, 380),
        summary: (desc || 'Headline captured from live RSS feed. Select Deep Dive to extract full context.').slice(0, 900),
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

    return {
      items: collected.slice(0, 10),
      status: {
        name: feed.name,
        method: 'rss',
        sourceGroup: feed.sourceGroup,
        language: feed.language,
        ok: true,
        count: Math.min(collected.length, 10),
      },
    };
  } catch (err) {
    return {
      items: [],
      status: {
        name: feed.name,
        method: 'rss',
        sourceGroup: feed.sourceGroup,
        language: feed.language,
        ok: false,
        count: 0,
        error: err instanceof Error ? (err.name === 'AbortError' ? 'Timeout (7.5s)' : err.message) : 'Feed error',
      },
    };
  } finally {
    clearTimeout(timeout);
  }
}

async function runGroundedSearch(opts: {
  channelName: string;
  sourceGroup: SourceGroup;
  languageHint: NewsLanguage | 'MIXED';
  prompt: string;
  dateStart: string;
  dateEnd: string;
}): Promise<{ items: NewsItem[]; milestones: TimelineMilestone[]; status: ChannelStatus }> {
  if (!process.env.GEMINI_API_KEY) {
    return {
      items: [],
      milestones: [],
      status: {
        name: opts.channelName,
        method: 'web_search',
        sourceGroup: opts.sourceGroup,
        language: opts.languageHint,
        ok: false,
        count: 0,
        error: 'GEMINI_API_KEY is not configured on the server.',
      },
    };
  }

  try {
    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      input: opts.prompt,
      system_instruction:
        opts.sourceGroup === 'social_unverified'
          ? 'You monitor PUBLIC Malaysian social media commentary (X/Twitter, Reddit r/malaysia, Threads, Facebook, TikTok) via Google Search strictly as UNVERIFIED public context. Never fabricate posts or URLs. Translate Chinese posts into BOTH English (titleEn, summaryEn) and Bahasa Malaysia (titleBm, summaryBm); keep EN/BM posts as-is. Return strictly valid JSON in a ```json code block: {"items":[{"titleOriginal":string,"titleEn":string,"titleBm":string|null,"summary":string,"summaryEn":string|null,"summaryBm":string|null,"outlet":string,"platform":string,"language":"EN"|"BM"|"ZH","publishedAt":"YYYY-MM-DD","url":string,"topics":string[],"entities":string[]}],"milestones":[]}.'
          : 'You are a neutral Malaysian civic news monitor. Use Google Search to gather real, verifiable recent developments ONLY from published reporting and official sources. Never fabricate URLs, dates, quotes, or headlines. For BM or English articles, keep titleOriginal and summary in the original language (EN or BM). For Chinese (ZH) articles, ALWAYS provide BOTH English (titleEn, summaryEn) AND Bahasa Malaysia (titleBm, summaryBm) translations while preserving the original Chinese headline in titleOriginal. Return strictly valid JSON inside a single ```json code block with shape: {"items":[{"titleOriginal":string,"titleEn":string,"titleBm":string|null,"summary":string,"summaryEn":string|null,"summaryBm":string|null,"outlet":string,"language":"EN"|"BM"|"ZH","publishedAt":"YYYY-MM-DD","url":string,"topics":string[],"entities":string[],"parliamentSitting":string|null,"paywalled":boolean|null}],"milestones":[{"date":"YYYY-MM-DD","label":string,"category":"parliament"|"policy"|"election"|"economy"|"governance","summary":string}]}.',
      tools: [{ type: 'google_search' }],
      store: false,
    });

    const rawText = interaction.output_text ?? '';
    const citations = collectCitations(interaction as unknown as { steps?: Array<Record<string, unknown>> });

    let parsed: { items?: Array<Record<string, unknown>>; milestones?: Array<Record<string, unknown>> } = {};
    try {
      parsed = JSON.parse(extractJsonBlock(rawText));
    } catch {
      parsed = { items: [], milestones: [] };
    }

    const rawItems = Array.isArray(parsed.items) ? parsed.items : [];
    const items: NewsItem[] = [];

    for (let i = 0; i < rawItems.length; i += 1) {
      const r = rawItems[i];
      if (!r || typeof r !== 'object') continue;
      const titleOriginal = typeof r.titleOriginal === 'string' ? r.titleOriginal.trim() : '';
      const titleEn = typeof r.titleEn === 'string' && r.titleEn.trim() ? r.titleEn.trim() : titleOriginal;
      if (!titleOriginal) continue;

      let url = safeUrl(r.url);
      if (!url && citations[i]?.url) {
        url = citations[i].url;
      }
      if (!url && citations[0]?.url) {
        url = citations[0].url;
      }
      if (!url) continue;

      const lang: NewsLanguage =
        r.language === 'BM' || r.language === 'ZH' || r.language === 'EN'
          ? r.language
          : opts.languageHint === 'ZH'
            ? 'ZH'
            : opts.languageHint === 'BM'
              ? 'BM'
              : 'EN';

      const publishedRaw = typeof r.publishedAt === 'string' && r.publishedAt.trim() ? r.publishedAt.trim() : opts.dateEnd;
      const parsedDate = new Date(publishedRaw);
      const publishedAt = Number.isNaN(parsedDate.getTime()) ? new Date().toISOString() : parsedDate.toISOString();

      const topics = Array.isArray(r.topics)
        ? r.topics.filter((t): t is string => typeof t === 'string' && t.trim().length > 0).slice(0, 4)
        : extractTopicGuess(`${titleEn} ${String(r.summary ?? '')}`);

      const entities = Array.isArray(r.entities)
        ? r.entities.filter((e): e is string => typeof e === 'string' && e.trim().length > 0).slice(0, 6)
        : [];

      const titleBm =
        typeof r.titleBm === 'string' && r.titleBm.trim() ? r.titleBm.trim().slice(0, 380) : undefined;
      const summaryEn =
        typeof r.summaryEn === 'string' && r.summaryEn.trim() ? r.summaryEn.trim().slice(0, 1000) : undefined;
      const summaryBm =
        typeof r.summaryBm === 'string' && r.summaryBm.trim() ? r.summaryBm.trim().slice(0, 1000) : undefined;
      const baseSummary =
        (typeof r.summary === 'string' ? r.summary.trim() : '').slice(0, 1000) ||
        summaryEn ||
        summaryBm ||
        'Verified via live web search grounding.';

      items.push({
        id: makeId(`${url}|${titleOriginal}`),
        titleOriginal: titleOriginal.slice(0, 380),
        titleEn: titleEn.slice(0, 380),
        titleBm,
        summary: baseSummary,
        summaryEn: lang === 'ZH' ? summaryEn ?? baseSummary : summaryEn,
        summaryBm: lang === 'ZH' ? summaryBm : undefined,
        outlet: (typeof r.outlet === 'string' && r.outlet.trim() ? r.outlet.trim() : opts.channelName).slice(0, 100),
        sourceGroup: opts.sourceGroup,
        language: lang,
        publishedAt,
        url,
        topics: topics.length > 0 ? topics : ['Politics'],
        entities,
        ingestionMethod: 'web_search',
        parliamentSitting:
          typeof r.parliamentSitting === 'string' && r.parliamentSitting.trim()
            ? r.parliamentSitting.trim().slice(0, 120)
            : undefined,
        paywalled:
          opts.sourceGroup === 'social_unverified'
            ? false
            : Boolean(r.paywalled) || isLikelyPaywalled(url),
        verificationStatus:
          opts.sourceGroup === 'social_unverified' ? 'unverified' : 'verified_source',
        platform:
          opts.sourceGroup === 'social_unverified' && typeof r.platform === 'string' && r.platform.trim()
            ? r.platform.trim().slice(0, 40)
            : undefined,
      });
    }

    const milestones: TimelineMilestone[] = [];
    if (Array.isArray(parsed.milestones)) {
      for (const m of parsed.milestones) {
        if (!m || typeof m !== 'object') continue;
        const date = typeof m.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(m.date) ? m.date : '';
        const label = typeof m.label === 'string' ? m.label.trim() : '';
        if (!date || !label) continue;
        const cat =
          m.category === 'parliament' ||
          m.category === 'policy' ||
          m.category === 'election' ||
          m.category === 'economy' ||
          m.category === 'governance'
            ? m.category
            : 'policy';
        milestones.push({
          id: makeId(`ms|${date}|${label}`),
          date,
          label: label.slice(0, 60),
          category: cat,
          itemCount: 1,
          summary: typeof m.summary === 'string' ? m.summary.trim().slice(0, 240) : label,
        });
      }
    }

    return {
      items,
      milestones,
      status: {
        name: opts.channelName,
        method: 'web_search',
        sourceGroup: opts.sourceGroup,
        language: opts.languageHint,
        ok: true,
        count: items.length,
      },
    };
  } catch (err) {
    return {
      items: [],
      milestones: [],
      status: {
        name: opts.channelName,
        method: 'web_search',
        sourceGroup: opts.sourceGroup,
        language: opts.languageHint,
        ok: false,
        count: 0,
        error: err instanceof Error ? err.message.slice(0, 180) : 'Grounded search failed',
      },
    };
  }
}

async function enrichNonEnglishRss(items: NewsItem[]): Promise<NewsItem[]> {
  if (!process.env.GEMINI_API_KEY) return items;
  // Translate Chinese (ZH) RSS items into BOTH English and Bahasa Malaysia.
  // Keep BM and EN items in their original language as published.
  const targets = items.filter((it) => it.ingestionMethod === 'rss' && it.language === 'ZH').slice(0, 12);
  if (targets.length === 0) return items;

  try {
    const compact = targets.map((t) => ({
      id: t.id,
      title: t.titleOriginal,
      desc: t.summary.slice(0, 260),
    }));

    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      input: `Translate these Chinese-language Malaysian political news headlines and descriptions into BOTH clear, neutral English (titleEn, summaryEn) AND natural formal Bahasa Malaysia (titleBm, summaryBm). Also list up to 4 political entities (MPs, ministries, coalitions, states). Input:\n${JSON.stringify(compact)}`,
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              id: { type: 'string' },
              titleEn: { type: 'string' },
              titleBm: { type: 'string' },
              summaryEn: { type: 'string' },
              summaryBm: { type: 'string' },
              entities: { type: 'array', items: { type: 'string' } },
            },
            required: ['id', 'titleEn', 'titleBm', 'summaryEn', 'summaryBm'],
          },
        },
      },
    });

    const enrichedList = JSON.parse(interaction.output_text?.trim() || '[]') as Array<{
      id: string;
      titleEn: string;
      titleBm: string;
      summaryEn: string;
      summaryBm: string;
      entities?: string[];
    }>;

    const byId = new Map(enrichedList.map((e) => [e.id, e]));
    return items.map((it) => {
      const match = byId.get(it.id);
      if (!match) return it;
      return {
        ...it,
        titleEn: match.titleEn?.trim() || it.titleEn,
        titleBm: match.titleBm?.trim() || it.titleBm,
        summary: match.summaryEn?.trim() || it.summary,
        summaryEn: match.summaryEn?.trim() || it.summaryEn,
        summaryBm: match.summaryBm?.trim() || it.summaryBm,
        entities: Array.isArray(match.entities) ? match.entities.slice(0, 5) : it.entities,
      };
    });
  } catch {
    return items;
  }
}

function deduplicateAndCluster(items: NewsItem[]): NewsItem[] {
  const byUrl = new Map<string, NewsItem>();
  for (const item of items) {
    const key = item.url.replace(/[?#].*$/, '').replace(/\/+$/, '').toLowerCase();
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

function buildMilestones(items: NewsItem[], seedMilestones: TimelineMilestone[]): TimelineMilestone[] {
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
          id: makeId(`spike|${date}`),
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

async function createServer() {
  const app = express();
  app.disable('x-powered-by');
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true, hasGeminiKey: Boolean(process.env.GEMINI_API_KEY) });
  });

  app.post('/api/scrub', async (req: Request, res: Response) => {
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const query = typeof body.query === 'string' ? body.query.trim().slice(0, 180) : '';
      const todayIso = new Date().toISOString().slice(0, 10);
      const defaultStart = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
      const dateStart =
        typeof body.dateStart === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.dateStart)
          ? body.dateStart
          : defaultStart;
      const dateEnd =
        typeof body.dateEnd === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.dateEnd)
          ? body.dateEnd
          : todayIso;

      const requestedGroups: SourceGroup[] = Array.isArray(body.sourceGroups)
        ? body.sourceGroups.filter(
            (g): g is SourceGroup =>
              g === 'en_bm_media' ||
              g === 'chinese_media' ||
              g === 'hansard_official' ||
              g === 'social_unverified'
          )
        : ['en_bm_media', 'chinese_media', 'hansard_official', 'social_unverified'];

      const requestedLangs: NewsLanguage[] = Array.isArray(body.languages)
        ? body.languages.filter((l): l is NewsLanguage => l === 'EN' || l === 'BM' || l === 'ZH')
        : ['EN', 'BM', 'ZH'];

      const groupSet = new Set<SourceGroup>(
        requestedGroups.length
          ? requestedGroups
          : ['en_bm_media', 'chinese_media', 'hansard_official', 'social_unverified']
      );
      const langSet = new Set<NewsLanguage>(requestedLangs.length ? requestedLangs : ['EN', 'BM', 'ZH']);

      const selectedFeeds = RSS_FEEDS.filter(
        (f) => groupSet.has(f.sourceGroup) && langSet.has(f.language)
      );

      const topicClause = query ? ` focusing specifically on "${query}"` : '';
      const searchTasks: Array<Promise<{ items: NewsItem[]; milestones: TimelineMilestone[]; status: ChannelStatus }>> = [];

      if (groupSet.has('en_bm_media') && (langSet.has('EN') || langSet.has('BM'))) {
        searchTasks.push(
          runGroundedSearch({
            channelName: 'EN & BM Dailies (Search)',
            sourceGroup: 'en_bm_media',
            languageHint: langSet.has('BM') && !langSet.has('EN') ? 'BM' : 'EN',
            dateStart,
            dateEnd,
            prompt: `Search Malaysian political news published between ${dateStart} and ${dateEnd}${topicClause} from outlets including Free Malaysia Today, Berita Harian, Malay Mail, Bernama, The Star, and Malaysiakini. Return 6 to 8 distinct news items spread across the date range plus 2 to 3 key political timeline milestones. Use exact source URLs from search results. Keep English articles in English and Bahasa Malaysia articles in Bahasa Malaysia as published (present either way without forcing translation).`,
          })
        );
      }

      if (groupSet.has('chinese_media') && langSet.has('ZH')) {
        searchTasks.push(
          runGroundedSearch({
            channelName: 'Chinese Dailies (Search)',
            sourceGroup: 'chinese_media',
            languageHint: 'ZH',
            dateStart,
            dateEnd,
            prompt: `Search Malaysian political news published between ${dateStart} and ${dateEnd}${topicClause} from Chinese-language Malaysian outlets including Sin Chew Daily (星洲日报), China Press (中国报), Oriental Daily Malaysia (东方日报), and Malaysiakini Chinese (当今大马). Return 4 to 6 distinct items with language set to "ZH", original Chinese headline in titleOriginal, accurate English translation in titleEn and summaryEn, AND natural formal Bahasa Malaysia translation in titleBm and summaryBm. Set summary equal to summaryEn.`,
          })
        );
      }

      if (groupSet.has('hansard_official')) {
        searchTasks.push(
          runGroundedSearch({
            channelName: 'Parliament Hansard & Official',
            sourceGroup: 'hansard_official',
            languageHint: 'MIXED',
            dateStart,
            dateEnd,
            prompt: `Search Malaysian Parliament Hansard debates (hansard.parlimen.gov.my, parlimen.gov.my), Dewan Rakyat / Dewan Negara bills, Prime Minister's Office statements, and official ministry press releases published between ${dateStart} and ${dateEnd}${topicClause}. Return 4 to 6 verifiable items with exact URLs, concise neutral English summaries, and parliamentSitting label (e.g. "Dewan Rakyat Sitting" or "PMO Official Statement") when applicable, plus 1 to 2 parliament/policy milestones.`,
          })
        );
      }

      if (groupSet.has('social_unverified')) {
        searchTasks.push(
          runGroundedSearch({
            channelName: 'Social Media Signals (Unverified)',
            sourceGroup: 'social_unverified',
            languageHint: 'MIXED',
            dateStart,
            dateEnd,
            prompt: `Search public Malaysian political discussion and commentary posted between ${dateStart} and ${dateEnd}${topicClause} on Reddit (r/malaysia), X/Twitter, Threads, Facebook, or TikTok (or news coverage summarizing viral public reaction). Return 3 to 4 distinct items representing notable public sentiment or unverified claims circulating online, with platform (e.g. "Reddit", "X", "Threads"), exact URL, and clear neutral framing stating that it is unverified social discussion.`,
          })
        );
      }

      const [rssResults, searchResults] = await Promise.all([
        Promise.allSettled(selectedFeeds.map((f) => fetchRssFeed(f, query))),
        Promise.allSettled(searchTasks),
      ]);

      const channelStatuses: ChannelStatus[] = [];
      let rawItems: NewsItem[] = [];
      let rawMilestones: TimelineMilestone[] = [];

      for (const r of rssResults) {
        if (r.status === 'fulfilled') {
          rawItems.push(...r.value.items);
          channelStatuses.push(r.value.status);
        }
      }

      for (const r of searchResults) {
        if (r.status === 'fulfilled') {
          rawItems.push(...r.value.items);
          rawMilestones.push(...r.value.milestones);
          channelStatuses.push(r.value.status);
        }
      }

      // Translate/enrich non-English RSS items in a compact batch
      rawItems = await enrichNonEnglishRss(rawItems);

      // Filter strictly by requested languages after ingestion
      const filteredItems = rawItems.filter((it) => langSet.has(it.language) && groupSet.has(it.sourceGroup));
      const items = deduplicateAndCluster(filteredItems);
      const milestones = buildMilestones(items, rawMilestones);

      res.json({
        items,
        milestones,
        channelStatuses,
        scrapedAt: new Date().toISOString(),
        query,
        dateStart,
        dateEnd,
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unexpected server error while scrubbing news.',
      });
    }
  });

  app.post('/api/summarize', async (req: Request, res: Response) => {
    if (!process.env.GEMINI_API_KEY) {
      res.status(503).json({ error: 'GEMINI_API_KEY is not configured on the server.' });
      return;
    }

    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const url = safeUrl(body.url);
      const title = typeof body.title === 'string' ? body.title.trim().slice(0, 380) : '';
      const summary = typeof body.summary === 'string' ? body.summary.trim().slice(0, 900) : '';
      const sourceLang = typeof body.language === 'string' ? body.language : 'EN';
      const targetLang = body.translationTarget === 'BM' ? 'BM' : 'EN';

      if (!title && !url) {
        res.status(400).json({ error: 'Article title or URL is required.' });
        return;
      }

      const outputLangInstruction =
        sourceLang === 'ZH'
          ? targetLang === 'BM'
            ? 'Write the entire briefing strictly in natural, formal Bahasa Malaysia (translated from Chinese source).'
            : 'Write the entire briefing strictly in clear, neutral English (translated from Chinese source).'
          : sourceLang === 'BM'
            ? 'Write the briefing in clear Bahasa Malaysia (matching the article) or concise English if clearer.'
            : 'Write the briefing in clear, neutral English.';

      const paywallHint = isLikelyPaywalled(url) || Boolean(body.paywalled);
      const paywallInstruction = paywallHint
        ? 'NOTE: The original URL may be behind a publisher paywall. Do NOT bypass or fabricate paywalled text. Instead, use Google Search to corroborate the same event using open-access Malaysian reporting (e.g. Bernama, Free Malaysia Today, Astro Awani, Sinar Harian, Malay Mail, Parliament Hansard) and list them in openSources.'
        : 'Also find open-access corroborating coverage in openSources if helpful.';

      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        input: `Provide a neutral, factual civic briefing on this Malaysian political development. Read the source URL only if publicly accessible and corroborate key stakeholder positions via search. ${outputLangInstruction} ${paywallInstruction} Also note any notable public discussion from social media (X, Reddit r/malaysia, Threads) strictly inside socialContext tagged as unverified.\n\nHeadline: ${title}\nExisting summary: ${summary}\nURL: ${url || 'N/A'}\n\nReturn strictly valid JSON in a \`\`\`json code block:\n{"headline":string,"keyTakeaways":string[],"stakeholders":[{"actor":string,"position":string}],"policyContext":string,"watchNext":string[],"paywallNote":string|null,"openSources":[{"title":string,"outlet":string,"url":string}],"socialContext":[{"platform":string,"summary":string,"url":string|null}]}`,
        system_instruction:
          'You are an impartial Malaysian policy analyst. Present multiple stakeholder perspectives fairly without partisan bias, fabricated quotes, or arbitrary numerical scores. Never bypass paywalls or invent social media posts.',
        tools: url ? [{ type: 'url_context' }, { type: 'google_search' }] : [{ type: 'google_search' }],
        store: false,
      });

      const citations = collectCitations(interaction as unknown as { steps?: Array<Record<string, unknown>> });
      const rawText = interaction.output_text ?? '';
      let parsed: Partial<DeepDiveAnalysis> = {};
      try {
        parsed = JSON.parse(extractJsonBlock(rawText));
      } catch {
        parsed = {
          headline: title,
          keyTakeaways: [rawText.replace(/```[\s\S]*?```/g, '').trim().slice(0, 420) || summary],
          stakeholders: [],
          policyContext: 'Extended briefing extracted from publicly accessible context.',
          watchNext: [],
        };
      }

      const openSources = Array.isArray(parsed.openSources)
        ? parsed.openSources
            .filter((o): o is { title: string; outlet?: string; url: string } => Boolean(o && typeof o.title === 'string' && safeUrl(o.url)))
            .map((o) => ({ title: o.title.trim(), outlet: typeof o.outlet === 'string' ? o.outlet.trim() : undefined, url: safeUrl(o.url) }))
            .slice(0, 5)
        : [];

      const socialContext = Array.isArray(parsed.socialContext)
        ? parsed.socialContext
            .filter((s): s is { platform: string; summary: string; url?: string } => Boolean(s && typeof s.platform === 'string' && typeof s.summary === 'string'))
            .map((s) => ({ platform: s.platform.trim(), summary: s.summary.trim(), url: safeUrl(s.url) || undefined }))
            .slice(0, 4)
        : [];

      const analysis: DeepDiveAnalysis = {
        headline: typeof parsed.headline === 'string' && parsed.headline.trim() ? parsed.headline.trim() : title,
        keyTakeaways: Array.isArray(parsed.keyTakeaways)
          ? parsed.keyTakeaways.filter((k): k is string => typeof k === 'string').slice(0, 5)
          : [],
        stakeholders: Array.isArray(parsed.stakeholders)
          ? parsed.stakeholders
              .filter(
                (s): s is { actor: string; position: string } =>
                  Boolean(s) && typeof s.actor === 'string' && typeof s.position === 'string'
              )
              .slice(0, 5)
          : [],
        policyContext: typeof parsed.policyContext === 'string' ? parsed.policyContext.trim() : summary,
        watchNext: Array.isArray(parsed.watchNext)
          ? parsed.watchNext.filter((w): w is string => typeof w === 'string').slice(0, 4)
          : [],
        paywallNote:
          typeof parsed.paywallNote === 'string' && parsed.paywallNote.trim()
            ? parsed.paywallNote.trim()
            : paywallHint
              ? 'This outlet may place full text behind a subscriber paywall. Summary below draws strictly from public headlines and open-access corroboration.'
              : undefined,
        openSources,
        socialContext,
        citations: citations.slice(0, 8),
      };

      res.json(analysis);
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Unable to generate article deep dive.',
      });
    }
  });

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, ws: false },
      appType: 'spa',
    });
    // Vite 8 injects /@vite/client in middleware mode even when hmr/ws are false,
    // which attempts a WebSocket connection to port 24678 behind the HTTPS proxy.
    app.get('/@vite/client', async (_req: Request, res: Response, next) => {
      try {
        const result = await vite.transformRequest('/@vite/client');
        if (!result?.code) {
          next();
          return;
        }
        const patched = result.code
          .replace(
            'transport.connect(createHMRHandler(handleMessage));',
            '/* HMR WebSocket disabled in middleware mode */'
          )
          .replace(
            'else throw new SendBeforeConnectError("send was called before connect");',
            'else return;'
          )
          .replace(
            'else throw new SendBeforeConnectError("invoke was called before connect");',
            'else return undefined;'
          );
        res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
        res.setHeader('Cache-Control', 'no-store');
        res.send(patched);
      } catch {
        next();
      }
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req: Request, res: Response) => {
      const indexFile = path.join(distPath, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`PantauMY server listening on http://0.0.0.0:${PORT}`);
  });
}

createServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
