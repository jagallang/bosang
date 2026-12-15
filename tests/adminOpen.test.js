import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, existsSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { findAuctionLeaks, ADMIN_OPEN_FILES } from '../scripts/lib/distGuard.mjs';
import { adminOpen, writeAdmin } from '../scripts/lib/adminPublish.mjs';

const tmp = () => mkdtempSync(join(tmpdir(), 'admin-'));

test('adminOpen: collect.config.json publish.adminOpen이 true일 때만 켜진다', () => {
  for (const [cfg, want] of [[{ publish: { adminOpen: true } }, true], [{ publish: { adminOpen: false } }, false], [{}, false], [{ publish: { adminOpen: 'yes' } }, false]]) {
    const r = tmp();
    writeFileSync(join(r, 'collect.config.json'), JSON.stringify(cfg));
    assert.equal(adminOpen(r), want, JSON.stringify(cfg));
  }
  assert.equal(adminOpen(tmp()), false); // 설정 파일 없음
});

test('writeAdmin: 공개면 data.json 평문, 아니면 vault.json 암호문, 비밀번호도 없으면 안 만듦', async () => {
  const d = tmp();
  const data = { items: [{ name: '공매 물건' }] };
  assert.equal(await writeAdmin(d, 'gongmae', data, { open: true }), 'open');
  assert.deepEqual(JSON.parse(readFileSync(join(d, 'gongmae', 'data.json'), 'utf8')), data);
  assert.equal(existsSync(join(d, 'gongmae', 'vault.json')), false);

  const e = tmp();
  assert.equal(await writeAdmin(e, 'market', data, { open: false, password: 'correct-horse-9', iterations: 1000 }), 'sealed');
  assert.ok(!readFileSync(join(e, 'market', 'vault.json'), 'utf8').includes('공매 물건'));
  assert.equal(existsSync(join(e, 'market', 'data.json')), false);

  const f = tmp();
  assert.equal(await writeAdmin(f, 'auction', data, { open: false }), null);
  assert.equal(existsSync(join(f, 'auction')), false);
});

test('배포본 검사: 관리자 평문 자료는 허용 목록에 있을 때만 통과', () => {
  assert.deepEqual(ADMIN_OPEN_FILES, ['auction/data.json', 'gongmae/data.json', 'market/data.json']);
  const d = tmp();
  for (const f of ADMIN_OPEN_FILES) { mkdirSync(join(d, f.split('/')[0]), { recursive: true }); writeFileSync(join(d, f), '{"items":[]}'); }
  assert.equal(findAuctionLeaks(d).length, 3); // 잠금 모드: 평문 관리자 자료는 실패
  assert.deepEqual(findAuctionLeaks(d, { allow: ADMIN_OPEN_FILES }), []); // 공개 모드: 통과
  writeFileSync(join(d, 'x.js'), 'var a="2026타경1234"');
  assert.equal(findAuctionLeaks(d, { allow: ADMIN_OPEN_FILES }).length, 1); // 다른 검사는 그대로
});
