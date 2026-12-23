/**
 * One 24×24 stroke icon per component kind. Drawn with `currentColor` so the
 * same icon works in the palette (HTML) and on the canvas (SVG).
 */
import type { ArchComponentKind } from '../../types/viz.ts'

export function KindGlyph({ kind }: { kind: ArchComponentKind }) {
  switch (kind) {
    case 'client': // laptop
      return <><rect x="4" y="5" width="16" height="11" rx="1.5" /><path d="M2 19h20" /><path d="M10 13h4" /></>
    case 'dns': // signpost / address book
      return <><path d="M12 3v18" /><path d="M5 6h11l3 2.5L16 11H5z" /><path d="M19 13H8l-3 2.5L8 18h11z" /></>
    case 'cdn': // globe with edge points
      return <><circle cx="12" cy="12" r="8" /><path d="M4 12h16" /><path d="M12 4c2.5 2.5 2.5 13.5 0 16M12 4c-2.5 2.5-2.5 13.5 0 16" /><circle cx="19" cy="6" r="1.6" fill="currentColor" /><circle cx="5" cy="18" r="1.6" fill="currentColor" /></>
    case 'load-balancer': // one in, fan out to three
      return <><circle cx="5" cy="12" r="2" /><path d="M7 12h4" /><path d="M11 12l7-6M11 12h7M11 12l7 6" /><circle cx="19.5" cy="6" r="1.5" /><circle cx="19.5" cy="12" r="1.5" /><circle cx="19.5" cy="18" r="1.5" /></>
    case 'api-gateway': // gate / arch with route arrows
      return <><path d="M4 20V9l8-5 8 5v11" /><path d="M9 20v-6h6v6" /><path d="M12 8v3" /></>
    case 'reverse-proxy': // shield with arrows
      return <><path d="M12 3l7 3v5c0 4.5-3 8-7 10-4-2-7-5.5-7-10V6z" /><path d="M8.5 12h7M13 9.5l2.5 2.5-2.5 2.5" /></>
    case 'go-service': // server with go-ish brackets
      return <><rect x="4" y="4" width="16" height="7" rx="1.5" /><rect x="4" y="13" width="16" height="7" rx="1.5" /><circle cx="8" cy="7.5" r="1" fill="currentColor" /><circle cx="8" cy="16.5" r="1" fill="currentColor" /><path d="M12 7.5h5M12 16.5h5" /></>
    case 'microservice': // hexagon
      return <><path d="M12 3l7.5 4.3v8.4L12 20l-7.5-4.3V7.3z" /><path d="M12 8l3.5 2v4L12 16l-3.5-2v-4z" /></>
    case 'worker': // gear
      return <><circle cx="12" cy="12" r="3" /><path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M5.6 18.4l2.1-2.1M16.3 7.7l2.1-2.1" /></>
    case 'postgres': // cylinder
      return <><ellipse cx="12" cy="6" rx="7" ry="2.5" /><path d="M5 6v12c0 1.4 3.1 2.5 7 2.5s7-1.1 7-2.5V6" /><path d="M5 12c0 1.4 3.1 2.5 7 2.5s7-1.1 7-2.5" /></>
    case 'redis': // lightning in a stack
      return <><path d="M4 8l8-4 8 4-8 4z" /><path d="M4 12l8 4 8-4" /><path d="M4 16l8 4 8-4" /></>
    case 'search': // magnifier
      return <><circle cx="10.5" cy="10.5" r="6" /><path d="M15 15l5.5 5.5" /><path d="M8 10.5h5" /></>
    case 'object-storage': // bucket
      return <><path d="M4 6h16l-2 14H6z" /><ellipse cx="12" cy="6" rx="8" ry="2" /><path d="M7 11h10" /></>
    case 'kafka': // log: segments in a row
      return <><rect x="2.5" y="8" width="19" height="8" rx="1.5" /><path d="M7 8v8M11.5 8v8M16 8v8" /><path d="M19 4l2 2-2 2" /></>
    case 'rabbitmq': // queue with envelope
      return <><path d="M3 9h12v9H3z" /><path d="M3 9l6 5 6-5" /><path d="M17 11h4M17 14h4M17 17h4" /></>
    case 'monitoring': // chart line
      return <><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M6 16l4-5 3 3 5-6" /></>
    case 'external-api': // plug / link out
      return <><path d="M14 4h6v6" /><path d="M20 4l-9 9" /><path d="M18 14v5a1 1 0 01-1 1H5a1 1 0 01-1-1V7a1 1 0 011-1h5" /></>
  }
}

export function KindIcon({ kind, size = 20, className }: { kind: ArchComponentKind; size?: number; className?: string }) {
  return (
    <svg aria-hidden width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" className={className}>
      <KindGlyph kind={kind} />
    </svg>
  )
}
