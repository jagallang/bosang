import InvestGate from '../../components/InvestGate';
import { allProjects, ontology } from '../../lib/infoData';

export const metadata = {
  title: '보상투자 (관리자)',
  robots: { index: false, follow: false },
};

export default function Invest() {
  // 사업지구는 이미 공개된 보상정보라 함께 실어도 된다. 경매·공매 물건과 시장 자료는 비밀번호로 연 금고에만 있다.
  const projects = allProjects().map((p) => ({
    id: p.id, name: p.name, sample: !!p.sample, region: p.region || null,
    publicViewDate: p.publicViewDate || null,
    candidate: p.candidate ? { date: p.candidate.date } : null,
    recognition: p.recognition || null,
    permitZone: p.permitZone || null,
    outlook: p.outlook || null,
    notices: (p.notices || []).map((n) => ({ date: n.date, stage: n.stage, title: n.title, period: n.period || null })),
    parcels: (p.parcels || []).map((x) => ({ pnu: x.pnu || '', address: x.address || '' })),
  }));
  const stages = ontology.stages.map((s) => ({ id: s.id, order: s.order, name: s.name }));
  return (
    <div className="wrap block">
      <header className="page-head">
        <h1>보상투자</h1>
        <p>관리자 전용입니다. 보상경매·보상공매 물건을 사업지구와 맞춰 보고, 시장 지표를 한곳에서 봅니다.</p>
      </header>
      <InvestGate projects={projects} ontology={{ stages }} />
    </div>
  );
}
