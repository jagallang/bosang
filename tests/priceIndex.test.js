import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as mod from '../site/lib/priceIndex.mjs';
const { matchedIndex, aptPriceFeed, officialPriceFeed } = mod;
import { feedPoints, feedCoverage, confirmedChange, combineFeeds } from '../site/lib/marketStats.mjs';

test('matchedIndex: 비싼 단지가 많이 팔려도 값이 그대로면 100, 같은 물건이 오르면 그만큼', () => {
  const rows = [
    { unit: 'A', ym: '202601', price: 100 }, { unit: 'B', ym: '202601', price: 1000 },
    { unit: 'A', ym: '202602', price: 100 }, ...Array.from({ length: 9 }, () => ({ unit: 'B', ym: '202602', price: 1000 })),
    { unit: 'A', ym: '202603', price: 110 }, { unit: 'B', ym: '202603', price: 1100 },
    { unit: 'C', ym: '202603', price: 99999 }, // 한 달에만 팔린 물건은 짝이 없어 뺀다
  ];
  const r = matchedIndex(rows, ['202601', '202602', '202603']);
  assert.deepEqual(r.index, { 202601: 100, 202602: 100, 202603: 110 });
  assert.equal(r.units, 2);
  assert.deepEqual(matchedIndex([], ['202601']).index, {});
});

test('aptPriceFeed: 해제·직거래는 빼고 지역별 선을 따로 만든다', () => {
  const names = { 11110: ['서울', '종로구'], 41111: ['경기', '수원시'] };
  const t = (sgg_cd, ym, amount_won, x = {}) => ({ sgg_cd, umd_nm: '가동', jibun: '1', name: '단지', area_m2: 10, amount_won, ym, cancelled: 0, dealing: '중개거래', ...x });
  const f = aptPriceFeed({ names, asOf: '2026-12-17', months: ['202603', '202602', '202601'], trades: [
    t('11110', '202601', 1000), t('11110', '202602', 1200), t('11110', '202602', 10, { dealing: '직거래' }), t('11110', '202602', 9e9, { cancelled: 1 }),
    t('41111', '202601', 500), t('41111', '202602', 500)] });
  assert.deepEqual(f.regions.서울.map((p) => p.y), [100, 120]);
  assert.deepEqual(f.regions.경기.map((p) => p.y), [100, 100]);
  assert.deepEqual(feedPoints(f, '서울'), f.regions.서울);
  assert.equal(feedPoints(f, '수도권'), f.national); // 지수는 지역끼리 더하지 않는다
  assert.deepEqual(feedPoints(f, '인천'), []);
});

test('officialPriceFeed: 1월에만 바뀌는 계단, 모르는 값은 잇지 않는다', () => {
  const f = officialPriceFeed({ checked: 'd', source: 's', years: [{ year: 2025, rates: { 전국: 10, 인천: 5 } }, { year: 2026, rates: { 전국: 10, 인천: null } }] }, '2026-02');
  assert.deepEqual([f.national[0], f.national[1], f.national.at(-1)], [{ x: '2024-12', y: 100 }, { x: '2025-01', y: 110 }, { x: '2026-02', y: 121 }]);
  assert.equal(f.regions.인천.at(-1).x, '2025-12');
  assert.match(f.note, /인천 2026년/);
  assert.equal(feedPoints(f, '수도권'), f.national);
  assert.equal(feedCoverage(f, '수도권'), '전국 평균');
  const c = confirmedChange(f.national, 0, { yearly: true });
  assert.equal(c.x, '2026-01'); assert.ok(Math.abs(c.pct - 10) < 1e-9);
  assert.equal(combineFeeds([{ id: 'landprice', title: 't', data: f }], '수도권').series[0].provisional, false);
});

test('표준지공시지가 원본: 해마다 출처가 있고 숫자이거나 null', () => {
  const src = JSON.parse(readFileSync(new URL('../content/market/pyojunji.json', import.meta.url), 'utf8'));
  for (const y of src.years) {
    assert.ok(y.urls.length);
    for (const v of Object.values(y.rates)) assert.ok(v === null || (Number.isFinite(v) && Math.abs(v) < 20));
  }
});

test('weekOf·weeksBetween: 월요일 시작 주', () => {
  const { weekOf, weeksBetween } = mod;
  assert.equal(weekOf('2026-12-21'), '2026-12-21'); // 월요일
  assert.equal(weekOf('2026-12-27'), '2026-12-21'); // 일요일
  assert.deepEqual(weeksBetween('2026-12-02', '2026-12-21'), ['2026-11-30', '2026-12-07', '2026-12-14', '2026-12-21']);
});

test('weeklyIndex: 이동평균, 표본 적음, 잠정 구간', () => {
  const weeks = ['2026-11-02', '2026-11-09', '2026-11-16', '2026-11-23', '2026-11-30', '2026-12-07'];
  const price = [100, 100, 104, 108, 112, 116];
  const rows = weeks.flatMap((wk, i) => Array.from({ length: i === 2 ? 3 : 40 }, (_, k) => ({ unit: `u${k % 3}`, wk, price: price[i] })));
  const p = mod.weeklyIndex(rows, weeks, { ma: 4, minN: 30, provisionalWeeks: 2 });
  assert.equal(p[0].x, '2026-11-09'); // 창 4주 중 절반(2주) 이상 있어야 값
  assert.deepEqual(p.map((q) => q.y), [100, 101.3, 103, 106, 110]); // (100+100)/2, (100+100+104)/3, …
  assert.deepEqual(p.map((q) => q.low), [false, true, false, false, false]); // 11-16 주는 3건
  assert.deepEqual(p.map((q) => q.provisional), [false, false, false, true, true]);
  assert.equal(p[1].n, 3);
});

test('aptPriceFeed: 권역 묶음 선과 주 단위 선', () => {
  const names = { 11680: ['서울', '강남구'], 11110: ['서울', '종로구'] };
  const t = (sgg_cd, ym, deal_date, amount_won) => ({ sgg_cd, umd_nm: '가동', jibun: '1', name: '단지', area_m2: 10, amount_won, ym, deal_date, cancelled: 0, dealing: '중개거래' });
  const f = aptPriceFeed({ names, asOf: 'd', months: ['202602', '202601'],
    groups: { '서울 권역': { 강남4구: ['11680'], '그 밖의 서울': ['11110'] } },
    weekly: { from: '2026-01-05', to: '2026-02-09', ma: 1, minN: 1, provisionalWeeks: 1 },
    trades: [t('11680', '202601', '2026-01-05', 1000), t('11680', '202602', '2026-02-09', 900), t('11110', '202601', '2026-01-06', 500), t('11110', '202602', '2026-02-10', 600)] });
  assert.deepEqual(f.groups['서울 권역'].강남4구.map((p) => p.y), [100, 90]);
  assert.deepEqual(f.groups['서울 권역']['그 밖의 서울'].map((p) => p.y), [100, 120]);
  assert.deepEqual(f.weekly.groups['서울 권역'].강남4구.map((p) => [p.x, p.y]), [['2026-01-05', 100], ['2026-02-09', 90]]);
  assert.equal(f.weekly.groups['서울 권역'].강남4구.at(-1).provisional, true);
  assert.ok(f.weekly.national.length && f.weekly.regions.서울.length);
});

test('namedSeries·weeklyLines: 기준 = 100으로 맞추고 표본·잠정 표시를 지킨다', async () => {
  const { namedSeries, weeklyLines } = await import('../site/lib/marketStats.mjs');
  const lines = { 강남4구: [{ x: 'a', y: 200 }, { x: 'b', y: 220, n: 5, low: true }], 기타: [{ x: 'b', y: 50 }] };
  const s = namedSeries(lines, ['a', 'b'], { base: 'a', provisional: 1, colors: ['#111'] });
  assert.equal(s.length, 1); // 기준 점이 없는 선은 뺀다
  assert.deepEqual(s[0].points.map((p) => p.y), [100, 110]);
  assert.equal(s[0].points[1].low, true);
  assert.equal(s[0].points[1].provisional, true);
  assert.equal(s[0].color, '#111');
  const w = { national: [1], regions: { 서울: [2] }, groups: { '서울 권역': { 강남4구: [3] } } };
  assert.deepEqual(Object.values(weeklyLines(w, '서울 권역')), [[3]]);
  assert.deepEqual(Object.values(weeklyLines(w, '서울')), [[2]]);
  assert.deepEqual(Object.values(weeklyLines(w, '전국')), [[1]]);
});

test('combineFeeds: 기준 달을 안 고르면 모든 선에 값이 있는 첫 달', () => {
  const a = { id: 'a', title: 'a', data: { unit: '', additive: false, scope: '수도권', national: [{ x: '2023-11', y: 1 }, { x: '2023-12', y: 2 }] } };
  const b = { id: 'b', title: 'b', data: { unit: '', additive: false, scope: '수도권', national: [{ x: '2023-12', y: 5 }] } };
  const r = combineFeeds([a, b], '수도권');
  assert.equal(r.base, '2023-12');
  assert.equal(r.series.length, 2);
});
