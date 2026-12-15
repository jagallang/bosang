/**
 * 보상정보 공통 모델 (순수 함수). 사이트·수집기·보상경매 툴이 함께 쓴다.
 * 날짜는 'YYYY-MM-DD' 문자열로 다룬다 (시간대 문제를 피하려고 Date 연산은 UTC 정오 기준).
 */

const dayOf = (s) => Math.round(Date.parse(`${s}T12:00:00Z`) / 86400000);

export function stageMap(ontology) {
  return new Map(ontology.stages.map((s) => [s.id, s]));
}

/** 고시 중 가장 많이 나아간 단계 */
export function currentStage(project, ontology) {
  const map = stageMap(ontology);
  let best = null;
  for (const n of project.notices || []) {
    const s = map.get(n.stage);
    if (s && (!best || s.order > best.order)) best = s;
  }
  return best;
}

/** 아직 끝나지 않은 기한 (열람 기간 등), 가까운 순 */
export function openDeadlines(project, today) {
  const t = dayOf(today);
  return (project.notices || [])
    .filter((n) => n.period?.to && dayOf(n.period.to) >= t)
    .map((n) => ({ ...n, daysLeft: dayOf(n.period.to) - t }))
    .sort((a, b) => a.daysLeft - b.daysLeft);
}

/** 고시를 날짜 최신순으로 */
export function timeline(project) {
  return [...(project.notices || [])].sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
}

export function projectSummary(project, ontology, today) {
  const stage = currentStage(project, ontology);
  const tl = timeline(project);
  const cand = !stage && project.candidate ? { ...project.candidate, stage: null } : null;
  return {
    id: project.id,
    name: project.name,
    type: project.type || '',
    operator: project.operator || '',
    sido: project.region?.sido || '',
    sigungu: project.region?.sigungu || '',
    dongs: project.dongs || '',
    areaM2: project.areaM2 || null,
    sample: !!project.sample,
    candidate: !!cand,
    stage: stage ? { id: stage.id, name: stage.name, order: stage.order } : null,
    lastNotice: tl[0] || cand || null,
    nextDeadline: openDeadlines(project, today)[0] || null,
    notices: tl.map((n) => ({ date: n.date, stage: n.stage, title: n.title })),
    candidateNotice: cand ? { date: cand.date, title: cand.title } : null,
    plan: (project.outlook?.steps || []).map((x) => ({ month: x.month, label: x.label })),
    outlook: project.outlook?.text || '',
  };
}

/** 지구 목록: 기한이 임박한 것 먼저, 그다음 최근 고시 순 */
export function sortSummaries(list) {
  return [...list].sort((a, b) => {
    const da = a.nextDeadline ? a.nextDeadline.daysLeft : Infinity;
    const db = b.nextDeadline ? b.nextDeadline.daysLeft : Infinity;
    if (da !== db) return da - db;
    const la = a.lastNotice?.date || '';
    const lb = b.lastNotice?.date || '';
    return la < lb ? 1 : la > lb ? -1 : 0;
  });
}

export function articleUrl(law, article) {
  return `${law.url}/제${article}조`;
}

/** 필지 고유번호(PNU, 19자리)만 남긴다 */
export const normalizePnu = (s) => String(s || '').replace(/\D/g, '');

/** 주소 비교용: 공백·'번지'·'산 ' 표기 차이를 줄인다 */
export const normalizeAddress = (s) =>
  String(s || '').replace(/번지/g, '').replace(/\s+/g, '').replace(/-0+(?=\D|$)/g, '').trim();

/** 필지(PNU 또는 지번 주소)가 어느 사업지구에 들어가는지 찾는다 */
export function findProjectsByParcel(projects, { pnu, address }) {
  const p = normalizePnu(pnu);
  const a = normalizeAddress(address);
  const hits = [];
  for (const prj of projects) {
    for (const parcel of prj.parcels || []) {
      const byPnu = p && p.length === 19 && normalizePnu(parcel.pnu) === p;
      const byAddr = !byPnu && a && parcel.address && normalizeAddress(parcel.address) === a;
      if (byPnu || byAddr) { hits.push({ project: prj, parcel, by: byPnu ? 'pnu' : 'address' }); break; }
    }
  }
  return hits;
}

/** 데이터 검증: 알 수 없는 단계, 날짜 형식, 기간 역전 */
export function validateProject(project, ontology) {
  const errors = [];
  const map = stageMap(ontology);
  if (!project.id || !/^[a-z0-9-]+$/.test(project.id)) errors.push('id는 영문 소문자·숫자·하이픈');
  if (!project.name) errors.push('name 없음');
  for (const [i, n] of (project.notices || []).entries()) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(n.date || '')) errors.push(`notices[${i}].date 형식`);
    if (!map.has(n.stage)) errors.push(`notices[${i}].stage 알 수 없음: ${n.stage}`);
    if (n.period && n.period.from > n.period.to) errors.push(`notices[${i}].period 시작이 끝보다 늦음`);
  }
  if (project.candidate && !/^\d{4}-\d{2}-\d{2}$/.test(project.candidate.date || '')) errors.push('candidate.date 형식');
  for (const [i, x] of (project.outlook?.steps || []).entries()) {
    if (!/^\d{4}-\d{2}$/.test(x.month || '')) errors.push(`outlook.steps[${i}].month 형식(YYYY-MM)`);
    if (!x.label) errors.push(`outlook.steps[${i}].label 없음`);
  }
  if (project.areaM2 != null && !(project.areaM2 > 0)) errors.push('areaM2는 양수');
  return errors;
}

/** 필지 매칭이 없을 때의 약한 힌트: 주소에 사업지구의 시·군·구가 들어 있는 사업 */
export function regionHints(projects, address) {
  const a = String(address || '').replace(/\s+/g, ' ');
  if (!a) return [];
  return projects.filter((p) => {
    const sg = (p.region?.sigungu || '').split(/[·,]/).map((x) => x.trim()).filter(Boolean);
    return sg.length && sg.some((x) => a.includes(x)) && (!p.region?.sido || a.includes(p.region.sido.slice(0, 2)));
  });
}

/** "경기도 화성시 누리동 100" → "화성시", "충청남도 천안시 서북구 한빛리 1" → "천안시 서북구" */
export function sigunguOfAddress(address, sido) {
  let t = String(address || '').trim();
  if (sido && t.startsWith(sido)) t = t.slice(sido.length).trim(); else t = t.replace(/^\S+(?:도|시)\s+/, '');
  const out = [];
  for (const w of t.split(/\s+/)) { if (/(시|군|구)$/.test(w)) out.push(w); else break; }
  return out.join(' ') || null;
}

// ── 시각화 ────────────────────────────────────────────

/** 수도권: 서울·경기·인천 */
export const CAPITAL_SIDO = ['서울특별시', '경기도', '인천광역시'];

/** 지역 필터: '' 전체, 'capital' 수도권, 'local' 지방, 그 밖은 시·도 이름 */
export function filterByRegion(items, region) {
  if (!region) return items;
  if (region === 'capital') return items.filter((i) => CAPITAL_SIDO.includes(i.sido));
  if (region === 'local') return items.filter((i) => !CAPITAL_SIDO.includes(i.sido));
  return items.filter((i) => i.sido === region);
}

/** 단계별 지구 수: 후보지 + 법정 단계 순서. 0곳인 단계도 남긴다 */
export function stageCounts(items, ontology) {
  const rows = [{ id: 'candidate', name: '후보지 발표', items: [] },
    ...ontology.stages.map((s) => ({ id: s.id, name: s.name, items: [] }))];
  const byId = new Map(rows.map((r) => [r.id, r]));
  for (const i of items) {
    const key = i.stage ? i.stage.id : i.candidate ? 'candidate' : null;
    if (key && byId.has(key)) byId.get(key).items.push(i.name);
  }
  return rows.map((r) => ({ ...r, count: r.items.length }));
}

const monthIdx = (ym) => { const [y, m] = ym.split('-').map(Number); return y * 12 + (m - 1); };
const dayIdx = (d) => monthIdx(d.slice(0, 7)) + (Number(d.slice(8, 10)) - 1) / 31;

/**
 * 일정표: 지구별 실제 고시(점)와 예정 일정(속 빈 표시)을 한 축에 놓는다.
 * from 이전 고시는 축에서 빼고 hidden으로 센다. 위치 x는 0~1.
 */
export function timelineRows(items, today, { from = '2024-01' } = {}) {
  const start = monthIdx(from);
  const ranked = items.map((i) => {
    const facts = [...(i.notices || []), ...(i.candidateNotice ? [i.candidateNotice] : [])];
    return { i, facts, plan: i.plan || [] };
  }).filter((r) => r.facts.length || r.plan.length);
  let end = dayIdx(today) + 6;
  for (const r of ranked) for (const p of r.plan) end = Math.max(end, monthIdx(p.month) + 6);
  end = Math.ceil((end + 1) / 12) * 12; // 연말까지
  const x = (v) => Math.min(1, Math.max(0, (v - start) / (end - start)));
  const order = (r) => (r.i.stage ? r.i.stage.order : r.i.candidate ? 0 : -1);
  const rows = ranked.sort((a, b) => order(b) - order(a)
    || ((b.i.lastNotice?.date || '') > (a.i.lastNotice?.date || '') ? 1 : -1))
    .map(({ i, facts, plan }) => {
      const shown = facts.filter((n) => dayIdx(n.date) >= start);
      return {
        id: i.id, name: i.name, region: `${i.sido} ${i.sigungu}`.trim(),
        stage: i.stage ? i.stage.name : i.candidate ? '후보지 발표' : '',
        facts: shown.map((n) => ({ x: x(dayIdx(n.date)), date: n.date, title: n.title, stage: n.stage || 'candidate' })),
        hidden: facts.length - shown.length,
        plan: plan.map((p) => ({ x: x(monthIdx(p.month) + 0.5), month: p.month, label: p.label })),
      };
    });
  const years = [];
  for (let y = Math.ceil(start / 12); y * 12 < end; y++) years.push({ year: y, x: x(y * 12) });
  return { rows, years, today: x(dayIdx(today)) };
}

/** 열람 기한 문구: 'YYYY-MM-DD' → '2026.12.20.(일)까지'. 정적 사이트라 남은 날 수(D-day) 대신 날짜를 쓴다 */
export function untilText(to) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(to || '')) return '';
  const [y, m, d] = to.split('-').map(Number);
  const w = '일월화수목금토'[new Date(Date.UTC(y, m - 1, d, 12)).getUTCDay()];
  return `${y}.${m}.${d}.(${w})까지`;
}
