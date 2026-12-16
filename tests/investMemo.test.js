import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { validateProject } from '../site/lib/infoModel.mjs';
import { investMemos } from '../scripts/lib/marketVault.mjs';
import { findAuctionLeaks, ADMIN_OPEN_FILES } from '../scripts/lib/distGuard.mjs';

const ontology = JSON.parse(readFileSync(new URL('../content/info/ontology.json', import.meta.url)));
const memo = { text: '보상 전', by: 'LK', source: '시트', checked: '2026-12-15' };

test('validateProject: investMemo는 글이 있고 확인일이 YYYY-MM-DD', () => {
  const v = (m) => validateProject({ id: 'x', name: 'X', investMemo: m }, ontology);
  assert.deepEqual(v(memo), []);
  assert.deepEqual(v({ ...memo, text: ' ' }), ['investMemo.text 없음']);
  assert.deepEqual(v({ ...memo, checked: '2026-12' }), ['investMemo.checked 형식']);
});

test('investMemos: 메모가 있는 지구만 id로 묶는다', () => {
  assert.deepEqual(investMemos([{ id: 'a', investMemo: memo }, { id: 'b' }]), { a: { text: '보상 전', by: 'LK', checked: '2026-12-15' } });
});

test('지구 자료: 메모 28곳', () => {
  const dir = new URL('../content/info/projects/', import.meta.url);
  const all = readdirSync(dir).filter((f) => f.endsWith('.json')).map((f) => JSON.parse(readFileSync(new URL(f, dir))));
  assert.equal(Object.keys(investMemos(all)).length, 28);
});

test('distGuard: 공개 페이지에 메모 자료가 실리면 걸리고, 코드 속 이름은 통과', () => {
  const d = mkdtempSync(join(tmpdir(), 'memo-'));
  mkdirSync(join(d, 'market'));
  writeFileSync(join(d, 'market/data.json'), JSON.stringify({ memos: { a: memo } }));
  writeFileSync(join(d, 'code.js'), 'const m=p.investMemo;m&&e.push("investMemo.text 없음")');
  assert.deepEqual(findAuctionLeaks(d, { allow: ADMIN_OPEN_FILES }), []);
  writeFileSync(join(d, 'page.html'), `<script>self.push("${JSON.stringify({ investMemo: memo }).replace(/"/g, '\\"')}")</script>`);
  writeFileSync(join(d, 'info.json'), JSON.stringify({ investMemo: memo }));
  assert.equal(findAuctionLeaks(d, { allow: ADMIN_OPEN_FILES }).length, 2);
});
