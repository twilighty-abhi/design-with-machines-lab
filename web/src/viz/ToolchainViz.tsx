/**
 * ToolchainViz — what `go run`, `go build` and `go install` do: load the module
 * and packages, look up the build cache, compile missing packages (parse,
 * type-check, generate code), link, and place the binary.
 * Observed with go1.27.5 `-x` on a two-package module; drawn as a model.
 */
import { useMemo, useState } from 'react'
import type { ToolchainVizProps } from '../types/viz.ts'
import { Legend, StepControls, VizFrame, entityColor, useStepper } from './kit.tsx'
import { InlineMd, NoteBox, Panel, Segmented, stepperKeys } from './a/common.tsx'

type Cmd = 'run' | 'build' | 'install'
type Cache = 'cold' | 'warm' | 'edit'
type Stage = 'cmd' | 'load' | 'cache' | 'parse' | 'check' | 'codegen' | 'link' | 'out'
type PkgState = 'idle' | 'hit' | 'miss' | 'work' | 'done'

const STAGES: { id: Stage; label: string; icon: string }[] = [
  { id: 'cmd', label: 'command', icon: '$' },
  { id: 'load', label: 'load go.mod & packages', icon: '▦' },
  { id: 'cache', label: 'build cache lookup', icon: '⌕' },
  { id: 'parse', label: 'parse', icon: '¶' },
  { id: 'check', label: 'type-check', icon: '✓' },
  { id: 'codegen', label: 'compile to machine code', icon: '⚙' },
  { id: 'link', label: 'link', icon: '⛓' },
  { id: 'out', label: 'binary', icon: '▣' },
]

const PKGS = [
  { id: 'std', label: 'runtime, os, io, … (58 std packages)' },
  { id: 'fmt', label: 'fmt' },
  { id: 'greet', label: 'example.com/hello/greet' },
  { id: 'main', label: 'main (.)' },
]

interface Step {
  stage: Stage
  note: string
  pkgs: Record<string, PkgState>
  skipped: Stage[]
  term: string[]
  bin?: string
}

const ALL = (s: PkgState) => Object.fromEntries(PKGS.map((p) => [p.id, s])) as Record<string, PkgState>

function gen(cmd: Cmd, cache: Cache): Step[] {
  const missing = cache === 'cold' ? PKGS.map((p) => p.id) : cache === 'edit' ? ['main'] : []
  const lookup: Record<string, PkgState> = Object.fromEntries(PKGS.map((p) => [p.id, missing.includes(p.id) ? 'miss' : 'hit']))
  const working = Object.fromEntries(PKGS.map((p) => [p.id, missing.includes(p.id) ? 'work' : 'hit'])) as Record<string, PkgState>
  const after = Object.fromEntries(PKGS.map((p) => [p.id, missing.includes(p.id) ? 'done' : 'hit'])) as Record<string, PkgState>
  const line = cmd === 'run' ? '$ go run .' : cmd === 'build' ? '$ go build' : '$ go install'
  const steps: Step[] = []
  const skip: Stage[] = missing.length ? [] : ['parse', 'check', 'codegen']
  steps.push({
    stage: 'cmd',
    note:
      (cmd === 'run'
        ? '`go run .` builds the package in the current directory and runs it.'
        : cmd === 'build'
          ? '`go build` compiles the main package in the current directory into an executable.'
          : '`go install` builds the main package and installs the executable.') +
      (cache === 'cold'
        ? ' The build cache is **empty** (first build ever).'
        : cache === 'warm'
          ? ' This is the **second** time — nothing changed since the last build.'
          : ' Since the last build you **edited main.go**.'),
    pkgs: ALL('idle'),
    skipped: [],
    term: [line],
  })
  steps.push({
    stage: 'load',
    note:
      'The go command finds **go.mod** (module `example.com/hello`, `go 1.27`), reads only the import blocks of the .go files, and builds the package graph: `main` imports `fmt` (standard library) and `example.com/hello/greet` (same module). Including what `fmt` needs, that is **61 packages**.',
    pkgs: ALL('idle'),
    skipped: [],
    term: [line],
  })
  steps.push({
    stage: 'cache',
    note:
      'For each package it computes an **action ID**: a hash of its source files, its dependencies, the Go version and build flags. It looks that ID up in the build cache (`go env GOCACHE`, e.g. ~/.cache/go-build). ' +
      (cache === 'cold'
        ? 'The cache is empty: **every package is a miss** — even the standard library is compiled from source.'
        : cache === 'warm'
          ? 'Nothing changed, so **every package is a hit**.'
          : 'Only main.go changed, so **main is a miss**; everything else is a hit. Packages that import an edited package would also miss.'),
    pkgs: lookup,
    skipped: [],
    term: [line],
  })
  if (missing.length) {
    steps.push({
      stage: 'parse',
      note: `The compiler (\`go tool compile\`, run once per package, in parallel where dependencies allow) **parses** each missing package's files into syntax trees. Packages are compiled in dependency order: runtime first, main last.`,
      pkgs: working,
      skipped: [],
      term: [line],
    })
    steps.push({
      stage: 'check',
      note: 'It **type-checks** the package against the compiled export data of its imports. Type errors stop the build here — nothing is linked.',
      pkgs: working,
      skipped: [],
      term: [line],
    })
    steps.push({
      stage: 'codegen',
      note: 'It converts to SSA form, optimizes (inlining, escape analysis, …) and emits machine code into a package archive (`.a`), which is **saved in the build cache** for next time.',
      pkgs: after,
      skipped: [],
      term: [line],
    })
  }
  const relink = cache !== 'warm'
  if (cmd === 'run') {
    if (relink) {
      steps.push({
        stage: 'link',
        note: 'The **linker** combines main with every dependency archive (including the runtime) into one static executable, written to a temporary work directory `$WORK/b001/exe/hello` (for `go run` it omits debug info). The executable is also copied into the build cache.',
        pkgs: after,
        skipped: skip,
        term: [line],
        bin: '$WORK/b001/exe/hello (temp dir)',
      })
      steps.push({
        stage: 'out',
        note: 'go run **executes** the temporary binary, passes through its output and exit code, then **deletes** the `$WORK` temp directory. No binary is left in your project folder.',
        pkgs: after,
        skipped: skip,
        term: [line, 'Hello, Go'],
        bin: 'ran from $WORK, then $WORK deleted',
      })
    } else {
      steps.push({
        stage: 'link',
        note: 'Since Go 1.24, executables built by `go run` are cached too. The cached executable matches, so there is **nothing to link**.',
        pkgs: after,
        skipped: [...skip, 'link'],
        term: [line],
      })
      steps.push({
        stage: 'out',
        note: 'go run **executes the cached binary** directly from the build cache. Still no file in your project folder.',
        pkgs: after,
        skipped: [...skip, 'link'],
        term: [line, 'Hello, Go'],
        bin: 'ran from the build cache',
      })
    }
  } else {
    const dest = cmd === 'build' ? './hello (current directory)' : '$GOBIN/hello, or $GOPATH/bin/hello (default ~/go/bin/hello)'
    if (relink) {
      steps.push({
        stage: 'link',
        note: 'The **linker** combines main with every dependency archive (including the runtime) into one statically linked executable in a temporary `$WORK` directory.',
        pkgs: after,
        skipped: skip,
        term: [line],
      })
      steps.push({
        stage: 'out',
        note:
          cmd === 'build'
            ? 'The executable is moved to **./hello** in the current directory, named after the last element of the module path (hello.exe on Windows). The temp dir is deleted.'
            : 'The executable is moved to **$GOBIN** if set, otherwise **$GOPATH/bin** (default ~/go/bin). Put that directory on your PATH to run `hello` from anywhere.',
        pkgs: after,
        skipped: skip,
        term: cmd === 'build' ? [line, '$ ./hello', 'Hello, Go'] : [line, '$ hello', 'Hello, Go'],
        bin: dest,
      })
    } else {
      steps.push({
        stage: 'link',
        note: `The existing ${cmd === 'build' ? './hello' : 'installed binary'} carries a build ID that matches this build, so it is **up to date: no link, no write**.`,
        pkgs: after,
        skipped: [...skip, 'link'],
        term: [line],
      })
      steps.push({
        stage: 'out',
        note: `Nothing to do — the command finishes almost instantly. The binary at ${dest} is unchanged.`,
        pkgs: after,
        skipped: [...skip, 'link'],
        term: cmd === 'build' ? [line, '$ ./hello', 'Hello, Go'] : [line, '$ hello', 'Hello, Go'],
        bin: dest + ' (unchanged)',
      })
    }
  }
  return steps
}

const PKG_STYLE: Record<PkgState, { text: string; icon: string; cls: string }> = {
  idle: { text: 'waiting', icon: '·', cls: 'text-ink-3 border-line' },
  hit: { text: 'cache hit — reused', icon: '✓', cls: 'text-ok border-ok/50' },
  miss: { text: 'cache miss', icon: '✕', cls: 'text-warn border-warn/50' },
  work: { text: 'compiling…', icon: '⚙', cls: 'text-accent border-accent/60' },
  done: { text: 'compiled → cached', icon: '★', cls: 'text-ink border-accent/60' },
}

export default function ToolchainViz({ command = 'run' }: ToolchainVizProps) {
  const [cmd, setCmd] = useState<Cmd>(command)
  const [cache, setCache] = useState<Cache>('cold')
  const steps = useMemo(() => gen(cmd, cache), [cmd, cache])
  const s = useStepper(steps.length, 1700)
  const step = steps[Math.min(s.index, steps.length - 1)]
  const curIdx = STAGES.findIndex((x) => x.id === step.stage)

  const change = (f: () => void) => {
    f()
    s.reset()
  }

  return (
    <VizFrame
      title="From source to binary: the go command"
      fidelity="model"
      fidelityNote="A simplified picture of what the go command does (based on go1.27.5 with -x). Real builds run many compile steps in parallel; package counts are for this example on linux/amd64."
      footer={
        <Legend
          items={[
            { entity: 'func', label: 'pipeline stage', shape: '▭' },
            { entity: 'heap', label: 'package', shape: '⬚' },
          ]}
        />
      }
    >
      <div tabIndex={0} onKeyDown={stepperKeys(s)} className="@container [font-variant-ligatures:none] flex flex-col gap-4 rounded-lg outline-offset-4" aria-label="Go toolchain pipeline. Arrow keys step.">
        <div className="flex flex-wrap items-center gap-3">
          <Segmented
            label="Command"
            value={cmd}
            onChange={(v) => change(() => setCmd(v))}
            options={[
              { value: 'run', label: 'go run' },
              { value: 'build', label: 'go build' },
              { value: 'install', label: 'go install' },
            ]}
          />
          <Segmented
            label="Build cache state"
            value={cache}
            onChange={(v) => change(() => setCache(v))}
            options={[
              { value: 'cold', label: 'first build' },
              { value: 'warm', label: 'second build' },
              { value: 'edit', label: 'after editing main.go' },
            ]}
          />
        </div>
        <StepControls s={s} label="Pipeline steps" />

        <ol className="grid grid-cols-2 gap-1.5 @lg:grid-cols-4 @3xl:grid-cols-8" aria-label="Pipeline">
          {STAGES.map((st, i) => {
            const skipped = step.skipped.includes(st.id) || (!steps.some((x) => x.stage === st.id))
            const cur = i === curIdx
            const done = i < curIdx && !skipped
            return (
              <li
                key={st.id}
                aria-current={cur ? 'step' : undefined}
                className={
                  'relative rounded-md border-2 px-2 py-1.5 text-[11.5px] leading-tight transition-colors duration-300 ' +
                  (skipped ? 'border-dashed opacity-50' : '') +
                  (cur ? ' motion-pulse bg-accent-soft' : ' bg-surface')
                }
                style={{ borderColor: cur ? 'var(--accent)' : skipped ? 'var(--line)' : `color-mix(in srgb, ${entityColor.func} ${done ? 70 : 35}%, transparent)` }}
              >
                <div className="flex items-center gap-1 font-mono text-[10px] text-ink-3">
                  <span aria-hidden>{st.icon}</span>
                  {i + 1}
                  <span className="ml-auto font-sans font-semibold">{cur ? '▶ now' : skipped ? 'skipped' : done ? '✓' : ''}</span>
                </div>
                <div className={'font-medium ' + (cur ? 'text-ink' : 'text-ink-2')}>{st.label}</div>
              </li>
            )
          })}
        </ol>

        <NoteBox>
          <InlineMd text={step.note} />
        </NoteBox>

        <div className="grid gap-4 @2xl:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
          <div className="flex flex-col gap-3">
            <Panel title="Project" icon="▤">
              <pre className="rounded-lg border border-line bg-surface-2/60 px-3 py-2 font-mono text-[12px] leading-relaxed text-ink-2">
{`hello/
├── go.mod        `}<span className={step.stage === 'load' ? 'rounded bg-accent-soft text-ink' : 'text-ink-3'}>module example.com/hello</span>{`
├── main.go       `}<span className="text-ink-3">package main{cache === 'edit' ? ' (edited ✎)' : ''}</span>{`
└── greet/
    └── greet.go  `}<span className="text-ink-3">package greet</span>
              </pre>
            </Panel>
            <Panel title="Terminal" icon="⌨">
              <pre aria-live="polite" className="min-h-[4.5rem] rounded-lg border border-line bg-surface-2/70 px-3 py-2 font-mono text-[12.5px] leading-relaxed text-ink">
                {step.term.join('\n')}
                {step.term.length === 1 && <span className="animate-pulse text-ink-3"> ▍</span>}
              </pre>
            </Panel>
            {step.bin && (
              <p className="rounded-lg border border-line px-3 py-2 text-sm text-ink-2">
                <span aria-hidden className="mr-1">▣</span>
                Binary: <span className="font-mono text-ink">{step.bin}</span>
              </p>
            )}
          </div>
          <Panel title="Packages (dependency order)" icon="⬚" aside={<span className="text-[10.5px] text-ink-3">61 total</span>}>
            <ul className="flex flex-col gap-1.5">
              {PKGS.map((p) => {
                const ps = step.pkgs[p.id]
                const st = PKG_STYLE[ps]
                return (
                  <li
                    key={p.id}
                    className="flex flex-wrap items-center gap-2 rounded-md border-2 border-dashed bg-surface px-2.5 py-1.5"
                    style={{ borderColor: `color-mix(in srgb, ${entityColor.heap} 55%, transparent)` }}
                  >
                    <span className="font-mono text-[12px] text-ink">{p.label}</span>
                    <span className={'ml-auto rounded-full border px-2 py-px text-[11px] font-medium ' + st.cls}>
                      <span aria-hidden>{st.icon} </span>
                      {st.text}
                    </span>
                  </li>
                )
              })}
            </ul>
            <p className="mt-2 text-xs text-ink-3">
              Since Go 1.20 the standard library ships as source and is compiled into the same build cache on first use, then reused by every project.
            </p>
          </Panel>
        </div>
      </div>
    </VizFrame>
  )
}
