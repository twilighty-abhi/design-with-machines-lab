/** Small authoring helpers for the l6d lesson files (modules 25–30). Pure functions, no UI. */

/** Joins markdown paragraphs/blocks with a blank line. */
export const md = (...parts: string[]): string => parts.join('\n\n')

/** A static (non-runnable) fenced code block for use inside Md. */
export const fence = (code: string, lang = 'go'): string =>
  '```' + lang + '\n' + code.replace(/^\n+/, '').replace(/\s+$/, '') + '\n```'
