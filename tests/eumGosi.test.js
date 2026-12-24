import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { encodeEucKr, requestBody, pickGosi, collectEumGosi } from '../scripts/collect/sources/eumGosi.mjs';
import { parseEumList } from '../scripts/collect/sources/eumGosiWeb.mjs';
import { projectLinks, GOSI_MAX } from '../site/lib/projectLinks.mjs';

// 2026-12-16 실제 응답의 표 부분(EUC-KR 원본 바이트)
const bytes = readFileSync(new URL('./fixtures/eum-gosi-gwangmyeong.euckr.html', import.meta.url));
const rows = parseEumList(new TextDecoder('euc-kr').decode(bytes));
const query = '광명시흥 공공주택';
const ok = () => ({ ok: true, status: 200, arrayBuffer: async () => bytes });
const P = (id, q = query) => ({ id, name: id, eum: { query: q } });
const base = { today: '2026-12-16', robots: async () => 'allowed' };

test('encodeEucKr: 한글·공백·기호', () => {
  assert.equal(encodeEucKr('광명 A-1&'), '%B1%A4%B8%ED+A-1%26');
  assert.equal(requestBody('광명'), 'zonenm=%B1%A4%B8%ED&pageNo=1&listSize=50');
  assert.throws(() => encodeEucKr('😀'));
});

test('pickGosi: 광명시흥 15줄 → 고시 6건, 최신순, 고시한 기관 줄을 남긴다', () => {
  assert.equal(rows.length, 15);
  const g = pickGosi(rows, { query });
  assert.equal(g.length, 6);
  assert.deepEqual(g[0], { seq: 603373, date: '2024-12-30', no: '국토교통부 고시 제2024-875호', title: '광명시흥 공공주택지구 지정 변경(2차) 및 지구계획 승인', org: '국토교통부' });
  assert.equal(g.find((x) => x.no.includes('2015-267')).seq, 344948); // 첫 줄은 시흥시, 국토교통부 줄을 고른다
});

test('pickGosi: 기준일 이전과 제목에 검색어 없는 줄은 버린다(띄어쓰기는 무시)', () => {
  assert.equal(pickGosi(rows, { query, since: '2020-01-01' }).length, 3);
  assert.equal(pickGosi(rows, { query: '광명 시흥공공주택' }).length, 6);
  assert.equal(pickGosi(rows, { query: '하남' }).length, 0);
});

test('collectEumGosi: 같은 검색어는 한 번, 오늘 받은 지구는 건너뜀, 간격은 1500ms 밑으로 안 내려감', async () => {
  const waits = [], sent = [];
  const r = await collectEumGosi({ ...base, projects: [P('a'), P('b'), P('c')], saved: { c: { query, fetched: '2026-12-16', items: [] } }, delayMs: 10,
    wait: async (ms) => { waits.push(ms); }, fetchImpl: async (u, o) => { sent.push(o); return ok(); } });
  assert.equal(r.requests, 1);
  assert.equal(r.skipped, 1);
  assert.deepEqual(waits, [1500]);
  assert.equal(sent[0].method, 'POST');
  assert.equal(r.projects.b.items.length, 6);
  assert.equal(r.projects.b.fetched, '2026-12-16');
});

test('collectEumGosi: 실패하면 예전 자료를 두고, 연달아 3번이면 더 요청하지 않는다', async () => {
  const old = { query: 'q0', fetched: '2026-12-01', items: [{ seq: 1 }] };
  const r = await collectEumGosi({ ...base, projects: ['q0', 'q1', 'q2', 'q3', 'q4'].map((q) => P(q, q)), saved: { q0: old }, wait: async () => {}, fetchImpl: async () => ({ ok: false, status: 503 }) });
  assert.equal(r.requests, 3);
  assert.equal(r.failed.length, 5);
  assert.deepEqual(r.projects, { q0: old });
});

test('collectEumGosi: 표가 없는 응답은 0건이 아니라 실패, robots가 막으면 요청하지 않음', async () => {
  const blank = async () => ({ ok: true, arrayBuffer: async () => new TextEncoder().encode('<html>error</html>') });
  assert.deepEqual((await collectEumGosi({ ...base, projects: [P('a')], wait: async () => {}, fetchImpl: blank })).failed, ['a']);
  await assert.rejects(collectEumGosi({ ...base, robots: async () => 'disallowed', projects: [P('a')], fetchImpl: () => assert.fail() }), /불허/);
});

test('projectLinks: 토지이음 고시 묶음 최신 10건 + 더 보기(검색 양식)', () => {
  const items = Array.from({ length: 12 }, (_, i) => ({ seq: i + 1, date: `2020-01-${String(i + 1).padStart(2, '0')}`, no: `제${i}호`, title: '고시' }));
  const g = projectLinks(P('a'), items);
  assert.deepEqual(g.map((x) => x.id), ['eum', 'gosi']);
  assert.equal(g[0].links.some((l) => l.form), false);
  assert.equal(g[1].links.length, GOSI_MAX + 1);
  assert.equal(g[1].links[0].date, '2020-01-12');
  assert.match(g[1].links[0].url, /gvGosiDet\.jsp\?seq=12$/);
  assert.equal(g[1].links.at(-1).form.fields.zonenm, query);
  assert.ok(projectLinks(P('a'))[0].links[0].form); // 수집한 고시가 없으면 예전처럼
});
