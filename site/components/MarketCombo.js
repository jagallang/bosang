'use client';
// 시장 지표 그래프 하나 (카드 #19, LK 2026-12-17 "하나로 보고 싶어"): 위 = 가격 지수 선, 아래 = 거래량 누적 막대.
// 가격과 거래량은 크기가 달라 한 세로축에 겹치지 않고, 같은 달로 맞춘 두 칸으로 나눈다(주식 차트 방식).
import { useState } from 'react';
import { useWidth, niceTicks } from './GongmaeCharts';

/** 대상별 고정 색: 아파트 = 파랑, 토지 = 주황 (가격 선과 거래량 막대가 같은 색). dataviz 검사 통과 조합 */
export const FEED_COLORS = {
  aptprice: '#2f6fb0', landprice: '#d9822b', loan: '#b23a3a', index: '#5d6474',
  apt: '#2f6fb0', land: '#d9822b', offi: '#1f9a86', nrg: '#c9a227', house: '#8a5bb0',
};
/** 서울 권역 선(카드 #20): 바닥 막대 색과 겹치지 않게 고른 3색. dataviz 검사 통과 */
export const GROUP_COLORS = ['#b23a3a', '#5b6fd6', '#7a8a2e'];
/** 공식 지수 비교선은 회색 */
export const COMPARE_COLOR = '#8a8f99';
const STACK = ['apt', 'land', 'offi', 'nrg', 'house'];
const SHORT = { aptprice: '아파트 시세', landprice: '공시지가', loan: '대출·금리', index: '지가변동률', apt: '아파트', land: '토지', offi: '오피스텔', nrg: '상업업무용', house: '단독·다가구' };

const num = (v) => Math.round(v).toLocaleString('ko-KR');
const axisNum = (v) => (v >= 10000 ? `${Number((v / 10000).toFixed(1))}만` : num(v));
const finite = (p) => Number.isFinite(p?.y);
const colorOf = (s) => s.color || FEED_COLORS[s.id];
const nameOf = (s) => s.short || SHORT[s.id] || s.name;
const weak = (p) => p.provisional || p.low;

/**
 * lines·bars: combineFeeds의 series (points: [{x, y 지수, raw, provisional, n 표본 수, low 표본 적음}]). s.color·s.short로 색·이름을 바꿀 수 있다.
 * unit: '월' | '주'. 주 단위는 막대 없이 선만 그린다.
 */
export function MarketCombo({ xs, lines, bars, base, prov, unit = '월' }) {
  const [ref, W] = useWidth();
  const [hover, setHover] = useState(null);
  const narrow = W < 600;
  const stack = [...bars].sort((a, b) => STACK.indexOf(a.id) - STACK.indexOf(b.id));
  const raw = (s, i) => (Number.isFinite(s.points[i]?.raw) ? s.points[i].raw : 0);
  const totals = xs.map((_, i) => stack.reduce((t, s) => t + raw(s, i), 0));
  const vals = lines.flatMap((s) => s.points.filter(finite).map((p) => p.y));
  const hasL = vals.length > 0, hasB = stack.length > 0;

  const ml = 48, mr = hasL ? (narrow ? 14 : 112) : 14, title = 24, gap = 22, foot = 26;
  const hL = hasL ? (hasB ? (narrow ? 170 : 230) : 320) : 0, hB = hasB ? (hasL ? (narrow ? 150 : 180) : 320) : 0;
  const topL = title, topB = hasL ? topL + hL + gap + title : title;
  const bottom = hasB ? topB + hB : topL + hL, H = bottom + foot;
  const step = (W - ml - mr) / xs.length;
  const cx = (i) => ml + step * (i + 0.5);

  const tL = hasL ? niceTicks(Math.min(...vals), Math.max(...vals), 4) : [0, 1];
  const yL = (v) => topL + ((tL.at(-1) - v) * hL) / (tL.at(-1) - tL[0]);
  const tB = niceTicks(0, Math.max(1, ...totals), 5);
  const yB = (v) => topB + hB - (v * hB) / tB.at(-1);
  const every = Math.ceil(xs.length / Math.max(2, Math.floor((W - ml - mr) / 50)));
  const path = (arr) => `M ${arr.map((o) => `${cx(o.i)},${yL(o.p.y)}`).join(' L ')}`;

  // 선 끝 이름표: 겹치면 아래로 민다
  const ends = lines.map((s) => { const i = s.points.findLastIndex(finite); return i < 0 ? null : { s, i, v: s.points[i].y, y: yL(s.points[i].y) }; }).filter(Boolean).sort((a, b) => a.y - b.y);
  ends.forEach((e, k) => { if (k && e.y - ends[k - 1].y < 32) e.y = ends[k - 1].y + 32; });

  const move = (e) => {
    const px = e.clientX - e.currentTarget.getBoundingClientRect().left;
    setHover(Math.max(0, Math.min(xs.length - 1, Math.floor((px - ml) / step))));
  };
  const key = (e) => {
    const d = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (!d) return;
    e.preventDefault();
    setHover((h) => Math.max(0, Math.min(xs.length - 1, (h ?? xs.length - 1) + d)));
  };
  const h = hover != null && hover < xs.length ? hover : null;
  const isProv = h != null && [...lines, ...stack].some((s) => s.points[h]?.provisional);

  return (
    <div className="gm-chart mc" ref={ref}>
      <svg width={W} height={H} role="img" tabIndex={0} onKeyDown={key} onBlur={() => setHover(null)} onPointerMove={move} onPointerDown={move} onPointerLeave={() => setHover(null)}
        aria-label={`시장 지표${unit === '주' ? '(주 단위)' : ''}: ${hasL ? `가격 지수 선(${base} = 100)` : ''}${hasL && hasB ? ', ' : ''}${hasB ? '월별 거래량 누적 막대' : ''}. 값은 아래 표에 있습니다.`}>
        {h != null && <rect x={ml + step * h} width={step} y={hasL ? topL : topB} height={bottom - (hasL ? topL : topB)} className="mc-band" />}
        {hasL && <text x={0} y={14} className="mc-title">가격 ({base}{unit === '주' ? ' 주' : ''} = 100{unit === '주' ? ', 4주 이동평균' : ''})</text>}
        {hasL && tL.map((t) => (
          <g key={`l${t}`}><line x1={ml} x2={W - mr} y1={yL(t)} y2={yL(t)} className="gm-grid" /><text x={ml - 8} y={yL(t)} dy="0.32em" textAnchor="end">{num(t)}</text></g>
        ))}
        {hasB && <text x={0} y={topB - 10} className="mc-title">거래량 (한 달 건수)</text>}
        {hasB && tB.map((t) => (
          <g key={`b${t}`}><line x1={ml} x2={W - mr} y1={yB(t)} y2={yB(t)} className="gm-grid" /><text x={ml - 8} y={yB(t)} dy="0.32em" textAnchor="end">{axisNum(t)}</text></g>
        ))}
        {hasB && xs.map((x, i) => {
          let acc = 0;
          return (
            <g key={x} opacity={stack.some((s) => s.points[i]?.provisional) ? 0.45 : 1}>
              {stack.map((s) => {
                const v = raw(s, i), y1 = yB(acc + v), y0 = yB(acc);
                acc += v;
                return v > 0 ? <rect key={s.id} x={cx(i) - step * 0.36} width={step * 0.72} y={y1} height={Math.max(0.5, y0 - y1 - 1)} fill={FEED_COLORS[s.id]} /> : null;
              })}
            </g>
          );
        })}
        {lines.map((s) => {
          // 잠정·표본 적음 점에 닿는 구간은 점선. 같은 모양끼리 이어 그린다
          const ok = s.points.map((p, i) => ({ p, i })).filter((o) => finite(o.p));
          const runs = [];
          for (let k = 1; k < ok.length; k++) {
            const d = weak(ok[k].p) || weak(ok[k - 1].p);
            if (runs.length && runs.at(-1).d === d) runs.at(-1).pts.push(ok[k]); else runs.push({ d, pts: [ok[k - 1], ok[k]] });
          }
          return (
            <g key={s.id} fill="none" stroke={colorOf(s)} strokeWidth={s.thin ? 1.6 : 2.2} strokeLinejoin="round">
              {runs.map((r, k) => <path key={k} d={path(r.pts)} strokeDasharray={r.d ? '5 4' : undefined} />)}
            </g>
          );
        })}
        {!narrow && ends.map((e) => (
          <g key={e.s.id}>
            <circle cx={cx(e.i)} cy={yL(e.v)} r={4} fill={colorOf(e.s)} className="mc-dot" />
            <text x={W - mr + 6} y={e.y - 3} className="mc-end">{nameOf(e.s)}</text>
            <text x={W - mr + 6} y={e.y + 12}>{e.v.toFixed(1)}</text>
          </g>
        ))}
        {h != null && lines.map((s) => (finite(s.points[h]) ? <circle key={s.id} cx={cx(h)} cy={yL(s.points[h].y)} r={4} fill={colorOf(s)} className="mc-dot" /> : null))}
        {xs.map((x, i) => (i % every === 0 ? <text key={x} x={cx(i)} y={H - 8} textAnchor="middle">{x.slice(2)}</text> : null))}
      </svg>
      {h != null && (
        <div className="gm-tip mc-tip" style={cx(h) > W / 2 ? { right: W - cx(h) + step, top: 20 } : { left: cx(h) + step, top: 20 }}>
          <b>{unit === '주' ? `${xs[h]} 주` : xs[h]}{isProv ? ' · 잠정' : ''}</b>
          {lines.filter((s) => finite(s.points[h])).map((s) => { const p = s.points[h]; return <div key={s.id}><i style={{ background: colorOf(s), height: 3 }} /><span>{nameOf(s)}</span> {p.y.toFixed(1)}{Number.isFinite(p.n) ? <small className="muted"> · {num(p.n)}건{p.low ? ' 표본 적음' : ''}</small> : null}</div>; })}
          {isProv && <div className="muted mc-note">신고 기한 30일, 더 늘어날 수 있음</div>}
          {[...stack].reverse().map((s) => <div key={s.id}><i style={{ background: FEED_COLORS[s.id] }} /><span>{SHORT[s.id]} 거래</span> {Number.isFinite(s.points[h]?.raw) ? `${num(s.points[h].raw)}건` : '—'}</div>)}
          {stack.length > 1 && <div className="mc-sum"><span>거래 합계</span> {num(totals[h])}건</div>}
        </div>
      )}
      {unit === '주'
        ? <p className="muted iv-prov">점선: 최근 {prov}주는 신고 기간(계약 후 30일)이라 더 늘어날 수 있고, 한 주 거래가 30건 미만인 곳은 표본이 적습니다.</p>
        : [...lines, ...bars].some((s) => s.provisional) && <p className="muted iv-prov">점선과 흐린 막대: 최근 {prov}달은 신고 기간(계약 후 30일)이라 아직 바뀔 수 있습니다.</p>}
    </div>
  );
}
