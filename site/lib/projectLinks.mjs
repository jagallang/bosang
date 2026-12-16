/**
 * 지구 상세 '고시·자료 모아보기' 링크 묶음 (순수 함수, 카드 #14).
 * 토지이음 고시 목록은 POST 전용이고 EUC-KR로 보내야 검색어가 깨지지 않는다(2026-12-15 CTO 확인).
 * 주소 상수와 조례 검색은 landAnalysis.mjs 것을 그대로 쓴다.
 */
import { EUM_LAND, EUM_GOSI, EUM_HEARING, ordinanceUrl } from './landAnalysis.mjs';

const GOSI_DET = 'https://www.eum.go.kr/web/gs/gv/gvGosiDet.jsp';

/** 지구 상세에 펼쳐 보이는 토지이음 고시 수. 나머지는 '더 보기'(토지이음 검색)로 */
export const GOSI_MAX = 10;

/** 토지이음 고시 검색 양식. 화면은 <form method="post" accept-charset="EUC-KR">로 그린다 */
export function eumGosiSearch(query) {
  const q = String(query || '').trim();
  if (!q) return null;
  return { action: EUM_GOSI, charset: 'EUC-KR', fields: { zonenm: q, pageNo: '1', listSize: '50' } };
}

/** 토지이음 고시 하나 바로 열기(GET으로 열림) */
export function eumGosiDetUrl(seq) {
  return /^\d+$/.test(String(seq)) ? `${GOSI_DET}?seq=${seq}` : null;
}

/** 시군구 칸의 첫 시·군 이름 ('광명시·시흥시' → '광명시', '수원시 권선구' → '수원시') */
export function cityOf(project) {
  return (project?.region?.sigungu || '').split(/[·,]/)[0].trim().split(' ')[0] || '';
}

/**
 * 링크 묶음: [{ id, title, links: [{ label, url?, form?, date?, note? }] }]
 * - eum: 고시 검색(양식, gosi 묶음이 없을 때) → 토지이용계획 열람 → 주민의견청취 공람
 * - gosi: 수집한 토지이음 고시(카드 #15) 최신 10건 + 더 보기(고시 검색 양식)
 * - notices: 고시·공고 원문(공고·사업인정·허가구역·후보지), 날짜 최신순
 * - ordinance: 시·군 도시계획·건축 조례
 * 같은 주소는 처음 나온 한 번만 둔다(고시·공고 원문은 최신 것이 남음). 빈 묶음은 뺀다.
 */
export function projectLinks(project, gosiItems = []) {
  const p = project || {};
  const seen = new Set();
  const keep = (l) => {
    if (l.form) return true;
    if (!l.url || seen.has(l.url)) return false;
    seen.add(l.url);
    return true;
  };

  const form = eumGosiSearch(p.eum?.query);
  const gosiAll = [...(gosiItems || [])].sort((a, b) => b.date.localeCompare(a.date))
    .map((g) => ({ label: g.no ? `${g.title} (${g.no})` : g.title, url: eumGosiDetUrl(g.seq), date: g.date })).filter((l) => l.url);
  const eum = [
    form && !gosiAll.length && { label: `토지이음에서 '${form.fields.zonenm}' 고시 검색`, form, ...(p.eum?.note ? { note: p.eum.note } : {}) },
    { label: '토지이음 토지이용계획 열람', url: EUM_LAND },
    { label: '토지이음 주민의견청취 공람', url: EUM_HEARING },
  ].filter(Boolean).filter(keep);
  const gosi = gosiAll.slice(0, GOSI_MAX).filter(keep);
  if (gosi.length && form) gosi.push({ label: `토지이음에서 '${form.fields.zonenm}' 고시 더 보기`, form, ...(p.eum?.note ? { note: p.eum.note } : {}) });

  const raw = [
    ...(p.notices || []).map((n) => ({ label: n.title, url: n.url, date: n.date })),
    p.recognition?.url && { label: `사업인정 고시${p.recognition.notice ? ` (${p.recognition.notice})` : ''}`, url: p.recognition.url, date: p.recognition.date || p.recognition.month || '' },
    p.permitZone?.url && { label: `토지거래허가구역: ${p.permitZone.name || '지정 공고'}`, url: p.permitZone.url, date: p.permitZone.from || p.permitZone.asOf || '' },
    p.candidate?.url && { label: p.candidate.title || '후보지 발표', url: p.candidate.url, date: p.candidate.date || '' },
  ].filter((l) => l && l.url);
  const notices = raw
    .map((l, i) => ({ l, i }))
    .sort((a, b) => (b.l.date || '').localeCompare(a.l.date || '') || a.i - b.i)
    .map(({ l }) => (l.date ? l : { label: l.label, url: l.url }))
    .filter(keep);

  const city = cityOf(p);
  const ordinance = city ? [
    { label: `${city} 도시계획 조례`, url: ordinanceUrl(`${city} 도시계획 조례`) },
    { label: `${city} 건축 조례`, url: ordinanceUrl(`${city} 건축 조례`) },
  ].filter(keep) : [];

  return [
    { id: 'eum', title: '토지이음', links: eum },
    { id: 'gosi', title: gosiAll.length > GOSI_MAX ? `토지이음 고시 (최신 ${GOSI_MAX}건 / 모두 ${gosiAll.length}건)` : '토지이음 고시', links: gosi },
    { id: 'notices', title: '고시·공고 원문', links: notices },
    { id: 'ordinance', title: '조례', links: ordinance },
  ].filter((g) => g.links.length);
}
