import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fetchAllPages } from '../scripts/collect/lib/publicDataApi.mjs';
import { KINDS, CAPITAL_LAWD, monthsBack, aggregate, toFeed } from '../scripts/collect/sources/rtms.mjs';

// 기술문서 예제 모양의 가짜 응답 (금액은 만원, 쉼표 포함)
const xml = (items, total) => `<?xml version="1.0" encoding="UTF-8"?><response><header><resultCode>000</resultCode><resultMsg>OK</resultMsg></header><body><items>${
  items.map((o) => `<item>${Object.entries(o).map(([k, v]) => `<${k}>${v}</${k}>`).join('')}</item>`).join('')
}</items><numOfRows>2</numOfRows><pageNo>1</pageNo><totalCount>${total}</totalCount></body></response>`;

const land = [
  { sggCd: '41550', sggNm: '안성시', umdNm: '죽산면', jimok: '답', dealAmount: '8,000', dealArea: '400', cdealType: ' ', shareDealingType: ' ' },
  { sggCd: '41550', sggNm: '안성시', umdNm: '죽산면', jimok: '전', dealAmount: '3,000', dealArea: '100', cdealType: ' ', shareDealingType: '지분' },
  { sggCd: '41550', sggNm: '안성시', umdNm: '일죽면', jimok: '대', dealAmount: '50,000', dealArea: '200', cdealType: 'O', shareDealingType: ' ' },
];

test('실거래: 두 쪽을 받아 모은다 (가짜 응답)', async () => {
  const pages = [xml(land.slice(0, 2), 3), xml(land.slice(2), 3)];
  const urls = [];
  const fetchImpl = async (u) => { urls.push(u); return { ok: true, status: 200, text: async () => pages[urls.length - 1] }; };
  const items = await fetchAllPages({ endpoint: KINDS.land.endpoint, params: { LAWD_CD: '41550', DEAL_YMD: '202611' }, serviceKey: 'fake-key', rows: 2, fetchImpl });
  assert.equal(items.length, 3);
  assert.equal(urls.length, 2);
  assert.match(urls[0], /LAWD_CD=41550/);
  assert.match(urls[0], /DEAL_YMD=202611/);
});

test('실거래 집계: 해제 거래는 빼고, 지분은 ㎡당 가격에서만 뺀다', () => {
  const a = aggregate(land, 'land');
  assert.equal(a.count, 2);
  assert.equal(a.amount, (8000 + 3000) * 10000);
  assert.equal(a.perM2, 8000 * 10000 / 400); // 지분 거래 제외 → 20만 원/㎡
});

test('월 목록과 지표 파일: 구는 시로 합치고 1년 전과 비교한다', () => {
  assert.deepEqual(monthsBack('202602', 3), ['202602', '202601', '202512']);
  assert.deepEqual(CAPITAL_LAWD[41111], ['경기', '수원시']);
  const months = monthsBack('202611', 13);
  const cache = {
    '41111|202611': { count: 3, perM2: 100 }, '41113|202611': { count: 2, perM2: 300 },
    '41111|202610': { count: 4, perM2: 100 }, '41111|202511': { count: 10, perM2: 50 },
    '11110|202611': { count: 7, perM2: 900 },
  };
  const f = toFeed('land', cache, { months, asOf: '2026-12-14' });
  assert.equal(f.sigungu['경기 수원시'].count, 5);
  assert.equal(f.sigungu['경기 수원시'].prev, 4);
  assert.equal(f.sigungu['경기 수원시'].yearAgo, 10);
  assert.equal(f.sigungu['경기 수원시'].perM2, 200);
  assert.deepEqual(f.national.at(-1), { x: '2026-11', y: 12 });
  assert.deepEqual(f.regions['서울'], [{ x: '2026-11', y: 7 }]);
});
