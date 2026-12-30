/**
 * Parts of a blueprint scene: the accessible list of clickable parts beside the scene, and the
 * panel that explains one part (what it is, how it looks in Go, where to learn more).
 */
import { forwardRef } from 'react'
import { Link } from 'react-router-dom'
import type { BlueprintPart } from '../../types/blueprint.ts'
import type { EntityKind } from '../../types/story.ts'
import { storyEntries } from '../../content/stories/catalog.ts'
import { Inline } from '../../components/Markdown.tsx'
import { Icon } from '../../components/icons.tsx'
import { cx } from '../../components/ui.tsx'

const kindWord: Partial<Record<EntityKind, string>> = {
  users: 'People', user: 'Person', phone: 'Mobile app', browser: 'Browser', dns: 'DNS', cdn: 'CDN', lb: 'Load balancer',
  gateway: 'API gateway', firewall: 'Firewall', server: 'Server', service: 'Service', worker: 'Worker', function: 'Function',
  job: 'Batch job', db: 'Database', replica: 'Replica', cache: 'Cache', shard: 'Shard', index: 'Index', log: 'Log',
  storage: 'Object storage', search: 'Search index', kv: 'Key-value store', queue: 'Queue', topic: 'Topic', stream: 'Stream',
  monitor: 'Monitoring', auth: 'Identity', vault: 'Secrets', ci: 'Pipeline', registry: 'Discovery',
}

export interface PartItem { id: string; part: BlueprintPart; kind: EntityKind; isNew: boolean }

const chip = 'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[0.8125rem] transition-colors'
const newBadge = 'rounded bg-ok/15 px-1 text-[0.625rem] font-bold uppercase tracking-wide text-ok'

export function PartsList({ items, selected, onPick }: { items: PartItem[]; selected: string | null; onPick: (id: string) => void }) {
  if (!items.length) return null
  return (
    <div>
      <h2 id="bp-parts" className="text-xs font-semibold uppercase tracking-[0.07em] text-ink-3">Parts in this stage <span className="font-normal normal-case tracking-normal">· click one to see what it does, or click it in the picture</span></h2>
      <ul aria-labelledby="bp-parts" className="mt-1.5 flex flex-wrap gap-1.5">
        {items.map((it) => {
          const on = it.id === selected
          return (
            <li key={it.id}>
              <button
                type="button"
                aria-pressed={on}
                onClick={() => onPick(it.id)}
                className={cx(
                  chip,
                  on ? 'border-accent bg-accent-soft font-semibold text-accent-ink' : 'border-line bg-surface text-ink-2 hover:border-ink-3/50 hover:text-ink',
                )}
              >
                {it.part.name}
                {it.isNew && <span className={newBadge}>new</span>}
              </button>
            </li>
          )
        })}
      </ul>
    </div>
  )
}

export const PartPanel = forwardRef<HTMLElement, { item: PartItem; since: { index: number; title: string } | null; onClose: () => void }>(
  function PartPanel({ item, since, onClose }, ref) {
    const { part, kind } = item
    const story = part.see ? storyEntries.find((e) => e.id === part.see!.story) : undefined
    const href = part.see ? `/stories/${part.see.story}${part.see.step ? `?step=${part.see.step + 1}` : ''}` : ''
    return (
      <section ref={ref} tabIndex={-1} aria-labelledby="bp-part-name" className="bp-part rounded-xl border border-accent/50 bg-surface p-4 shadow-pop outline-none">
        <div className="flex items-start gap-2">
          <div className="min-w-0 flex-1">
            <p className="text-[0.6875rem] font-semibold uppercase tracking-[0.07em] text-accent-ink">
              {kindWord[kind] ?? 'Part'}{since && <span className="text-ink-3"> · since stage {since.index + 1}</span>}
            </p>
            <h3 id="bp-part-name" className="mt-0.5 text-[1.0625rem] font-semibold leading-snug text-ink">{part.name}</h3>
          </div>
          <button type="button" onClick={onClose} aria-label="Close part details" title="Close (Esc)" className="-mr-1 -mt-1 flex h-8 w-8 items-center justify-center rounded-lg text-ink-3 hover:bg-surface-2 hover:text-ink">
            <Icon name="close" size={16} />
          </button>
        </div>
        <p className="bp-text mt-2 text-sm leading-relaxed text-ink-2"><Inline text={part.what} /></p>
        {part.go && (
          <p className="bp-text mt-2.5 flex items-start gap-2 rounded-lg bg-surface-2 px-2.5 py-2 text-[0.8125rem] leading-relaxed text-ink-2">
            <span className="mt-px shrink-0 rounded bg-e-chan/15 px-1 font-mono text-[0.625rem] font-bold text-e-chan">GO</span>
            <span className="min-w-0"><Inline text={part.go} /></span>
          </p>
        )}
        {part.see && (
          <Link to={href} className="mt-3 inline-flex items-center gap-1.5 text-sm font-medium text-accent-ink hover:underline">
            <Icon name="stories" size={14} />Learn more: {story?.title ?? part.see.story}{part.see.step !== undefined && <span className="text-ink-3">· step {part.see.step + 1}</span>}
          </Link>
        )}
      </section>
    )
  },
)
