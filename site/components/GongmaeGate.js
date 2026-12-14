'use client';
import { useMemo, useState } from 'react';
import Link from 'next/link';
import { open } from '../lib/vault.mjs';
import { currentStage } from '../lib/infoModel.mjs';
import { matchItems } from '../lib/auctionView.mjs';
import { METRICS, LAND_KINDS, seriesBy, regionBars, participantsByYear, headline, countByOrg, minRatio, yearsOf } from '../lib/gongmaeStats.mjs';
import { LineChart, BarChart, StackedBars } from './GongmaeCharts';

const won = (n) => (Number.isFinite(+n) && n !== '' && n != null ? `${Math.round(+n).toLocaleString('ko-KR')}원` : '—');
const signed = (v, unit) => (Number.isFinite(v) ? `${v > 0 ? '+' : ''}${v}${unit}` : '—');
const SHOW_MAX = 500;
const TABS = [['items', '사업지구 안 공매물건'], ['stats', '낙찰 통계'], ['guide', '공매 절차 안내']];

function Items({ data, projects, ontology }) {
  const [filter, setFilter] = useState('match');
  const rows = useMemo(() => matchItems(data.items, projects), [data, projects]);
  const matched = rows.filter((m) => filter === 'all' || (filter === 'hit' ? m.hits.length : m.hits.length || m.near.length));
  const shown = matched.slice(0, SHOW_MAX); // 금융위 물건이 1만 건이 넘어 표는 앞쪽만 그린다
  const orgs = countByOrg(data.items).slice(0, 50);
  const counts = { hit: rows.filter((m) => m.hits.length).length, near: rows.filter((m) => !m.hits.length && m.near.length).length };
  return (
    <section>
      <p className="muted">
        {data.source} · {rows.length}건 중 사업지구 필지 일치 {counts.hit}건, 같은 시군구 {counts.near}건 · {data.sealedAt} 기준.
        {' '}수익 계산과 경고는 <Link href="/auction/">보상경매</Link>에서 봅니다.
      </p>
      <div className="gm-filter" role="group" aria-label="보기">
        {[['match', '매칭 있음'], ['hit', '사업지구 안'], ['all', '전체']].map(([k, t]) => (
          <button key={k} type="button" aria-pressed={filter === k} onClick={() => setFilter(k)}>{t}</button>
        ))}
      </div>
      {matched.length > SHOW_MAX && <p className="muted">{matched.length.toLocaleString('ko-KR')}건 중 앞 {SHOW_MAX}건만 보여 줍니다. 지역별로 좁혀 보려면 시장 대시보드(/market/)를 씁니다.</p>}
      {shown.length === 0 ? <p>이 보기에 맞는 물건이 없습니다.</p> : (
        <div className="table-wrap">
          <table className="table gm-table">
            <thead><tr><th>물건</th><th>소재지</th><th>감정가</th><th>최저가</th><th>유찰</th><th>입찰기간</th><th>사업지구</th></tr></thead>
            <tbody>
              {shown.map(({ key, it, hits, near }) => {
                const hit = hits[0];
                const stage = hit ? currentStage(hit.project, ontology) : null;
                const r = minRatio(it);
                return (
                  <tr key={key}>
                    <td>{it.name || it.case}{(it.name && it.case) || it.org ? <div className="muted">{[it.name ? it.case : null, it.org].filter(Boolean).join(' · ')}</div> : null}</td>
                    <td>{it.address}{it.landUse ? <div className="muted">{it.landUse}{it.areaM2 ? ` · ${(+it.areaM2).toLocaleString('ko-KR')}㎡` : ''}{it.share ? ' · 지분' : ''}</div> : null}</td>
                    <td className="num">{won(it.appraisal)}</td>
                    <td className="num">{it.minPrice ? won(it.minPrice) : (it.minPriceText || '—')}{r != null ? <div className="muted">감정가의 {r}%</div> : null}</td>
                    <td className="num">{it.failCount ? `${it.failCount}회` : '—'}</td>
                    <td>{it.saleDate || '—'}{it.bidEnd ? ` ~ ${it.bidEnd}` : ''}</td>
                    <td>
                      {hit ? <div><b>{hit.project.vaultOnly ? hit.project.name : <Link href={`/info/${hit.project.id}/`}>{hit.project.name}</Link>}</b><div className="muted">{hit.by === 'pnu' ? 'PNU' : '지번'} 일치 · {stage ? stage.name : '단계 정보 없음'}</div></div>
                        : near.length ? near.slice(0, 2).map((p) => <div key={p.id} className="muted">같은 시군구: {p.name}</div>)
                        : <span className="muted">없음</span>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <h3 className="gm-h3">처분기관별 물건 수</h3>
      <p className="muted">받아 둔 공매 물건(온비드·금융위)을 공고한 기관별로 셉니다.</p>
      <div className="table-wrap">
        <table className="table gm-table gm-narrow">
          <thead><tr><th>기관</th><th className="num">물건 수</th></tr></thead>
          <tbody>{orgs.map((o) => <tr key={o.org}><td>{o.org}</td><td className="num">{o.count}</td></tr>)}</tbody>
        </table>
      </div>
    </section>
  );
}

function Stats({ stats }) {
  const years = yearsOf(stats.region);
  const [landMetric, setLandMetric] = useState('낙찰가율_감정가대비');
  const [regYear, setRegYear] = useState(years.at(-1));
  const [regMetric, setRegMetric] = useState('낙찰가율_감정가대비');
  const [share, setShare] = useState(false);
  const h = headline(stats);
  const reg = regionBars(stats.region, regYear, regMetric);
  const py = participantsByYear(stats.monthly);
  const metricSelect = (v, set, id) => (
    <select className="gm-select" id={id} value={v} onChange={(e) => set(e.target.value)} aria-label="지표">
      {Object.entries(METRICS).map(([k, m]) => <option key={k} value={k}>{m.label}</option>)}
    </select>
  );
  return (
    <section>
      <p className="gm-lede">
        {h.year}년 온비드 토지 공매는 감정가의 평균 <b>{h.land}%</b>에 낙찰됐습니다. 전년보다 <b>{signed(h.landChange, '%p')}</b>이고,
        최저입찰가 대비로는 <b>{h.landMin}%</b>입니다. 경기 물건(모든 용도)은 감정가의 <b>{h.gg}%</b>였습니다.
      </p>
      <div className="gm-tiles">
        <div className="gm-tile"><p>토지 · 감정가 대비 · {h.year}</p><strong>{h.land}%</strong><small>전년 대비 {signed(h.landChange, '%p')}</small></div>
        <div className="gm-tile"><p>토지 · 최저가 대비 · {h.year}</p><strong>{h.landMin}%</strong><small>경쟁률 {h.landCompetition}:1</small></div>
        <div className="gm-tile"><p>경기 · 감정가 대비 · {h.year}</p><strong>{h.gg}%</strong><small>모든 용도</small></div>
        <div className="gm-tile"><p>입찰참가자 · {h.year}</p><strong>{h.participants?.toLocaleString('ko-KR')}명</strong><small>전년 대비 {signed(h.participantsChange, '%')}</small></div>
      </div>

      <div className="gm-card">
        <div className="gm-card-head"><h3>토지 지목별 추이</h3>{metricSelect(landMetric, setLandMetric, 'gm-land-metric')}</div>
        <LineChart series={seriesBy(stats.use, '용도', LAND_KINDS, landMetric).map((s) => ({ ...s, name: s.name === '토지' ? '토지 전체' : s.name }))}
          fmt={METRICS[landMetric].fmt} axisFmt={landMetric === '입찰참가자수' ? (v) => v.toLocaleString('ko-KR') : landMetric === '경쟁률' ? (v) => `${v}` : (v) => `${v}%`}
          boldFirst label={`토지 지목별 ${METRICS[landMetric].label} 추이`} />
      </div>

      <div className="gm-grid">
        <div className="gm-card">
          <div className="gm-card-head">
            <h3>지역별 비교</h3>
            <div className="gm-controls">
              <select className="gm-select" value={regYear} onChange={(e) => setRegYear(e.target.value)} aria-label="연도">
                {[...years].reverse().map((y) => <option key={y}>{y}</option>)}
              </select>
              {metricSelect(regMetric, setRegMetric, 'gm-reg-metric')}
            </div>
          </div>
          <BarChart bars={reg.bars} fmt={METRICS[regMetric].fmt} highlight="경기"
            refValue={regMetric === '입찰참가자수' ? null : reg.nation} label={`${regYear}년 지역별 ${METRICS[regMetric].label}`} />
        </div>
        <div className="gm-card">
          <div className="gm-card-head"><h3>경기와 전국</h3></div>
          <LineChart series={seriesBy(stats.region, '지역', ['경기', '전체'], '낙찰가율_감정가대비').map((s) => ({ ...s, name: s.name === '전체' ? '전국' : s.name }))}
            fmt={METRICS.낙찰가율_감정가대비.fmt} axisFmt={(v) => `${v}%`} colors={['var(--seal)', '#9aa0aa']} height={230}
            label="경기와 전국의 감정가 대비 낙찰가율 추이" />
        </div>
      </div>

      <div className="gm-card">
        <div className="gm-card-head">
          <h3>기관별 연간 입찰참가자</h3>
          <select className="gm-select" value={share ? 'share' : 'count'} onChange={(e) => setShare(e.target.value === 'share')} aria-label="보기">
            <option value="count">인원</option><option value="share">비중</option>
          </select>
        </div>
        <StackedBars rows={py} keys={[['캠코물건', '캠코 물건'], ['이용기관물건', '이용기관 물건']]} share={share} label="연도별 기관별 입찰참가자" />
      </div>

      <div className="gm-card">
        <div className="gm-card-head"><h3>월별 입찰참가자</h3></div>
        <LineChart
          series={[
            { name: '이용기관 물건', points: stats.monthly.map((r) => ({ x: r['연월'], y: +r['이용기관물건'] })) },
            { name: '캠코 물건', points: stats.monthly.map((r) => ({ x: r['연월'], y: +r['캠코물건'] })) },
          ]}
          colors={['#2f5f8a', 'var(--seal)']} fmt={(v) => `${v.toLocaleString('ko-KR')}명`} axisFmt={(v) => v.toLocaleString('ko-KR')}
          xLabel={(x) => (x.endsWith('-01') ? x.slice(0, 4) : '')} tipX={(x) => `${x.slice(0, 4)}년 ${Number(x.slice(5))}월`}
          label="2013–2025 월별 기관별 입찰참가자" />
      </div>

      <details className="gm-notes">
        <summary>통계를 읽을 때 주의할 점</summary>
        <ul>
          <li>출처: 한국자산관리공사 온비드 용도별·지역별 통계분석, 월별 입찰참가자 현황(공공데이터포털, 2025-12-31 기준).</li>
          <li>낙찰가율은 낙찰된 물건의 평균으로 보입니다. 금액 합계로 나눈 값과 다릅니다.</li>
          <li>용도별과 지역별 통계가 따로라서 '경기의 토지'만 떼어 볼 수는 없습니다.</li>
          <li>월별 입찰참가자 수는 용도별·지역별 파일의 입찰참가자 수와 세는 기준이 달라 합계가 맞지 않습니다.</li>
          <li>기관 구분은 캠코 물건과 이용기관 물건 둘뿐입니다. 개별 기관은 위 '처분기관별 물건 수'(받아 둔 물건 기준)로 봅니다.</li>
        </ul>
      </details>
    </section>
  );
}

function Guide() {
  return (
    <section className="gm-guide">
      <p className="gm-lede">공매는 국가·지자체·공공기관이 가진 재산이나 세금 체납으로 압류한 재산을 온비드에서 전자입찰로 파는 절차입니다. 물건마다 조건이 다르니 입찰 전에는 반드시 그 물건의 공매공고를 확인합니다.</p>

      <h3>진행 순서</h3>
      <ol>
        <li><b>물건 찾기</b> — 온비드에서 공고와 물건 상세(감정평가서, 등기, 점유 현황)를 봅니다.</li>
        <li><b>입찰보증금 내기</b> — 공고에 정한 비율(보통 10%)을 입찰 마감 전에 냅니다. 떨어지면 돌려받습니다.</li>
        <li><b>전자입찰·개찰</b> — 정해진 기간에 인터넷으로 입찰하고, 마감 뒤 최고가 입찰자가 정해집니다.</li>
        <li><b>매각결정·잔금</b> — 매각결정 뒤 기한 안에 잔금을 냅니다. 압류재산은 매각대금 3천만 원 미만이면 7일, 그 이상이면 30일 안이 일반적입니다. 기한을 넘기면 매각결정이 취소되고 보증금을 돌려받지 못합니다.</li>
        <li><b>소유권 이전·인도</b> — 잔금을 내면 소유권을 얻고, 점유자가 있으면 직접 협의하거나 소송으로 넘겨받습니다.</li>
      </ol>

      <h3>법원 경매와 다른 점</h3>
      <div className="table-wrap">
        <table className="table gm-table">
          <thead><tr><th></th><th>온비드 공매(압류재산)</th><th>법원 경매</th></tr></thead>
          <tbody>
            <tr><td>근거</td><td>국세징수법(체납처분)</td><td>민사집행법</td></tr>
            <tr><td>입찰</td><td>온비드 인터넷 입찰</td><td>법원 입찰</td></tr>
            <tr><td>유찰 시 가격</td><td>재공매마다 최초 공매예정가격의 10%씩, 50%까지 (국세징수법 제87조)</td><td>법원마다 20~30%씩, 약 한 달 간격</td></tr>
            <tr><td>점유자 인도</td><td>인도명령 없음 — 협의 또는 명도소송</td><td>인도명령 신청 가능</td></tr>
          </tbody>
        </table>
      </div>
      <p className="muted">압류재산이 최초 가격의 50%까지 내려가도 팔리지 않으면 공매예정가격을 새로 정해 다시 공매할 수 있습니다. 국유재산이나 이용기관 물건은 기관마다 감액 폭과 계약 조건이 다릅니다.</p>

      <h3>보상 예정지 공매물건을 볼 때 확인할 것</h3>
      <ul>
        <li><b>사업지구 안인지</b> — 필지가 지구에 들어가는지 토지이음 지형도면과 토지이용계획확인서로 확인합니다. 같은 시군구라는 것만으로는 편입 여부를 알 수 없습니다.</li>
        <li><b>보상 단계</b> — 협의 전이면 보상 시기와 금액 오차가 큽니다. 보상금은 낙찰가와 상관없이 감정평가로 정해집니다.</li>
        <li><b>취득 시점</b> — 협의양도인택지·이주자택지는 보통 기준일 1년 전부터의 소유를 요구하고, 양도세 감면도 취득 시점 요건이 있습니다. 해당 사업 공고와 세무사에게 확인합니다.</li>
        <li><b>지분·점유·지상물</b> — 지분 물건은 보상금도 지분만큼이고 공유자 문제가 생길 수 있습니다. 분묘나 무허가 건물, 경작자가 있으면 인도와 보상 대상이 복잡해집니다.</li>
        <li><b>유찰 횟수</b> — 최저가가 감정가에서 얼마나 내려왔는지 봅니다. 많이 내려간 물건일수록 입찰자가 몰릴 수 있습니다.</li>
      </ul>
      <p className="muted">이 안내는 공매 투자를 위한 참고 정리이며 법률 자문이 아닙니다. 개별 물건은 공고문과 전문가 확인이 먼저입니다.</p>
    </section>
  );
}

export default function GongmaeGate({ projects, ontology }) {
  const [pw, setPw] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [data, setData] = useState(null);
  const [tab, setTab] = useState('items');

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true); setMsg('');
    try {
      const r = await fetch('vault.json', { cache: 'no-store' });
      if (!r.ok) { setMsg('이 배포본에는 보상공매 자료가 없습니다. 빌드할 때 AUCTION_PASSWORD를 설정해야 합니다.'); return; }
      const got = await open(await r.json(), pw);
      if (!got) { setMsg('비밀번호가 틀렸습니다.'); return; }
      setData(got); setPw('');
    } catch { setMsg('자료를 불러오지 못했습니다.'); }
    finally { setBusy(false); }
  };

  const allProjects = useMemo(() => [...projects, ...(data?.projects || []).map((p) => ({ ...p, vaultOnly: true }))], [projects, data]);

  if (!data) return (
    <aside className="callout gate">
      <h3>관리자 전용</h3>
      <p>관리자 비밀번호를 넣어야 들어갈 수 있습니다. 보상경매와 같은 비밀번호입니다.</p>
      <form onSubmit={submit} className="gate-form">
        <label htmlFor="gongmae-pw" className="sr-only">관리자 비밀번호</label>
        <input id="gongmae-pw" type="password" autoComplete="current-password" value={pw}
          onChange={(e) => setPw(e.target.value)} placeholder="관리자 비밀번호" required />
        <button type="submit" className="btn btn-ink sm" disabled={busy || !pw}>{busy ? '확인 중…' : '들어가기'}</button>
      </form>
      {msg && <p className="gate-msg" role="alert">{msg}</p>}
      <p><Link href="/info/">공개 보상정보로 가기</Link></p>
    </aside>
  );

  return (
    <div>
      <div className="gm-tabs" role="tablist" aria-label="보상공매">
        {TABS.map(([k, t]) => (
          <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)}>{t}</button>
        ))}
        <button type="button" className="btn btn-line sm gm-lock" onClick={() => setData(null)}>잠그기</button>
      </div>
      {tab === 'items' && <Items data={data} projects={allProjects} ontology={ontology} />}
      {tab === 'stats' && (data.stats?.use?.length ? <Stats stats={data.stats} /> : <p>통계 자료가 없습니다. content/onbid/에 CSV를 넣고 다시 빌드하세요.</p>)}
      {tab === 'guide' && <Guide />}
    </div>
  );
}
