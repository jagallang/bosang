import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { roneUrl, parseRone, fetchRoneSeries, roneWeeklyFeed } from '../scripts/collect/sources/rone.mjs';

const fx = (n) => JSON.parse(readFileSync(new URL(`./fixtures/rone/${n}.json`, import.meta.url), 'utf8'));

test('roneUrl: 표·주기·지역을 붙인다', () => {
  const u = new URL(roneUrl({ key: 'K', statblId: 'T1', cycle: 'WK', clsId: 50015 }));
  assert.equal(u.searchParams.get('STATBL_ID'), 'T1');
  assert.equal(u.searchParams.get('DTACYCLE_CD'), 'WK');
  assert.equal(u.searchParams.get('CLS_ID'), '50015');
  assert.equal(u.searchParams.get('Type'), 'json');
});

test('parseRone: 실제 응답, 자료 없음, 잘못된 키', () => {
  const r = parseRone(fx('weekly-apt'));
  assert.equal(r.rows.length, 6);
  assert.equal(r.total, 6);
  assert.deepEqual(parseRone(fx('no-data')), { total: 0, rows: [] });
  assert.throws(() => parseRone(fx('bad-key')), /ERROR-290/);
});

test('fetchRoneSeries: sample 모드(5건)면 멈춘다', async () => {
  const body = { SttsApiTblData: [{ head: [{ list_total_count: 760 }, { RESULT: { CODE: 'INFO-000' } }] }, { row: [1, 2, 3, 4, 5] }] };
  await assert.rejects(fetchRoneSeries({ key: '', statblId: 'T', cycle: 'WK', clsId: 1, fetchImpl: async () => ({ json: async () => body }) }), /sample/);
  const ok = await fetchRoneSeries({ key: 'K', statblId: 'T', cycle: 'WK', clsId: 1, fetchImpl: async () => ({ json: async () => fx('weekly-apt') }) });
  assert.equal(ok.length, 6);
});

test('roneWeeklyFeed: 지역별 주 선 (첫 지역 = national)', () => {
  const f = roneWeeklyFeed(parseRone(fx('weekly-apt')).rows, { regions: { 수도권: 50002, 서울: 50008, '서울 동남권': 50015 }, asOf: 'd', title: 't' });
  assert.deepEqual(f.national.map((p) => p.x), ['2026-12-07', '2026-12-14']);
  assert.equal(f.regions['서울 동남권'].length, 2);
  assert.ok(f.regions['서울 동남권'][1].y < f.regions['서울 동남권'][0].y); // 실제 자료: 동남권 하락
  assert.equal(roneWeeklyFeed([], { regions: { 수도권: 1 }, asOf: 'd', title: 't' }).national.length, 0);
});

test('roneMonthlyFeed: 월 지가지수, x = YYYY-MM, from 이후만', async () => {
  const { roneMonthlyFeed } = await import('../scripts/collect/sources/rone.mjs');
  const rows = parseRone(fx('monthly-land-index')).rows;
  const f = roneMonthlyFeed(rows, { regions: { 수도권: 500002, 서울: 500007 }, asOf: 'd', title: '지가지수' });
  assert.deepEqual(f.national.map((p) => p.x), ['2026-09', '2026-10']);
  assert.equal(f.regions.서울.length, 2);
  assert.equal(f.additive, false);
  assert.equal(roneMonthlyFeed(rows, { regions: { 수도권: 500002 }, from: '2026-10', asOf: 'd', title: 't' }).national.length, 1);
});
