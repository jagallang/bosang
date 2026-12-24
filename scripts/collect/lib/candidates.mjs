// 분류된 후보 → inbox CSV 행. 기존 사업과 이름이 같으면 그 사업에 붙인다
import { normName, coreName, projectIdOf } from './classify.mjs';

const COLS = ['project_id', 'project_name', 'type', 'operator', 'sido', 'sigungu', 'date', 'stage', 'title', 'url', 'period_from', 'period_to', 'source'];
const cell = (v) => { const t = v == null ? '' : String(v); return /[",\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };

export function toInboxRows(cands, projects) {
  const byName = new Map(projects.map((p) => [normName(p.name), p]));
  // 이름이 정확히 같지 않아도 유형어를 뺀 핵심 이름이 한 사업에만 맞으면 붙인다 ("하남교산지구" → "하남교산 공공주택지구")
  const byCore = new Map();
  for (const p of projects) { const k = coreName(p.name); if (k.length >= 3) byCore.set(k, byCore.has(k) ? null : p); }
  const hitOf = (c) => {
    const k = coreName(c.projectName);
    return byName.get(normName(c.projectName)) || (k.length >= 3 ? byCore.get(k) : null) || null;
  };
  // 기존 사업에 붙지 않은 것끼리도 같은 시·군에서 핵심 이름이 같으면 한 사업으로 ("하남교산지구" = "하남교산")
  // 대표 이름은 유형어가 붙은 것("하남교산 공공주택지구"), 그다음 긴 것
  const groupKey = (c) => { const k = coreName(c.projectName); return k.length >= 3 ? `${c.region?.sigungu || ''}|${k}` : null; };
  const formal = (n) => (normName(n) !== coreName(n) ? 1 : 0);
  const repName = new Map();
  for (const c of cands) {
    const g = groupKey(c);
    if (!g || hitOf(c)) continue;
    const cur = repName.get(g);
    if (!cur || formal(c.projectName) > formal(cur) || (formal(c.projectName) === formal(cur) && c.projectName.length > cur.length)) repName.set(g, c.projectName);
  }
  return cands.map((c) => {
    const hit = hitOf(c);
    const name = hit ? hit.name : repName.get(groupKey(c)) || c.projectName;
    return {
      project_id: hit ? hit.id : projectIdOf(name),
      project_name: name,
      type: c.type || '', operator: c.operator || '',
      sido: c.region?.sido || '', sigungu: c.region?.sigungu || '',
      date: c.date, stage: c.stage, title: c.title, url: c.url || '',
      period_from: c.period?.from || '', period_to: c.period?.to || '',
      source: c.source, matched: !!hit, confidence: c.confidence, reason: c.reason,
    };
  });
}

export function rowsToCsv(rows, extra = []) {
  const cols = [...COLS, ...extra];
  return '﻿' + [cols.join(','), ...rows.map((r) => cols.map((k) => cell(r[k])).join(','))].join('\n') + '\n';
}

/** 높은 신뢰도이거나 이미 있는 사업에 붙는 것은 자동, 나머지는 검토 */
export function splitForReview(rows) {
  const auto = rows.filter((r) => r.matched || r.confidence === 'high');
  const review = rows.filter((r) => !(r.matched || r.confidence === 'high'));
  return { auto, review };
}
