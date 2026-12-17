import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { matchedIndex, aptPriceFeed, officialPriceFeed } from '../site/lib/priceIndex.mjs';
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
