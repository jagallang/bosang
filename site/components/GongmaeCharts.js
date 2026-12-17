'use client';
// 보상공매 화면용 작은 SVG 차트 (의존성 없음). 너비는 상자에 맞추고, 가리키면 값이 뜬다.
import { useEffect, useRef, useState } from 'react';

export const COLORS = ['var(--seal)', '#2f5f8a', '#c98a2b', '#5f7d3a', '#7a4f8a', '#3a7d7a', '#b5507f', '#56616e', '#8a5a3a'];

function useWidth() {
  const ref = useRef(null);
  const [w, setW] = useState(600);
  useEffect(() => {
    if (!ref.current) return undefined;
    const ro = new ResizeObserver(([e]) => setW(Math.max(260, Math.floor(e.contentRect.width))));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  return [ref, w];
}

function niceTicks(min, max, n = 5) {
  if (!(max > min)) { max = min + 1; }
  const raw = (max - min) / n;
  const p = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * p).find((s) => s >= raw);
  const lo = Math.floor(min / step) * step, hi = Math.ceil(max / step) * step;
  const out = [];
  for (let v = lo; v <= hi + step / 2; v += step) out.push(Math.round(v * 1e6) / 1e6);
  return out;
}

function Legend({ items }) {
  return (
    <div className="gm-legend">
      {items.map((it) => (
        <span key={it.name}><i style={{ background: it.color, height: it.bold ? 4 : 3 }} />{it.name}</span>
      ))}
    </div>
  );
}

/** series: [{name, points:[{x, y}]}] — x는 같은 순서의 문자열 */
export function LineChart({ series, fmt, axisFmt = fmt, height = 260, label, xLabel = (x) => x, tipX = (x) => `${x}년`, boldFirst, colors, tipRow, legendExtra, noLegend }) {
  const [ref, W] = useWidth();
  if (typeof height === 'function') height = height(W);
  const [hover, setHover] = useState(null);
  const xs = series[0]?.points.map((p) => p.x) || [];
  const vals = series.flatMap((s) => s.points.map((p) => p.y)).filter((v) => Number.isFinite(v));
  if (!xs.length || !vals.length) return <p className="muted">자료가 없습니다.</p>;
  const ticks = niceTicks(Math.min(...vals), Math.max(...vals));
  const ml = Math.max(...ticks.map((t) => axisFmt(t).length)) * 7 + 12, mr = 18, mt = 10, mb = 26;
  const x = (i) => ml + (xs.length === 1 ? 0 : (i * (W - ml - mr)) / (xs.length - 1));
  const y = (v) => mt + ((ticks.at(-1) - v) * (height - mt - mb)) / (ticks.at(-1) - ticks[0]);
  const col = (i) => (colors ? colors[i] : boldFirst ? (i === 0 ? 'var(--ink)' : COLORS[(i - 1) % COLORS.length]) : COLORS[i % COLORS.length]);
  const every = Math.ceil(xs.length / Math.max(2, Math.floor((W - ml) / 48)));
  const onMove = (e) => {
    const r = e.currentTarget.getBoundingClientRect();
    const px = e.clientX - r.left;
    const i = Math.max(0, Math.min(xs.length - 1, Math.round(((px - ml) / (W - ml - mr)) * (xs.length - 1))));
    setHover({ i, top: e.clientY - r.top });
  };
  return (
    <div className="gm-chart" ref={ref}>
      {!noLegend && <Legend items={series.map((s, i) => ({ name: s.name, color: col(i), bold: boldFirst && i === 0 }))} />}
      {legendExtra}
      <svg width={W} height={height} role="img" aria-label={label} onPointerMove={onMove} onPointerLeave={() => setHover(null)}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={ml} x2={W - mr} y1={y(t)} y2={y(t)} className="gm-grid" />
            <text x={ml - 6} y={y(t)} dy="0.32em" textAnchor="end">{axisFmt(t)}</text>
          </g>
        ))}
        {xs.map((v, i) => ((i % every === 0 || (i === xs.length - 1 && i % every > every / 2)) && xLabel(v) !== '' ? (
          <text key={v} x={x(i)} y={height - 7} textAnchor="middle">{xLabel(v)}</text>
        ) : null))}
        {series.map((s, si) => {
          // provisional인 점부터는 점선(앞 확정 점에서 이어서 그린다)
          const ok = s.points.map((p, i) => (Number.isFinite(p.y) ? { i, p } : null)).filter(Boolean);
          const cut = ok.findIndex((o) => o.p.provisional);
          const solid = cut === -1 ? ok : ok.slice(0, cut);
          const dash = cut === -1 ? [] : ok.slice(Math.max(0, cut - 1));
          const line = (arr) => (arr.length ? `M ${arr.map((o) => `${x(o.i)},${y(o.p.y)}`).join(' L ')}` : '');
          const w = boldFirst && si === 0 ? 3 : 1.8;
          return (
            <g key={s.name}>
              {solid.length > 0 && <path d={line(solid)} fill="none" stroke={col(si)} strokeWidth={w} />}
              {dash.length > 1 && <path d={line(dash)} fill="none" stroke={col(si)} strokeWidth={w} strokeDasharray="5 4" />}
            </g>
          );
        })}
        {hover && <line x1={x(hover.i)} x2={x(hover.i)} y1={mt} y2={height - mb} className="gm-guide" />}
        {hover && series.map((s, si) => (Number.isFinite(s.points[hover.i].y)
          ? <circle key={s.name} cx={x(hover.i)} cy={y(s.points[hover.i].y)} r={3.5} fill={col(si)} /> : null))}
      </svg>
      {hover && (
        <div className="gm-tip" style={W < 480
          // 좁은 화면: 상자 폭 안에서 줄바꿈 (잘리지 않게)
          ? { left: 4, right: 4, top: Math.max(0, hover.top - 20), whiteSpace: 'normal' }
          // 넓은 화면: 오른쪽 절반이면 세로선 왼쪽에 붙인다
          : x(hover.i) > W / 2
            ? { left: x(hover.i) - 12, transform: 'translateX(-100%)', top: Math.max(0, hover.top - 20) }
            : { left: x(hover.i) + 12, top: Math.max(0, hover.top - 20) }}>
          <b>{tipX(xs[hover.i])}</b>
          {series.map((s) => ({ s, n: s.name, p: s.points[hover.i], v: s.points[hover.i].y })).filter((r) => Number.isFinite(r.v))
            .sort((a, b) => b.v - a.v).map((r) => <div key={r.n}><span>{r.n}</span> {tipRow ? tipRow(r.s, r.p) : fmt(r.v)}</div>)}
        </div>
      )}
    </div>
  );
}

/** 가로 막대: bars [{name, value}], highlight 이름은 강조, ref는 점선 기준선 */
export function BarChart({ bars, fmt, highlight, refValue, refLabel = '전국', label }) {
  const [ref, W] = useWidth();
  const [hover, setHover] = useState(null);
  if (!bars.length) return <p className="muted">자료가 없습니다.</p>;
  const rowH = 24, H = bars.length * rowH + 8;
  const ml = Math.max(...bars.map((b) => b.name.length)) * 14 + 10;
  const mr = Math.max(...bars.map((b) => fmt(b.value).length)) * 7.5 + 10;
  const max = Math.max(...bars.map((b) => b.value), Number.isFinite(refValue) ? refValue : 0);
  const x = (v) => ml + (v / max) * (W - ml - mr);
  return (
    <div className="gm-chart" ref={ref}>
      <svg width={W} height={H} role="img" aria-label={label}>
        {bars.map((b, i) => (
          <g key={b.name} onPointerEnter={() => setHover(i)} onPointerLeave={() => setHover(null)}>
            <text x={ml - 8} y={4 + i * rowH + rowH / 2} dy="0.32em" textAnchor="end">{b.name}</text>
            <rect x={ml} y={4 + i * rowH + 4} height={rowH - 8} width={Math.max(0, x(b.value) - ml)}
              fill={b.name === highlight ? 'var(--seal)' : 'var(--rule)'} />
            <text x={x(b.value) + 4} y={4 + i * rowH + rowH / 2} dy="0.32em" className="gm-val">{fmt(b.value)}</text>
          </g>
        ))}
        {Number.isFinite(refValue) && <line x1={x(refValue)} x2={x(refValue)} y1={2} y2={H - 2} className="gm-ref" />}
      </svg>
      {hover != null && (
        <div className="gm-tip" style={{ left: Math.min(x(bars[hover].value) + 12, W - 160), top: 4 + hover * rowH }}>
          <b>{bars[hover].name}</b>
          <div><span>값</span> {fmt(bars[hover].value)}</div>
          {Number.isFinite(refValue) && <div><span>{refLabel}</span> {fmt(refValue)}</div>}
        </div>
      )}
    </div>
  );
}

/** 연도별 누적 막대: rows [{연도, a, b}], keys [[필드, 이름]] */
export function StackedBars({ rows, keys, share, label }) {
  const [ref, W] = useWidth();
  const [hover, setHover] = useState(null);
  const H = 250, mt = 8, mb = 26;
  const total = (r) => keys.reduce((s, [k]) => s + r[k], 0);
  const max = share ? 100 : Math.max(...rows.map(total));
  const ticks = niceTicks(0, max);
  const axis = (v) => (share ? `${v}%` : v >= 10000 ? `${Math.round(v / 1000)}천` : `${v}`);
  const ml = Math.max(...ticks.map((t) => axis(t).length)) * 7 + 12;
  const bw = (W - ml - 4) / rows.length;
  const y = (v) => mt + ((ticks.at(-1) - v) * (H - mt - mb)) / ticks.at(-1);
  const every = Math.ceil(rows.length / Math.max(2, Math.floor((W - ml) / 44)));
  const nf = (v) => Math.round(v).toLocaleString('ko-KR');
  return (
    <div className="gm-chart" ref={ref}>
      <Legend items={keys.map(([, name], i) => ({ name, color: COLORS[i] }))} />
      <svg width={W} height={H} role="img" aria-label={label}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={ml} x2={W} y1={y(t)} y2={y(t)} className="gm-grid" />
            <text x={ml - 6} y={y(t)} dy="0.32em" textAnchor="end">{axis(t)}</text>
          </g>
        ))}
        {rows.map((r, i) => {
          let acc = 0;
          const t = total(r);
          return (
            <g key={r.연도} onPointerEnter={() => setHover(i)} onPointerLeave={() => setHover(null)}>
              {keys.map(([k], ki) => {
                const v = share ? (r[k] / t) * 100 : r[k];
                const el = <rect key={k} x={ml + i * bw + bw * 0.12} width={bw * 0.76} y={y(acc + v)} height={Math.max(0, y(acc) - y(acc + v))} fill={COLORS[ki]} />;
                acc += v;
                return el;
              })}
              <rect x={ml + i * bw} width={bw} y={mt} height={H - mt - mb} fill="transparent" />
              {(i % every === 0 || i === rows.length - 1) && <text x={ml + i * bw + bw / 2} y={H - 7} textAnchor="middle">{r.연도}</text>}
            </g>
          );
        })}
      </svg>
      {hover != null && (
        <div className="gm-tip" style={{ left: Math.min(ml + hover * bw + bw, W - 200), top: 10 }}>
          <b>{rows[hover].연도}년</b>
          <div><span>합계</span> {nf(total(rows[hover]))}명</div>
          {keys.map(([k, name]) => <div key={k}><span>{name}</span> {nf(rows[hover][k])}명 ({((rows[hover][k] / total(rows[hover])) * 100).toFixed(1)}%)</div>)}
        </div>
      )}
    </div>
  );
}
