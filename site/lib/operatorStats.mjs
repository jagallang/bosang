/**
 * 시행사별 보기 (/info/operators/) — 순수 함수.
 * 지구 요약(projectSummary 결과)을 사업시행자별로 묶는다. 공동 시행('A·B')은 양쪽에 모두 넣고 상대를 joint로 표시한다.
 * 연락처·누리집처럼 자료에 없는 것은 만들지 않는다. 공고·기사 주소의 도메인만 '자료 출처'로 보여 준다.
 */
export const UNKNOWN = '시행자 미확인';

export function splitOperators(op) {
  return String(op || '').split(/[·,/]/).map((s) => s.trim()).filter(Boolean);
}

/** 공고 주소 → 도메인별 건수(많은 순, 같으면 이름 순) */
export function noticeSites(notices = []) {
  const m = new Map();
  for (const n of notices) {
    let host = '';
    try { host = n?.url ? new URL(n.url).host : ''; } catch { host = ''; }
    if (host) m.set(host, (m.get(host) || 0) + 1);
  }
  return [...m].map(([host, count]) => ({ host, count })).sort((a, b) => b.count - a.count || a.host.localeCompare(b.host));
}

/**
 * sums: 지구 요약 목록(이미 정렬된 순서를 지킨다), raw: { id: 원본 지구(공고 url 포함) }
 * → [{ name, unknown, count, regions, deadlines, latest, sites, projects:[{...요약, joint}] }]
 */
export function groupByOperator(sums, raw = {}) {
  const groups = new Map();
  for (const s of sums) {
    const ops = splitOperators(s.operator);
    for (const name of ops.length ? ops : [UNKNOWN]) {
      if (!groups.has(name)) groups.set(name, { name, unknown: name === UNKNOWN, projects: [], notices: [] });
      const g = groups.get(name);
      g.projects.push({ ...s, joint: ops.filter((o) => o !== name).join('·') });
      g.notices.push(...(raw[s.id]?.notices || []));
    }
  }
  return [...groups.values()].map((g) => {
    const latest = g.projects.filter((p) => p.lastNotice?.date)
      .reduce((a, p) => (!a || p.lastNotice.date > a.date ? { date: p.lastNotice.date, title: p.lastNotice.title, id: p.id } : a), null);
    return {
      name: g.name, unknown: g.unknown, count: g.projects.length,
      regions: [...new Set(g.projects.map((p) => `${p.sido} ${p.sigungu}`.trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'ko')),
      deadlines: g.projects.filter((p) => p.nextDeadline).length,
      latest, sites: noticeSites(g.notices), projects: g.projects,
    };
  }).sort((a, b) => (a.unknown - b.unknown) || b.count - a.count || a.name.localeCompare(b.name, 'ko'));
}
