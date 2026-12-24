// 배포본에 보상경매 물건 데이터가 섞이지 않았는지 검사 (사건번호 형식·물건 파일명)
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, extname, relative, sep } from 'node:path';

const TEXT = new Set(['.html', '.js', '.json', '.txt', '.csv', '.xml']);
const CASE_NO = /\d{4}타경\d+/;
/** 투자 메모 자료(JSON 또는 페이지에 실린 이스케이프된 JSON). 코드 안의 이름만으로는 걸리지 않는다 */
const MEMO = /investMemo\\*"\s*:/;
/** 관리자 자료 평문 파일. publish.adminOpen이 켜졌을 때만 allow로 통과시킨다(scripts/lib/adminPublish.mjs) */
export const ADMIN_OPEN_FILES = ['auction/data.json', 'gongmae/data.json', 'market/data.json'];

/**
 * allow: 통과시킬 평문 관리자 파일. allowVault: 금고(vault.json)를 허용할지 — 내 컴퓨터에서만 볼 때(LOCAL_ADMIN=1)만 true.
 * 공개 저장소에 한 번 올라간 금고는 커밋 기록에 남아 누구나 내려받아 비밀번호를 맞춰 볼 수 있다(카드 #16).
 */
export function findAuctionLeaks(dir, { allow = [], allowVault = false } = {}) {
  const leaks = [];
  const ok = new Set(allow);
  const walk = (d) => {
    for (const name of readdirSync(d)) {
      const p = join(d, name);
      if (statSync(p).isDirectory()) { walk(p); continue; }
      const rel = relative(dir, p).split(sep).join('/');
      if (ok.has(rel)) continue;
      if (name === 'vault.json') { if (!allowVault) leaks.push(`${p} (관리자 금고 — 공개 배포본에 넣지 않음)`); continue; }
      if (ADMIN_OPEN_FILES.includes(rel)) { leaks.push(`${p} (관리자 자료 평문 — publish.adminOpen이 꺼져 있음)`); continue; }
      if (/^items(\.sample)?\.json$/.test(name)) { leaks.push(`${p} (물건 파일)`); continue; }
      if (!TEXT.has(extname(name))) continue;
      const text = readFileSync(p, 'utf8');
      if (CASE_NO.test(text)) leaks.push(`${p} (사건번호)`);
      if (MEMO.test(text)) leaks.push(`${p} (투자 메모)`);
    }
  };
  walk(dir);
  return leaks;
}

export function assertNoAuctionItems(dir, opts) {
  const leaks = findAuctionLeaks(dir, opts);
  if (leaks.length) throw new Error(`배포본에 경매 물건 데이터가 있습니다:\n${leaks.join('\n')}`);
}
