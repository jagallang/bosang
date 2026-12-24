// 같은 사업이 두 id로 들어온 것을 합친 뒤, 수집기가 옛 id로 다시 만들지 않게 하는 별칭
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { resolveId, mergeInto, rowToNotice } from '../scripts/collect/merge.mjs';

test('별칭: 옛 id → 합친 id, 별칭이 없으면 그대로, 고리는 끊는다', () => {
  const a = { 'p-yhsf4n': 'bucheon-wonmi', x: 'y', y: 'x' };
  assert.equal(resolveId('p-yhsf4n', a), 'bucheon-wonmi');
  assert.equal(resolveId('p-new', a), 'p-new');
  assert.ok(['x', 'y'].includes(resolveId('x', a)));
});

test('합친 지구에 옛 id 행이 다시 와도 같은 공고는 한 번만', () => {
  const target = { id: 'bucheon-wonmi', name: '부천 원미 도심 공공주택 복합지구', notices: [{ date: '2026-05-28', stage: 'plan', title: '경기 부천 원미 도심 공공주택 복합지구 보상계획공고', url: 'u' }] };
  const item = rowToNotice({ project_id: 'p-yhsf4n', project_name: '경기 부천 원미 도심 공공주택 복합지구', date: '2026-05-28', stage: 'plan', title: '경기 부천 원미 도심 공공주택 복합지구 보상계획공고', url: 'u', source: 'lh-comp' });
  const id = resolveId(item.projectId, { 'p-yhsf4n': 'bucheon-wonmi' });
  const merged = mergeInto(target, { ...item, projectId: id });
  assert.equal(merged.id, 'bucheon-wonmi');
  assert.equal(merged.notices.length, 1);
});

test('저장소의 별칭 파일: 옛 id 파일은 없고, 합친 id 파일은 있다', () => {
  const p = new URL('../content/info/aliases.json', import.meta.url);
  const a = JSON.parse(readFileSync(p, 'utf8'));
  for (const [from, to] of Object.entries(a).filter(([k]) => !k.startsWith('_'))) {
    assert.equal(existsSync(new URL(`../content/info/projects/${from}.json`, import.meta.url)), false, from);
    assert.equal(existsSync(new URL(`../content/info/projects/${to}.json`, import.meta.url)), true, to);
  }
});
