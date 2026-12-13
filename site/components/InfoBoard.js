'use client';
import { useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import ProjectTable from './ProjectTable';
import { CAPITAL_SIDO, filterByRegion, stageCounts, timelineRows } from '../lib/infoModel.mjs';

/** 보상정보 첫 화면: 지역 필터 하나가 숫자·차트·표를 함께 거른다 */
export default function InfoBoard({ items, stages, stageCount, today }) {
  const sidos = useMemo(() => [...new Set(items.map((i) => i.sido).filter(Boolean))].sort(), [items]);
  const [region, setRegion] = useState('');
  const rows = useMemo(() => filterByRegion(items, region), [items, region]);
  const counts = useMemo(() => stageCounts(rows, { stages }), [rows, stages]);
  const tl = useMemo(() => timelineRows(rows, today), [rows, today]);
  const n = (id) => counts.find((c) => c.id === id)?.count || 0;
  const capitalN = items.filter((i) => CAPITAL_SIDO.includes(i.sido)).length;

  return (
    <div>
      <div className="filter">
        <label htmlFor="region">지역</label>
        <select id="region" value={region} onChange={(e) => setRegion(e.target.value)}>
          <option value="">전체 ({items.length})</option>
          <option value="capital">수도권 ({capitalN})</option>
          <option value="local">지방 ({items.length - capitalN})</option>
          {sidos.map((s) => <option key={s} value={s}>{s} ({items.filter((i) => i.sido === s).length})</option>)}
        </select>
      </div>

      <div className="stat-row">
        <div className="stat"><span className="stat-num">{rows.length}</span><span className="stat-label">사업지구</span></div>
        <div className="stat"><span className="stat-num">{n('negotiation')}</span><span className="stat-label">협의보상 진행</span></div>
        <div className="stat"><span className="stat-num">{n('plan') + n('survey') + n('appraisal')}</span><span className="stat-label">보상 준비(조서·공고·평가)</span></div>
        <div className="stat"><span className="stat-num">{n('designation') + n('candidate')}</span><span className="stat-label">보상 전(지정·후보지)</span></div>
      </div>

      <StageChart counts={counts} />
      <Timeline data={tl} today={today} />

      <h2 className="h2">사업지구 목록</h2>
      <ProjectTable items={rows} stageCount={stageCount} />
    </div>
  );
}

/** 마우스·키보드 공용 툴팁. 글자는 모두 텍스트로만 넣는다 */
function useTip() {
  const box = useRef(null);
  const [tip, setTip] = useState(null);
  const show = (e, lines) => {
    const r = box.current.getBoundingClientRect();
    const t = e.currentTarget.getBoundingClientRect();
    setTip({ lines, x: t.left + t.width / 2 - r.left, y: t.top - r.top });
  };
  const hide = () => setTip(null);
  const el = tip && (
    <div className="viz-tip" style={{ left: tip.x, top: tip.y }} role="status">
      {tip.lines.map((l, k) => (k === 0 ? <strong key={k}>{l}</strong> : <span key={k}>{l}</span>))}
    </div>
  );
  return { box, show, hide, el };
}

function StageChart({ counts }) {
  const { box, show, hide, el } = useTip();
  const max = Math.max(1, ...counts.map((c) => c.count));
  return (
    <figure className="viz" ref={box}>
      <figcaption className="viz-title">보상 단계별 지구 수</figcaption>
      <div className="bars">
        {counts.map((c) => {
          const lines = [`${c.count}곳`, c.name, ...c.items.slice(0, 8), ...(c.items.length > 8 ? [`외 ${c.items.length - 8}곳`] : [])];
          return (
            <div key={c.id} className="bar-row" tabIndex={c.count ? 0 : -1}
              onPointerEnter={(e) => c.count && show(e, lines)} onPointerLeave={hide}
              onFocus={(e) => c.count && show(e, lines)} onBlur={hide}>
              <span className="bar-label">{c.name}</span>
              <span className="bar-track">
                {c.count > 0 && <span className="bar" style={{ width: `${(c.count / max) * 100}%` }} />}
                <span className="bar-val">{c.count}</span>
              </span>
            </div>
          );
        })}
      </div>
      {el}
    </figure>
  );
}

const md = (d) => `${d.slice(2, 4)}.${d.slice(5, 7)}${d.length > 7 ? `.${d.slice(8, 10)}` : ''}`;

function Timeline({ data, today }) {
  const { box, show, hide, el } = useTip();
  if (!data.rows.length) return null;
  const pct = (x) => `${(x * 100).toFixed(2)}%`;
  return (
    <figure className="viz" ref={box}>
      <figcaption className="viz-title">지구별 보상 일정</figcaption>
      <ul className="viz-legend" aria-label="범례">
        <li><i className="key-fact" />고시·공고(실제)</li>
        <li><i className="key-plan" />예정(보도·계획 기준, 바뀔 수 있음)</li>
        <li><i className="key-today" />오늘 {md(today)}</li>
      </ul>
      <div className="tl">
        <div className="tl-row tl-axis" aria-hidden="true">
          <span />
          <span className="tl-track">
            {data.years.map((y) => <span key={y.year} className="tl-year" style={{ left: pct(y.x) }}><b className="y-long">{y.year}</b><b className="y-short">&rsquo;{String(y.year).slice(2)}</b></span>)}
          </span>
        </div>
        {data.rows.map((r) => {
          const first = r.facts[0]?.x ?? r.plan[0]?.x;
          const lastFact = r.facts.length ? Math.max(...r.facts.map((f) => f.x)) : null;
          const lastAll = Math.max(...r.facts.map((f) => f.x), ...r.plan.map((p) => p.x));
          const planFrom = lastFact ?? data.today;
          return (
            <div key={r.id} className="tl-row">
              <span className="tl-label">
                <Link href={`/info/${r.id}/`}>{r.name}</Link>
                <small>{r.stage}{r.hidden ? ` · 2024년 전 고시 ${r.hidden}건` : ''}</small>
              </span>
              <span className="tl-track">
                {data.years.map((y) => <i key={y.year} className="tl-grid" style={{ left: pct(y.x) }} />)}
                <i className="tl-today" style={{ left: pct(data.today) }} />
                {lastFact != null && first < lastFact && <i className="tl-span" style={{ left: pct(first), width: pct(lastFact - first) }} />}
                {r.plan.length > 0 && <i className="tl-plan-span" style={{ left: pct(planFrom), width: pct(Math.max(0, lastAll - planFrom)) }} />}
                {r.facts.map((f, k) => (
                  <button key={`f${k}`} type="button" className="tl-hit" style={{ left: pct(f.x) }}
                    aria-label={`${f.date} ${f.title}`}
                    onPointerEnter={(e) => show(e, [f.date, f.title, r.name])} onPointerLeave={hide}
                    onFocus={(e) => show(e, [f.date, f.title, r.name])} onBlur={hide}>
                    <i className="tl-fact" />
                  </button>
                ))}
                {r.plan.map((p, k) => (
                  <button key={`p${k}`} type="button" className="tl-hit" style={{ left: pct(p.x) }}
                    aria-label={`${p.month} 예정 ${p.label}`}
                    onPointerEnter={(e) => show(e, [`${p.month} 예정`, p.label, r.name])} onPointerLeave={hide}
                    onFocus={(e) => show(e, [`${p.month} 예정`, p.label, r.name])} onBlur={hide}>
                    <i className="tl-plan" />
                  </button>
                ))}
              </span>
            </div>
          );
        })}
      </div>
      <p className="viz-note">예정 일정은 월 단위 추정입니다. &lsquo;상반기·하반기·연중&rsquo;은 그 기간의 가운데에 놓았습니다. 아래 표와 지구별 화면에 원문이 있습니다.</p>
      {el}
    </figure>
  );
}
