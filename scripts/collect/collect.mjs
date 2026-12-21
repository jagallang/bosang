#!/usr/bin/env node
/**
 * 원자료 수집기 (로컬 실행).
 *   node scripts/collect/collect.mjs info            원자료 CSV → inbox/auto-*.csv(자동) + review/*.csv(검토)
 *   node scripts/collect/collect.mjs auction         온비드·금융위 공매자산 API → tools/auction/data/items.json
 *   node scripts/collect/collect.mjs auction --probe 첫 페이지 원본을 저장하고 필드 이름만 보여준다
 *   node scripts/collect/collect.mjs rtms            국토부 실거래가 → data/bosang.db(거래 한 건씩) → tools/market/data/<land|apt|house>.json(집계)
 *        --kind land  종류 하나만 · --plan  예상 호출 수만 보기 · --export  받지 않고 DB에서 지표 파일만 다시 만든다
 *   node scripts/collect/collect.mjs geo             브이월드 → content/info/geo/projects/<id>.geojson (사업지구 경계)
 * 이어서 `node scripts/collect/run.mjs`가 inbox를 사업 JSON에 합친다 (npm run collect가 둘 다 한다).
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseCsv } from './merge.mjs';
import { readKoreanText } from './lib/readText.mjs';
import { eumRowsToCandidates } from './sources/eumGosiCsv.mjs';
import { compPlanRowsToCandidates } from './sources/compPlanCsv.mjs';
import { toInboxRows, rowsToCsv, splitForReview } from './lib/candidates.mjs';
import { fetchAllPages } from './lib/publicDataApi.mjs';
import { onbidItemToAuction, isLand, mergeAuctionItems, pnuDialectOf } from './sources/onbid.mjs';
import { fscItemToAuction, keepRaw, SOURCE as FSC_SOURCE, DEFAULT_FILTER as FSC_FILTER, DEFAULT_MAPPING as FSC_MAPPING } from './sources/fscGongmae.mjs';
import { infoDir } from './lib/paths.mjs';
import { loadEnvLocal } from './lib/env.mjs';
import { fetchEumRecent } from './sources/eumGosiWeb.mjs';
import { fetchRoneSeries, roneWeeklyFeed, roneMonthlyFeed } from './sources/rone.mjs';
import { collectEumGosi } from './sources/eumGosi.mjs';
import { fetchBoard } from './sources/board.mjs';
import { annotateItems } from './sources/vworld.mjs';
import { findBoundary, toGeoFile } from './sources/vworldGeo.mjs';
import { sigunguKeys } from '../../site/lib/geo.mjs';
import { KINDS as RTMS, CAPITAL_LAWD, monthsBack, toRows, regionCodes } from './sources/rtms.mjs';
import { openDb, replaceMonth, logFetch, fetchedMonths, fetchedSince, tradesFor, aptTradesFor, countTrades, addCalls, callsOn } from '../lib/db.mjs';
import { planCalls } from './lib/quota.mjs';
import { monthsToFetch, aggregateTrades, toFeed, completeCodes, coverageText } from '../../site/lib/tradeStats.mjs';
import { aptPriceFeed } from '../../site/lib/priceIndex.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../..');
const argVal = (k) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : null; };
// --config 다른설정.json (가상 데이터 시험은 demo/collect.config.json)
const cfgPath = argVal('--config') || process.env.BOSANG_COLLECT_CONFIG || 'collect.config.json';
loadEnvLocal(ROOT);
const cfg = JSON.parse(readFileSync(join(ROOT, cfgPath), 'utf8'));
const INFO = infoDir(ROOT);
const [cmd = 'info'] = process.argv.slice(2).filter((a, i, all) => !a.startsWith('--') && !['--config', '--since'].includes(all[i - 1]));
const flag = (f) => process.argv.includes(f);
const flagVal = (k) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : null; };

const KINDS = {
  eumGosiCsv: (rows, s) => eumRowsToCandidates(rows, { since: s.since || cfg.info.since }),
  compPlanCsv: (rows, s) => compPlanRowsToCandidates(rows, { operator: s.operator, sido: s.sido, sigungu: s.sigungu, source: s.id })
    .filter((c) => c.date >= (s.since || cfg.info.since)),
};

const loadProjects = () => {
  const dir = join(INFO, 'projects');
  return existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.json')).map((f) => JSON.parse(readFileSync(join(dir, f), 'utf8'))) : [];
};

/** 검토 CSV에서 승인 열이 O/승인 인 행 (다시 만들 때 표시를 살린다) */
function approvedOf(path) {
  if (!existsSync(path)) return new Map();
  return new Map(parseCsv(readFileSync(path, 'utf8')).filter((r) => /^(o|O|승인|y|Y)$/.test(r['승인'] || '')).map((r) => [`${r.date}|${r.title}`, r]));
}

/** 후보 → inbox/auto-<id>.csv (자동) + review/<id>.csv (검토), 승인 표시는 살린다 */
function route(id, cands, projects) {
  const rows = toInboxRows(cands, projects);
  const { auto, review } = splitForReview(rows);
  const reviewPath = join(INFO, 'review', `${id}.csv`);
  const approved = approvedOf(reviewPath);
  const promoted = review.filter((r) => approved.has(`${r.date}|${r.title}`));
  const pending = review.filter((r) => !approved.has(`${r.date}|${r.title}`)).map((r) => ({ ...r, 승인: '' }));
  writeFileSync(join(INFO, 'inbox', `auto-${id}.csv`), rowsToCsv([...auto, ...promoted]));
  writeFileSync(reviewPath, rowsToCsv([...promoted.map((r) => ({ ...r, 승인: '승인' })), ...pending], ['confidence', 'reason', '승인']));
  console.log(`- ${id}: 후보 ${rows.length}건 → 자동 ${auto.length} · 승인 반영 ${promoted.length} · 검토 대기 ${pending.length} (기존 사업에 붙은 것 ${rows.filter((r) => r.matched).length})`);
}

const daysAgo = (n) => new Date(Date.now() + 9 * 3600000 - n * 86400000).toISOString().slice(0, 10);

async function info() {
  const projects = loadProjects();
  mkdirSync(join(INFO, 'review'), { recursive: true });
  mkdirSync(join(INFO, 'inbox'), { recursive: true });
  for (const s of cfg.info.sources.filter((x) => x.enabled)) {
    const file = join(ROOT, s.file);
    if (!existsSync(file)) { console.log(`- ${s.id}: 원자료 없음 (${s.file}) ${s.note || ''}`); continue; }
    const kind = KINDS[s.kind];
    if (!kind) { console.warn(`- ${s.id}: 모르는 kind ${s.kind}`); continue; }
    try { route(s.id, kind(parseCsv(readKoreanText(file)), s), projects); }
    catch (e) { console.warn(`- ${s.id}: ${e.message}`); }
  }
  // 웹 원천: 1단계 지정고시(토지이음), 2단계 보상 공고(게시판). 실패해도 나머지는 계속
  for (const w of (cfg.info.web || []).filter((x) => x.enabled)) {
    try {
      const since = flagVal('--since') || daysAgo(w.sinceDays ?? 7);
      const cands = w.kind === 'eumWeb'
        ? await fetchEumRecent({ since, sido: w.sido, base: w.base, listSize: w.listSize, maxPages: w.maxPages, delayMs: w.delayMs, log: console.log })
        : w.kind === 'board' ? await fetchBoard(w, { delayMs: w.delayMs, log: console.log })
        : (() => { throw new Error(`모르는 kind ${w.kind}`); })();
      route(w.id, cands, projects);
    } catch (e) { console.warn(`- ${w.id}: ${e.message}`); }
  }
}

/** 보상경매 물건: 켜진 출처(온비드·금융위)를 차례로 받는다. 한 출처가 실패해도 나머지는 계속 */
async function auction() {
  const outPath = join(ROOT, cfg.auction.out);
  mkdirSync(dirname(outPath), { recursive: true });
  const serviceKey = process.env.DATA_GO_KR_KEY;
  let merged = existsSync(outPath) ? JSON.parse(readFileSync(outPath, 'utf8')) : [];
  let ran = 0, failed = 0;
  for (const [name, run] of [['온비드', onbidAuction], ['금융위 공매자산', fscAuction]]) {
    try { const r = await run(serviceKey, outPath, merged); if (r) { merged = r; ran++; } }
    catch (e) { failed++; console.warn(`- ${name}: ${e.message}`); }
  }
  if (flag('--probe')) return;
  if (!ran) throw new Error(failed ? '받은 출처가 없습니다 (위 오류 확인)' : '켜진 출처가 없습니다 (collect.config.json auction)');
  await zoningFor(merged);
  writeFileSync(outPath, JSON.stringify(merged, null, 2));
  console.log(`→ ${cfg.auction.out} 저장 (전체 ${merged.length}건)`);
}

/** 첫 페이지 원본을 저장하고 필드 이름을 보여준다 */
function saveProbe(outPath, file, raw) {
  writeFileSync(join(dirname(outPath), file), JSON.stringify(raw, null, 2));
  console.log(`받은 물건 ${raw.length}건. 필드 이름:\n  ${[...new Set(raw.flatMap(Object.keys))].join('\n  ')}`);
  console.log(`원본은 ${join(dirname(cfg.auction.out), file)} — 이름이 다르면 config의 mapping에 넣는다`);
}

async function onbidAuction(serviceKey, outPath, existing) {
  const o = cfg.auction.onbid;
  if (!o?.enabled) return console.log('- 온비드: 꺼져 있음');
  if (/확인 필요/.test(o.endpoint)) throw new Error('auction.onbid.endpoint를 채워야 합니다');
  const sets = o.paramSets?.length ? o.paramSets : [{}];
  if (flag('--probe')) {
    console.log('[온비드]');
    return void saveProbe(outPath, 'probe.json', await fetchAllPages({ endpoint: o.endpoint, params: { ...o.params, ...sets[0] }, serviceKey, rows: 5, maxPages: 1 }));
  }
  const raw = [];
  for (const set of sets) {
    const got = await fetchAllPages({ endpoint: o.endpoint, params: { ...o.params, ...set }, serviceKey, rows: o.rows, maxPages: o.maxPages,
      onPage: (p, r) => console.log(`  ${JSON.stringify(set)} ${p}쪽 ${r.items.length}건 (전체 ${r.totalCount})`) });
    raw.push(...got);
  }
  const dialect = pnuDialectOf(raw);
  const fresh = raw.map((x) => onbidItemToAuction(x, o.mapping, { dialect })).filter(Boolean);
  const land = fresh.filter((x) => isLand(x, o.landWords));
  console.log(`- 온비드 ${raw.length}건 → 물건 ${land.length}건 (PNU 표기 ${dialect === 'zero-one' ? '0/1 → 표준으로 변환' : '표준'})`);
  const noPnu = land.filter((x) => !x.pnu).length;
  if (noPnu) console.log(`  PNU 없는 물건 ${noPnu}건 — 주소(시군구·읍면동) 힌트로만 매칭됩니다`);
  return mergeAuctionItems(existing, land, '온비드');
}

async function fscAuction(serviceKey, outPath, existing) {
  const f = cfg.auction.fsc;
  if (!f?.enabled) return console.log('- 금융위 공매자산: 꺼져 있음');
  const params = { resultType: 'json', ...(f.params || {}) };
  if (flag('--probe')) {
    console.log('[금융위 공매자산]');
    return void saveProbe(outPath, 'probe-fsc.json', await fetchAllPages({ endpoint: f.endpoint, params, serviceKey, rows: 5, maxPages: 1 }));
  }
  const filter = { ...FSC_FILTER, ...(f.filter || {}) };
  const mapping = { ...FSC_MAPPING, ...(f.mapping || {}) };
  let total = 0;
  const raw = await fetchAllPages({ endpoint: f.endpoint, params, serviceKey, rows: f.rows, maxPages: f.maxPages, delayMs: f.delayMs,
    keep: (x) => keepRaw(x, filter, mapping),
    onPage: (p, r) => { total = r.totalCount; if (p % 10 === 1) console.log(`  금융위 ${p}쪽 (전체 ${r.totalCount}건)`); } });
  const fresh = raw.map((x) => fscItemToAuction(x, mapping)).filter(Boolean);
  console.log(`- 금융위 공매자산 전체 ${total}건 → 토지·매각·진행 중 ${fresh.length}건`);
  return mergeAuctionItems(existing, fresh, FSC_SOURCE);
}

/** 브이월드로 물건마다 사업지구 포함 여부를 붙인다 (키가 없으면 건너뜀) */
/**
 * 실거래가: 범위(수도권 + 물건 PNU 시군구 + extraRegions) × 최근 months개월.
 * 받은 달은 rtms_fetch_log를 보고 건너뛰되 최근 refreshMonths개월은 매번 다시 받는다(신고 기한 30일).
 * 거래는 한 건씩 DB에 넣고(raw_hash로 중복 방지), 끝나면 DB에서 집계해 대시보드 지표 파일을 쓴다.
 */
async function rtms() {
  const r = { months: 36, refreshMonths: 2, rows: 1000, delayMs: 300, kinds: Object.keys(RTMS), extraRegions: [], db: 'data/bosang.db', dailyLimit: 1000, limitScope: 'total', ...(cfg.market?.rtms || {}) };
  const db = openDb(join(ROOT, r.db));
  const itemsPath = join(ROOT, cfg.auction.out);
  const items = existsSync(itemsPath) ? JSON.parse(readFileSync(itemsPath, 'utf8')) : [];
  const codes = regionCodes({ items, extra: r.extraRegions });
  const today = daysAgo(0);
  const lastMonth = monthsBack(today.slice(0, 7).replace('-', ''), 2)[1];
  const months = monthsBack(lastMonth, r.months);
  const thisMonth = today.slice(0, 7).replace('-', '');
  const only = flagVal('--kind');
  const outDir = join(ROOT, 'tools', 'market', 'data');
  mkdirSync(outDir, { recursive: true });
  const kinds = r.kinds.filter((k) => !only || k === only);
  const day = today;
  console.log(`실거래가: 시군구 ${codes.length}곳 × ${r.months}개월 (${months.at(-1)}~${months[0]}), 요청 간격 ${r.delayMs}ms`);
  try {
    // 실행 전 계획: 종류별 예상 호출 수(시군구 × 받을 달)와 오늘 몫. 한도는 collect.config.json market.rtms.dailyLimit
    const fetched = Object.fromEntries(kinds.map((k) => [k, Object.fromEntries(codes.map((c) => [c, fetchedMonths(db, k, c)]))]));
    const since = new Date(`${day}T00:00:00+09:00`).toISOString();
    const fresh = Object.fromEntries(kinds.map((k) => [k, Object.fromEntries(codes.map((c) => [c, fetchedSince(db, k, c, since)]))]));
    const used = callsOn(db, day);
    const plan = planCalls({ kinds, codes, months, fetched, fresh, refresh: r.refreshMonths, limit: r.dailyLimit, limits: r.dailyLimits, used, scope: r.limitScope });
    console.log(`호출 계획 (하루 한도 ${r.dailyLimit}번${Object.entries(r.dailyLimits || {}).map(([k, n]) => `, ${k} ${n}번`).join('')}, ${r.limitScope === 'perApi' ? 'API마다 따로' : '모든 종류 합쳐서'}, 오늘 이미 ${used.total}번 씀)`);
    console.log('  종류        필요   오늘   다음 날');
    for (const k of kinds) { const p = plan.kinds[k]; console.log(`  ${k.padEnd(6)} ${String(p.needed).padStart(9)} ${String(p.today).padStart(6)} ${String(p.later).padStart(8)}`); }
    if (flag('--plan')) return;
    let stopAll = false;
    for (const kind of kinds) {
      // 이번 달도 받는 종류(currentMonthKinds): 시군구마다 한 번 더. 오늘 이미 받은 시군구는 건너뛴다
      const cur = (r.currentMonthKinds || []).includes(kind) ? thisMonth : null;
      const curTodo = (code) => (cur && !fresh[kind][code]?.has(cur) ? [cur] : []);
      const extra = cur ? codes.filter((c) => curTodo(c).length).length : 0;
      let calls = 0, added = 0, fails = 0, streak = 0, budget = flag('--export') || stopAll ? 0 : plan.kinds[kind].today + Math.min(extra, Math.max(0, (r.dailyLimits?.[kind] ?? r.dailyLimit) - plan.kinds[kind].today - (used[kind] || 0))), stopped = '';
      if (cur && extra) console.log(`  ${kind}: 이번 달(${cur})도 받음 — 시군구 ${extra}곳`);
      fetch: for (const code of codes) {
        for (const ym of [...monthsToFetch(months, fetched[kind][code], r.refreshMonths, fresh[kind][code]), ...curTodo(code)]) {
          if (calls >= budget) break fetch;
          try {
            const got = await fetchAllPages({ endpoint: RTMS[kind].endpoint, params: { LAWD_CD: code, DEAL_YMD: ym }, serviceKey: process.env.DATA_GO_KR_KEY, rows: r.rows, maxPages: 50, delayMs: r.delayMs, fetchImpl: (u) => fetch(u, { signal: AbortSignal.timeout(30000) }),
              onPage: () => addCalls(db, kind, day, 1) });
            const n = replaceMonth(db, kind, code, ym, toRows(got, kind, code, ym));
            if (n === null) console.warn(`  ? ${kind} ${code} ${ym}: 있던 달이 0건으로 와서 예전 자료를 둡니다`);
            else added += n;
            logFetch(db, kind, code, ym, got.length);
            calls++; streak = 0;
            if (calls % 500 === 0) console.log(`  ${kind} ${calls}/${budget}번째 (${code} ${ym})`);
          } catch (e) {
            addCalls(db, kind, day, 1);
            // 키·승인·한도 문제는 이 종류의 다음 요청도 똑같이 실패하므로 이 종류는 멈추고, 받은 것까지 집계한다
            if (['20', '22', '30', '31', '32'].includes(String(e.code))) {
              stopped = e.message;
              if (String(e.code) === '22' && r.limitScope !== 'perApi') stopAll = true;
              break fetch;
            }
            fails++;
            console.warn(`  ✗ ${kind} ${code} ${ym}: ${e.message}`);
            if (++streak >= 10) { stopped = `연달아 ${streak}번 실패 (${e.message})`; break fetch; }
          }
          await new Promise((res) => setTimeout(res, r.delayMs));
        }
      }
      if (stopped) console.log(`  ! ${RTMS[kind].title} 받기 멈춤: ${stopped}`);
      const got = Object.fromEntries(codes.map((c) => [c, fetchedMonths(db, kind, c)]));
      const done = completeCodes(codes, months, got, CAPITAL_LAWD);
      const agg = {};
      const rows = tradesFor(db, kind, done, months);
      const groups = new Map();
      for (const x of rows) { const k = `${x.sgg_cd}|${x.ym}`; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(x); }
      for (const [k, g] of groups) agg[k] = aggregateTrades(g);
      const feed = toFeed({ title: RTMS[kind].title, agg, months, names: CAPITAL_LAWD, asOf: today, shareProvided: RTMS[kind].hasShare, coverage: coverageText(done, CAPITAL_LAWD) });
      feed.note += ` 집계 범위: ${feed.coverage || '없음'} (${r.months}개월을 다 받은 지역코드 ${done.length}/${codes.length}개).`;
      // 다 받은 곳이 하나도 없으면 파일을 만들지 않는다(화면에는 '연결 전')
      if (done.length) writeFileSync(join(outDir, `${kind}.json`), JSON.stringify(feed));
      if (kind === 'apt' && done.length) {
        const groups = priceGroups(r.priceGroups, done, CAPITAL_LAWD);
        const wk = r.weekly ? { ...r.weekly, to: today, from: daysAgo(7 * (r.weekly.weeks || 104)) } : null;
        const price = aptPriceFeed({ trades: aptTradesFor(db, done, [...months, thisMonth]), months, names: CAPITAL_LAWD, asOf: today, coverage: coverageText(done, CAPITAL_LAWD), groups, weekly: wk });
        writeFileSync(join(outDir, 'aptprice.json'), JSON.stringify(price));
        console.log(`✓ 아파트 시세 지수: 수도권 ${price.national.at(-1)?.x} ${price.national.at(-1)?.y} (${price.national[0]?.x} = 100)`);
      }
      const zero = done.filter((c) => !months.some((ym) => agg[`${c}|${ym}`]?.count));
      console.log(`✓ ${RTMS[kind].title}: 호출 ${calls}번, 새 거래 ${added}건, 실패 ${fails}번, 수도권 ${feed.national.at(-1)?.x ?? '-'} ${feed.national.at(-1)?.y ?? 0}건 → ${done.length ? `tools/market/data/${kind}.json (${feed.coverage})` : '다 받은 시군구가 없어 파일을 만들지 않음'}`);
      if (zero.length) console.log(`  ? 받았는데 거래 0건인 코드 ${zero.length}개(코드 확인 필요): ${zero.join(', ')}`);
    }
    console.log(`DB 거래 행: ${JSON.stringify(countTrades(db))}`);
  } finally { db.close(); }
}

/**
 * 한국부동산원 R-ONE 공식 지수(카드 #20). 지금은 주간 아파트 매매가격지수만: 지역마다 한 번(전 기간 약 760행) 받아 최근 weeks주를 지표 파일로.
 * 키 REB_RONE_KEY. 화면에서는 '주 단위' 그래프의 회색 비교선.
 */
async function rone() {
  const key = process.env.REB_RONE_KEY;
  if (!key) throw new Error('REB_RONE_KEY 환경변수(한국부동산원 R-ONE 인증키)가 없습니다 (.env.local)');
  const r = { delayMs: 500, ...(cfg.market?.rone || {}) };
  const w = r.weeklyApt;
  const outDir = join(ROOT, 'tools', 'market', 'data');
  mkdirSync(outDir, { recursive: true });
  const rows = [];
  for (const [name, clsId] of Object.entries(w.regions)) {
    const got = await fetchRoneSeries({ key, statblId: w.statblId, cycle: 'WK', clsId, delayMs: r.delayMs });
    console.log(`  ${name}(${clsId}): ${got.length}행, 마지막 ${got.at(-1)?.WRTTIME_DESC ?? '-'}`);
    rows.push(...got);
    await new Promise((res) => setTimeout(res, r.delayMs));
  }
  const feed = roneWeeklyFeed(rows, { regions: w.regions, from: daysAgo(7 * (w.weeks || 104) + 7), asOf: daysAgo(0), title: w.title });
  writeFileSync(join(outDir, 'roneweekly.json'), JSON.stringify(feed));
  console.log(`✓ ${w.title}: ${feed.scope} ${feed.national.at(-1)?.x} ${feed.national.at(-1)?.y} → tools/market/data/roneweekly.json`);
  // 지역별 지가지수(월): 시장 지표 'index' 칸
  const m = r.landIndex;
  if (m) {
    const mrows = [];
    for (const [name, clsId] of Object.entries(m.regions)) {
      const got = await fetchRoneSeries({ key, statblId: m.statblId, cycle: 'MM', clsId, delayMs: r.delayMs });
      console.log(`  ${name}(${clsId}): ${got.length}행, 마지막 ${got.at(-1)?.WRTTIME_IDTFR_ID ?? '-'}`);
      mrows.push(...got);
      await new Promise((res) => setTimeout(res, r.delayMs));
    }
    // 실거래 지표와 같은 첫 달(이번 달에서 months개월 전)부터: 첫 달이 다르면 화면의 '기준 달 = 100'이 어긋난다
    const [ty, tm] = daysAgo(0).split('-').map(Number);
    const back = ty * 12 + (tm - 1) - (m.months || 36);
    const from = `${Math.floor(back / 12)}-${String((back % 12) + 1).padStart(2, '0')}`;
    const lf = roneMonthlyFeed(mrows, { regions: m.regions, from, asOf: daysAgo(0), title: m.title });
    writeFileSync(join(outDir, 'index.json'), JSON.stringify(lf));
    console.log(`✓ ${m.title}: ${lf.scope} ${lf.national.at(-1)?.x} ${lf.national.at(-1)?.y} → tools/market/data/index.json`);
  }
}

/** 설정의 권역 묶음 → { 묶음: { 선: [다 받은 시군구 코드] } }. { rest: '서울' } = 그 시·도에서 다른 선에 없는 나머지 */
function priceGroups(cfgGroups = {}, done, names) {
  const ok = new Set(done);
  return Object.fromEntries(Object.entries(cfgGroups).filter(([k]) => !k.startsWith('_')).map(([g, lines]) => {
    const listed = new Set(Object.values(lines).filter(Array.isArray).flat());
    const out = Object.fromEntries(Object.entries(lines).map(([k, v]) => [k, (Array.isArray(v) ? v : Object.keys(names).filter((c) => names[c][0] === v.rest && !listed.has(c))).filter((c) => ok.has(c))]));
    return [g, out];
  }));
}

async function zoningFor(items) {
  const v = cfg.auction.vworld || {};
  if (v.enabled === false) return;
  if (!process.env.VWORLD_KEY) return console.log('브이월드 판정 건너뜀 (VWORLD_KEY 없음)');
  await annotateItems(items, { key: process.env.VWORLD_KEY, domain: process.env.VWORLD_DOMAIN || v.domain || 'localhost', endpoint: v.endpoint || undefined }, { delayMs: v.delayMs ?? 200, log: console.log });
}

async function zoning() {
  const outPath = join(ROOT, cfg.auction.out);
  if (!existsSync(outPath)) throw new Error(`${cfg.auction.out}이 없습니다. 먼저 auction 수집`);
  const items = JSON.parse(readFileSync(outPath, 'utf8'));
  await zoningFor(items);
  writeFileSync(outPath, JSON.stringify(items, null, 2));
}

/** 사업지구 경계: 이미 있는 파일은 건너뛴다 (--force 로 다시 받기) */
async function geo() {
  const g = cfg.geo || {};
  if (!process.env.VWORLD_KEY) throw new Error('VWORLD_KEY 환경변수(브이월드 인증키)가 없습니다 (.env.local)');
  const sigungu = JSON.parse(readFileSync(join(ROOT, 'content', 'info', 'geo', 'sigungu.json'), 'utf8')).items;
  const outDir = join(ROOT, 'content', 'info', 'geo', 'projects');
  mkdirSync(outDir, { recursive: true });
  const opts = { key: process.env.VWORLD_KEY, domain: process.env.VWORLD_DOMAIN || cfg.auction?.vworld?.domain || 'localhost' };
  const today = new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10);
  const projDir = join(INFO, 'projects');
  let found = 0, missing = 0, skipped = 0;
  for (const f of readdirSync(projDir).filter((x) => x.endsWith('.json'))) {
    const p = JSON.parse(readFileSync(join(projDir, f), 'utf8'));
    const out = join(outDir, `${p.id}.geojson`);
    if (existsSync(out) && !flag('--force') && !g.overwrite) { skipped++; continue; }
    const keys = sigunguKeys(p.region, sigungu);
    if (!keys.length) { console.log(`  ? ${p.name}: 시군구를 찾지 못함 (${p.region?.sido} ${p.region?.sigungu})`); missing++; continue; }
    const b = keys.map((k) => sigungu[k].bbox);
    const bbox = [Math.min(...b.map((x) => x[0])), Math.min(...b.map((x) => x[1])), Math.max(...b.map((x) => x[2])), Math.max(...b.map((x) => x[3]))];
    try {
      const r = await findBoundary(p, { bbox, layerMap: g.layers || {}, opts });
      if (r) { writeFileSync(out, JSON.stringify(toGeoFile(p, r, { today }))); found++; console.log(`  ✓ ${p.name}: ${r.precision === 'parcels' ? '필지' : '지구 경계'} ${r.features.length}개 (${r.layer})`); }
      else { missing++; console.log(`  - ${p.name}: 경계 못 찾음 → 지도에는 시군구 범위로 표시`); }
    } catch (e) { missing++; console.log(`  ✗ ${p.name}: ${e.message}`); }
    await new Promise((r) => setTimeout(r, g.delayMs ?? 300));
  }
  console.log(`경계 ${found}곳 저장, ${missing}곳 못 찾음, ${skipped}곳은 이미 있어 건너뜀 → content/info/geo/projects/`);
}

/** 토지이음 고시 목록을 지구별로 받는다(카드 #15). 같은 날 받은 지구는 건너뛴다 (--force 로 다시 받기) */
async function eumGosi() {
  const e = cfg.info.eumGosi || {};
  const out = join(INFO, 'eum-gosi.json');
  const saved = existsSync(out) ? JSON.parse(readFileSync(out, 'utf8')) : { projects: {} };
  const dir = join(INFO, 'projects');
  const projects = readdirSync(dir).filter((f) => f.endsWith('.json')).map((f) => JSON.parse(readFileSync(join(dir, f), 'utf8')));
  const r = await collectEumGosi({ projects, saved: saved.projects, today: daysAgo(0), since: e.since, delayMs: e.delayMs, force: flag('--force'), log: console.log });
  writeFileSync(out, `${JSON.stringify({ source: '토지이음 고시정보(국토교통부)', projects: r.projects }, null, 1)}\n`);
  const n = Object.values(r.projects).reduce((s, p) => s + p.items.length, 0);
  console.log(`✓ 토지이음 고시: 요청 ${r.requests}번, 받은 줄 ${r.rows}, 오늘 이미 받아 건너뜀 ${r.skipped}곳, 실패 ${r.failed.length}곳 → 지구 ${Object.keys(r.projects).length}곳 ${n}건`);
  if (r.failed.length) throw new Error(`받지 못한 지구(예전 자료 유지): ${r.failed.join(', ')}`);
}

try {
  if (cmd === 'geo') await geo();
  else if (cmd === 'info') await info();
  else if (cmd === 'zoning') await zoning();
  else if (cmd === 'auction') await auction();
  else if (cmd === 'rtms') await rtms();
  else if (cmd === 'rone') await rone();
  else if (cmd === 'eum-gosi') await eumGosi();
  else throw new Error(`모르는 명령: ${cmd} (info | auction | rtms | zoning | geo | eum-gosi)`);
} catch (e) { console.error(`✗ ${e.message}`); process.exit(1); }
