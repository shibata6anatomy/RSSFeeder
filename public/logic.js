// 画面の計算（画面の部品は使わない。テストしやすいように分けてある）

export const READ_KEEP_DAYS = 90; // 既読の印は、読んでから90日で消す（記事は60日で消えるので、もう要らない）
const DAY = 86400000;

/** http・https のリンクだけを使う（よそのサイトの RSS から来るため） */
export function safeLink(u) {
  try {
    const url = new URL(u);
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : null;
  } catch {
    return null;
  }
}

/** 見せる記事。サイトで絞る。「未読だけ」のときも、いま画面にある記事（keep）は残す */
export function pickVisible(articles, read, { site = '', unreadOnly = true, keep = new Set() } = {}) {
  return articles.filter(a => (!site || a.feed === site) && (!unreadOnly || !read[a.id] || keep.has(a.id)));
}

export function countUnread(articles, read, site = '') {
  return articles.filter(a => (!site || a.feed === site) && !read[a.id]).length;
}

/** 見出しの日付：今日・昨日・12月18日（金）。年が違えば年も */
export function dayLabel(d, now = new Date()) {
  const start = x => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((start(now) - start(d)) / DAY);
  if (diff === 0) return '今日';
  if (diff === 1) return '昨日';
  const year = d.getFullYear() === now.getFullYear() ? '' : `${d.getFullYear()}年`;
  return `${year}${d.getMonth() + 1}月${d.getDate()}日（${'日月火水木金土'[d.getDay()]}）`;
}

export const timeLabel = d => `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`;

/** 日ごとに分ける（記事は新しい順のまま） → [{ label, items }] */
export function groupByDay(articles, now = new Date()) {
  const groups = [];
  for (const a of articles) {
    const label = dayLabel(new Date(a.date), now);
    const last = groups.at(-1);
    if (last?.label === label) last.items.push(a);
    else groups.push({ label, items: [a] });
  }
  return groups;
}

/** 消してよい既読の印（読んでから READ_KEEP_DAYS より古いもの） */
export function staleReadIds(read, now = Date.now()) {
  return Object.keys(read).filter(id => read[id] < now - READ_KEEP_DAYS * DAY);
}
