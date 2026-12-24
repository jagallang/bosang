// 작업 7 시세 비교. 가짜 응답(tests/fixtures/rtms/ganghwa-land.xml)만 쓴다. 기대값은 손으로 계산했다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseResponse } from '../scripts/collect/lib/publicDataApi.mjs';
import { toRows } from '../scripts/collect/sources/rtms.mjs';
import { compareLand, compsLine, quantile, umdOf, STAGES } from '../site/lib/landComps.mjs';

const trades = toRows(parseResponse(readFileSync(new URL('./fixtures/rtms/ganghwa-land.xml', import.meta.url), 'utf8')).items, 'land', '28710', '202611');
// 예시 물건: 강화 선두리 1053 (답, 계획관리지역). 면적은 LK 입력 전이라 비워 둔다 → '면적 미입력', 면적 조건 없이 비교
const SEONDURI = { sggCodes: ['28710'], umd: '선두리', jimok: '답', landUse: '계획관리지역' };
const asOf = '2026-12-14';

test('분위수: 선형 보간', () => {
  assert.equal(quantile([1, 2, 3, 4], 0.5), 2.5);
  assert.equal(quantile([10], 0.25), 10);
  assert.equal(quantile([], 0.5), null);
});

test('법정동 이름: 주소에서 동·리·가를 뽑는다', () => {
  assert.equal(umdOf('인천광역시 강화군 길상면 선두리 1053'), '선두리');
  assert.equal(umdOf('경기 수원시 영통구 망포동 668-13번지'), '망포동');
  assert.equal(umdOf('서울 중구 충무로2가 5-1'), '충무로2가');
  assert.equal(umdOf('경기도 평택시'), '');
});

test('강화 선두리 1053 (면적 미입력): 면적 조건 없이 ①~④, ① 4건이라 넘기고 ② 7건으로 비교', () => {
  const r = compareLand(SEONDURI, trades, { asOf });
  // 면적 조건이 없으니 60㎡ 작은 거래(①②③④)와 30,000㎡ 큰 거래(③④)도 들어온다
  assert.deepEqual(r.stages.map((s) => [s.stage, s.count]), [[1, 4], [2, 7], [3, 9], [4, 14]]);
  assert.equal(r.stage, 2);
  assert.equal(r.label, STAGES[1].label);
  assert.equal(r.median, 275000);
  assert.equal(Math.round(r.p25), 173333);
  assert.equal(Math.round(r.p75), 312941);
  assert.equal(Math.round(r.trend.recent), 320000);
  assert.equal(Math.round(r.trend.prior), 220833);
  assert.equal(r.ratio, null); // 면적·최저가가 없어 시세 대비 비율 없음
  assert.deepEqual(r.notes, ['면적 미입력 — 면적 조건 없이 비교']);
  assert.equal(compsLine(r), '같은 동 답 7건 중앙값 ㎡당 27.5만원 · 최근 12개월 +45%');
});

test('면적을 넣으면 1/10~10배 거래만: 선두리 1,000㎡라면 ① 3건 → ② 6건', () => {
  const r = compareLand({ ...SEONDURI, area: 1000 }, trades, { asOf });
  assert.deepEqual(r.stages.map((s) => [s.stage, s.count]), [[1, 3], [2, 6], [3, 7], [4, 12]]);
  assert.equal(r.median, 227500);
  assert.equal(Math.round(r.p25), 170000);
  assert.equal(Math.round(r.p75), 298162);
  assert.equal(r.trend.pct.toFixed(1), '13.2');
  assert.deepEqual(r.notes, []);
  assert.equal(compsLine(r), '같은 동 답 6건 중앙값 ㎡당 22.8만원 · 최근 12개월 +13%');
});

test('최저가가 있으면 시세 대비 비율, 용도지역을 모르면 ①·③을 건너뛰고 표시', () => {
  const r = compareLand({ ...SEONDURI, area: 1000, landUse: '', price: 1000 * 150000 }, trades, { asOf });
  assert.deepEqual(r.stages.map((s) => s.stage), [2, 4]);
  assert.equal(r.stage, 2);
  assert.equal(Math.round(r.ratio * 100), 66);
  assert.ok(r.notes.includes('용도지역 미확인'));
  assert.match(compsLine(r), /^시세 대비 66% · 같은 동 답 6건 중앙값 ㎡당 22\.8만원/);
});

test('비교 불가: 어느 단계도 5건이 안 되면', () => {
  const r = compareLand({ sggCodes: ['28710'], umd: '선두리', jimok: '과수원', landUse: '', area: 1000 }, trades, { asOf });
  assert.equal(r.stage, null);
  assert.equal(compsLine(r), '시세 비교 불가 — 비슷한 거래가 5건 미만');
  assert.equal(compsLine(compareLand({ sggCodes: ['41111'], umd: '망포동', jimok: '전', area: 100 }, [], { asOf })), '시세 비교 불가 — 이 지역 거래 자료 없음');
});

test('/market/ 후보에 시세 한 줄 붙이기: 시도·시군구 이름 → 코드, 최저가로 시세 대비', async () => {
  const { attachComps, codesByRegion } = await import('../site/lib/landComps.mjs');
  const idx = codesByRegion({ 28710: ['인천', '강화군'], 41111: ['경기', '수원시'], 41113: ['경기', '수원시'] });
  assert.deepEqual(idx['경기 수원시'], ['41111', '41113']);
  const cands = [
    { sido: '인천', sigungu: '강화군', umd: '선두리', kind: '답', area: 1000, est: 150000000 },
    { sido: '경기', sigungu: '수원시', umd: '망포동', kind: '대', area: 200, est: 1 },
  ];
  const out = attachComps(cands, trades, { index: idx, asOf });
  assert.equal(out[0].comps.stage, 2);
  assert.match(out[0].comps.line, /^시세 대비 66% · 같은 동 답 6건/);
  assert.deepEqual(out[0].comps.notes, ['용도지역 미확인']);
  assert.equal(out[1].comps.line, '시세 비교 불가 — 이 지역 거래 자료 없음');
  assert.equal(cands[0].comps, undefined); // 원본은 그대로
});
