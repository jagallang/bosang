'use client';
import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { currentStage, openDeadlines, untilText, recognitionCheck, PHASE_TEXT, RECOGNITION_CONFIDENCE } from '../lib/infoModel.mjs';
import { investmentReturn, maxBidFor } from '../lib/auctionCalc.mjs';
import { matchItems, itemWarnings, calcDefaults } from '../lib/auctionView.mjs';
import InvestMemo from './InvestMemo';
import { analyzeLand } from '../lib/landAnalysis.mjs';

const won = (n) => (n !== '' && n != null && Number.isFinite(+n) ? `${Math.round(+n).toLocaleString('ko-KR')}원` : '—');
const pct = (x) => `${(x * 100).toFixed(1)}%`;
const today = () => new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10);

// 계산 입력값은 이 브라우저에만 저장한다 (물건 데이터는 저장하지 않는다)
const PREFS = 'auction:prefs';
// 금고에서 온 예시 사업지구는 공개 페이지가 없으니 링크하지 않는다
const ProjectName = ({ p }) => (p.vaultOnly ? <>{p.name}</> : <Link href={`/info/${p.id}/`}>{p.name}</Link>);
const loadPrefs = () => { try { return JSON.parse(localStorage.getItem(PREFS) || '{}'); } catch { return {}; } };
const savePrefs = (p) => { try { localStorage.setItem(PREFS, JSON.stringify(p)); } catch { /* 저장 안 되는 환경 */ } };

const FIELDS = [
  ['bid', '낙찰가(원)', 'number', 10000],
  ['expectedComp', '예상 보상금(원)', 'number', 10000],
  ['months', '보상까지 개월', 'number', 1],
  ['otherCosts', '기타 비용(원)', 'number', 10000],
  ['acqTaxRate', '취득세율(소수, 예 0.046)', 'number', 0.001],
  ['gainTaxRate', '양도세 실효세율 추정(소수)', 'number', 0.01],
  ['acquireDate', '취득 예정일', 'date'],
  ['target', '목표 연수익률(소수)', 'number', 0.01],
];

function Tag({ m }) {
  if (m.hits.length) return <span className="auc-tag hit">사업지구 안</span>;
  if (m.near.length) return <span className="auc-tag near">같은 시군구</span>;
  return <span className="auc-tag miss">매칭 없음</span>;
}

function Zoning({ it }) {
  const z = it.zoning;
  if (!z) return it.pnu ? <p className="muted">토지이용계획 판정 전입니다 (npm run collect:zoning).</p> : null;
  if (z.error) return <p className="muted">토지이용계획 조회 실패: {z.error}</p>;
  return (
    <>
      <h3>토지이용계획 <small className="muted">브이월드, {z.checkedAt}</small></h3>
      {z.strong?.length ? (
        <div className="auc-match"><b>사업지구 지정</b>
          <ul>{z.strong.map((x, i) => <li key={i}>{x.name} <small>({x.relation || '-'})</small></li>)}</ul>
        </div>
      ) : <p className="muted">공공주택지구·산업단지 등 사업지구 지정은 없습니다.</p>}
      {z.other?.length ? <p className="muted">그 밖에 걸린 계획: {z.other.map((x) => `${x.name}(${x.relation})`).join(', ')}</p> : null}
      <p className="muted">'포함'은 지구 안, '저촉'은 일부가 걸린 경우입니다. 확인도면은 법적 효력이 없으니 토지이용계획확인서로 다시 확인하세요.</p>
    </>
  );
}

/** 사업인정고시일과 취득 예정일 비교 한 줄 */
export function RecognitionLine({ project, acquireDate, ontology }) {
  const rc = recognitionCheck(project, acquireDate, ontology);
  const r = rc.rec;
  const when = r.kind === 'candidate' ? '아직 지구 지정 전(후보지)'
    : r.label ? <>{r.url ? <a href={r.url} target="_blank" rel="noopener">{r.label}</a> : r.label} <small>({RECOGNITION_CONFIDENCE[r.confidence]})</small></> : '미확인';
  const relief = rc.relief === true ? '충족' : rc.relief === false ? `미충족 (${rc.reliefBy}까지 취득해야 함)` : '판단 불가';
  return (
    <div className="rec-line">
      사업인정고시일: {when}
      {acquireDate && <><br />취득 예정일 {acquireDate} 기준: <b className={`rec-phase ${rc.phase}`}>{PHASE_TEXT[rc.phase]}</b> · 양도세 감면 2년 요건 {relief}</>}
      {r.note && <><br /><small className="muted">{r.note}</small></>}
    </div>
  );
}

const STATUS_TEXT = { ok: '확인됨', warn: '주의', todo: '직접 확인' };

/** 단계별 토지 분석 카드 (계산은 lib/landAnalysis.mjs) */
export function LandSteps({ steps }) {
  return (
    <ol className="land-steps">
      {steps.map((s) => (
        <li key={s.id} className={`land-step ${s.status}`}>
          <div className="land-step-head">
            <span className="land-step-no">{s.no}</span>
            <b>{s.title}</b>
            <span className={`land-step-tag ${s.status}`}>{STATUS_TEXT[s.status]}</span>
          </div>
          <p className="land-step-sum">{s.summary}</p>
          {s.findings.length > 0 && <ul className="land-step-list">{s.findings.map((t, i) => <li key={i}>{t}</li>)}</ul>}
          {s.todo.length > 0 && <ul className="land-step-todo">{s.todo.map((t, i) => <li key={i}>{t}</li>)}</ul>}
          {s.links.length > 0 && (
            <p className="land-step-links">{s.links.map((l, i) => <a key={i} href={l.url} target="_blank" rel="noopener">{l.label}</a>)}</p>
          )}
        </li>
      ))}
    </ol>
  );
}

function Detail({ m, ontology, prefs, setPrefs }) {
  const { it, hits, near } = m;
  const hit = hits[0] || null;
  const stage = hit ? currentStage(hit.project, ontology) : null;
  const dl = hit ? openDeadlines(hit.project, today())[0] : null;
  const f = calcDefaults(it, prefs.calc?.[m.key], today());

  const set = (name, type) => (e) => {
    const v = type === 'date' ? e.target.value : (e.target.value === '' ? '' : Number(e.target.value));
    setPrefs({ ...prefs, calc: { ...(prefs.calc || {}), [m.key]: { ...f, [name]: v } } });
  };
  const reset = () => { const c = { ...(prefs.calc || {}) }; delete c[m.key]; setPrefs({ ...prefs, calc: c }); };

  let calc = null, err = '';
  try {
    const input = { ...f, bid: +f.bid, expectedComp: +f.expectedComp, months: +f.months, otherCosts: +f.otherCosts || 0 };
    const r = investmentReturn(input);
    calc = { r, mb: maxBidFor(+f.target, input) };
  } catch (e) { err = e.message; }
  const warns = itemWarnings({ item: it, hit, ontology, acquireDate: f.acquireDate, user: prefs });

  return (
    <article id="auc-detail" className="auc-detail" aria-live="polite">
      <h2>{it.address}</h2>
      <p className="muted auc-meta">
        {[it.case || it.id, it.source, `감정가 ${won(it.appraisal)}`, `최저가 ${it.minPrice ? won(it.minPrice) : (it.minPriceText || '—')}`,
          it.failCount ? `유찰 ${it.failCount}회` : null,
          it.landUse || it.areaM2 ? `${it.landUse || ''} ${it.areaM2 ? `${(+it.areaM2).toLocaleString('ko-KR')}㎡` : ''}`.trim() : null,
          it.saleDate ? `매각기일 ${it.saleDate}${it.bidEnd ? `~${it.bidEnd}` : ''}` : null,
        ].filter(Boolean).map((t, i) => <span key={i}>{t}</span>)}
      </p>

      <h3>사업지구 매칭</h3>
      {hit ? (
        <div className="auc-match">
          <b><ProjectName p={hit.project} /></b> ({hit.by === 'pnu' ? 'PNU 일치' : '지번 일치'})<br />
          현재 단계: {stage ? stage.name : '정보 없음'}{dl ? ` · ${dl.title} 열람 마감 ${untilText(dl.period?.to)}` : ''}
          <RecognitionLine project={hit.project} acquireDate={f.acquireDate} ontology={ontology} />
          <InvestMemo project={hit.project} />
        </div>
      ) : near.length ? (
        <div className="auc-match near">
          필지가 등록된 사업지구는 없고, 같은 시·군·구에 등록된 사업이 있습니다: {near.map((p, i) => <span key={p.id}>{i ? ', ' : ''}<ProjectName p={p} /></span>)}
          <br /><small>사업지구 경계 안인지는 토지이음 지형도면으로 직접 확인해야 합니다.</small>
          {near.map((p) => <InvestMemo key={p.id} project={p} withName />)}
        </div>
      ) : <p className="muted">등록된 사업지구 필지와 맞는 것이 없습니다. 사업지구에 필지(PNU)를 추가하면 매칭됩니다.</p>}

      <h3>단계별 토지 분석</h3>
      <p className="muted">토지이음부터 출구까지 순서대로 봅니다. '직접 확인'은 링크를 열어 사람이 확인할 것입니다. 절차 설명은 <Link href="/info/analysis/">토지 분석 절차</Link>.</p>
      <LandSteps steps={analyzeLand({ item: it, hit, near, acquireDate: f.acquireDate, ontology })} />
      <Zoning it={it} />

      <h3>수익 계산</h3>
      <div className="auc-form">
        {FIELDS.map(([name, label, type, step]) => (
          <label key={name}>{label}
            <input name={name} type={type} step={step} inputMode={type === 'number' ? 'decimal' : undefined}
              value={f[name]} onChange={set(name, type)} />
          </label>
        ))}
      </div>
      {calc ? (
        <dl className="auc-result">
          <div><dt>총 투입</dt><dd>{won(calc.r.totalCost)}</dd><small>취득세 {won(calc.r.acqTax)} 포함</small></div>
          <div><dt>세후 순이익</dt><dd className={calc.r.net < 0 ? 'neg' : 'pos'}>{won(calc.r.net)}</dd><small>양도세 {won(calc.r.gainTax)}</small></div>
          <div><dt>연환산 수익률</dt><dd className={calc.r.annual < 0 ? 'neg' : 'pos'}>{pct(calc.r.annual)}</dd><small>기간 수익률 {pct(calc.r.roi)}</small></div>
          <div><dt>목표 {pct(+f.target || 0)} 최고입찰가</dt><dd>{won(calc.mb)}</dd><small>최저가 대비 {it.minPrice ? pct(calc.mb / it.minPrice) : '—'}</small></div>
        </dl>
      ) : <p className="muted">{err}</p>}
      <p className="muted">예상 보상금은 감정가와 다를 수 있습니다. 세율은 직접 넣는 추정치이며, 결과는 투자 판단의 참고일 뿐입니다. 입력값은 이 브라우저에만 저장됩니다.{' '}
        <button type="button" className="auc-link" onClick={reset}>기본값으로</button></p>

      <h3>확인할 것</h3>
      <ul className="auc-warn">{warns.map((w, i) => <li key={i} className={w.level}>{w.text}</li>)}</ul>
    </article>
  );
}

/** 보상경매 화면(잠금 해제 뒤). 비밀번호는 InvestGate에서 한 번만 받는다 */
export default function AuctionView({ data, projects, ontology }) {
  const [selKey, setSelKey] = useState(null);
  const [filter, setFilter] = useState('all');
  const [prefs, setPrefsState] = useState({});
  useEffect(() => { setPrefsState(loadPrefs()); }, []);
  const setPrefs = (p) => { setPrefsState(p); savePrefs(p); };

  const allProjects = useMemo(() => [...projects, ...(data?.projects || []).map((p) => ({ ...p, vaultOnly: true }))], [projects, data]);
  const rows = useMemo(() => matchItems(data?.items, allProjects), [data, allProjects]);
  const shown = rows.filter((m) => filter === 'all' || (filter === 'hit' ? m.hits.length : m.hits.length || m.near.length));
  const sel = rows.find((m) => m.key === selKey) || shown[0] || null;
  const counts = { hit: rows.filter((m) => m.hits.length).length, near: rows.filter((m) => !m.hits.length && m.near.length).length };

  return (
    <section>
      <div className="auc-bar">
        <p className="muted">{data.source} · {rows.length}건 (사업지구 안 {counts.hit} · 같은 시군구 {counts.near}) · {data.sealedAt} 기준</p>
      </div>
      {rows.length === 0 ? <p>물건이 없습니다.</p> : (
        <div className="auc-grid">
          <nav className="auc-list" aria-label="물건 목록">
            <div className="auc-filter" role="group" aria-label="보기">
              {[['all', '전체'], ['match', '매칭 있음'], ['hit', '사업지구 안']].map(([k, t]) => (
                <button key={k} type="button" aria-pressed={filter === k} onClick={() => setFilter(k)}>{t}</button>
              ))}
            </div>
            {shown.map((m) => (
              <button key={m.key} type="button" className={`auc-item${sel?.key === m.key ? ' on' : ''}`}
                aria-current={sel?.key === m.key || undefined} onClick={() => {
                  setSelKey(m.key);
                  // 한 단 화면에서는 상세가 목록 아래에 있어 바로 내려 준다
                  if (window.matchMedia('(max-width: 820px)').matches) requestAnimationFrame(() => document.getElementById('auc-detail')?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
                }}>
                <b>{m.it.address}</b><Tag m={m} />{m.it.share ? <span className="auc-tag near">지분</span> : null}
                <small>{m.it.case || m.it.id} · {m.it.landUse || ''} {m.it.areaM2 ? `${(+m.it.areaM2).toLocaleString('ko-KR')}㎡` : ''}</small>
                <small>최저 {m.it.minPrice ? won(m.it.minPrice) : (m.it.minPriceText || '—')} · 매각 {m.it.saleDate || '—'}</small>
              </button>
            ))}
            {!shown.length && <p className="muted">이 보기에 맞는 물건이 없습니다.</p>}
          </nav>
          {sel ? <Detail key={sel.key} m={sel} ontology={ontology} prefs={prefs} setPrefs={setPrefs} /> : null}
        </div>
      )}
    </section>
  );
}
