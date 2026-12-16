'use client';
/**
 * 보상투자 (관리자 전용) — 비밀번호를 한 번만 넣으면 보상경매·보상공매·시장 세 금고(vault.json)를 함께 연다.
 * 금고 파일은 빌드 때 dist/auction/, dist/gongmae/, dist/market/에 따로 만들어진다(같은 비밀번호).
 * 연 자료는 이 화면의 메모리에만 있다(저장하지 않음). 새로고침하거나 '잠그기'를 누르면 다시 비밀번호를 넣는다.
 * 공개 모드(collect.config.json publish.adminOpen, 카드 #7): 빌드가 평문 data.json을 내보내면 비밀번호 없이 바로 연다.
 */
import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { open } from '../lib/vault.mjs';
import AuctionView from './AuctionView';
import GongmaeView from './GongmaeView';
import MarketView from './MarketView';
import IndicatorsView from './IndicatorsView';

const BASE = process.env.NEXT_PUBLIC_BASE_PATH || '';
export const TABS = [['auction', '보상경매'], ['gongmae', '보상공매'], ['market', '시장'], ['indicators', '시장 지표']];
// 금고(자료) 파일은 세 곳뿐이다. 시장 지표 탭은 market 자료의 feeds를 쓴다
const VAULTS = TABS.map(([k]) => k).filter((k) => k !== 'indicators');

export default function InvestGate({ projects: publicProjects, ontology }) {
  const [pw, setPw] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [vaults, setVaults] = useState(null); // { auction, gongmae, market } — 없는 금고는 null
  const [tab, setTab] = useState('auction');
  const [openMode, setOpenMode] = useState(null); // null 확인 중 · true 공개 자료 있음 · false 잠금

  // 투자 메모(LK)는 관리자 자료에만 있다. 연 뒤에 지구 정보에 붙인다(카드 #18)
  const memos = vaults?.market?.memos;
  const projects = useMemo(() => (memos ? publicProjects.map((p) => (memos[p.id] ? { ...p, memo: memos[p.id] } : p)) : publicProjects), [publicProjects, memos]);

  // 공개 모드면 data.json이 있다 → 비밀번호 없이 바로 연다
  useEffect(() => {
    let alive = true;
    (async () => {
      const got = {};
      await Promise.all(VAULTS.map(async (k) => {
        try {
          const r = await fetch(`${BASE}/${k}/data.json`, { cache: 'no-store' });
          got[k] = r.ok ? await r.json() : null;
        } catch { got[k] = null; }
      }));
      if (!alive) return;
      const any = VAULTS.some((k) => got[k]);
      setOpenMode(any);
      if (any) setVaults(got);
    })();
    return () => { alive = false; };
  }, []);

  // 주소의 #auction · #gongmae · #market 으로 탭을 고른다 (예전 주소에서 넘어올 때)
  useEffect(() => {
    const pick = () => { const h = window.location.hash.slice(1); if (TABS.some(([k]) => k === h)) setTab(h); };
    pick();
    window.addEventListener('hashchange', pick);
    return () => window.removeEventListener('hashchange', pick);
  }, []);
  const go = (k) => { setTab(k); window.history.replaceState(null, '', `#${k}`); };

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true); setMsg('');
    try {
      const got = {};
      let present = 0, opened = 0;
      await Promise.all(VAULTS.map(async (k) => {
        const r = await fetch(`${BASE}/${k}/vault.json`, { cache: 'no-store' });
        if (!r.ok) { got[k] = null; return; }
        present++;
        got[k] = await open(await r.json(), pw);
        if (got[k]) opened++;
      }));
      if (!present) { setMsg('이 배포본에는 관리자 자료가 없습니다. 빌드할 때 AUCTION_PASSWORD를 설정해야 합니다.'); return; }
      if (!opened) { setMsg('비밀번호가 틀렸습니다.'); return; }
      setVaults(got); setPw('');
    } catch { setMsg('자료를 불러오지 못했습니다.'); }
    finally { setBusy(false); }
  };

  if (openMode === null) return <p className="muted">자료를 확인하는 중입니다.</p>;
  if (!vaults) return (
    <aside className="callout gate">
      <h3>관리자 전용</h3>
      <p>관리자 비밀번호를 한 번 넣으면 보상경매·보상공매·시장·시장 지표를 모두 봅니다.</p>
      <form onSubmit={submit} className="gate-form">
        <label htmlFor="invest-pw" className="sr-only">관리자 비밀번호</label>
        <input id="invest-pw" type="password" autoComplete="current-password" value={pw}
          onChange={(e) => setPw(e.target.value)} placeholder="관리자 비밀번호" required />
        <button type="submit" className="btn btn-ink sm" disabled={busy || !pw}>{busy ? '확인 중…' : '들어가기'}</button>
      </form>
      {msg && <p className="gate-msg" role="alert">{msg}</p>}
      <p><Link href="/info/">공개 보상정보로 가기</Link></p>
    </aside>
  );

  const missing = (name) => <p className="muted">이 배포본에는 {name} 자료가 없습니다. 빌드할 때 원본 자료와 AUCTION_PASSWORD가 있어야 합니다.</p>;
  return (
    <div>
      <div className="iv-tabs" role="tablist" aria-label="보상투자">
        {TABS.map(([k, t]) => (
          <button key={k} type="button" role="tab" id={`iv-tab-${k}`} aria-selected={tab === k} aria-controls={`iv-${k}`} onClick={() => go(k)}>{t}</button>
        ))}
        {!openMode && <button type="button" className="btn btn-line sm iv-lock" onClick={() => setVaults(null)}>잠그기</button>}
      </div>
      {openMode && <p className="note iv-open">개발 중 미리보기라 잠금 없이 공개하고 있습니다. 나중에 관리자 비밀번호로 다시 잠급니다.</p>}
      {/* 탭을 바꿔도 각 화면의 선택·필터가 남도록 셋 다 그려 두고 숨긴다 */}
      <section id="iv-auction" role="tabpanel" aria-labelledby="iv-tab-auction" hidden={tab !== 'auction'}>
        {vaults.auction ? <AuctionView data={vaults.auction} projects={projects} ontology={ontology} /> : missing('보상경매')}
      </section>
      <section id="iv-gongmae" role="tabpanel" aria-labelledby="iv-tab-gongmae" hidden={tab !== 'gongmae'}>
        {vaults.gongmae ? <GongmaeView data={vaults.gongmae} projects={projects} ontology={ontology} /> : missing('보상공매')}
      </section>
      <section id="iv-market" role="tabpanel" aria-labelledby="iv-tab-market" hidden={tab !== 'market'}>
        {vaults.market ? <MarketView data={vaults.market} /> : missing('시장 대시보드')}
      </section>
      <section id="iv-indicators" role="tabpanel" aria-labelledby="iv-tab-indicators" hidden={tab !== 'indicators'}>
        {vaults.market ? <IndicatorsView data={vaults.market} /> : missing('시장 지표')}
      </section>
      <p className="note iv-foot">출처: 금융위원회 공매자산 정보, 국토교통부 실거래가, 한국자산관리공사 온비드 통계(공공데이터포털). 참고용 분석이며 투자 권유가 아닙니다.</p>
    </div>
  );
}
