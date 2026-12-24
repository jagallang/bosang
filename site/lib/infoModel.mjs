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
    recognition: (({ label, confidence, kind }) => ({ label, confidence, kind }))(recognitionOf(project, ontology)),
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
  const r = project.recognition;
  if (r) {
    if (r.date && !/^\d{4}-\d{2}-\d{2}$/.test(r.date)) errors.push('recognition.date 형식');
    if (r.month && !/^\d{4}-\d{2}$/.test(r.month)) errors.push('recognition.month 형식(YYYY-MM)');
    if (r.hearing && !/^\d{4}-\d{2}-\d{2}$/.test(r.hearing)) errors.push('recognition.hearing 형식');
    if (!['official', 'news', 'unknown'].includes(r.confidence)) errors.push('recognition.confidence는 official·news·unknown');
    if (r.confidence !== 'unknown' && !r.date && !r.month) errors.push('recognition: 날짜가 없으면 confidence는 unknown');
    if (r.confidence === 'unknown' && (r.date || r.month)) errors.push('recognition: 날짜가 있으면 unknown이 아님');
    if (!r.basis) errors.push('recognition.basis 없음');
  }
  const z = project.permitZone;
  if (z) {
    for (const k of ['from', 'to', 'asOf']) if (z[k] && !/^\d{4}-\d{2}-\d{2}$/.test(z[k])) errors.push(`permitZone.${k} 형식`);
    if (z.from && z.to && z.from > z.to) errors.push('permitZone 시작이 끝보다 늦음');
    if (!['official', 'news', 'unknown'].includes(z.confidence)) errors.push('permitZone.confidence는 official·news·unknown');
    if (z.confidence !== 'unknown' && !z.from && !z.asOf) errors.push('permitZone: 날짜가 없으면 unknown');
  }
  const e = project.eum;
  if (e) {
    if (typeof e.query !== 'string' || !e.query.trim()) errors.push('eum.query 없음');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(e.checked || '')) errors.push('eum.checked 형식');
  }
  const memo = project.investMemo;
  if (memo) {
    if (typeof memo.text !== 'string' || !memo.text.trim()) errors.push('investMemo.text 없음');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(memo.checked || '')) errors.push('investMemo.checked 형식');
  }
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

// ── 사업인정 기준일 ────────────────────────────────────

export const RECOGNITION_CONFIDENCE = { official: '고시 원문 확인', news: '보도 기준', unknown: '미확인' };

const shiftYears = (d, y) => {
  const [yy, mm, dd] = d.split('-').map(Number);
  const t = new Date(Date.UTC(yy + y, mm - 1, dd, 12));
  if (t.getUTCMonth() !== mm - 1) t.setUTCDate(0); // 2월 29일 → 2월 28일
  return t.toISOString().slice(0, 10);
};

/**
 * 사업인정고시일 정보. 데이터(recognition)가 있으면 그대로, 지구 지정 전(후보지)이면 'candidate'.
 * label: 화면 표시용 날짜 문구. 날짜를 모르면 null.
 */
export function recognitionOf(project, ontology) {
  const r = project.recognition || null;
  const designated = ontology ? !!currentStage(project, ontology) : (project.notices || []).length > 0;
  if (!r && project.candidate && !designated) {
    return { kind: 'candidate', date: null, month: null, label: null, confidence: null, basis: '', notice: '', url: '', note: '후보지 발표 단계: 아직 사업인정(지구 지정) 전', hearing: null };
  }
  if (!r) return { kind: 'unknown', date: null, month: null, label: null, confidence: 'unknown', basis: '', notice: '', url: '', note: '조사 전', hearing: null };
  const date = r.date || null;
  const month = date ? date.slice(0, 7) : r.month || null;
  return {
    kind: date ? 'date' : month ? 'month' : 'unknown',
    date, month,
    label: date || (month ? `${month} (일자 미확인)` : null),
    confidence: r.confidence || 'unknown',
    basis: r.basis || '', notice: r.notice || '', url: r.url || '', note: r.note || '',
    hearing: r.hearing || null,
  };
}

/**
 * 취득(낙찰·매수) 예정일과 사업인정고시일 비교.
 * phase: 'before' 사업인정 전 취득 · 'after' 사업인정 후 취득 · 'unknown' 판단 불가
 * relief: 조특법 제77조의 '사업인정고시일부터 소급해 2년 이전 취득' 요건 — true 충족 · false 미충족 · null 판단 불가
 * reliefBy: 그 요건을 채우려면 이 날까지 취득했어야 함
 * 고시일 당일 취득은 '후'로 본다(보수적으로).
 */
export function recognitionCheck(project, acquireDate, ontology) {
  const rec = recognitionOf(project, ontology);
  const base = { rec, phase: 'unknown', relief: null, reliefBy: null };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(acquireDate || '')) return base;
  if (rec.kind === 'candidate') return { ...base, phase: 'before' };
  if (rec.kind === 'date') {
    const reliefBy = shiftYears(rec.date, -2);
    return { rec, phase: acquireDate < rec.date ? 'before' : 'after', relief: acquireDate <= reliefBy, reliefBy };
  }
  if (rec.kind === 'month') {
    const m = acquireDate.slice(0, 7);
    const phase = m < rec.month ? 'before' : m > rec.month ? 'after' : 'unknown';
    // 월만 알 때: 그 달 1일보다 2년 이상 앞이면 확실히 충족, 그 달 말일 기준 2년 뒤면 확실히 미충족
    const first = `${rec.month}-01`;
    const [y, mo] = rec.month.split('-').map(Number);
    const last = new Date(Date.UTC(y, mo, 0, 12)).toISOString().slice(0, 10);
    const relief = acquireDate <= shiftYears(first, -2) ? true : acquireDate > shiftYears(last, -2) ? false : null;
    return { rec, phase, relief, reliefBy: shiftYears(first, -2) };
  }
  return base;
}

export const PHASE_TEXT = { before: '사업인정 전', after: '사업인정 후', unknown: '판단 불가' };
