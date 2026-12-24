import Link from 'next/link';
import { notFound } from 'next/navigation';
import { allProjects, ontology, buildDate, eumGosiOf } from '../../../lib/infoData';
import { untilText, currentStage, openDeadlines, timeline, stageMap, articleUrl, recognitionOf, RECOGNITION_CONFIDENCE } from '../../../lib/infoModel.mjs';
import { permitStatus, PERMIT_TEXT } from '../../../lib/landAnalysis.mjs';
import { projectLinks } from '../../../lib/projectLinks.mjs';
import { SITE } from '../../../lib/site';

export const dynamicParams = false;

export function generateStaticParams() {
  return allProjects().map((p) => ({ id: p.id }));
}

const find = (id) => allProjects().find((p) => p.id === id);

export async function generateMetadata({ params }) {
  const { id } = await params;
  const p = find(id);
  return p ? { title: `${p.name} 보상 진행현황`, description: `${p.name}의 보상 단계, 고시, 열람 기한.` } : {};
}


export default async function ProjectPage({ params }) {
  const { id } = await params;
  const p = find(id);
  if (!p) notFound();
  const today = buildDate();
  const stage = currentStage(p, ontology);
  const deadlines = openDeadlines(p, today);
  const smap = stageMap(ontology);
  const rec = recognitionOf(p, ontology);
  const ps = permitStatus(p, today);
  const gosi = eumGosiOf(p.id);
  const links = projectLinks(p, gosi?.items);
  const meta = [`${p.region?.sido || ''} ${p.region?.sigungu || ''}`.trim(), p.type, p.operator,
    p.areaM2 ? `${(p.areaM2 / 10000).toLocaleString('ko-KR', { maximumFractionDigits: 1 })}ha` : ''].filter(Boolean);

  return (
    <div className="wrap block narrow">
      <p className="crumb"><Link href="/info/">전국 보상정보</Link></p>
      <header className="page-head">
        <h1>{p.name}</h1>
        <p>{meta.join(' · ')}</p>
        <p className="head-links"><Link href={`/info/map/?id=${p.id}`}>지도에서 보기</Link></p>
      </header>

      {p.sample && (
        <aside className="callout"><h3>예시 데이터</h3><p>화면 구성을 보여 주기 위한 가상의 사업입니다.</p></aside>
      )}

      {deadlines.map((d) => (
        <aside key={d.date + d.title} className="deadline">
          <span className="dday big">{d.period.to.slice(5).replace('-', '.')}</span>
          <div>
            <strong>{d.title} · {untilText(d.period.to)}</strong>
            <p>{smap.get(d.stage)?.desc}</p>
          </div>
        </aside>
      ))}

      {(p.dongs || p.outlook) && (
        <section className="outlook">
          {p.dongs && <p><strong>위치</strong> {p.dongs}</p>}
          {p.candidate && <p><strong>후보지 발표</strong> {p.candidate.date} · {p.candidate.url ? <a href={p.candidate.url} target="_blank" rel="noopener">{p.candidate.title}</a> : p.candidate.title}. 아직 지구 지정 전이라 보상 절차는 시작되지 않았습니다.</p>}
          {p.outlook?.text && <p><strong>보상 전망</strong> {p.outlook.text}</p>}
          {p.outlook?.steps?.length > 0 && (
            <ul className="plan-list">
              {p.outlook.steps.map((x) => <li key={x.month + x.label}><span className="num">{x.month}</span> {x.label}</li>)}
            </ul>
          )}
          {p.outlook && <p className="note">예정 일정은 보도·계획 기준이며 바뀔 수 있습니다.</p>}
        </section>
      )}

      <section className="recog">
        <h2 className="h2">사업인정 기준일</h2>
        {rec.kind === 'candidate' ? (
          <p>아직 지구 지정 전입니다. 지금 사는 땅은 <strong>사업인정 전</strong> 취득이 됩니다. 지정 고시일보다 2년 이상 앞서 취득해야 양도세 감면(조특법 제77조) 요건을 채웁니다.</p>
        ) : (
          <dl className="recog-dl">
            <dt>사업인정고시일</dt>
            <dd>
              {rec.label ? (rec.url ? <a href={rec.url} target="_blank" rel="noopener">{rec.label}</a> : rec.label) : '미확인'}
              {rec.notice && <> · {rec.notice}</>}
              <span className={`rec-badge rec-${rec.confidence}`}>{RECOGNITION_CONFIDENCE[rec.confidence]}</span>
            </dd>
            {rec.basis && <><dt>근거</dt><dd>{rec.basis}</dd></>}
            {rec.hearing && <><dt>주민 의견청취 공고</dt><dd>{rec.hearing} — 공공주택지구는 보상액 산정 기준이 이 날로 당겨질 수 있습니다(공공주택특별법 제27조제5항).</dd></>}
            {rec.note && <><dt>참고</dt><dd>{rec.note}</dd></>}
          </dl>
        )}
        <p className="note">이 날보다 먼저 산 땅은 &lsquo;사업인정 전&rsquo;, 이후에 산 땅은 &lsquo;사업인정 후&rsquo; 취득입니다. 사업인정 후 취득이면 보상 기준 공시지가가 고정되고, 양도세 감면(고시일부터 거슬러 2년 이전 취득)과 이주·대토 권리를 대개 받지 못합니다. 이주대책·대토 자격 기준일은 사업마다 다르니 공고문으로 확인하세요.</p>
      </section>

      <section className="recog">
        <h2 className="h2">토지거래허가구역</h2>
        <dl className="recog-dl">
          <dt>{today} 기준</dt>
          <dd>{PERMIT_TEXT[ps.state]}{ps.zone?.confidence && ps.zone.confidence !== 'unknown' && <span className={`rec-badge rec-${ps.zone.confidence}`}>{RECOGNITION_CONFIDENCE[ps.zone.confidence]}</span>}</dd>
          {ps.zone?.name && <><dt>구역</dt><dd>{ps.zone.url ? <a href={ps.zone.url} target="_blank" rel="noopener">{ps.zone.name}</a> : ps.zone.name}{ps.zone.notice && <> · {ps.zone.notice}</>}</dd></>}
          {(ps.zone?.from || ps.zone?.to) && <><dt>기간</dt><dd>{ps.zone.from || '시작일 미확인'} ~ {ps.zone.to || '끝 미확인'}</dd></>}
          {ps.zone?.note && <><dt>참고</dt><dd>{ps.zone.note}</dd></>}
        </dl>
        <p className="note">허가구역 안 땅은 일반 매매에 시·군·구청장 허가가 필요합니다. 법원 경매는 허가 규정이 적용되지 않습니다(부동산거래신고법 제14조제2항). 공매는 종류별로 공고문을 확인하세요. 필지가 구역 안인지는 토지이음에서 확인합니다.</p>
      </section>

      <section className="recog">
        <h2 className="h2">고시·자료 모아보기</h2>
        {links.map((g) => (
          <div key={g.id} className="link-group">
            <h3>{g.title}</h3>
            <ul className="plan-links">
              {g.links.map((l) => (
                <li key={l.url || l.label}>
                  {l.form ? (
                    <form method="post" action={l.form.action} acceptCharset={l.form.charset} target="_blank" className="eum-search">
                      {Object.entries(l.form.fields).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
                      <button type="submit" className="btn btn-line sm">{l.label}</button>
                      {l.note && <small className="note">{l.note}</small>}
                    </form>
                  ) : (
                    <>{l.date && <span className="num">{l.date} </span>}<a href={l.url} target="_blank" rel="noopener">{l.label}</a></>
                  )}
                </li>
              ))}
            </ul>
          </div>
        ))}
        <p className="note">출처: 토지이음(국토교통부), 국가법령정보센터.{gosi?.items.length > 0 && <> 토지이음 고시 목록은 {gosi.fetched}에 검색어 &lsquo;{gosi.query}&rsquo;로 받은 것이며, 빠졌거나 다른 지구 고시가 섞였을 수 있습니다.</>} 필지 하나의 용도지역·행위제한은 토지이음 토지이용계획 열람에서 주소로 찾습니다. <Link href="/info/analysis/">토지 분석 절차</Link>에서 단계별로 무엇을 보는지 설명합니다.</p>
      </section>

      <h2 className="h2">보상 단계</h2>
      <ol className="stepper">
        {ontology.stages.map((s) => {
          const state = !stage ? '' : s.order < stage.order ? 'done' : s.order === stage.order ? 'now' : '';
          return <li key={s.id} className={state}><span>{s.order}</span>{s.name}</li>;
        })}
      </ol>

      {stage && (
        <section className="stage-now">
          <h3>지금: {stage.name}</h3>
          <p>{stage.desc}</p>
          <p className="laws">
            근거 {ontology.law.short}{' '}
            {stage.articles.map((a, i) => (
              <span key={a}>{i > 0 && ', '}<a href={articleUrl(ontology.law, a)} target="_blank" rel="noopener">제{a}조</a></span>
            ))}
          </p>
          <p className="terms">{stage.terms.map((t) => <Link key={t} href={`/info/terms/#${stage.id}`}>{t}</Link>)}</p>
        </section>
      )}

      <h2 className="h2">고시·공고</h2>
      <table className="table">
        <thead><tr><th scope="col">날짜</th><th scope="col">단계</th><th scope="col">내용</th></tr></thead>
        <tbody>
          {timeline(p).map((n) => (
            <tr key={n.date + n.title}>
              <th scope="row" className="num">{n.date}</th>
              <td>{smap.get(n.stage)?.name}</td>
              <td>
                {n.url ? <a href={n.url} target="_blank" rel="noopener">{n.title}</a> : n.title}
                {n.period && <small className="period"> 기간 {n.period.from} ~ {n.period.to}</small>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {p.parcels?.length > 0 && <p className="note">편입 필지 {p.parcels.length}개가 등록되어 있습니다.</p>}
      <p className="note">기준일 {today}. 기한과 내용은 사업시행자 공고 원문으로 확인하세요.</p>

      <div className="cta-row">
        <Link href="/info/" className="btn btn-line">다른 지구 보기</Link>
        <a href={SITE.appPath} className="btn btn-ink">보상 절차 공부하기</a>
      </div>
    </div>
  );
}
