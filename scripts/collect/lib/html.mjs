// 의존성 없는 표 파서: 공공기관 게시판의 <table> 목록을 행·칸 텍스트와 링크로 바꾼다
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', middot: '·' };
export const decodeHtml = (s) => String(s)
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n))
  .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
  .replace(/&([a-z]+);/gi, (m, n) => ENT[n.toLowerCase()] ?? m);
export const textOf = (html) => decodeHtml(String(html).replace(/<script[\s\S]*?<\/script>/gi, '').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();

/** <tr> 마다 { cells: [텍스트], links: [href] } (머리행 th만 있는 줄은 뺀다) */
export function tableRows(html) {
  const out = [];
  for (const tr of Array.from(String(html).matchAll(/<tr[\s>][\s\S]*?<\/tr>/gi), (m) => m[0])) {
    const cells = [...tr.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map((m) => textOf(m[1]));
    if (!cells.length) continue;
    const links = [...tr.matchAll(/href\s*=\s*["']([^"']+)["']/gi)].map((m) => decodeHtml(m[1]));
    const onclick = [...tr.matchAll(/onclick\s*=\s*["']([^"']+)["']/gi)].map((m) => decodeHtml(m[1]));
    out.push({ cells, links, onclick });
  }
  return out;
}

/** 머리행(th)의 칸 이름 → 위치. 제목·날짜 칸을 이름으로 찾는다 (시·군마다 칸 순서가 달라서) */
export function headerCols(html) {
  for (const tr of Array.from(String(html).matchAll(/<tr[\s>][\s\S]*?<\/tr>/gi), (m) => m[0])) {
    const ths = [...tr.matchAll(/<th[^>]*>([\s\S]*?)<\/th>/gi)].map((m) => textOf(m[1]).replace(/\s/g, ''));
    if (ths.length < 2) continue;
    const find = (re) => { const i = ths.findIndex((t) => re.test(t)); return i < 0 ? null : i; };
    const title = find(/^(제목|공고명|고시명|게시물제목|글제목)$/) ?? find(/제목/);
    const date = find(/^(등록일|작성일|게시일|공고일|고시일|등록일자|작성일자)$/) ?? find(/일자|일$/);
    if (title != null && date != null) return { title, date, cat: find(/^(분류|구분)$/) };
  }
  return null;
}
