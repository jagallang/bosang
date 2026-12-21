// 시세 지표 계산 (순수 함수). 아파트 시세 지수와 표준지공시지가 지수를 시장 지표 파일 모양으로 만든다.
import { median } from './tradeStats.mjs';

const label = (ym) => `${ym.slice(0, 4)}-${ym.slice(4)}`;
const r1 = (v) => Math.round(v * 10) / 10;

/**
 * 같은 물건끼리 비교하는 가격 지수 { ym: 지수(첫 달 = 100) }.
 * log(㎡당 가격) = 물건(단지·면적) 수준 + 달 수준 으로 보고 번갈아 평균을 내어 달 수준만 꺼낸다(시간 더미 고정효과).
 * 그달에 비싼 단지가 많이 팔렸다고 지수가 오르지 않는다. 한 달에만 팔린 물건은 비교할 짝이 없어 뺀다.
 * rows: [{ unit, ym, price }], months: 오래된 달부터.
 */
export function matchedIndex(rows, months, { iterations = 200, tol = 1e-7 } = {}) {
  const mi = new Map(months.map((m, i) => [m, i]));
  const byUnit = new Map();
  for (const r of rows) {
    if (!mi.has(r.ym) || !(r.price > 0)) continue;
    if (!byUnit.has(r.unit)) byUnit.set(r.unit, []);
    byUnit.get(r.unit).push([mi.get(r.ym), Math.log(r.price)]);
  }
  const units = [...byUnit.values()].filter((xs) => xs.some(([m]) => m !== xs[0][0]));
  const n = new Array(months.length).fill(0);
  for (const xs of units) for (const [m] of xs) n[m]++;
  let t = new Array(months.length).fill(0);
  for (let k = 0; k < iterations; k++) {
    const sum = new Array(months.length).fill(0);
    for (const xs of units) {
      let a = 0;
      for (const [m, p] of xs) a += p - t[m];
      a /= xs.length;
      for (const [m, p] of xs) sum[m] += p - a;
    }
    const next = sum.map((s, i) => (n[i] ? s / n[i] : 0));
    const gap = Math.max(...next.map((v, i) => Math.abs(v - next[0] - (t[i] - t[0]))));
    t = next;
    if (gap < tol) break;
  }
  const index = {};
  if (n[0]) months.forEach((m, i) => { if (n[i]) index[m] = r1(100 * Math.exp(t[i] - t[0])); });
  return { index, used: n.reduce((s, v) => s + v, 0), units: units.length };
}

/**
 * 아파트 거래 → 시세 지수 지표 파일. 해제된 거래와 직거래(가족 간 거래 등 시세와 다른 가격이 섞임)는 뺀다.
 * trades: [{ sgg_cd, umd_nm, jibun, name, area_m2, amount_won, ym, cancelled, dealing }]
 */
export function aptPriceFeed({ trades, months, names, asOf, coverage = null, groups = {}, weekly = null }) {
  const asc = [...months].sort();
  const rows = trades.filter((t) => !t.cancelled && t.dealing !== '직거래' && t.name && t.area_m2 > 0 && t.amount_won > 0 && names[t.sgg_cd])
    .map((t) => ({ sgg: t.sgg_cd, sido: names[t.sgg_cd][0], ym: t.ym, wk: t.deal_date ? weekOf(t.deal_date) : null, price: t.amount_won / t.area_m2, unit: `${t.sgg_cd}|${t.umd_nm}|${t.jibun}|${t.name}|${Math.round(t.area_m2)}` }));
  const points = (xs) => { const { index } = matchedIndex(xs, asc); return asc.filter((m) => index[m] != null).map((m) => ({ x: label(m), y: index[m] })); };
  const sidos = [...new Set(Object.values(names).map(([s]) => s))];
  const regions = Object.fromEntries(sidos.map((s) => [s, points(rows.filter((r) => r.sido === s))]).filter(([, p]) => p.length));
  const last = asc.slice(-3)[0]; // 잠정 2달을 뺀 마지막 달
  const won = (xs) => { const m = median(xs.filter((r) => r.ym === last).map((r) => r.price)); return m ? `${Math.round(m / 1e4).toLocaleString('ko-KR')}만원` : '없음'; };
  return {
    title: '아파트 시세 지수', unit: '', scope: '수도권', additive: false, provisional: true,
    ...(coverage ? { coverage: coverage.all, coverageBy: coverage.by } : {}), asOf, source: '국토교통부 실거래가로 직접 계산(공식 지수 아님)',
    note: `${label(asc[0])} = 100. 같은 단지·같은 면적의 거래끼리 비교해 계산했습니다. 해제된 거래와 직거래는 뺐습니다. 거래가 많은 지역의 움직임이 더 크게 들어갑니다. ${label(last)} 전용 ㎡당 중위가격: 수도권 ${won(rows)}${sidos.map((s) => `, ${s} ${won(rows.filter((r) => r.sido === s))}`).join('')}.`,
    national: points(rows), regions,
    ...(Object.keys(groups).length ? { groups: mapGroups(groups, (codes) => points(rows.filter((r) => codes.includes(r.sgg)))) } : {}),
    ...(weekly ? { weekly: weeklyFeed(rows, { ...weekly, groups, sidos }) } : {}),
  };
}

/** groups: { 묶음 이름: { 선 이름: [시군구 코드] } } → 같은 모양에 선마다 fn(코드들) */
const mapGroups = (groups, fn) => Object.fromEntries(Object.entries(groups).map(([g, lines]) => [g, Object.fromEntries(Object.entries(lines).map(([k, codes]) => [k, fn(codes)]))]));

/** 'YYYY-MM-DD' → 그 주 월요일 'YYYY-MM-DD' */
export function weekOf(date) {
  const d = new Date(`${date.slice(0, 10)}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
}

/** from~to 사이 주(월요일) 목록, 오래된 주부터 */
export function weeksBetween(from, to) {
  const out = [];
  for (let d = new Date(`${weekOf(from)}T00:00:00Z`); d.toISOString().slice(0, 10) <= to; d.setUTCDate(d.getUTCDate() + 7)) out.push(d.toISOString().slice(0, 10));
  return out;
}

/**
 * 주 단위 시세 지수: 계약일이 속한 주끼리 같은 물건 비교(matchedIndex), 그 위에 ma주 이동평균.
 * rows: [{ unit, wk, price }], weeks: 오래된 주부터. 점: { x: 주 월요일, y: 이동평균 지수(첫 주 = 100), n: 그 주 거래 수, low: n < minN, provisional: 마지막 provisionalWeeks주 }
 * 이동평균은 창 안에 값이 절반 이상 있을 때만 낸다.
 */
export function weeklyIndex(rows, weeks, { ma = 4, minN = 30, provisionalWeeks = 4 } = {}) {
  const { index } = matchedIndex(rows.filter((r) => r.wk).map((r) => ({ unit: r.unit, ym: r.wk, price: r.price })), weeks);
  const n = new Map();
  for (const r of rows) if (r.wk) n.set(r.wk, (n.get(r.wk) || 0) + 1);
  const pts = [];
  weeks.forEach((w, i) => {
    const win = weeks.slice(Math.max(0, i - ma + 1), i + 1).map((x) => index[x]).filter(Number.isFinite);
    if (!Number.isFinite(index[w]) || win.length < Math.ceil(ma / 2)) return;
    const k = n.get(w) || 0;
    pts.push({ x: w, y: r1(win.reduce((a, b) => a + b, 0) / win.length), n: k, low: k < minN, provisional: i >= weeks.length - provisionalWeeks });
  });
  return pts;
}

/** 주 단위 지표 묶음: 수도권·시도·묶음(권역)마다 weeklyIndex */
function weeklyFeed(rows, { from, to, ma = 4, minN = 30, provisionalWeeks = 4, groups = {}, sidos = [] }) {
  const weeks = weeksBetween(from, to);
  const opt = { ma, minN, provisionalWeeks };
  const line = (xs) => weeklyIndex(xs, weeks, opt);
  return {
    weeks, ma, minN, provisionalWeeks,
    note: `계약일이 속한 주(월요일 시작)끼리 같은 단지·같은 면적을 비교해 계산하고 ${ma}주 이동평균으로 그렸습니다. 한 주 거래가 ${minN}건 미만이면 점선(표본 적음)입니다. 최근 ${provisionalWeeks}주는 신고 기한(계약 후 30일) 안이라 더 늘어날 수 있습니다.`,
    national: line(rows),
    regions: Object.fromEntries(sidos.map((s) => [s, line(rows.filter((r) => r.sido === s))]).filter(([, p]) => p.length)),
    groups: mapGroups(groups, (codes) => line(rows.filter((r) => codes.includes(r.sgg)))),
  };
}

/**
 * 표준지공시지가 변동률 원본(content/market/pyojunji.json) → 지수 지표. 공시는 1년에 한 번이라 1월에만 바뀌는 계단 모양.
 * 첫 공시 바로 전 12월 = 100. 변동률이 없는 해부터는 그 지역 선을 잇지 않는다. until: 마지막 달 'YYYY-MM'.
 */
export function officialPriceFeed(src, until) {
  const years = [...(src?.years || [])].sort((a, b) => a.year - b.year);
  if (!years.length) return null;
  const first = years[0].year;
  const line = (k) => {
    const pts = [{ x: `${first - 1}-12`, y: 100 }];
    let v = 100;
    for (const [i, y] of years.entries()) {
      if (!Number.isFinite(y.rates[k]) || y.year !== first + i) break;
      v *= 1 + y.rates[k] / 100;
      for (let m = 1; m <= 12; m++) pts.push({ x: `${y.year}-${String(m).padStart(2, '0')}`, y: Math.round(v * 100) / 100 });
    }
    return pts.filter((p) => p.x <= until);
  };
  const keys = [...new Set(years.flatMap((y) => Object.keys(y.rates)))].filter((k) => k !== '전국');
  const gaps = keys.flatMap((k) => years.filter((y) => !Number.isFinite(y.rates[k])).map((y) => `${k} ${y.year}년`));
  return {
    title: '표준지공시지가', unit: '', scope: '전국', additive: false, yearly: true, coverage: '전국 평균', coverageBy: { 수도권: '전국 평균', ...Object.fromEntries(keys.map((k) => [k, `${k} 평균`])) },
    asOf: src.checked, source: src.source,
    note: `${first - 1}년 공시 = 100. 매년 1월 1일 기준으로 한 번 정해지므로 1월에만 바뀝니다. 수도권 평균은 발표되지 않아 전국 평균을 보여 줍니다(서울·경기·인천은 위에서 지역을 고르면 나옵니다).${gaps.length ? ` 확인하지 못해 비워 둔 값: ${gaps.join(', ')}.` : ''}`,
    national: line('전국'), regions: Object.fromEntries(keys.map((k) => [k, line(k)])),
  };
}
