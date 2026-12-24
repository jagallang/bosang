/**
 * 국토교통부 매매 실거래가 (공공데이터포털 1613000/RTMSDataSvc*).
 *   요청: LAWD_CD(법정동코드 앞 5자리), DEAL_YMD(계약년월 6자리), pageNo, numOfRows
 *   응답 금액 dealAmount는 만원 단위, 쉼표 포함("8,000").
 * 기술문서: 토지/아파트/단독다가구/상업업무용/오피스텔 매매 실거래가 기술문서(hwp, LK 제공 2026-12-14).
 * 거래 한 건씩 DB(data/bosang.db)에 넣고, 집계는 DB에서 한다(site/lib/tradeStats.mjs).
 * 공개 화면에는 집계값만 낸다(활용신청 목적: 통계로 가공, 개별 거래 재배포 안 함).
 */
import { createHash } from 'node:crypto';
import { amount } from './onbid.mjs';

/** hasShare: 원본에 지분거래 칸(shareDealingType)이 있는지. 없으면 share를 null(알 수 없음)로 저장한다 */
export const KINDS = {
  land: { title: '토지 매매 거래량', endpoint: 'https://apis.data.go.kr/1613000/RTMSDataSvcLandTrade/getRTMSDataSvcLandTrade', area: 'dealArea', hasShare: true,
    extra: [] },
  apt: { title: '아파트 매매 거래량', endpoint: 'https://apis.data.go.kr/1613000/RTMSDataSvcAptTrade/getRTMSDataSvcAptTrade', area: 'excluUseAr', hasShare: false,
    extra: ['aptNm', 'aptDong', 'floor', 'buildYear', 'rgstDate', 'slerGbn', 'buyerGbn', 'landLeaseholdGbn'] },
  house: { title: '단독·다가구 매매 거래량', endpoint: 'https://apis.data.go.kr/1613000/RTMSDataSvcSHTrade/getRTMSDataSvcSHTrade', area: 'plottageAr', hasShare: false,
    extra: ['houseType', 'totalFloorAr', 'buildYear', 'slerGbn', 'buyerGbn'] },
  // 상업업무용: ㎡당은 건물면적(buildingAr). 집합건물은 대지면적이 비어 온다(기술문서 예제)
  nrg: { title: '상업업무용 매매 거래량', endpoint: 'https://apis.data.go.kr/1613000/RTMSDataSvcNrgTrade/getRTMSDataSvcNrgTrade', area: 'buildingAr', hasShare: true,
    extra: ['buildingType', 'buildingUse', 'floor', 'buildYear', 'plottageAr', 'slerGbn', 'buyerGbn'] },
  offi: { title: '오피스텔 매매 거래량', endpoint: 'https://apis.data.go.kr/1613000/RTMSDataSvcOffiTrade/getRTMSDataSvcOffiTrade', area: 'excluUseAr', hasShare: false,
    extra: ['offiNm', 'floor', 'buildYear', 'slerGbn', 'buyerGbn'] },
};

/**
 * 수도권 법정동 시군구코드(앞 5자리) → [시도, 시군구(시 단위로 묶음)].
 * 구가 있는 시는 구 코드로 받아 시로 합친다(공매 물건의 시군구가 '수원시'처럼 시 단위라서).
 * 구가 새로 생긴 부천·화성·인천은 지난 달 거래도 새 코드로만 나온다. 옛 코드(41190·41590·28110·28140·28260)는 2024-01부터 0건이라 뺐다(2026-12-16 실제 호출).
 */
export const CAPITAL_LAWD = {
  11110: ['서울', '종로구'], 11140: ['서울', '중구'], 11170: ['서울', '용산구'], 11200: ['서울', '성동구'], 11215: ['서울', '광진구'],
  11230: ['서울', '동대문구'], 11260: ['서울', '중랑구'], 11290: ['서울', '성북구'], 11305: ['서울', '강북구'], 11320: ['서울', '도봉구'],
  11350: ['서울', '노원구'], 11380: ['서울', '은평구'], 11410: ['서울', '서대문구'], 11440: ['서울', '마포구'], 11470: ['서울', '양천구'],
  11500: ['서울', '강서구'], 11530: ['서울', '구로구'], 11545: ['서울', '금천구'], 11560: ['서울', '영등포구'], 11590: ['서울', '동작구'],
  11620: ['서울', '관악구'], 11650: ['서울', '서초구'], 11680: ['서울', '강남구'], 11710: ['서울', '송파구'], 11740: ['서울', '강동구'],
  28125: ['인천', '제물포구'], 28155: ['인천', '영종구'], 28177: ['인천', '미추홀구'], 28185: ['인천', '연수구'], 28200: ['인천', '남동구'],
  28237: ['인천', '부평구'], 28245: ['인천', '계양구'], 28275: ['인천', '서해구'], 28290: ['인천', '검단구'], 28710: ['인천', '강화군'], 28720: ['인천', '옹진군'],
  41111: ['경기', '수원시'], 41113: ['경기', '수원시'], 41115: ['경기', '수원시'], 41117: ['경기', '수원시'],
  41131: ['경기', '성남시'], 41133: ['경기', '성남시'], 41135: ['경기', '성남시'], 41150: ['경기', '의정부시'],
  41171: ['경기', '안양시'], 41173: ['경기', '안양시'],
  41192: ['경기', '부천시'], 41194: ['경기', '부천시'], 41196: ['경기', '부천시'],
  41210: ['경기', '광명시'], 41220: ['경기', '평택시'], 41250: ['경기', '동두천시'], 41271: ['경기', '안산시'], 41273: ['경기', '안산시'],
  41281: ['경기', '고양시'], 41285: ['경기', '고양시'], 41287: ['경기', '고양시'], 41290: ['경기', '과천시'], 41310: ['경기', '구리시'],
  41360: ['경기', '남양주시'], 41370: ['경기', '오산시'], 41390: ['경기', '시흥시'], 41410: ['경기', '군포시'], 41430: ['경기', '의왕시'],
  41450: ['경기', '하남시'], 41461: ['경기', '용인시'], 41463: ['경기', '용인시'], 41465: ['경기', '용인시'], 41480: ['경기', '파주시'],
  41500: ['경기', '이천시'], 41550: ['경기', '안성시'], 41570: ['경기', '김포시'],
  41591: ['경기', '화성시'], 41593: ['경기', '화성시'], 41595: ['경기', '화성시'], 41597: ['경기', '화성시'],
  41610: ['경기', '광주시'], 41630: ['경기', '양주시'], 41650: ['경기', '포천시'], 41670: ['경기', '여주시'],
  41800: ['경기', '연천군'], 41820: ['경기', '가평군'], 41830: ['경기', '양평군'],
};

/** 공매 주소에 남아 있는 옛 인천 구 이름 → 새 구 코드(시세 비교용). 중구는 제물포구·영종구로, 서구는 서해구·검단구로 나뉘었다 */
export const OLD_REGION_CODES = { '인천 중구': ['28125', '28155'], '인천 동구': ['28125'], '인천 서구': ['28275', '28290'] };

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

const t = (v) => String(v ?? '').trim();
const pad = (v) => t(v).padStart(2, '0');

/**
 * 응답 item → DB 행. 금액은 만원(쉼표 포함) → 원. 빈 값 공백은 비운다.
 * raw_hash: 응답 칸 전부 + 같은 응답 안에서 몇 번째 같은 거래인지. 같은 달을 다시 받아도 행이 늘지 않고,
 * 내용이 똑같은 거래가 두 건이면 두 건으로 남는다.
 */
export function toRows(items, kind, sggCd, ym) {
  const k = KINDS[kind];
  const seen = new Map();
  return items.map((x) => {
    const fields = Object.keys(x).sort().map((f) => `${f}=${t(x[f])}`).join('&');
    const nth = (seen.get(fields) || 0) + 1;
    seen.set(fields, nth);
    const area = Number(t(x[k.area]).replace(/,/g, ''));
    const extra = Object.fromEntries(k.extra.filter((f) => t(x[f])).map((f) => [f, t(x[f])]));
    return {
      kind, sgg_cd: t(x.sggCd) || sggCd, ym,
      umd_nm: t(x.umdNm), jibun: t(x.jibun), jimok: t(x.jimok), land_use: t(x.landUse),
      deal_date: x.dealYear ? `${t(x.dealYear)}-${pad(x.dealMonth)}-${pad(x.dealDay)}` : '',
      area_m2: area > 0 ? area : null,
      amount_won: (amount(x.dealAmount) || 0) * 10000,
      share: k.hasShare ? (/지분/.test(t(x.shareDealingType)) ? 1 : 0) : null,
      cancelled: t(x.cdealType ?? x.cdealtype) ? 1 : 0, // 상업업무용 명세는 소문자 cdealtype
      dealing: t(x.dealingGbn),
      extra: Object.keys(extra).length ? JSON.stringify(extra) : null,
      raw_hash: createHash('sha1').update(`${kind}|${sggCd}|${ym}|${fields}|${nth}`).digest('hex'),
    };
  });
}

/**
 * 수집 범위: 수도권 시군구 + 물건 PNU 앞 5자리 + 설정의 추가 지역(extraRegions).
 * 금융위 물건은 PNU가 비어 있어 지금은 수도권 + 추가 지역만 잡힌다.
 */
export function regionCodes({ items = [], extra = [], capital = true } = {}) {
  const out = new Set(capital ? Object.keys(CAPITAL_LAWD) : []);
  for (const it of items) { const p = t(it.pnu); if (/^\d{19}$/.test(p)) out.add(p.slice(0, 5)); }
  for (const c of extra) if (/^\d{5}$/.test(t(c))) out.add(t(c));
  return [...out];
}
