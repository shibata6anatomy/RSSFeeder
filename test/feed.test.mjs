import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseFeedList, parseFeed, findFeedLink, looksLikeFeed, decodeBody, toArticles, mergeArticles, formatData, safeUrl, KEEP_DAYS, KEEP_MAX } from '../collector/feed.mjs';

const RSS = `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>テスト &amp; ブログ</title><link>https://ex.jp/</link>
<item><title><![CDATA[1本目 <b>太字</b> &amp; 記号]]></title><link>https://ex.jp/1</link><guid isPermaLink="false">ex-1</guid><pubDate>Sun, 20 Dec 2026 01:11:32 +0000</pubDate></item>
<item><title>2本目 &amp;amp; 二重</title><link>/2</link><pubDate>おかしな日付</pubDate></item>
<item><title>危ないリンク</title><link>javascript:alert(1)</link></item>
</channel></rss>`;

const ATOM = `<?xml version="1.0" encoding="utf-8"?><feed xmlns="http://www.w3.org/2005/Atom"><title type="text">Atom の場</title>
<entry><title type="html">&lt;i&gt;斜め&lt;/i&gt; の題</title><link rel="replies" href="https://ex.jp/c"/><link rel="alternate" href="https://ex.jp/a1"/><id>tag:ex.jp,2026:1</id><updated>2026-12-19T09:00:00+09:00</updated></entry>
<entry><title>リンクだけ</title><link href="https://ex.jp/a2"/><published>2026-12-18T00:00:00Z</published><updated>2026-12-19T00:00:00Z</updated></entry>
</feed>`;

const RDF = `<?xml version="1.0" encoding="UTF-8"?><rdf:RDF xmlns="http://purl.org/rss/1.0/" xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#" xmlns:dc="http://purl.org/dc/elements/1.1/">
<channel rdf:about="https://ex.jp/"><title>RDF の場</title><items><rdf:Seq><rdf:li rdf:resource="https://ex.jp/r1"/></rdf:Seq></items></channel>
<item rdf:about="https://ex.jp/r1"><title>RDF の記事</title><link>https://ex.jp/r1</link><dc:date>2026-12-17T12:00:00+09:00</dc:date></item></rdf:RDF>`;

test('サイトの一覧：メモと空行を飛ばし、名前は省いてよい', () => {
  assert.deepEqual(parseFeedList('# メモ\n\nhttps://a.jp/feed A の サイト\nhttps://b.jp/\nftp://x\n'), [
    { url: 'https://a.jp/feed', name: 'A の サイト' },
    { url: 'https://b.jp/', name: '' },
  ]);
});

test('RSS 2.0：題・リンク・日付・記事の見分け', () => {
  const f = parseFeed(RSS, 'https://ex.jp/feed');
  assert.equal(f.title, 'テスト & ブログ');
  assert.equal(f.items.length, 3);
  assert.deepEqual(f.items[0], { key: 'ex-1', title: '1本目 太字 & 記号', link: 'https://ex.jp/1', date: Date.parse('2026-12-20T01:11:32Z') });
  assert.equal(f.items[1].title, '2本目 & 二重');
  assert.equal(f.items[1].link, 'https://ex.jp/2'); // 相対のリンクを直す
  assert.equal(f.items[1].date, null); // 読めない日付
  assert.equal(f.items[2].link, null); // javascript: は捨てる
});

test('Atom：alternate のリンク・id・published を先に', () => {
  const f = parseFeed(ATOM, 'https://ex.jp/atom');
  assert.equal(f.title, 'Atom の場');
  assert.deepEqual(
    f.items.map(i => [i.key, i.title, i.link, i.date]),
    [
      ['tag:ex.jp,2026:1', '斜め の題', 'https://ex.jp/a1', Date.parse('2026-12-19T00:00:00Z')],
      ['https://ex.jp/a2', 'リンクだけ', 'https://ex.jp/a2', Date.parse('2026-12-18T00:00:00Z')],
    ],
  );
});

test('RSS 1.0（RDF）：<items> を記事と取り違えない', () => {
  const f = parseFeed(RDF, 'https://ex.jp/rdf');
  assert.equal(f.title, 'RDF の場');
  assert.deepEqual(f.items, [{ key: 'https://ex.jp/r1', title: 'RDF の記事', link: 'https://ex.jp/r1', date: Date.parse('2026-12-17T03:00:00Z') }]);
});

test('RSS かページかを見分ける', () => {
  assert.equal(looksLikeFeed(RSS), true);
  assert.equal(looksLikeFeed(ATOM), true);
  assert.equal(looksLikeFeed(RDF), true);
  assert.equal(looksLikeFeed('<!doctype html><html><head></head></html>'), false);
});

test('ページから RSS の場所を探す（コメントの RSS は除き、ページの下にあるものを先に）', () => {
  const html = `<head><link rel="alternate" type="application/rss+xml" title="サイト &raquo; フィード" href="https://ex.jp/feed/">
  <link rel="alternate" type="application/rss+xml" title="サイト &raquo; コメントフィード" href="https://ex.jp/comments/feed/">
  <link rel='alternate' type='application/rss+xml' title='論文ウォッチ カテゴリーのフィード' href='/category/news/watch/feed' /></head>`;
  assert.equal(findFeedLink(html, 'https://ex.jp/category/news/watch'), 'https://ex.jp/category/news/watch/feed');
  assert.equal(findFeedLink(html, 'https://ex.jp/'), 'https://ex.jp/feed/');
  assert.equal(findFeedLink('<html></html>', 'https://ex.jp/'), null);
});

test('文字コード：Shift_JIS も読む（返事の見出し・XML の宣言から）', () => {
  const bytes = Buffer.concat([Buffer.from('<?xml version="1.0" encoding="Shift_JIS"?><rss><channel><title>'), Buffer.from([0x93, 0xfa, 0x96, 0x7b]), Buffer.from('</title></channel></rss>')]);
  assert.match(decodeBody(bytes, 'application/xml'), /<title>日本<\/title>/);
  assert.match(decodeBody(bytes, 'text/xml; charset=Shift_JIS'), /日本/);
  assert.match(decodeBody(Buffer.from('<rss>日本</rss>'), ''), /日本/);
});

test('リンクは http・https だけ。相対のリンクは直す', () => {
  assert.equal(safeUrl('/a?b=1', 'https://ex.jp/feed'), 'https://ex.jp/a?b=1');
  assert.equal(safeUrl('javascript:alert(1)', 'https://ex.jp/'), null);
  assert.equal(safeUrl('', 'https://ex.jp/'), null);
});

test('合わせる：同じ記事は1つ・日付は前のまま・日付なしと先の日付は今', () => {
  const now = Date.parse('2026-12-20T00:00:00Z');
  const fresh = toArticles('f1', [
    { key: 'a', title: '新しい題', link: 'https://ex.jp/a', date: now - 1000 },
    { key: 'b', title: '日付なし', link: null, date: null },
    { key: 'c', title: '先の日付', link: null, date: now + 86400000 },
  ], now);
  assert.equal(fresh[1].date, new Date(now).toISOString());
  assert.equal(fresh[2].date, new Date(now).toISOString());
  const prev = [{ ...fresh[0], title: '古い題', date: '2026-12-01T00:00:00.000Z' }];
  const merged = mergeArticles(prev, fresh, new Set(['f1']), now);
  assert.equal(merged.length, 3);
  const a = merged.find(x => x.id === fresh[0].id);
  assert.equal(a.title, '新しい題');
  assert.equal(a.date, '2026-12-01T00:00:00.000Z');
});

test('合わせる：一覧から消したサイトと古すぎる記事を除き、新しい順に上限まで', () => {
  const now = Date.parse('2026-12-20T00:00:00Z');
  const mk = (id, feed, daysAgo) => ({ id, feed, title: id, link: null, date: new Date(now - daysAgo * 86400000).toISOString() });
  const merged = mergeArticles([mk('old', 'f1', KEEP_DAYS + 1), mk('gone', 'f9', 1), mk('b', 'f1', 2)], [mk('a', 'f1', 1)], new Set(['f1']), now);
  assert.deepEqual(merged.map(a => a.id), ['a', 'b']);
  const many = Array.from({ length: KEEP_MAX + 5 }, (_, i) => mk(`x${i}`, 'f1', i / 100));
  assert.equal(mergeArticles([], many, new Set(['f1']), now).length, KEEP_MAX);
});

test('保存の形：1記事1行で、読み戻せる', () => {
  const d = {
    updated: '2026-12-20T00:00:00.000Z',
    feeds: [{ id: 'f1', name: 'A', url: 'https://a.jp/', ok: true }],
    articles: [{ id: 'x', feed: 'f1', title: '題 "引用"', link: null, date: '2026-12-19T00:00:00.000Z' }],
  };
  const text = formatData(d);
  assert.deepEqual(JSON.parse(text), d);
  assert.equal(text.split('\n').filter(l => l.includes('"id":"x"')).length, 1);
  assert.deepEqual(JSON.parse(formatData({ ...d, articles: [] })).articles, []);
});
