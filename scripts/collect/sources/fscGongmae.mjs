/**
 * 금융위원회_공매자산정보조회서비스 (공공데이터포털, API-OA-50.1 getPublDispAsse).
 *   http://apis.data.go.kr/1160100/service/GetPublDispAsseInfoService/getPublDispAsse
 * - 요청 조건은 basDt(기준일자)뿐이다. 토지·매각만 골라 받을 수 없어서 전부 받으며 쪽마다 거른다.
 * - 2026-12-13 실측: 전체 268,447건, 최신 기준일(전날)만 조회됨, 1쪽 5,000건까지 받음.
 * - 담당자 이름·전화번호는 공개 정보라 그대로 둔다(LK 결정 2026-12-13).
 */
import { pick } from '../lib/publicDataApi.mjs';
import { normDate } from './eumGosiCsv.mjs';
import { amount } from './onbid.mjs';
import { cleanText } from '../lib/mojibake.mjs';

export const SOURCE = '금융위 공매자산';

export const DEFAULT_MAPPING = {
  id: ['ntnlAstObjcMngNo'], name: ['ntnlAstObjcNm'],
  address: ['ntnlAstLctnNoloAdr'], roadAddress: ['ntnlAstLctnRdnmAdr'],
  sido: ['ntnlAstLctnSidoNm'], sigungu: ['ntnlAstLctnSggNm'],
  lcls: ['ntnlAstLccd'], mcls: ['ntnlAstMccd'], useM: ['ntnlAstMccdNm'], useS: ['ntnlAstSccdNm'],
  area: ['ntnlAstLandArVal'], appraisal: ['apsEvlAvgAmt'], minPrice: ['mnmPusaPric'], minRatio: ['mnmBdprcRat'],
  saleDate: ['pusaDt'], openDate: ['opbiDt'], noticeDate: ['fstPbcnDt'], failCount: ['pusaFbidFcnt'],
  shareRatio: ['ntnlAstShrRat'], status: ['ntnlAstObjcStusNm'], disposalCode: ['dsslAstDspMcd'], disposal: ['dsslAstDspMcdNm'],
  org: ['dsslAstExcuInstNm'], mandator: ['dsslAstMndtInstNm'], dept: ['dsslAstInstBrofNm'],
  contactName: ['dsslAstInstChgrFnm'], contactTel: ['dsslAstInstChgrTlno'], basDt: ['basDt'],
};

/**
 * 기본 거름: 부동산(10000) 중 토지(10100), 임대(대부, 0002) 제외, 끝난 물건 제외.
 * 이름 대신 코드로 거른다 — 응답에 글자가 깨진 행이 섞여 온다(실측).
 */
export const DEFAULT_FILTER = {
  lcls: ['10000'], mcls: ['10100'],
  excludeDisposal: ['0002'],
  excludeStatus: ['취소', '낙찰', '인터넷입찰마감'],
};

const num0 = (s) => { const n = amount(s); return n ? n : null; }; // 이 API는 값이 없으면 "0"을 준다

/** 원본 item을 남길지 (쪽마다 바로 거르는 데 쓴다) */
export function keepRaw(raw, filter = DEFAULT_FILTER, mapping = DEFAULT_MAPPING) {
  const f = { ...DEFAULT_FILTER, ...filter };
  const m = (k) => pick(raw, mapping[k] ?? DEFAULT_MAPPING[k]) || '';
  if (f.lcls?.length && !f.lcls.includes(m('lcls'))) return false;
  if (f.mcls?.length && !f.mcls.includes(m('mcls'))) return false;
  if (f.excludeDisposal?.includes(m('disposalCode'))) return false;
  if (f.excludeStatus?.includes(m('status'))) return false;
  return true;
}

/** "예천군  용궁면  가야리" → 예천군 */
const firstWord = (s) => String(s || '').trim().split(/\s+/)[0] || '';

/** 원본 item → 보상경매 툴 물건 (onbidItemToAuction과 같은 모양 + 담당자) */
export function fscItemToAuction(raw, mapping = DEFAULT_MAPPING, { today } = {}) {
  // 글자가 깨져 온 칸은 되돌리고, 못 되돌리면 비운다(시도는 화면에서 주소로 다시 찾는다)
  const m = (k) => { const v = pick(raw, mapping[k] ?? DEFAULT_MAPPING[k]); return typeof v === 'string' ? cleanText(v) : v; };
  const mng = m('id');
  if (!mng) return null;
  const ratio = amount(m('shareRatio'));
  const contact = { dept: m('dept') || '', name: m('contactName') || '', tel: m('contactTel') || '' };
  return {
    id: `fsc-${mng}`,
    source: SOURCE,
    case: [m('disposal'), m('mandator') !== m('disposal') && m('mandator') && `위임 ${m('mandator')}`, `물건 ${mng}`].filter(Boolean).join(' · '),
    name: m('name') || '',
    address: m('address') || [m('sido'), firstWord(m('sigungu'))].filter(Boolean).join(' '),
    roadAddress: m('roadAddress') || '',
    sido: m('sido') || '',
    sigungu: firstWord(m('sigungu')),
    pnu: '',
    landUse: [m('useM'), m('useS')].filter(Boolean).join(' / '),
    areaM2: num0(m('area')),
    appraisal: num0(m('appraisal')),
    minPrice: num0(m('minPrice')),
    minRatio: num0(m('minRatio')),
    saleDate: normDate(m('saleDate')) || '',
    openDate: normDate(m('openDate')) || '',
    noticeDate: normDate(m('noticeDate')) || '',
    bidEnd: '',
    failCount: amount(m('failCount')) ?? 0,
    share: ratio != null && ratio > 0 && ratio < 100,
    status: m('status') || '',
    org: m('org') || '',
    contact,
    url: '',
    basDt: normDate(m('basDt')) || '',
    collectedAt: today || new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10),
  };
}
