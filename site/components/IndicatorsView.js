'use client';
// 시장 지표 탭 (카드 #17): 연결된 지표를 큰 그래프 하나에 "기준 달 = 100" 지수로 그린다(축 하나).
// 자료는 market 자료의 feeds(scripts/lib/marketVault.mjs), 계산은 lib/marketStats.mjs(combineFeeds·confirmedChange).
import { Fragment, useMemo, useState } from 'react';
import { combineFeeds, confirmedChange, feedPoints, feedCoverage, inScope, isProvisional, CAPITAL } from '../lib/marketStats.mjs';
import { LineChart, COLORS } from './GongmaeCharts';

const num = (v) => (Number.isFinite(v) ? v.toLocaleString('ko-KR') : '—');
const arrow = (v) => (!Number.isFinite(v) || v === 0 ? '' : v > 0 ? '▲' : '▼');
const colorOf = (i) => COLORS[i % COLORS.length];

function Change({ c }) {
  if (!c || !Number.isFinite(c.pct)) return <td className="num muted">—</td>;
  return <td className={`num ${c.diff > 0 ? 'mk-up' : c.diff < 0 ? 'mk-down' : ''}`}>{arrow(c.diff)} {Math.abs(c.pct).toFixed(1)}%<div className="muted">{c.x} 기준</div></td>;
}

export default function IndicatorsView({ data }) {
  const feeds = data.feeds || [];
  const prov = Number.isInteger(data.provisionalMonths) ? data.provisionalMonths : 2;
  const on = feeds.filter((f) => f.data);
  // 기본 범위: 전국. 연결된 자료가 모두 한 범위(예: 수도권)뿐이면 그 범위
  const main = on.filter((f) => f.data.additive !== false);
  const scopes = [...new Set(main.map((f) => f.data.scope).filter(Boolean))];
  const [scope, setScope] = useState(scopes.length === 1 && main.every((f) => f.data.scope) ? scopes[0] : '전국');
  const [base, setBase] = useState('');
  const [hidden, setHidden] = useState(() => new Set());
  const [openRow, setOpenRow] = useState('');

  const regionNames = useMemo(() => [...new Set(on.flatMap((f) => Object.keys(f.data.regions || {})))], [on]);
  const choices = ['전국', '수도권', ...CAPITAL.filter((k) => regionNames.includes(k)), ...regionNames.filter((k) => !CAPITAL.includes(k))];
  const all = combineFeeds(feeds, scope, { base: base || undefined, provisional: prov });
  const shown = all.series.filter((s) => !hidden.has(s.id));
  const anyProv = shown.some((s) => s.provisional);
  const toggle = (id) => setHidden((h) => { const n = new Set(h); n.has(id) ? n.delete(id) : n.add(id); return n; });

  // 거래량은 폭이 커서 가격 선이 납작해 보인다 → 한 번에 가격만·거래량만 켜기
  const volumeIds = on.filter((f) => f.data.unit === '건').map((f) => f.id);
  const priceIds = on.filter((f) => f.data.unit !== '건').map((f) => f.id);
  const presets = [['전체', []], ['가격만', volumeIds], ['거래량만', priceIds]];
  const isPreset = (ids) => hidden.size === ids.length && ids.every((id) => hidden.has(id));

  return (
    <div>
      <div className="mk-bar" role="group" aria-label="지역">
        {choices.map((k) => <button key={k} type="button" aria-pressed={scope === k} onClick={() => setScope(k)}>{k}</button>)}
      </div>

      <div className="gm-card">
        <div className="gm-card-head">
          <h3>시장 지표 한눈에</h3>
          <span className="muted">{all.base ? `기준: ${all.base} = 100` : ''}</span>
        </div>
        {volumeIds.length > 0 && priceIds.length > 0 && (
          <div className="mk-bar" role="group" aria-label="지표 묶음">
            {presets.map(([name, ids]) => <button key={name} type="button" aria-pressed={isPreset(ids)} onClick={() => setHidden(new Set(ids))}>{name}</button>)}
          </div>
        )}
        <div className="iv-controls">
          <div className="iv-chips" role="group" aria-label="지표 켜고 끄기">
            {all.series.map((s) => (
              <button key={s.id} type="button" aria-pressed={!hidden.has(s.id)} onClick={() => toggle(s.id)}>
                <i style={{ background: colorOf(s.colorIndex) }} />{s.name}{s.coverage ? ` — ${s.coverage}` : ''}
              </button>
            ))}
            {all.off.map((f) => <span key={f.id} className="iv-off" title={`필요한 것: ${f.need}`}><i />{f.name} · 연결 전</span>)}
          </div>
          {all.xs.length > 0 && (
            <label className="iv-base">기준 달{' '}
              <select className="gm-select" value={all.base || ''} onChange={(e) => setBase(e.target.value)}>
                {all.xs.map((x) => <option key={x} value={x}>{x}</option>)}
              </select>
            </label>
          )}
        </div>
        {shown.length ? (
          <LineChart
            series={shown}
            colors={shown.map((s) => colorOf(s.colorIndex))}
            noLegend
            height={(w) => (w < 600 ? 260 : 360)}
            fmt={(v) => `지수 ${num(v)}`}
            axisFmt={(v) => num(v)}
            xLabel={(x) => String(x).slice(2)}
            tipX={(x) => String(x)}
            tipRow={(s, p) => `${num(p.raw)}${s.unit} · 지수 ${Math.round(p.y)}${p.provisional ? ' (잠정)' : ''}`}
            label={`시장 지표 지수, 기준 ${all.base} = 100`}
            legendExtra={anyProv ? <p className="muted iv-prov">점선: 최근 {prov}달은 신고 기간(계약 후 30일)이라 값이 바뀔 수 있습니다. 거래량은 낮게 나옵니다.</p> : null}
          />
        ) : (
          <p className="muted">{all.series.length ? '켜 둔 지표가 없습니다. 위에서 지표를 눌러 켜세요.' : '아직 연결된 지표가 없습니다. 아래 표에 필요한 것을 적어 두었습니다.'}</p>
        )}
        {all.noBase.length > 0 && <p className="muted">기준 달({all.base})에 값이 없어 그래프에서 뺀 지표: {all.noBase.map((id) => feeds.find((f) => f.id === id)?.title).join(', ')}. 기준 달을 바꿔 보세요.</p>}
      </div>

      <div className="gm-card">
        <div className="gm-card-head"><h3>지표 요약</h3><span className="muted">줄을 누르면 지역별 값이 펼쳐집니다</span></div>
        <div className="table-wrap">
          <table className="table gm-table">
            <thead><tr><th>지표</th><th className="num">최근(실제 값)</th><th className="num">직전 대비</th><th>출처 · 기준일</th></tr></thead>
            <tbody>
              {feeds.map((f) => {
                if (!f.data) return <tr key={f.id} className="muted"><td>{f.title}</td><td colSpan={3}>연결 전 — 필요한 것: {f.need}</td></tr>;
                const n = isProvisional(f.data) ? prov : 0;
                const opt = { yearly: !!f.data.yearly };
                const pts = feedPoints(f.data, scope);
                const last = pts.filter((q) => Number.isFinite(q.y)).at(-1);
                const regions = Object.entries(f.data.regions || {}).filter(([k]) => inScope(k, scope));
                const open = openRow === f.id;
                return (
                  <Fragment key={f.id}>
                    <tr onClick={() => regions.length && setOpenRow(open ? '' : f.id)} style={{ cursor: regions.length ? 'pointer' : 'default' }} aria-expanded={regions.length ? open : undefined}>
                      <td>{regions.length > 0 && <span className="iv-caret">{open ? '−' : '+'}</span>}{f.title}{feedCoverage(f.data, scope) ? <div className="muted">{feedCoverage(f.data, scope)}</div> : null}</td>
                      <td className="num">{last ? `${num(last.y)}${f.data.unit || ''}` : '—'}{last && <div className="muted">{last.x}{n > 0 ? ' · 잠정' : ''}</div>}</td>
                      <Change c={confirmedChange(pts, n, opt)} />
                      <td>{f.data.source}<div className="muted">{f.data.asOf} 기준</div></td>
                    </tr>
                    {open && regions.map(([k, rp]) => {
                      const l = rp.filter((q) => Number.isFinite(q.y)).at(-1);
                      return (
                        <tr key={`${f.id}-${k}`} className="iv-sub">
                          <td>{k}</td><td className="num">{l ? `${num(l.y)}${f.data.unit || ''}` : '—'}</td>
                          <Change c={confirmedChange(rp, n, opt)} /><td />
                        </tr>
                      );
                    })}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="muted">직전 대비는 잠정 달을 빼고 확정된 마지막 두 달로 계산합니다. 연결 전 지표는 가짜 숫자로 채우지 않습니다.</p>
        {on.some((f) => f.data.note) && <ul className="muted">{on.filter((f) => f.data.note).map((f) => <li key={f.id}>{f.title}: {f.data.note}</li>)}</ul>}
      </div>
      <p className="mk-foot">참고용 분석이며 투자 권유가 아닙니다. 실거래가는 국토교통부 공개자료(공공데이터포털)입니다.</p>
    </div>
  );
}
