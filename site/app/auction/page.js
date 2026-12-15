import MovedTo from '../../components/MovedTo';

export const metadata = {
  title: '보상경매 (관리자)',
  robots: { index: false, follow: false },
};

// 보상경매·보상공매·시장은 보상투자(/invest/) 한 화면의 탭으로 합쳤다. 이 주소는 그쪽으로 넘긴다
export default function Moved() {
  return (
    <div className="wrap block">
      <MovedTo tab="auction" name="보상경매" />
    </div>
  );
}
