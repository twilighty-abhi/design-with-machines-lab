/**
 * Brand mark and wordmark (docs/brand.md). The mark is Nibble's head on an accent tile; the
 * wordmark is live Inter text, so it follows the theme through `text-ink` / `text-accent-ink`.
 */
import { useId } from 'react'
import { MascotHead } from './Mascot.tsx'

/**
 * Nibble's head on a rounded accent tile. Below 28px it switches to the simplified favicon cut
 * (no whiskers or muzzle, heavier outline) so it stays crisp.
 */
export function LogoMark({ size = 32, title, className, simple = size < 28 }: { size?: number; title?: string; className?: string; simple?: boolean }) {
  const id = useId()
  return (
    <svg
      viewBox="0 0 64 64"
      width={size}
      height={size}
      className={className}
      role={title ? 'img' : undefined}
      aria-hidden={title ? undefined : true}
      aria-labelledby={title ? id : undefined}
      focusable="false"
    >
      {title && <title id={id}>{title}</title>}
      <rect width="64" height="64" rx="15" fill="var(--logo-tile, var(--accent, #0a7691))" />
      <g transform={simple ? 'translate(-0.4 3.4) scale(1.0)' : 'translate(4.6 8.4) scale(0.82)'}>
        <MascotHead simple={simple} />
      </g>
    </svg>
  )
}

/**
 * `<Logo variant="full" />` is the mark plus "Design with Machines Lab" (with "Lab" in the accent);
 * `variant="mark"` is the tile alone. Decorative by default: pass `title` when the logo is not inside
 * an already-labelled link. `wordmarkClassName` lets a caller hide the words responsively.
 */
export function Logo({ variant = 'full', size = 32, title, className = '', wordmarkClassName = '' }: { variant?: 'full' | 'mark'; size?: number; title?: string; className?: string; wordmarkClassName?: string }) {
  if (variant === 'mark') return <LogoMark size={size} title={title} className={className} />
  return (
    <span className={'inline-flex items-center gap-2 ' + className} role={title ? 'img' : undefined} aria-label={title} aria-hidden={title ? undefined : true}>
      <LogoMark size={size} className="shrink-0" />
      <span className={'whitespace-nowrap font-semibold tracking-[-0.02em] text-ink ' + wordmarkClassName}>
        Design with Machines <span className="text-accent-ink">Lab</span>
      </span>
    </span>
  )
}

export default Logo
