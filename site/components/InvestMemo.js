/** 투자 메모(LK) 한 줄. 보상투자 화면에서만 쓴다 — 공개 보상정보(/info/)에는 넣지 않는다(카드 #18) */
export default function InvestMemo({ project, withName = false }) {
  const m = project?.memo;
  if (!m) return null;
  return (
    <div className="iv-memo">
      <b>투자 메모{m.by ? `(${m.by})` : ''}</b> {withName && <>{project.name}: </>}{m.text} <small>{m.checked} 확인</small>
    </div>
  );
}
