/**
 * 보상공매 화면용 순수 함수: 온비드 통계 CSV 읽기, 차트용 시리즈, 기관별 물건 집계.
 * 사이트(/gongmae/)와 빌드 스크립트·테스트가 함께 쓴다.
 */

/** 따옴표 없는 단순 CSV (content/onbid/*.csv) → 객체 배열. 숫자처럼 생긴 칸은 숫자로 */
export function parseSimpleCsv(text) {
  const lines = String(text).replace(/^﻿/, '').split(/\r?\n/).filter((l) => l.trim());
  const head = lines[0].split(',');
  return lines.slice(1).map((l) => {
    const cells = l.split(',');
    return Object.fromEntries(head.map((h, i) => {
      const v = (cells[i] ?? '').trim();
      return [h, /^-?\d+(\.\d+)?$/.test(v) && h !== '연도' && h !== '연월' ? Number(v) : v];
    }));
  });
}

export const METRICS = {
  낙찰가율_감정가대비: { label: '감정가 대비 낙찰가율', fmt: (v) => `${v.toFixed(1)}%` },
  낙찰가율_최저가대비: { label: '최저입찰가 대비 낙찰가율', fmt: (v) => `${v.toFixed(1)}%` },
  경쟁률: { label: '경쟁률', fmt: (v) => `${v.toFixed(2)}:1` },
  입찰참가자수: { label: '입찰참가자 수', fmt: (v) => `${Math.round(v).toLocaleString('ko-KR')}명` },
};

export const LAND_KINDS = ['토지', '임야', '전', '답', '대지', '기타토지'];

/** 연도 목록 (오름차순) */
export const yearsOf = (rows) => [...new Set(rows.map((r) => String(r['연도'])))].sort();

/** key 열 값별 시리즈: [{ name, points: [{x: 연도, y}] }] */
export function seriesBy(rows, keyCol, names, metric) {
  const years = yearsOf(rows);
  return names.map((name) => ({
    name,
    points: years.map((y) => {
      const r = rows.find((x) => String(x['연도']) === y && x[keyCol] === name);
      return { x: y, y: r && Number.isFinite(+r[metric]) ? +r[metric] : null };
    }),
  }));
}

/** 한 해의 시·도별 값 (묶음 지역 '인천/경기' 등과 '전체'는 뺀다), 큰 순 */
export function regionBars(rows, year, metric) {
  const all = rows.filter((r) => String(r['연도']) === String(year));
  const nation = all.find((r) => r['지역'] === '전체');
  const bars = all.filter((r) => r['지역'] !== '전체' && !String(r['지역']).includes('/'))
    .map((r) => ({ name: r['지역'] === '세종특별자치시' ? '세종' : r['지역'], value: +r[metric] }))
    .filter((b) => Number.isFinite(b.value)).sort((a, b) => b.value - a.value);
  return { bars, nation: nation ? +nation[metric] : null };
}

/** 월별 → 연도별 합계 */
export function participantsByYear(monthly) {
  const m = new Map();
  for (const r of monthly) {
    const y = String(r['연월']).slice(0, 4);
    const o = m.get(y) || { 연도: y, 캠코물건: 0, 이용기관물건: 0, 합계: 0 };
    o.캠코물건 += +r['캠코물건'] || 0; o.이용기관물건 += +r['이용기관물건'] || 0; o.합계 += +r['합계'] || 0;
    m.set(y, o);
  }
  return [...m.values()].sort((a, b) => a.연도.localeCompare(b.연도));
}

/** 머리 숫자: 최근 해 토지 낙찰가율, 전년 대비, 경기, 입찰참가자 */
export function headline(stats) {
  const years = yearsOf(stats.use);
  const last = years.at(-1), prev = years.at(-2);
  const land = (y) => stats.use.find((r) => String(r['연도']) === y && r['용도'] === '토지') || {};
  const gg = stats.region.find((r) => String(r['연도']) === last && r['지역'] === '경기') || {};
  const py = participantsByYear(stats.monthly);
  const pLast = py.find((r) => r.연도 === last), pPrev = py.find((r) => r.연도 === prev);
  return {
    year: last,
    land: land(last)['낙찰가율_감정가대비'],
    landMin: land(last)['낙찰가율_최저가대비'],
    landChange: Math.round((land(last)['낙찰가율_감정가대비'] - land(prev)['낙찰가율_감정가대비']) * 100) / 100,
    landCompetition: land(last)['경쟁률'],
    gg: gg['낙찰가율_감정가대비'],
    participants: pLast?.합계 ?? null,
    participantsChange: pLast && pPrev ? Math.round(((pLast.합계 - pPrev.합계) / pPrev.합계) * 1000) / 10 : null,
  };
}

/** 물건의 처분기관(org)별 건수, 많은 순 */
export function countByOrg(items) {
  const m = new Map();
  for (const it of items || []) { const k = it.org || '기관 정보 없음'; m.set(k, (m.get(k) || 0) + 1); }
  // '기관 정보 없음'은 실제 기관이 아니라 늘 맨 뒤. 이름 비교는 실행 환경 언어에 따라 순서가 달라지지 않게 'ko'로 고정
  const unknown = (o) => (o.org === '기관 정보 없음' ? 1 : 0);
  return [...m.entries()].map(([org, count]) => ({ org, count }))
    .sort((a, b) => unknown(a) - unknown(b) || b.count - a.count || a.org.localeCompare(b.org, 'ko'));
}

/** 최저가가 감정가의 몇 %인지 (유찰로 얼마나 내려왔는지) */
export const minRatio = (it) => (it.appraisal > 0 && it.minPrice > 0 ? Math.round((it.minPrice / it.appraisal) * 1000) / 10 : null);
