'use client';
// 시장 대시보드 (관리자 전용). 자료 모양은 scripts/lib/marketVault.mjs, 계산은 lib/marketStats.mjs.
// 외부 지표 파일 모양(tools/market/data/<id>.json): { asOf, unit, source, national: [{x,y}], regions: { 서울: [{x,y}], ... } }
import { useMemo, useState } from 'react';
import Link from 'next/link';
import { open } from '../lib/vault.mjs';
import { inScope, summarize, lastChange, CAPITAL } from '../lib/marketStats.mjs';
import { BarChart, LineChart } from './GongmaeCharts';

const eok = (n) => (Number.isFinite(+n) && n ? `${(n / 1e8).toLocaleString('ko-KR', { maximumFractionDigits: 1 })}억` : '—');
const pct = (v, d = 0) => (Number.isFinite(v) ? `${v.toFixed(d)}%` : '—');
const man = (v) => (Number.isFinite(v) ? `${Math.round(v / 1e4).toLocaleString('ko-KR')}만` : '—');
const arrow = (v) => (!Number.isFinite(v) || v === 0 ? '' : v > 0 ? '▲' : '▼');

const SORTS = {
  count: ['물건 수', (r) => r.count],
  low: ['70% 이하', (r) => r.low],
  ratio: ['율 중앙값', (r) => (Number.isFinite(r.ratio) ? -r.ratio : -999)],
  perM2: ['㎡당 감정가', (r) => r.perM2 ?? -1],
};

function Ticker({ s, feeds }) {
  const tiles = [
    ['공매 토지', `${s.count.toLocaleString('ko-KR')}건`, `${s.areas}개 시군구`],
    ['최저입찰가율 70% 이하', `${s.low.toLocaleString('ko-KR')}건`, `전체의 ${pct(s.lowShare * 100, 1)}`],
    ['최저입찰가율 (물건 수 가중)', pct(s.ratio, 1), '낮을수록 많이 내려감'],
    ['㎡당 감정가 (가중)', `${man(s.perM2)}원`, '시군구 중앙값의 가중 평균'],
  ];
  for (const f of feeds) {
    const c = f.data ? lastChange(f.data.national) : null;
    tiles.push(c
      ? [f.title, `${c.value.toLocaleString('ko-KR')}${f.data.unit || ''}`, `${arrow(c.diff)} ${Number.isFinite(c.pct) ? `${c.pct > 0 ? '+' : ''}${c.pct.toFixed(1)}%` : ''} · ${c.x}`, c.diff > 0 ? 'up' : c.diff < 0 ? 'down' : '']
      : [f.title, '연결 전', '키 신청 필요', 'off']);
  }
  return (
    <div className="mk-ticker">
      {tiles.map(([t, v, sub, cls]) => (
        <div key={t} className={`mk-tick ${cls || ''}`}>
          <p>{t}</p><strong>{v}</strong><small>{sub}</small>
        </div>
      ))}
    </div>
  );
}

function TradeCell({ t }) {
  if (!t) return <td className="num muted">—</td>;
  const d = Number.isFinite(t.yearAgo) && t.yearAgo ? ((t.count - t.yearAgo) / t.yearAgo) * 100 : null;
  return (
    <td className="num" title={`${t.month} ${t.count}건 · 1년 전 ${t.yearAgo ?? '—'}건`}>
      {t.count}건{d != null && <div className={d > 0 ? 'mk-up' : d < 0 ? 'mk-down' : 'muted'}>{arrow(d)} {Math.abs(d).toFixed(0)}%</div>}
    </td>
  );
}

function Feed({ f, scope }) {
  if (!f.data) {
    return (
      <div className="gm-card mk-off">
        <div className="gm-card-head"><h3>{f.title}</h3><span className="mk-badge">연결 전</span></div>
        <p className="muted">필요한 것: {f.need}</p>
        <p className="muted">가짜 숫자로 채우지 않습니다. 키가 들어오면 수집해서 이 칸을 채웁니다.</p>
      </div>
    );
  }
  const regions = Object.entries(f.data.regions || {}).filter(([k]) => inScope(k, scope));
  const series = scope === '전국' || !regions.length
    ? [{ name: '전국', points: f.data.national || [] }]
    : regions.slice(0, 6).map(([k, pts]) => ({ name: k, points: pts }));
  return (
    <div className="gm-card">
      <div className="gm-card-head"><h3>{f.title}{f.data.scope ? ` (${f.data.scope})` : ''}</h3><span className="muted">{f.data.source} · {f.data.asOf} 기준</span></div>
      {f.data.note && <p className="muted">{f.data.note}</p>}
      <LineChart series={series} fmt={(v) => `${v.toLocaleString('ko-KR')}${f.data.unit || ''}`} axisFmt={(v) => v.toLocaleString('ko-KR')}
        xLabel={(x) => String(x).slice(2)} tipX={(x) => String(x)} label={f.title} />
      {regions.length > 0 && (
        <div className="table-wrap">
          <table className="table gm-table">
            <thead><tr><th>지역</th><th className="num">최근</th><th className="num">직전 대비</th></tr></thead>
            <tbody>
              {regions.map(([k, pts]) => {
                const c = lastChange(pts);
                return (
                  <tr key={k}><td>{k}</td><td className="num">{c ? `${c.value.toLocaleString('ko-KR')}${f.data.unit || ''}` : '—'}</td>
                    <td className={`num ${c?.diff > 0 ? 'mk-up' : c?.diff < 0 ? 'mk-down' : ''}`}>{c && Number.isFinite(c.pct) ? `${arrow(c.diff)} ${c.pct.toFixed(1)}%` : '—'}</td></tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function Dashboard({ data }) {
  const g = data.gongmae;
  const sidos = useMemo(() => {
    const c = new Map();
    for (const r of g.rows) c.set(r.sido, (c.get(r.sido) || 0) + r.count);
    return [...c.entries()].filter(([k]) => k !== '미상').sort((a, b) => b[1] - a[1]).map(([k]) => k);
  }, [g]);
  const [scope, setScope] = useState('수도권');
  const [sort, setSort] = useState('count');
  const [pick, setPick] = useState('');
  const [hideProj, setHideProj] = useState(true);
  const [open, setOpen] = useState(''); // 시세 비교를 펼친 후보

  const rows = g.rows.filter((r) => inScope(r.sido, scope));
  const land = data.feeds.find((f) => f.id === 'land')?.data?.sigungu || null;
  const s = summarize(rows);
  const label = (r) => (scope === '전국' || scope === '수도권' ? `${r.sido} ${r.sigungu}` : r.sigungu);
  const sorted = [...rows].sort((a, b) => SORTS[sort][1](b) - SORTS[sort][1](a));
  const bars = [...rows].sort((a, b) => b.low - a.low).filter((r) => r.low > 0).slice(0, 15).map((r) => ({ name: label(r), value: r.low }));
  const cands = g.cands.filter((c) => inScope(c.sido, scope) && (!pick || `${c.sido} ${c.sigungu}` === pick)).slice(0, 30);

  return (
    <div>
      <div className="mk-bar" role="group" aria-label="지역">
        {['전국', '수도권', ...CAPITAL, ...sidos.filter((x) => !CAPITAL.includes(x))].map((k) => (
          <button key={k} type="button" aria-pressed={scope === k} onClick={() => { setScope(k); setPick(''); }}>{k}</button>
        ))}
      </div>
      <p className="muted">공매: 금융위 공매자산 {g.basDt} 기준(하루치 사진) · 금고 {data.sealedAt} 생성. 공매 칸은 아직 전월 대비 변화가 없습니다.</p>

      <Ticker s={s} feeds={data.feeds} />

      <div className="gm-grid">
        <div className="gm-card">
          <div className="gm-card-head"><h3>70% 이하 물건이 많은 시군구</h3></div>
          <BarChart bars={bars} fmt={(v) => `${v}건`} highlight={pick && bars.find((b) => b.name.endsWith(pick.split(' ')[1]))?.name} label="시군구별 최저입찰가율 70% 이하 물건 수" />
        </div>
        <div className="gm-card">
          <div className="gm-card-head">
            <h3>시군구 비교</h3>
            <select className="gm-select" value={sort} onChange={(e) => setSort(e.target.value)} aria-label="정렬">
              {Object.entries(SORTS).map(([k, [t]]) => <option key={k} value={k}>{t} 순</option>)}
            </select>
          </div>
          <div className="table-wrap mk-scroll">
            <table className="table gm-table">
              <thead><tr><th>시군구</th><th className="num">물건</th><th className="num">70%↓</th><th className="num">율 중앙</th><th className="num">㎡당</th>{land && <th className="num" title="국토부 실거래, 최근월 · 1년 전 대비">토지 거래</th>}<th>사업지구</th></tr></thead>
              <tbody>
                {sorted.map((r) => {
                  const k = `${r.sido} ${r.sigungu}`;
                  return (
                    <tr key={k} className={pick === k ? 'mk-pick' : ''} onClick={() => setPick(pick === k ? '' : k)} style={{ cursor: 'pointer' }}>
                      <td>{label(r)}</td><td className="num">{r.count}</td><td className="num">{r.low}</td>
                      <td className="num">{pct(r.ratio)}</td><td className="num">{man(r.perM2)}</td>
                      {land && <TradeCell t={land[k]} />}
                      <td>{r.project.length ? <span className="mk-badge" title={r.project.join(', ')}>있음 {r.project.length}</span> : ''}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="muted">줄을 누르면 아래 후보가 그 시군구만 남습니다.</p>
        </div>
      </div>

      <div className="gm-card">
        <div className="gm-card-head">
          <h3>투자 후보 {pick ? `— ${pick}` : ''}</h3>
          <span className="muted">전국 후보 {g.scored}건 · 그중 사업지구 시군구 {g.linked}건</span>
        </div>
        <p className="muted">최저입찰가율 {g.maxRatio}% 이하 물건만. 점수(최대 100)는 가격 + 보상 연계(사업지구 필지 일치 +40, 같은 시군구 +20) + 지목 + 최근 공고. 이유를 누르면 항목별 점수가 보입니다. 경고는 점수에서 깎지 않습니다.</p>
        {cands.length === 0 ? <p>이 지역에는 후보가 없습니다.</p> : (
          <div className="table-wrap">
            <table className="table gm-table">
              <thead><tr><th className="num">점수</th><th className="num">율</th><th>물건</th><th>지목·면적</th><th className="num">감정가 → 추정 최저가</th><th className="num">유찰</th><th>공고·상태</th><th>담당</th><th>이유·경고</th></tr></thead>
              <tbody>
                {cands.map((c, i) => (
                  <tr key={i} className={open === `${c.name}|${c.notice}|${i}` ? 'mk-pick' : ''} onClick={() => setOpen(open === `${c.name}|${c.notice}|${i}` ? '' : `${c.name}|${c.notice}|${i}`)} style={{ cursor: 'pointer' }} title="눌러서 시세 비교 보기">
                    <td className="num"><b>{c.score}</b></td><td className="num">{c.ratio}%</td>
                    <td>{c.name}<div className="muted">{c.sido} {c.sigungu}</div>
                      {open === `${c.name}|${c.notice}|${i}` && c.comps && <div className="mk-comps">{c.comps.line}{c.comps.notes?.length ? <span className="muted"> ({c.comps.notes.join(', ')})</span> : null}</div>}</td>
                    <td>{c.kind}{c.area ? <div className="muted">{(+c.area).toLocaleString('ko-KR')}㎡</div> : null}</td>
                    <td className="num">{eok(c.appraisal)} → <b>{eok(c.est)}</b></td>
                    <td className="num">{c.fail}회</td>
                    <td className="mk-nowrap">{c.notice || '—'}<div className="muted">{c.status}</div></td>
                    <td>{c.org}<div className="muted">{c.contact}</div></td>
                    <td className="mk-why">
                      <details><summary>{c.linked ? '보상 연계' : '이유'} {c.reasons.length}{c.warnings.length ? ` · 경고 ${c.warnings.length}` : ''}</summary>
                        <ul>{c.reasons.map((t) => <li key={t}>{t}</li>)}</ul>
                        {c.warnings.length > 0 && <ul className="mk-warn">{c.warnings.map((t) => <li key={t}>{t}</li>)}</ul>}
                      </details>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="muted">물건 줄을 누르면 시세 비교가 한 줄로 보입니다(국토교통부 토지 실거래, 최근 24개월, 같은 동·지목 → 같은 시군구·지목 순으로 5건 이상인 비교군). 추정 최저가 = 감정가 × 최저입찰가율. 실제 최저가와 입찰 일정은 공고문에서 확인합니다. '입찰준비중' 물건 중에는 오래된 것이 많습니다.</p>
      </div>

      <h2 className="mk-h2">시장 지표</h2>
      <div className="gm-grid">
        {data.feeds.map((f) => <Feed key={f.id} f={f} scope={scope} />)}
      </div>
      <p className="mk-foot">참고용 분석이며 투자 권유가 아닙니다. 공매는 금융위원회 공매자산정보, 실거래가는 국토교통부 공개자료입니다.</p>
    </div>
  );
}

export default function MarketGate() {
  const [pw, setPw] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [data, setData] = useState(null);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true); setMsg('');
    try {
      const r = await fetch('vault.json', { cache: 'no-store' });
      if (!r.ok) { setMsg('이 배포본에는 대시보드 자료가 없습니다. 빌드할 때 AUCTION_PASSWORD를 설정해야 합니다.'); return; }
      const got = await open(await r.json(), pw);
      if (!got) { setMsg('비밀번호가 틀렸습니다.'); return; }
      setData(got); setPw('');
    } catch { setMsg('자료를 불러오지 못했습니다.'); }
    finally { setBusy(false); }
  };

  if (!data) return (
    <aside className="callout gate">
      <h3>관리자 전용</h3>
      <p>관리자 비밀번호를 넣어야 들어갈 수 있습니다. 보상경매·보상공매와 같은 비밀번호입니다.</p>
      <form onSubmit={submit} className="gate-form">
        <label htmlFor="market-pw" className="sr-only">관리자 비밀번호</label>
        <input id="market-pw" type="password" autoComplete="current-password" value={pw}
          onChange={(e) => setPw(e.target.value)} placeholder="관리자 비밀번호" required />
        <button type="submit" className="btn btn-ink sm" disabled={busy || !pw}>{busy ? '확인 중…' : '들어가기'}</button>
      </form>
      {msg && <p className="gate-msg" role="alert">{msg}</p>}
      <p><Link href="/info/">공개 보상정보로 가기</Link></p>
    </aside>
  );

  return (
    <div>
      <div className="mk-top"><button type="button" className="btn btn-line sm" onClick={() => setData(null)}>잠그기</button></div>
      <Dashboard data={data} />
    </div>
  );
}
