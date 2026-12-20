// 新着を集める：feeds.txt のサイトから RSS を取り、data/articles.json にまとめる。
// GitHub Actions が2時間ごとに動かす（.github/workflows/collect.yml）。手元では `npm run collect`。
// 中身が変わらなければ、ファイルを書き換えない（GitHub に余計な保存を残さないため）。
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { parseFeedList, parseFeed, findFeedLink, looksLikeFeed, decodeBody, toArticles, mergeArticles, formatData, shortHash } from './feed.mjs';

const root = new URL('../', import.meta.url);
const out = new URL('data/articles.json', root);

async function get(url) {
  const res = await fetch(url, {
    headers: {
      'user-agent': 'RSSFeeder/1.0 (personal feed reader)',
      accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml, text/html;q=0.8, */*;q=0.5',
    },
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return decodeBody(new Uint8Array(await res.arrayBuffer()), res.headers.get('content-type') || '');
}

// RSS を読む。ページの URL なら、ページの中から RSS の場所を探してから読む
async function load(url) {
  let text = await get(url);
  let feedUrl = url;
  if (!looksLikeFeed(text)) {
    feedUrl = findFeedLink(text, url);
    if (!feedUrl) throw new Error('ページに RSS が見つからない');
    text = await get(feedUrl);
    if (!looksLikeFeed(text)) throw new Error('RSS として読めない');
  }
  return parseFeed(text, feedUrl);
}

const now = Date.now();
const list = parseFeedList(readFileSync(new URL('feeds.txt', root), 'utf8'));
const prev = existsSync(out) ? JSON.parse(readFileSync(out, 'utf8')) : { feeds: [], articles: [] };

const results = await Promise.all(
  list.map(async ({ url, name }) => {
    const id = shortHash(url, 8);
    try {
      const feed = await load(url);
      return { info: { id, name: name || feed.title || url, url, ok: true }, articles: toArticles(id, feed.items, now) };
    } catch (e) {
      const before = prev.feeds.find(f => f.id === id);
      return { info: { id, name: name || before?.name || url, url, ok: false, error: e.cause?.code || e.message || String(e) }, articles: [] };
    }
  }),
);

const feeds = results.map(r => r.info);
const articles = mergeArticles(prev.articles, results.flatMap(r => r.articles), new Set(feeds.map(f => f.id)), now);
for (const f of feeds) console.log(`${f.ok ? '○' : '×'} ${f.name}${f.ok ? '' : `（${f.error}）`}`);

if (JSON.stringify({ feeds, articles }) === JSON.stringify({ feeds: prev.feeds, articles: prev.articles })) {
  console.log('変わりなし');
} else {
  writeFileSync(out, formatData({ updated: new Date(now).toISOString(), feeds, articles }));
  console.log(`保存した（${articles.length}件）`);
}
