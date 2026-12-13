/**
 * 보상계획·협의·재결 공고 게시판 수집 (설정형). 사업시행자·지자체 게시판마다 목록 표 모양이 달라서
 * 열 위치와 주소를 collect.config.json에 적는다. robots.txt가 허용할 때만 받는다.
 *
 * 설정 예:
 *  { "id": "gg-notice", "listUrl": "https://.../list.do?page={page}", "pages": 3,
 *    "cols": { "title": 1, "date": 3, "no": 0 }, "linkBase": "https://...",
 *    "sido": "경기도", "operator": "", "keywords": ["보상계획", "손실보상", "수용재결"] }
 *
 * 전국 게시판(LH 등)용 추가 설정:
 *  allRows: true          게시판 전체가 보상 공고라 키워드로 거르지 않는다
 *  cols.cat               '분류' 칸 (보상협의 → 협의 단계 등, 제목에 단계어가 없을 때 쓴다)
 *  cols: "auto"           머리행 이름으로 제목·날짜·분류 칸을 찾는다 (시·군 게시판용)
 *  regionFrom: "gyeonggi" 지역을 제목 앞의 경기 시·군 이름으로 정하고, 못 찾으면 버린다 (unknownRegion: "review"면 검토로)
 */
import { tableRows, headerCols } from '../lib/html.mjs';
import { stageOf, typeOf, projectNameOf, regionOf, gyeonggiOf, nameBeforeAction } from '../lib/classify.mjs';
import { normDate } from './eumGosiCsv.mjs';
import { robotsGate, sleep, USER_AGENT } from '../lib/robots.mjs';

export const COMPENSATION_WORDS = ['보상계획', '손실보상', '보상협의', '협의 요청', '수용재결', '재결신청', '이의재결', '감정평가', '토지조서', '물건조서', '열람공고', '지장물'];

/** 목록 HTML → 보상 관련 행만 후보로 */
const CAT_STAGE = [[/재결/, 'adjudication'], [/협의|대토|현물/, 'negotiation'], [/보상계획|열람/, 'plan']];
const cleanTitle = (t) => String(t || '').replace(/^\s*(새글|NEW)\s*/i, '').replace(/\s*(새글|NEW)\s*$/i, '').trim();

/** 목록 HTML → 보상 관련 행만 후보로 */
export function boardRowsToCandidates(html, cfg, stats = {}) {
  const words = cfg.keywords?.length ? cfg.keywords : COMPENSATION_WORDS;
  const out = [];
  stats.dropped = stats.dropped || 0;
  // cols: "auto" → 머리행 이름(제목·등록일 등)으로 칸을 찾는다
  const cols = cfg.cols === 'auto' || !cfg.cols ? headerCols(html) : cfg.cols;
  if (!cols) throw new Error(`${cfg.id}: 목록 표의 제목·날짜 칸을 찾지 못했습니다 (cols를 직접 적어 주세요)`);
  cfg = { ...cfg, cols };
  for (const r of tableRows(html)) {
    const title = cleanTitle(r.cells[cfg.cols.title]);
    if (!title) continue;
    if (!cfg.allRows && !words.some((w) => title.replace(/\s/g, '').includes(w.replace(/\s/g, '')))) continue;
    const date = normDate(r.cells[cfg.cols.date]);
    if (!date) continue;
    // 보상 공고 제목에는 단계어가 없을 수 있다 (예: "○○지구 토지 및 지장물 열람공고") → 분류 칸 → 보상계획 순
    const cat = cfg.cols.cat != null ? r.cells[cfg.cols.cat] || '' : '';
    const stage = stageOf(title) || CAT_STAGE.find(([re]) => re.test(cat))?.[1] || 'plan';
    const t = typeOf(title);
    const projectName = (t ? projectNameOf(title, t.keyword) : null) || (cfg.regionFrom ? nameBeforeAction(title) : null);
    let region;
    if (cfg.regionFrom === 'gyeonggi') {
      region = gyeonggiOf(title);
      if (!region && cfg.unknownRegion !== 'review') { stats.dropped++; continue; }
      region = region || { sido: null, sigungu: null };
    } else {
      region = cfg.sido ? { sido: cfg.sido, sigungu: cfg.sigungu || regionOf(title).sigungu || null } : regionOf(cfg.operator || '');
    }
    const href = r.links.find((h) => !/^(#|javascript:)/i.test(h));
    const high = !!projectName && !!region.sido && (!!t || !!cfg.regionFrom);
    out.push({
      stage, type: t?.type || '', projectName: projectName || title, region, date, title,
      url: href ? new URL(href, cfg.linkBase || cfg.listUrl).toString() : cfg.listUrl.replace('{page}', '1'),
      operator: cfg.operator || '', source: cfg.id,
      confidence: high ? 'high' : 'low', reason: high ? '게시판 보상 공고' : !region.sido ? '지역 불명' : '사업명을 제목에서 뽑지 못함',
    });
  }
  return out;
}

export async function fetchBoard(cfg, { fetchImpl = fetch, robots = robotsGate(fetchImpl), delayMs = 1500, log = () => {} } = {}) {
  const url1 = cfg.listUrl.replace('{page}', '1');
  const gate = await robots(url1);
  if (gate !== 'allowed') throw new Error(`${cfg.id}: robots.txt ${gate === 'disallowed' ? '수집 불허' : '확인 불가'} — 수집하지 않습니다`);
  const out = [];
  for (let p = 1; p <= (cfg.pages || 1); p++) {
    if (p > 1) await sleep(delayMs);
    const res = await fetchImpl(cfg.listUrl.replace('{page}', String(p)), { headers: { 'user-agent': USER_AGENT } });
    if (!res.ok) throw new Error(`${cfg.id}: HTTP ${res.status}`);
    const stats = {};
    const c = boardRowsToCandidates(await res.text(), cfg, stats);
    log(`  ${cfg.id} ${p}쪽 보상 공고 ${c.length}건${stats.dropped ? ` (다른 지역 ${stats.dropped}건 제외)` : ''}`);
    out.push(...c);
  }
  return out;
}
