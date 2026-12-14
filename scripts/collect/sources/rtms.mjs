/**
 * 국토교통부 매매 실거래가 (공공데이터포털 1613000/RTMSDataSvc*).
 *   요청: LAWD_CD(법정동코드 앞 5자리), DEAL_YMD(계약년월 6자리), pageNo, numOfRows
 *   응답 금액 dealAmount는 만원 단위, 쉼표 포함("8,000").
 * 기술문서: 토지/아파트/단독다가구 매매 실거래가 기술문서(hwp, LK 제공 2026-12-14).
 * 개별 거래는 저장하지 않고 시군구·월 단위로만 모은다(활용신청 목적: 통계로만 가공).
 */
import { amount } from './onbid.mjs';

export const KINDS = {
  land: { title: '토지 매매 거래량', endpoint: 'https://apis.data.go.kr/1613000/RTMSDataSvcLandTrade/getRTMSDataSvcLandTrade', area: 'dealArea' },
  apt: { title: '아파트 매매 거래량', endpoint: 'https://apis.data.go.kr/1613000/RTMSDataSvcAptTrade/getRTMSDataSvcAptTrade', area: 'excluUseAr' },
  house: { title: '단독·다가구 매매 거래량', endpoint: 'https://apis.data.go.kr/1613000/RTMSDataSvcSHTrade/getRTMSDataSvcSHTrade', area: 'plottageAr' },
};

/**
 * 수도권 법정동 시군구코드(앞 5자리) → [시도, 시군구(시 단위로 묶음)].
 * 구가 있는 시는 구 코드로 받아 시로 합친다(공매 물건의 시군구가 '수원시'처럼 시 단위라서).
 * 부천(2024 일반구 부활)·화성(일반구 신설)은 옛 코드와 새 코드를 함께 넣었다 — 0건 코드는 수집 때 알려 준다(추정 코드 확인용).
 */
export const CAPITAL_LAWD = {
  11110: ['서울', '종로구'], 11140: ['서울', '중구'], 11170: ['서울', '용산구'], 11200: ['서울', '성동구'], 11215: ['서울', '광진구'],
  11230: ['서울', '동대문구'], 11260: ['서울', '중랑구'], 11290: ['서울', '성북구'], 11305: ['서울', '강북구'], 11320: ['서울', '도봉구'],
  11350: ['서울', '노원구'], 11380: ['서울', '은평구'], 11410: ['서울', '서대문구'], 11440: ['서울', '마포구'], 11470: ['서울', '양천구'],
  11500: ['서울', '강서구'], 11530: ['서울', '구로구'], 11545: ['서울', '금천구'], 11560: ['서울', '영등포구'], 11590: ['서울', '동작구'],
  11620: ['서울', '관악구'], 11650: ['서울', '서초구'], 11680: ['서울', '강남구'], 11710: ['서울', '송파구'], 11740: ['서울', '강동구'],
  28110: ['인천', '중구'], 28140: ['인천', '동구'], 28177: ['인천', '미추홀구'], 28185: ['인천', '연수구'], 28200: ['인천', '남동구'],
  28237: ['인천', '부평구'], 28245: ['인천', '계양구'], 28260: ['인천', '서구'], 28710: ['인천', '강화군'], 28720: ['인천', '옹진군'],
  41111: ['경기', '수원시'], 41113: ['경기', '수원시'], 41115: ['경기', '수원시'], 41117: ['경기', '수원시'],
  41131: ['경기', '성남시'], 41133: ['경기', '성남시'], 41135: ['경기', '성남시'], 41150: ['경기', '의정부시'],
  41171: ['경기', '안양시'], 41173: ['경기', '안양시'],
  41190: ['경기', '부천시'], 41192: ['경기', '부천시'], 41194: ['경기', '부천시'], 41196: ['경기', '부천시'],
  41210: ['경기', '광명시'], 41220: ['경기', '평택시'], 41250: ['경기', '동두천시'], 41271: ['경기', '안산시'], 41273: ['경기', '안산시'],
  41281: ['경기', '고양시'], 41285: ['경기', '고양시'], 41287: ['경기', '고양시'], 41290: ['경기', '과천시'], 41310: ['경기', '구리시'],
  41360: ['경기', '남양주시'], 41370: ['경기', '오산시'], 41390: ['경기', '시흥시'], 41410: ['경기', '군포시'], 41430: ['경기', '의왕시'],
  41450: ['경기', '하남시'], 41461: ['경기', '용인시'], 41463: ['경기', '용인시'], 41465: ['경기', '용인시'], 41480: ['경기', '파주시'],
  41500: ['경기', '이천시'], 41550: ['경기', '안성시'], 41570: ['경기', '김포시'], 41590: ['경기', '화성시'],
  41591: ['경기', '화성시'], 41593: ['경기', '화성시'], 41595: ['경기', '화성시'], 41597: ['경기', '화성시'],
  41610: ['경기', '광주시'], 41630: ['경기', '양주시'], 41650: ['경기', '포천시'], 41670: ['경기', '여주시'],
  41800: ['경기', '연천군'], 41820: ['경기', '가평군'], 41830: ['경기', '양평군'],
};

/** '202611' 기준으로 거꾸로 n개월 ['202611','202610',...] */
export function monthsBack(ym, n) {
  let y = Number(ym.slice(0, 4)), m = Number(ym.slice(4, 6));
  const out = [];
  for (let i = 0; i < n; i++) {
    out.push(`${y}${String(m).padStart(2, '0')}`);
    if (--m === 0) { m = 12; y--; }
  }
  return out;
}

const median = (xs) => {
  const a = xs.filter(Number.isFinite).sort((p, q) => p - q);
  if (!a.length) return null;
  const k = a.length >> 1;
  return a.length % 2 ? a[k] : (a[k - 1] + a[k]) / 2;
};

/**
 * 한 시군구·한 달 거래 → { count, amount(원), perM2(원/㎡ 중앙값) }.
 * 해제된 거래(cdealType 'O')는 뺀다. 지분 거래는 건수에는 넣고 ㎡당 가격에서는 뺀다.
 */
export function aggregate(items, kind) {
  const live = items.filter((x) => String(x.cdealType || '').trim().toUpperCase() !== 'O');
  const areaKey = KINDS[kind].area;
  const won = (x) => (amount(x.dealAmount) || 0) * 10000;
  const per = live
    .filter((x) => !/지분/.test(String(x.shareDealingType || '')))
    .map((x) => { const a = Number(String(x[areaKey] || '').replace(/,/g, '')); return a > 0 ? won(x) / a : NaN; });
  return { count: live.length, amount: live.reduce((s, x) => s + won(x), 0), perM2: median(per) };
}

/** 캐시 { 'lawd|ym': agg } → 대시보드 지표 파일 (tools/market/data/<kind>.json) */
export function toFeed(kind, cache, { months, asOf }) {
  const asc = [...months].sort();
  const label = (ym) => `${ym.slice(0, 4)}-${ym.slice(4)}`;
  const bySido = {}, bySgg = {};
  for (const [code, [sido, sgg]] of Object.entries(CAPITAL_LAWD)) {
    for (const ym of asc) {
      const a = cache[`${code}|${ym}`];
      if (!a) continue;
      ((bySido[sido] ||= {})[ym] ||= { count: 0 }).count += a.count;
      const k = `${sido} ${sgg}`;
      const s = ((bySgg[k] ||= {})[ym] ||= { count: 0, per: [] });
      s.count += a.count;
      if (Number.isFinite(a.perM2)) s.per.push(a.perM2);
    }
  }
  const series = (obj) => asc.filter((ym) => obj[ym]).map((ym) => ({ x: label(ym), y: obj[ym].count }));
  const regions = Object.fromEntries(Object.entries(bySido).map(([k, v]) => [k, series(v)]));
  const national = asc.map((ym) => ({ x: label(ym), y: Object.values(bySido).reduce((s, v) => s + (v[ym]?.count || 0), 0) })).filter((p) => p.y > 0);
  const last = asc.at(-1), prev = asc.at(-2), yearAgo = monthsBack(last, 13).at(-1);
  const sigungu = Object.fromEntries(Object.entries(bySgg).map(([k, v]) => [k, {
    month: label(last), count: v[last]?.count ?? 0, prev: v[prev]?.count ?? null, yearAgo: v[yearAgo]?.count ?? null,
    perM2: median(v[last]?.per || []),
  }]));
  return {
    title: KINDS[kind].title, unit: '건', scope: '수도권', asOf, source: '국토교통부 실거래가(공공데이터포털)',
    note: '최근 1~2개월은 신고 기한(계약 후 30일) 안이라 건수가 더 늘어납니다.',
    national, regions, sigungu,
  };
}
