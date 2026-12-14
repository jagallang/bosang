// 실거래가 집계 (순수 함수). 수집기가 DB에서 읽은 거래 행으로 계산하고, 결과 JSON만 사이트 빌드가 쓴다.

export const median = (xs) => {
  const a = xs.filter(Number.isFinite).sort((p, q) => p - q);
  if (!a.length) return null;
  const k = a.length >> 1;
  return a.length % 2 ? a[k] : (a[k - 1] + a[k]) / 2;
};

/**
 * 받을 달 고르기: 받은 적 없는 달 + 최근 refresh개월(신고 기한 30일이라 늦게 들어오는 거래).
 * months는 최근 달부터 거꾸로 (monthsBack 결과).
 */
export function monthsToFetch(months, fetched, refresh = 2) {
  const recent = new Set(months.slice(0, refresh));
  return months.filter((ym) => recent.has(ym) || !fetched.has(ym));
}

/**
 * 거래 행 → { count, amount, perM2, shareUnknown }.
 * 해제된 거래는 빼고, 지분 거래(share 1)는 건수에는 넣되 ㎡당 가격에서는 뺀다.
 * share가 null(원본에 지분 칸 없음)인 거래는 ㎡당 가격에 넣고, shareUnknown으로 따로 센다.
 */
export function aggregateTrades(rows) {
  const live = rows.filter((r) => !r.cancelled);
  const per = live.filter((r) => r.share !== 1 && r.area_m2 > 0).map((r) => r.amount_won / r.area_m2);
  return {
    count: live.length, amount: live.reduce((s, r) => s + (r.amount_won || 0), 0), perM2: median(per),
    shareUnknown: live.filter((r) => r.share == null).length,
  };
}

/**
 * 시군구코드·월 집계 { 'code|ym': {count, perM2} } → 대시보드 지표 파일.
 * names: 코드 → [시도, 시군구(시 단위)]. 이름이 없는 코드(추가 지역)는 시도별 합계에서 빼고 시군구 칸에만 코드로 남긴다.
 */
export function toFeed({ title, agg, months, names, asOf, scope = '수도권', source = '국토교통부 실거래가(공공데이터포털)', shareProvided = true }) {
  const asc = [...months].sort();
  const label = (ym) => `${ym.slice(0, 4)}-${ym.slice(4)}`;
  const bySido = {}, bySgg = {};
  const codes = [...new Set(Object.keys(agg).map((k) => k.split('|')[0]))];
  for (const code of codes) {
    const [sido, sgg] = names[code] || ['', code];
    for (const ym of asc) {
      const a = agg[`${code}|${ym}`];
      if (!a) continue;
      if (sido) ((bySido[sido] ||= {})[ym] ||= { count: 0 }).count += a.count;
      const k = sido ? `${sido} ${sgg}` : sgg;
      const s = ((bySgg[k] ||= {})[ym] ||= { count: 0, per: [] });
      s.count += a.count;
      if (Number.isFinite(a.perM2)) s.per.push(a.perM2);
    }
  }
  const series = (obj) => asc.filter((ym) => obj[ym]).map((ym) => ({ x: label(ym), y: obj[ym].count }));
  const regions = Object.fromEntries(Object.entries(bySido).map(([k, v]) => [k, series(v)]));
  const national = asc.map((ym) => ({ x: label(ym), y: Object.values(bySido).reduce((s, v) => s + (v[ym]?.count || 0), 0) })).filter((p) => p.y > 0);
  const last = asc.at(-1), prev = asc.at(-2), yearAgo = asc.length >= 13 ? asc.at(-13) : null;
  const sigungu = Object.fromEntries(Object.entries(bySgg).map(([k, v]) => [k, {
    month: label(last), count: v[last]?.count ?? 0, prev: v[prev]?.count ?? null, yearAgo: yearAgo ? v[yearAgo]?.count ?? null : null,
    perM2: median(v[last]?.per || []), // 구가 여럿인 시는 구별 중앙값의 중앙값(근삿값)
  }]));
  return {
    title, unit: '건', scope, asOf, source, shareProvided,
    note: `최근 1~2개월은 신고 기한(계약 후 30일) 안이라 건수가 더 늘어납니다.${shareProvided ? '' : ' 지분 여부 미제공 자료라 지분 거래도 ㎡당 가격에 섞여 있을 수 있습니다.'}`,
    national, regions, sigungu,
  };
}
