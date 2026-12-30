/**
 * Nibble, the lab's mouse engineer (docs/brand.md). Hand-drawn inline SVG in the same flat-colour,
 * dark-ink-outline style as the isometric scene glyphs. Every colour is a CSS variable with a fixed
 * fallback, so the same markup works inline (themeable) and as a standalone file (favicon, og image).
 *
 * Head art is drawn on a 64-unit grid; full-body poses on a 120-unit grid.
 */
import { useId, type JSX } from 'react'

export type MascotPose = 'hello' | 'thinking' | 'fixing' | 'celebrate'

/** Palette. Only the overalls follow the app accent; the rest is the character's own colours. */
const M = {
  ink: 'var(--mascot-ink, #1f2026)',
  fur: 'var(--mascot-fur, #d3cdc3)',
  furShade: 'var(--mascot-fur-shade, #aaa398)',
  muzzle: 'var(--mascot-muzzle, #f1ede6)',
  pink: 'var(--mascot-pink, #f2a5b0)',
  nose: 'var(--mascot-nose, #e2788a)',
  hat: 'var(--mascot-hat, #f4b93a)',
  hatShade: 'var(--mascot-hat-shade, #fbd77e)',
  suit: 'var(--mascot-suit, var(--accent, #0a7691))',
  suitInk: 'var(--mascot-suit-ink, var(--on-accent, #ffffff))',
  belt: 'var(--mascot-belt, #5a4532)',
  metal: 'var(--mascot-metal, #a4aab5)',
  white: '#ffffff',
} as const

const line = { stroke: M.ink, strokeLinejoin: 'round', strokeLinecap: 'round' } as const

type Eyes = 'open' | 'up' | 'focus' | 'happy'
type Mouth = 'smile' | 'open' | 'hmm' | 'tongue'

function EyesArt({ kind, simple }: { kind: Eyes; simple?: boolean }) {
  if (simple) {
    return (
      <g fill={M.ink}>
        <ellipse cx="32" cy="37" rx="3.6" ry="4.4" />
        <ellipse cx="45" cy="36" rx="3.2" ry="4" />
      </g>
    )
  }
  if (kind === 'happy') {
    return (
      <g fill="none" {...line} strokeWidth="2.3">
        <path d="M29.4 37.4q3-4.6 6 0" />
        <path d="M41.4 36.6q2.7-4.2 5.4 0" />
      </g>
    )
  }
  if (kind === 'focus') {
    return (
      <g>
        <path d="M29.6 34.6h6a3 3 0 0 1-6 0Z" fill={M.ink} />
        <path d="M41.6 34h5.2a2.6 2.6 0 0 1-5.2 0Z" fill={M.ink} />
        <path d="M29.4 31.8l6 .8M41.8 32.4l5.4-.8" fill="none" {...line} strokeWidth="1.8" />
      </g>
    )
  }
  const dy = kind === 'up' ? -1.2 : 0
  return (
    <g>
      <ellipse cx="32.5" cy={36 + dy} rx="2.9" ry="3.8" fill={M.ink} />
      <ellipse cx="44.2" cy={35.2 + dy} rx="2.5" ry="3.4" fill={M.ink} />
      <circle cx="33.5" cy={kind === 'up' ? 33.3 : 34.6} r="1.15" fill={M.white} />
      <circle cx="45.1" cy={kind === 'up' ? 32.7 : 34} r="1" fill={M.white} />
      {kind === 'up' && <path d="M29.6 30.6q3-2 6 -.4M41.8 30q2.6-1.6 5.2 0" fill="none" {...line} strokeWidth="1.7" />}
    </g>
  )
}

function MouthArt({ kind }: { kind: Mouth }) {
  if (kind === 'open') {
    return (
      <g {...line} strokeWidth="1.5">
        <path d="M45.6 44.6q4 6.6 8.4 .2Z" fill="#8c3443" />
        <path d="M47.6 47.6q2-1.5 4 0q-.6 1.6-2 1.6t-2-1.6Z" fill={M.pink} stroke="none" />
      </g>
    )
  }
  if (kind === 'hmm') return <path d="M46.4 46.4q1.6-1.3 3.2 0t3.2 0" fill="none" {...line} strokeWidth="1.6" />
  return (
    <g>
      {kind === 'tongue' && <path d="M50.4 46.6q2.6.2 2.4 2.6q-.4 1.6-2 1.1q-1.4-.6-.4-3.7Z" fill={M.pink} {...line} strokeWidth="1.2" />}
      <path d="M45.8 45.2q3.4 3 7.4 .2" fill="none" {...line} strokeWidth="1.6" />
    </g>
  )
}

/**
 * The head, facing three-quarters right: two round ears of different sizes poke out either side of
 * a hard hat, and the snout points right, so the silhouette is never three circles.
 * `simple` is the favicon cut: no whiskers, muzzle, blush or hat ridge; bigger eyes; heavier ink.
 */
export function MascotHead({ eyes = 'open', mouth = 'smile', simple = false, whiskers = !simple }: { eyes?: Eyes; mouth?: Mouth; simple?: boolean; whiskers?: boolean }) {
  const sw = simple ? 3 : 2.2
  return (
    <g strokeWidth={sw} {...line}>
      {/* ears (behind the head) */}
      <circle cx="16" cy="21" r="12" fill={M.fur} />
      <circle cx="17" cy="22.5" r="7" fill={M.pink} stroke="none" />
      <circle cx="51.5" cy="15.5" r="9.5" fill={M.fur} />
      <circle cx="52" cy="16.5" r="5.4" fill={M.pink} stroke="none" />
      {/* head + snout */}
      <path d="M11 37C11 25 20 19 31 19C41 19 48 24 51 31C56 32 60 36 59.5 40.5C59 45 54 47.5 49 47.5C46 53 39 56 31 56C19 56 11 48 11 37Z" fill={M.fur} />
      {!simple && <path d="M42 40.5C44.5 34.5 53 33.5 57 36.2C60.4 38.8 59.8 44 55.4 46C50.6 48.2 43.4 47 42 40.5Z" fill={M.muzzle} stroke="none" />}
      {!simple && <ellipse cx="35.5" cy="44.2" rx="3.6" ry="2.3" fill={M.pink} stroke="none" opacity="0.75" />}
      <EyesArt kind={eyes} simple={simple} />
      {!simple && <MouthArt kind={mouth} />}
      {whiskers && <path d="M54.5 43.2L63 41.6M54.8 45.2L62.4 47.4" fill="none" strokeWidth="1.2" />}
      <ellipse cx="58.6" cy="39.6" rx={simple ? 3.8 : 3.2} ry={simple ? 3.2 : 2.7} fill={M.nose} />
      {/* hard hat */}
      {simple ? (
        // one outline for dome + brim, so no ink band splits the hat at 16px
        <path d="M13 26.4C13 23.6 15 22.6 18 22.6C18 12.5 25.5 7.5 34 7.5C43 7.5 50 13 50 22.6H51C54.4 22.6 56 24 56 26C56 27.6 55 28.4 53 28.4H15C13.8 28.4 13 27.6 13 26.4Z" fill={M.hat} />
      ) : (
        <>
          <path d="M18 25C17 13 25 7.5 34 7.5C43.5 7.5 50.5 13.5 50 25Z" fill={M.hat} />
          <path d="M33.4 9.6C34.8 14 35.2 18.6 34.8 23" fill="none" stroke={M.hatShade} strokeWidth="3.4" />
          <path d="M13 26.4C13 23.6 15 22.6 18 22.6H51C54.4 22.6 56 24 56 26C56 27.6 55 28.4 53 28.4H15C13.8 28.4 13 27.6 13 26.4Z" fill={M.hat} />
        </>
      )}
    </g>
  )
}

/** A thick limb: an ink stroke under a fur stroke reads as an outlined arm. */
function Limb({ d, hand }: { d: string; hand: [number, number] }) {
  return (
    <g>
      <path d={d} fill="none" stroke={M.ink} strokeWidth="8.4" strokeLinecap="round" />
      <path d={d} fill="none" stroke={M.fur} strokeWidth="4.2" strokeLinecap="round" />
      <circle cx={hand[0]} cy={hand[1]} r="4.6" fill={M.fur} {...line} strokeWidth="2.2" />
    </g>
  )
}

/** Tail, ending in a tiny power plug. */
function Tail({ dy = 0 }: { dy?: number }) {
  const d = `M45 ${93 + dy}C33 ${98 + dy} 22 ${95 + dy} 21 ${87 + dy}C20 ${80 + dy} 27 ${78 + dy} 26 ${72.5 + dy}`
  return (
    <g>
      <path d={d} fill="none" stroke={M.ink} strokeWidth="4.6" strokeLinecap="round" />
      <path d={d} fill="none" stroke={M.furShade} strokeWidth="1.6" strokeLinecap="round" />
      <g transform={`translate(0 ${dy}) rotate(-8 26 68)`} {...line} strokeWidth="1.8">
        <path d="M24.2 65V61.6M27.8 65V61.6" fill="none" />
        <rect x="22.2" y="64.8" width="7.6" height="6" rx="1.6" fill={M.metal} />
      </g>
    </g>
  )
}

/** Torso with overalls, belt and feet. The bib carries a tiny </> . */
function Body({ dy = 0 }: { dy?: number }) {
  return (
    <g transform={`translate(0 ${dy})`} {...line} strokeWidth="2.2">
      <ellipse cx="49.5" cy="100.6" rx="7" ry="3.6" fill={M.pink} />
      <ellipse cx="68.5" cy="100.6" rx="7" ry="3.6" fill={M.pink} />
      <path d="M45 62C38.6 74 38.4 92 44.4 99.4H73.6C79.6 92 79.4 74 73 62Z" fill={M.fur} />
      <path d="M41.2 80H76.8C77.8 88 77.2 95 73.6 99.4H44.4C40.8 95 40.2 88 41.2 80Z" fill={M.suit} />
      <rect x="49" y="69.6" width="20" height="12" rx="2.4" fill={M.suit} />
      <path d="M49.6 71.4L46.6 63.6M68.4 71.4L71.4 63.6" fill="none" stroke={M.suit} strokeWidth="2.6" />
      <path d="M55.6 73.4l-2.6 2.5 2.6 2.5M62.4 73.4l2.6 2.5-2.6 2.5" fill="none" stroke={M.suitInk} strokeWidth="1.7" />
      <rect x="40.6" y="80.6" width="36.8" height="4.4" rx="1.4" fill={M.belt} />
      <rect x="56" y="79.8" width="6" height="6" rx="1.2" fill={M.hat} strokeWidth="1.6" />
      <rect x="69" y="83.4" width="8.4" height="9" rx="1.6" fill={M.hat} strokeWidth="1.8" />
    </g>
  )
}

const shadow = (rx: number) => <ellipse cx="59" cy="104.4" rx={rx} ry="3.4" fill={M.ink} opacity="0.1" />
const head = (eyes: Eyes, mouth: Mouth, extra = '') => <g transform={`translate(27 0)${extra}`}><MascotHead eyes={eyes} mouth={mouth} /></g>

function Hello() {
  return (
    <>
      {shadow(26)}
      <Tail />
      <Limb d="M46 69C40 74 38.6 80 40.4 86" hand={[40.8, 87.4]} />
      <Body />
      {head('open', 'open')}
      <Limb d="M72 68C83 66 93 60 97 53" hand={[98, 50]} />
      <g fill="none" stroke={M.ink} strokeWidth="2" strokeLinecap="round" opacity="0.55">
        <path d="M105.6 43q3.4 4.6 1.2 10.4" />
        <path d="M110.6 39.6q5 6.6 1.8 15.4" />
      </g>
    </>
  )
}

function Thinking() {
  return (
    <>
      {shadow(26)}
      <Tail />
      <Body />
      <Limb d="M46 70C47 78 55 80 64 75" hand={[65.4, 74.2]} />
      {head('up', 'hmm', ' rotate(-5 31 56)')}
      <Limb d="M72 68C79.6 67 80.4 62 74.6 58.6" hand={[73.4, 57.6]} />
      <g {...line} strokeWidth="2" fill="var(--mascot-bubble, #ffffff)">
        <circle cx="90" cy="34" r="2" />
        <circle cx="95.6" cy="26.4" r="3" />
        <circle cx="105" cy="14" r="11" />
        <path d="M101.2 11.2q0-4.2 3.8-4.2t3.8 3.4q0 2.4-2.6 3.4-1.2.6-1.2 2.4" fill="none" stroke={M.suit} strokeWidth="2.6" />
        <circle cx="105" cy="20.4" r="1.4" fill={M.suit} stroke="none" />
      </g>
    </>
  )
}

function Fixing() {
  return (
    <>
      {shadow(30)}
      {/* a small isometric server block (scene "compute" family) with a fault light */}
      <g {...line} strokeWidth="2">
        <path d="M89 85.5L100 91V102L89 96.5Z" fill="var(--mascot-box-l, #2f9e5b)" />
        <path d="M100 91L111 85.5V96.5L100 102Z" fill="var(--mascot-box-r, #23784a)" />
        <path d="M100 80L111 85.5L100 91L89 85.5Z" fill="var(--mascot-box-t, #86d6a6)" />
        <path d="M91.6 90.4l5.8 2.9M91.6 94l5.8 2.9" fill="none" stroke="#ffffff" strokeWidth="1.5" opacity="0.8" />
        <circle cx="106.4" cy="91.8" r="1.6" fill="var(--mascot-fault, #f06a6a)" strokeWidth="1.2" />
      </g>
      <g fill="none" stroke={M.hat} strokeWidth="2.2" strokeLinecap="round">
        <path d="M100 74.6V70.4M93 76.6l-2.4-3.2M107 76.6l2.4-3.2" />
      </g>
      <Tail />
      <Limb d="M46 69C39.6 73 39 79 43.4 82.4" hand={[44.4, 83]} />
      <Body />
      {head('focus', 'tongue')}
      <path d="M21.6 27.4q-3.6 5-.2 6.8q3.4 1.4 3.6-2.4q-.2-2.2-3.4-4.4Z" fill="var(--mascot-drop, #8fd0ee)" {...line} strokeWidth="1.6" />
      {/* wrench */}
      <g strokeLinecap="round" fill="none">
        <path d="M87 52L97.4 38.4" stroke={M.ink} strokeWidth="7" />
        <path d="M87 52L97.4 38.4" stroke={M.metal} strokeWidth="3.4" />
        <path d="M103.6 30.4A5.6 5.6 0 1 0 105 37.2" stroke={M.ink} strokeWidth="7.4" />
        <path d="M103.6 30.4A5.6 5.6 0 1 0 105 37.2" stroke={M.metal} strokeWidth="3.8" />
      </g>
      <Limb d="M72 68C79.6 66.4 84 61 85.6 54.6" hand={[86.2, 52.4]} />
    </>
  )
}

const confetti: [number, number, number, string][] = [
  [10, 30, 20, M.suit], [24, 14, -30, M.hat], [8, 56, 50, M.pink], [100, 14, 35, M.pink], [110, 36, -20, M.suit],
  [104, 62, 15, M.hat], [94, 4, -45, 'var(--mascot-confetti, #8d78e0)'], [34, 4, 60, 'var(--mascot-confetti-2, #2f9e5b)'], [112, 82, 70, 'var(--mascot-confetti, #8d78e0)'],
]

function Celebrate() {
  return (
    <>
      {shadow(19)}
      {confetti.map(([x, y, r, c], i) => <rect key={i} x={x - 3} y={y - 1.6} width="6" height="3.2" rx="0.8" fill={c} transform={`rotate(${r} ${x} ${y})`} {...line} strokeWidth="1.2" />)}
      <g fill="none" stroke={M.hat} strokeWidth="2.2" strokeLinecap="round">
        <path d="M18 76v6M15 79h6M102 48v6M99 51h6" />
      </g>
      <g transform="translate(0 -5)">
        <Tail />
        <Body />
        <Limb d="M46 68C36 64 27.6 56 25.6 47.6" hand={[25, 45]} />
        {head('happy', 'open')}
        <Limb d="M72 68C82 64 90.4 56 92.4 47.6" hand={[93, 45]} />
      </g>
    </>
  )
}

const poses: Record<MascotPose, () => JSX.Element> = { hello: Hello, thinking: Thinking, fixing: Fixing, celebrate: Celebrate }

/**
 * `<Mascot pose="hello" size={96} />`. Decorative (aria-hidden) unless `title` is given, in which
 * case it is announced as an image with that name.
 */
export function Mascot({ pose = 'hello', size = 96, title, className }: { pose?: MascotPose; size?: number; title?: string; className?: string }) {
  const id = useId()
  const Art = poses[pose]
  return (
    <svg
      viewBox="0 0 120 112"
      width={size}
      height={(size * 112) / 120}
      className={className}
      role={title ? 'img' : undefined}
      aria-hidden={title ? undefined : true}
      aria-labelledby={title ? id : undefined}
      focusable="false"
    >
      {title && <title id={id}>{title}</title>}
      <Art />
    </svg>
  )
}

export default Mascot
