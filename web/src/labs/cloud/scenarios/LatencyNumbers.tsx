/**
 * Latency numbers — Jeff Dean's "numbers every programmer should know"
 * (~2012 figures, as published in the widely shared gist) on a log scale,
 * with a linear-scale toggle, a "scale to human time" toggle and an
 * A-vs-B ratio comparison.
 */
import { useState } from 'react'
import { Btn, ConfigPanel, ControlBar, KindLegend, Narration, Scenario, Seg, Tag, Toggle, cx, kindColor, kindGlyph, noLig, type Kind } from '../ui.tsx'

interface Row { id: string; label: string; ns: number; cat: 'CPU' | 'Memory' | 'Storage' | 'Network'; note?: string }
const ROWS: Row[] = [
  { id: 'l1', label: 'L1 cache reference', ns: 0.5, cat: 'CPU' },
  { id: 'branch', label: 'Branch mispredict', ns: 5, cat: 'CPU' },
  { id: 'l2', label: 'L2 cache reference', ns: 7, cat: 'CPU' },
  { id: 'mutex', label: 'Mutex lock/unlock', ns: 25, cat: 'CPU', note: 'uncontended' },
  { id: 'ram', label: 'Main memory reference', ns: 100, cat: 'Memory' },
  { id: 'compress', label: 'Compress 1 KB (Zippy/Snappy)', ns: 3_000, cat: 'CPU' },
  { id: 'send1k', label: 'Send 1 KB over 1 Gbps', ns: 10_000, cat: 'Network' },
  { id: 'ssd4k', label: 'Read 4 KB randomly from SSD', ns: 150_000, cat: 'Storage' },
  { id: 'mem1m', label: 'Read 1 MB sequentially from memory', ns: 250_000, cat: 'Memory' },
  { id: 'dcrtt', label: 'Round trip within same datacenter', ns: 500_000, cat: 'Network' },
  { id: 'ssd1m', label: 'Read 1 MB sequentially from SSD', ns: 1_000_000, cat: 'Storage' },
  { id: 'seek', label: 'Disk seek (spinning disk)', ns: 10_000_000, cat: 'Storage' },
  { id: 'disk1m', label: 'Read 1 MB sequentially from disk', ns: 20_000_000, cat: 'Storage' },
  { id: 'wan', label: 'Packet CA → Netherlands → CA', ns: 150_000_000, cat: 'Network', note: 'cross-continent round trip' },
]
const catKind: Record<Row['cat'], Kind> = { CPU: 'control', Memory: 'var', Storage: 'state', Network: 'network' }

/** Log axis from 0.1 ns to 1 s (10 decades). */
const LOG_MIN = -1
const LOG_MAX = 9
const pctLog = (ns: number) => ((Math.log10(ns) - LOG_MIN) / (LOG_MAX - LOG_MIN)) * 100
const MAX_NS = 150_000_000
const pctLin = (ns: number) => (ns / MAX_NS) * 100

function fmtNs(ns: number) {
  if (ns < 1_000) return `${ns} ns`
  if (ns < 1_000_000) return `${+(ns / 1_000).toPrecision(3)} µs`
  if (ns < 1_000_000_000) return `${+(ns / 1_000_000).toPrecision(3)} ms`
  return `${+(ns / 1e9).toPrecision(3)} s`
}
/** Human scale: 1 ns → 1 s. */
function fmtHuman(ns: number) {
  const s = ns
  if (s < 60) return `${+s.toPrecision(3)} s`
  if (s < 3600) return `${+(s / 60).toPrecision(2)} min`
  if (s < 86_400) return `${+(s / 3600).toPrecision(2)} h`
  if (s < 86_400 * 60) return `${+(s / 86_400).toPrecision(2)} days`
  if (s < 86_400 * 365 * 2) return `${+(s / (86_400 * 30.4)).toPrecision(2)} months`
  return `${+(s / (86_400 * 365)).toPrecision(2)} years`
}
const TICKS = [0.1, 1, 10, 100, 1e3, 1e4, 1e5, 1e6, 1e7, 1e8, 1e9]
const tickLabel = (ns: number, human: boolean) =>
  human ? fmtHuman(ns).replace(/\.0(?= )/, '') : ns < 1 ? '0.1 ns' : fmtNs(ns)

export default function LatencyNumbers() {
  const [scale, setScale] = useState<'log' | 'linear'>('log')
  const [human, setHuman] = useState(false)
  const [a, setA] = useState('ram')
  const [b, setB] = useState('dcrtt')
  const [pickFor, setPickFor] = useState<'a' | 'b'>('b')
  const ra = ROWS.find((r) => r.id === a)!
  const rb = ROWS.find((r) => r.id === b)!
  const ratio = rb.ns / ra.ns
  const fmt = human ? fmtHuman : fmtNs
  const pct = scale === 'log' ? pctLog : pctLin

  const pick = (id: string) => {
    if (pickFor === 'a') { setA(id); setPickFor('b') } else { setB(id); setPickFor('a') }
  }

  const ratioText = ratio >= 1 ? `${ratio >= 100 ? Math.round(ratio).toLocaleString('en-US') : +ratio.toPrecision(2)}× slower` : `${(1 / ratio) >= 100 ? Math.round(1 / ratio).toLocaleString('en-US') : +(1 / ratio).toPrecision(2)}× faster`

  const commands = `# Measure network round trips yourself
$ ping -c 5 example.com
# "rtt min/avg/max/mdev" is the round-trip time

# Connection setup costs at least one RTT (TCP), plus TLS:
$ curl -o /dev/null -s -w 'connect: %{time_connect}s  tls: %{time_appconnect}s\\n' https://example.com/

# Go: benchmark your own code instead of trusting tables
$ go test -bench=. -benchmem ./...`

  return (
    <Scenario
      title="Latency numbers every programmer should know"
      intro={<>Approximate <b>orders of magnitude</b> for common operations. A main-memory read and a cross-continent round trip differ by about a million times, which is why system design is mostly about avoiding the slow rows: caching, batching and keeping data close.</>}
      controls={
        <ControlBar>
          <Seg label="Scale" value={scale} onChange={setScale} options={[{ value: 'log', label: 'Log' }, { value: 'linear', label: 'Linear' }]} />
          <Toggle label="Scale to human time (1 ns → 1 s)" checked={human} onChange={setHuman} />
          <Seg label="Click a row to set" value={pickFor} onChange={setPickFor} options={[{ value: 'a', label: 'A (baseline)' }, { value: 'b', label: 'B' }]} />
        </ControlBar>
      }
      main={
        <>
          <Narration title={`${rb.label} vs ${ra.label}`}>
            B takes <b>{fmt(rb.ns)}</b>, A takes <b>{fmt(ra.ns)}</b>: B is about <b>{ratioText}</b>.
            {human && <> On the human scale, if an L1 hit took half a second, a cross-continent round trip would take almost five years.</>}
          </Narration>
          <div className="rounded-lg border border-line bg-surface p-2" role="group" aria-label={`Latency chart, ${scale} scale`}>
            <div className="grid grid-cols-1 gap-x-2 @md:grid-cols-[minmax(0,10rem)_minmax(0,1fr)] @2xl:grid-cols-[minmax(0,15rem)_minmax(0,1fr)]">
              <div className="hidden @md:block" />
              <div className="relative mb-1 h-8 border-b border-line text-[10px] text-ink-3">
                {scale === 'log'
                  ? TICKS.map((t, i) => (
                      <span key={t} className={cx('absolute bottom-0.5 whitespace-nowrap font-mono', i === TICKS.length - 1 ? '-translate-x-full' : '-translate-x-1/2', (i - 1) % 3 !== 0 && (human ? 'hidden' : 'hidden @2xl:inline'))} style={{ left: `${pctLog(t)}%`, ...noLig }}>
                        {i === 0 ? '' : tickLabel(t, human)}
                      </span>
                    ))
                  : [0, 50e6, 100e6, 150e6].map((t) => (
                      <span key={t} className="absolute bottom-0.5 -translate-x-1/2 whitespace-nowrap font-mono" style={{ left: `${pctLin(t)}%` }}>
                        {t === 0 ? '0' : fmt(t)}
                      </span>
                    ))}
              </div>
              {ROWS.map((r) => {
                const isA = r.id === a
                const isB = r.id === b
                const w = Math.max(pct(r.ns), 0)
                return (
                  <div key={r.id} className="contents">
                    <button
                      type="button"
                      onClick={() => pick(r.id)}
                      aria-label={`${r.label}: ${fmtNs(r.ns)}${human ? `, human scale ${fmtHuman(r.ns)}` : ''}. Set as ${pickFor === 'a' ? 'A' : 'B'}`}
                      aria-pressed={isA || isB}
                      className={cx('flex min-w-0 items-center gap-1 truncate rounded px-1 py-0.5 text-left text-xs hover:bg-surface-2', isA || isB ? 'font-semibold text-ink' : 'text-ink-2')}
                    >
                      <span aria-hidden style={{ color: kindColor[catKind[r.cat]] }}>{kindGlyph[catKind[r.cat]]}</span>
                      <span className="truncate">{r.label}</span>
                      {isA && <Tag tone="info" icon="A">base</Tag>}
                      {isB && <Tag tone="info" icon="B">cmp</Tag>}
                    </button>
                    <div className="relative my-0.5 h-5">
                      {scale === 'log' && TICKS.map((t) => <span key={t} aria-hidden className="absolute inset-y-0 border-l border-line/60" style={{ left: `${pctLog(t)}%` }} />)}
                      <div
                        className="absolute inset-y-1 left-0 rounded-sm transition-[width] duration-500"
                        style={{ width: `${Math.max(w, 0.4)}%`, background: kindColor[catKind[r.cat]], opacity: isA || isB ? 1 : 0.6 }}
                      />
                      <span className="absolute inset-y-0 my-auto flex h-4 items-center whitespace-nowrap rounded bg-surface/85 px-1 font-mono text-[10px] text-ink" style={{ left: `min(calc(${w}% + 2px), calc(100% - 4.5rem))`, ...noLig }}>
                        {fmt(r.ns)}
                      </span>
                    </div>
                  </div>
                )
              })}
            </div>
          </div>
          {scale === 'linear' && (
            <p className="text-xs text-ink-2"><Tag tone="warn">linear</Tag> On a linear axis everything below about a millisecond is an invisible sliver next to the WAN round trip. That is why these numbers are always shown on a log scale.</p>
          )}
          <div className="grid gap-3 @3xl:grid-cols-2">
            <div className="rounded-lg border border-line p-3 text-sm text-ink-2">
              <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-ink-3">Rules of thumb</div>
              <ul className="ml-4 list-disc space-y-1">
                <li>Memory is ~100× slower than L1; a datacenter round trip is ~5,000× slower than memory.</li>
                <li>A cross-continent round trip (~150 ms) is bounded by the speed of light in fibre; no hardware upgrade removes it.</li>
                <li>N sequential network calls cost N round trips. Batch, parallelize or cache.</li>
                <li>Sequential reads are far cheaper than random ones on every storage medium.</li>
              </ul>
            </div>
            <ConfigPanel files={[{ name: 'measure.sh', lang: 'shell', code: commands, note: 'Your numbers will differ: these are orders of magnitude, not benchmarks.' }]} />
            <div><Btn onClick={() => { setA('ram'); setB('dcrtt'); setPickFor('b'); setHuman(false); setScale('log') }}>⟲ Reset comparison</Btn></div>
        </div>
        </>
      }
      legend={<KindLegend kinds={[{ kind: 'control', label: 'CPU' }, { kind: 'var', label: 'Memory' }, { kind: 'state', label: 'Storage' }, { kind: 'network', label: 'Network' }]} />}
      guide={[
        { try: <>Set A = <b>Main memory reference</b> and B = <b>Round trip within same datacenter</b>.</>, observe: 'About 5,000× slower.', why: 'A network call to a "fast" cache in the same datacenter still costs thousands of memory reads. In-process caches beat remote caches for hot data.' },
        { try: <>Switch the scale to <b>Linear</b>.</>, observe: 'Only the disk rows and the WAN round trip are visible.', why: 'Latencies span 9 orders of magnitude. Log scales show ratios; linear scales hide everything small.' },
        { try: <>Turn on <b>Scale to human time</b>.</>, observe: 'An L1 hit is half a second; a disk seek is months; a cross-continent round trip is years.', why: 'Human time makes the gaps intuitive: you would never wait years for a value you could fetch in seconds.' },
        { try: <>Compare <b>Read 4 KB randomly from SSD</b> with <b>Disk seek</b>.</>, observe: 'SSDs are roughly 60× faster for random access.', why: 'Spinning disks move a physical head; SSDs have no seek. Data layout and indexes matter most on slow media.' },
      ]}
      assumptions={
        <ul>
          <li>Figures are the ~2012 numbers attributed to Jeff Dean (originally Peter Norvig), as listed in the widely shared gist. They are <b>approximate orders of magnitude</b>, not measurements of any particular machine.</li>
          <li>Hardware has moved since: modern NVMe SSDs serve random 4 KB reads in tens of microseconds and networks are faster. Colin Scott's interactive page extrapolates the numbers by year. Speed-of-light-bound round trips have not changed.</li>
          <li>"Human time" multiplies every value by 10⁹ (1 ns → 1 s); months are 30.4 days.</li>
          <li>Uncontended mutex cost; contended locks can be orders of magnitude slower.</li>
        </ul>
      }
      docs={[
        { label: 'Latency numbers every programmer should know (gist, Jeff Dean)', url: 'https://gist.github.com/jboner/2841832' },
        { label: 'Colin Scott: interactive latency numbers by year', url: 'https://colin-scott.github.io/personal_website/research/interactive_latency.html' },
        { label: 'Go testing: benchmarks', url: 'https://pkg.go.dev/testing#hdr-Benchmarks' },
      ]}
    />
  )
}
