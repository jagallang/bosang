/**
 * robots.txt 확인. 허용 여부를 모르면 수집하지 않는 것이 기본이다.
 * 판정(보수적): 우리 UA 그룹(없으면 * 그룹)에서 주소에 맞는 Disallow가 하나라도 있으면 수집하지 않는다.
 * 표준(RFC 9309)은 가장 긴 규칙이 이기지만, 공공기관 사이트는 'Disallow: *Bbs*' + 'Allow: /portal/'처럼
 * 게시판을 막으려는 뜻이 분명한데도 표준으로는 허용되는 경우가 있어 더 엄격하게 본다.
 * 와일드카드: * = 아무 문자열, 끝의 $ = 주소 끝.
 */
export const USER_AGENT = 'BosangDreamCollector/1.0 (+https://github.com/jagallang/bosang)';

export function parseRobots(text) {
  const groups = [];
  let cur = null;
  for (const raw of String(text || '').split(/\r?\n/)) {
    const line = raw.replace(/#.*/, '').trim();
    const m = line.match(/^([A-Za-z-]+)\s*:\s*(.*)$/);
    if (!m) continue;
    const key = m[1].toLowerCase(), val = m[2].trim();
    if (key === 'user-agent') {
      if (!cur || cur.rules.length) { cur = { agents: [], rules: [] }; groups.push(cur); }
      cur.agents.push(val.toLowerCase());
    } else if (cur && (key === 'allow' || key === 'disallow')) {
      cur.rules.push({ allow: key === 'allow', path: val });
    }
  }
  return groups;
}

export function isAllowed(groups, path, ua = 'bosangdreamcollector') {
  const mine = groups.filter((g) => g.agents.some((a) => a !== '*' && ua.includes(a)));
  const use = mine.length ? mine : groups.filter((g) => g.agents.includes('*'));
  return !use.flatMap((g) => g.rules).some((r) => !r.allow && r.path !== '' && ruleMatches(r.path, path)); // "Disallow:" 빈 값 = 전부 허용
}

/** robots 규칙 하나가 주소(경로+쿼리)에 맞는지: 앞에서부터, * = 아무 문자열, 끝의 $ = 주소 끝 */
export function ruleMatches(rule, path) {
  const end = rule.endsWith('$');
  const body = (end ? rule.slice(0, -1) : rule).split('*').map((x) => x.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*');
  return new RegExp(`^${body}${end ? '$' : ''}`).test(path);
}

/** 사이트별 robots를 한 번만 받아 판정한다. 받지 못하면 'unknown' */
export function robotsGate(fetchImpl = fetch) {
  const cache = new Map();
  return async (url) => {
    const u = new URL(url);
    if (!cache.has(u.origin)) {
      try {
        const res = await fetchImpl(`${u.origin}/robots.txt`, { headers: { 'user-agent': USER_AGENT } });
        cache.set(u.origin, res.status === 404 ? [] : res.ok ? parseRobots(await res.text()) : null);
      } catch { cache.set(u.origin, null); }
    }
    const g = cache.get(u.origin);
    if (g === null) return 'unknown';
    return isAllowed(g, u.pathname + u.search) ? 'allowed' : 'disallowed';
  };
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
