import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { eumGosiSearch, eumGosiDetUrl, projectLinks, cityOf } from '../site/lib/projectLinks.mjs';
import { EUM_LAND, EUM_HEARING, ordinanceUrl } from '../site/lib/landAnalysis.mjs';
import { validateProject } from '../site/lib/infoModel.mjs';

const ontology = JSON.parse(readFileSync(new URL('../content/info/ontology.json', import.meta.url)));

test('eumGosiSearch: 토지이음 고시 목록 POST 양식(EUC-KR)', () => {
  assert.deepEqual(eumGosiSearch('광명시흥 공공주택'), {
    action: 'https://www.eum.go.kr/web/gs/gv/gvGosiList.jsp',
    charset: 'EUC-KR',
    fields: { zonenm: '광명시흥 공공주택', pageNo: '1', listSize: '50' },
  });
  assert.equal(eumGosiSearch(''), null);
  assert.equal(eumGosiSearch('  '), null);
});

test('eumGosiDetUrl: 고시 상세 주소(GET)', () => {
  assert.equal(eumGosiDetUrl(646408), 'https://www.eum.go.kr/web/gs/gv/gvGosiDet.jsp?seq=646408');
  assert.equal(eumGosiDetUrl('abc'), null);
});

test('cityOf: 시군구 첫 시·군 이름', () => {
  assert.equal(cityOf({ region: { sigungu: '광명시·시흥시' } }), '광명시');
  assert.equal(cityOf({ region: { sigungu: '수원시 권선구' } }), '수원시');
  assert.equal(cityOf({ region: {} }), '');
});

const project = {
  id: 'p', name: '시험지구', region: { sido: '경기도', sigungu: '화성시' },
  eum: { query: '화성봉담3', checked: '2026-12-15', note: '다른 지구도 함께 나옴' },
  notices: [
    { date: '2025-12-31', stage: 'designation', title: '지정 변경(1차)', url: 'https://www.eum.go.kr/web/gs/gv/gvGosiDet.jsp?seq=1' },
    { date: '2026-11-06', stage: 'designation', title: '지정 변경(2차)', url: 'https://www.eum.go.kr/web/gs/gv/gvGosiDet.jsp?seq=1' },
    { date: '2026-03-01', stage: 'notice', title: '보상계획 공고' }, // url 없음 → 빠짐
  ],
  recognition: { date: '2022-12-20', notice: '국토교통부 고시 제2022-755호', url: 'https://www.eum.go.kr/web/gs/gv/gvGosiDet.jsp?seq=2', confidence: 'official', basis: 'x' },
  permitZone: { name: '3차 신규 공공택지', from: '2023-09-05', to: '2028-09-04', url: 'https://gris.gg.go.kr/x', confidence: 'official' },
};

test('projectLinks: 묶음 3개(토지이음·고시·공고 원문·조례), 순서', () => {
  const g = projectLinks(project);
  assert.deepEqual(g.map((x) => x.id), ['eum', 'notices', 'ordinance']);
  const eum = g[0].links;
  assert.equal(eum[0].form.fields.zonenm, '화성봉담3');
  assert.equal(eum[0].note, '다른 지구도 함께 나옴');
  assert.deepEqual(eum.slice(1).map((l) => l.url), [EUM_LAND, EUM_HEARING]);
  assert.deepEqual(g[2].links.map((l) => l.url), [ordinanceUrl('화성시 도시계획 조례'), ordinanceUrl('화성시 건축 조례')]);
});

test('projectLinks: 고시·공고 원문은 최신순, 같은 주소는 한 번만(최신 것)', () => {
  const n = projectLinks(project).find((x) => x.id === 'notices').links;
  assert.deepEqual(n.map((l) => l.date), ['2026-11-06', '2023-09-05', '2022-12-20']);
  assert.equal(n[0].label, '지정 변경(2차)');
  assert.match(n[1].label, /토지거래허가구역/);
  assert.match(n[2].label, /사업인정.*제2022-755호/);
  const urls = projectLinks(project).flatMap((x) => x.links.map((l) => l.url).filter(Boolean));
  assert.equal(new Set(urls).size, urls.length);
});

test('projectLinks: 후보지 링크, 검색어·시군 없으면 그 묶음은 빠짐', () => {
  const g = projectLinks({ id: 'c', name: '후보', region: {}, candidate: { date: '2026-10-29', title: '후보지 발표', url: 'https://www.korea.kr/x' } });
  assert.deepEqual(g.map((x) => x.id), ['eum', 'notices']);
  assert.equal(g[0].links.some((l) => l.form), false);
  assert.deepEqual(g[1].links, [{ label: '후보지 발표', url: 'https://www.korea.kr/x', date: '2026-10-29' }]);
});

test('validateProject: eum 칸 검사', () => {
  const base = { id: 'x', name: 'X' };
  assert.deepEqual(validateProject({ ...base, eum: { query: '광명', checked: '2026-12-15' } }, ontology), []);
  assert.deepEqual(validateProject({ ...base, eum: { query: ' ', checked: '2026-12-15' } }, ontology), ['eum.query 없음']);
  assert.deepEqual(validateProject({ ...base, eum: { query: '광명', checked: '2026-12' } }, ontology), ['eum.checked 형식']);
});

test('모든 지구 JSON에 eum.query가 있다', () => {
  const dir = new URL('../content/info/projects/', import.meta.url);
  const files = readdirSync(dir).filter((f) => f.endsWith('.json'));
  for (const f of files) assert.ok(JSON.parse(readFileSync(new URL(f, dir))).eum?.query, f);
});
