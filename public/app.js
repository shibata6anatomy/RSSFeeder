// RSS フィーダーの画面。新着（GitHub に集めたファイル）を読み、既読を保存する。
import { firebaseConfig, DATA_URL } from './config.js';
import { localStore, cloudStore } from './store.js';
import { pickVisible, countUnread, groupByDay, timeLabel, safeLink } from './logic.js';

// web.app で開いたら、ログインの画面と同じ firebaseapp.com へ移る（iPhone のホーム画面からのログインのため）
if (firebaseConfig && location.hostname === `${firebaseConfig.projectId}.web.app`) {
  location.replace(`https://${firebaseConfig.authDomain}${location.pathname}${location.search}`);
}

const $ = id => document.getElementById(id);
const CACHE = 'rss-feeder-data';
const view = {
  site: localStorage.getItem('rss-feeder-site') || '',
  unreadOnly: localStorage.getItem('rss-feeder-unread-only') !== '0',
};
let data = JSON.parse(localStorage.getItem(CACHE) || 'null') || { feeds: [], articles: [] };
let read = {};
let ready = false; // 既読を受け取ったか（受け取るまで一覧を出さない）
let keep = new Set(); // いま画面にある記事（「未読だけ」でも、次に作り直すまで残す）
let message = '';

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}

// 一覧を作り直す。reset のときは、読んだ記事も画面から外す
function render(reset) {
  if (!ready) return;
  if (reset) keep = new Set();
  const list = pickVisible(data.articles, read, { ...view, keep });
  keep = new Set(list.map(a => a.id));
  const names = Object.fromEntries(data.feeds.map(f => [f.id, f.name]));
  const main = $('list');
  main.replaceChildren();
  if (!list.length) main.append(el('p', 'empty', view.unreadOnly ? '未読の記事はありません' : '記事はありません'));
  for (const g of groupByDay(list)) {
    const ul = el('ul');
    for (const a of g.items) {
      const li = el('li');
      li.dataset.id = a.id;
      const href = safeLink(a.link);
      const title = el(href ? 'a' : 'span', 'title', a.title);
      if (href) {
        Object.assign(title, { href, target: '_blank', rel: 'noopener' });
        title.addEventListener('click', () => markRead([a.id]));
      }
      li.append(title, el('div', 'meta', `${names[a.feed] || ''}　${timeLabel(new Date(a.date))}`));
      ul.append(li);
    }
    main.append(el('h2', '', g.label), ul);
  }
  marks();
}

// 既読の印と未読の数だけを直す（一覧の並びは変えない）
function marks() {
  for (const li of $('list').querySelectorAll('li')) li.classList.toggle('read', !!read[li.dataset.id]);
  const n = countUnread(data.articles, read, view.site);
  $('count').textContent = n ? String(n) : '';
  $('markAll').hidden = !$('list').querySelector('li:not(.read)');
}

function markRead(ids) {
  const t = Date.now();
  for (const id of ids) read[id] = t;
  store.markRead(ids);
  marks();
}

function fillSites() {
  const sel = $('site');
  const all = el('option', '', 'すべてのサイト');
  all.value = '';
  sel.replaceChildren(all);
  for (const f of data.feeds) {
    const o = el('option', '', f.name);
    o.value = f.id;
    sel.append(o);
  }
  if (!data.feeds.some(f => f.id === view.site)) view.site = '';
  sel.value = view.site;
}

function footer() {
  const s = [];
  if (data.updated) {
    const d = new Date(data.updated);
    s.push(`最終更新 ${d.getMonth() + 1}月${d.getDate()}日 ${timeLabel(d)}`);
  }
  const bad = data.feeds.filter(f => !f.ok);
  if (bad.length) s.push(`取れなかったサイト：${bad.map(f => `${f.name}（${f.error}）`).join('、')}`);
  if (message) s.push(message);
  $('status').textContent = s.join('\n');
}

// 新着を読む。新しくなっていれば、いまの画面を残したまま足す
async function load(reset) {
  try {
    const res = await fetch(DATA_URL, { cache: 'no-cache' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const d = await res.json();
    message = '';
    const changed = d.updated !== data.updated;
    if (changed) {
      data = d;
      localStorage.setItem(CACHE, JSON.stringify(d));
      fillSites();
    }
    if (changed || reset) render(reset);
  } catch (e) {
    message = `新着を読めませんでした（${e.message}）`;
  }
  footer();
}

// ログインの画面（ログインしていない・許可リストにないとき）
function gate(text, canLogin) {
  $('app').hidden = true;
  $('gate').hidden = false;
  $('gateText').textContent = text;
  $('loginBtn').hidden = !canLogin;
  $('gateLogout').hidden = canLogin;
}

const store = firebaseConfig ? await cloudStore(firebaseConfig) : localStore();

$('unreadOnly').checked = view.unreadOnly;
$('site').addEventListener('change', e => {
  view.site = e.target.value;
  localStorage.setItem('rss-feeder-site', view.site);
  render(true);
});
$('unreadOnly').addEventListener('change', e => {
  view.unreadOnly = e.target.checked;
  localStorage.setItem('rss-feeder-unread-only', view.unreadOnly ? '1' : '0');
  render(true);
});
$('reload').addEventListener('click', () => load(true));
$('markAll').addEventListener('click', () => {
  markRead([...keep].filter(id => !read[id]));
  render(true);
});
$('loginBtn').addEventListener('click', () => store.login());
for (const b of [$('logout'), $('gateLogout')]) b.addEventListener('click', () => store.logout());
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') load(false);
});

fillSites();
footer();
store.start({
  onUser(user) {
    ready = false;
    read = {};
    if (!user) return gate('ログインすると、既読が iPhone と Mac でそろいます。', true);
    $('gate').hidden = true;
    $('app').hidden = false;
    $('account').textContent = user.local ? '既読はこの端末だけに保存しています（ログインなし）' : `${user.email} でログイン中`;
    $('logout').hidden = !!user.local;
  },
  onRead(r) {
    read = r;
    if (ready) return marks();
    ready = true;
    render(true);
  },
  onDenied(uid) {
    gate(`このアカウントは、まだ使えません。許可リストに次の UID を足してください：${uid}`, false);
  },
  onError(text) {
    if (!text) return;
    if (!$('gate').hidden) $('gateText').textContent = text;
    message = text;
    footer();
  },
});
load(false);
