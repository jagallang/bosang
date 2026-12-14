// 지도 틀(VMap)의 순수 부분: 배경·겹쳐 보기 설정, 주소 만들기, 기억한 선택 읽기
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BASES, OVERLAYS, PENDING_OVERLAYS, wmtsUrls, wmsOptions, overlayState, parsePrefs, mapNotice } from '../site/lib/vmapLayers.mjs';

test('배경: 일반·위성+지명·회색, 12-14 시험에서 확인된 tiletype만', () => {
  assert.deepEqual(BASES.map((b) => b.id), ['base', 'satellite', 'gray']);
  assert.deepEqual(wmtsUrls('K', 'base'), ['https://api.vworld.kr/req/wmts/1.0.0/K/Base/{z}/{y}/{x}.png']);
  assert.deepEqual(wmtsUrls('K', 'satellite'), [
    'https://api.vworld.kr/req/wmts/1.0.0/K/Satellite/{z}/{y}/{x}.jpeg',
    'https://api.vworld.kr/req/wmts/1.0.0/K/Hybrid/{z}/{y}/{x}.png',
  ]);
  assert.deepEqual(wmtsUrls('K', 'gray'), ['https://api.vworld.kr/req/wmts/1.0.0/K/white/{z}/{y}/{x}.png']);
  assert.deepEqual(wmtsUrls('', 'base'), []);
  assert.deepEqual(wmtsUrls('K', '없는 배경'), wmtsUrls('K', 'base'));
});

test('겹쳐 보기: 확인된 레이어 셋만, 용도지역은 확인 필요로 뺀다', () => {
  assert.deepEqual(OVERLAYS.map((o) => o.id), ['lt_c_lhblpn', 'lt_c_damdan', 'lp_pa_cbnd_bubun']);
  assert.equal(OVERLAYS.find((o) => o.id === 'lp_pa_cbnd_bubun').minZoom, 15);
  assert.ok(PENDING_OVERLAYS.some((o) => o.name === '용도지역' && /확인 필요/.test(o.note)));
  assert.deepEqual(wmsOptions(OVERLAYS[0], 'K', 'cqcl.kr'), {
    layers: 'lt_c_lhblpn', styles: 'lt_c_lhblpn', format: 'image/png', transparent: true, version: '1.3.0', key: 'K', domain: 'cqcl.kr', minZoom: 0, opacity: 0.75,
  });
});

test('겹쳐 보기 상태: 15레벨 아래 지적도는 켜 둬도 안 보이고 안내', () => {
  const cad = OVERLAYS[2];
  assert.deepEqual(overlayState(cad, true, 12), { show: false, hint: '15레벨 이상에서 보입니다 (지금 12)' });
  assert.deepEqual(overlayState(cad, true, 15), { show: true, hint: '' });
  assert.deepEqual(overlayState(cad, false, 17), { show: false, hint: '' });
  assert.deepEqual(overlayState(OVERLAYS[0], true, 7), { show: true, hint: '' });
});

test('기억한 선택 읽기: 이상한 값은 버리고 기본값', () => {
  assert.deepEqual(parsePrefs('{"base":"satellite","overlays":["lp_pa_cbnd_bubun","zz"]}'), { base: 'satellite', overlays: ['lp_pa_cbnd_bubun'] });
  assert.deepEqual(parsePrefs('깨진 글'), { base: 'base', overlays: [] });
  assert.deepEqual(parsePrefs(null, { base: 'satellite', overlays: ['lp_pa_cbnd_bubun'] }), { base: 'satellite', overlays: ['lp_pa_cbnd_bubun'] });
  assert.deepEqual(parsePrefs('{"base":"gray2"}'), { base: 'base', overlays: [] });
});

test('안내 문구: 키 없음 / 타일 실패 / 정상', () => {
  assert.match(mapNotice({ key: '', failed: false }), /브이월드 키가 없어 OpenStreetMap/);
  assert.match(mapNotice({ key: 'K', failed: true }), /불러오지 못해 OpenStreetMap.*등록한 주소/);
  assert.equal(mapNotice({ key: 'K', failed: false }), '');
});
