import MarketGate from '../../components/MarketGate';

export const metadata = {
  title: '시장 대시보드 (관리자)',
  robots: { index: false, follow: false },
};

export default function Market() {
  // 자료는 모두 비밀번호로 연 금고(vault.json)에만 있다. 페이지에는 틀만 싣는다.
  return (
    <div className="wrap block">
      <header className="page-head">
        <h1>시장 대시보드</h1>
        <p>관리자 전용입니다. 지역별 공매 물건과 실거래·공시지가·대출 지표를 한 화면에서 봅니다.</p>
      </header>
      <MarketGate />
    </div>
  );
}
