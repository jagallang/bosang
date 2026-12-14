#!/usr/bin/env node
/**
 * 브이월드 연결 시험 (docs/작업지시서-브이월드.md 1~2단계). 이번 범위는 지도 부분 A~B만.
 *   npm run vworld:probe
 * - 키 값은 출력하지 않는다(있음/없음, 도메인 호스트 이름만). 저장·출력하는 주소의 키 자리는 *** 로 바꾼다.
 * - 엔드포인트당 한 번만 부른다. 요청 사이 300ms. Referer는 등록 주소로(브라우저와 같게).
 * - 응답 일부는 tmp/vworld-probe/에 저장한다(커밋 안 함).
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadEnvLocal } from '../collect/lib/env.mjs';

/** 글 안의 키들을 *** 로 */
export function maskKeys(text, keys) {
  let out = String(text);
  for (const k of keys.filter(Boolean)) out = out.split(k).join('***');
  return out;
}

/** 시험할 요청 목록. 키가 없으면 skip에 이유 */
export function probeRequests({ mapKey = '', domain = '', dataKey = '' } = {}) {
  const wms = (layers, bbox) => {
    const u = new URL('https://api.vworld.kr/req/wms');
    Object.entries({ service: 'WMS', request: 'GetMap', version: '1.3.0', layers, styles: layers, crs: 'EPSG:4326', bbox, width: 256, height: 256,
      format: 'image/png', transparent: 'true', key: mapKey, domain }).forEach(([k, v]) => u.searchParams.set(k, String(v)));
    return u.toString();
  };
  const noMap = !mapKey || !domain ? '키 없음' : '';
  return [
    { id: 'A', what: '배경지도 타일(WMTS)', url: noMap ? '' : `https://api.vworld.kr/req/wmts/1.0.0/${mapKey}/Base/7/49/109.png`, expect: 'image/png', skip: noMap },
    { id: 'A2', what: '위성 타일', url: noMap ? '' : `https://api.vworld.kr/req/wmts/1.0.0/${mapKey}/Satellite/7/49/109.jpeg`, expect: 'image/jpeg', skip: noMap },
    { id: 'A3', what: '지명 겹침 타일(Hybrid)', url: noMap ? '' : `https://api.vworld.kr/req/wmts/1.0.0/${mapKey}/Hybrid/7/49/109.png`, expect: 'image/png', skip: noMap },
    { id: 'A4', what: '회색 타일(white)', url: noMap ? '' : `https://api.vworld.kr/req/wmts/1.0.0/${mapKey}/white/7/49/109.png`, expect: 'image/png', skip: noMap },
    { id: 'B', what: '겹쳐 보기 WMS 택지개발지구', url: noMap ? '' : wms('lt_c_lhblpn', '37.2,126.8,37.6,127.3'), expect: 'image/png', skip: noMap },
    { id: 'B2a', what: 'WMS 산업단지', url: noMap ? '' : wms('lt_c_damdan', '37.2,126.8,37.6,127.3'), expect: 'image/png', skip: noMap },
    { id: 'B2b', what: 'WMS 지적도(아주 작은 범위)', url: noMap ? '' : wms('lp_pa_cbnd_bubun', '37.5660,126.9770,37.5670,126.9785'), expect: 'image/png', skip: noMap },
    { id: 'C~F', what: '2D 데이터·주소 검색·필지·용도지역', url: '', expect: '', skip: dataKey ? '이번 범위 아님(지도 A~B만)' : '키 없음' },
  ];
}

/** 응답 판정. 그림이 와야 성공. XML·JSON이면 오류 문구를 뽑는다(추측하지 않고 응답 글자 그대로) */
export function judge({ status, type, size, text }, expect) {
  if (status !== 200) return { ok: false, error: `HTTP ${status}${text ? ` ${errorText(text)}` : ''}`.trim() };
  if (expect && String(type).startsWith(expect)) return size >= 1024 ? { ok: true, error: '' } : { ok: false, error: '이미지가 1KB 미만' };
  return { ok: false, error: errorText(text) || `예상 ${expect}, 받은 ${type}` };
}

function errorText(text) {
  const t = String(text || '');
  const code = t.match(/code="([^"]+)"/)?.[1] || t.match(/exceptionCode="([^"]+)"/)?.[1] || t.match(/"code"\s*:\s*"([^"]+)"/)?.[1] || '';
  const msg = t.match(/<ServiceException[^>]*>([^<]*)</)?.[1] || t.match(/<ExceptionText>(?:<!\[CDATA\[)?([^\]<]*)/)?.[1] || t.match(/"text"\s*:\s*"([^"]+)"/)?.[1] || '';
  return [code, msg.trim()].filter(Boolean).join(' ');
}

async function main() {
  const root = join(dirname(fileURLToPath(import.meta.url)), '../..');
  loadEnvLocal(root);
  const mapKey = process.env.VWORLD_MAP_KEY || '', dataKey = process.env.VWORLD_KEY || '', domain = process.env.VWORLD_DOMAIN || '';
  console.log('1단계 키 확인');
  console.log(`  VWORLD_MAP_KEY ${mapKey ? '있음' : '없음'} · VWORLD_KEY ${dataKey ? '있음' : '없음'} · VWORLD_DOMAIN ${domain ? `있음(호스트 ${domain.split(':')[0]})` : '없음'}`);
  const out = join(root, 'tmp', 'vworld-probe');
  mkdirSync(out, { recursive: true });
  const keys = [mapKey, dataKey];
  console.log('\n2단계 (A~B 지도)');
  console.log('  #     무엇                          결과   HTTP  Content-Type          크기     오류');
  for (const r of probeRequests({ mapKey, domain, dataKey })) {
    if (r.skip) { console.log(`  ${r.id.padEnd(5)} ${r.what.padEnd(28)} ${r.skip}`); continue; }
    let row;
    try {
      const res = await fetch(r.url, { headers: { Referer: `http://${domain}` } });
      const buf = Buffer.from(await res.arrayBuffer());
      const type = res.headers.get('content-type') || '';
      const text = /xml|json|text|html/.test(type) ? buf.toString('utf8').slice(0, 2000) : '';
      const j = judge({ status: res.status, type, size: buf.length, text }, r.expect);
      writeFileSync(join(out, `${r.id}.txt`), maskKeys(`${r.url}\n${res.status} ${type} ${buf.length}\n${text}`, keys));
      row = [j.ok ? '성공' : '실패', res.status, type, buf.length, maskKeys(j.error, keys)];
    } catch (e) { row = ['실패', '-', '-', 0, maskKeys(e.message, keys)]; }
    console.log(`  ${r.id.padEnd(5)} ${r.what.padEnd(28)} ${String(row[0]).padEnd(4)} ${String(row[1]).padEnd(5)} ${String(row[2]).padEnd(21)} ${String(row[3]).padStart(7)}  ${row[4]}`);
    await new Promise((res) => setTimeout(res, 300));
  }
  console.log(`\n응답 일부(키 가림): tmp/vworld-probe/`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main().catch((e) => { console.error(`✗ ${e.message}`); process.exit(1); });
