import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  currentStage, openDeadlines, projectSummary, sortSummaries, findProjectsByParcel, normalizeAddress, validateProject, articleUrl,
} from '../site/lib/infoModel.mjs';
import { parseCsv, rowToNotice, mergeInto } from '../scripts/collect/merge.mjs';

const ontology = JSON.parse(readFileSync(new URL('../content/info/ontology.json', import.meta.url)));
const prj = {
  id: 'x', name: '테스트지구',
  notices: [
    { date: '2026-03-10', stage: 'designation', title: '지정' },
    { date: '2026-11-16', stage: 'plan', title: '보상계획', period: { from: '2026-11-16', to: '2026-12-04' } },
    { date: '2026-09-01', stage: 'survey', title: '조사' },
  ],
  parcels: [{ pnu: '4199910100100010000', address: '예시시 예시동 1-0번지' }],
};

test('온톨로지: 7단계, 순서·조문이 빠짐없다', () => {
  assert.equal(ontology.stages.length, 7);
  ontology.stages.forEach((s, i) => { assert.equal(s.order, i + 1); assert.ok(s.articles.length); });
  assert.match(articleUrl(ontology.law, '15'), /제15조$/);
});

test('현재 단계는 가장 많이 나아간 고시, 기한은 남은 날수', () => {
  assert.equal(currentStage(prj, ontology).id, 'plan');
  const d = openDeadlines(prj, '2026-11-21');
  assert.equal(d.length, 1);
  assert.equal(d[0].daysLeft, 13);
  assert.equal(openDeadlines(prj, '2026-12-05').length, 0);
});

test('목록 정렬: 기한 임박 → 최근 고시', () => {
  const a = projectSummary(prj, ontology, '2026-11-21');
  const b = projectSummary({ id: 'y', name: 'y', notices: [{ date: '2026-11-20', stage: 'survey', title: 't' }] }, ontology, '2026-11-21');
  const c = projectSummary({ id: 'z', name: 'z', notices: [{ date: '2025-01-01', stage: 'survey', title: 't' }] }, ontology, '2026-11-21');
  assert.deepEqual(sortSummaries([c, b, a]).map((s) => s.id), ['x', 'y', 'z']);
  assert.equal(a.lastNotice.title, '보상계획');
});

test('필지 매칭: PNU 우선, 없으면 지번 주소', () => {
  assert.equal(findProjectsByParcel([prj], { pnu: '41999-10100-1-0001-0000' })[0].by, 'pnu');
  assert.equal(findProjectsByParcel([prj], { address: '예시시 예시동 1' })[0].by, 'address');
  assert.equal(findProjectsByParcel([prj], { pnu: '4199910100100099999' }).length, 0);
  assert.equal(normalizeAddress('예시동 산 12-0번지'), '예시동산12');
});

test('검증: 알 수 없는 단계와 기간 역전을 잡는다', () => {
  const errs = validateProject({ id: 'Bad Id', name: '', notices: [{ date: '2026-1-1', stage: 'zzz', period: { from: '2026-02-01', to: '2026-01-01' } }] }, ontology);
  assert.equal(errs.length, 5);
});

test('수집: CSV → 고시, 같은 고시는 한 번만, 빈 메타만 채움', () => {
  const rows = parseCsv('﻿project_id,project_name,type,operator,sido,sigungu,date,stage,title,url,period_from,period_to\n'
    + 'x,새이름,택지,"시행자, 공사",경기도,예시시,2026-11-16,plan,보상계획,,2026-11-16,2026-12-04\n');
  assert.equal(rows[0].operator, '시행자, 공사');
  const item = rowToNotice(rows[0]);
  const merged = mergeInto(prj, item);
  assert.equal(merged.notices.length, 3, '같은 날짜·제목은 중복으로 보고 추가하지 않음');
  assert.equal(merged.name, '테스트지구', '기존 이름 유지');
  assert.equal(merged.operator, '시행자, 공사', '빈 값은 채움');
  assert.equal(prj.operator, undefined, '원본은 바꾸지 않음');
  const fresh = mergeInto(undefined, item);
  assert.equal(fresh.id, 'x');
  assert.deepEqual(fresh.notices[0].period, { from: '2026-11-16', to: '2026-12-04' });
});

test('실제 데이터 파일 모두 검증 통과', async () => {
  const { readdirSync } = await import('node:fs');
  const dir = new URL('../content/info/projects/', import.meta.url);
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.json'))) {
    assert.deepEqual(validateProject(JSON.parse(readFileSync(new URL(f, dir))), ontology), [], f);
  }
});

test('시각화: 지역 필터·단계별 수·일정표', async () => {
  const { filterByRegion, stageCounts, timelineRows, projectSummary } = await import('../site/lib/infoModel.mjs');
  const today = '2026-12-14';
  const a = projectSummary({ id: 'a', name: 'A', region: { sido: '경기도', sigungu: '화성시' },
    notices: [{ date: '2023-05-01', stage: 'designation', title: '지정' }, { date: '2026-07-01', stage: 'negotiation', title: '협의' }],
    outlook: { text: 't', steps: [{ month: '2027-12', label: '착공' }] } }, ontology, today);
  const b = projectSummary({ id: 'b', name: 'B', region: { sido: '대전광역시', sigungu: '유성구' },
    candidate: { date: '2026-10-29', title: '후보지 발표' } }, ontology, today);
  assert.equal(b.candidate, true);
  assert.equal(b.lastNotice.date, '2026-10-29', '후보지는 발표일을 최근 고시로');
  assert.deepEqual(filterByRegion([a, b], 'capital').map((x) => x.id), ['a']);
  assert.deepEqual(filterByRegion([a, b], 'local').map((x) => x.id), ['b']);
  const c = stageCounts([a, b], ontology);
  assert.equal(c[0].id, 'candidate');
  assert.equal(c.find((x) => x.id === 'negotiation').count, 1);
  assert.equal(c.length, ontology.stages.length + 1, '0곳인 단계도 남김');
  const tl = timelineRows([a, b], today);
  assert.equal(tl.rows[0].id, 'a', '단계가 나아간 지구가 위');
  assert.equal(tl.rows[0].hidden, 1, '2024년 전 고시는 축에서 빼고 셈');
  assert.ok(tl.rows[0].plan[0].x > tl.today && tl.rows[0].plan[0].x <= 1);
  assert.ok(tl.years.some((y) => y.year === 2027));
});

test('outlook·candidate 검증', () => {
  assert.deepEqual(validateProject({ id: 'x', name: 'X', outlook: { steps: [{ month: '2027-7', label: '' }] } }, ontology),
    ['outlook.steps[0].month 형식(YYYY-MM)', 'outlook.steps[0].label 없음']);
});

test('열람 기한은 D-day 대신 날짜로: 2026.12.20.(일)까지', async () => {
  const { untilText } = await import('../site/lib/infoModel.mjs');
  assert.equal(untilText('2026-12-20'), '2026.12.20.(일)까지');
  assert.equal(untilText('2027-01-04'), '2027.1.4.(월)까지');
  assert.equal(untilText(''), '');
  assert.equal(untilText(undefined), '');
});
