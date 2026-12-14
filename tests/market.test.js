import { test } from 'node:test';
import assert from 'node:assert/strict';
import { repairMojibake, cleanText } from '../scripts/collect/lib/mojibake.mjs';
import { regionOf, projectRegions, buildGongmae, inScope, summarize, lastChange, scoreItem } from '../site/lib/marketStats.mjs';

test('글자 깨짐: 되돌릴 수 있는 것은 되돌리고, U+FFFD가 있으면 비운다', () => {
  assert.equal(repairMojibake('寃쎌긽遺곷룄'), '경상북도'); // 확장 한글(긽·곷·룄) 포함
  assert.equal(repairMojibake('以묎뎄'), '중구');
  assert.equal(repairMojibake('경기도 평택시'), '경기도 평택시');
  assert.equal(repairMojibake('미준공건축물 有'), '미준공건축물 有'); // 원래 한자는 그대로
  assert.equal(repairMojibake('寃쎄린�룄'), null);
  assert.equal(cleanText('寃쎄린�룄'), '');
});

test('지역: 시도 칸이 비면 주소에서 찾는다', () => {
  assert.deepEqual(regionOf({ sido: '', sigungu: '', address: '인천광역시 옹진군 영흥면 내리 210-32' }), { sido: '인천', sigungu: '옹진군' });
  assert.deepEqual(regionOf({ sido: '경기도', sigungu: '수원시', address: '' }), { sido: '경기', sigungu: '수원시' });
  assert.deepEqual(regionOf({ sido: '', sigungu: '', address: '알 수 없음' }), { sido: '미상', sigungu: '미상' });
});

const it = (o) => ({ source: '금융위 공매자산', landUse: '토지 / 대', appraisal: 1e9, areaM2: 100, minRatio: 50, failCount: 3, noticeDate: '2026-03-01', basDt: '2026-12-12', ...o });

test('공직자 원칙: 사업지구가 있는 시군구 물건은 점수에서 빠진다', () => {
  const projects = [{ name: '가짜지구', region: { sido: '경기도', sigungu: '의왕시' } }];
  assert.ok(projectRegions(projects).has('경기 의왕시'));
  const g = buildGongmae([
    it({ sido: '경기도', sigungu: '의왕시', address: '경기도 의왕시 가' }),
    it({ sido: '경기도', sigungu: '안성시', address: '경기도 안성시 나' }),
  ], projects, { today: '2026-12-14' });
  assert.equal(g.excluded, 1);
  assert.equal(g.cands.length, 1);
  assert.equal(g.cands[0].sigungu, '안성시');
  assert.deepEqual(g.rows.find((r) => r.sigungu === '의왕시').project, ['가짜지구']);
});

test('점수: 70% 넘거나 지분·감정가 없음은 후보가 아니다', () => {
  const o = { year: 2026, excluded: false };
  assert.equal(scoreItem(it({ minRatio: 80 }), o), null);
  assert.equal(scoreItem(it({ share: true }), o), null);
  assert.equal(scoreItem(it({ appraisal: null }), o), null);
  assert.equal(scoreItem(it({}), o), 50 + 20 + 10);
  assert.equal(scoreItem(it({}), { year: 2026, excluded: true }), 'excluded');
});

test('범위와 요약: 수도권은 서울·경기·인천', () => {
  const g = buildGongmae([
    it({ address: '서울특별시 중랑구 가', sido: '', sigungu: '' }),
    it({ address: '경상북도 예천군 가', sido: '', sigungu: '', minRatio: 90 }),
  ], [], { today: '2026-12-14' });
  const cap = g.rows.filter((r) => inScope(r.sido, '수도권'));
  assert.equal(cap.length, 1);
  assert.equal(summarize(cap).low, 1);
  assert.equal(summarize(g.rows).count, 2);
});

test('지표 변화: 마지막 값과 직전 대비', () => {
  assert.deepEqual(lastChange([{ x: '2026-10', y: 100 }, { x: '2026-11', y: 110 }]), { x: '2026-11', value: 110, diff: 10, pct: 10 });
  assert.equal(lastChange([]), null);
});
