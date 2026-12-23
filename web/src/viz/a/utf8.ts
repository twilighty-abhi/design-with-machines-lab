/** UTF-8 helpers matching Go's encoding (unicode/utf8) and fmt's %q for bytes. */

export interface RuneInfo {
  cp: number
  /** Byte offset of the first byte (what `for i, r := range s` yields as i). */
  offset: number
  bytes: number[]
  text: string
}

export function encodeRune(cp: number): number[] {
  if (cp < 0x80) return [cp]
  if (cp < 0x800) return [0xc0 | (cp >> 6), 0x80 | (cp & 0x3f)]
  if (cp < 0x10000) return [0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f)]
  return [0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 0x3f), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f)]
}

/** Split a JS string into runes (code points); lone surrogates become U+FFFD like Go's conversion. */
export function runes(s: string): RuneInfo[] {
  const out: RuneInfo[] = []
  let off = 0
  for (const ch of s) {
    let cp = ch.codePointAt(0)!
    if (cp >= 0xd800 && cp <= 0xdfff) cp = 0xfffd
    const bytes = encodeRune(cp)
    out.push({ cp, offset: off, bytes, text: String.fromCodePoint(cp) })
    off += bytes.length
  }
  return out
}

export const uplus = (cp: number) => 'U+' + cp.toString(16).toUpperCase().padStart(4, '0')
export const hex2 = (b: number) => b.toString(16).toUpperCase().padStart(2, '0')

/** fmt.Sprintf("%q", byte(b)) — Go quotes the byte as the rune U+00XX. */
export function quoteByte(b: number): string {
  const esc: Record<number, string> = { 7: '\\a', 8: '\\b', 9: '\\t', 10: '\\n', 11: '\\v', 12: '\\f', 13: '\\r', 39: "\\'", 92: '\\\\' }
  if (esc[b]) return `'${esc[b]}'`
  if (b < 0x20 || b === 0x7f) return `'\\x${b.toString(16).padStart(2, '0')}'`
  if ((b >= 0x80 && b <= 0xa0) || b === 0xad) return `'\\u00${b.toString(16).padStart(2, '0')}'`
  return `'${String.fromCharCode(b)}'`
}
