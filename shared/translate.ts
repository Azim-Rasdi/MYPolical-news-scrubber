import { hasCjk } from './text.ts';

export type TranslateTarget = 'en' | 'ms';

const MAX_CACHED = 2000;
const MAX_PARALLEL = 8;
const PAUSE_AFTER_FAILURE_MS = 30_000;

type FetchJson = (url: string) => Promise<unknown>;

const fetchJson: FetchJson = async (url) => {
  const res = await fetch(url, { signal: AbortSignal.timeout(5000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
};

export async function requestTranslation(text: string, target: TranslateTarget, getJson = fetchJson): Promise<string> {
  const url = new URL('https://translate.googleapis.com/translate_a/single');
  for (const [name, value] of Object.entries({ client: 'gtx', sl: 'zh-CN', tl: target, dt: 't', q: text })) {
    url.searchParams.set(name, value);
  }
  const data = await getJson(url.toString());
  if (!Array.isArray(data) || !Array.isArray(data[0])) return '';
  return (data[0] as unknown[])
    .map((seg) => (Array.isArray(seg) && typeof seg[0] === 'string' ? seg[0] : ''))
    .join('')
    .trim();
}

/**
 * Caches results, shares identical requests in flight, limits how many run at
 * once and pauses after a failure so an outage does not queue slow timeouts.
 * Resolves to '' when no translation is available.
 */
export function createTranslator(
  request: (text: string, target: TranslateTarget) => Promise<string> = (text, target) => requestTranslation(text, target),
  now: () => number = Date.now
) {
  const cache = new Map<string, Promise<string>>();
  const waiting: Array<() => void> = [];
  let active = 0;
  let pausedUntil = 0;

  async function run(text: string, target: TranslateTarget): Promise<string> {
    // A released slot is handed straight to the next waiter, so active never exceeds the cap.
    if (active >= MAX_PARALLEL) await new Promise<void>((resolve) => waiting.push(resolve));
    else active += 1;
    try {
      if (now() < pausedUntil) return '';
      return await request(text, target);
    } catch {
      pausedUntil = now() + PAUSE_AFTER_FAILURE_MS;
      return '';
    } finally {
      const next = waiting.shift();
      if (next) next();
      else active -= 1;
    }
  }

  return function translate(text: string, target: TranslateTarget): Promise<string> {
    const cleaned = text.trim().slice(0, 900);
    if (!cleaned) return Promise.resolve('');
    const key = `${target}|${cleaned}`;
    const cached = cache.get(key);
    if (cached) return cached;
    const result = run(cleaned, target).then((translated) => {
      if (!translated) cache.delete(key); // allow a later retry
      return translated;
    });
    cache.set(key, result);
    if (cache.size > MAX_CACHED) cache.delete(cache.keys().next().value!);
    return result;
  };
}

export interface StoryTranslation {
  id: string;
  titleEn?: string;
  titleBm?: string;
  summaryEn?: string;
  summaryBm?: string;
}

/** Translates Chinese headlines, and summaries that are still in Chinese, into English and Malay. */
export async function translateStories(
  stories: Array<Record<string, unknown>>,
  translate: ReturnType<typeof createTranslator>
): Promise<StoryTranslation[]> {
  const results = await Promise.all(
    stories.map(async (story): Promise<StoryTranslation | null> => {
      const text = (key: string, max: number): string => {
        const value = story[key];
        return typeof value === 'string' ? value.trim().slice(0, max) : '';
      };
      const id = text('id', 200);
      const title = text('titleOriginal', 380);
      const summary = text('summary', 600);
      if (!id || !title) return null;
      const chineseSummary = hasCjk(summary) ? summary : '';
      const [titleEn, titleBm, summaryEn, summaryBm] = await Promise.all([
        translate(title, 'en'),
        translate(title, 'ms'),
        translate(chineseSummary, 'en'),
        translate(chineseSummary, 'ms'),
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
  return results.filter((r): r is StoryTranslation => r !== null);
}
