// 금융위원회_공매자산정보조회서비스 수집기 — 가짜 응답으로만 시험한다 (실제 API·키 사용 안 함)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fetchAllPages } from '../scripts/collect/lib/publicDataApi.mjs';
import { keepRaw, fscItemToAuction, SOURCE, DEFAULT_FILTER } from '../scripts/collect/sources/fscGongmae.mjs';
import { mergeAuctionItems } from '../scripts/collect/sources/onbid.mjs';

const { items } = JSON.parse(readFileSync(new URL('./fixtures/collect/fsc.json', import.meta.url), 'utf8'));
const ids = (xs) => xs.map((x) => x.ntnlAstObjcMngNo.slice(-1));

/** data.go.kr JSON 봉투로 rows개씩 나눠 주는 가짜 fetch */
function fakeFetch(list, calls = []) {
  return async (u) => {
    const url = new URL(u); calls.push(url);
    const page = Number(url.searchParams.get('pageNo')), rows = Number(url.searchParams.get('numOfRows'));
    const item = list.slice((page - 1) * rows, page * rows);
    return { ok: true, text: async () => JSON.stringify({ response: { header: { resultCode: '00', resultMsg: 'NORMAL SERVICE.' },
      body: { numOfRows: rows, pageNo: page, totalCount: list.length, items: { item } } } }) };
  };
}

test('금융위 거름: 토지·매각·진행 중만 남김, 깨진 글자 행도 코드로 판정', () => {
  assert.deepEqual(ids(items.filter((x) => keepRaw(x))), ['1', '5']); // 2 임대, 3 취소, 4 건물 제외
  assert.deepEqual(ids(items.filter((x) => keepRaw(x, { mcls: [] }))), ['1', '4', '5']); // 건물까지
  assert.deepEqual(ids(items.filter((x) => keepRaw(x, { excludeStatus: [] }))), ['1', '3', '5']);
  assert.ok(DEFAULT_FILTER.excludeDisposal.includes('0002'));
});

test('금융위 물건 → 툴 형식: 금액·날짜·지분, 담당자 이름·전화 유지, 이메일은 안 넣음', () => {
  const a = fscItemToAuction(items[0], undefined, { today: '2026-12-13' });
  assert.equal(a.id, 'fsc-2026-0001-000001'); assert.equal(a.source, SOURCE);
  assert.equal(a.address, '경기 가상군 가상면 가상리 100');
  assert.equal(a.sido, '경기도'); assert.equal(a.sigungu, '가상군');
  assert.equal(a.landUse, '토지 / 답'); assert.equal(a.areaM2, 890.5);
  assert.equal(a.appraisal, 41000000); assert.equal(a.minPrice, 28700000); assert.equal(a.minRatio, 70);
  assert.equal(a.saleDate, '2026-12-10'); assert.equal(a.openDate, '2026-12-15'); assert.equal(a.basDt, '2026-12-12');
  assert.equal(a.failCount, 2); assert.equal(a.share, true);
  assert.deepEqual(a.contact, { dept: '재무과', name: '홍길동', tel: '000-000-0000' });
  assert.ok(!JSON.stringify(a).includes('example.invalid'));
  const e = fscItemToAuction(items[4]); // 값 "0"은 없음(null), 주소 없으면 시도+시군구
  assert.equal(e.appraisal, null); assert.equal(e.minPrice, null); assert.equal(e.share, false);
  assert.equal(e.address, '경기도 가상군'); assert.match(e.case, /위임 가상저축은행/);
  assert.equal(fscItemToAuction({}), null);
});

test('금융위 쪽마다 거르기: 전체 건수는 받은 수로 세고, 남긴 것만 돌려줌', async () => {
  const calls = [];
  const got = await fetchAllPages({ endpoint: 'https://apis.data.go.kr/1160100/x/y', params: { resultType: 'json' }, serviceKey: 'k', rows: 2, fetchImpl: fakeFetch(items, calls), keep: (x) => keepRaw(x) });
  assert.equal(calls.length, 3); // 5건을 2건씩 → 3쪽 (거른 뒤 2건이어도 일찍 멈추지 않음)
  assert.deepEqual(ids(got), ['1', '5']);
  assert.equal(calls[0].searchParams.get('resultType'), 'json');
});

test('합치기: 금융위 것만 새것으로 갈고 온비드·직접 넣은 물건은 남김', () => {
  const fresh = [fscItemToAuction(items[0]), fscItemToAuction(items[0])];
  const m = mergeAuctionItems([{ id: 'mine', source: '직접' }, { id: 'o', source: '온비드' }, { id: 'old', source: SOURCE }], fresh, SOURCE);
  assert.deepEqual(m.map((x) => x.id), ['mine', 'o', 'fsc-2026-0001-000001']);
  assert.deepEqual(mergeAuctionItems([{ id: 'o', source: '온비드' }, { id: 'f', source: SOURCE }], []).map((x) => x.id), ['f']); // 기본은 온비드
});

test('보상공매 금고: 금융위 물건도 싣고 깨진 글자는 정리한다', async () => {
  const { GONGMAE_SOURCES } = await import('../scripts/lib/gongmaeVault.mjs');
  const { cleanItemText } = await import('../scripts/collect/lib/mojibake.mjs');
  assert.ok(GONGMAE_SOURCES.includes('온비드') && GONGMAE_SOURCES.includes('금융위 공매자산'));
  const y = cleanItemText({ sido: '寃쎌긽遺곷룄', org: 'A�', contact: { name: '홍길동', tel: '000-000-0000' }, appraisal: 1 });
  assert.equal(y.sido, '경상북도');
  assert.equal(y.org, '');
  assert.deepEqual(y.contact, { name: '홍길동', tel: '000-000-0000' });
  assert.equal(y.appraisal, 1);
});
