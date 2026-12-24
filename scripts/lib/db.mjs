// 수집 자료 DB (SQLite 한 파일 data/bosang.db, 커밋 안 함). 사이트 빌드는 DB가 아니라 DB에서 뽑은 JSON만 쓴다.
// better-sqlite3: Node 20에는 내장 SQLite(node:sqlite)가 없어서 쓴다.
import Database from 'better-sqlite3';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS rtms_trade (
  kind TEXT NOT NULL,          -- land | apt | house | nrg | offi
  sgg_cd TEXT NOT NULL,        -- 법정동코드 앞 5자리
  ym TEXT NOT NULL,            -- 요청한 계약년월 YYYYMM
  umd_nm TEXT, jibun TEXT,     -- 지번은 API가 일부 가려서 준다
  jimok TEXT, land_use TEXT,   -- 토지: 지목·용도지역
  deal_date TEXT,              -- YYYY-MM-DD
  area_m2 REAL,                -- 토지 거래면적 · 아파트 전용면적 · 단독 대지면적
  amount_won INTEGER,
  share INTEGER,               -- 1 지분 · 0 지분 아님 · NULL 원본에 지분 칸 없음(아파트·단독·오피스텔)
  cancelled INTEGER NOT NULL DEFAULT 0,
  dealing TEXT,                -- 중개거래·직거래
  extra TEXT,                  -- 종류별 나머지 칸(JSON): 단지명·층·건축년도·주택유형 등
  raw_hash TEXT NOT NULL UNIQUE
);
CREATE INDEX IF NOT EXISTS rtms_trade_k ON rtms_trade (kind, sgg_cd, ym);
CREATE TABLE IF NOT EXISTS rtms_fetch_log (
  api TEXT NOT NULL, sgg_cd TEXT NOT NULL, ym TEXT NOT NULL,
  count INTEGER NOT NULL, fetched_at TEXT NOT NULL,
  PRIMARY KEY (api, sgg_cd, ym)
);
CREATE TABLE IF NOT EXISTS api_calls (   -- 하루 호출 수 (공공데이터포털 일일 한도 관리)
  api TEXT NOT NULL, day TEXT NOT NULL, calls INTEGER NOT NULL,
  PRIMARY KEY (api, day)
);
`;

export function openDb(path) {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new Database(path);
  db.pragma('journal_mode = WAL');
  migrate(db);
  db.exec(SCHEMA);
  return db;
}

/**
 * 예전 표 고치기: share가 NOT NULL이던 표(12-14 첫 판)를 NULL 허용으로 바꾼다. 들어 있던 행은 그대로 옮긴다.
 * SQLite는 열 제약을 바로 못 바꿔서 새 표를 만들어 옮긴 뒤 이름을 바꾼다.
 */
export function migrate(db) {
  const col = db.prepare("SELECT \"notnull\" n FROM pragma_table_info('rtms_trade') WHERE name = 'share'").get();
  if (!col || !col.n) return;
  db.transaction(() => {
    db.exec('ALTER TABLE rtms_trade RENAME TO rtms_trade_old');
    db.exec('DROP INDEX IF EXISTS rtms_trade_k');
    db.exec(SCHEMA);
    db.exec(`INSERT INTO rtms_trade (${COLS.join(',')}) SELECT ${COLS.join(',')} FROM rtms_trade_old`);
    db.exec('DROP TABLE rtms_trade_old');
  })();
}

const COLS = ['kind', 'sgg_cd', 'ym', 'umd_nm', 'jibun', 'jimok', 'land_use', 'deal_date', 'area_m2', 'amount_won', 'share', 'cancelled', 'dealing', 'extra', 'raw_hash'];

/** 거래 행 넣기. 이미 있는 거래(raw_hash 같음)는 건너뛴다. 새로 들어간 행 수를 돌려준다 */
export function insertTrades(db, rows) {
  const st = db.prepare(`INSERT OR IGNORE INTO rtms_trade (${COLS.join(',')}) VALUES (${COLS.map((c) => `@${c}`).join(',')})`);
  let n = 0;
  db.transaction((rs) => { for (const r of rs) n += st.run(r).changes; })(rows);
  return n;
}

/**
 * 한 달치를 통째로 바꿔 넣는다. 다시 받으면 해제·등기일 칸이 채워져 raw_hash가 달라지므로, 더하기만 하면 같은 거래가 두 번 세어진다.
 * 있던 달이 0건으로 오면 일시 오류일 수 있어 그대로 두고 null을 돌려준다.
 */
export function replaceMonth(db, kind, sggCd, ym, rows) {
  const had = db.prepare('SELECT COUNT(*) n FROM rtms_trade WHERE kind = ? AND sgg_cd = ? AND ym = ?').get(kind, sggCd, ym).n;
  if (had && !rows.length) return null;
  return db.transaction(() => {
    db.prepare('DELETE FROM rtms_trade WHERE kind = ? AND sgg_cd = ? AND ym = ?').run(kind, sggCd, ym);
    return insertTrades(db, rows) - had;
  })();
}

/** at 이후(ISO 시각)에 받은 달 집합 — 같은 날 다시 돌릴 때 건너뛰려고 */
export function fetchedSince(db, api, sggCd, at) {
  return new Set(db.prepare('SELECT ym FROM rtms_fetch_log WHERE api = ? AND sgg_cd = ? AND fetched_at >= ?').all(api, sggCd, at).map((r) => r.ym));
}

export function logFetch(db, api, sggCd, ym, count, at = new Date().toISOString()) {
  db.prepare('INSERT OR REPLACE INTO rtms_fetch_log (api, sgg_cd, ym, count, fetched_at) VALUES (?, ?, ?, ?, ?)').run(api, sggCd, ym, count, at);
}

/** 받은 달 집합 */
export function fetchedMonths(db, api, sggCd) {
  return new Set(db.prepare('SELECT ym FROM rtms_fetch_log WHERE api = ? AND sgg_cd = ?').all(api, sggCd).map((r) => r.ym));
}

/** 집계용 거래 행 (kind, 코드 목록, 달 목록) */
export function tradesFor(db, kind, codes, months) {
  if (!codes.length || !months.length) return [];
  const q = (xs) => xs.map(() => '?').join(',');
  return db.prepare(`SELECT sgg_cd, ym, area_m2, amount_won, share, cancelled FROM rtms_trade WHERE kind = ? AND sgg_cd IN (${q(codes)}) AND ym IN (${q(months)})`)
    .all(kind, ...codes, ...months);
}

export function countTrades(db) {
  return Object.fromEntries(db.prepare('SELECT kind, COUNT(*) n FROM rtms_trade GROUP BY kind').all().map((r) => [r.kind, r.n]));
}

/** 하루 호출 수 더하기 (day: YYYY-MM-DD, 한국 시간) */
export function addCalls(db, api, day, n = 1) {
  db.prepare('INSERT INTO api_calls (api, day, calls) VALUES (?, ?, ?) ON CONFLICT(api, day) DO UPDATE SET calls = calls + excluded.calls').run(api, day, n);
}

/** 그날 API별 호출 수와 합계 */
export function callsOn(db, day) {
  const out = Object.fromEntries(db.prepare('SELECT api, calls FROM api_calls WHERE day = ?').all(day).map((r) => [r.api, r.calls]));
  out.total = Object.values(out).reduce((s, n) => s + n, 0);
  return out;
}

/** 시세 지수용 아파트 거래 (단지 이름·지번·거래 방식 포함) */
export function aptTradesFor(db, codes, months) {
  if (!codes.length || !months.length) return [];
  const q = (xs) => xs.map(() => '?').join(',');
  return db.prepare(`SELECT sgg_cd, umd_nm, jibun, json_extract(extra, '$.aptNm') AS name, area_m2, amount_won, ym, deal_date, cancelled, dealing FROM rtms_trade
    WHERE kind = 'apt' AND sgg_cd IN (${q(codes)}) AND ym IN (${q(months)})`).all(...codes, ...months);
}

/** 시세 비교용 토지 거래 (deal_date ≥ from). 시군구 코드 목록 안에서만 */
export function landTradesSince(db, codes, from) {
  if (!codes.length) return [];
  return db.prepare(`SELECT sgg_cd, umd_nm, jimok, land_use, deal_date, area_m2, amount_won, share, cancelled FROM rtms_trade
    WHERE kind = 'land' AND sgg_cd IN (${codes.map(() => '?').join(',')}) AND deal_date >= ?`).all(...codes, from);
}
