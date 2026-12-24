import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { analyzeLand, classifyZones, permitStatus, saleKind, ordinanceUrl, STEPS } from '../site/lib/landAnalysis.mjs';
import { scoreItem } from '../site/lib/marketStats.mjs';
import { validateProject } from '../site/lib/infoModel.mjs';

const ontology = JSON.parse(readFileSync(new URL('../content/info/ontology.json', import.meta.url)));
const project = {
  id: 'p', name: '시험지구', region: { sido: '경기도', sigungu: '화성시' },
  notices: [{ date: '2022-12-20', stage: 'designation', title: '지정' }],
  recognition: { date: '2022-12-20', confidence: 'official', basis: 'x' },
  permitZone: { name: '시험 허가구역', from: '2023-09-05', to: '2028-09-04', confidence: 'official' },
};

test('지역지구 나누기: 용도지역·도시계획시설·허가구역·규제, 접함은 뺀다', () => {
  const c = classifyZones([
    { name: '생산관리지역', relation: '포함' }, { name: '소로2류(폭 8m~10m)', relation: '저촉' },
    { name: '토지거래계약에관한허가구역', relation: '포함' }, { name: '개발제한구역', relation: '포함' },
    { name: '중로1류', relation: '접함' },
  ]);
  assert.deepEqual(c.useArea, ['생산관리지역']);
  assert.equal(c.facility.length, 1);
  assert.ok(c.permit);
  assert.equal(c.limits.length, 1);
});

test('허가구역 기간 판정', () => {
  assert.equal(permitStatus(project, '2026-12-15').state, 'in');
  assert.equal(permitStatus(project, '2028-09-05').state, 'expired');
  assert.equal(permitStatus(project, '2023-01-01').state, 'before');
  assert.equal(permitStatus({ permitZone: { confidence: 'unknown' } }, '2026-12-15').state, 'unknown');
  assert.equal(permitStatus({ permitZone: { asOf: '2026-10-29', confidence: 'news' } }, '2026-12-15').approx, true);
});

test('매각 종류: 타경은 법원 경매, 온비드는 공매', () => {
  assert.equal(saleKind({ case: '2026타경123' }), 'court');
  assert.equal(saleKind({ source: '온비드' }), 'public');
  assert.equal(saleKind({}), 'unknown');
});

test('단계별 분석: 8단계 순서, 허가구역·사업인정 판정, 조례 링크', () => {
  const it = { address: '경기도 화성시 봉담읍 상리 1', case: '2026타경1', landUse: '답', share: true,
    appraisal: 100_000_000, minPrice: 49_000_000, zoning: { checkedAt: '2026-12-15', zones: [{ name: '생산녹지지역', relation: '포함' }] } };
  const s = analyzeLand({ item: it, hit: { project, by: 'pnu' }, acquireDate: '2026-12-20', ontology });
  assert.deepEqual(s.map((x) => x.id), STEPS.map(([k]) => k));
  const by = Object.fromEntries(s.map((x) => [x.id, x]));
  assert.equal(by.eum.status, 'ok');
  assert.equal(by.project.status, 'warn', '사업인정 뒤 취득');
  assert.equal(by.permit.status, 'warn');
  assert.ok(by.permit.findings.some((t) => t.includes('제14조제2항')), '경매 면제 안내');
  assert.ok(by.ordinance.links[0].url.includes(encodeURIComponent('화성시 도시계획 조례')));
  assert.ok(by.rights.findings.some((t) => t.includes('지분')) && by.rights.findings.some((t) => t.includes('농취증')));
  assert.equal(by.price.summary, '감정가 대비 49%');
  const none = analyzeLand({ item: { address: '어딘가 1' } });
  assert.equal(none.find((x) => x.id === 'eum').status, 'todo');
});

test('자치법규 검색 주소', () => {
  assert.ok(ordinanceUrl('당진시 도시계획 조례').startsWith('https://www.law.go.kr/ordinSc.do?'));
});

test('점수: 도시계획시설·사업인정 전·허가구역 가점과 이유 문장', () => {
  const it = { minRatio: 40, appraisal: 100_000_000, landUse: '토지 / 답', saleDate: '2021-06-01',
    zoning: { zones: [{ name: '중로2류', relation: '저촉' }] } };
  const before = scoreItem(it, { year: 2026, parcelProject: project.name, project: { ...project, permitZone: { name: 'x', from: '2021-01-01', to: '2030-01-01', confidence: 'official' } } });
  assert.ok(before.reasons.some((r) => r.startsWith('도시계획시설 결정')));
  assert.ok(before.reasons.some((r) => r.includes('사업인정 전')));
  assert.ok(before.reasons.some((r) => r.startsWith('토지거래허가구역 안')));
  assert.ok(before.warnings.some((r) => r.startsWith('허가구역')));
  const plain = scoreItem({ ...it, zoning: null }, { year: 2026 });
  assert.ok(before.score > plain.score);
});

test('실제 데이터: 모든 지구 permitZone 형식', () => {
  const dir = new URL('../content/info/projects/', import.meta.url);
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.json'))) {
    const p = JSON.parse(readFileSync(new URL(f, dir)));
    assert.ok(p.permitZone, `${p.id}: permitZone 없음`);
    const e = validateProject(p, ontology).filter((x) => x.startsWith('permitZone'));
    assert.deepEqual(e, [], `${p.id}: ${e.join(', ')}`);
  }
});

test('브이월드 실제 응답(2026-12-16): 두 필지의 지역지구를 읽고 나눈다 (카드 #4)', async () => {
  const { readFileSync } = await import('node:fs');
  const { parseLandUse } = await import('../scripts/collect/sources/vworld.mjs');
  const load = (f) => parseLandUse(JSON.parse(readFileSync(new URL(`./fixtures/vworld/${f}.json`, import.meta.url), 'utf8')));
  const sambong = load('landuse-sambong-715');
  assert.deepEqual(sambong.map((z) => z.name).sort(), ['가축사육제한구역', '광구', '생산관리지역']);
  assert.ok(sambong.every((z) => z.relation === '포함'));
  assert.deepEqual(classifyZones(sambong).useArea, ['생산관리지역']);
  const seondu = classifyZones(load('landuse-seondu-1053'));
  assert.deepEqual(seondu.useArea, ['계획관리지역']);
  assert.equal(seondu.permit, false);
});

test('classifyZones: 실제 이름 — 도로(소로2류)는 시설, 토지거래계약에관한허가구역은 허가', () => {
  const c = classifyZones(['생산관리지역', '소로2류(폭 8m~10m)', '토지거래계약에관한허가구역'].map((name) => ({ name, relation: '포함' })));
  assert.deepEqual(c.useArea, ['생산관리지역']);
  assert.deepEqual(c.facility, ['소로2류(폭 8m~10m)(포함)']);
  assert.equal(c.permit, true);
});
