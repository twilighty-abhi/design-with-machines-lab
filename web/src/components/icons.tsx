/** Small stroke icon set (24px grid, currentColor). Icons are decorative: pair each with a text label. */
import type { ReactNode } from 'react'

const paths = {
  home: <><path d="M4 11.5 12 5l8 6.5" /><path d="M6 10.5V19h12v-8.5" /><path d="M10 19v-5h4v5" /></>,
  map: <><path d="M9 5 4 7v12l5-2 6 2 5-2V5l-5 2-6-2Z" /><path d="M9 5v12M15 7v12" /></>,
  review: <><path d="M20 12a8 8 0 1 1-2.6-5.9" /><path d="M20 4v5h-5" /></>,
  build: <><rect x="4" y="4" width="7" height="7" rx="1.5" /><rect x="13" y="4" width="7" height="7" rx="1.5" /><rect x="4" y="13" width="7" height="7" rx="1.5" /><path d="M16.5 14v5M14 16.5h5" /></>,
  pencil: <><path d="m5 19 1-4L16.5 4.5a1.8 1.8 0 0 1 2.6 0l.4.4a1.8 1.8 0 0 1 0 2.6L9 18l-4 1Z" /><path d="m14.5 6.5 3 3" /></>,
  flask: <><path d="M10 4h4M10.5 4v5.5L5.6 18a1.4 1.4 0 0 0 1.2 2h10.4a1.4 1.4 0 0 0 1.2-2l-4.9-8.5V4" /><path d="M8 15h8" /></>,
  play: <><path d="M8 5.5v13l10-6.5-10-6.5Z" /></>,
  eye: <><path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.500 12 18.500 2.5 12 2.5 12Z" /><circle cx="12" cy="12" r="2.8" /></>,
  book: <><path d="M5 5.5A1.5 1.5 0 0 1 6.5 4H19v13H6.500A1.500 1.500 0 0 0 5 18.500v-13Z" /><path d="M5 18.500A1.500 1.500 0 0 0 6.500 20H19" /><path d="M9 8h6" /></>,
  list: <><path d="M9 6.500h11M9 12h11M9 17.500h11" /><path d="M4.500 6.500h.01M4.500 12h.01M4.500 17.500h.01" /></>,
  gear: <><circle cx="12" cy="12" r="3" /><path d="M12 3v2.500M12 18.500V21M3 12h2.500M18.500 12H21M5.600 5.600l1.800 1.800M16.600 16.600l1.800 1.800M5.600 18.400l1.800-1.800M16.600 7.400l1.800-1.800" /></>,
  search: <><circle cx="11" cy="11" r="6" /><path d="m20 20-4.500-4.500" /></>,
  menu: <><path d="M4 7h16M4 12h16M4 17h16" /></>,
  close: <><path d="M6 6l12 12M18 6 6 18" /></>,
  sun: <><circle cx="12" cy="12" r="4" /><path d="M12 2.500v2M12 19.500v2M2.500 12h2M19.500 12h2M5.300 5.300l1.400 1.400M17.300 17.300l1.400 1.400M5.300 18.700l1.400-1.400M17.300 6.700l1.400-1.400" /></>,
  moon: <><path d="M20 14.500A8 8 0 0 1 9.500 4a8 8 0 1 0 10.500 10.500Z" /></>,
  focus: <><path d="M4 9V5.500A1.500 1.500 0 0 1 5.500 4H9M15 4h3.500A1.500 1.500 0 0 1 20 5.500V9M20 15v3.500a1.500 1.500 0 0 1-1.500 1.500H15M9 20H5.500A1.500 1.500 0 0 1 4 18.500V15" /></>,
  flame: <><path d="M12 3.500c.5 3-3.500 4.500-3.500 9a3.500 3.500 0 0 0 1.200 2.600C9.500 13 11 12.500 11.500 11c2 1.500 2.500 3.500 1.800 5.300A4 4 0 0 0 16 12.500c0-3.500-3-5-4-9Z" /><path d="M7 14.500a5 5 0 0 0 10 0" /></>,
  bolt: <><path d="M13 3 5 13.500h6L10 21l9-11h-6.500L13 3Z" /></>,
  arrowRight: <><path d="M5 12h14M13 6l6 6-6 6" /></>,
  arrowLeft: <><path d="M19 12H5M11 6l-6 6 6 6" /></>,
  check: <><path d="m5 12.500 4.500 4.500L19 7.500" /></>,
  x: <><path d="M7 7l10 10M17 7 7 17" /></>,
  copy: <><rect x="8" y="8" width="11" height="11" rx="2" /><path d="M16 8V6.500A1.500 1.500 0 0 0 14.500 5h-8A1.500 1.500 0 0 0 5 6.500v8A1.500 1.500 0 0 0 6.500 16H8" /></>,
  wrap: <><path d="M4 6h16M4 12h13a3 3 0 0 1 0 6h-4" /><path d="m15 15.500-2.500 2.500 2.500 2.500M4 18h4" /></>,
  bulb: <><path d="M9 17.500h6M10 20.500h4" /><path d="M12 3.500a6 6 0 0 0-3.500 10.900c.600.500 1 1.200 1 2v1.100h5v-1.100c0-.800.400-1.500 1-2A6 6 0 0 0 12 3.500Z" /></>,
  warn: <><path d="M12 4.500 3 19.500h18l-9-15Z" /><path d="M12 10.500v4M12 17h.01" /></>,
  info: <><circle cx="12" cy="12" r="8.500" /><path d="M12 11v5M12 8h.01" /></>,
  keyboard: <><rect x="3" y="6.500" width="18" height="11" rx="2" /><path d="M7 10.500h.01M11 10.500h.01M15 10.500h.01M8 14h8" /></>,
  text: <><path d="M4 18 8.500 6h1L14 18M5.500 14.500h7" /><path d="M16 18l2.500-6.500h.5L21.500 18M16.800 16h3.900" /></>,
  /** Stories: an isometric block with a play mark (animated system design stories). */
  stories: <><path d="M12 3.500 4.500 7.750v8.500L12 20.500l7.500-4.250v-8.500L12 3.500Z" /><path d="M4.500 7.750 12 12l7.500-4.250M12 12v8.500" /><path d="m14.600 13.600 2.400 1.300-2.400 1.400v-2.700Z" /></>,
  pause: <><path d="M9 6v12M15 6v12" /></>,
  // GitHub mark, stroke version adapted from Lucide (ISC licence, see THIRD_PARTY_NOTICES.md)
  github: <><path d="M15 22v-4a4.8 4.8 0 0 0-1-3.5c3 0 6-2 6-5.5.08-1.25-.27-2.48-1-3.5.28-1.15.28-2.35 0-3.5 0 0-1 0-3 1.5-2.64-.5-5.36-.5-8 0C6 2 5 2 5 2c-.3 1.15-.3 2.35 0 3.5A5.4 5.4 0 0 0 4 9c0 3.5 3 5.5 6 5.5-.39.49-.68 1.05-.85 1.65-.17.6-.22 1.23-.15 1.85v4" /><path d="M9 18c-4.51 2-5-2-7-2" /></>,
  target: <><circle cx="12" cy="12" r="8" /><circle cx="12" cy="12" r="4" /><circle cx="12" cy="12" r="0.8" /></>,
  blueprint: <><rect x="3.5" y="4.5" width="17" height="15" rx="2" /><path d="M3.5 9.5h17M9 9.5v10M13 13h4M13 16h3" /></>,
  sheet: <><path d="M7 3.5h7l4 4V20a.5.5 0 0 1-.5.5h-10.5a.5.5 0 0 1-.5-.5V4a.5.5 0 0 1 .5-.5Z" /><path d="M14 3.5V8h4M9 12h6M9 15h6M9 18h4" /></>,
  brain: <><path d="M9.5 4.5a3 3 0 0 0-3 3 3 3 0 0 0-2 5.200 3 3 0 0 0 2 4.800 3 3 0 0 0 5.500 1.500V6a2.500 2.500 0 0 0-2.500-1.500Z" /><path d="M14.500 4.500a3 3 0 0 1 3 3 3 3 0 0 1 2 5.200 3 3 0 0 1-2 4.800 3 3 0 0 1-5.500 1.500" /></>,
  layers: <><path d="M12 4 3 9l9 5 9-5-9-5Z" /><path d="m3 14 9 5 9-5" /></>,
} satisfies Record<string, ReactNode>

export type IconName = keyof typeof paths

export function Icon({ name, size = 18, className = '' }: { name: IconName; size?: number; className?: string }) {
  return (
    <svg aria-hidden viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" className={'shrink-0 ' + className}>
      {paths[name]}
    </svg>
  )
}
