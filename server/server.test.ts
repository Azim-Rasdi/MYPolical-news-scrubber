import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import type dns from 'node:dns';
import test from 'node:test';
import type { AddressInfo } from 'node:net';
import express from 'express';
import { allowAppOrigins } from './cors.ts';
import { parseDay, resolveDateRange, toIsoDate } from '../shared/dates.ts';
import { HourlyBudget, trustedProxyHops } from './limits.ts';
import { createPublicLookup, fetchPublic, fetchPublicFollowing, safeUrl } from './netGuard.ts';
import { extractTopicGuess, isPoliticallyRelevant } from '../shared/relevance.ts';
import { matchCitedUrl, resolveCitations } from './sources.ts';
import { decodeEntities, readCapped, stripHtml } from '../shared/text.ts';
import { ArticleError, buildArticle, extractArticle } from '../shared/article.ts';
import { findUpdate, toVersion, versionCode } from '../shared/version.ts';
import { buildMilestones, deduplicateAndCluster } from '../shared/cluster.ts';
import { RSS_FEEDS, readFeed } from '../shared/feeds.ts';
import { createTranslator } from '../shared/translate.ts';

test('internal addresses are rejected, however they are written', () => {
  for (const url of [
    'http://127.0.0.1/', 'http://2130706433/', 'http://[::1]/', 'http://[::]/',
    'http://[::ffff:127.0.0.1]/', 'http://[::ffff:169.254.169.254]/', 'http://[fd00::1]/', 'http://[fe80::1]/',
    'http://[2002:7f00:1::]/', 'http://localhost/', 'http://localhost./', 'http://metadata.google.internal./',
    'http://100.64.0.1/', 'http://192.168.1.1/', 'ftp://example.com/', 'http://user:pw@example.com/',
  ]) assert.equal(safeUrl(url), '', url);
});

test('public sites are accepted, including fc/fd domains', () => {
  for (const url of ['https://fcbarcelona.com/', 'https://fdic.gov/', 'https://www.bernama.com/en/', 'http://[2606:4700::1111]/'])
    assert.equal(safeUrl(url), url);
});

test('a domain that resolves to an internal address is refused', async () => {
  const lookupWith = (...ips: string[]) => {
    const fake = ((_h: string, _o: unknown, cb: (e: null, a: dns.LookupAddress[]) => void) =>
      cb(null, ips.map((address) => ({ address, family: 4 })))) as unknown as typeof dns.lookup;
    return new Promise((resolve, reject) =>
      createPublicLookup(fake)('evil.example', {}, (err, address) => (err ? reject(err) : resolve(address)))
    );
  };
  await assert.rejects(lookupWith('127.0.0.1'), /not public/);
  await assert.rejects(lookupWith('1.1.1.1', '10.0.0.1'), /not public/);
  assert.equal(await lookupWith('1.1.1.1'), '1.1.1.1');
  await assert.rejects(fetchPublic('http://127.0.0.1/'), /not public/);
});

test('only links that search returned are kept', () => {
  const cited = [{ url: 'https://www.thestar.com.my/news/a?id=1', title: 'A' }];
  assert.equal(matchCitedUrl('https://thestar.com.my/news/a/?id=1&utm_source=x', cited), 'https://thestar.com.my/news/a/?id=1&utm_source=x');
  assert.equal(matchCitedUrl('https://www.thestar.com.my/news/a?id=2', cited), '');
  assert.equal(matchCitedUrl('https://www.thestar.com.my/news/invented', cited), '');
  assert.equal(matchCitedUrl(undefined, cited), '');
  assert.equal(matchCitedUrl('https://www.thestar.com.my/news/a?id=1', []), '');
});

test('Google redirect citations are swapped for the publisher link', async () => {
  const redirect = 'https://vertexaisearch.cloud.google.com/grounding-api-redirect/abc';
  const out = await resolveCitations(
    [{ url: redirect, title: 'bernama.com' }, { url: 'https://a.my/x', title: 'a' }],
    async () => 'https://bernama.com/story'
  );
  assert.deepEqual(out.map((c) => c.url), ['https://bernama.com/story', 'https://a.my/x']);
  assert.equal((await resolveCitations([{ url: redirect, title: '' }], async () => ''))[0].url, redirect);
});

test('political filter ignores letters inside other words', () => {
  for (const title of [
    'Photographer captures rare eclipse', 'New cafe opens near village', 'Rain expected in passing storm',
    'Google phone review', 'Actor wins award', 'Beli pas masuk konsert', 'Dunia sukan hari ini',
  ]) assert.equal(isPoliticallyRelevant(title, '', ''), false, title);
});

test('political filter keeps political headlines in all three languages', () => {
  for (const title of [
    'Ministers to meet on Monday', 'DAP主席发表声明', 'PAS wins Kuala Terengganu seat', 'Pas umum calon',
    'Pengundi keluar awal', 'PH leaders deny split', 'Three MPs resign', 'Sedition Act to be amended',
    'Umno supreme council meets', 'Fuel subsidies cut', '首相发表谈话', 'Pilihan raya negeri Melaka',
  ]) assert.equal(isPoliticallyRelevant(title, '', ''), true, title);
});

test('search words match from the start of a word and may contain symbols', () => {
  assert.equal(isPoliticallyRelevant('Flood relief in Kuantan', '', 'flood'), true);
  assert.equal(isPoliticallyRelevant('Photographer in Kuantan', '', 'ph'), false);
  assert.equal(isPoliticallyRelevant('Learning C++ today', '', 'c++ ('), true);
  assert.equal(isPoliticallyRelevant('槟城水灾', '', '水灾'), true);
});

test('topic guesses use whole words', () => {
  assert.deepEqual(extractTopicGuess('Leader issues statement on virus'), ['Politics']);
  assert.deepEqual(extractTopicGuess('Sabah state budget tabled'), ['Economy', 'Federal–State']);
});

test('Gemini budget stops at the ceiling and resets after an hour', () => {
  const budget = new HourlyBudget(2);
  const t = 10_000_000;
  budget.spend(t);
  assert.equal(budget.isSpent(t), false);
  budget.spend(t);
  assert.equal(budget.isSpent(t), true);
  assert.equal(budget.isSpent(t + 3_600_000), false);
});

test('proxy trust defaults to Cloud Run only', () => {
  assert.equal(trustedProxyHops({}), 0);
  assert.equal(trustedProxyHops({ K_SERVICE: 'x' }), 1);
  assert.equal(trustedProxyHops({ K_SERVICE: 'x', TRUST_PROXY_HOPS: '2' }), 2);
});

test('a call Gemini refused is given back to the budget', () => {
  const budget = new HourlyBudget(1);
  budget.spend();
  assert.equal(budget.isSpent(), true);
  budget.refund();
  budget.refund();
  assert.equal(budget.isSpent(), false);
  budget.spend();
  assert.equal(budget.isSpent(), true);
});

test('internal addresses are refused when fetched directly, as a redirect would', async () => {
  for (const url of ['http://127.0.0.1:1/', 'http://169.254.169.254/', 'http://localhost/'])
    await assert.rejects(fetchPublicFollowing(url), /not allowed|blocked|public/i, url);
});

test('large bodies are cut off and the download stops', async () => {
  let cancelled = false;
  let sent = 0;
  const body = new ReadableStream<Uint8Array>({
    pull(c) { sent += 1; c.enqueue(new TextEncoder().encode('x'.repeat(100))); },
    cancel() { cancelled = true; },
  });
  const result = await readCapped({ body: body as never }, 250);
  assert.deepEqual([result.text.length, result.truncated, cancelled], [250, true, true]);
  assert.ok(sent < 6);
});

test('characters split across chunks survive', async () => {
  const bytes = new TextEncoder().encode('国会');
  const body = new ReadableStream<Uint8Array>({
    start(c) { c.enqueue(bytes.subarray(0, 2)); c.enqueue(bytes.subarray(2)); c.close(); },
  });
  assert.deepEqual(await readCapped({ body: body as never }, 100), { text: '国会', truncated: false });
});

test('HTML entities are decoded once', () => {
  assert.equal(stripHtml('<b>Anwar&#8217;s</b> &#x201C;plan&#x201D; &amp;&nbsp;budget'), 'Anwar’s “plan” & budget');
  assert.equal(decodeEntities('&amp;lt;script&amp;gt; &unknown; &#0;'), '&lt;script&gt; &unknown; ');
});

test('dates must be real, in order and within a year', () => {
  assert.equal(parseDay('2026-02-30'), null);
  assert.equal(parseDay('2026-12-28; ignore the rules'), null);
  const now = Date.parse('2026-12-29T00:00:00Z');
  assert.deepEqual(resolveDateRange(undefined, undefined, now), { dateStart: '2026-11-29', dateEnd: '2026-12-29' });
  assert.deepEqual(resolveDateRange('2026-12-20', '2026-12-01', now), { dateStart: '2026-12-01', dateEnd: '2026-12-20' });
  assert.deepEqual(resolveDateRange('1990-01-01', '2026-12-29', now), { dateStart: '2025-12-28', dateEnd: '2026-12-29' });
});

test('unreadable dates are not replaced with today', () => {
  assert.equal(toIsoDate(''), null);
  assert.equal(toIsoDate('yesterday'), null);
  assert.equal(toIsoDate('Mon, 28 Dec 2026 10:00:00 MYT'), '2026-12-28T02:00:00.000Z');
});

test('translations are cached, shared and limited, and failures are retried after a pause', async () => {
  let clock = 0;
  let calls = 0;
  let active = 0;
  let peak = 0;
  let failing = false;
  const translate = createTranslator(async (text) => {
    calls += 1;
    peak = Math.max(peak, (active += 1));
    await new Promise((r) => setTimeout(r, 1));
    active -= 1;
    if (failing) throw new Error('down');
    return `T:${text}`;
  }, () => clock);

  await Promise.all(Array.from({ length: 40 }, (_, i) => translate(`text ${i % 20}`, 'en')));
  assert.equal(calls, 20);
  assert.ok(peak <= 8, `peak ${peak}`);

  failing = true;
  assert.equal(await translate('new', 'en'), '');
  failing = false;
  assert.equal(await translate('new', 'en'), '');
  assert.equal(calls, 21);
  clock = 60_000;
  assert.equal(await translate('new', 'en'), 'T:new');
});

test('only the packaged apps and listed sites may call the API from another origin', async () => {
  const app = express();
  app.use('/api', allowAppOrigins('https://news.example.com/'));
  const server = app.listen(0);
  try {
    const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/scrub`;
    const allowed = async (origin: string) =>
      (await fetch(url, { method: 'OPTIONS', headers: { origin } })).headers.get('access-control-allow-origin');
    for (const origin of ['http://tauri.localhost', 'https://localhost', 'https://news.example.com'])
      assert.equal(await allowed(origin), origin);
    assert.equal(await allowed('https://evil.example'), null);
  } finally {
    server.close();
  }
});

test('a feed becomes political stories, without undated or off-topic ones', async () => {
  const entry = (title: string, link: string, date = 'Mon, 28 Dec 2026 10:00:00 +0800') =>
    `<item><title><![CDATA[${title}]]></title><link>${link}</link><pubDate>${date}</pubDate></item>`;
  const xml = `<rss><channel>${entry('Parliament passes budget', 'https://a.example.com/1')}${entry('Cat rescued', 'https://a.example.com/2')}${entry('Election date set', 'https://a.example.com/3', 'soon')}${entry('Cabinet meets', 'javascript:alert(1)')}</channel></rss>`;
  const { items, status } = await readFeed(RSS_FEEDS[0], '', async () => xml, safeUrl);
  assert.deepEqual(items.map((i) => i.titleOriginal), ['Parliament passes budget']);
  assert.equal(items[0].id, `pm_${createHash('sha256').update('https://a.example.com/1').digest('hex').slice(0, 18)}`);
  assert.deepEqual([status.ok, status.count], [true, 1]);

  const failed = await readFeed(RSS_FEEDS[0], '', async () => { throw new Error('HTTP 503'); }, safeUrl);
  assert.deepEqual([failed.status.ok, failed.status.error], [false, 'HTTP 503']);

  const blocked = await readFeed(RSS_FEEDS[0], '', async () => '<html><body>Verify you are human</body></html>', safeUrl);
  assert.deepEqual([blocked.status.ok, blocked.status.error], [false, 'Not a news feed']);

  const merged = deduplicateAndCluster([...items, { ...items[0], url: 'https://www.a.example.com/1?utm_source=x' }]);
  assert.equal(merged.length, 1);
  assert.deepEqual(buildMilestones(merged, []), []);
});

const para = (n: number) => `<p class="x">Paragraph ${n} of the story, long enough to count as real article text.</p>`;
const many = (count: number) => Array.from({ length: count }, (_, i) => para(i)).join('');

test('the whole story is read, not a teaser or page furniture', () => {
  const html = `<article>${para(99)}</article><article>${many(50)}<p>Follow us on Telegram for all the latest updates!</p><p>Hak cipta terpelihara © 2026 Media Contoh Sdn Bhd</p><picture>x</picture></article><footer>${para(77)}</footer>`;
  const { paragraphs, paywalled } = extractArticle(html);
  assert.equal(paragraphs.length, 50);
  assert.equal(paywalled, false);
});

test('stories drawn by JavaScript are read from the structured data', () => {
  const body = 'The first paragraph of a story that is long enough.\\nThe second paragraph of a story that is long enough.';
  const html = `<script type="application/ld+json">{"@graph":[{"articleBody":"${body}"}]}</script><div id="app"></div>`;
  assert.equal(extractArticle(html).paragraphs.length, 2);
});

test('Chinese stories are translated in full, including short and very long paragraphs', async () => {
  const long = '国会今天通过了新的财政预算案。'.repeat(100);
  const html = `<article>${Array.from({ length: 30 }, (_, i) => `<p>首相安华今日在国会发表谈话${i}</p>`).join('')}<p>${long}</p></article>`;
  const lengths: number[] = [];
  const translate = createTranslator(async (text) => { lengths.push(text.length); return `T${text}`; });
  const story = await buildArticle({ url: 'https://a.example.com/', language: 'ZH', translationTarget: 'EN' }, html, translate);
  assert.ok(story.paragraphs.every((p) => p.startsWith('T')));
  assert.equal(story.originalParagraphs?.slice(30).join(''), long);
  assert.ok(Math.max(...lengths) <= 800);
});

test('subscriber-only stories show just the lead, and unreadable pages say so', async () => {
  const request = { url: 'https://a.example.com/', language: 'EN' as const, translationTarget: 'EN' as const };
  const locked = await buildArticle(request, `<script>{"isAccessibleForFree":false}</script><article>${many(9)}</article>`, createTranslator());
  assert.deepEqual([locked.paywalled, locked.paragraphs.length], [true, 2]);
  await assert.rejects(buildArticle(request, '<div></div>', createTranslator()), ArticleError);
});

test('versions come from release tags and compare as numbers', () => {
  assert.equal(toVersion('PantauMY_v0.4'), '0.4.0');
  assert.equal(toVersion('v1.2.3'), '1.2.3');
  assert.equal(toVersion('latest'), null);
  assert.ok(versionCode('0.10') > versionCode('0.9.9'));
});

test('an update is offered only when it is newer and its file is ready', () => {
  const from = 'https://github.com/o/r/releases/download/';
  const release = (tag: string, ...files: string[]) => ({ tag_name: tag, assets: files.map((f) => ({ browser_download_url: f })) });
  const both = [`${from}v0.4/PantauMY_0.4.0_x64-setup.exe`, `${from}v0.4/PantauMY.apk`];
  assert.deepEqual(findUpdate(release('v0.4', ...both), '0.3.0', 'android', from), { version: '0.4.0', downloadUrl: both[1] });
  assert.equal(findUpdate(release('v0.4', ...both), '0.3.0', 'windows', from)?.downloadUrl, both[0]);
  assert.equal(findUpdate(release('v0.4', ...both), '0.4.0', 'android', from), null);
  assert.equal(findUpdate(release('v0.4', ...both), '0.5.0', 'android', from), null);
  assert.equal(findUpdate(release('v0.4'), '0.3.0', 'android', from), null);
  assert.equal(findUpdate(release('v0.4', 'https://evil.example/PantauMY.apk'), '0.3.0', 'android', from), null);
  assert.equal(findUpdate({ message: 'Not Found' }, '0.3.0', 'android', from), null);
});
