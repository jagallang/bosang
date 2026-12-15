'use client';
import Link from 'next/link';
import { untilText, RECOGNITION_CONFIDENCE } from '../lib/infoModel.mjs';

/** 지구 목록. 지역 필터는 위(InfoBoard)에서 건다 */
export default function ProjectTable({ items, stageCount }) {
  const rows = items;
  return (
    <div>
      <div className="table-wrap">
        <table className="table projects">
          <thead>
            <tr><th scope="col">사업지구</th><th scope="col">지역</th><th scope="col">현재 단계</th><th scope="col">사업인정 기준일</th><th scope="col">다가오는 기한</th><th scope="col">최근 고시</th></tr>
          </thead>
          <tbody>
            {rows.map((p) => (
              <tr key={p.id}>
                <td>
                  <Link href={`/info/${p.id}/`} className="prj-name">{p.name}</Link>
                  <span className="prj-sub">{[p.type, p.operator].filter(Boolean).join(' · ')}{p.sample && <span className="badge-sample">예시</span>}</span>
                </td>
                <td>{p.sido} {p.sigungu}{p.dongs && <span className="prj-sub">{p.dongs}</span>}</td>
                <td>
                  {p.stage ? (
                    <span className="stage-cell">
                      <span className="mini-steps" aria-hidden="true">
                        {Array.from({ length: stageCount }, (_, k) => <i key={k} className={k < p.stage.order ? 'on' : ''} />)}
                      </span>
                      {p.stage.name}
                    </span>
                  ) : p.candidate ? <span className="stage-cell">후보지 발표</span> : '—'}
                </td>
                <td className="num">
                  {p.recognition?.kind === 'candidate' ? <span className="muted">지정 전</span>
                    : p.recognition?.label ? <>{p.recognition.label}<span className={`prj-sub rec-${p.recognition.confidence}`}>{RECOGNITION_CONFIDENCE[p.recognition.confidence]}</span></>
                    : <span className="muted">미확인</span>}
                </td>
                <td>{p.nextDeadline ? <span className="dday">{untilText(p.nextDeadline.period?.to)} <small>{p.nextDeadline.title}</small></span> : '—'}</td>
                <td className="num">{p.lastNotice?.date || '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
