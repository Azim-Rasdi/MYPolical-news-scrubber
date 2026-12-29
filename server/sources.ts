import { fetchPublic, safeUrl } from './netGuard.ts';

export interface Citation {
  url: string;
  title: string;
}

const TRACKING_PARAM = /^(?:utm_.*|fbclid|gclid|igshid|mc_cid|mc_eid)$/i;

/** Key under which two links count as the same page. Meaningful query strings are kept. */
export function sourceKey(raw: string): string {
  const clean = safeUrl(raw);
  if (!clean) return '';
  const url = new URL(clean);
  const params = [...url.searchParams]
    .filter(([name]) => !TRACKING_PARAM.test(name))
    .map(([name, value]) => `${encodeURIComponent(name)}=${encodeURIComponent(value)}`)
    .sort()
    .join('&');
  const host = url.host.replace(/^(?:www|m)\./, '');
  return `${host}${url.pathname.replace(/\/+$/, '')}${params ? `?${params}` : ''}`;
}

/** The model's link if search really returned that page, otherwise ''. */
export function matchCitedUrl(raw: unknown, citations: Citation[]): string {
  const url = safeUrl(raw);
  const key = sourceKey(url);
  return key && citations.some((c) => sourceKey(c.url) === key) ? url : '';
}

function isGroundingRedirect(raw: string): boolean {
  try {
    const url = new URL(raw);
    return url.hostname === 'vertexaisearch.cloud.google.com' && url.pathname.startsWith('/grounding-api-redirect/');
  } catch {
    return false;
  }
}

async function readRedirect(url: string): Promise<string> {
  try {
    const res = await fetchPublic(url, { signal: AbortSignal.timeout(4000) });
    const location = res.headers.get('location');
    await res.body?.cancel();
    return location ? safeUrl(new URL(location, url).toString()) : '';
  } catch {
    return '';
  }
}

/** Google may cite pages through its own redirect links; swap those for the publisher URL. */
export async function resolveCitations(
  citations: Citation[],
  resolve: (url: string) => Promise<string> = readRedirect
): Promise<Citation[]> {
  return Promise.all(
    citations.slice(0, 40).map(async (c) =>
      isGroundingRedirect(c.url) ? { ...c, url: (await resolve(c.url)) || c.url } : c
    )
  );
}
