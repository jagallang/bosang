'use client';
// 시장 지표 탭 (카드 #17, #19): 그래프 하나에 위는 가격 지수(기준 달 = 100) 선, 아래는 거래량(건) 막대. 그림은 MarketCombo.js.
// 자료는 market 자료의 feeds(scripts/lib/marketVault.mjs), 계산은 lib/marketStats.mjs(combineFeeds·confirmedChange).
import { Fragment, useMemo, useState } from 'react';
import { combineFeeds, confirmedChange, feedPoints, feedCoverage, inScope, isProvisional, namedSeries, weeklyLines, CAPITAL } from '../lib/marketStats.mjs';
import { MarketCombo, FEED_COLORS, GROUP_COLORS, COMPARE_COLOR } from './MarketCombo';

const num = (v) => (Number.isFinite(v) ? v.toLocaleString('ko-KR') : '—');
const arrow = (v) => (!Number.isFinite(v) || v === 0 ? '' : v > 0 ? '▲' : '▼');
const isCount = (s) => s.unit === '건';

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
  const [unit, setUnit] = useState('월');
  const apt = on.find((f) => f.id === 'aptprice')?.data;
  const groupNames = Object.keys(apt?.groups || {});
  const choices = ['전국', '수도권', ...CAPITAL.filter((k) => regionNames.includes(k)), ...groupNames, ...regionNames.filter((k) => !CAPITAL.includes(k))];
  const isGroup = groupNames.includes(scope);
  // 권역(카드 #20)은 아파트 시세를 권역별 선으로, 거래량 막대는 그 권역이 속한 시·도(예: 서울)로
  const all = combineFeeds(feeds, isGroup ? scope.split(' ')[0] : scope, { base: base || undefined, provisional: prov });
  if (isGroup) {
    const keep = all.series.filter((s) => s.unit === '건');
    all.series = [...namedSeries(apt.groups[scope], all.xs, { base: all.base, provisional: prov, idPrefix: 'grp', colors: GROUP_COLORS }), ...keep];
  }
  // 주 단위: 아파트 시세 선만(거래량 막대는 월 단위 자료뿐), 첫 주 = 100. 공식 주간 지수는 연결되면 회색 비교선
  const wk = apt?.weekly;
  const official = on.find((f) => f.id === 'roneweekly')?.data;
  const weekView = useMemo(() => {
    if (!wk) return null;
    const lines = weeklyLines(wk, scope);
    const xs = wk.weeks.filter((w) => Object.values(lines).some((p) => p.some((q) => q.x === w)));
    const series = namedSeries(lines, xs, { base: xs[0], idPrefix: 'wk', colors: isGroup ? GROUP_COLORS : [FEED_COLORS.aptprice] });
    // 공식 비교선: 서울 권역이면 서울 동남권(강남4구와 같은 범위), 시·도면 그 지역, 그 밖은 수도권
    const offKey = isGroup ? '서울 동남권' : official?.regions?.[scope] ? scope : official?.scope;
    const offPts = official ? (official.regions?.[offKey] || official.national || []) : [];
    const offS = offPts.length ? namedSeries({ [`공식 주간 지수 — 한국부동산원 ${offKey}`]: offPts }, xs, { base: offPts.find((q) => xs.includes(q.x))?.x, idPrefix: 'off', colors: [COMPARE_COLOR] }) : [];
    return { xs, series: [...series, ...offS.map((x) => ({ ...x, short: `공식 ${offKey}`, thin: true }))] };
  }, [wk, scope, isGroup, official]);
  const weekly = unit === '주' && weekView;
  const shown = (weekly ? weekView.series : all.series).filter((s) => !hidden.has(s.id));
  const toggle = (id) => setHidden((h) => { const n = new Set(h); n.has(id) ? n.delete(id) : n.add(id); return n; });

  return (
    <div>
      <div className="mk-bar" role="group" aria-label="지역">
        {choices.map((k) => <button key={k} type="button" aria-pressed={scope === k} onClick={() => setScope(k)}>{k}</button>)}
      </div>
      {wk && (
        <div className="mk-bar" role="group" aria-label="단위">
          {['월', '주'].map((u) => <button key={u} type="button" aria-pressed={unit === u} onClick={() => setUnit(u)}>{u} 단위</button>)}
        </div>
      )}

      <div className="gm-card">
        <div className="gm-card-head">
          <h3>시장 지표 한눈에</h3>
          <span className="muted">{weekly ? '아파트 시세 주 단위(4주 이동평균)' : '위: 가격 · 아래: 거래량'}</span>
        </div>
        {shown.length ? (
          weekly
            ? <MarketCombo xs={weekView.xs} lines={shown} bars={[]} base={weekView.xs[0]} prov={wk.provisionalWeeks} unit="주" />
            : <MarketCombo xs={all.xs} lines={shown.filter((s) => !isCount(s))} bars={shown.filter(isCount)} base={all.base} prov={prov} />
        ) : (
          <p className="muted">{all.series.length ? '켜 둔 지표가 없습니다. 위에서 지표를 눌러 켜세요.' : '아직 연결된 지표가 없습니다. 아래 표에 필요한 것을 적어 두었습니다.'}</p>
        )}
        <div className="iv-controls">
          <div className="iv-chips" role="group" aria-label="지표 켜고 끄기">
            {[...(weekly ? weekView.series : all.series)].sort((a, b) => isCount(a) - isCount(b)).map((s) => (
              <button key={s.id} type="button" aria-pressed={!hidden.has(s.id)} onClick={() => toggle(s.id)}>
                <i style={{ background: s.color || FEED_COLORS[s.id], height: isCount(s) ? 10 : 3, width: isCount(s) ? 10 : 14 }} />{s.name}{s.coverage ? ` — ${s.coverage}` : ''}
              </button>
            ))}
            {(weekly ? all.off.filter((f) => f.id === 'roneweekly') : all.off).map((f) => <span key={f.id} className="iv-off" title={`필요한 것: ${f.need}`}><i />{f.name} · 연결 전</span>)}
          </div>
          {!weekly && all.xs.length > 0 && (
            <label className="iv-base">가격 기준 달{' '}
              <select className="gm-select" value={all.base || ''} onChange={(e) => setBase(e.target.value)}>
                {all.xs.map((x) => <option key={x} value={x}>{x}</option>)}
              </select>
            </label>
          )}
        </div>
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
