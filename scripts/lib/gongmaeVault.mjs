// 빌드 때 보상공매 화면 자료(온비드·금융위 공매 물건 + 온비드 통계)를 비밀번호로 암호화해 dist/gongmae/vault.json에 넣는다
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { seal } from '../../site/lib/vault.mjs';
import { parseSimpleCsv } from '../../site/lib/gongmaeStats.mjs';
import { cleanItemText } from '../collect/lib/mojibake.mjs';

/** 보상공매 화면에 싣는 공매 출처 (법원 경매로 직접 넣은 물건은 보상경매 화면에만) */
export const GONGMAE_SOURCES = ['온비드', '금융위 공매자산'];

export function gongmaeData(root) {
  const real = join(root, 'tools', 'auction', 'data', 'items.json');
  const sample = join(root, 'tools', 'auction', 'data', 'items.sample.json');
  const isReal = existsSync(real);
  const all = JSON.parse(readFileSync(isReal ? real : sample, 'utf8'));
  // 실제 물건 파일에서는 공매 물건(온비드·금융위)만. 깨진 글자는 되돌리고, 못 되돌리면 비운다
  const items = isReal ? all.filter((x) => GONGMAE_SOURCES.includes(x.source)).map((x) => cleanItemText(x)) : all;
  const csv = (name) => {
    const p = join(root, 'content', 'onbid', `${name}.csv`);
    return existsSync(p) ? parseSimpleCsv(readFileSync(p, 'utf8')) : [];
  };
  const data = {
    source: isReal ? `공매 물건 (items.json — ${GONGMAE_SOURCES.map((k) => `${k} ${items.filter((x) => x.source === k).length}건`).join(' · ')})` : '예시 물건 (items.json을 만들면 그 안의 온비드·금융위 공매 물건을 씁니다)',
    sealedAt: new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10),
    items,
    stats: { use: csv('use'), region: csv('region'), monthly: csv('monthly') },
  };
  const sampleProject = join(root, 'tools', 'auction', 'data', 'projects.sample.json');
  if (!isReal && existsSync(sampleProject)) data.projects = [JSON.parse(readFileSync(sampleProject, 'utf8'))];
  return data;
}

export async function writeGongmaeVault(root, dist, password, { log = console.log } = {}) {
  if (!password) { log('ℹ AUCTION_PASSWORD 없음 → 보상공매도 아무도 못 엽니다'); return null; }
  const data = gongmaeData(root);
  mkdirSync(join(dist, 'gongmae'), { recursive: true });
  writeFileSync(join(dist, 'gongmae', 'vault.json'), JSON.stringify(await seal(data, password)));
  log(`✓ 보상공매 금고: 물건 ${data.items.length}건 · 통계 ${data.stats.use.length + data.stats.region.length + data.stats.monthly.length}행 암호화`);
  return data;
}
