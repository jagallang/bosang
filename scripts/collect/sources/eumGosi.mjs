/**
 * 토지이음 고시 목록을 지구별 검색어(eum.query)로 받는다 (카드 #15, 자동 수집 LK 승인 2026-12-15).
 * gvGosiList.jsp는 검색어를 POST·EUC-KR로 보내야 하고 응답도 EUC-KR이다. 표 해석은 eumGosiWeb.mjs의 parseEumList를 쓴다.
 * 여기서는 판정하지 않는다: 고시번호 중복 제거, 기준일 이전 제거, 제목에 검색어가 없는 줄 제거만 한다.
 */
import { EUM_BASE, parseEumList } from './eumGosiWeb.mjs';
import { robotsGate, sleep } from '../lib/robots.mjs';

export const MIN_DELAY_MS = 1500;
const LIST_SIZE = 50;
const HEADERS = { 'user-agent': 'Mozilla/5.0 (compatible; NoticeListCollector/1.0)' };

let table;
/** 글자 → EUC-KR(CP949) 바이트. Node에는 EUC-KR 인코더가 없어 디코더로 표를 만들어 거꾸로 쓴다 */
function eucKrTable() {
  if (table) return table;
  table = new Map();
  const dec = new TextDecoder('euc-kr');
  for (let a = 0x81; a <= 0xfe; a++) for (let b = 0x41; b <= 0xfe; b++) {
    const ch = dec.decode(Uint8Array.of(a, b));
    if (ch.length === 1 && ch !== '�' && !table.has(ch)) table.set(ch, [a, b]);
  }
  return table;
}

/** application/x-www-form-urlencoded 값 하나를 EUC-KR 퍼센트 인코딩으로 */
export function encodeEucKr(s) {
  let out = '';
  for (const ch of String(s)) {
    if (/[A-Za-z0-9*._-]/.test(ch)) { out += ch; continue; }
    if (ch === ' ') { out += '+'; continue; }
    const bytes = ch.codePointAt(0) < 0x80 ? [ch.codePointAt(0)] : eucKrTable().get(ch);
    if (!bytes) throw new Error(`EUC-KR로 바꿀 수 없는 글자: ${ch}`);
    out += bytes.map((b) => `%${b.toString(16).toUpperCase().padStart(2, '0')}`).join('');
  }
  return out;
}

export const requestBody = (query) => `zonenm=${encodeEucKr(query)}&pageNo=1&listSize=${LIST_SIZE}`;

const squash = (s) => String(s || '').replace(/\s+/g, '');

/**
 * 목록 줄 → [{ seq, date, no, title, org }] 최신순.
 * 같은 고시번호는 하나만: 고시번호에 적힌 기관이 올린 줄을 먼저, 없으면 목록에서 먼저 나온 줄.
 */
export function pickGosi(rows, { query, since = '2010-01-01' }) {
  const q = squash(query);
  const byNo = new Map();
  for (const r of rows) {
    const seq = Number((r.url.match(/seq=(\d+)/) || [])[1]);
    if (!seq || r.date < since || !squash(r.title).includes(q)) continue;
    const key = squash(r.gosiNo) || `seq${seq}`;
    const own = !!r.org && squash(r.gosiNo).startsWith(squash(r.org));
    const prev = byNo.get(key);
    if (!prev || (own && !prev.own)) byNo.set(key, { own, item: { seq, date: r.date, no: r.gosiNo, title: r.title, org: r.org } });
  }
  return [...byNo.values()].map((x) => x.item).sort((a, b) => b.date.localeCompare(a.date) || b.seq - a.seq);
}

/**
 * 모든 지구를 차례로 받는다. 같은 검색어는 한 번만 요청하고, 오늘 이미 받은 지구는 건너뛴다.
 * 실패한 지구는 예전 자료를 그대로 두고 failed에 남긴다. 연달아 3번 실패하면 멈춘다.
 */
export async function collectEumGosi({ projects, saved = {}, today, since = '2010-01-01', delayMs = MIN_DELAY_MS, force = false, fetchImpl = fetch, robots = robotsGate((u) => fetchImpl(u, { headers: HEADERS })), wait = sleep, log = () => {} }) {
  const out = {};
  const byQuery = new Map();
  const r = { projects: out, requests: 0, rows: 0, skipped: 0, failed: [] };
  const todo = [];
  for (const p of projects) {
    const query = p.eum?.query?.trim();
    if (!query) continue;
    const old = saved[p.id];
    if (old) out[p.id] = old;
    if (!force && old?.fetched === today && old.query === query) { r.skipped++; continue; }
    todo.push({ p, query });
  }
  if (!todo.length) return r;
  const gate = await robots(EUM_BASE);
  if (gate !== 'allowed') throw new Error(`토지이음 robots.txt ${gate === 'disallowed' ? '수집 불허' : '확인 불가'} — 수집하지 않습니다`);
  const gap = Math.max(MIN_DELAY_MS, Number(delayMs) || 0);
  let streak = 0;
  for (const { p, query } of todo) {
    if (!byQuery.has(query)) {
      if (streak >= 3) { r.failed.push(p.name); continue; }
      await wait(gap);
      r.requests++;
      try {
        const res = await fetchImpl(EUM_BASE, { method: 'POST', headers: { ...HEADERS, 'content-type': 'application/x-www-form-urlencoded' }, body: requestBody(query) });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const html = new TextDecoder('euc-kr').decode(await res.arrayBuffer());
        // 표 자체가 없으면 0건이 아니라 화면이 바뀌었거나 막힌 것이다
        if (!/고시번호/.test(html)) throw new Error('고시 목록 표가 없음');
        const rows = parseEumList(html);
        r.rows += rows.length;
        byQuery.set(query, { rows: rows.length, items: pickGosi(rows, { query, since }) });
        streak = 0;
      } catch (e) { streak++; byQuery.set(query, null); log(`  ✗ ${p.name} (${query}): ${e.message}`); }
    }
    const got = byQuery.get(query);
    if (!got) { r.failed.push(p.name); continue; }
    out[p.id] = { query, fetched: today, items: got.items };
    log(`  ${p.name} (${query}): ${got.rows}줄 → ${got.items.length}건${got.rows >= LIST_SIZE ? ' — 50줄이 꽉 참, 뒤쪽은 못 받음' : ''}${p.eum.note ? ' [검색어 참고 있음]' : ''}`);
  }
  return r;
}
