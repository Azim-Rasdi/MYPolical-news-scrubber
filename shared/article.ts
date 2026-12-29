import type { ArticleFullTextResponse, NewsLanguage, TranslationTarget } from '../src/types.ts';
import { hasCjk, stripHtml } from './text.ts';
import type { createTranslator } from './translate.ts';

const MAX_PARAGRAPHS = 120;
// The translator accepts up to 900 characters at a time.
const MAX_PARAGRAPH_CHARS = 800;

const PAGE_FURNITURE =
  /cookie|copyright|hak cipta terpelihara|muat turun aplikasi|all rights reserved|subscribe to our newsletter|follow us on|terms of service|privacy policy|read also:|baca juga:|advertisement|sponsored content|sign in to continue/i;

export interface ArticleRequest {
  url: string;
  language: NewsLanguage;
  translationTarget: TranslationTarget;
}

/** A problem worth explaining to the reader in these exact words. */
export class ArticleError extends Error {}

function isRealParagraph(text: string): boolean {
  // Chinese says more in fewer characters.
  if (text.length < (hasCjk(text) ? 12 : 40)) return false;
  // Only short lines are page furniture; a long paragraph may just mention these words.
  return text.length > 200 || !PAGE_FURNITURE.test(text);
}

function splitLong(text: string): string[] {
  if (text.length <= MAX_PARAGRAPH_CHARS) return [text];
  const parts: string[] = [];
  let current = '';
  for (const sentence of text.match(/[^。！？.!?]*(?:[。！？]|[.!?]+(?=\s|$)|[.!?]|$)\s*/g) ?? [text]) {
    if (current && current.length + sentence.length > MAX_PARAGRAPH_CHARS) {
      parts.push(current.trim());
      current = '';
    }
    current += sentence;
  }
  if (current.trim()) parts.push(current.trim());
  return parts;
}

function tidy(paragraphs: string[]): string[] {
  const unique = new Set(paragraphs.filter(isRealParagraph));
  return [...unique].flatMap(splitLong).slice(0, MAX_PARAGRAPHS);
}

const totalLength = (paragraphs: string[]): number => paragraphs.reduce((sum, p) => sum + p.length, 0);

function paragraphsIn(html: string): string[] {
  return tidy(Array.from(html.matchAll(/<p(?:\s[^>]*)?>([\s\S]*?)<\/p>/gi), (m) => stripHtml(m[1])));
}

/** Many sites also publish the story as schema.org data, even when the page itself is drawn by JavaScript. */
function structuredBody(html: string): string[] {
  let best = '';
  const visit = (node: unknown): void => {
    if (Array.isArray(node)) node.forEach(visit);
    else if (node && typeof node === 'object') {
      for (const [key, value] of Object.entries(node)) {
        if (key === 'articleBody' && typeof value === 'string') {
          if (value.length > best.length) best = value;
        } else visit(value);
      }
    }
  };
  for (const m of html.matchAll(/<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      visit(JSON.parse(m[1]));
    } catch {
      // Malformed data on the publisher's page: use the visible text instead.
    }
  }
  return tidy(best.split(/\r?\n+|<\/p>|<br\s*\/?>/i).map(stripHtml));
}

export function extractArticle(html: string): { paywalled: boolean; paragraphs: string[] } {
  const paywalled =
    /"isaccessibleforfree"\s*:\s*(?:false|"false")/i.test(html) ||
    /class=["'][^"']*paywall-gate|data-paywall=["']true["']/i.test(html) ||
    (/for subscribers only/i.test(html) && /subscribe now/i.test(html));

  const cleaned = html
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(script|style|noscript|svg|iframe|form|nav|header|footer|aside|figure|figcaption|button)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ');

  // Related stories may be <article> elements too, so use the one with the most text.
  const articles = Array.from(cleaned.matchAll(/<article\b[^>]*>([\s\S]*?)<\/article>/gi), (m) => paragraphsIn(m[1]));
  const candidates = [...articles, structuredBody(html)];
  let paragraphs = candidates.reduce((best, c) => (totalLength(c) > totalLength(best) ? c : best), [] as string[]);
  if (totalLength(paragraphs) < 400) {
    const main = cleaned.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i);
    const wider = paragraphsIn(main?.[1] ?? cleaned);
    if (totalLength(wider) > totalLength(paragraphs)) paragraphs = wider;
  }
  return { paywalled, paragraphs };
}

const countWords = (paragraphs: string[]): number =>
  paragraphs.join(' ').split(/\s+/).filter(Boolean).length;

export function paywalledArticle({ url, language }: ArticleRequest, lead: string[] = []): ArticleFullTextResponse {
  return {
    url,
    language,
    paywalled: true,
    paywallMessage:
      'This publisher keeps full articles for its subscribers, and PantauMY does not bypass paywalls. Use "Open Publisher" to read it with your subscription.',
    paragraphs: lead,
    wordCount: countWords(lead),
    fetchedAt: new Date().toISOString(),
  };
}

/** Turns a downloaded page into readable text, translating Chinese articles in full. */
export async function buildArticle(
  request: ArticleRequest,
  html: string,
  translate: ReturnType<typeof createTranslator>
): Promise<ArticleFullTextResponse> {
  const { paywalled, paragraphs } = extractArticle(html);
  if (paywalled) return paywalledArticle(request, paragraphs.slice(0, 2));
  if (paragraphs.length === 0) {
    throw new ArticleError('The text of this story could not be read. Use "Open Source" to read it on the publisher site.');
  }
  const chinese = request.language === 'ZH' || hasCjk(paragraphs.slice(0, 3).join(' '));
  const target = request.translationTarget === 'BM' ? 'ms' : 'en';
  const shown = chinese
    ? await Promise.all(paragraphs.map(async (p) => (await translate(p, target)) || p))
    : paragraphs;
  return {
    url: request.url,
    language: chinese ? 'ZH' : request.language,
    translatedTo: chinese ? request.translationTarget : undefined,
    paywalled: false,
    paragraphs: shown,
    originalParagraphs: chinese ? paragraphs : undefined,
    wordCount: countWords(shown),
    fetchedAt: new Date().toISOString(),
  };
}
