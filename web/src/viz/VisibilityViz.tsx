/**
 * VisibilityViz — what one package can see of another: exported vs
 * unexported identifiers and the `internal/` import rule. Pick the package
 * you are "standing in"; every other package and identifier shows whether it
 * is reachable from there. A guided tour steps through typical references.
 */
import { useEffect, useMemo, useState } from 'react'
import type { VisibilityVizProps } from '../types/viz.ts'
import { Legend, StepControls, VizFrame, entityColor, useReducedMotion, useStepper } from './kit.tsx'
import { InlineMd, NoteBox, Panel, Segmented, stepperKeys } from './a/common.tsx'
import { VIS_PRESETS, canImport, checkRef, internalRoot, isExported, parseIdent, pkgName } from './go/visibility.ts'

export default function VisibilityViz({ preset = 'exported', module, packages, tour }: VisibilityVizProps) {
  const def = VIS_PRESETS[preset] ?? VIS_PRESETS.exported
  const pkgs = packages ?? def.packages
  const mod = module ?? (packages ? '' : def.module)
  const steps = useMemo(() => {
    const t = tour ?? (packages ? [] : def.tour)
    return t.map((x) => {
      try {
        return { ...x, v: checkRef(x.from, x.ref, pkgs) }
      } catch (e) {
        return { ...x, err: (e as Error).message }
      }
    })
  }, [tour, packages, def, pkgs])
  const s = useStepper(Math.max(steps.length, 1), 2200)
  const reduced = useReducedMotion()
  const step = steps[Math.min(s.index, steps.length - 1)]
  const [viewer, setViewer] = useState(step?.from ?? pkgs[0]?.path ?? '')
  useEffect(() => {
    if (step) setViewer(step.from)
  }, [step])

  const target = step && 'v' in step ? step.ref : undefined
  const fidelityNote =
    'Exact rules: the spec\'s exported-identifier rule and the go command\'s internal/ check. Error texts were captured from go1.27.5 builds of these packages.'
  const inModule = (p: string) => !!mod && (p === mod || p.startsWith(mod + '/'))
  const rel = (p: string) => (inModule(p) && p !== mod ? p.slice(mod.length + 1) : p)

  return (
    <VizFrame
      title={packages ? 'Package visibility' : def.title}
      fidelity="exact"
      fidelityNote={fidelityNote}
      footer={
        <Legend
          items={[
            { entity: 'func', label: 'package', shape: '▤' },
            { entity: 'var', label: 'exported identifier', shape: '●' },
            { entity: 'heap', label: 'unexported identifier', shape: '○' },
          ]}
        />
      }
    >
      <div tabIndex={0} onKeyDown={stepperKeys(s)} aria-label="Package visibility. Use left and right arrow keys to step through the tour." className="space-y-3 rounded-lg outline-offset-4 [font-variant-ligatures:none]">
        {steps.length > 0 && <StepControls s={s} label="Tour steps" />}
        <div className="flex flex-wrap items-center gap-2 text-xs text-ink-2">
          <span>You are writing code in package:</span>
          <Segmented
            label="Importing package"
            value={viewer}
            onChange={setViewer}
            options={pkgs.map((p) => ({ value: p.path, label: <span className="font-mono">{rel(p.path)}</span> }))}
          />
        </div>

        {step && (
          <NoteBox tone={'err' in step ? 'err' : step.v.ok ? 'ok' : 'err'}>
            {'err' in step ? (
              <span>Invalid tour step: {step.err}</span>
            ) : (
              <div className="space-y-1">
                <div className="flex flex-wrap items-baseline gap-2">
                  <span className="font-mono text-[11px] text-ink-3">
                    {s.index + 1}/{steps.length}
                  </span>
                  <span className="text-ink-3">in</span>
                  <code className="font-mono text-ink">package {pkgName(step.from)}</code>
                  <span className="text-ink-3">:</span>
                  <code className="rounded bg-surface px-1.5 py-0.5 font-mono font-semibold text-ink">{step.v.code}</code>
                  <span className={'font-semibold ' + (step.v.ok ? 'text-ok' : 'text-err')}>{step.v.ok ? '✓ compiles' : '✗ does not compile'}</span>
                </div>
                <p>
                  <InlineMd text={step.v.reason} />
                </p>
                {step.v.error && (
                  <pre className="overflow-x-auto whitespace-pre-wrap font-mono text-[12px] text-err">{step.v.error}</pre>
                )}
              </div>
            )}
          </NoteBox>
        )}

        <Panel title={mod ? `module ${mod}` : 'packages'} icon="▦">
          <div className="grid gap-2 sm:grid-cols-2">
            {pkgs.map((p) => {
              const imp = canImport(viewer, p.path, pkgs)
              const self = p.path === viewer
              const root = internalRoot(p.path)
              const isTarget = !!step && step.from === viewer && !!target?.startsWith(p.path + '.')
              return (
                <section
                  key={p.path}
                  aria-label={`package ${p.path}: ${self ? 'you are here' : imp.ok ? 'importable' : 'not importable'}`}
                  className={'overflow-hidden rounded-md border-2 bg-surface ' + (reduced ? '' : 'transition-[opacity,box-shadow] duration-300 ') + (!imp.ok ? 'opacity-70' : '')}
                  style={{
                    borderColor: `color-mix(in srgb, ${entityColor.func} ${self ? 90 : 40}%, transparent)`,
                    borderStyle: imp.ok ? 'solid' : 'dashed',
                    boxShadow: isTarget ? '0 0 0 2px var(--accent)' : undefined,
                  }}
                >
                  <header className="flex flex-wrap items-center gap-2 px-2.5 py-1 font-mono text-[12px]" style={{ background: `color-mix(in srgb, ${entityColor.func} ${self ? 20 : 8}%, transparent)` }}>
                    <span aria-hidden className="text-e-func">▤</span>
                    <span className="font-semibold text-ink" title={p.path}>{rel(p.path)}</span>
                    {!inModule(p.path) && mod && <span className="font-sans text-[10px] uppercase tracking-wide text-ink-3">other module</span>}
                    {root !== null && <span className="rounded border border-e-lock/60 px-1 font-sans text-[10px] font-semibold uppercase tracking-wide text-e-lock" title={`importable only from ${root || 'the standard library'}/…`}>internal</span>}
                    <span className={'ml-auto font-sans text-[11px] font-semibold ' + (self ? 'text-accent' : imp.ok ? 'text-ok' : 'text-err')}>
                      {self ? '◉ you are here' : imp.ok ? '✓ can import' : '✗ cannot import'}
                    </span>
                  </header>
                  {!self && !imp.ok && <p className="px-2.5 pt-1 text-[11.5px] text-err">{imp.reason}</p>}
                  <ul className="grid gap-1 p-2">
                    {(p.idents ?? []).map((raw) => {
                      const id = parseIdent(raw)
                      const exp = isExported(id.name)
                      const visible = self || (imp.ok && exp)
                      const hl = !!step && step.from === viewer && target === `${p.path}.${raw}`
                      return (
                        <li
                          key={raw}
                          className={'flex items-center gap-2 rounded border px-2 py-0.5 font-mono text-[12px] ' + (hl ? 'border-accent bg-accent-soft' : 'border-line')}
                        >
                          <span aria-hidden style={{ color: exp ? entityColor.var : entityColor.heap }}>{exp ? '●' : '○'}</span>
                          <span className={visible ? 'text-ink' : 'text-ink-3 line-through'}>
                            {id.owner && <span className="text-ink-3">{id.owner}.</span>}
                            {id.name}
                            {id.kind === 'func' || id.kind === 'method' ? '()' : ''}
                          </span>
                          <span className="ml-auto font-sans text-[10.5px] text-ink-3">
                            {exp ? 'exported' : 'unexported'} {id.kind === 'field' ? 'field' : id.kind === 'method' ? 'method' : ''}
                          </span>
                          <span className={'w-4 text-center font-sans text-[11px] font-bold ' + (visible ? 'text-ok' : 'text-err')} aria-label={visible ? 'visible from here' : 'not visible from here'}>
                            {visible ? '✓' : '✗'}
                          </span>
                        </li>
                      )
                    })}
                  </ul>
                </section>
              )
            })}
          </div>
        </Panel>
        <p className="text-xs text-ink-3">
          ✓ = usable from <span className="font-mono">{rel(viewer)}</span>. Inside its own package every name is visible; from another package only names starting with an upper-case letter, and only if the go command lets you import the package at all.
        </p>
      </div>
    </VizFrame>
  )
}
