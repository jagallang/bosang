// 배포본 조립: dist/ = 사이트(site/out) + 퀴즈앱(public/ → dist/app/)
// 사용: node scripts/build-all.mjs   (전체 문항 questions.json은 넣지 않는다)
import { execSync } from 'node:child_process';
import { cpSync, rmSync, mkdirSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { loadWebConfig, injectAppConfig } from './lib/webConfig.mjs';
import { assertNoAuctionItems, ADMIN_OPEN_FILES } from './lib/distGuard.mjs';
import { adminOpen } from './lib/adminPublish.mjs';
import { writeVault } from './lib/auctionVault.mjs';
import { writeGongmaeVault } from './lib/gongmaeVault.mjs';
import { writeMarketVault } from './lib/marketVault.mjs';
import { loadEnvLocal } from './collect/lib/env.mjs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dist = join(root, 'dist');
loadEnvLocal(root);
const web = loadWebConfig(root);
if (web?.siteUrl && !process.env.SITE_URL) process.env.SITE_URL = web.siteUrl;
const run = (cmd, cwd = root) => execSync(cmd, { cwd, stdio: 'inherit', env: { ...process.env, NEXT_TELEMETRY_DISABLED: '1' } });

run('node scripts/build-content.mjs');
run('node scripts/collect/run.mjs --check');
if (!existsSync(join(root, 'site/node_modules'))) run('npm ci', join(root, 'site'));
run('node scripts/build-fonts.mjs');
// 지도 배경(브이월드)용 브라우저 키. 브이월드 키는 등록한 도메인에서만 동작해 공개돼도 된다
if (process.env.VWORLD_MAP_KEY) process.env.NEXT_PUBLIC_VWORLD_KEY = process.env.VWORLD_MAP_KEY;
if (process.env.VWORLD_DOMAIN) process.env.NEXT_PUBLIC_VWORLD_DOMAIN = process.env.VWORLD_DOMAIN;
run('npx next build', join(root, 'site'));

rmSync(dist, { recursive: true, force: true });
mkdirSync(dist);
cpSync(join(root, 'site/out'), dist, { recursive: true });
cpSync(join(root, 'public'), join(dist, 'app'), {
  recursive: true,
  filter: (src) => !src.endsWith(join('data', 'questions.json')),
});
// Firebase 설정이 있으면 학습앱을 firebase 모드로 (원본 public/은 local 그대로 둔다)
if (web) {
  const cfgPath = join(dist, 'app', 'src', 'config.js');
  writeFileSync(cfgPath, injectAppConfig(readFileSync(cfgPath, 'utf8'), web));
  console.log(`✓ 학습앱 firebase 모드 (${web.from}, 프로젝트 ${web.projectId})`);
} else {
  console.log('ℹ Firebase 설정 없음 → 학습앱은 local 모드(무료 샘플)로 빌드');
}

// 비공개 툴·원본 데이터가 배포본에 섞이지 않았는지 확인
for (const bad of ['tools', 'content', 'demo', join('app', 'data', 'questions.json')]) {
  if (existsSync(join(dist, bad))) throw new Error(`배포본에 들어가면 안 되는 경로: ${bad}`);
}
// 관리자 자료: publish.adminOpen이면 평문 data.json(잠금 없음), 아니면 금고 vault.json(암호문)
const open = adminOpen(root);
if (open) console.log('ℹ publish.adminOpen = true → 보상투자 자료를 잠금 없이 공개합니다(개발 중, 카드 #7)');
// 금고도 공개 저장소에는 올리지 않는다(카드 #16 C안). 내 컴퓨터에서만 볼 때 LOCAL_ADMIN=1로 빌드한다
const localAdmin = process.env.LOCAL_ADMIN === '1';
if (open || localAdmin) {
  await writeVault(root, dist, process.env.AUCTION_PASSWORD, { open });
  await writeGongmaeVault(root, dist, process.env.AUCTION_PASSWORD, { open });
  await writeMarketVault(root, dist, process.env.AUCTION_PASSWORD, { open });
} else console.log('ℹ 잠금 모드 → 관리자 자료를 배포본에 넣지 않습니다(내 컴퓨터에서 보려면 LOCAL_ADMIN=1, 이 배포본은 올리지 않기)');
// 다 넣은 뒤 검사한다. 평문 관리자 자료는 adminOpen일 때만 허용 목록으로 통과
assertNoAuctionItems(dist, { allow: open ? ADMIN_OPEN_FILES : [], allowVault: !open && localAdmin });
console.log('✓ dist/ 준비 완료 — 사이트 / , 학습앱 /app/');
