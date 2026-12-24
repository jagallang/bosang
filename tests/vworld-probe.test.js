// 브이월드 연결 시험 스크립트의 순수 부분만 시험한다 (네트워크 안 씀)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { maskKeys, probeRequests, judge } from '../scripts/vworld/probe.mjs';

test('키 가리기: 주소·문구 안의 키를 *** 로', () => {
  assert.equal(maskKeys('https://x/wmts/1.0.0/ABC-123/Base/7/49/109.png?key=ABC-123', ['ABC-123', '']), 'https://x/wmts/1.0.0/***/Base/7/49/109.png?key=***');
});

test('요청 목록: 지도 키 없으면 A~B는 키 없음, 데이터 키 없으면 C~F도 키 없음', () => {
  const none = probeRequests({});
  assert.deepEqual(none.map((r) => [r.id, r.skip]), [['A', '키 없음'], ['A2', '키 없음'], ['A3', '키 없음'], ['A4', '키 없음'], ['B', '키 없음'], ['B2a', '키 없음'], ['B2b', '키 없음'], ['C~F', '키 없음']]);
  const map = probeRequests({ mapKey: 'K', domain: 'localhost:8080', dataKey: 'D' });
  assert.equal(map.find((r) => r.id === 'A').url, 'https://api.vworld.kr/req/wmts/1.0.0/K/Base/7/49/109.png');
  assert.match(map.find((r) => r.id === 'B').url, /layers=lt_c_lhblpn&styles=lt_c_lhblpn.*key=K&domain=localhost%3A8080/);
  assert.equal(map.find((r) => r.id === 'C~F').skip, '이번 범위 아님(지도 A~B만)');
});

test('판정: 그림이 와야 성공, XML이면 오류 문구를 뽑는다', () => {
  assert.deepEqual(judge({ status: 200, type: 'image/png', size: 2048, text: '' }, 'image/png'), { ok: true, error: '' });
  assert.deepEqual(judge({ status: 200, type: 'image/png', size: 300, text: '' }, 'image/png'), { ok: false, error: '이미지가 1KB 미만' });
  assert.deepEqual(judge({ status: 200, type: 'text/xml', size: 200, text: '<ServiceException code="INVALID_KEY">인증키 오류</ServiceException>' }, 'image/png'),
    { ok: false, error: 'INVALID_KEY 인증키 오류' });
  // WMTS 오류(OWS ExceptionReport) — 12-14 실제 응답 모양
  const ows = '<ExceptionReport><Exception exceptionCode="InvalidParameterValue" locator="tiletype"><ExceptionText><![CDATA[tiletype 파라미터의 값이 유효한 범위를 넘었습니다.]]></ExceptionText></Exception></ExceptionReport>';
  assert.deepEqual(judge({ status: 200, type: 'application/xml;charset=UTF-8', size: 599, text: ows }, 'image/png'),
    { ok: false, error: 'InvalidParameterValue tiletype 파라미터의 값이 유효한 범위를 넘었습니다.' });
});
