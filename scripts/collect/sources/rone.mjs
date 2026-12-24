/**
 * 한국부동산원 R-ONE 부동산통계 Open API (카드 #20).
 * - 키는 환경변수 REB_RONE_KEY(.env.local). 저장소·로그에 쓰지 않는다. 브라우저로 보내지 않는다(API가 CORS를 지원하지 않음).
 * - 받기 + 원본 → 우리 지표 모양 변환까지. 판단은 하지 않는다.
 * - 키 없이 부르면 sample 모드(첫 5건)로 오므로 받은 건수를 확인한다.
 */
export const RONE_BASE = 'https://www.reb.or.kr/r-one/openapi/SttsApiTblData.do';

/** 요청 주소 (key는 부르는 쪽이 환경변수에서 넣는다) */
export function roneUrl({ key, statblId, cycle, clsId, wrttime, pIndex = 1, pSize = 1000 }) {
  const q = new URLSearchParams({ KEY: key, Type: 'json', pIndex: String(pIndex), pSize: String(pSize), STATBL_ID: statblId, DTACYCLE_CD: cycle });
  if (clsId != null) q.set('CLS_ID', String(clsId));
  if (wrttime) q.set('WRTTIME_IDTFR_ID', wrttime);
  return `${RONE_BASE}?${q}`;
}

/** 응답 → { total, rows }. 자료 없음(INFO-200)은 빈 목록, 그 밖의 오류는 던진다 */
export function parseRone(json) {
  const r = json?.RESULT;
  if (r) {
    if (r.CODE === 'INFO-200') return { total: 0, rows: [] };
    const e = new Error(`R-ONE ${r.CODE}: ${r.MESSAGE}`);
    e.code = r.CODE;
    throw e;
  }
  const body = json?.SttsApiTblData;
  if (!Array.isArray(body)) throw new Error('R-ONE 응답 모양이 다릅니다');
  const head = body[0]?.head || [];
  const res = head.find((h) => h.RESULT)?.RESULT;
  if (res && res.CODE !== 'INFO-000') { const e = new Error(`R-ONE ${res.CODE}: ${res.MESSAGE}`); e.code = res.CODE; throw e; }
  return { total: Number(head.find((h) => h.list_total_count != null)?.list_total_count ?? 0), rows: body[1]?.row || [] };
}

/** 표 하나 · 지역 하나를 쪽마다 받는다 */
export async function fetchRoneSeries({ key, statblId, cycle, clsId, pSize = 1000, delayMs = 500, fetchImpl = fetch, maxPages = 20 }) {
  const out = [];
  for (let p = 1; p <= maxPages; p++) {
    const res = await fetchImpl(roneUrl({ key, statblId, cycle, clsId, pIndex: p, pSize }));
    const { total, rows } = parseRone(await res.json());
    out.push(...rows);
    if (p === 1 && total > 5 && rows.length <= 5) throw new Error('R-ONE sample 모드(5건)로 왔습니다 — 키가 적용되지 않음');
    if (out.length >= total || rows.length < pSize) break;
    await new Promise((r) => setTimeout(r, delayMs));
  }
  return out;
}

/**
 * 주간 지수 행 → 지표 파일. regions: { 이름: CLS_ID }, 첫 이름이 national. 점 x = 그 주 월요일(WRTTIME_DESC).
 * from: 이 날짜('YYYY-MM-DD') 이후만.
 */
export function roneWeeklyFeed(rows, { regions, from = '', asOf, title, source = '한국부동산원 주간아파트동향' }) {
  const names = Object.entries(regions);
  const line = (id) => rows.filter((r) => r.CLS_ID === id && r.WRTTIME_DESC >= from && Number.isFinite(r.DTA_VAL))
    .sort((a, b) => a.WRTTIME_DESC.localeCompare(b.WRTTIME_DESC))
    .map((r) => ({ x: r.WRTTIME_DESC, y: Math.round(r.DTA_VAL * 100) / 100 }));
  const [first, ...rest] = names;
  const last = line(first[1]).at(-1)?.x;
  return {
    title, unit: '', scope: first[0], additive: false, weekly: true, asOf, source,
    note: `${source} 매매가격지수(공식). 매주 월요일 기준으로 발표됩니다. 마지막 주 ${last || '없음'}.`,
    national: line(first[1]),
    regions: Object.fromEntries(rest.map(([k, id]) => [k, line(id)]).filter(([, p]) => p.length)),
  };
}

/**
 * 월간 지수 행(예: 지역별 지가지수) → 지표 파일. regions 첫 이름이 national. 점 x = 'YYYY-MM'(WRTTIME_IDTFR_ID 'YYYYMM'에서).
 * from: 이 달('YYYY-MM') 이후만.
 */
export function roneMonthlyFeed(rows, { regions, from = '', asOf, title, source = '한국부동산원 지가동향' }) {
  const ym = (id) => `${String(id).slice(0, 4)}-${String(id).slice(4, 6)}`;
  const line = (id) => rows.filter((r) => r.CLS_ID === id && Number.isFinite(r.DTA_VAL) && ym(r.WRTTIME_IDTFR_ID) >= from)
    .sort((a, b) => String(a.WRTTIME_IDTFR_ID).localeCompare(String(b.WRTTIME_IDTFR_ID)))
    .map((r) => ({ x: ym(r.WRTTIME_IDTFR_ID), y: Math.round(r.DTA_VAL * 1000) / 1000 }));
  const [first, ...rest] = Object.entries(regions);
  const nat = line(first[1]);
  return {
    title, unit: '', scope: first[0], additive: false, asOf, source,
    coverage: `${first[0]} 평균`, coverageBy: Object.fromEntries(Object.keys(regions).map((k) => [k, `${k} 평균`])),
    note: `${source} ${title}(공식). 매달 발표되며 마지막 달은 ${nat.at(-1)?.x || '없음'}입니다. 실거래가 아니라 표본 필지의 감정 가격으로 만든 지수입니다.`,
    national: nat,
    regions: Object.fromEntries(rest.map(([k, id]) => [k, line(id)]).filter(([, p]) => p.length)),
  };
}
