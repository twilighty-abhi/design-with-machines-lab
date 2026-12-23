/** Authoring helpers for Level 7 modules 8–14 (chunk l7b). Pure functions, no UI. */

/** Joins markdown paragraphs/blocks with a blank line. */
export const md = (...parts: string[]): string => parts.join('\n\n')

/** A static (non-runnable) fenced code block for use inside Md. */
export const fence = (code: string, lang = 'go'): string =>
  '```' + lang + '\n' + code.replace(/^\n+/, '').replace(/\s+$/, '') + '\n```'

/** Bullet list from items. */
export const list = (...items: string[]): string => items.map((i) => '- ' + i).join('\n')

/**
 * Tag for Go source: backslashes are kept verbatim (String.raw), so "\n" in Go
 * strings needs no extra escaping. Go code written with it must not contain
 * backticks or "${".
 */
export const go = (s: TemplateStringsArray, ...v: unknown[]): string => String.raw(s, ...v).replace(/^\n/, '')
