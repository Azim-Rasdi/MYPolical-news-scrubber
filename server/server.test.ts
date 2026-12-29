import assert from 'node:assert/strict';
import type dns from 'node:dns';
import test from 'node:test';
import { HourlyBudget, trustedProxyHops } from './limits.ts';
import { createPublicLookup, fetchPublic, safeUrl } from './netGuard.ts';
import { extractTopicGuess, isPoliticallyRelevant } from './relevance.ts';
import { matchCitedUrl, resolveCitations } from './sources.ts';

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
