import { umdOf } from './landComps.mjs';
// 시장 대시보드 계산 (관리자 전용 /market/). 빌드 때 금고에 넣기 전에 쓰고, 테스트도 이 파일로 한다.
// 공매 물건은 금융위 공매자산(받아 둔 날 하루치 사진)이라 전월 대비 같은 변화량은 아직 없다.

export const SIDO = {
  서울특별시: '서울', 부산광역시: '부산', 대구광역시: '대구', 인천광역시: '인천', 광주광역시: '광주',
  대전광역시: '대전', 울산광역시: '울산', 세종특별자치시: '세종', 경기도: '경기', 강원도: '강원',
  강원특별자치도: '강원', 충청북도: '충북', 충청남도: '충남', 전라북도: '전북', 전북특별자치도: '전북',
  전라남도: '전남', 경상북도: '경북', 경상남도: '경남', 제주특별자치도: '제주', 제주도: '제주',
};
const SHORT = new Set(Object.values(SIDO));
export const CAPITAL = ['서울', '경기', '인천'];

import { classifyZones, zonesOf, permitStatus } from './landAnalysis.mjs';
import { recognitionCheck } from './infoModel.mjs';

/** '경기도' · '경기' → '경기'. 모르면 '' */
export function sidoShort(w) {
  w = String(w || '').trim();
  if (SIDO[w]) return SIDO[w];
  if (SHORT.has(w)) return w;
  return '';
}

/** 물건 → { sido, sigungu } (시도 칸이 비거나 깨졌으면 주소 첫 두 낱말로) */
export function regionOf(it) {
  const words = String(it.address || '').trim().split(/\s+/);
  const fromAddr = sidoShort(words[0]);
  const sido = sidoShort(it.sido) || fromAddr;
  let sigungu = String(it.sigungu || '').trim();
  if (!/[시군구]$/.test(sigungu)) sigungu = fromAddr && /[시군구]$/.test(words[1] || '') ? words[1] : '';
  return { sido: sido || '미상', sigungu: sigungu || '미상' };
}

/** 사업지구가 있는 '시도 시군구' 묶음 → 사업 이름들 (보상 연계 가점에 쓴다) */
export function projectRegions(projects) {
  const out = new Map();
  for (const p of projects || []) {
    const sd = sidoShort(p.region?.sido);
    for (const raw of String(p.region?.sigungu || '').split(/[·,]\s*/)) {
      const sg = raw.trim().split(/\s+/)[0];
      if (!sd || !sg) continue;
      const k = `${sd} ${sg}`;
      if (!out.has(k)) out.set(k, []);
      out.get(k).push(p.name);
    }
  }
  return out;
}

/** 사업지구 필지 PNU → 사업 이름 (필지 일치 가점) */
export function projectParcels(projects) {
  const out = new Map();
  for (const p of projects || []) for (const x of p.parcels || []) if (x.pnu) out.set(String(x.pnu), p);
  return out;
}

export const median = (xs) => {
  const a = xs.filter(Number.isFinite).sort((x, y) => x - y);
  if (!a.length) return null;
  const m = a.length >> 1;
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
};

/** 최저입찰가율: 10~100 사이만 믿는다 (0이나 이상한 값은 없음으로) */
export const ratioOf = (it) => (Number.isFinite(+it.minRatio) && +it.minRatio >= 10 && +it.minRatio <= 100 ? +it.minRatio : null);

const kind = (it) => String(it.landUse || '').split('/').pop().trim() || '미상';
const BAD_KIND = new Set(['미상', '기타', '토지']);
const isTest = (it) => /시험|테스트|test/i.test(`${it.name || ''} ${it.org || ''}`);

/**
 * 점수 가중치 기본값. 바꿀 때는 코드가 아니라 collect.config.json의 market.score에 넣는다.
 * 보상 연계 가점은 LK 결정(2026-12-13): 고시·공고된 공개 정보로 하는 합법 투자라 사업지구 안 물건도 제외하지 않는다.
 */
export const DEFAULT_WEIGHTS = {
  maxRatio: 70,            // 최저입찰가율이 이 값 이하인 물건만 후보
  pricePerPoint: 0.5,      // (100 − 율) × 이 값
  parcelHit: 40,           // 사업지구 필지(PNU) 일치
  sameSigungu: 20,         // 같은 시군구에 사업지구
  kind: { 대: 10, 대지: 10, 공장용지: 8, 잡종지: 8, 창고용지: 5, 주차장: 5, 전: 3, 답: 3, 과수원: 3 },
  thisYear: 5,             // 올해 공고
  lastYear: 3,             // 작년 공고
  manyFails: 20,           // 유찰이 이 횟수 이상이면 경고
  oldNoticeYears: 2,       // 공고가 이 햇수보다 오래되면 경고
  planFacility: 15,        // 도시계획시설 결정이 걸린 땅(시설 사업 때 수용·보상 대상)
  preRecognition: 10,      // 사업인정고시 전에 취득(감면 2년·권리 여지)
  permitZone: 5,           // 토지거래허가구역 안(일반 매수 경쟁이 적음)
};

/** 1억 이상은 '9.1억', 미만은 '3,120만' */
export const wonShort = (n) => (n >= 1e8 ? `${(n / 1e8).toLocaleString('ko-KR', { maximumFractionDigits: 1 })}억` : `${Math.round(n / 1e4).toLocaleString('ko-KR')}만`);

/**
 * 투자 후보 점수(0~100)와 이유·경고.
 * 이유는 점수에 들어간 항목마다 한 문장. 경고(지분·유찰 많음·오래된 공고)는 점수를 깎지 않고 그대로 보여 준다.
 * 후보가 아니면 null (율이 기준보다 높음, 감정가 없음, 시험 물건, 지목 모름).
 */
export function scoreItem(it, { year, projectsHere = [], parcelProject = null, project = null, today = '', weights = {} }) {
  const w = { ...DEFAULT_WEIGHTS, ...weights, kind: { ...DEFAULT_WEIGHTS.kind, ...(weights.kind || {}) } };
  const r = ratioOf(it);
  if (r == null || r > w.maxRatio || !(+it.appraisal > 0) || isTest(it) || BAD_KIND.has(kind(it))) return null;
  const reasons = [], warnings = [];
  let score = 0;
  const add = (pts, text) => { if (pts) { score += pts; reasons.push(`${text} (+${Math.round(pts)})`); } };
  add((100 - r) * w.pricePerPoint, `최저입찰가율 ${r}% — 감정가 ${wonShort(+it.appraisal)}에서 ${wonShort((+it.appraisal * r) / 100)}까지 내려옴`);
  if (parcelProject) add(w.parcelHit, `사업지구 필지 일치: ${parcelProject}`);
  else if (projectsHere.length) add(w.sameSigungu, `같은 시군구에 사업지구 ${projectsHere.length}곳: ${projectsHere.slice(0, 2).join(', ')}${projectsHere.length > 2 ? ' 등' : ''}`);
  add(w.kind[kind(it)] || 0, `지목 ${kind(it)}`);
  const zs = zonesOf(it);
  const fac = zs ? classifyZones(zs).facility : [];
  if (fac.length) add(w.planFacility, `도시계획시설 결정: ${fac.slice(0, 2).join(', ')} — 시설 사업 때 수용·보상 대상`);
  if (project) {
    const when = it.saleDate || it.bidEnd || today;
    const rc = recognitionCheck(project, when);
    if (rc.phase === 'before') add(w.preRecognition, `${project.name} 사업인정 전 취득(${rc.rec.label || '지구 지정 전'})`);
    const ps = permitStatus(project, when);
    if (ps.state === 'in') {
      add(w.permitZone, `토지거래허가구역 안(${ps.zone.name}) — 일반 매수 경쟁이 적음`);
      warnings.push('허가구역: 되팔 때 매수자가 허가를 받아야 함. 공매는 종류별 허가 면제 여부를 공고문으로 확인');
    }
  }
  const y = Number(String(it.noticeDate || '').slice(0, 4));
  if (y >= year) add(w.thisYear, `${y}년 공고`);
  else if (y === year - 1) add(w.lastYear, `${y}년 공고`);
  if (it.share) warnings.push('지분 물건 — 공유자 문제, 보상금도 지분만큼');
  if ((+it.failCount || 0) >= w.manyFails) warnings.push(`유찰 ${it.failCount}회 — 오래 안 팔린 이유(맹지·규제 등) 확인`);
  if (y && year - y > w.oldNoticeYears) warnings.push(`${y}년 공고 — 지금도 진행 중인지 공고문 확인`);
  if (!parcelProject && projectsHere.length) warnings.push('같은 시군구일 뿐, 사업지구 편입 여부는 지형도면으로 확인');
  return { score: Math.min(100, Math.round(score)), reasons, warnings };
}

/**
 * 공매 물건 → 대시보드 자료 (금고에 넣을 작은 요약).
 * rows: 시군구별 집계, cands: 점수 상위 후보(시도별로 거를 수 있게 sido 포함).
 */
export function buildGongmae(items, projects, { today = new Date().toISOString().slice(0, 10), top = 150, weights = {} } = {}) {
  const year = Number(today.slice(0, 4));
  const proj = projectRegions(projects);
  const parcels = projectParcels(projects);
  const maxRatio = weights.maxRatio ?? DEFAULT_WEIGHTS.maxRatio;
  const groups = new Map();
  const cands = [];
  let linked = 0;
  for (const it of items) {
    const { sido, sigungu } = regionOf(it);
    const key = `${sido} ${sigungu}`;
    if (!groups.has(key)) groups.set(key, { sido, sigungu, items: [] });
    groups.get(key).items.push(it);
    const pp = (it.pnu && parcels.get(String(it.pnu))) || null;
    const s = scoreItem(it, { year, projectsHere: proj.get(key) || [], parcelProject: pp?.name || null, project: pp, today, weights });
    if (s) {
      const r = ratioOf(it);
      if (proj.has(key)) linked++;
      cands.push({
        ...s, ratio: r, linked: proj.has(key), sido, sigungu, name: it.name || it.address, umd: umdOf(it.address), kind: kind(it),
        area: it.areaM2 || null, appraisal: it.appraisal, est: Math.round((it.appraisal * r) / 100),
        fail: it.failCount || 0, notice: it.noticeDate || '', status: it.status || '', org: it.org || '',
        contact: [it.contact?.name, it.contact?.tel].filter(Boolean).join(' '),
      });
    }
  }
  const rows = [...groups.values()].map(({ sido, sigungu, items: g }) => {
    const rs = g.map(ratioOf).filter((x) => x != null);
    return {
      sido, sigungu,
      count: g.length,
      low: rs.filter((r) => r <= maxRatio).length,
      ratio: median(rs),
      perM2: median(g.map((x) => (+x.appraisal > 0 && +x.areaM2 > 0 ? x.appraisal / x.areaM2 : NaN))),
      fail: median(g.map((x) => +x.failCount)),
      project: proj.get(`${sido} ${sigungu}`) || [],
    };
  }).sort((a, b) => b.count - a.count);
  cands.sort((a, b) => b.score - a.score || a.ratio - b.ratio);
  const basDt = items.map((x) => x.basDt).filter(Boolean).sort().at(-1) || '';
  return { basDt, total: items.length, linked, scored: cands.length, maxRatio, rows, cands: cands.slice(0, top) };
}

/** 고른 지역(전국 · 수도권 · 시도)만 */
export function inScope(sido, scope) {
  if (!scope || scope === '전국') return true;
  if (scope === '수도권') return CAPITAL.includes(sido);
  return sido === scope;
}

/** 시군구 묶음 → 한 덩어리 지표 (띠 맨 위 숫자) */
export function summarize(rows) {
  const count = rows.reduce((s, r) => s + r.count, 0);
  const low = rows.reduce((s, r) => s + r.low, 0);
  const w = (k) => {
    const xs = rows.filter((r) => Number.isFinite(r[k]));
    const n = xs.reduce((s, r) => s + r.count, 0);
    return n ? xs.reduce((s, r) => s + r[k] * r.count, 0) / n : null;
  };
  return { count, low, lowShare: count ? low / count : null, ratio: w('ratio'), perM2: w('perM2'), withProject: rows.filter((r) => r.project.length).length, areas: rows.length };
}

/** 외부 지표(실거래·공시지가·대출) 칸: 파일이 없으면 연결 전 안내 */
export const FEEDS = [
  { id: 'land', title: '토지 매매 거래량', need: '공공데이터포털 — 국토교통부 토지 매매 실거래가 (승인 후 npm run collect:rtms)' },
  { id: 'apt', title: '아파트 매매 거래량', need: '공공데이터포털 — 국토교통부 아파트 매매 실거래가 (승인 후 npm run collect:rtms)' },
  { id: 'house', title: '단독·다가구 매매 거래량', need: '공공데이터포털 — 국토교통부 단독/다가구 매매 실거래가 (승인 후 npm run collect:rtms)' },
  { id: 'nrg', title: '상업업무용 매매 거래량', need: '공공데이터포털 — 국토교통부 상업업무용 부동산 매매 실거래가 (승인 후 npm run collect:rtms)' },
  { id: 'offi', title: '오피스텔 매매 거래량', need: '공공데이터포털 — 국토교통부 오피스텔 매매 실거래가 (승인 후 npm run collect:rtms)' },
  { id: 'aptprice', title: '아파트 시세 지수', need: '공공데이터포털 — 국토교통부 아파트 매매 실거래가 (npm run collect:rtms)' },
  { id: 'landprice', title: '표준지공시지가', need: '국토교통부 표준지공시지가 변동률 (content/market/pyojunji.json)' },
  { id: 'loan', title: '대출·금리', need: '한국은행 ECOS 인증키 (ecos.bok.or.kr) — 주택담보대출 잔액·금리' },
  { id: 'index', title: '지가지수 (한국부동산원)', need: '한국부동산원 R-ONE 인증키(REB_RONE_KEY) — npm run collect:rone' },
  // 주 단위 자료: 월 그래프에는 넣지 않고 '주 단위' 화면의 회색 비교선으로만 쓴다(카드 #20)
  { id: 'roneweekly', title: '공식 주간 아파트 매매가격지수', need: '한국부동산원 R-ONE 인증키(REB_RONE_KEY) — 주간 아파트 매매가격지수', weekly: true },
];

/** 지표 한 줄 [{x, y}] → 최근값과 직전 대비 변화 */
export function lastChange(points) {
  const p = (points || []).filter((q) => Number.isFinite(q.y));
  if (!p.length) return null;
  const last = p.at(-1), prev = p.at(-2);
  return { x: last.x, value: last.y, diff: prev ? last.y - prev.y : null, pct: prev && prev.y ? ((last.y - prev.y) / Math.abs(prev.y)) * 100 : null };
}

/* ── 시장 지표 큰 그래프 (카드 #17) ─────────────────────────────── */

const CAPITAL_OR_ALL = new Set(['전국', '수도권']);

/** 기준 달(baseX) 값을 100으로 바꾼다 → [{x, y(지수), raw}]. 기준 값이 없거나 0이면 null */
export function indexSeries(points, baseX) {
  const p = (points || []).filter((q) => q && q.x != null);
  const b = p.find((q) => q.x === baseX);
  if (!b || !Number.isFinite(b.y) || b.y === 0) return null;
  return p.map((q) => ({ x: q.x, raw: Number.isFinite(q.y) ? q.y : null, y: Number.isFinite(q.y) ? Math.round((q.y / b.y) * 1000) / 10 : null }));
}

/** 신고 기간 때문에 최근 달 값이 나중에 바뀌는 지표인지 (거래량 '건', 또는 자료에 provisional 표시) */
export const isProvisional = (data) => data?.unit === '건' || data?.provisional === true;

/**
 * 지표 하나를 지역 범위(scope)에 맞는 한 줄로. 규칙은 시장 탭 Feed와 같다:
 * 전국이거나 지표 자체 범위와 같거나(예: 수도권 자료를 수도권으로) 지역 줄이 없으면 national,
 * 아니면 범위 안 지역들을 달마다 더한 합계. 지역 줄은 있는데 고른 지역이 없으면 빈 목록(다른 지역 값을 대신 보여 주지 않는다).
 * 지수처럼 더할 수 없는 지표(additive: false)는 지역을 고르면 그 지역 줄, 아니면 national.
 */
export function feedPoints(data, scope) {
  if (data?.additive === false) return CAPITAL_OR_ALL.has(scope || '전국') || scope === data.scope ? data.national || [] : data.regions?.[scope] || [];
  const regions = Object.entries(data?.regions || {}).filter(([k]) => inScope(k, scope));
  if (!scope || scope === '전국' || scope === data?.scope || !Object.keys(data?.regions || {}).length) return data?.national || [];
  const sum = new Map();
  for (const [, pts] of regions) for (const q of pts || []) if (Number.isFinite(q.y)) sum.set(q.x, (sum.get(q.x) || 0) + q.y);
  return [...sum.entries()].sort((a, b) => String(a[0]).localeCompare(String(b[0]))).map(([x, y]) => ({ x, y }));
}

/** 지표가 실제로 담고 있는 범위 글(카드 #19). 예: '서울 3개 구', '수도권 전체' */
export function feedCoverage(data, scope) {
  const by = data?.coverageBy;
  if (!by) return data?.scope || '';
  return by[scope] || (scope && !['전국', data.scope].includes(scope) ? '' : data.coverage || '');
}

/** 잠정 달을 빼고 확정된 마지막 두 달로 직전 대비. yearly: 1년에 한 번 바뀌는 지표는 값이 바뀐 달끼리 비교 */
export function confirmedChange(points, provisionalMonths = 0, { yearly = false } = {}) {
  let p = (points || []).filter((q) => Number.isFinite(q.y));
  if (yearly) p = p.filter((q, i) => i === 0 || q.y !== p[i - 1].y);
  return lastChange(provisionalMonths > 0 ? p.slice(0, -provisionalMonths) : p);
}

/**
 * 큰 그래프용: { xs, base, series: [{ id, name, unit, colorIndex, points:[{x,y,raw,provisional}], provisional }], off: [{id,name,need}], noBase: [id] }
 * - 연결된 지표만 그린다. 연결 전은 off로(가짜 숫자 없음).
 * - colorIndex = 전체 지표 목록 안의 순서 → 켜고 꺼도 색이 바뀌지 않는다.
 * - base 기본값은 그래프 첫 달. 그 달 값이 없는 지표는 noBase로 빼고 그리지 않는다.
 * - 거래량 지표의 최근 provisional개 달은 provisional: true.
 */
export function combineFeeds(feeds, scope, { base, provisional = 2 } = {}) {
  const all = feeds || [];
  const on = all.map((f, i) => ({ f, i })).filter(({ f }) => f.data && !f.weekly);
  const lines = on.map(({ f, i }) => ({ f, i, pts: feedPoints(f.data, scope) })).filter((l) => l.pts.length);
  const xs = [...new Set(lines.flatMap((l) => l.pts.map((q) => q.x)))].sort((a, b) => String(a).localeCompare(String(b)));
  // 기준 달을 고르지 않았으면 모든 선에 값이 있는 첫 달(자료마다 시작 달이 달라도 선이 빠지지 않게)
  const has = (l, x) => l.pts.some((q) => q.x === x && Number.isFinite(q.y));
  const b = base && xs.includes(base) ? base : xs.find((x) => lines.every((l) => has(l, x))) || xs[0];
  const series = [], noBase = [];
  for (const { f, i, pts } of lines) {
    const idx = indexSeries(pts, b);
    if (!idx) { noBase.push(f.id); continue; }
    const byX = new Map(idx.map((q) => [q.x, q]));
    const n = isProvisional(f.data) ? provisional : 0;
    const tail = new Set(pts.filter((q) => Number.isFinite(q.y)).slice(-n || pts.length).map((q) => q.x));
    series.push({
      id: f.id, name: f.title, coverage: feedCoverage(f.data, scope), unit: f.data.unit || '', colorIndex: i,
      provisional: n > 0,
      points: xs.map((x) => {
        const q = byX.get(x);
        return { x, y: q ? q.y : null, raw: q ? q.raw : null, provisional: n > 0 && tail.has(x) };
      }),
    });
  }
  return { xs, base: b || null, series, noBase, off: all.filter((f) => !f.data).map((f) => ({ id: f.id, name: f.title, need: f.need || '' })) };
}

/**
 * 이름 붙은 선 묶음({ 이름: 점들 }) → combineFeeds series 모양(같은 xs에 맞춤, base = 100).
 * 점의 provisional·n·low는 그대로 둔다. provisional(n달)을 주면 각 선의 마지막 n개 점을 잠정으로 표시한다.
 */
export function namedSeries(lines, xs, { base, provisional = 0, idPrefix = 'g', colors = [] } = {}) {
  return Object.entries(lines || {}).map(([name, pts], k) => {
    const ok = (pts || []).filter((q) => Number.isFinite(q.y));
    const b = ok.find((q) => q.x === base);
    if (!b || !b.y) return null;
    const tail = new Set(provisional ? ok.slice(-provisional).map((q) => q.x) : []);
    const byX = new Map(ok.map((q) => [q.x, q]));
    return {
      id: `${idPrefix}${k}`, name, short: name, color: colors[k], unit: '', provisional: provisional > 0 || ok.some((q) => q.provisional),
      points: xs.map((x) => {
        const q = byX.get(x);
        return q ? { x, y: Math.round((q.y / b.y) * 1000) / 10, raw: q.y, n: q.n, low: !!q.low, provisional: !!q.provisional || tail.has(x) } : { x, y: null, raw: null };
      }),
    };
  }).filter(Boolean);
}

/** 주 단위 아파트 시세 선 고르기: '서울 권역' = 권역 선, 시·도 = 그 지역, 그 밖 = 수도권 */
export function weeklyLines(weekly, scope) {
  if (!weekly) return {};
  if (weekly.groups?.[scope]) return weekly.groups[scope];
  if (weekly.regions?.[scope]) return { [`아파트 시세 (${scope})`]: weekly.regions[scope] };
  return { '아파트 시세 (수도권)': weekly.national || [] };
}
