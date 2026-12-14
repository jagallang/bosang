/**
 * 글자 깨짐 되돌리기: UTF-8 바이트를 CP949로 잘못 읽은 글자("寃쎌긽遺곷룄" → "경상북도").
 * 금융위 공매자산 API 응답 일부가 이렇게 온다(2026-12-13 실측).
 * 글자를 CP949 바이트로 되돌린 뒤 UTF-8로 다시 읽는다.
 * 바이트가 이미 사라진 글자(U+FFFD)가 섞이면 되돌릴 수 없다.
 */
const REPLACEMENT = '�';
const SUSPECT = /[一-鿿�]/; // 한자나 U+FFFD가 섞이면 깨졌을 수 있다

let table = null;
/**
 * 글자 → CP949 두 바이트 표.
 * Node의 euc-kr 해독기는 확장 한글(첫 바이트 0x81~0xC6 영역)을 읽지 못한다(실측).
 * 그 부분은 규칙으로 채운다: KS X 1001에 없는 한글 8,822자를
 * 유니코드 순서대로 확장 영역 자리에 차례로 놓은 것이 CP949다.
 */
function cp949Table() {
  if (table) return table;
  table = new Map();
  const dec = new TextDecoder('euc-kr');
  for (let a = 0xa1; a <= 0xfe; a++) {
    for (let b = 0xa1; b <= 0xfe; b++) {
      const ch = dec.decode(new Uint8Array([a, b]));
      if (ch.length === 1 && ch !== REPLACEMENT && !table.has(ch)) table.set(ch, [a, b]);
    }
  }
  const slots = [];
  for (let a = 0x81; a <= 0xc6; a++) {
    const last = a <= 0xa0 ? 0xfe : 0xa0;
    for (let b = 0x41; b <= last; b++) {
      if ((b > 0x5a && b < 0x61) || (b > 0x7a && b < 0x81)) continue;
      slots.push([a, b]);
    }
  }
  let i = 0;
  for (let c = 0xac00; c <= 0xd7a3; c++) {
    const ch = String.fromCharCode(c);
    if (!table.has(ch)) table.set(ch, slots[i++]);
  }
  return table;
}

/** 깨졌을 수 있는 글자인지 */
export const looksBroken = (s) => typeof s === 'string' && SUSPECT.test(s);

function decodeBack(s) {
  const t = cp949Table();
  const bytes = [];
  for (const ch of s) {
    const c = ch.codePointAt(0);
    if (c < 0x80) { bytes.push(c); continue; }
    const pair = t.get(ch);
    if (!pair) return null;
    bytes.push(...pair);
  }
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(new Uint8Array(bytes));
  } catch { return null; }
}

/**
 * 되돌릴 수 있으면 바른 글자, 못 되돌리면 null. 멀쩡한 글자는 그대로.
 * 한자가 섞였지만 되돌릴 수 없고 U+FFFD도 없으면 원래 글자로 본다("미준공건축물 有").
 */
export function repairMojibake(s) {
  if (!looksBroken(s)) return s;
  if (s.includes(REPLACEMENT)) return null;
  const fixed = decodeBack(s);
  return fixed == null ? s : fixed;
}

/** 고칠 수 있으면 고치고, 못 고치면 빈 글자 */
export const cleanText = (s) => { const r = repairMojibake(s ?? ''); return r == null ? '' : r; };

/** 물건 하나의 글자 칸을 정리한 사본 (금고에 넣기 전에) */
export const AUCTION_TEXT_KEYS = ['sido', 'sigungu', 'address', 'name', 'landUse', 'status', 'org'];
export function cleanItemText(it, keys = AUCTION_TEXT_KEYS) {
  const y = { ...it };
  for (const k of keys) if (typeof it[k] === 'string') y[k] = cleanText(it[k]);
  if (it.contact) y.contact = Object.fromEntries(Object.entries(it.contact).map(([k, v]) => [k, typeof v === 'string' ? cleanText(v) : v]));
  return y;
}
