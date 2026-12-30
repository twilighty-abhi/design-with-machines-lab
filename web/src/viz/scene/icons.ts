/**
 * Small stroke glyphs (24-unit grid) used inside scene tags, badges and painted on the top
 * faces of entities. Plain SVG markup strings: the scene engine writes SVG imperatively.
 */
import type { SceneIcon } from '../../types/story.ts'

const c = (cx: number, cy: number, r: number) => `<circle cx="${cx}" cy="${cy}" r="${r}"/>`
const p = (d: string) => `<path d="${d}"/>`
const r = (x: number, y: number, w: number, h: number, rx = 0) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${rx}"/>`

export const sceneIcons: Record<SceneIcon, string> = {
  alert: p('M12 4 3 20h18L12 4Z') + p('M12 10v4M12 17h.01'),
  check: p('m5 12.5 4.5 4.5L19 7.5'),
  clock: c(12, 12, 8) + p('M12 8v4l3 2'),
  hourglass: p('M7 4h10M7 20h10M8 4v2l4 6-4 6v2M16 4v2l-4 6 4 6v2'),
  layers: p('M12 4 3 9l9 5 9-5-9-5Z') + p('m3 14 9 5 9-5'),
  lock: r(5.5, 11, 13, 9, 2) + p('M8.5 11V8a3.5 3.5 0 0 1 7 0v3'),
  unlock: r(5.5, 11, 13, 9, 2) + p('M8.5 11V8a3.5 3.5 0 0 1 6.8-1.2'),
  replay: p('M4 12a8 8 0 1 0 2.4-5.7') + p('M4 4v4h4'),
  globe: c(12, 12, 8) + p('M4 12h16M12 4c3.2 3 3.2 13 0 16M12 4c-3.2 3-3.2 13 0 16'),
  timer: c(12, 13, 7) + p('M12 13V9.5M10 3h4'),
  list: p('M9 7h11M9 12h11M9 17h11M4.5 7h.01M4.5 12h.01M4.5 17h.01'),
  hash: p('M5 9h14M5 15h14M10 4 8 20M16 4l-2 16'),
  activity: p('M3 12h4l3-7 4 14 3-7h4'),
  key: c(8, 15, 4) + p('m11 12 8-8M16 7l2 2M13.5 9.5l2 2'),
  network: c(12, 5, 2.2) + c(5, 19, 2.2) + c(19, 19, 2.2) + p('M12 7.2V12m0 0-5.5 5.2M12 12l5.5 5.2'),
  database: `<ellipse cx="12" cy="6" rx="7" ry="2.8"/>` + p('M5 6v12c0 1.6 3.1 2.8 7 2.8s7-1.2 7-2.8V6M5 12c0 1.6 3.1 2.8 7 2.8s7-1.2 7-2.8'),
  id: r(3, 6, 18, 12, 2) + c(9, 12, 2.2) + p('M14 10h4M14 14h3'),
  gauge: p('M4 16a8 8 0 1 1 16 0') + p('m12 16 4-5'),
  file: p('M7 3h7l4 4v14H7V3Z') + p('M14 3v4h4'),
  users: c(9, 8, 3) + p('M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6') + p('M16 5a3 3 0 0 1 0 6M18 14c2 1 3 3 3 6'),
  user: c(12, 8, 3.5) + p('M5 20c0-3.9 3.1-7 7-7s7 3.1 7 7'),
  shield: p('M12 3 5 6v6c0 4.5 3 7.5 7 9 4-1.5 7-4.5 7-9V6l-7-3Z'),
  server: r(4, 4, 16, 7, 1.5) + r(4, 13, 16, 7, 1.5) + p('M8 7.5h.01M8 16.5h.01'),
  bug: p('M8 10a4 4 0 0 1 8 0v4a4 4 0 0 1-8 0v-4Z') + p('M12 10v8M4 11h4M16 11h4M4 17h4M16 17h4M9 5l1.5 2M15 5l-1.5 2'),
  heart: p('M12 20s-7-4.5-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.5-7 10-7 10Z'),
  trend: p('m3 17 6-6 4 4 8-8') + p('M15 7h6v6'),
  split: p('M4 12h6l8-6M10 12l8 6') + p('M15 5h3.5v3.5M15 19h3.5v-3.5'),
  merge: p('m4 6 6 6-6 6M10 12h10') + p('m17 9 3 3-3 3'),
  search: c(11, 11, 6) + p('m20 20-4.5-4.5'),
  filter: p('M4 5h16l-6 8v6l-4 2v-8L4 5Z'),
  ban: c(12, 12, 8) + p('m6.5 6.5 11 11'),
  flag: p('M6 21V4h11l-2 4 2 4H6'),
  eye: p('M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z') + c(12, 12, 2.8),
  zap: p('M13 3 5 13.5h6L10 21l9-11h-6.5L13 3Z'),
  refresh: p('M20 12a8 8 0 1 1-2.6-5.9') + p('M20 4v5h-5'),
  undo: p('M9 14 4 9l5-5') + p('M4 9h10a6 6 0 0 1 0 12h-3'),
  bot: r(5, 8, 14, 11, 2.5) + p('M12 4v4M9.5 13h.01M14.5 13h.01M10 16h4') + c(12, 3.5, 1),
  go: p('M5 19v-7a7 7 0 0 1 14 0v7H5Z') + c(9.5, 10.5, 1.7) + c(14.5, 10.5, 1.7) + p('M11 14h2'),
  box: p('M12 3 4 7.5v9L12 21l8-4.5v-9L12 3Z') + p('m4 7.5 8 4.5 8-4.5M12 12v9'),
  cloud: p('M7 18h10a4 4 0 0 0 .6-8A6 6 0 0 0 6 9.6 4.2 4.2 0 0 0 7 18Z'),
  mail: r(3, 6, 18, 12, 2) + p('m4 7 8 6 8-6'),
}

/** An icon as a standalone <g> at (x, y), `size` px square. */
export function iconAt(name: SceneIcon | undefined, x: number, y: number, size: number, cls = 'sc-ico'): string {
  if (!name || !sceneIcons[name]) return ''
  const s = size / 24
  return `<g class="${cls}" transform="translate(${x.toFixed(1)} ${y.toFixed(1)}) scale(${s.toFixed(3)})">${sceneIcons[name]}</g>`
}
