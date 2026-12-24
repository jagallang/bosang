/**
 * 보상경매 화면용 순수 함수: 물건 ↔ 사업지구 매칭·정렬, 물건별 경고.
 * 사이트(/auction/)와 테스트가 함께 쓴다.
 */
import { findProjectsByParcel, regionHints } from './infoModel.mjs';
import { checkWarnings } from './auctionWarnings.mjs';

/** 사업지구 필지 일치 → 같은 시군구 → 나머지, 같은 순위 안에서는 매각기일 순 */
export function matchItems(items, projects) {
  const rank = (m) => (m.hits.length ? 0 : m.near.length ? 1 : 2);
  return (items || []).map((it, i) => {
    const hits = findProjectsByParcel(projects, { pnu: it.pnu, address: it.address });
    return { key: String(it.id || it.case || `item-${i}`), it, hits, near: hits.length ? [] : regionHints(projects, it.address) };
  }).sort((a, b) => rank(a) - rank(b) || String(a.it.saleDate || '').localeCompare(String(b.it.saleDate || '')));
}

/** 계산기 기본값: 저장된 값 → 물건 값 → 기본 가정 */
export function calcDefaults(it, saved = {}, today) {
  return {
    bid: saved.bid ?? it.minPrice ?? '',
    expectedComp: saved.expectedComp ?? it.appraisal ?? '',
    months: saved.months ?? 18,
    otherCosts: saved.otherCosts ?? 0,
    acqTaxRate: saved.acqTaxRate ?? 0.046,
    gainTaxRate: saved.gainTaxRate ?? 0.2,
    acquireDate: saved.acquireDate ?? it.saleDate ?? today,
    target: saved.target ?? 0.15,
  };
}

/** 물건 하나의 경고: 지분 → 사업지구 경고(택지·감면·시기·비사업용) */
export function itemWarnings({ item, hit, ontology, acquireDate, user = {} }) {
  const out = hit
    ? checkWarnings({ project: hit.project, ontology, acquireDate, user })
    : [{ level: 'mid', key: 'no-match', text: '사업지구 매칭이 없어 보상 관련 경고를 낼 수 없습니다.' }];
  if (item.share) out.unshift({ level: 'high', key: 'share', text: '지분 물건입니다. 보상금도 지분만큼만 받고, 공유자 협의·공유물분할 문제가 생길 수 있습니다.' });
  return out;
}
