/**
 * 지도 틀(VMap) 설정과 주소 만들기 (순수 함수). 화면은 site/components/VMap.js.
 * 레이어 이름은 docs/작업지시서-브이월드.md 2단계에서 실제로 확인한 것만 쓴다(2026-12-14).
 * - WMTS tiletype 허용값(서버 오류 응답 기준): Base, midnight, Hybrid, Satellite, white. 'gray'는 없다 → 회색은 white.
 */
const WMTS = 'https://api.vworld.kr/req/wmts/1.0.0';

export const BASES = [
  { id: 'base', name: '일반', tiles: [['Base', 'png']] },
  { id: 'satellite', name: '위성+지명', tiles: [['Satellite', 'jpeg'], ['Hybrid', 'png']] },
  { id: 'gray', name: '회색', tiles: [['white', 'png']] },
];

/** WMS 겹쳐 보기 — 12-14 시험(B·B2)에서 그림이 온 레이어만 */
export const OVERLAYS = [
  { id: 'lt_c_lhblpn', name: '택지개발지구' },
  { id: 'lt_c_damdan', name: '산업단지' },
  { id: 'lp_pa_cbnd_bubun', name: '지적도', minZoom: 15 },
];

/** 아직 이름을 확인하지 못해 화면에 넣지 않은 레이어 */
export const PENDING_OVERLAYS = [
  { name: '용도지역', note: '브이월드 WMS 레이어 이름 확인 필요(도시·관리·농림·자연환경보전)' },
];

/** 배경 하나의 타일 주소 목록(아래부터 쌓는 순서). 키가 없으면 빈 목록 */
export function wmtsUrls(key, baseId) {
  if (!key) return [];
  const b = BASES.find((x) => x.id === baseId) || BASES[0];
  return b.tiles.map(([layer, ext]) => `${WMTS}/${key}/${layer}/{z}/{y}/{x}.${ext}`);
}

/** Leaflet tileLayer.wms 옵션 */
export function wmsOptions(o, key, domain) {
  return { layers: o.id, styles: o.id, format: 'image/png', transparent: true, version: '1.3.0', key, domain, minZoom: o.minZoom || 0, opacity: 0.75 };
}

/** 켠 겹쳐 보기가 지금 확대 단계에서 보이는지와 안내 */
export function overlayState(o, on, zoom) {
  if (!on) return { show: false, hint: '' };
  if (o.minZoom && zoom < o.minZoom) return { show: false, hint: `${o.minZoom}레벨 이상에서 보입니다 (지금 ${zoom})` };
  return { show: true, hint: '' };
}

/** localStorage에 기억한 글 → { base, overlays }. 모르는 값은 버린다 */
export function parsePrefs(text, defaults = { base: 'base', overlays: [] }) {
  let p = null;
  try { p = text ? JSON.parse(text) : null; } catch { p = null; }
  if (!p || typeof p !== 'object') return { base: defaults.base, overlays: [...defaults.overlays] };
  const base = BASES.some((b) => b.id === p.base) ? p.base : 'base';
  const overlays = Array.isArray(p.overlays) ? p.overlays.filter((id) => OVERLAYS.some((o) => o.id === id)) : [];
  return { base, overlays };
}

/** 지도 위 안내 문구. 정상이면 '' */
export function mapNotice({ key, failed }) {
  if (!key) return '브이월드 키가 없어 OpenStreetMap으로 표시합니다. 배경 전환과 겹쳐 보기는 키를 넣고 다시 빌드하면 나옵니다.';
  if (failed) return '브이월드 지도를 불러오지 못해 OpenStreetMap으로 표시합니다. 브이월드 키에 등록한 주소에서 열어야 합니다.';
  return '';
}
