/**
 * Containers — a container is an ordinary Linux process with its own
 * namespaces (what it can see) and cgroups (what it can use), started from a
 * layered image. Two views: isolation (namespaces + cgroup limits) and the
 * image (layers, build cache invalidation, image vs container).
 */
import { useMemo, useState } from 'react'
import { StepControls, useStepper } from '../../../viz/kit.tsx'
import { Btn, ConfigPanel, ControlBar, KindLegend, Narration, NodeBox, Region, Scenario, Seg, Slider, Tag, Toggle, cx, noLig } from '../ui.tsx'
import { dockerfile } from '../snip.ts'

// ---------------------------------------------------------------------------
// Isolation model
// ---------------------------------------------------------------------------
type Ns = 'pid' | 'net' | 'mnt' | 'uts' | 'ipc' | 'user'
interface NsInfo {
  id: Ns
  label: string
  /** docker run flag that shares the host's namespace instead (if any). */
  hostFlag?: string
  isolates: string
  inside: string
  shared: string
  host: string
}
const NAMESPACES: NsInfo[] = [
  { id: 'pid', label: 'PID', hostFlag: '--pid=host', isolates: 'process IDs', inside: 'Sees one process: PID 1 /hello.', shared: 'Sees every process on the host; /hello is PID 23817.', host: 'The same process is PID 23817, a child of containerd-shim.' },
  { id: 'net', label: 'Network', hostFlag: '--network=host', isolates: 'interfaces, IPs, ports, routes, firewall', inside: 'Own lo + eth0 (172.17.0.2). :8080 is free even if the host uses it.', shared: 'Uses the host\'s interfaces; binding :8080 collides with host processes.', host: 'Sees a vethXXXX interface plugged into the docker0 bridge.' },
  { id: 'mnt', label: 'Mount', isolates: 'the filesystem tree', inside: '/ is the image\'s overlay filesystem: just /hello plus distroless files.', shared: '(Docker always gives a container its own mount namespace.)', host: 'Sees the overlay mount under /var/lib/docker (or containerd\'s snapshotter directory).' },
  { id: 'uts', label: 'UTS', hostFlag: '--uts=host', isolates: 'hostname and domain name', inside: 'hostname = 3f2a9c1b7e04 (the container ID).', shared: 'hostname = the host\'s name.', host: 'Host keeps its own hostname.' },
  { id: 'ipc', label: 'IPC', hostFlag: '--ipc=host', isolates: 'System V IPC, POSIX message queues', inside: 'Private shared-memory segments and queues.', shared: 'Can attach to the host\'s shared memory segments.', host: 'Host IPC objects are invisible to the container.' },
  { id: 'user', label: 'User', isolates: 'UIDs/GIDs (root inside ≠ root outside)', inside: 'UID 0 inside maps to an unprivileged UID (e.g. 100000) on the host.', shared: 'Default Docker: no user namespace, UID 0 inside is UID 0 on the host (constrained by capabilities, seccomp and AppArmor/SELinux).', host: 'Enabled by rootless mode or the daemon\'s userns-remap.' },
]

function useIsolation() {
  const [hostNs, setHostNs] = useState<Record<Ns, boolean>>({ pid: false, net: false, mnt: false, uts: false, ipc: false, user: true })
  const [selNs, setSelNs] = useState<Ns>('pid')
  const [mem, setMem] = useState(60)
  const [cpu, setCpu] = useState(0.3)
  const [forks, setForks] = useState(10)
  const memLimit = 128
  const cpuLimit = 0.5
  const pidsLimit = 100
  const oom = mem > memLimit
  const throttled = cpu > cpuLimit
  const forkFail = forks > pidsLimit
  const ns = NAMESPACES.find((n) => n.id === selNs)!
  const shared = (n: Ns) => (n === 'user' ? hostNs.user : hostNs[n])

  const runFlags = [
    '--memory=128m', '--cpus=0.5', `--pids-limit=${pidsLimit}`,
    ...(NAMESPACES.filter((n) => n.hostFlag && hostNs[n.id]).map((n) => n.hostFlag!)),
    ...(hostNs.net ? [] : ['-p 8080:8080']),
  ]
  const term = [
    `$ docker run -d --name hello ${runFlags.join(' ')} \\`,
    '    ghcr.io/example/hello:1.4.2',
    "$ docker inspect --format '{{.State.Pid}}' hello",
    '23817',
    '$ sudo lsns -p 23817',
    '        NS TYPE   NPROCS   PID USER   COMMAND',
    ...(['mnt', 'uts', 'ipc', 'pid', 'net', 'cgroup', 'user'] as const).map((t, i) => {
      const isShared = t === 'cgroup' ? false : shared(t as Ns)
      const nsid = isShared ? 4026531834 + i : 4026532600 + i * 3
      return `${String(nsid).padStart(10)} ${t.padEnd(6)} ${String(isShared ? 214 : 1).padStart(6)} ${String(isShared ? 1 : 23817).padStart(5)} ${isShared ? 'root   /sbin/init' : '65532  /hello'}`
    }),
    '$ sudo nsenter -t 23817 -n ip -brief addr',
    ...(hostNs.net ? ['lo      UNKNOWN 127.0.0.1/8', 'eth0    UP      192.168.1.10/24'] : ['lo      UNKNOWN 127.0.0.1/8', 'eth0@if9 UP     172.17.0.2/16']),
    '$ cat /sys/fs/cgroup/system.slice/docker-3f2a9c1b7e04….scope/memory.max',
    String(memLimit * 1024 * 1024),
    '$ cat /sys/fs/cgroup/system.slice/docker-3f2a9c1b7e04….scope/cpu.max',
    '50000 100000',
    "$ docker inspect --format '{{.State.OOMKilled}} {{.State.ExitCode}}' hello",
    oom ? 'true 137' : 'false 0',
  ].join('\n')

  const lsnsStart = 6
  return {
    controls: (
      <div className="space-y-2">
        <ControlBar>
          <span className="text-xs font-medium text-ink-3">Namespaces (tick = share the host's):</span>
          {NAMESPACES.filter((n) => n.id !== 'mnt').map((n) => (
            <Toggle
              key={n.id}
              label={n.id === 'user' ? <>user: <i>none</i> (Docker default)</> : <code className="font-mono text-xs">{n.hostFlag}</code>}
              checked={hostNs[n.id]}
              onChange={(v) => { setHostNs({ ...hostNs, [n.id]: v }); setSelNs(n.id) }}
            />
          ))}
        </ControlBar>
        <ControlBar>
          <Slider label="memory the app allocates" min={10} max={200} step={5} value={mem} onChange={setMem} format={(v) => `${v} MiB / ${memLimit} MiB`} />
          <Slider label="CPU the app wants" min={0.1} max={2} step={0.1} value={cpu} onChange={setCpu} format={(v) => `${v.toFixed(1)} / ${cpuLimit} CPU`} />
          <Slider label="processes/threads" min={5} max={150} step={5} value={forks} onChange={setForks} format={(v) => `${v} / ${pidsLimit}`} />
        </ControlBar>
      </div>
    ),
    main: (
      <>
        <Narration title={`${ns.label} namespace: isolates ${ns.isolates}`} tone={shared(ns.id) ? 'warn' : undefined}>
          <p><b>Inside the container:</b> {shared(ns.id) ? ns.shared : ns.inside}</p>
          <p><b>From the host:</b> {ns.host}</p>
        </Narration>
        <Region label="Host · one shared Linux kernel" tone="control">
          <div className="grid gap-2">
            <Region label="Container hello (just a process)" tone="workload" className="bg-surface">
              <ul className="grid grid-cols-2 gap-1.5 @md:grid-cols-3" aria-label="Namespaces of the container">
                {NAMESPACES.map((n) => {
                  const sh = shared(n.id)
                  return (
                    <li key={n.id}>
                      <NodeBox
                        kind="config"
                        title={n.id}
                        sub={n.isolates}
                        active={n.id === selNs}
                        dashed={sh}
                        onClick={() => setSelNs(n.id)}
                        ariaLabel={`${n.label} namespace: ${sh ? 'shared with host' : 'isolated'}. Show details.`}
                      >
                        {sh ? <Tag tone="warn" icon="⇆">host's</Tag> : <Tag tone="ok" icon="▣">own</Tag>}
                      </NodeBox>
                    </li>
                  )
                })}
              </ul>
            </Region>
            <Region label="cgroup v2 limits (what it can use)" tone="gate" className="bg-surface">
              <ul className="space-y-1.5 text-xs">
                <Meter label="memory.max" used={mem} limit={memLimit} unit="MiB" bad={oom} badText="OOM-killed (exit 137)" />
                <Meter label="cpu.max" used={cpu} limit={cpuLimit} unit="CPU" bad={throttled} badText="throttled to 0.5 CPU" warnOnly fmt={(v) => v.toFixed(1)} />
                <Meter label="pids.max" used={forks} limit={pidsLimit} unit="tasks" bad={forkFail} badText="fork/clone fails: EAGAIN" />
              </ul>
            </Region>
          </div>
        </Region>
        <Narration tone={oom ? 'err' : throttled || forkFail ? 'warn' : 'ok'} title={oom ? 'Memory limit exceeded' : throttled ? 'CPU throttled' : forkFail ? 'Process limit reached' : 'Within limits'}>
          {oom
            ? 'The kernel\'s OOM killer kills a process in the cgroup (here: /hello, PID 1 of the container), so the container exits with 137 and Docker records OOMKilled=true. Under Kubernetes the kubelet restarts it (CrashLoopBackOff if it keeps happening).'
            : throttled
              ? 'CPU is not killed, it is throttled: in each 100 ms period the cgroup may run 50 ms. Latency rises; cpu.stat nr_throttled counts the periods. Go 1.25+ sets GOMAXPROCS from the cgroup CPU limit.'
              : forkFail
                ? 'New processes or threads fail with EAGAIN once pids.max is reached; this stops fork bombs from taking down the host.'
                : 'Limits are enforced by the kernel, not by Docker. Docker (via containerd and runc) only writes the cgroup files at start.'}
        </Narration>
      </>
    ),
    side: (
      <ConfigPanel
        label="Commands"
        files={[{ name: 'terminal', lang: 'shell', code: term, mark: [1, lsnsStart + 1 + ['mnt', 'uts', 'ipc', 'pid', 'net', 'cgroup', 'user'].indexOf(selNs)], note: 'Output illustrative (namespace IDs, PIDs, cgroup path depend on the host and the cgroup driver). Distroless has no shell, so you inspect from the host with nsenter.' }]}
      />
    ),
  }
}

function Meter({ label, used, limit, unit, bad, badText, warnOnly, fmt = (v) => String(v) }: { label: string; used: number; limit: number; unit: string; bad: boolean; badText: string; warnOnly?: boolean; fmt?: (v: number) => string }) {
  const pct = Math.min(100, (used / limit) * 100)
  return (
    <li>
      <div className="flex items-center justify-between gap-2">
        <code className="font-mono text-ink" style={noLig}>{label}</code>
        {bad ? <Tag tone={warnOnly ? 'warn' : 'err'}>{badText}</Tag> : <Tag tone="ok">{fmt(used)} / {fmt(limit)} {unit}</Tag>}
      </div>
      <div className="mt-1 h-2 rounded bg-surface-2" role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={limit} aria-valuenow={Math.min(used, limit)}>
        <div className={cx('h-2 rounded transition-[width,background-color] duration-300', bad ? (warnOnly ? 'bg-warn' : 'bg-err') : 'bg-ok')} style={{ width: `${pct}%` }} />
      </div>
    </li>
  )
}

// ---------------------------------------------------------------------------
// Image layers + build cache model
// ---------------------------------------------------------------------------
interface Instr {
  line: number
  text: string
  stage: 'build' | 'runtime'
  /** creates a filesystem layer */
  layer: boolean
  /** seconds when it actually runs */
  cost: number
  /** files whose checksum this instruction depends on */
  inputs?: string[]
  /** COPY --from: depends on the build stage output */
  fromBuild?: boolean
  base?: boolean
}
const INSTR: Instr[] = dockerfile.split('\n').flatMap((l, i): Instr[] => {
  const t = l.trim()
  if (!/^(FROM|WORKDIR|COPY|RUN|EXPOSE|ENTRYPOINT)\b/.test(t)) return []
  const stage = i + 1 < 14 ? 'build' : 'runtime'
  const base = t.startsWith('FROM')
  const layer = /^(COPY|RUN)/.test(t)
  const cost = base ? 0.4 : t.includes('go mod download') ? 18 : t.includes('go build') ? 24 : t.startsWith('COPY') ? 0.3 : 0.1
  const inputs = t.startsWith('COPY go.mod') ? ['go.mod / go.sum'] : t === 'COPY . .' ? ['go.mod / go.sum', 'main.go', 'README.md'] : undefined
  return [{ line: i + 1, text: t, stage, layer, cost, inputs, fromBuild: t.includes('--from=build'), base }]
})
const FILES = ['main.go', 'go.mod / go.sum', 'README.md'] as const
type File = (typeof FILES)[number]

interface Built { ins: Instr; cached: boolean; reason: string }
function build(changed: Set<File>, edited: Set<number>, newBase: boolean, ignoreReadme: boolean, coldCache: boolean): Built[] {
  const out: Built[] = []
  let stageBroken = false
  let buildOutputChanged = false
  let curStage = ''
  for (const ins of INSTR) {
    if (ins.stage !== curStage) { curStage = ins.stage; stageBroken = false }
    let reason = ''
    if (coldCache) reason = 'no cache yet (first build)'
    else if (stageBroken) reason = 'an earlier step in this stage changed'
    else if (edited.has(ins.line)) reason = 'instruction text changed'
    else if (ins.base && newBase && ins.stage === 'build') reason = 'golang:1.27 now points to a new digest (--pull)'
    else if (ins.inputs) {
      const hit = ins.inputs.filter((f) => changed.has(f as File) && !(f === 'README.md' && ignoreReadme))
      if (hit.length) reason = `checksum of copied files changed: ${hit.join(', ')}`
    } else if (ins.fromBuild && buildOutputChanged) reason = '/out/hello from the build stage changed'
    const cached = reason === ''
    if (!cached) stageBroken = true
    if (!cached && ins.stage === 'build' && ins.text.includes('go build')) buildOutputChanged = true
    out.push({ ins, cached, reason })
  }
  return out
}

function useLayers() {
  const [changed, setChanged] = useState<Set<File>>(new Set(['main.go']))
  const [edited, setEdited] = useState<Set<number>>(new Set())
  const [newBase, setNewBase] = useState(false)
  const [ignoreReadme, setIgnoreReadme] = useState(true)
  const [cold, setCold] = useState(false)
  const [containers, setContainers] = useState<{ id: string; files: string[] }[]>([{ id: 'c1', files: [] }])
  const result = useMemo(() => build(changed, edited, newBase, ignoreReadme, cold), [changed, edited, newBase, ignoreReadme, cold])
  const s = useStepper(result.length + 1, 700)
  const done = s.index
  const total = result.filter((r, i) => i < done && !r.cached).reduce((a, r) => a + r.ins.cost, 0)
  const fullTotal = result.filter((r) => !r.cached).reduce((a, r) => a + r.ins.cost, 0)
  const flip = <T,>(set: Set<T>, v: T) => { const n = new Set(set); if (n.has(v)) n.delete(v); else n.add(v); return n }
  const restart = () => s.reset()

  const counter: Record<string, number> = {}
  const totals: Record<string, number> = { build: 0, runtime: 0 }
  result.forEach((r) => totals[r.ins.stage]++)
  const progress = result.slice(0, done).map((r) => {
    counter[r.ins.stage] = (counter[r.ins.stage] ?? 0) + 1
    const tag = `[${r.ins.stage === 'build' ? 'build' : 'stage-1'} ${counter[r.ins.stage]}/${totals[r.ins.stage]}]`
    return r.cached ? `=> CACHED ${tag} ${r.ins.text}` : `=> ${tag} ${r.ins.text}`.padEnd(64) + ` ${r.ins.cost.toFixed(1)}s`
  })
  const log = [
    '$ docker build -t ghcr.io/example/hello:1.4.3 .',
    ...progress,
    ...(done >= result.length ? ['=> exporting to image', `=> => naming to ghcr.io/example/hello:1.4.3`] : []),
  ].join('\n')

  const finalLayers = [
    { name: 'distroless static-debian13 base layers', kind: 'base' as const, rebuilt: result.find((r) => r.ins.stage === 'runtime' && r.ins.base)?.cached === false },
    { name: 'COPY --from=build /out/hello /hello  (~6 MB)', kind: 'app' as const, rebuilt: result.find((r) => r.ins.fromBuild)?.cached === false },
  ]

  return {
    controls: (
      <div className="space-y-2">
        <ControlBar>
          <span className="text-xs font-medium text-ink-3">Since the last build, I changed:</span>
          {FILES.map((f) => <Toggle key={f} label={<code className="font-mono text-xs">{f}</code>} checked={changed.has(f)} onChange={() => { setChanged(flip(changed, f)); restart() }} />)}
          <Toggle label="new golang:1.27 patch (--pull)" checked={newBase} onChange={(v) => { setNewBase(v); restart() }} />
        </ControlBar>
        <ControlBar>
          <Toggle label={<><code className="font-mono text-xs">.dockerignore</code> lists README.md</>} checked={ignoreReadme} onChange={(v) => { setIgnoreReadme(v); restart() }} />
          <Toggle label="empty cache (first build / CI without cache)" checked={cold} onChange={(v) => { setCold(v); restart() }} />
          <StepControls s={s} label="Build steps" />
        </ControlBar>
      </div>
    ),
    main: (
      <>
        <ol className="space-y-1" aria-label="Dockerfile instructions and cache result">
          {result.map((r, i) => {
            const shown = i < done
            const isEdited = edited.has(r.ins.line)
            return (
              <li key={r.ins.line} className={cx('flex flex-wrap items-center gap-2 rounded-md border px-2 py-1', i === done - 1 ? 'border-accent' : 'border-line', r.ins.stage === 'runtime' && 'ml-3')}>
                <span className="w-6 text-right font-mono text-[11px] text-ink-3">{r.ins.line}</span>
                <code className="min-w-0 flex-1 truncate font-mono text-[12px] text-ink" style={noLig} title={r.ins.text}>{r.ins.text}</code>
                {!shown ? <Tag tone="muted" icon="…">pending</Tag> : r.cached ? <Tag tone="ok" icon="⟳">CACHED</Tag> : <Tag tone="warn" icon="⚙">rebuilt {r.ins.cost >= 1 ? `${r.ins.cost}s` : ''}</Tag>}
                {r.ins.layer ? <Tag tone="muted" icon="▦">layer</Tag> : <Tag tone="muted" icon="⌗">config</Tag>}
                {!r.ins.base && (
                  <Btn className="min-h-6 px-1.5 py-0 text-[11px]" pressed={isEdited} onClick={() => { setEdited(flip(edited, r.ins.line)); restart() }} aria-label={`Edit line ${r.ins.line}: ${r.ins.text}`}>
                    {isEdited ? '✎ edited' : '✎ edit'}
                  </Btn>
                )}
                {shown && !r.cached && <p className="basis-full pl-8 text-[11px] text-ink-3">why: {r.reason}</p>}
              </li>
            )
          })}
        </ol>
        <Narration title={done >= result.length ? `Build finished: ${fullTotal.toFixed(1)} s of work` : `Building… ${total.toFixed(1)} s so far`}>
          Instruction order is the whole trick: the first changed step and <i>everything after it in the same stage</i> rebuilds. Edit line 10 (<code>COPY . .</code>) or touch <code>main.go</code> and the slow <code>go mod download</code> stays cached; touch <code>go.mod</code> and it re-runs.
        </Narration>
        <div className="grid gap-2 @lg:grid-cols-2">
          <Region label="Image ghcr.io/example/hello (read-only layers)" tone="artifact">
            <ol className="flex flex-col-reverse gap-1" aria-label="Image layers, bottom first">
              {finalLayers.map((l) => (
                <li key={l.name}><NodeBox kind="artifact" dashed title={l.name} status={l.rebuilt && done >= result.length ? <Tag tone="warn" icon="↑">new digest</Tag> : <Tag tone="ok" icon="=">reused</Tag>} /></li>
              ))}
            </ol>
            <p className="mt-1.5 text-[11px] text-ink-3">The build stage (the full Go toolchain image, hundreds of MB) is not in the final image. Only changed layers are pushed and pulled.</p>
          </Region>
          <Region label="Containers = image + a thin writable layer" tone="workload">
            <ul className="space-y-1.5">
              {containers.map((c) => (
                <li key={c.id}>
                  <NodeBox kind="workload" title={`container ${c.id}`} sub={c.files.length ? `writable layer: ${c.files.join(', ')}` : 'writable layer: (empty)'}>
                    <div className="flex flex-wrap gap-1">
                      <Btn className="min-h-6 px-1.5 py-0 text-[11px]" onClick={() => setContainers(containers.map((x) => x.id === c.id ? { ...x, files: [...x.files, `/tmp/upload-${x.files.length + 1}`] } : x))}>write a file</Btn>
                      <Btn variant="danger" className="min-h-6 px-1.5 py-0 text-[11px]" onClick={() => setContainers(containers.filter((x) => x.id !== c.id))}>docker rm</Btn>
                    </div>
                  </NodeBox>
                </li>
              ))}
            </ul>
            <Btn className="mt-1.5 min-h-7 text-xs" onClick={() => setContainers([...containers, { id: `c${containers.length ? Number(containers[containers.length - 1].id.slice(1)) + 1 : 1}`, files: [] }])}>docker run (another)</Btn>
            <p className="mt-1.5 text-[11px] text-ink-3">All containers share the same image layers on disk (overlayfs lowerdirs). Writes go to each container's upperdir and vanish with <code>docker rm</code>; the image never changes. Keep data in volumes.</p>
          </Region>
        </div>
      </>
    ),
    side: (
      <ConfigPanel
        label="Dockerfile and build output"
        files={[
          { name: 'Dockerfile', lang: 'Dockerfile', code: dockerfile, mark: result.filter((r, i) => i < done && !r.cached).map((r) => r.ins.line), note: 'Highlighted: steps that re-ran in this build.' },
          { name: 'build output', lang: 'shell', code: log, mark: progress.map((p, i) => (p.includes('CACHED') ? -1 : i + 2)).filter((n) => n > 0), note: 'Abridged BuildKit progress output; timings illustrative.' },
          { name: '.dockerignore', lang: 'text', code: ['.git', ...(ignoreReadme ? ['README.md'] : []), '*.test', 'bin/'].join('\n') },
        ]}
      />
    ),
  }
}

export default function Containers() {
  const [view, setView] = useState<'isolation' | 'layers'>('isolation')
  const iso = useIsolation()
  const lay = useLayers()
  const v = view === 'isolation' ? iso : lay
  return (
    <Scenario
      title="Containers: namespaces, cgroups and image layers"
      intro={<>A container is <b>not</b> a small VM: it is a normal Linux process that the kernel gives its own <b>namespaces</b> (what it can see) and <b>cgroups</b> (what it can use), with a root filesystem assembled from read-only <b>image layers</b>.</>}
      controls={<div className="space-y-2"><Seg label="View" value={view} onChange={setView} options={[{ value: 'isolation', label: 'Namespaces + cgroups' }, { value: 'layers', label: 'Image layers + build cache' }]} />{v.controls}</div>}
      main={v.main}
      side={v.side}
      legend={<KindLegend kinds={[{ kind: 'workload', label: 'process / container' }, { kind: 'config', label: 'namespace' }, { kind: 'gate', label: 'cgroup limit' }, { kind: 'artifact', label: 'image layer (read-only)' }]} />}
      guide={[
        { try: <>Isolation: tick <code>--pid=host</code>, then <code>--network=host</code>.</>, observe: 'The container now sees every host process / shares the host\'s ports; lsns shows the host\'s namespace IDs for those types.', why: 'Isolation is per namespace type. Each flag removes one wall; the kernel is always shared.' },
        { try: 'Drag "memory the app allocates" past 128 MiB, then drag CPU past 0.5.', observe: 'Memory: OOM-kill, exit 137. CPU: no kill, just throttling.', why: 'Memory cannot be taken back once used, so the kernel kills; CPU time can simply be withheld. Size limits from measurements, and remember the Go GC does not know your limit unless you set GOMEMLIMIT.' },
        { try: <>Layers: with only <code>main.go</code> changed, press ▶ to build. Then tick <code>go.mod / go.sum</code>.</>, observe: <>The first build reuses <code>go mod download</code> (~18 s saved); the second re-runs it.</>, why: 'Copying the module files before the rest of the source puts the slow, rarely-changing step above the frequently-changing one.' },
        { try: <>Untick <code>.dockerignore lists README.md</code> and change only <code>README.md</code>.</>, observe: <>Line 10 <code>COPY . .</code> and the compile re-run for a docs edit.</>, why: 'COPY compares file checksums. Everything in the build context counts unless .dockerignore excludes it.' },
        { try: 'Click "write a file" in a container, docker run another, then docker rm the first.', observe: 'Each container has its own writable layer; removing it loses the file but the image is untouched.', why: 'Image = immutable layers; container = image + copy-on-write layer + a process. Treat containers as disposable.' },
      ]}
      assumptions={
        <ul>
          <li>Linux host with cgroup v2 and Docker Engine (containerd + runc) using the systemd cgroup driver; paths and IDs are illustrative.</li>
          <li>Docker always creates new mount, UTS, IPC, network and PID namespaces unless a <code>--*=host</code> flag is given; a user namespace only with rootless mode or <code>userns-remap</code>. The cgroup namespace is private by default on cgroup v2.</li>
          <li>The OOM killer picks a victim inside the cgroup; with a single-process container that is the app (exit 137). CPU throttling uses CFS bandwidth (<code>cpu.max</code> quota/period).</li>
          <li>Build model: BuildKit's cache rules — COPY/ADD compare file checksums (not mtimes), RUN compares only the command string, and a miss invalidates every later step of that stage. The Go build cache is not mounted here (a <code>RUN --mount=type=cache</code> would make recompiles incremental).</li>
          <li>The Dockerfile copies <code>go.sum</code>, i.e. assumes the module has dependencies; a stdlib-only module has no go.sum and should copy only <code>go.mod</code>. We assume a source change produces a different binary.</li>
          <li>Step durations are illustrative.</li>
        </ul>
      }
      docs={[
        { label: 'Docker: build cache invalidation', url: 'https://docs.docker.com/build/cache/invalidation/' },
        { label: 'Docker: optimize cache usage (order layers)', url: 'https://docs.docker.com/build/cache/optimize/' },
        { label: 'Docker: multi-stage builds', url: 'https://docs.docker.com/build/building/multi-stage/' },
        { label: 'Docker: resource constraints (--memory, --cpus)', url: 'https://docs.docker.com/engine/containers/resource_constraints/' },
        { label: 'Docker: storage drivers and layers', url: 'https://docs.docker.com/engine/storage/drivers/' },
        { label: 'namespaces(7)', url: 'https://man7.org/linux/man-pages/man7/namespaces.7.html' },
        { label: 'cgroups(7)', url: 'https://man7.org/linux/man-pages/man7/cgroups.7.html' },
        { label: 'Linux kernel: cgroup v2', url: 'https://docs.kernel.org/admin-guide/cgroup-v2.html' },
        { label: 'Distroless images', url: 'https://github.com/GoogleContainerTools/distroless' },
      ]}
    />
  )
}
