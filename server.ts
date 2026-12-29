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
  TranslationTarget,
} from './src/types.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

// Prevent repeated slow 429 retries when the Gemini quota window is exhausted.
let geminiCooldownUntil = 0;

function isQuotaError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err ?? '');
  return /\b429\b|quota|rate[- ]limit|RESOURCE_EXHAUSTED/i.test(msg);
}

function markGeminiQuotaHit(err: unknown): void {
  if (isQuotaError(err)) {
    geminiCooldownUntil = Date.now() + 90_000;
  }
}

function hasCjk(text?: string): boolean {
  if (!text) return false;
  return /[\u3400-\u9fff\uf900-\ufaff]/.test(text);
}

async function translateTextViaPublicApi(text: string, target: 'en' | 'ms'): Promise<string> {
  const cleaned = text.trim().slice(0, 900);
  if (!cleaned) return '';
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const url = new URL('https://translate.googleapis.com/translate_a/single');
    url.searchParams.set('client', 'gtx');
    url.searchParams.set('sl', 'zh-CN');
    url.searchParams.set('tl', target);
    url.searchParams.set('dt', 't');
    url.searchParams.set('q', cleaned);
    const res = await fetch(url.toString(), { signal: controller.signal });
    if (!res.ok) return '';
    const data = (await res.json()) as unknown;
    if (!Array.isArray(data) || !Array.isArray(data[0])) return '';
    const translated = (data[0] as unknown[])
      .map((seg) => (Array.isArray(seg) && typeof seg[0] === 'string' ? seg[0] : ''))
      .join('')
      .trim();
    return translated;
  } catch {
    return '';
  } finally {
    clearTimeout(timer);
  }
}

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
  if (!process.env.GEMINI_API_KEY || Date.now() < geminiCooldownUntil) {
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
        error: !process.env.GEMINI_API_KEY
          ? 'GEMINI_API_KEY is not configured on the server.'
          : 'Search quota temporarily cooling down — live RSS feeds remain active.',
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
    markGeminiQuotaHit(err);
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
  // Translate ANY Chinese-language item (RSS or search) missing English or BM text.
  const targets = items
    .filter(
      (it) =>
        (it.language === 'ZH' || hasCjk(it.titleOriginal)) &&
        (!it.titleEn?.trim() || hasCjk(it.titleEn) || !it.titleBm?.trim() || hasCjk(it.titleBm))
    )
    .slice(0, 16);
  if (targets.length === 0) return items;

  const byId = new Map<
    string,
    { titleEn?: string; titleBm?: string; summaryEn?: string; summaryBm?: string; entities?: string[] }
  >();

  // Tier 1: Gemini batch translation (skipped immediately if quota cooling down)
  if (process.env.GEMINI_API_KEY && Date.now() >= geminiCooldownUntil) {
    try {
      const compact = targets.map((t) => ({
        id: t.id,
        title: t.titleOriginal,
        desc: (t.summary || '').slice(0, 260),
      }));

      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        input: `Translate these Chinese-language Malaysian political news headlines and descriptions into BOTH clear, neutral English (titleEn, summaryEn) AND natural formal Bahasa Malaysia (titleBm, summaryBm). Also list up to 4 political entities. Return strictly valid JSON inside a \`\`\`json code block as an array: [{"id":string,"titleEn":string,"titleBm":string,"summaryEn":string,"summaryBm":string,"entities":string[]}].\n\nInput:\n${JSON.stringify(compact)}`,
        store: false,
      });

      const parsed = JSON.parse(extractJsonBlock(interaction.output_text ?? '[]')) as Array<{
        id?: string;
        titleEn?: string;
        titleBm?: string;
        summaryEn?: string;
        summaryBm?: string;
        entities?: string[];
      }>;
      if (Array.isArray(parsed)) {
        for (const e of parsed) {
          if (e?.id) {
            byId.set(e.id, {
              titleEn: e.titleEn?.trim(),
              titleBm: e.titleBm?.trim(),
              summaryEn: e.summaryEn?.trim(),
              summaryBm: e.summaryBm?.trim(),
              entities: Array.isArray(e.entities) ? e.entities.slice(0, 5) : undefined,
            });
          }
        }
      }
    } catch (err) {
      markGeminiQuotaHit(err);
      console.warn('Gemini ZH translation failed; falling back to direct EN/BM translator.');
    }
  }

  // Tier 2: Fast direct EN/BM fallback for any item still containing Chinese characters
  const stillMissing = targets.filter((t) => {
    const m = byId.get(t.id);
    const enOk = m?.titleEn && !hasCjk(m.titleEn);
    const bmOk = m?.titleBm && !hasCjk(m.titleBm);
    return !enOk || !bmOk;
  });

  if (stillMissing.length > 0) {
    await Promise.all(
      stillMissing.map(async (t) => {
        const prev = byId.get(t.id) ?? {};
        const origSummary = hasCjk(t.summary) ? t.summary : '';
        const [titleEn, titleBm, summaryEn, summaryBm] = await Promise.all([
          prev.titleEn && !hasCjk(prev.titleEn)
            ? Promise.resolve(prev.titleEn)
            : translateTextViaPublicApi(t.titleOriginal, 'en'),
          prev.titleBm && !hasCjk(prev.titleBm)
            ? Promise.resolve(prev.titleBm)
            : translateTextViaPublicApi(t.titleOriginal, 'ms'),
          prev.summaryEn && !hasCjk(prev.summaryEn)
            ? Promise.resolve(prev.summaryEn)
            : origSummary
              ? translateTextViaPublicApi(origSummary, 'en')
              : Promise.resolve(''),
          prev.summaryBm && !hasCjk(prev.summaryBm)
            ? Promise.resolve(prev.summaryBm)
            : origSummary
              ? translateTextViaPublicApi(origSummary, 'ms')
              : Promise.resolve(''),
        ]);
        byId.set(t.id, {
          ...prev,
          titleEn: titleEn || prev.titleEn,
          titleBm: titleBm || prev.titleBm,
          summaryEn: summaryEn || prev.summaryEn,
          summaryBm: summaryBm || prev.summaryBm,
        });
      })
    );
  }

  return items.map((it) => {
    const match = byId.get(it.id);
    if (!match) return it;
    const nextEn = match.titleEn && !hasCjk(match.titleEn) ? match.titleEn : it.titleEn;
    const nextBm = match.titleBm && !hasCjk(match.titleBm) ? match.titleBm : it.titleBm;
    const nextSumEn = match.summaryEn && !hasCjk(match.summaryEn) ? match.summaryEn : it.summaryEn;
    const nextSumBm = match.summaryBm && !hasCjk(match.summaryBm) ? match.summaryBm : it.summaryBm;
    return {
      ...it,
      titleEn: nextEn,
      titleBm: nextBm,
      summary: nextSumEn || it.summary,
      summaryEn: nextSumEn,
      summaryBm: nextSumBm,
      entities: match.entities?.length ? match.entities : it.entities,
    };
  });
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
      markGeminiQuotaHit(err);
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Unable to generate article deep dive.',
      });
    }
  });

  app.post('/api/translate', async (req: Request, res: Response) => {
    try {
      const rawItems = Array.isArray((req.body as { items?: unknown })?.items)
        ? ((req.body as { items: Array<Record<string, unknown>> }).items).slice(0, 16)
        : [];
      if (rawItems.length === 0) {
        res.json({ translations: [] });
        return;
      }

      const translations = await Promise.all(
        rawItems.map(async (it) => {
          const id = typeof it.id === 'string' ? it.id : '';
          const titleOriginal = typeof it.titleOriginal === 'string' ? it.titleOriginal.trim().slice(0, 380) : '';
          const summaryOriginal = typeof it.summary === 'string' ? it.summary.trim().slice(0, 600) : '';
          if (!id || !titleOriginal) return null;

          const translateSummary = hasCjk(summaryOriginal);
          const [titleEn, titleBm, summaryEn, summaryBm] = await Promise.all([
            translateTextViaPublicApi(titleOriginal, 'en'),
            translateTextViaPublicApi(titleOriginal, 'ms'),
            translateSummary ? translateTextViaPublicApi(summaryOriginal, 'en') : Promise.resolve(''),
            translateSummary ? translateTextViaPublicApi(summaryOriginal, 'ms') : Promise.resolve(''),
          ]);

          return {
            id,
            titleEn: titleEn || undefined,
            titleBm: titleBm || undefined,
            summaryEn: summaryEn || undefined,
            summaryBm: summaryBm || undefined,
          };
        })
      );

      res.json({ translations: translations.filter(Boolean) });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Translation failed.',
      });
    }
  });

  app.post('/api/digest', async (req: Request, res: Response) => {
    try {
      const body = (req.body ?? {}) as {
        items?: Array<Record<string, unknown>>;
        language?: string;
      };
      const targetLang = body.language === 'BM' ? 'BM' : 'EN';
      const incoming = Array.isArray(body.items) ? body.items.slice(0, 15) : [];

      if (incoming.length === 0) {
        res.status(400).json({ error: 'No stories available to summarize.' });
        return;
      }

      const normalized = incoming
        .map((r) => ({
          title: typeof r.title === 'string' ? r.title.trim().slice(0, 260) : '',
          summary: typeof r.summary === 'string' ? r.summary.trim().slice(0, 320) : '',
          outlet: typeof r.outlet === 'string' ? r.outlet.trim().slice(0, 80) : 'Source',
          url: safeUrl(r.url),
          unverified: Boolean(r.unverified),
        }))
        .filter((x) => x.title);

      if (normalized.length === 0) {
        res.status(400).json({ error: 'No valid headlines to summarize.' });
        return;
      }

      if (process.env.GEMINI_API_KEY && Date.now() >= geminiCooldownUntil) {
        try {
          const langNote =
            targetLang === 'BM'
              ? 'Write the headline and every bullet strictly in clear, neutral Bahasa Malaysia.'
              : 'Write the headline and every bullet strictly in clear, neutral English.';

          const interaction = await ai.interactions.create({
            model: 'gemini-helium',
            input: `Synthesize these Malaysian political news items into a crisp, neutral executive bullet-point digest (5 to 7 bullets maximum). ${langNote} Attribute each bullet to its source outlet and set unverified=true if it draws from an unverified social media item. Do not invent facts.\n\nItems:\n${JSON.stringify(normalized)}\n\nReturn strictly valid JSON in a \`\`\`json code block:\n{"headline":string,"bullets":[{"text":string,"outlet":string,"url":string,"unverified":boolean}]}`,
            system_instruction:
              'You are a neutral Malaysian civic news editor. Produce balanced, attributed bullet points with zero partisan framing.',
            store: false,
          });

          const parsed = JSON.parse(extractJsonBlock(interaction.output_text ?? '{}')) as {
            headline?: string;
            bullets?: Array<Record<string, unknown>>;
          };

          const bullets = Array.isArray(parsed.bullets)
            ? parsed.bullets
                .filter((b) => b && typeof b.text === 'string' && b.text.trim())
                .map((b) => ({
                  text: String(b.text).trim().slice(0, 300),
                  outlet: typeof b.outlet === 'string' && b.outlet.trim() ? b.outlet.trim().slice(0, 80) : 'Source',
                  url: safeUrl(b.url) || undefined,
                  unverified: Boolean(b.unverified),
                }))
                .slice(0, 7)
            : [];

          if (bullets.length > 0) {
            res.json({
              generatedAt: new Date().toISOString(),
              language: targetLang,
              headline:
                typeof parsed.headline === 'string' && parsed.headline.trim()
                  ? parsed.headline.trim()
                  : targetLang === 'BM'
                    ? 'Ringkasan Berita Utama'
                    : 'Key Developments Digest',
              bullets,
              mode: 'ai',
            });
            return;
          }
        } catch (err) {
          markGeminiQuotaHit(err);
        }
      }

      // Deterministic extractive fallback (zero quota needed, fully attributed)
      const fallbackBullets = normalized.slice(0, 7).map((item) => {
        const snippet =
          item.summary && !/headline captured from live rss/i.test(item.summary)
            ? `${item.title} — ${item.summary.split(/(?<=[.!?])\s+/)[0].slice(0, 150)}`
            : item.title;
        return {
          text: snippet,
          outlet: item.outlet,
          url: item.url || undefined,
          unverified: item.unverified,
        };
      });

      res.json({
        generatedAt: new Date().toISOString(),
        language: targetLang,
        headline:
          targetLang === 'BM'
            ? `Ringkasan Pantas (${normalized.length} laporan)`
            : `Quick Bullet Summary (${normalized.length} stories)`,
        bullets: fallbackBullets,
        note:
          targetLang === 'BM'
            ? 'Dijana terus daripada tajuk dan ringkasan yang dimuatkan.'
            : 'Compiled directly from loaded headlines and translated summaries while AI quota resets.',
        mode: 'extractive',
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to build digest.',
      });
    }
  });

  app.post('/api/article', async (req: Request, res: Response) => {
    try {
      const body = (req.body ?? {}) as {
        url?: unknown;
        language?: unknown;
        translationTarget?: unknown;
        paywalled?: unknown;
      };
      const initialUrl = safeUrl(body.url);
      if (!initialUrl) {
        res.status(400).json({ error: 'A valid public article URL is required.' });
        return;
      }
      const sourceLang: NewsLanguage =
        body.language === 'BM' || body.language === 'ZH' || body.language === 'EN'
          ? body.language
          : 'EN';
      const targetLang: TranslationTarget = body.translationTarget === 'BM' ? 'BM' : 'EN';
      const knownPaywalled = Boolean(body.paywalled) || isLikelyPaywalled(initialUrl);

      if (knownPaywalled) {
        res.json({
          url: initialUrl,
          language: sourceLang,
          paywalled: true,
          paywallMessage:
            'This publisher restricts full articles behind a subscription paywall. PantauMY does not bypass paywalls — use "Open on Publisher" to read with your subscription, or click "Deep Dive" for open-access corroboration.',
          paragraphs: [],
          wordCount: 0,
          fetchedAt: new Date().toISOString(),
        });
        return;
      }

      // Fetch with manual redirect validation to prevent SSRF bypasses
      let currentUrl = initialUrl;
      let html = '';
      let finalStatus = 0;

      for (let hop = 0; hop < 4; hop += 1) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 8000);
        try {
          const response = await fetch(currentUrl, {
            method: 'GET',
            redirect: 'manual',
            signal: controller.signal,
            headers: {
              'User-Agent': 'PantauMY-CivicReader/1.0 (+https://pantaumy.local)',
              Accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.8',
              'Accept-Language': 'en-MY,ms-MY,zh-CN;q=0.8,en;q=0.7',
            },
          });
          finalStatus = response.status;
          if (response.status >= 300 && response.status < 400) {
            const loc = response.headers.get('location');
            if (!loc) break;
            const resolved = safeUrl(new URL(loc, currentUrl).toString());
            if (!resolved) {
              res.status(400).json({ error: 'Article redirect points to an unsupported address.' });
              return;
            }
            if (isLikelyPaywalled(resolved)) {
              res.json({
                url: resolved,
                language: sourceLang,
                paywalled: true,
                paywallMessage:
                  'This article redirects to a subscriber paywall. Open the source directly to read with your account.',
                paragraphs: [],
                wordCount: 0,
                fetchedAt: new Date().toISOString(),
              });
              return;
            }
            currentUrl = resolved;
            continue;
          }
          if (!response.ok) {
            res.status(502).json({
              error: `Publisher returned HTTP ${response.status}. Use "Open Source" to view it directly.`,
            });
            return;
          }
          const ct = (response.headers.get('content-type') || '').toLowerCase();
          if (!ct.includes('text/html') && !ct.includes('application/xhtml+xml')) {
            res.status(422).json({
              error: 'This link is not an HTML article page (for example a PDF Hansard). Use "Open Source" to view it.',
            });
            return;
          }
          const rawText = await response.text();
          html = rawText.slice(0, 1_500_000);
          break;
        } finally {
          clearTimeout(timer);
        }
      }

      if (!html) {
        res.status(502).json({
          error: `Could not retrieve article HTML (${finalStatus || 'no response'}). Use "Open Source" to read on the publisher site.`,
        });
        return;
      }

      // Detect paywall indicators in schema.org / page metadata
      const lowerHtml = html.toLowerCase();
      const htmlPaywalled =
        /"isaccessibleforfree"\s*:\s*(?:false|"false")/i.test(html) ||
        /class=["'][^"']*paywall-gate|data-paywall=["']true["']/i.test(html) ||
        lowerHtml.includes('for subscribers only') && lowerHtml.includes('subscribe now');

      // Prefer <article>, then <main>, else <body>
      const cleaned = html
        .replace(/<!--[\s\S]*?-->/g, ' ')
        .replace(/<(script|style|noscript|svg|iframe|form|nav|header|footer|aside|figure|figcaption|button)[^>]*>[\s\S]*?<\/\1>/gi, ' ');

      const articleMatch = cleaned.match(/<article[^>]*>([\s\S]*?)<\/article>/i);
      const mainMatch = cleaned.match(/<main[^>]*>([\s\S]*?)<\/main>/i);
      const scopeHtml = articleMatch?.[1] || mainMatch?.[1] || cleaned;

      const rawParas = Array.from(scopeHtml.matchAll(/<p[^>]*>([\s\S]*?)<\/p>/gi))
        .map((m) => stripHtml(m[1]))
        .filter((text) => {
          if (text.length < 40) return false;
          if (/cookie|copyright|all rights reserved|subscribe to our newsletter|follow us on|terms of service|privacy policy|read also:|baca juga:|advertisement|sponsored content|sign in to continue/i.test(text)) {
            return false;
          }
          return true;
        });

      // Deduplicate identical paragraphs
      const seen = new Set<string>();
      const uniqueParas: string[] = [];
      for (const p of rawParas) {
        const key = p.toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        uniqueParas.push(p);
        if (uniqueParas.length >= 28) break;
      }

      if (htmlPaywalled) {
        res.json({
          url: currentUrl,
          language: sourceLang,
          paywalled: true,
          paywallMessage:
            'This page signals subscriber-only access. Showing only the public lead snippet below; click "Open on Publisher" to read the full article.',
          paragraphs: uniqueParas.slice(0, 2),
          wordCount: uniqueParas.slice(0, 2).join(' ').split(/\s+/).filter(Boolean).length,
          fetchedAt: new Date().toISOString(),
        });
        return;
      }

      if (uniqueParas.length === 0) {
        res.status(422).json({
          error: 'This site loads article text dynamically via JavaScript. Click "Open Source" to read the full story directly.',
        });
        return;
      }

      let finalParagraphs = uniqueParas;
      let originalParagraphs: string[] | undefined;
      let translatedTo: TranslationTarget | undefined;

      const isZhArticle = sourceLang === 'ZH' || hasCjk(uniqueParas.slice(0, 3).join(' '));
      if (isZhArticle) {
        originalParagraphs = uniqueParas;
        const tl = targetLang === 'BM' ? 'ms' : 'en';
        const translated = await Promise.all(
          uniqueParas.slice(0, 14).map(async (p) => (await translateTextViaPublicApi(p, tl)) || p)
        );
        finalParagraphs = translated;
        translatedTo = targetLang;
      }

      const wordCount = finalParagraphs.join(' ').split(/\s+/).filter(Boolean).length;
      res.json({
        url: currentUrl,
        language: isZhArticle ? 'ZH' : sourceLang,
        translatedTo,
        paywalled: false,
        paragraphs: finalParagraphs,
        originalParagraphs,
        wordCount,
        fetchedAt: new Date().toISOString(),
      });
    } catch (err) {
      const msg =
        err instanceof Error && err.name === 'AbortError'
          ? 'Timed out while loading the publisher page. Use "Open Source" instead.'
          : err instanceof Error
            ? err.message
            : 'Unable to extract article text.';
      res.status(502).json({ error: msg });
    }
  });

  app.post('/api/parliament', async (req: Request, res: Response) => {
    try {
      if (!process.env.GEMINI_API_KEY) {
        res.status(500).json({ error: 'Server Gemini API key is not configured.' });
        return;
      }
      const asOfDate =
        typeof (req.body as { asOfDate?: unknown })?.asOfDate === 'string'
          ? (req.body as { asOfDate: string }).asOfDate.slice(0, 20)
          : '2026-12-28';

      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        input: `Check the latest publicly reported seat composition and political realignments in Malaysia's 15th Parliament (Dewan Rakyat, 222 seats) as of today, noting any developments since ${asOfDate}. Include Government, Confidence & Supply, Opposition, and Vacant seat counts if reported, and list up to 4 concise, neutral, attributed developments.\n\nReturn strictly valid JSON in a \`\`\`json code block:\n{"summary":string,"reportedCounts":{"government":number|null,"confidenceAndSupply":number|null,"opposition":number|null,"vacant":number|null},"latestDevelopments":[{"date":string,"note":string}]}`,
        system_instruction:
          'You are an impartial Malaysian parliamentary researcher. Report only verifiable facts from public sources without partisan bias or speculation.',
        tools: [{ type: 'google_search' }],
        store: false,
      });

      const citations = collectCitations(
        interaction as unknown as { steps?: Array<Record<string, unknown>> }
      );
      const rawText = interaction.output_text ?? '';
      let parsed: {
        summary?: unknown;
        reportedCounts?: Record<string, unknown>;
        latestDevelopments?: unknown;
      } = {};
      try {
        parsed = JSON.parse(extractJsonBlock(rawText));
      } catch {
        parsed = {
          summary: rawText.replace(/```[\s\S]*?```/g, '').trim().slice(0, 480) || 'No newer changes reported.',
          latestDevelopments: [],
        };
      }

      const toNum = (v: unknown): number | undefined =>
        typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 222 ? Math.round(v) : undefined;

      res.json({
        checkedAt: new Date().toISOString(),
        summary:
          typeof parsed.summary === 'string' && parsed.summary.trim()
            ? parsed.summary.trim()
            : 'Checked recent public reporting on the Dewan Rakyat composition.',
        reportedCounts: {
          government: toNum(parsed.reportedCounts?.government),
          confidenceAndSupply: toNum(parsed.reportedCounts?.confidenceAndSupply),
          opposition: toNum(parsed.reportedCounts?.opposition),
          vacant: toNum(parsed.reportedCounts?.vacant),
        },
        latestDevelopments: Array.isArray(parsed.latestDevelopments)
          ? parsed.latestDevelopments
              .filter(
                (d): d is { date: string; note: string } =>
                  Boolean(d && typeof d.date === 'string' && typeof d.note === 'string')
              )
              .map((d) => ({ date: d.date.trim().slice(0, 24), note: d.note.trim().slice(0, 280) }))
              .slice(0, 5)
          : [],
        citations: citations.slice(0, 6),
      });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Unable to check Parliament updates right now.',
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
