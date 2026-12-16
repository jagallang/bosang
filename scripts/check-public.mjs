// 공개 저장소에 올리기 직전 폴더 검사: node scripts/check-public.mjs <폴더>   (예: 배포 작업 폴더의 preview)
// LOCAL_ADMIN으로 만든 배포본을 실수로 올리는 것을 막는다. 금고(vault.json)는 여기서 항상 실패한다(카드 #16).
import { existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { assertNoAuctionItems, ADMIN_OPEN_FILES } from './lib/distGuard.mjs';
import { adminOpen } from './lib/adminPublish.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dir = process.argv[2];
if (!dir || !existsSync(dir)) { console.error('✗ 검사할 폴더를 적어 주세요: node scripts/check-public.mjs <폴더>'); process.exit(1); }
try {
  assertNoAuctionItems(dir, { allow: adminOpen(root) ? ADMIN_OPEN_FILES : [] });
  console.log(`✓ 공개해도 되는 폴더: ${dir}`);
} catch (e) { console.error(`✗ ${e.message}`); process.exit(1); }
