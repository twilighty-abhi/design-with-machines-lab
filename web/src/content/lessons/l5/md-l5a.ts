/** Authoring helpers for Level 5 lessons, modules 1–10 (pure functions, no UI). */

/** Joins markdown paragraphs/blocks with a blank line. */
export const md = (...parts: string[]): string => parts.join('\n\n')

/** A static (non-runnable) fenced code block for use inside Md. */
export const fence = (code: string, lang = 'go'): string =>
  '```' + lang + '\n' + code.replace(/^\n+/, '').replace(/\s+$/, '') + '\n```'

/**
 * Tagged template for Go source: raw (backslashes are kept as written, so "\n"
 * stays a Go escape) and the acute accent ´ stands for a backtick, so struct
 * tags read as ´json:"id"´. Leading newlines are trimmed.
 */
export const go = (s: TemplateStringsArray, ...v: unknown[]): string =>
  String.raw({ raw: s.raw }, ...v).replace(/´/g, '`').replace(/^\n+/, '')
