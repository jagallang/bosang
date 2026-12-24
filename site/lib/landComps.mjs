/**
 * 작업 7 시세 비교 (순수 함수). 토지 실거래 행(rtms_trade, kind land)으로 물건 한 건의 ㎡당 시세를 어림한다.
 *
 * 비교 단계 — 위에서부터 거래가 min(5)건 이상인 첫 단계를 쓴다:
 *   ① 같은 동·리 + 같은 지목 + 같은 용도지역
 *   ② 같은 동·리 + 같은 지목
 *   ③ 같은 시군구 + 같은 지목 + 같은 용도지역
 *   ④ 같은 시군구 + 같은 지목
 * 모든 단계에서 빼는 거래: 해제, 지분(share 1), 면적이 물건의 1/10 미만·10배 초과, 기준일보다 months(24)개월 넘게 오래된 것.
 * 용도지역을 모르면 ①·③을 건너뛰고 '용도지역 미확인'을 남긴다. 면적이 비어 있으면 '면적 미입력'을 남기고 면적 조건 없이 비교한다.
 */
import { median } from './tradeStats.mjs';

export const STAGES = [
  { stage: 1, label: '같은 동·지목·용도지역', near: true, zone: true },
  { stage: 2, label: '같은 동·지목', near: true, zone: false },
  { stage: 3, label: '같은 시군구·지목·용도지역', near: false, zone: true },
  { stage: 4, label: '같은 시군구·지목', near: false, zone: false },
];

/** 정렬 안 된 수 목록의 분위수(선형 보간) */
export function quantile(xs, q) {
  const s = xs.filter(Number.isFinite).sort((a, b) => a - b);
  if (!s.length) return null;
  const i = (s.length - 1) * q, lo = Math.floor(i), hi = Math.ceil(i);
  return s[lo] + (s[hi] - s[lo]) * (i - lo);
}

/** 주소에서 법정동·리 이름(…동, …리, …가)을 뽑는다. 없으면 '' */
export function umdOf(address) {
  const words = String(address || '').split(/\s+/);
  for (let i = words.length - 1; i >= 0; i--) if (/^[가-힣0-9]+(동|리|가)$/.test(words[i])) return words[i];
  return '';
}

const shiftMonths = (ymd, n) => {
  const d = new Date(`${ymd}T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + n);
  return d.toISOString().slice(0, 10);
};

/**
 * item: { sggCodes: ['28710'], umd, jimok, landUse, area(㎡), price(원, 있으면 시세 대비 비율), notes: [] }
 * trades: rtms_trade 행 { sgg_cd, umd_nm, jimok, land_use, deal_date, area_m2, amount_won, share, cancelled }
 */
export function compareLand(item, trades, { asOf, months = 24, min = 5 } = {}) {
  const notes = [...(item.notes || [])];
  const from = shiftMonths(asOf, -months), yearAgo = shiftMonths(asOf, -12);
  const area = +item.area > 0 ? +item.area : null;
  if (!area) notes.push('면적 미입력 — 면적 조건 없이 비교');
  if (!item.landUse) notes.push('용도지역 미확인');
  const codes = new Set(item.sggCodes || []);
  const local = trades.filter((t) => codes.has(t.sgg_cd));
  const ok = local.filter((t) => !t.cancelled && t.share !== 1 && t.area_m2 > 0 && t.amount_won > 0 && t.deal_date >= from && t.deal_date <= asOf
    && (!area || (t.area_m2 >= area / 10 && t.area_m2 <= area * 10)) && t.jimok === item.jimok);
  const stages = STAGES.filter((s) => !s.zone || item.landUse).map((s) => {
    const hit = ok.filter((t) => (!s.near || t.umd_nm === item.umd) && (!s.zone || t.land_use === item.landUse));
    return { stage: s.stage, label: s.label, count: hit.length, hit };
  });
  const pick = stages.find((s) => s.count >= min);
  const base = { stages: stages.map(({ hit, ...s }) => s), notes, hasData: local.length > 0, jimok: item.jimok, umd: item.umd };
  if (!pick) return { ...base, stage: null, label: '', count: 0, median: null, p25: null, p75: null, trend: null, ratio: null };
  const per = (t) => t.amount_won / t.area_m2;
  const all = pick.hit.map(per);
  const recent = median(pick.hit.filter((t) => t.deal_date > yearAgo).map(per));
  const prior = median(pick.hit.filter((t) => t.deal_date <= yearAgo).map(per));
  const med = median(all);
  return {
    ...base, stage: pick.stage, label: pick.label, count: pick.count,
    median: med, p25: quantile(all, 0.25), p75: quantile(all, 0.75),
    trend: recent != null && prior != null ? { recent, prior, pct: (recent / prior - 1) * 100 } : null,
    ratio: +item.price > 0 && area && med ? item.price / (area * med) : null,
  };
}

/** 화면에 쓰는 한 줄 */
export function compsLine(r) {
  if (!r.stage) return r.hasData ? '시세 비교 불가 — 비슷한 거래가 5건 미만' : '시세 비교 불가 — 이 지역 거래 자료 없음';
  const where = `${r.stage <= 2 ? '같은 동' : '같은 시군구'} ${r.jimok}${r.stage % 2 ? ' 같은 용도지역' : ''}`;
  const man = (r.median / 10000).toFixed(1);
  const parts = [`${where} ${r.count}건 중앙값 ㎡당 ${man}만원`];
  if (r.ratio != null) parts.unshift(`시세 대비 ${Math.round(r.ratio * 100)}%`);
  if (r.trend) parts.push(`최근 12개월 ${r.trend.pct >= 0 ? '+' : ''}${Math.round(r.trend.pct)}%`);
  return parts.join(' · ');
}

/** { 코드: [시도, 시군구] } → { '시도 시군구': [코드…] } (구가 여럿인 시는 코드 여러 개) */
export function codesByRegion(names) {
  const out = {};
  for (const [code, [sido, sgg]] of Object.entries(names)) (out[`${sido} ${sgg}`] ||= []).push(String(code));
  return out;
}

/**
 * /market/ 후보 목록에 시세 비교 결과를 붙인 새 목록. 후보: { sido, sigungu, umd, kind(지목), area, est(추정 최저가) }.
 * 공매 물건에는 아직 용도지역이 없어(브이월드 전) ②·④ 단계만 쓴다.
 */
export function attachComps(cands, trades, { index, asOf }) {
  return cands.map((c) => {
    const r = compareLand({ sggCodes: index[`${c.sido} ${c.sigungu}`] || [], umd: c.umd, jimok: c.kind, landUse: c.landUse || '', area: c.area, price: c.est }, trades, { asOf });
    return { ...c, comps: { line: compsLine(r), stage: r.stage, count: r.count, notes: r.notes } };
  });
}
