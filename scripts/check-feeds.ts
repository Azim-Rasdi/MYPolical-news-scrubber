// Reads every news feed once, then one full story from each, and reports the results.
import { extractArticle } from '../shared/article.ts';
import { RSS_FEEDS, readFeed } from '../shared/feeds.ts';
import { fetchPublicFollowing, safeUrl } from '../server/netGuard.ts';

const download = async (url: string): Promise<string> => {
  const res = await fetchPublicFollowing(url, {
    signal: AbortSignal.timeout(15_000),
    headers: { 'User-Agent': 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/140.0 Mobile Safari/537.36' },
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.text();
};

const results = await Promise.all(RSS_FEEDS.map((feed) => readFeed(feed, '', download, safeUrl)));
for (const { items, status } of results) {
  console.log(`${status.ok ? 'ok  ' : 'FAIL'} ${status.name}: ${status.count} ${status.error ?? items[0]?.titleOriginal ?? ''}`);
}
await Promise.all(
  results.map(async ({ items, status }) => {
    const story = items.find((i) => !i.paywalled);
    if (!story) return;
    try {
      const { paywalled, paragraphs } = extractArticle(await download(story.url));
      const text = paragraphs.join(' ');
      console.log(
        `${paragraphs.length > 0 ? 'ok  ' : 'FAIL'} ${status.name} story: ${paragraphs.length} paragraphs, ${text.length} characters${paywalled ? ', subscribers only' : ''}`
      );
      console.log(`      ${story.url}\n      starts: ${text.slice(0, 90)}\n      ends: ${text.slice(-90)}`);
    } catch (err) {
      console.log(`FAIL ${status.name} story: ${err instanceof Error ? err.message : err}`);
    }
  })
);
if (results.every((r) => r.items.length === 0)) process.exitCode = 1;
