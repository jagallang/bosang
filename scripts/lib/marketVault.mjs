// 빌드 때 시장 대시보드 자료를 비밀번호로 암호화해 dist/market/vault.json에 넣는다 (관리자 전용 /market/)
// 공매: tools/auction/data/items.json 의 금융위 공매자산 물건을 시군구별로 요약한다(물건 원본은 후보 상위만).
// 외부 지표: tools/market/data/<id>.json 이 있으면 싣고, 없으면 '연결 전'으로 둔다.
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { writeAdmin } from './adminPublish.mjs';
import { buildGongmae, FEEDS } from '../../site/lib/marketStats.mjs';
import { cleanItemText } from '../collect/lib/mojibake.mjs';
import { attachComps, codesByRegion } from '../../site/lib/landComps.mjs';
import { CAPITAL_LAWD, OLD_REGION_CODES } from '../collect/sources/rtms.mjs';
import { openDb, landTradesSince } from './db.mjs';
import { officialPriceFeed } from '../../site/lib/priceIndex.mjs';

/** 후보마다 토지 실거래 시세 한 줄을 붙인다. DB(data/bosang.db)가 없으면 '거래 자료 없음'으로 */
function withComps(root, g, today) {
  let dbPath = 'data/bosang.db';
  try { dbPath = JSON.parse(readFileSync(join(root, 'collect.config.json'), 'utf8')).market?.rtms?.db || dbPath; } catch { /* 기본값 */ }
  const index = { ...OLD_REGION_CODES, ...codesByRegion(CAPITAL_LAWD) };
  const codes = [...new Set(g.cands.flatMap((c) => index[`${c.sido} ${c.sigungu}`] || []))];
  let trades = [];
  if (existsSync(join(root, dbPath))) {
    const db = openDb(join(root, dbPath));
    try { trades = landTradesSince(db, codes, `${+today.slice(0, 4) - 2}${today.slice(4)}`); } finally { db.close(); }
  }
  return { ...g, cands: attachComps(g.cands, trades, { index, asOf: today }), compsTrades: trades.length };
}

const kst = () => new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10);

function loadProjects(root) {
  const dir = join(root, 'content', 'info', 'projects');
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((f) => f.endsWith('.json')).map((f) => {
    try { return JSON.parse(readFileSync(join(dir, f), 'utf8')); } catch { return null; }
  }).filter(Boolean);
}

function provisionalMonths(root) {
  try { const n = JSON.parse(readFileSync(join(root, 'collect.config.json'), 'utf8')).market?.provisionalMonths; return Number.isInteger(n) && n >= 0 ? n : 2; } catch { return 2; }
}

function loadWeights(root) {
  try { return JSON.parse(readFileSync(join(root, 'collect.config.json'), 'utf8')).market?.score || {}; } catch { return {}; }
}

/** 지구별 투자 메모(카드 #18). 투자 의견이라 공개 화면이 아니라 관리자 자료에만 싣는다: { 지구 id: { text, by, checked } } */
export function investMemos(projects) {
  return Object.fromEntries(projects.filter((p) => p.investMemo)
    .map((p) => [p.id, { text: p.investMemo.text, by: p.investMemo.by || '', checked: p.investMemo.checked }]));
}

/** 표준지공시지가: 저장소의 변동률 원본으로 만든다. 마지막 달은 지난달 */
function landPrice(root, today) {
  const p = join(root, 'content', 'market', 'pyojunji.json');
  if (!existsSync(p)) return null;
  const [y, m] = today.split('-').map(Number);
  return officialPriceFeed(JSON.parse(readFileSync(p, 'utf8')), m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`);
}

export function marketData(root, { today = kst() } = {}) {
  const real = join(root, 'tools', 'auction', 'data', 'items.json');
  const all = existsSync(real) ? JSON.parse(readFileSync(real, 'utf8')) : [];
  const items = all.filter((x) => x.source === '금융위 공매자산').map((x) => cleanItemText(x));
  const feeds = FEEDS.map((f) => {
    if (f.id === 'landprice') return { ...f, data: landPrice(root, today) };
    const p = join(root, 'tools', 'market', 'data', `${f.id}.json`);
    return existsSync(p) ? { ...f, data: JSON.parse(readFileSync(p, 'utf8')) } : { ...f, data: null };
  });
  const projects = loadProjects(root);
  return { sealedAt: today, provisionalMonths: provisionalMonths(root), memos: investMemos(projects), gongmae: withComps(root, buildGongmae(items, projects, { today, weights: loadWeights(root) }), today), feeds };
}

export async function writeMarketVault(root, dist, password, { log = console.log, open = false } = {}) {
  if (!open && !password) { log('ℹ AUCTION_PASSWORD 없음 → 시장 대시보드도 아무도 못 엽니다'); return null; }
  const data = marketData(root);
  await writeAdmin(dist, 'market', data, { open, password });
  log(`✓ 시장 대시보드 ${open ? '공개(잠금 없음)' : '금고'}: 공매 ${data.gongmae.total}건 요약 · 외부 지표 ${data.feeds.filter((f) => f.data).length}/${data.feeds.length}개 연결`);
  return data;
}
