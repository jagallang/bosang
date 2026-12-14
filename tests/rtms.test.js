// 국토부 실거래가 수집 → SQLite 저장 → 집계. 가짜 응답(tests/fixtures/rtms/land.xml)만 쓰고 네트워크는 부르지 않는다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fetchAllPages, parseResponse } from '../scripts/collect/lib/publicDataApi.mjs';
import { KINDS, CAPITAL_LAWD, monthsBack, toRows, regionCodes } from '../scripts/collect/sources/rtms.mjs';
import { openDb, insertTrades, logFetch, fetchedMonths, tradesFor } from '../scripts/lib/db.mjs';
import { monthsToFetch, aggregateTrades, toFeed } from '../site/lib/tradeStats.mjs';

const xml = readFileSync(new URL('./fixtures/rtms/land.xml', import.meta.url), 'utf8');

test('실거래: 쪽을 넘겨 모두 받는다 (가짜 응답)', async () => {
  const one = xml.replace('<totalCount>5</totalCount>', '<totalCount>10</totalCount>');
  const urls = [];
  const fetchImpl = async (u) => { urls.push(u); return { ok: true, status: 200, text: async () => one }; };
  const items = await fetchAllPages({ endpoint: KINDS.land.endpoint, params: { LAWD_CD: '11110', DEAL_YMD: '202407' }, serviceKey: 'fake-key', rows: 5, fetchImpl });
  assert.equal(items.length, 10);
  assert.equal(urls.length, 2);
  assert.match(urls[0], /LAWD_CD=11110/);
  assert.match(urls[0], /DEAL_YMD=202407/);
});

test('실거래 행 변환: 쉼표 금액→원, 지분·해제 표시, 같은 거래 두 건도 각각', () => {
  const rows = toRows(parseResponse(xml).items, 'land', '11110', '202407');
  assert.equal(rows.length, 5);
  assert.deepEqual(
    { sgg: rows[0].sgg_cd, umd: rows[0].umd_nm, jimok: rows[0].jimok, date: rows[0].deal_date, area: rows[0].area_m2, won: rows[0].amount_won, share: rows[0].share, cancelled: rows[0].cancelled },
    { sgg: '11110', umd: '부암동', jimok: '도로', date: '2024-07-26', area: 116, won: 80000000, share: 0, cancelled: 0 },
  );
  assert.equal(rows[3].share, 1);
  assert.equal(rows[4].cancelled, 1);
  assert.notEqual(rows[1].raw_hash, rows[2].raw_hash); // 내용이 같아도 두 번째 거래는 따로 센다
});

test('DB: 같은 응답을 두 번 넣어도 행이 늘지 않고, 받은 달을 기록한다', () => {
  const db = openDb(':memory:');
  const rows = toRows(parseResponse(xml).items, 'land', '11110', '202407');
  assert.equal(insertTrades(db, rows), 5);
  assert.equal(insertTrades(db, rows), 0);
  logFetch(db, 'land', '11110', '202407', rows.length);
  assert.deepEqual([...fetchedMonths(db, 'land', '11110')], ['202407']);
  assert.equal(tradesFor(db, 'land', ['11110'], ['202407']).length, 5);
  db.close();
});

test('받을 달: 받은 달은 건너뛰고 최근 2개월은 다시 받는다', () => {
  const months = monthsBack('202611', 4); // 202611, 202610, 202609, 202608
  assert.deepEqual(monthsToFetch(months, new Set(['202611', '202610', '202609']), 2), ['202611', '202610', '202608']);
  assert.equal(monthsBack('202611', 36).length, 36);
  assert.equal(monthsBack('202602', 3).at(-1), '202512');
});

test('집계: 해제는 빼고, 지분은 건수만, ㎡당은 중앙값', () => {
  const rows = toRows(parseResponse(xml).items, 'land', '11110', '202407');
  const a = aggregateTrades(rows);
  assert.equal(a.count, 4);
  // ㎡당: 8000만/116, 3억/200, 3억/200 → 중앙값 150만 원
  assert.equal(a.perM2, 1500000);
});

test('지표 파일: 구는 시로 합치고 1년 전과 비교한다', () => {
  assert.deepEqual(CAPITAL_LAWD['41111'], ['경기', '수원시']);
  const agg = {
    '41111|202611': { count: 3, perM2: 100 }, '41113|202611': { count: 2, perM2: 300 },
    '41111|202610': { count: 4, perM2: 100 }, '41111|202511': { count: 10, perM2: 50 },
    '11110|202611': { count: 7, perM2: 900 }, '28710|202611': { count: 1, perM2: 10 },
  };
  const f = toFeed({ title: '토지', agg, months: monthsBack('202611', 13), names: CAPITAL_LAWD, asOf: '2026-12-14' });
  assert.equal(f.sigungu['경기 수원시'].count, 5);
  assert.equal(f.sigungu['경기 수원시'].prev, 4);
  assert.equal(f.sigungu['경기 수원시'].yearAgo, 10);
  assert.equal(f.sigungu['경기 수원시'].perM2, 200);
  assert.deepEqual(f.national.at(-1), { x: '2026-11', y: 13 });
  assert.deepEqual(f.regions['서울'], [{ x: '2026-11', y: 7 }]);
});

test('수집 범위: 수도권 + 물건 PNU 앞 5자리 + 설정의 추가 지역', () => {
  const codes = regionCodes({ items: [{ pnu: '4783025021100010000' }, { pnu: '' }, { pnu: '41111' }], extra: ['46910'] });
  assert.ok(codes.includes('11110') && codes.includes('28710'));
  assert.ok(codes.includes('47830') && codes.includes('46910'));
  assert.equal(codes.filter((c) => c === '41111').length, 1);
});

test('상업업무용: 건물면적으로 ㎡당, 명세의 소문자 cdealtype도 해제로 읽는다', () => {
  const nrg = readFileSync(new URL('./fixtures/rtms/nrg.xml', import.meta.url), 'utf8');
  assert.match(KINDS.nrg.endpoint, /RTMSDataSvcNrgTrade\/getRTMSDataSvcNrgTrade$/);
  const rows = toRows(parseResponse(nrg).items, 'nrg', '11110', '202407');
  assert.equal(rows.length, 2);
  assert.equal(rows[0].area_m2, 60.38);
  assert.equal(rows[0].amount_won, 400000000);
  assert.deepEqual(JSON.parse(rows[0].extra), { buildingType: '집합', buildingUse: '제2종근린생활', buildYear: '2007', slerGbn: '개인', buyerGbn: '개인' });
  assert.equal(rows[0].cancelled, 0);
  assert.equal(rows[1].cancelled, 1);
  assert.equal(aggregateTrades(rows).count, 1);
});

test('오피스텔: 전용면적으로 ㎡당, 단지명·층은 extra에', () => {
  const offi = readFileSync(new URL('./fixtures/rtms/offi.xml', import.meta.url), 'utf8');
  assert.match(KINDS.offi.endpoint, /RTMSDataSvcOffiTrade\/getRTMSDataSvcOffiTrade$/);
  const rows = toRows(parseResponse(offi).items, 'offi', '11110', '202407');
  assert.equal(rows.length, 1);
  assert.equal(rows[0].umd_nm, '내수동');
  assert.equal(rows[0].area_m2, 28.19);
  assert.equal(rows[0].amount_won, 252000000);
  assert.deepEqual(JSON.parse(rows[0].extra), { offiNm: '용비어천가', floor: '9', buildYear: '2004', slerGbn: '개인', buyerGbn: '개인' });
  assert.equal(aggregateTrades(rows).perM2, 252000000 / 28.19);
});
