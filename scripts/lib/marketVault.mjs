// 빌드 때 시장 대시보드 자료를 비밀번호로 암호화해 dist/market/vault.json에 넣는다 (관리자 전용 /market/)
// 공매: tools/auction/data/items.json 의 금융위 공매자산 물건을 시군구별로 요약한다(물건 원본은 후보 상위만).
// 외부 지표: tools/market/data/<id>.json 이 있으면 싣고, 없으면 '연결 전'으로 둔다.
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { seal } from '../../site/lib/vault.mjs';
import { buildGongmae, FEEDS } from '../../site/lib/marketStats.mjs';
import { cleanText } from '../collect/lib/mojibake.mjs';

const TEXT = ['sido', 'sigungu', 'address', 'name', 'landUse', 'status', 'org'];
const kst = () => new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10);

function loadProjects(root) {
  const dir = join(root, 'content', 'info', 'projects');
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((f) => f.endsWith('.json')).map((f) => {
    try { return JSON.parse(readFileSync(join(dir, f), 'utf8')); } catch { return null; }
  }).filter(Boolean);
}

export function marketData(root, { today = kst() } = {}) {
  const real = join(root, 'tools', 'auction', 'data', 'items.json');
  const all = existsSync(real) ? JSON.parse(readFileSync(real, 'utf8')) : [];
  const items = all.filter((x) => x.source === '금융위 공매자산').map((x) => {
    const y = { ...x };
    for (const k of TEXT) y[k] = cleanText(x[k]);
    y.contact = { name: cleanText(x.contact?.name), tel: cleanText(x.contact?.tel) };
    return y;
  });
  const feeds = FEEDS.map((f) => {
    const p = join(root, 'tools', 'market', 'data', `${f.id}.json`);
    return existsSync(p) ? { ...f, data: JSON.parse(readFileSync(p, 'utf8')) } : { ...f, data: null };
  });
  return { sealedAt: today, gongmae: buildGongmae(items, loadProjects(root), { today }), feeds };
}

export async function writeMarketVault(root, dist, password, { log = console.log } = {}) {
  if (!password) { log('ℹ AUCTION_PASSWORD 없음 → 시장 대시보드도 아무도 못 엽니다'); return null; }
  const data = marketData(root);
  mkdirSync(join(dist, 'market'), { recursive: true });
  writeFileSync(join(dist, 'market', 'vault.json'), JSON.stringify(await seal(data, password)));
  log(`✓ 시장 대시보드 금고: 공매 ${data.gongmae.total}건 요약 · 외부 지표 ${data.feeds.filter((f) => f.data).length}/${data.feeds.length}개 연결`);
  return data;
}
