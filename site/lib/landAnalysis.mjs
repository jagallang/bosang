/**
 * 토지 단계별 분석 (순수 함수). 절차 설명은 docs/토지분석절차.md, 화면은 보상경매 상세.
 * 각 단계는 { id, no, title, status, summary, findings[], todo[], links[] }.
 * status: 'ok' 확인됨·문제 없음 · 'warn' 주의할 것 있음 · 'todo' 사람이 직접 확인해야 함
 * 판단은 하지 않고 확인할 것과 근거를 보여 준다(점수는 marketStats.scoreItem).
 */
import { currentStage, recognitionCheck, PHASE_TEXT, RECOGNITION_CONFIDENCE, sigunguOfAddress } from './infoModel.mjs';

export const EUM_LAND = 'https://www.eum.go.kr/web/ar/lu/luLandDet.jsp';
export const EUM_GOSI = 'https://www.eum.go.kr/web/gs/gv/gvGosiList.jsp';
export const EUM_HEARING = 'https://www.eum.go.kr/web/cp/hr/hrPeopleHearList.jsp';
/** 국가법령정보센터 자치법규 검색 (2026-12-15 확인: query로 바로 결과가 열림) */
export const ordinanceUrl = (q) => `https://www.law.go.kr/ordinSc.do?menuId=3&subMenuId=27&tabMenuId=139&query=${encodeURIComponent(q)}`;

export const STEPS = [
  ['eum', '토지이음 토지이용계획'],
  ['plans', '상위계획(국토종합·도시기본·도시관리)'],
  ['ordinance', '시·군 조례'],
  ['project', '공익사업 연계'],
  ['permit', '토지거래허가'],
  ['rights', '권리·물건'],
  ['price', '가격'],
  ['exit', '출구'],
];

// ── 지역·지구 이름 나누기 ─────────────────────────────

const USE_AREA = /(주거지역|상업지역|공업지역|녹지지역|관리지역|농림지역|자연환경보전지역)$/;
const FACILITY = /(도로|대로|중로|소로|광로|공원|녹지|광장|주차장|학교|철도|하천|유수지|도시계획시설)/;
const PERMIT = /토지거래.*허가구역/;
const LIMITS = [
  [/개발제한구역/, '개발제한구역: 건축·형질변경이 엄격히 묶인다. 보상은 개발제한구역 상태 그대로 평가'],
  [/농업진흥구역/, '농업진흥구역: 농업 목적 외 이용이 어렵다'],
  [/농업보호구역/, '농업보호구역: 건축 용도가 제한된다'],
  [/보전산지/, '보전산지: 산지전용이 어렵다'],
  [/군사기지|군사시설/, '군사기지·군사시설 보호구역: 건축에 군 협의가 필요하다'],
  [/문화유산|문화재/, '문화유산 보존지역: 공사 전 허가·조사가 필요할 수 있다'],
  [/상수원|수변구역/, '상수원·수변구역: 건축·영업 제한이 있다'],
];

/** 브이월드·토지이음 지역지구 목록을 성격별로 나눈다. zones: [{ name, relation }] */
export function classifyZones(zones = []) {
  const live = zones.filter((z) => z && z.name && z.relation !== '접함');
  return {
    useArea: live.filter((z) => USE_AREA.test(z.name)).map((z) => z.name),
    facility: live.filter((z) => FACILITY.test(z.name) && !USE_AREA.test(z.name)).map((z) => `${z.name}${z.relation ? `(${z.relation})` : ''}`),
    permit: live.some((z) => PERMIT.test(z.name)),
    limits: LIMITS.filter(([re]) => live.some((z) => re.test(z.name))).map(([, t]) => t),
  };
}

/** 물건 자료에 있는 지역지구 전부 (예전 자료는 strong·other만 있다) */
export function zonesOf(it) {
  const z = it?.zoning;
  if (!z || z.error) return null;
  return z.zones || [...(z.strong || []), ...(z.other || [])];
}

// ── 토지거래허가 ──────────────────────────────────────

/**
 * 사업지구의 허가구역 지정이 그 날짜에 유효한가.
 * 'in' 구역 안 · 'expired' 기간 끝남 · 'before' 지정 전 · 'unknown' 모름
 */
export function permitStatus(project, date) {
  const z = project?.permitZone;
  if (!z || z.confidence === 'unknown') return { state: 'unknown', zone: z || null };
  const d = date || '';
  if (z.from && z.to) return { state: d < z.from ? 'before' : d > z.to ? 'expired' : 'in', zone: z };
  if (z.from) return { state: d >= z.from ? 'in' : 'before', zone: z, openEnd: true };
  if (z.asOf) return { state: 'in', zone: z, openEnd: true, approx: true };
  return { state: 'unknown', zone: z };
}

export const PERMIT_TEXT = { in: '허가구역 안', expired: '허가구역 기간 끝남(재지정 확인)', before: '허가구역 지정 전', unknown: '허가구역 여부 모름' };

/** 매각 종류: 법원 경매·공매·모름 */
export function saleKind(it) {
  if (/타경/.test(it?.case || '') || /법원/.test(it?.source || '')) return 'court';
  if (/온비드|공매|금융위/.test(it?.source || '')) return 'public';
  return 'unknown';
}

const FARM = /(^|\/|\s)(전|답|과수원)(\s|$|\/)/;

// ── 단계별 분석 ───────────────────────────────────────

/**
 * item: 경공매 물건, hit: { project, by } 또는 null, near: 같은 시군구 사업 목록
 * acquireDate: 취득(낙찰) 예정일, ontology: 단계 정의
 */
export function analyzeLand({ item: it = {}, hit = null, near = [], acquireDate = '', ontology = null }) {
  const project = hit?.project || null;
  const sido = project?.region?.sido || '';
  const sigungu = sigunguOfAddress(it.address, sido) || (project?.region?.sigungu || '').split(/[·,]/)[0].trim() || '';
  const city = sigungu.split(' ')[0];
  const zones = zonesOf(it);
  const cz = zones ? classifyZones(zones) : null;
  const out = [];
  const step = (id, s) => out.push({ id, no: out.length + 1, title: STEPS.find(([k]) => k === id)[1], findings: [], todo: [], links: [], ...s });

  // 1. 토지이음
  {
    const f = [], t = [];
    if (cz) {
      f.push(cz.useArea.length ? `용도지역: ${cz.useArea.join(', ')}` : '용도지역: 자료에 없음');
      if (cz.facility.length) f.push(`도시계획시설·관련 지구: ${cz.facility.join(', ')}`);
      f.push(...cz.limits);
      if (cz.permit) f.push('토지거래계약 허가구역에 들어 있음');
    }
    t.push(`토지이음에서 "${it.address || '주소'}"를 검색해 지역·지구, 행위제한, 건폐율·용적률, 근거 조례 조문을 확인`);
    if (!cz) t.push(it.pnu ? '브이월드 판정 전 — npm run collect:zoning' : 'PNU가 없어 자동 판정을 못 함');
    step('eum', {
      status: cz ? (cz.limits.length ? 'warn' : 'ok') : 'todo',
      summary: cz ? `지역·지구 ${zones.length}개 확인(브이월드, ${it.zoning.checkedAt || '날짜 없음'})` : '자동 판정 자료 없음',
      findings: f, todo: t,
      links: [{ label: '토지이음 토지이용계획 열람', url: EUM_LAND }],
    });
  }

  // 2. 상위계획
  {
    const f = ['국토종합계획: 제5차(2020~2040)는 전국 방향만 정한다. 개별 필지 판단에는 직접 쓰이지 않는다'];
    const basic = project?.plans?.basic;
    if (basic) f.push(`도시·군기본계획: ${basic.name}${basic.note ? ` — ${basic.note}` : ''}`);
    if (cz?.useArea.length) f.push(`도시·군관리계획(용도지역): ${cz.useArea.join(', ')}`);
    if (cz?.facility.length) f.push(`도시·군관리계획(도시계획시설 결정): ${cz.facility.join(', ')} — 시설 사업이 실시되면 수용·보상 대상`);
    const t = [];
    if (!basic) t.push(`${city || '해당 시·군'} 도시·군기본계획의 토지이용계획(시가화예정용지 등)에 이 땅이 들어가는지 확인`);
    t.push('도시·군관리계획 변경 입안·공람(주민의견청취)이 진행 중인지 토지이음 "주민의견청취 공람"에서 확인');
    step('plans', {
      status: cz?.facility.length ? 'warn' : 'todo',
      summary: cz?.facility.length ? '도시계획시설이 걸려 있음' : '기본계획은 사람이 확인',
      findings: f, todo: t,
      links: [
        { label: '토지이음 고시정보(도시기본계획·관리계획 고시)', url: EUM_GOSI },
        { label: '토지이음 주민의견청취 공람', url: EUM_HEARING },
      ],
    });
  }

  // 3. 조례
  {
    const name = city || '시·군';
    step('ordinance', {
      status: 'todo',
      summary: `${name} 조례로 건폐율·용적률·개발행위허가 기준이 정해진다`,
      findings: ['토지이음 행위제한 화면에 이 땅에 걸린 조례 조문이 함께 나온다'],
      todo: ['도시계획 조례: 용도지역별 건폐율·용적률, 개발행위허가(경사도·입목본수) 기준', '건축 조례: 대지의 분할 제한 면적, 접도 기준'],
      links: city ? [
        { label: `${name} 도시계획 조례`, url: ordinanceUrl(`${name} 도시계획 조례`) },
        { label: `${name} 건축 조례`, url: ordinanceUrl(`${name} 건축 조례`) },
      ] : [],
    });
  }

  // 4. 공익사업
  if (project) {
    const stage = ontology ? currentStage(project, ontology) : null;
    const rc = recognitionCheck(project, acquireDate, ontology);
    const relief = rc.relief === true ? '충족' : rc.relief === false ? `미충족(${rc.reliefBy}까지 취득해야 함)` : '판단 불가';
    step('project', {
      status: rc.phase === 'after' ? 'warn' : 'ok',
      summary: `${project.name} — ${hit.by === 'pnu' ? 'PNU' : '지번'} 일치, ${stage ? stage.name : '단계 정보 없음'}`,
      findings: [
        `사업인정고시일: ${rc.rec.label || (rc.rec.kind === 'candidate' ? '지구 지정 전' : '미확인')}${rc.rec.confidence && rc.rec.label ? ` (${RECOGNITION_CONFIDENCE[rc.rec.confidence]})` : ''}`,
        `취득 예정일 ${acquireDate || '—'} 기준 ${PHASE_TEXT[rc.phase]} · 양도세 감면 2년 요건 ${relief}`,
      ],
      todo: ['보상계획 공고문으로 이주대책·대토 자격 기준일 확인'],
    });
  } else {
    step('project', {
      status: 'todo',
      summary: near.length ? `필지 일치는 없고 같은 시·군·구에 사업 ${near.length}곳` : '등록된 사업지구와 맞는 것이 없음',
      findings: near.slice(0, 3).map((p) => `같은 시·군·구: ${p.name}`),
      todo: ['사업지구 경계 안인지 토지이음 지형도면으로 확인'],
    });
  }

  // 5. 토지거래허가
  {
    const ps = project ? permitStatus(project, acquireDate) : { state: cz?.permit ? 'in' : 'unknown', zone: null };
    const kind = saleKind(it);
    const f = [];
    if (ps.zone?.name) f.push(`${ps.zone.name}${ps.zone.from ? ` · ${ps.zone.from}~${ps.zone.to || '끝 미확인'}` : ''}${ps.zone.notice ? ` · ${ps.zone.notice}` : ''}`);
    if (ps.zone?.note) f.push(ps.zone.note);
    if (ps.state === 'in') {
      f.push(kind === 'court' ? '법원 경매: 토지거래허가 규정이 적용되지 않는다(부동산거래신고법 제14조제2항)'
        : kind === 'public' ? '공매: 압류재산 공매는 허가 면제로 안내되나(온비드 공고문), 공매 종류별 면제 여부는 공고문으로 확인'
          : '매각 종류를 몰라 허가 필요 여부를 판단하지 못함');
      f.push('되팔 때는 사는 사람이 허가를 받아야 해 출구가 좁다');
    }
    step('permit', {
      status: ps.state === 'in' ? 'warn' : ps.state === 'unknown' ? 'todo' : 'ok',
      summary: PERMIT_TEXT[ps.state],
      findings: f,
      todo: ps.state === 'in' || ps.state === 'unknown' ? ['토지이음 "다른 법령 등에 따른 지역·지구" 칸에 토지거래계약 허가구역이 있는지 확인'] : [],
    });
  }

  // 6. 권리·물건
  {
    const f = [];
    if (it.share) f.push('지분 물건: 보상금도 지분만큼, 공유자와 협의·분할 문제');
    if (FARM.test(` ${it.landUse || ''} `)) f.push(`농지(${it.landUse}): ${saleKind(it) === 'public' ? '공매는 매각결정기일 전까지 농취증 제출' : '낙찰 후 농취증 제출'} — 1,000㎡ 미만·농업진흥구역 밖이면 주말·체험영농 가능`);
    if (saleKind(it) === 'public') f.push('압류재산 공매: 체납자가 체납액을 내면 공매가 취소될 수 있다');
    if ((+it.failCount || 0) >= 5) f.push(`유찰 ${it.failCount}회: 맹지·현황 도로·분묘 같은 이유가 있는지 확인`);
    step('rights', {
      status: f.length ? 'warn' : 'todo',
      summary: f.length ? `확인할 것 ${f.length}가지` : '등기·현황은 사람이 확인',
      findings: f,
      todo: ['등기부(선순위 권리·가처분), 현황(경작자·임차인·분묘·건물), 진입로(맹지 여부)'],
    });
  }

  // 7. 가격
  {
    const f = [];
    const r = +it.appraisal > 0 && +it.minPrice > 0 ? Math.round((it.minPrice / it.appraisal) * 100) : null;
    if (r != null) f.push(`최저가는 감정가의 ${r}%`);
    if (+it.officialPrice > 0 && +it.areaM2 > 0 && +it.minPrice > 0) {
      const off = it.officialPrice * it.areaM2;
      f.push(`공시지가 합계 ${Math.round(off).toLocaleString('ko-KR')}원 대비 최저가 ${Math.round((it.minPrice / off) * 100)}%`);
    }
    step('price', {
      status: r == null ? 'todo' : 'ok',
      summary: r == null ? '가격 자료 부족' : `감정가 대비 ${r}%`,
      findings: f,
      todo: ['토지이음 "공시지가·실거래가"와 시장 탭의 시세 비교로 주변 거래가 확인'],
    });
  }

  // 8. 출구
  {
    const plan = project?.outlook?.steps || [];
    step('exit', {
      status: project ? 'ok' : 'todo',
      summary: project ? '보상으로 나가는 길' : '보상 연계가 없으면 매각·활용 계획이 필요',
      findings: project ? plan.slice(0, 3).map((x) => `${x.month} ${x.label}`) : [],
      todo: ['아래 수익 계산에 예상 보상금·기간·세금을 넣어 목표 수익률(건당 500만원) 확인'],
    });
  }
  return out;
}
