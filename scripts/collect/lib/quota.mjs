/**
 * 공공데이터포털 하루 호출 한도 안에서 실거래가를 나눠 받는 계획 (순수 함수).
 * 호출 수는 (시군구 × 받을 달)로 어림한다. 한 달에 거래가 rows(1000)건을 넘으면 쪽이 늘어 실제 호출이 조금 많다.
 *
 * scope 'total'(기본): 한도 하나를 모든 종류가 나눠 쓴다. kinds 순서대로(토지 먼저) 채우고 남는 것은 다음 날.
 * scope 'perApi': 포털은 API마다 한도를 따로 센다. 이 경우 종류마다 한도를 따로 적용한다.
 * limits: 한도가 다른 종류만 적는다(예: { land: 1000 }). 없으면 limit. perApi에서만 쓴다.
 */
import { monthsToFetch } from '../../../site/lib/tradeStats.mjs';

export function planCalls({ kinds, codes, months, fetched = {}, fresh = {}, refresh = 2, limit, limits = {}, used = {}, scope = 'total' }) {
  let left = Math.max(0, limit - (used.total || 0));
  const out = {};
  let today = 0;
  for (const kind of kinds) {
    const needed = codes.reduce((s, c) => s + monthsToFetch(months, fetched[kind]?.[c] || new Set(), refresh, fresh[kind]?.[c]).length, 0);
    const room = scope === 'perApi' ? Math.max(0, (limits[kind] ?? limit) - (used[kind] || 0)) : left;
    const n = Math.min(needed, room);
    if (scope !== 'perApi') left -= n;
    out[kind] = { needed, today: n, later: needed - n };
    today += n;
  }
  return { kinds: out, today, limit, scope };
}
