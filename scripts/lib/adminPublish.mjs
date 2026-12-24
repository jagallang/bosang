// 관리자 자료(보상경매·보상공매·시장) 내보내기: 금고(vault.json, 암호화) 또는 공개(data.json, 평문)
// 공개 여부는 collect.config.json의 publish.adminOpen 한 줄로 정한다(카드 #7, LK 결정 2026-12-15:
// 개발 중 미리보기는 잠금 없이 공개, 나중에 false로 바꿔 다시 잠금). 어디에 둘지는 카드 #16.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { seal } from '../../site/lib/vault.mjs';

export function adminOpen(root) {
  const p = join(root, 'collect.config.json');
  if (!existsSync(p)) return false;
  return JSON.parse(readFileSync(p, 'utf8')).publish?.adminOpen === true;
}

/** dist/<dir>/data.json(공개) 또는 dist/<dir>/vault.json(잠금). 둘 다 못 하면 null */
export async function writeAdmin(dist, dir, data, { open = false, password, iterations } = {}) {
  if (!open && !password) return null;
  mkdirSync(join(dist, dir), { recursive: true });
  if (open) {
    writeFileSync(join(dist, dir, 'data.json'), JSON.stringify(data));
    return 'open';
  }
  writeFileSync(join(dist, dir, 'vault.json'), JSON.stringify(await seal(data, password, iterations ? { iterations } : undefined)));
  return 'sealed';
}
