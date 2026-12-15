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
