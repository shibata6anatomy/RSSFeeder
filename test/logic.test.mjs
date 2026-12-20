import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pickVisible, countUnread, groupByDay, dayLabel, staleReadIds, safeLink, READ_KEEP_DAYS } from '../public/logic.js';

const A = (id, feed, date) => ({ id, feed, title: id, link: `https://ex.jp/${id}`, date });
const arts = [A('a', 'f1', '2026-12-20T01:00:00Z'), A('b', 'f2', '2026-12-19T23:00:00Z'), A('c', 'f1', '2026-12-18T03:00:00Z')];

test('未読だけ・サイトで絞る。いま画面にある記事（keep）は、読んでも残す', () => {
  const read = { b: 1 };
  assert.deepEqual(pickVisible(arts, read, { unreadOnly: true }).map(a => a.id), ['a', 'c']);
  assert.deepEqual(pickVisible(arts, read, { unreadOnly: true, keep: new Set(['b']) }).map(a => a.id), ['a', 'b', 'c']);
  assert.deepEqual(pickVisible(arts, read, { unreadOnly: false, site: 'f1' }).map(a => a.id), ['a', 'c']);
  assert.equal(countUnread(arts, read), 2);
  assert.equal(countUnread(arts, read, 'f2'), 0);
});

test('日ごとの見出し：今日・昨日・日付（年が違えば年も）', () => {
  const now = new Date(2026, 11, 20, 9, 0);
  assert.equal(dayLabel(new Date(2026, 11, 20, 0, 1), now), '今日');
  assert.equal(dayLabel(new Date(2026, 11, 19, 23, 59), now), '昨日');
  assert.equal(dayLabel(new Date(2026, 11, 18, 12, 0), now), '12月18日（金）');
  assert.equal(dayLabel(new Date(2025, 11, 31, 12, 0), now), '2025年12月31日（水）');
});

test('日ごとに分ける（新しい順のまま）', () => {
  const now = new Date(2026, 11, 20, 12, 0);
  const g = groupByDay([{ date: new Date(2026, 11, 20, 10).toISOString() }, { date: new Date(2026, 11, 20, 8).toISOString() }, { date: new Date(2026, 11, 19, 8).toISOString() }], now);
  assert.deepEqual(g.map(x => [x.label, x.items.length]), [['今日', 2], ['昨日', 1]]);
});

test('古い既読の印だけを選ぶ', () => {
  const now = Date.parse('2026-12-20T00:00:00Z');
  const day = 86400000;
  assert.deepEqual(staleReadIds({ fresh: now - day, old: now - (READ_KEEP_DAYS + 1) * day }, now), ['old']);
});

test('リンクは http・https だけ', () => {
  assert.equal(safeLink('https://ex.jp/a'), 'https://ex.jp/a');
  assert.equal(safeLink('javascript:alert(1)'), null);
  assert.equal(safeLink(null), null);
});
