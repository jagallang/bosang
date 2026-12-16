import test from 'node:test';
import assert from 'node:assert/strict';
import { indexSeries, combineFeeds, feedPoints, confirmedChange } from '../site/lib/marketStats.mjs';

const pts = (...ys) => ys.map((y, i) => ({ x: `2026-0${i + 1}`, y }));

test('indexSeries: 기준 달 = 100, 원래 값은 raw', () => {
  assert.deepEqual(indexSeries(pts(50, 100, 25), '2026-01'), [
    { x: '2026-01', raw: 50, y: 100 }, { x: '2026-02', raw: 100, y: 200 }, { x: '2026-03', raw: 25, y: 50 },
  ]);
  assert.equal(indexSeries(pts(0, 10), '2026-01'), null); // 기준 0
  assert.equal(indexSeries(pts(5, 10), '2025-12'), null); // 기준 달 없음
  assert.equal(indexSeries([], '2026-01'), null);
  assert.equal(indexSeries([{ x: '2026-01', y: null }], '2026-01'), null);
});

const land = { id: 'land', title: '토지 매매 거래량', data: { unit: '건', scope: '수도권', national: pts(100, 120, 90, 30, 10), regions: { 서울: pts(40, 50, 30, 10, 3), 경기: pts(50, 60, 50, 15, 5), 부산: pts(9, 9, 9, 9, 9) } } };
const rate = { id: 'loan', title: '대출·금리', data: { unit: '%', national: pts(4, 4.2, 4.4, 4.0, 3.8) } };
const off = { id: 'apt', title: '아파트 매매 거래량', need: '키 신청', data: null };

test('feedPoints: 전국·자체 범위는 national, 그 밖은 지역 합계', () => {
  assert.equal(feedPoints(land.data, '전국'), land.data.national);
  assert.equal(feedPoints(land.data, '수도권'), land.data.national); // 자료 범위가 수도권
  assert.deepEqual(feedPoints(land.data, '경기').map((q) => q.y), [50, 60, 50, 15, 5]);
  const both = { ...land.data, scope: undefined };
  assert.deepEqual(feedPoints(both, '수도권').map((q) => q.y), [90, 110, 80, 25, 8]); // 서울+경기 합계
  assert.deepEqual(feedPoints(land.data, '제주'), []); // 지역 자료는 있는데 제주는 없음 → 수도권 값을 대신 쓰지 않는다
  assert.equal(feedPoints(rate.data, '서울'), rate.data.national); // 지역 구분이 없는 지표(금리)는 그대로
});

test('combineFeeds: 연결된 것만, 기준 첫 달, 잠정 2달, 연결 전은 off', () => {
  const r = combineFeeds([land, off, rate], '전국');
  assert.equal(r.base, '2026-01');
  assert.deepEqual(r.series.map((s) => s.id), ['land', 'loan']);
  assert.deepEqual(r.off, [{ id: 'apt', name: '아파트 매매 거래량', need: '키 신청' }]);
  const l = r.series[0];
  assert.deepEqual(l.points.map((p) => p.provisional), [false, false, false, true, true]);
  assert.equal(l.points[1].y, 120); assert.equal(l.points[1].raw, 120);
  assert.equal(r.series[1].provisional, false); // %는 잠정 없음
  assert.ok(r.series[1].points.every((p) => !p.provisional));
  assert.equal(combineFeeds([land], '전국', { provisional: 1 }).series[0].points.filter((p) => p.provisional).length, 1);
});

test('combineFeeds: 색 고정 — 전체 목록 순서(꺼진 지표 포함)', () => {
  const r = combineFeeds([land, off, rate], '전국');
  assert.deepEqual(r.series.map((s) => [s.id, s.colorIndex]), [['land', 0], ['loan', 2]]);
  const only = combineFeeds([{ ...land, data: null }, off, rate], '전국');
  assert.equal(only.series[0].colorIndex, 2);
});

test('combineFeeds: 기준 달 바꾸기, 기준 값 0이면 noBase로 빠짐', () => {
  const r = combineFeeds([land, rate], '전국', { base: '2026-02' });
  assert.equal(r.base, '2026-02');
  assert.equal(r.series[0].points[1].y, 100);
  assert.equal(combineFeeds([land], '전국', { base: '2030-01' }).base, '2026-01'); // 없는 달 → 첫 달
  const zero = { id: 'z', title: 'z', data: { unit: '건', national: pts(0, 5) } };
  const z = combineFeeds([zero, rate], '전국');
  assert.deepEqual(z.noBase, ['z']);
  assert.deepEqual(z.series.map((s) => s.id), ['loan']);
  assert.deepEqual(combineFeeds([], '전국'), { xs: [], base: null, series: [], noBase: [], off: [] });
});

test('confirmedChange: 잠정 달을 빼고 확정된 마지막 두 달', () => {
  const c = confirmedChange(land.data.national, 2);
  assert.equal(c.x, '2026-03'); assert.equal(c.value, 90); assert.equal(c.diff, -30);
  assert.equal(confirmedChange(land.data.national, 0).x, '2026-05');
  assert.equal(confirmedChange(pts(1, 2), 2), null);
});

test('feedPoints·feedCoverage: 자료에 없는 지역은 다른 지역 값을 대신 보여 주지 않는다', async () => {
  const { feedCoverage } = await import('../site/lib/marketStats.mjs');
  const d = { scope: '수도권', coverage: '서울 3개 구', coverageBy: { 서울: '서울 3개 구' }, national: [{ x: '2026-01', y: 5 }], regions: { 서울: [{ x: '2026-01', y: 5 }] } };
  assert.deepEqual(feedPoints(d, '인천'), []);
  assert.equal(feedCoverage(d, '수도권'), '서울 3개 구');
  assert.equal(feedCoverage(d, '서울'), '서울 3개 구');
  assert.equal(feedCoverage(d, '인천'), '');
});
