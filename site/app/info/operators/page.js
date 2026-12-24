import Link from 'next/link';
import { allProjects, summaries, buildDate, ontology } from '../../../lib/infoData';
import { groupByOperator, stageLine } from '../../../lib/operatorStats.mjs';
import { untilText } from '../../../lib/infoModel.mjs';

export const metadata = {
  title: '시행사별 보상정보',
  description: '사업시행자(한국토지주택공사, 경기주택도시공사 등)별로 맡은 공익사업 지구와 보상 단계, 최근 공고를 한 페이지에서 봅니다.',
};

const anchor = (name) => `op-${encodeURIComponent(name)}`;

export default function Operators() {
  const sums = summaries();
  const raw = Object.fromEntries(allProjects().map((p) => [p.id, p]));
  const groups = groupByOperator(sums, raw);
  const known = groups.filter((g) => !g.unknown);
  const unknownCount = groups.find((g) => g.unknown)?.count || 0;
  const stageCount = ontology.stages.length;
  return (
    <div className="wrap block">
      <p className="crumb"><Link href="/info/">전국 보상정보</Link></p>
      <header className="page-head">
        <h1>시행사별 보상정보</h1>
        <p>사업시행자마다 어느 지구를 맡고 있고, 각 지구가 보상 몇 단계에 와 있는지 한 페이지에서 봅니다. 지구 이름을 누르면 진행현황으로 갑니다.</p>
      </header>

      <p className="op-sum">시행사 <b>{known.length}</b>곳 · 지구 <b>{sums.length}</b>곳{unknownCount ? <> · 시행자 미확인 <b>{unknownCount}</b>곳</> : null}</p>
      <nav className="op-jump" aria-label="시행사 바로 가기">
        {groups.map((g) => <a key={g.name} href={`#${anchor(g.name)}`}>{g.name} <span>{g.count}</span></a>)}
      </nav>

      {groups.map((g) => (
        <section key={g.name} id={anchor(g.name)} className="op-group">
          <div className="op-head">
            <h2 className="h2">{g.name}</h2>
            <span className="op-count">지구 {g.count}곳{g.deadlines ? ` · 열람 중인 지구 ${g.deadlines}곳` : ''}</span>
          </div>
          {stageLine(g.projects, ontology.stages) && <p className="op-stages">{stageLine(g.projects, ontology.stages)}</p>}
          <dl className="op-meta">
            <div><dt>지역</dt><dd>{g.regions.join(', ') || '—'}</dd></div>
            {g.latest && <div><dt>최근 공고</dt><dd>{g.latest.date} <Link href={`/info/${g.latest.id}/`}>{g.latest.title}</Link></dd></div>}
            {g.contacts.length > 0 && <div><dt>보상 문의</dt><dd><ul className="op-contacts">{g.contacts.slice(0, 12).map((c) => (
              <li key={`${c.org}${c.dept}${c.tel}`}>{c.org === g.name ? '' : `${c.org} `}{c.dept} <span className="op-tel">{c.tel}</span>{c.projects > 1 ? <span className="muted"> (지구 {c.projects}곳)</span> : null}</li>
            ))}</ul>{g.contacts.length > 12 && <span className="muted">외 {g.contacts.length - 12}곳은 아래 지구별로 봅니다.</span>}</dd></div>}
            <div><dt>자료 출처</dt><dd>{g.sites.length ? g.sites.map((s) => `${s.host} (${s.count})`).join(', ') : '수집된 자료 주소 없음'}</dd></div>
          </dl>
          {g.unknown && <p className="note">고시에서 사업시행자를 아직 확인하지 못한 지구입니다. 공고 원문에서 확인하세요.</p>}
          <div className="table-wrap">
            <table className="table projects">
              <thead><tr><th scope="col">사업지구</th><th scope="col">지역</th><th scope="col">현재 단계</th><th scope="col">다가오는 기한</th><th scope="col">최근 고시</th></tr></thead>
              <tbody>
                {g.projects.map((p) => (
                  <tr key={p.id}>
                    <td>
                      <Link href={`/info/${p.id}/`} className="prj-name">{p.name}</Link>
                      <span className="prj-sub">{[p.type, p.joint && `공동 시행: ${p.joint}`].filter(Boolean).join(' · ')}{p.sample && <span className="badge-sample">예시</span>}</span>
                      {p.contacts.map((c) => (
                        <span key={`${c.dept}${c.tel}`} className="prj-sub op-tel-line">{c.org !== g.name ? `${c.org} ` : ''}{c.dept} {c.tel} · <a href={c.source.url} target="_blank" rel="noopener">근거 {c.source.date}</a></span>
                      ))}
                      {p.operatorSource && <span className="prj-sub">시행자 근거: <a href={p.operatorSource.url} target="_blank" rel="noopener">{p.operatorSource.title}</a></span>}
                      {p.unknownReason && <span className="prj-sub op-why">미확인 이유: {p.unknownReason}</span>}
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
                    <td>{p.nextDeadline ? <span className="dday">{untilText(p.nextDeadline.period?.to)} <small>{p.nextDeadline.title}</small></span> : '—'}</td>
                    <td className="num">{p.lastNotice?.date || '—'}{p.lastNotice?.title && <span className="prj-sub">{p.lastNotice.title}</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ))}

      <p className="note">기준일 {buildDate()}. 사업시행자와 공고는 수집한 고시·공고 기준이며 원문과 다를 수 있습니다. 보상 문의 전화는 각 지구의 공고 원문(근거 링크)에서 옮겼고(확인일 2026-12-15), 담당 부서와 번호는 바뀔 수 있으니 전화 전에 최신 공고로 확인하세요.</p>
    </div>
  );
}
