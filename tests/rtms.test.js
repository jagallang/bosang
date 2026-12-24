// 국토부 실거래가 수집 → SQLite 저장 → 집계. 가짜 응답(tests/fixtures/rtms/land.xml)만 쓰고 네트워크는 부르지 않는다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fetchAllPages, parseResponse } from '../scripts/collect/lib/publicDataApi.mjs';
import { KINDS, CAPITAL_LAWD, monthsBack, toRows, regionCodes } from '../scripts/collect/sources/rtms.mjs';
import Database from 'better-sqlite3';
import { openDb, migrate, insertTrades, logFetch, fetchedMonths, tradesFor, addCalls, callsOn } from '../scripts/lib/db.mjs';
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

test('지분 칸이 없는 종류(아파트·단독·오피스텔)는 share를 null(알 수 없음)로', () => {
  assert.equal(KINDS.land.hasShare, true);
  assert.equal(KINDS.nrg.hasShare, true);
  for (const k of ['apt', 'house', 'offi']) assert.equal(KINDS[k].hasShare, false, k);
  const offi = readFileSync(new URL('./fixtures/rtms/offi.xml', import.meta.url), 'utf8');
  const o = toRows(parseResponse(offi).items, 'offi', '11110', '202407');
  assert.equal(o[0].share, null);
  const land = toRows(parseResponse(xml).items, 'land', '11110', '202407');
  assert.equal(land[0].share, 0);
  assert.equal(land[3].share, 1);
  // 시세 계산에는 포함하고, 집계에서 '지분 여부 미제공' 건수를 따로 센다
  const a = aggregateTrades(o);
  assert.equal(a.count, 1);
  assert.equal(a.perM2, 252000000 / 28.19);
  assert.equal(a.shareUnknown, 1);
  assert.equal(aggregateTrades(land).shareUnknown, 0);
});

test('DB: share NULL을 저장하고, 예전 표(share NOT NULL)는 열 때 고친다', () => {
  const offi = readFileSync(new URL('./fixtures/rtms/offi.xml', import.meta.url), 'utf8');
  const db = openDb(':memory:');
  insertTrades(db, toRows(parseResponse(offi).items, 'offi', '11110', '202407'));
  assert.equal(db.prepare('SELECT share FROM rtms_trade').get().share, null);
  db.close();
  // 예전 표 모양으로 만든 DB
  const old = new Database(':memory:');
  old.exec(`CREATE TABLE rtms_trade (kind TEXT NOT NULL, sgg_cd TEXT NOT NULL, ym TEXT NOT NULL, umd_nm TEXT, jibun TEXT, jimok TEXT, land_use TEXT,
    deal_date TEXT, area_m2 REAL, amount_won INTEGER, share INTEGER NOT NULL DEFAULT 0, cancelled INTEGER NOT NULL DEFAULT 0, dealing TEXT, extra TEXT, raw_hash TEXT NOT NULL UNIQUE);
    INSERT INTO rtms_trade (kind, sgg_cd, ym, share, raw_hash) VALUES ('land', '11110', '202407', 1, 'h1');`);
  migrate(old);
  assert.equal(old.prepare("SELECT \"notnull\" n FROM pragma_table_info('rtms_trade') WHERE name = 'share'").get().n, 0);
  assert.equal(old.prepare('SELECT share FROM rtms_trade').get().share, 1);
  old.close();
});

test('지표 파일: 지분 여부 미제공 종류는 표시가 붙는다', () => {
  const f = toFeed({ title: '오피스텔', agg: { '11110|202611': { count: 2, perM2: 1, shareUnknown: 2 } }, months: ['202611'], names: CAPITAL_LAWD, asOf: '2026-12-14', shareProvided: false });
  assert.equal(f.shareProvided, false);
  assert.match(f.note, /지분 여부 미제공/);
  assert.equal(toFeed({ title: '토지', agg: {}, months: ['202611'], names: CAPITAL_LAWD, asOf: '2026-12-14' }).shareProvided, true);
});

test('호출 계획: 한도를 넘으면 토지 먼저, 나머지는 다음 날', async () => {
  const { planCalls } = await import('../scripts/collect/lib/quota.mjs');
  const months = monthsBack('202611', 36);
  const codes = ['11110', '11140', '11170'];
  const fetched = { land: { '11110': new Set(months.slice(5)) } }; // 종로 토지는 오래된 달을 받아 둠
  const p = planCalls({ kinds: ['land', 'apt', 'offi'], codes, months, fetched, refresh: 2, limit: 100, used: {} });
  assert.deepEqual(p.kinds.land, { needed: 5 + 36 + 36, today: 77, later: 0 });
  assert.deepEqual(p.kinds.apt, { needed: 108, today: 23, later: 85 });
  assert.deepEqual(p.kinds.offi, { needed: 108, today: 0, later: 108 });
  assert.equal(p.today, 100);
  // 오늘 이미 쓴 호출은 빼고 계산
  const q = planCalls({ kinds: ['land'], codes, months, fetched: {}, refresh: 2, limit: 100, used: { total: 90 } });
  assert.deepEqual(q.kinds.land, { needed: 108, today: 10, later: 98 });
  // 한도를 API마다 따로 세는 설정
  const r = planCalls({ kinds: ['land', 'apt'], codes, months, fetched: {}, refresh: 2, limit: 100, used: { land: 30 }, scope: 'perApi' });
  assert.deepEqual([r.kinds.land.today, r.kinds.apt.today], [70, 100]);
  // 한도가 다른 종류만 따로 적는다(토지 API는 하루 1,000번)
  const s = planCalls({ kinds: ['land', 'apt'], codes, months, fetched: {}, refresh: 2, limit: 100, limits: { land: 20 }, used: { land: 5 }, scope: 'perApi' });
  assert.deepEqual([s.kinds.land.today, s.kinds.apt.today], [15, 100]);
});

test('DB: 오늘 쓴 호출 수를 API별로 쌓는다', () => {
  const db = openDb(':memory:');
  addCalls(db, 'land', '2026-12-14', 3);
  addCalls(db, 'land', '2026-12-14', 2);
  addCalls(db, 'apt', '2026-12-14', 1);
  addCalls(db, 'land', '2026-12-13', 9);
  assert.deepEqual(callsOn(db, '2026-12-14'), { land: 5, apt: 1, total: 6 });
  db.close();
});

test('달 교체: 다시 받은 달에 해제 표시가 붙어도 거래가 두 번 세어지지 않고, 0건 응답은 예전 자료를 둔다', async () => {
  const { replaceMonth, fetchedSince } = await import('../scripts/lib/db.mjs');
  const db = openDb(':memory:');
  const items = parseResponse(xml).items;
  assert.equal(replaceMonth(db, 'land', '11110', '202407', toRows(items, 'land', '11110', '202407')), 5);
  const changed = items.map((x, i) => (i ? x : { ...x, cdealType: 'O', cdealDay: '24.08.01' }));
  assert.equal(replaceMonth(db, 'land', '11110', '202407', toRows(changed, 'land', '11110', '202407')), 0);
  const rows = tradesFor(db, 'land', ['11110'], ['202407']);
  assert.equal(rows.length, 5);
  assert.equal(rows.filter((r) => r.cancelled).length, 2);
  assert.equal(replaceMonth(db, 'land', '11110', '202407', []), null);
  assert.equal(tradesFor(db, 'land', ['11110'], ['202407']).length, 5);
  logFetch(db, 'land', '11110', '202407', 5, '2026-12-16T03:00:00.000Z');
  assert.deepEqual([...fetchedSince(db, 'land', '11110', '2026-12-15T15:00:00.000Z')], ['202407']);
  assert.equal(fetchedSince(db, 'land', '11110', '2026-12-16T15:00:00.000Z').size, 0);
  assert.deepEqual(monthsToFetch(['202611', '202610'], new Set(['202611', '202610']), 2, new Set(['202611'])), ['202610']);
  db.close();
});

test('집계 범위: 36개월을 다 받은 곳만, 구가 여럿인 시는 모두 받아야 넣는다', async () => {
  const { completeCodes, coverageText } = await import('../site/lib/tradeStats.mjs');
  const m = ['202611', '202610'], all = new Set(m);
  const got = { 11110: all, 11140: new Set(['202611']), 41131: all, 41133: all, 41135: new Set(), 41210: all };
  const done = completeCodes(Object.keys(got), m, got, CAPITAL_LAWD);
  assert.deepEqual(done, ['11110', '41210']);
  assert.deepEqual(coverageText(done, CAPITAL_LAWD), { all: '서울 1개 구, 경기 1개 시군구', by: { 서울: '서울 1개 구', 경기: '경기 1개 시군구' } });
  assert.equal(coverageText(Object.keys(CAPITAL_LAWD), CAPITAL_LAWD).all, '수도권 전체');
});
