// 시행사별 보기 (/info/operators/) — 순수 함수만
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { splitOperators, groupByOperator, noticeSites } from '../site/lib/operatorStats.mjs';

test('시행사 나누기: 공동 시행은 각자에, 빈 값은 시행자 미확인', () => {
  assert.deepEqual(splitOperators('한국토지주택공사·경기주택도시공사'), ['한국토지주택공사', '경기주택도시공사']);
  assert.deepEqual(splitOperators(' 부산도시공사 '), ['부산도시공사']);
  assert.deepEqual(splitOperators(''), []);
  assert.deepEqual(splitOperators(undefined), []);
});

test('공고 출처 사이트: 공고 주소의 도메인을 많은 순으로', () => {
  const notices = [
    { url: 'https://www.lh.or.kr/boardDownload.es?bid=1' }, { url: 'https://www.lh.or.kr/x' },
    { url: 'https://biz.sbs.co.kr/amp/1' }, { url: '' }, {}, { url: '깨진 주소' },
  ];
  assert.deepEqual(noticeSites(notices), [{ host: 'www.lh.or.kr', count: 2 }, { host: 'biz.sbs.co.kr', count: 1 }]);
});

const S = (id, operator, extra = {}) => ({ id, name: id, operator, sido: '경기도', sigungu: '과천시', stage: null, lastNotice: null, nextDeadline: null, ...extra });

test('시행사별 묶기: 지구 많은 순, 미확인은 맨 끝, 공동 시행 표시', () => {
  const sums = [
    S('a', '한국토지주택공사', { stage: { name: '보상계획 공고·열람', order: 3 }, lastNotice: { date: '2026-10-22', title: 'A 공고' }, nextDeadline: { daysLeft: 5, date: '2026-12-20' } }),
    S('b', '한국토지주택공사·경기주택도시공사', { sido: '서울특별시', sigungu: '강남구', lastNotice: { date: '2026-11-01', title: 'B 공고' } }),
    S('c', '부산도시공사'),
    S('d', ''),
  ];
  const raw = { a: { notices: [{ url: 'https://www.lh.or.kr/1' }] }, b: { notices: [{ url: 'https://www.gh.or.kr/2' }] }, c: { notices: [] }, d: { notices: [] } };
  const g = groupByOperator(sums, raw);
  assert.deepEqual(g.map((x) => [x.name, x.count]), [['한국토지주택공사', 2], ['경기주택도시공사', 1], ['부산도시공사', 1], ['시행자 미확인', 1]]);
  const lh = g[0];
  assert.deepEqual(lh.regions, ['경기도 과천시', '서울특별시 강남구']);
  assert.equal(lh.deadlines, 1);
  assert.deepEqual(lh.latest, { date: '2026-11-01', title: 'B 공고', id: 'b' });
  assert.deepEqual(lh.sites, [{ host: 'www.gh.or.kr', count: 1 }, { host: 'www.lh.or.kr', count: 1 }]);
  assert.deepEqual(lh.projects.map((p) => [p.id, p.joint]), [['a', ''], ['b', '경기주택도시공사']]);
  assert.equal(g.at(-1).unknown, true);
});

test('단계별 지구 수 한 줄: 단계 순서대로, 0인 단계는 빼고, 후보지·단계 미확인은 끝에', async () => {
  const { stageLine } = await import('../site/lib/operatorStats.mjs');
  const stages = [{ id: 'designation', name: '사업 지정·승인 고시', short: '지정', order: 1 }, { id: 'plan', name: '보상계획 공고·열람', short: '보상계획', order: 3 },
    { id: 'negotiation', name: '협의·계약', short: '협의', order: 5 }, { id: 'adjudication', name: '수용재결', short: '재결', order: 6 }];
  const ps = [
    { stage: { id: 'plan' } }, { stage: { id: 'negotiation' } }, { stage: { id: 'plan' } }, { stage: { id: 'adjudication' } },
    { stage: null, candidate: true }, { stage: null },
  ];
  assert.equal(stageLine(ps, stages), '보상계획 2 · 협의 1 · 재결 1 · 후보지 1 · 단계 미확인 1');
  assert.equal(stageLine([], stages), '');
});

test('연락처·근거를 지구에 붙이고, 시행사 칸에는 부서별로 모은다', () => {
  const sums = [S('a', '한국토지주택공사'), S('b', '한국토지주택공사'), S('c', '')];
  const src = { date: '2026-10-22', title: '공고', url: 'https://www.lh.or.kr/1' };
  const raw = {
    a: { notices: [], contacts: [{ org: '한국토지주택공사', dept: '의왕과천사업본부 보상2팀', tel: '02-1', source: src }] },
    b: { notices: [], contacts: [{ org: '한국토지주택공사', dept: '의왕과천사업본부 보상2팀', tel: '02-1', source: src }, { org: '경기주택도시공사', dept: '보상부', tel: '02-2', source: src }] },
    c: { notices: [], operatorUnknown: { reason: '근거가 기사뿐' } },
  };
  const g = groupByOperator(sums, raw);
  assert.equal(g[0].projects[0].contacts.length, 1);
  assert.deepEqual(g[0].contacts, [
    { org: '한국토지주택공사', dept: '의왕과천사업본부 보상2팀', tel: '02-1', projects: 2 },
    { org: '경기주택도시공사', dept: '보상부', tel: '02-2', projects: 1 },
  ]);
  assert.equal(g[0].withContact, 2);
  assert.equal(g.at(-1).projects[0].unknownReason, '근거가 기사뿐');
});
