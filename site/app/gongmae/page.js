import GongmaeGate from '../../components/GongmaeGate';
import { allProjects, ontology } from '../../lib/infoData';

export const metadata = {
  title: '보상공매 (관리자)',
  robots: { index: false, follow: false },
};

export default function Gongmae() {
  // 사업지구는 공개된 보상정보라 함께 싣는다. 공매 물건과 통계는 비밀번호로 연 금고(vault.json)에만 있다.
  const projects = allProjects().map((p) => ({
    id: p.id, name: p.name, sample: !!p.sample, region: p.region || null,
    publicViewDate: p.publicViewDate || null,
    notices: (p.notices || []).map((n) => ({ date: n.date, stage: n.stage, title: n.title, period: n.period || null })),
    parcels: (p.parcels || []).map((x) => ({ pnu: x.pnu || '', address: x.address || '' })),
  }));
  const stages = ontology.stages.map((s) => ({ id: s.id, order: s.order, name: s.name }));
  return (
    <div className="wrap block">
      <header className="page-head">
        <h1>보상공매</h1>
        <p>관리자 전용입니다. 온비드·금융위원회 공매 물건을 보상 사업지구와 맞춰 보고, 공매 낙찰 통계와 절차를 함께 봅니다.</p>
      </header>
      <GongmaeGate projects={projects} ontology={{ stages }} />
    </div>
  );
}
