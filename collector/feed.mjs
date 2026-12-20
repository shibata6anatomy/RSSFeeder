// RSS・Atom を読む部品。ネットにはつながない（テストしやすいように、集める本体と分けてある）。
import { createHash } from 'node:crypto';

export const KEEP_DAYS = 60; // これより古い記事は消す
export const KEEP_MAX = 1000; // 多くてもこの件数まで
const DAY = 86400000;

/** feeds.txt → [{ url, name }]。「#」の行と空行は飛ばす。名前は省いてよい */
export function parseFeedList(text) {
  const list = [];
  for (const line of text.split(/\r?\n/)) {
    const s = line.trim();
    if (!s || s.startsWith('#')) continue;
    const [url, ...name] = s.split(/\s+/);
    if (/^https?:\/\//i.test(url)) list.push({ url, name: name.join(' ') });
  }
  return list;
}

export const shortHash = (s, n = 12) => createHash('sha1').update(s).digest('hex').slice(0, n);

/** http・https だけを通す（よそのサイトから来るリンクなので）。相対のリンクは base で直す */
export function safeUrl(u, base) {
  if (!u) return null;
  try {
    const url = new URL(u, base);
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : null;
  } catch {
    return null;
  }
}

const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', hellip: '…', mdash: '—', ndash: '–', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', laquo: '«', raquo: '»', middot: '·', times: '×', copy: '©', reg: '®', trade: '™' };

export function decodeEntities(s) {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
    if (e[0] !== '#') return NAMED[e.toLowerCase()] ?? m;
    const code = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
    return code > 0 && code < 0x110000 ? String.fromCodePoint(code) : m;
  });
}

// XML の中身 → 文字。CDATA はそのまま、ほかは実体参照（&amp; など）を戻す
function xmlText(inner) {
  let out = '';
  let last = 0;
  for (const m of inner.matchAll(/<!\[CDATA\[([\s\S]*?)\]\]>/g)) {
    out += decodeEntities(inner.slice(last, m.index)) + m[1];
    last = m.index + m[0].length;
  }
  return out + decodeEntities(inner.slice(last));
}

// HTML まじりの文字 → ふつうの文字
const plain = html => decodeEntities(html.replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();

// 最初の <name>…</name> の中身（<name/> は数えない）
function tag(block, name) {
  const m = block.match(new RegExp(`<${name}(?:\\s[^>]*)?(?<!/)>([\\s\\S]*?)</${name}\\s*>`, 'i'));
  return m ? m[1] : null;
}

function attrs(tagText) {
  const a = {};
  for (const m of tagText.matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) a[m[1].toLowerCase()] = decodeEntities(m[2] ?? m[3]);
  return a;
}

function itemLink(block, base) {
  const t = tag(block, 'link');
  let link = t && xmlText(t).trim();
  if (!link) {
    // Atom：<link rel="alternate" href="…"/>（rel がなければ alternate）
    for (const m of block.matchAll(/<link\b[^>]*>/gi)) {
      const a = attrs(m[0]);
      if (a.href && (!a.rel || a.rel === 'alternate')) {
        link = a.href;
        break;
      }
    }
  }
  if (!link) {
    const g = tag(block, 'guid');
    const s = g ? xmlText(g).trim() : '';
    if (/^https?:\/\//i.test(s)) link = s;
  }
  return safeUrl(link, base);
}

const DATE_TAGS = ['pubDate', 'published', 'updated', 'dc:date', 'issued', 'modified'];

function itemDate(block) {
  for (const name of DATE_TAGS) {
    const v = tag(block, name);
    const ms = v ? Date.parse(xmlText(v).trim()) : NaN;
    if (!Number.isNaN(ms)) return ms;
  }
  return null;
}

/** RSS（2.0・1.0）・Atom の文字 → { title, items: [{ key, title, link, date }] }。date はミリ秒か null */
export function parseFeed(xml, baseUrl) {
  const first = xml.search(/<(?:item|entry)[\s>]/i);
  const head = first < 0 ? xml : xml.slice(0, first);
  const items = [];
  for (const m of xml.matchAll(/<(item|entry)(?:\s[^>]*)?>([\s\S]*?)<\/\1\s*>/gi)) {
    const block = m[2];
    const t = tag(block, 'title');
    const title = t ? plain(xmlText(t)) : '';
    const link = itemLink(block, baseUrl);
    const g = tag(block, 'guid') ?? tag(block, 'id');
    const key = (g && xmlText(g).trim()) || link || title;
    if (!key) continue;
    items.push({ key, title: title || '（題なし）', link, date: itemDate(block) });
  }
  const t = tag(head, 'title');
  return { title: t ? plain(xmlText(t)) : '', items };
}

/** HTML のページから RSS の場所を探す。コメントの RSS は除き、ページの下にあるものを先に選ぶ */
export function findFeedLink(html, pageUrl) {
  const found = [];
  for (const m of html.matchAll(/<link\b[^>]*>/gi)) {
    const a = attrs(m[0]);
    if (!/\balternate\b/i.test(a.rel || '') || !/application\/(rss|atom|rdf)\+xml/i.test(a.type || '')) continue;
    if (/comment|コメント/i.test(`${a.title || ''} ${a.href || ''}`)) continue;
    const u = safeUrl(a.href, pageUrl);
    if (u) found.push(u);
  }
  const page = pageUrl.replace(/\/+$/, '');
  return found.find(u => u.startsWith(page)) || found[0] || null;
}

export const looksLikeFeed = text => /<(?:rss|feed|rdf:RDF)[\s>]/i.test(text.slice(0, 5000));

/** 受け取ったバイト列 → 文字。文字コードは、返事の見出し → XML の宣言 → HTML の meta の順に探す（Shift_JIS・EUC-JP も読む） */
export function decodeBody(bytes, contentType = '') {
  const head = new TextDecoder('latin1').decode(bytes.subarray(0, 1024));
  const found = contentType.match(/charset=["']?([\w-]+)/i) || head.match(/<\?xml[^>]*encoding=["']([\w-]+)/i) || head.match(/<meta[^>]*charset=["']?([\w-]+)/i);
  try {
    return new TextDecoder(found ? found[1] : 'utf-8').decode(bytes);
  } catch {
    return new TextDecoder('utf-8').decode(bytes);
  }
}

/** 1つのサイトの記事 → 保存する形。日付がなければ今にし、先の日付も今にする */
export function toArticles(feedId, items, now) {
  return items.map(it => ({
    id: shortHash(`${feedId} ${it.key}`),
    feed: feedId,
    title: it.title,
    link: it.link,
    date: new Date(Math.min(it.date ?? now, now)).toISOString(),
  }));
}

/**
 * 前に集めた記事と、いま集めた記事を合わせる。
 * 同じ記事は1つにし、日付は前のままにする（並びが動かないように）。
 * 一覧から消したサイトの記事と、KEEP_DAYS より古い記事を除き、新しい順に KEEP_MAX 件までにする。
 */
export function mergeArticles(prev, fresh, feedIds, now) {
  const byId = new Map(prev.map(a => [a.id, a]));
  for (const a of fresh) {
    const old = byId.get(a.id);
    byId.set(a.id, old ? { ...old, title: a.title, link: a.link } : a);
  }
  const limit = new Date(now - KEEP_DAYS * DAY).toISOString();
  return [...byId.values()]
    .filter(a => feedIds.has(a.feed) && a.date >= limit)
    .sort((x, y) => (x.date === y.date ? (x.id < y.id ? -1 : 1) : x.date < y.date ? 1 : -1))
    .slice(0, KEEP_MAX);
}

/** 保存する文字。記事は1件1行にする（GitHub での差分を小さくするため） */
export function formatData({ updated, feeds, articles }) {
  const rows = articles.map(a => `    ${JSON.stringify(a)}`).join(',\n');
  return `{\n  "updated": ${JSON.stringify(updated)},\n  "feeds": ${JSON.stringify(feeds)},\n  "articles": [\n${rows}\n  ]\n}\n`;
}
