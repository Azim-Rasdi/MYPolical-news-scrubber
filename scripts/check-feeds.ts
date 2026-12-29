// Reads every news feed once and reports how many political stories each gives.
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
if (results.every((r) => r.items.length === 0)) process.exitCode = 1;
