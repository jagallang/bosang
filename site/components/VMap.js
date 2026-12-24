'use client';
/**
 * 지도 틀 — 브이월드 배경 전환(일반·위성+지명·회색), 겹쳐 보기(택지·산업단지·지적도), 키 없거나 실패하면 OpenStreetMap + 안내.
 * 쓰는 쪽(보상정보 지도, 대시보드)은 onMap({ L, map })으로 지도를 받아 자기 점·경계를 올린다.
 * 설정과 주소 만들기는 site/lib/vmapLayers.mjs(순수 함수).
 */
import { useEffect, useRef, useState } from 'react';
import 'leaflet/dist/leaflet.css';
import { BASES, OVERLAYS, wmtsUrls, wmsOptions, overlayState, parsePrefs, mapNotice } from '../lib/vmapLayers.mjs';

const KEY = process.env.NEXT_PUBLIC_VWORLD_KEY || '';
const DOMAIN = process.env.NEXT_PUBLIC_VWORLD_DOMAIN || '';
const ATTR = '&copy; <a href="https://www.vworld.kr">브이월드</a>';
const OSM_ATTR = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>';

export default function VMap({ onMap, label = '지도', storageKey = 'vmap', defaults, view = [[36.4, 127.8], 7], className = '' }) {
  const el = useRef(null);
  const api = useRef({});
  const [prefs, setPrefs] = useState(() => parsePrefs(null, defaults));
  const [failed, setFailed] = useState(false);
  const [zoom, setZoom] = useState(view[1]);
  const [ready, setReady] = useState(false);

  // 기억한 선택 읽기 (브라우저에서만)
  useEffect(() => {
    try { setPrefs(parsePrefs(window.localStorage.getItem(storageKey), defaults)); } catch { /* 저장소를 못 쓰면 기본값 */ }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storageKey]);
  useEffect(() => { try { window.localStorage.setItem(storageKey, JSON.stringify(prefs)); } catch { /* 무시 */ } }, [prefs, storageKey]);

  // 지도 만들기 (한 번)
  useEffect(() => {
    let map, dead = false;
    import('leaflet').then(({ default: L }) => {
      if (dead || !el.current) return;
      map = L.map(el.current, { zoomControl: true, attributionControl: true, minZoom: 6, maxZoom: 19 }).setView(view[0], view[1]);
      map.on('zoomend', () => setZoom(map.getZoom()));
      api.current = { L, map, base: [], wms: new Map(), ok: 0, fail: 0 };
      if (!KEY) L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: OSM_ATTR }).addTo(map);
      setZoom(map.getZoom());
      setReady(true);
      onMap?.({ L, map });
    });
    return () => { dead = true; if (map) map.remove(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 배경 바꾸기. 앞쪽 타일이 계속 실패하면(등록하지 않은 주소 등) OSM으로
  useEffect(() => {
    const cur = api.current;
    const { L, map } = cur;
    if (!map || !KEY || failed) return;
    cur.base.forEach((t) => map.removeLayer(t));
    cur.base = wmtsUrls(KEY, prefs.base).map((url) => L.tileLayer(url, { maxZoom: 19, attribution: ATTR })
      .on('tileload', () => { cur.ok++; })
      .on('tileerror', () => {
        cur.fail++;
        if (!cur.ok && cur.fail >= 4) {
          cur.base.forEach((t) => map.removeLayer(t));
          cur.base = [L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: OSM_ATTR }).addTo(map)];
          setFailed(true);
        }
      }).addTo(map));
    cur.base.forEach((t) => t.bringToBack());
  }, [prefs.base, failed, ready]);

  // 겹쳐 보기 (WMS)
  useEffect(() => {
    const { L, map, wms } = api.current;
    if (!map || !KEY || failed) return;
    for (const o of OVERLAYS) {
      const { show } = overlayState(o, prefs.overlays.includes(o.id), zoom);
      if (show && !wms.has(o.id)) wms.set(o.id, L.tileLayer.wms('https://api.vworld.kr/req/wms', wmsOptions(o, KEY, DOMAIN)).addTo(map));
      else if (!show && wms.has(o.id)) { map.removeLayer(wms.get(o.id)); wms.delete(o.id); }
    }
  }, [prefs.overlays, zoom, failed, ready]);

  const notice = mapNotice({ key: KEY, failed });
  const vworld = KEY && !failed;
  const toggle = (id) => setPrefs((p) => ({ ...p, overlays: p.overlays.includes(id) ? p.overlays.filter((x) => x !== id) : [...p.overlays, id] }));
  const hints = OVERLAYS.map((o) => [o, overlayState(o, prefs.overlays.includes(o.id), zoom).hint]).filter(([, h]) => h);

  return (
    <div className={`vmap ${className}`}>
      {vworld && (
        <div className="vmap-bar">
          <div className="vmap-base" role="group" aria-label="배경지도">
            {BASES.map((b) => (
              <button key={b.id} type="button" aria-pressed={prefs.base === b.id} onClick={() => setPrefs((p) => ({ ...p, base: b.id }))}>{b.name}</button>
            ))}
          </div>
          <div className="imap-over" role="group" aria-label="겹쳐 보기">
            {OVERLAYS.map((o) => (
              <label key={o.id}><input type="checkbox" checked={prefs.overlays.includes(o.id)} onChange={() => toggle(o.id)} />{o.name}</label>
            ))}
          </div>
        </div>
      )}
      {hints.map(([o, h]) => <p key={o.id} className="vmap-hint">{o.name}: {h}</p>)}
      {notice && <p className="imap-warn">{notice}</p>}
      <div className="imap-map" ref={el} role="region" aria-label={label} />
    </div>
  );
}
