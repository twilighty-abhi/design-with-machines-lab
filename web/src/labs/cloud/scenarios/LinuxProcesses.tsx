/**
 * Linux processes — fork/exec, the process tree, signals (SIGTERM vs SIGKILL,
 * SIGSTOP/SIGCONT), zombies and reaping, orphans re-parented to PID 1, file
 * descriptors and binding a listening port.
 *
 * The whole world is derived by folding a list of actions over an initial
 * state, so the guided tour (a preset action list driven by the stepper) and
 * free play share one deterministic model.
 */
import { useMemo, useState } from 'react'
import { StepControls, useStepper } from '../../../viz/kit.tsx'
import { Btn, ConfigPanel, ControlBar, EventLog, KindLegend, Narration, NodeBox, Scenario, Seg, Tag, Toggle, cx, type Tone } from '../ui.tsx'
import { blockLines, goMain, linesWith } from '../snip.ts'

type PState = 'S' | 'T' | 'Z'
type Sig = 'SIGTERM' | 'SIGKILL' | 'SIGSTOP' | 'SIGCONT'
interface Fd { n: number; what: string; listen?: boolean }
interface Proc {
  pid: number
  ppid: number
  cmd: 'systemd' | 'supervisor' | 'hello'
  state: PState
  fds: Fd[]
  pendingTerm?: boolean
  /** Wait status once dead. */
  exit?: { text: string; shell: number }
}
interface Ev { text: string; tone?: Tone }
interface World {
  procs: Proc[]
  nextPid: number
  reaps: boolean
  handles: boolean
  log: Ev[]
  /** syscalls / commands for the latest action */
  trace: string[]
  title: string
  why: string
}
type Action =
  | { t: 'fork'; pid: number }
  | { t: 'exec'; pid: number }
  | { t: 'signal'; pid: number; sig: Sig }
  | { t: 'wait'; pid: number }
  | { t: 'reaps'; on: boolean }
  | { t: 'handles'; on: boolean }

const STDIO: Fd[] = [
  { n: 0, what: '/dev/null' },
  { n: 1, what: 'pipe:[journal]' },
  { n: 2, what: 'pipe:[journal]' },
]
const SOCKET: Fd = { n: 3, what: 'socket:[TCP *:8080 LISTEN]', listen: true }

function initial(): World {
  return {
    procs: [
      { pid: 1, ppid: 0, cmd: 'systemd', state: 'S', fds: [] },
      { pid: 812, ppid: 1, cmd: 'supervisor', state: 'S', fds: STDIO },
    ],
    nextPid: 4242,
    reaps: true,
    handles: true,
    log: [{ text: 'boot: systemd (PID 1) started supervisor (PID 812)' }],
    trace: ['$ ps -o pid,ppid,stat,cmd --forest'],
    title: 'A small process tree',
    why: 'Every process except PID 1 has a parent (PPID). A supervisor is a process whose job is to start and watch other processes.',
  }
}

function name(p: Proc) {
  return p.cmd === 'hello' ? '/usr/local/bin/hello' : p.cmd
}

/** Pure reducer. Returns a new world. */
function apply(w0: World, a: Action): World {
  const w: World = { ...w0, procs: w0.procs.map((p) => ({ ...p, fds: [...p.fds] })), log: [...w0.log], trace: [] }
  const get = (pid: number) => w.procs.find((p) => p.pid === pid)
  const log = (text: string, tone?: Tone) => w.log.push({ text, tone })

  const reap = (child: Proc, by: Proc) => {
    w.procs = w.procs.filter((p) => p !== child)
    w.trace.push(`${by.cmd}: wait4(-1, ...) = ${child.pid}   # ${child.exit?.text}`)
    log(`${by.cmd} (${by.pid}) reaped ${child.pid}: ${child.exit?.text}`, 'ok')
  }

  const die = (p: Proc, text: string, shell: number) => {
    p.state = 'Z'
    p.exit = { text, shell }
    p.pendingTerm = false
    const hadSocket = p.fds.some((f) => f.listen)
    p.fds = []
    log(`${p.pid} ${p.cmd} ${text}${hadSocket ? '; kernel closed its fds, :8080 is free again' : '; kernel closed its fds'}`, shell === 0 ? 'ok' : 'warn')
    // orphans → PID 1
    const kids = w.procs.filter((c) => c.ppid === p.pid)
    for (const c of kids) {
      c.ppid = 1
      log(`orphan ${c.pid} re-parented to PID 1`, 'warn')
    }
    const init = get(1)!
    for (const c of kids.filter((c) => c.state === 'Z')) reap(c, init)
    // notify parent
    const parent = get(p.ppid)
    if (!parent) return
    w.trace.push(`kernel: SIGCHLD → ${parent.pid} (${parent.cmd})`)
    if (parent.pid === 1 || (parent.cmd === 'supervisor' && w.reaps && parent.state !== 'Z')) reap(p, parent)
    else log(`${p.pid} is a zombie (Z): it is dead, but ${parent.cmd} (${parent.pid}) has not called wait()`, 'err')
  }

  switch (a.t) {
    case 'reaps':
      w.reaps = a.on
      w.title = a.on ? 'Supervisor reaps children' : 'Supervisor stops calling wait()'
      w.why = a.on ? 'On SIGCHLD the supervisor calls wait4() and the kernel releases the dead child\'s process-table entry.' : 'A buggy parent that never waits leaves dead children behind as zombies.'
      log(a.on ? 'supervisor now reaps children on SIGCHLD' : 'supervisor no longer calls wait()')
      return w
    case 'handles':
      w.handles = a.on
      w.title = a.on ? 'hello handles SIGTERM' : 'hello has no SIGTERM handler'
      w.why = a.on ? 'signal.NotifyContext turns SIGTERM into a cancelled context so main can drain and exit 0.' : 'Without a handler, SIGTERM takes its default action: terminate immediately, in-flight requests are cut.'
      log(a.on ? 'hello: signal.NotifyContext(..., SIGTERM)' : 'hello: no SIGTERM handler (default action)')
      return w
    case 'fork': {
      const p = get(a.pid)
      if (!p || p.state === 'Z' || p.pid === 1) return w0
      const c: Proc = { pid: w.nextPid++, ppid: p.pid, cmd: p.cmd, state: 'S', fds: p.fds.map((f) => ({ ...f })) }
      w.procs.push(c)
      w.trace.push(`${p.cmd}: clone(child_stack=NULL, flags=CLONE_CHILD_CLEARTID|CLONE_CHILD_SETTID|SIGCHLD) = ${c.pid}`, '$ ps -o pid,ppid,stat,cmd --forest')
      log(`fork(): ${p.pid} → child ${c.pid}, a copy of ${p.cmd} with copies of its fds`)
      w.title = `fork() created PID ${c.pid}`
      w.why = 'fork duplicates the calling process: same program, same memory (copy-on-write), copies of the file descriptors. Only the PID and PPID differ.'
      return w
    }
    case 'exec': {
      const p = get(a.pid)
      if (!p || p.state === 'Z' || p.cmd !== 'supervisor' || p.pid === 812) return w0
      p.cmd = 'hello'
      w.trace.push(`${p.pid}: execve("/usr/local/bin/hello", ["hello"], envp) = 0`)
      log(`exec: ${p.pid} now runs /usr/local/bin/hello (same PID)`)
      const holder = w.procs.find((q) => q !== p && q.state !== 'Z' && q.fds.some((f) => f.listen))
      if (holder) {
        w.trace.push(`hello: bind(3, {sin_port=htons(8080), sin_addr=0.0.0.0}, 16) = -1 EADDRINUSE`)
        log(`hello: listen tcp :8080: bind: address already in use (held by ${holder.pid})`, 'err')
        die(p, 'exited with status 1', 1)
        w.title = 'Port already in use'
        w.why = `Only one socket can listen on a given address:port (without SO_REUSEPORT). PID ${holder.pid} owns :8080, so the new hello fails and exits 1.`
      } else {
        p.fds.push({ ...SOCKET })
        w.trace.push('hello: socket(AF_INET6, SOCK_STREAM|SOCK_CLOEXEC|SOCK_NONBLOCK, IPPROTO_IP) = 3', 'hello: bind(3, [::]:8080) = 0', 'hello: listen(3, 4096) = 0', '$ ss -ltnp \'sport = :8080\'')
        log(`hello (${p.pid}) listening on :8080 (fd 3)`, 'ok')
        w.title = `exec replaced the program in PID ${p.pid}`
        w.why = 'execve keeps the PID, parent and (non close-on-exec) fds, but replaces code and memory with a new program. fork + exec is how every shell and supervisor starts programs.'
      }
      return w
    }
    case 'wait': {
      const p = get(a.pid)
      if (!p) return w0
      const zs = w.procs.filter((c) => c.ppid === p.pid && c.state === 'Z')
      for (const z of zs) reap(z, p)
      w.title = zs.length ? 'Zombies reaped' : 'Nothing to reap'
      w.why = 'wait()/waitpid() returns the child\'s exit status to the parent; only then does the kernel free its process-table entry.'
      return w
    }
    case 'signal': {
      const p = get(a.pid)
      if (!p || p.pid === 1) return w0
      w.trace.push(`$ kill -${a.sig.slice(3)} ${p.pid}`)
      if (p.state === 'Z') {
        log(`kill -${a.sig.slice(3)} ${p.pid}: no effect, a zombie is already dead`, 'warn')
        w.title = 'You cannot kill a zombie'
        w.why = 'A zombie has no code left to run. Only its parent calling wait() (or the parent dying, so PID 1 adopts and reaps it) removes it.'
        return w
      }
      if (a.sig === 'SIGKILL') {
        die(p, 'killed by SIGKILL (9)', 128 + 9)
        w.title = 'SIGKILL: no cleanup'
        w.why = 'SIGKILL cannot be caught, blocked or ignored. The process gets no chance to finish requests or flush data; the kernel still closes its fds.'
      } else if (a.sig === 'SIGSTOP') {
        p.state = 'T'
        log(`${p.pid} stopped (T)`)
        w.title = 'SIGSTOP: frozen, not dead'
        w.why = 'SIGSTOP (like SIGKILL) cannot be caught. The process keeps its memory and fds (the port stays bound) but gets no CPU.'
      } else if (a.sig === 'SIGCONT') {
        if (p.state !== 'T') {
          log(`${p.pid} was not stopped`)
        } else {
          p.state = 'S'
          log(`${p.pid} continued`)
          if (p.pendingTerm) {
            log(`${p.pid}: pending SIGTERM delivered now`)
            terminate(p)
          }
        }
        w.title = 'SIGCONT resumes'
        w.why = 'Signals that arrived while stopped and have a handler stay pending until the process runs again.'
      } else {
        terminate(p)
      }
      return w
    }
  }

  function terminate(p: Proc) {
    const handled = p.cmd === 'hello' && w.handles
    if (handled && p.state === 'T') {
      p.pendingTerm = true
      log(`${p.pid}: SIGTERM pending (process is stopped)`, 'warn')
      w.title = 'SIGTERM pending'
      w.why = 'The handler cannot run while the process is stopped; send SIGCONT.'
      return
    }
    if (handled) {
      log(`hello (${p.pid}): SIGTERM: draining connections → srv.Shutdown → bye`)
      die(p, 'exited with status 0', 0)
      w.title = 'SIGTERM: graceful shutdown'
      w.why = 'SIGTERM can be caught. hello stops accepting, finishes in-flight requests via http.Server.Shutdown, and exits 0. This is what docker stop and the kubelet send first.'
    } else {
      die(p, 'killed by SIGTERM (15)', 128 + 15)
      w.title = 'SIGTERM default action'
      w.why = 'With no handler, SIGTERM terminates the process at once, just like an uncaught crash: no draining.'
    }
  }
}

const TOUR: Action[] = [
  { t: 'fork', pid: 812 },
  { t: 'exec', pid: 4242 },
  { t: 'fork', pid: 812 },
  { t: 'exec', pid: 4243 },
  { t: 'signal', pid: 4242, sig: 'SIGTERM' },
  { t: 'reaps', on: false },
  { t: 'fork', pid: 812 },
  { t: 'exec', pid: 4244 },
  { t: 'signal', pid: 4244, sig: 'SIGKILL' },
  { t: 'wait', pid: 812 },
  { t: 'reaps', on: true },
  { t: 'fork', pid: 812 },
  { t: 'exec', pid: 4245 },
  { t: 'signal', pid: 812, sig: 'SIGKILL' },
]

function stat(p: Proc) {
  return p.state === 'Z' ? 'Z' : p.state === 'T' ? 'T' : 'S'
}
const stateTag = (p: Proc) =>
  p.state === 'Z' ? <Tag tone="err" icon="☠">zombie</Tag> : p.state === 'T' ? <Tag tone="warn" icon="❚❚">stopped</Tag> : <Tag tone="ok" icon="●">sleeping</Tag>

function psOutput(w: World) {
  const rows: string[] = ['    PID    PPID STAT CMD']
  const walk = (pid: number, depth: number) => {
    const p = w.procs.find((q) => q.pid === pid)!
    const cmd = p.state === 'Z' ? `[${p.cmd}] <defunct>` : name(p)
    rows.push(`${String(p.pid).padStart(7)} ${String(p.ppid).padStart(7)} ${stat(p).padEnd(4)} ${depth ? ' '.repeat((depth - 1) * 4) + ' \\_ ' : ''}${cmd}`)
    w.procs.filter((c) => c.ppid === pid).forEach((c) => walk(c.pid, depth + 1))
  }
  walk(1, 0)
  return rows.join('\n')
}

export default function LinuxProcesses() {
  const [mode, setMode] = useState<'tour' | 'free'>('tour')
  const [free, setFree] = useState<Action[]>([])
  const [sel, setSel] = useState(812)
  const st = useStepper(TOUR.length + 1, 1800)
  const actions = mode === 'tour' ? TOUR.slice(0, st.index) : free
  const world = useMemo(() => actions.reduce(apply, initial()), [actions])
  const selected = world.procs.find((p) => p.pid === sel) ?? world.procs.find((p) => p.pid === 812) ?? world.procs[0]
  const lastTour = mode === 'tour' ? TOUR[st.index - 1] : undefined
  const focusPid = lastTour && 'pid' in lastTour ? lastTour.pid : mode === 'free' ? selected.pid : undefined

  const act = (a: Action) => {
    if (mode === 'tour') {
      // continue from the tour's current state in free play
      setFree([...TOUR.slice(0, st.index), a])
      setMode('free')
      st.setPlaying(false)
    } else setFree((f) => [...f, a])
  }

  const children = (pid: number) => world.procs.filter((p) => p.ppid === pid)
  const renderTree = (pid: number, depth: number): React.ReactNode => {
    const p = world.procs.find((q) => q.pid === pid)
    if (!p) return null
    const kids = children(pid)
    return (
      <li key={p.pid} className={cx(depth > 0 && 'border-l border-dashed border-line pl-3')}>
        <NodeBox
          kind={p.cmd === 'systemd' ? 'control' : 'workload'}
          title={<>{p.pid} · {p.state === 'Z' ? `[${p.cmd}] <defunct>` : name(p)}</>}
          sub={<>PPID {p.ppid || '—'} · STAT {stat(p)}{p.exit ? ` · ${p.exit.text} (shell $? = ${p.exit.shell})` : ''}</>}
          status={stateTag(p)}
          active={p.pid === selected.pid}
          dim={p.state === 'Z'}
          dashed={p.state === 'Z'}
          onClick={() => setSel(p.pid)}
          ariaLabel={`Select PID ${p.pid} ${p.cmd}, state ${p.state === 'Z' ? 'zombie' : p.state === 'T' ? 'stopped' : 'sleeping'}${p.pid === selected.pid ? ', selected' : ''}`}
          className={p.pid === focusPid ? 'ring-1 ring-accent/50' : undefined}
        >
          {p.fds.length > 0 && (
            <ul className="flex flex-wrap gap-1" aria-label={`File descriptors of ${p.pid}`}>
              {p.fds.map((f) => (
                <li key={f.n} className={cx('rounded border px-1 font-mono text-[10px]', f.listen ? 'border-[var(--e-chan)] text-ink' : 'border-line text-ink-3')}>
                  {f.n}→{f.what}
                </li>
              ))}
            </ul>
          )}
        </NodeBox>
        {kids.length > 0 && <ul className="mt-1.5 space-y-1.5 pl-3">{kids.map((k) => renderTree(k.pid, depth + 1))}</ul>}
      </li>
    )
  }

  const canSignal = selected.pid !== 1 && selected.state !== 'Z'
  const port = world.procs.find((p) => p.state !== 'Z' && p.fds.some((f) => f.listen))
  const fdList = selected.state === 'Z' ? '(zombie: no open fds)' : selected.pid === 1 ? '(omitted)' : selected.fds.map((f) => `lrwx------ 1 app app 64 ${f.n} -> ${f.what.replace('[TCP *:8080 LISTEN]', '[48211]').replace('pipe:[journal]', 'pipe:[30117]')}`).join('\n')
  const terminal = [
    world.trace.length ? world.trace.join('\n') : '$ ps -o pid,ppid,stat,cmd --forest',
    '',
    '$ ps -o pid,ppid,stat,cmd --forest',
    psOutput(world),
    '',
    `$ ls -l /proc/${selected.pid}/fd`,
    fdList,
    '',
    "$ ss -ltnp 'sport = :8080'",
    port ? `LISTEN 0 4096 *:8080 *:* users:(("hello",pid=${port.pid},fd=3))` : '(no listener on :8080)',
  ].join('\n')

  const goMarks = [...linesWith(goMain, 'NotifyContext', '<-ctx.Done()'), ...blockLines(goMain, 'shutdownCtx, cancel', 'log.Print("bye")'), ...linesWith(goMain, 'net.Listen(')]

  return (
    <Scenario
      title="Linux processes: fork, exec, signals, zombies"
      intro={<>A <code>supervisor</code> process starts copies of the <code>hello</code> web server. Click a process to select it, then fork, exec or send it signals. The terminal panel shows the syscalls and the commands you would use to inspect the same state on a real machine.</>}
      controls={
        <div className="space-y-2">
          <ControlBar>
            <Seg label="Mode" value={mode} onChange={(m) => { setMode(m); if (m === 'free' && free.length === 0) setFree(TOUR.slice(0, st.index)) }} options={[{ value: 'tour', label: 'Guided tour' }, { value: 'free', label: 'Free play' }]} />
            {mode === 'tour' ? <StepControls s={st} label="Tour steps" /> : <Btn onClick={() => { setFree([]); setSel(812) }}>⟲ Reset</Btn>}
          </ControlBar>
          <ControlBar>
            <span className="text-xs font-medium text-ink-3">Selected: <span className="font-mono text-ink">{selected.pid} {selected.cmd}</span></span>
            <Btn onClick={() => act({ t: 'fork', pid: selected.pid })} disabled={selected.pid === 1 || selected.state === 'Z'}>fork()</Btn>
            <Btn onClick={() => act({ t: 'exec', pid: selected.pid })} disabled={!(selected.cmd === 'supervisor' && selected.pid !== 812 && selected.state !== 'Z')} title="exec /usr/local/bin/hello in a forked child">exec hello</Btn>
            <Btn onClick={() => act({ t: 'signal', pid: selected.pid, sig: 'SIGTERM' })} disabled={!canSignal}>SIGTERM (15)</Btn>
            <Btn variant="danger" onClick={() => act({ t: 'signal', pid: selected.pid, sig: 'SIGKILL' })} disabled={!canSignal}>SIGKILL (9)</Btn>
            <Btn onClick={() => act({ t: 'signal', pid: selected.pid, sig: 'SIGSTOP' })} disabled={!canSignal || selected.state === 'T'}>SIGSTOP</Btn>
            <Btn onClick={() => act({ t: 'signal', pid: selected.pid, sig: 'SIGCONT' })} disabled={selected.state !== 'T'}>SIGCONT</Btn>
            <Btn onClick={() => act({ t: 'wait', pid: selected.pid })} disabled={!world.procs.some((c) => c.ppid === selected.pid && c.state === 'Z')} title="parent calls wait()">wait()</Btn>
          </ControlBar>
          <ControlBar>
            <Toggle label="supervisor calls wait() on SIGCHLD" checked={world.reaps} onChange={(on) => act({ t: 'reaps', on })} />
            <Toggle label={<>hello handles SIGTERM (<code className="font-mono text-xs">signal.NotifyContext</code>)</>} checked={world.handles} onChange={(on) => act({ t: 'handles', on })} />
          </ControlBar>
          {selected.pid === 1 && <p className="text-xs text-ink-3">PID 1 (init) is not signalable in this model: the kernel only delivers signals to PID 1 that it has installed handlers for.</p>}
        </div>
      }
      main={
        <>
          <Narration title={world.title}>{world.why}</Narration>
          <ul className="space-y-1.5" aria-label="Process tree">{renderTree(1, 0)}</ul>
          <EventLog events={world.log} />
        </>
      }
      side={
        <ConfigPanel
          label="Terminal and code"
          files={[
            { name: 'terminal', lang: 'shell', code: terminal, mark: [1, ...(world.trace.length > 1 ? Array.from({ length: world.trace.length - 1 }, (_, i) => i + 2) : [])], note: 'Output reconstructed from the model; PIDs, inode numbers and syscall arguments are illustrative.' },
            { name: 'main.go', lang: 'go', code: goMain, mark: goMarks, note: <>Compiles with Go 1.27. Highlighted: catching SIGTERM and draining with <code>http.Server.Shutdown</code>.</> },
          ]}
        />
      }
      legend={<KindLegend kinds={[{ kind: 'control', label: 'init (PID 1)' }, { kind: 'workload', label: 'process' }, { kind: 'network', label: 'listening socket fd (teal border)' }]} />}
      guide={[
        { try: <>Free play: select <code>supervisor</code>, click <b>fork()</b>, select the new child, click <b>exec hello</b>.</>, observe: 'The child keeps its PID across exec but its program changes, and it gains fd 3: a listening socket on :8080.', why: 'Starting a program on Unix is two steps: fork (clone the caller) then execve (replace the program).' },
        { try: <>Fork and exec a <i>second</i> hello.</>, observe: 'It exits with status 1: bind: address already in use.', why: 'One listening socket per address:port. That is why two copies of a server on one host need different ports (or a container each, with its own network namespace).' },
        { try: <>Send <b>SIGTERM</b> to a hello, then untick "handles SIGTERM" and try again on another.</>, observe: 'With the handler it exits 0 after draining; without it the shell sees $? = 143 (128+15).', why: 'SIGTERM is a polite request that programs can catch. Kubernetes and docker stop send SIGTERM, wait a grace period, then SIGKILL.' },
        { try: <>Untick "supervisor calls wait()", then SIGKILL a hello.</>, observe: 'The process becomes Z (<defunct>) and stays. Sending it more signals does nothing. Click wait() on the supervisor to reap it.', why: 'A zombie is just an exit status waiting to be collected; it holds a PID but no memory or fds.' },
        { try: <>SIGKILL the <code>supervisor</code> itself.</>, observe: 'Its children are re-parented to PID 1, which reaps any zombies.', why: 'In a container your program is often PID 1 and inherits this reaping duty; tiny inits like tini (docker run --init) exist for that.' },
      ]}
      assumptions={
        <>
          <ul>
            <li>One host, one PID namespace. PIDs start at 4242 for readability; real PIDs are allocated sequentially and wrap at <code>/proc/sys/kernel/pid_max</code>.</li>
            <li>STAT shows only S (sleeping), T (stopped) and Z (zombie); an idle server mostly sleeps waiting on epoll. R (running) is too brief to show.</li>
            <li>Only fds 0–3 are shown. A Go program also opens runtime fds (e.g. the epoll instance); they are omitted. Go opens files and sockets with close-on-exec.</li>
            <li>fork() here is the glibc call (shown as <code>clone(...)</code> in strace). Go's <code>os/exec</code> starts children with an equivalent clone + execve.</li>
            <li>Exit codes: shells report death-by-signal as 128 + signal number (137 for SIGKILL, 143 for SIGTERM).</li>
            <li>PID 1 of a PID namespace only receives signals it has a handler for (SIGKILL/SIGSTOP from an ancestor namespace still apply). A shell script as PID 1 in a container may therefore ignore <code>docker stop</code>'s SIGTERM until the SIGKILL after the timeout.</li>
          </ul>
        </>
      }
      docs={[
        { label: 'signal(7): standard signals and default actions', url: 'https://man7.org/linux/man-pages/man7/signal.7.html' },
        { label: 'fork(2)', url: 'https://man7.org/linux/man-pages/man2/fork.2.html' },
        { label: 'execve(2)', url: 'https://man7.org/linux/man-pages/man2/execve.2.html' },
        { label: 'wait(2): zombies and reaping', url: 'https://man7.org/linux/man-pages/man2/wait.2.html' },
        { label: 'pid_namespaces(7): PID 1 and signals', url: 'https://man7.org/linux/man-pages/man7/pid_namespaces.7.html' },
        { label: 'proc_pid_fd(5): /proc/pid/fd', url: 'https://man7.org/linux/man-pages/man5/proc_pid_fd.5.html' },
        { label: 'Go os/signal package', url: 'https://pkg.go.dev/os/signal' },
        { label: 'Go net/http Server.Shutdown', url: 'https://pkg.go.dev/net/http#Server.Shutdown' },
      ]}
    />
  )
}
