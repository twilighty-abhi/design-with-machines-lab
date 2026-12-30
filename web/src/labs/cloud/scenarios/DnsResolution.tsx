/**
 * DNS resolution — a stub resolver asks a recursive resolver, which walks
 * root → TLD → authoritative servers and caches every answer for its TTL.
 * A simulated clock lets you repeat lookups and watch TTLs expire.
 */
import { useState } from 'react'
import { StepControls, useStepper } from '../../../viz/kit.tsx'
import { Btn, ConfigPanel, ControlBar, KindLegend, Narration, Num, Scenario, Seg, SeqDiagram, Tag, cx, noLig, type SeqMsg } from '../ui.tsx'

type Name = 'www.example.com' | 'api.example.com' | 'www.example.org'
const NAMES: Name[] = ['www.example.com', 'api.example.com', 'www.example.org']
const A_REC: Record<Name, { ip: string; ttl: number }> = {
  'www.example.com': { ip: '203.0.113.10', ttl: 300 },
  'api.example.com': { ip: '203.0.113.20', ttl: 60 },
  'www.example.org': { ip: '203.0.113.30', ttl: 300 },
}
const TLD_NS: Record<string, string> = { com: 'a.gtld-servers.net.', org: 'a0.org.afilias-nst.info.' }
const ZONE_NS = 'ns1.dns-provider.example.'
const DELEG_TTL = 172800 // 2 days, typical for TLD and second-level delegations
/** Round trips in ms from the recursive resolver (stub ↔ resolver is on the LAN/ISP). */
const RTT = { stub: 10, root: 25, tld: 30, auth: 40 }

interface Entry { key: string; value: string; ttl: number; at: number }
interface Msg extends SeqMsg { note2: string }
interface Lookup { name: Name; at: number; msgs: Msg[]; ms: number; kind: 'cold' | 'partial' | 'cache' }
interface State { clock: number; cache: Record<string, Entry>; last?: Lookup; history: Lookup[] }

const zoneOf = (n: Name) => n.split('.').slice(1).join('.')
const tldOf = (n: Name) => n.split('.').slice(-1)[0]
const fresh = (e: Entry | undefined, now: number) => !!e && now < e.at + e.ttl
const left = (e: Entry, now: number) => Math.max(0, e.at + e.ttl - now)

function resolve(st: State, name: Name): State {
  const now = st.clock
  const cache = { ...st.cache }
  const msgs: Msg[] = []
  let ms = RTT.stub
  const zone = zoneOf(name)
  const tld = tldOf(name)
  msgs.push({ from: 0, to: 1, label: `A? ${name}`, detail: 'recursion desired', kind: 'req', note2: 'Your OS stub resolver (e.g. systemd-resolved, or Go\'s resolver) asks the configured recursive resolver and expects a final answer.' })
  const aKey = `${name} A`
  let kind: Lookup['kind'] = 'cold'
  if (fresh(cache[aKey], now)) {
    kind = 'cache'
    msgs.push({ from: 1, to: 0, label: `${name}. ${left(cache[aKey], now)} A ${A_REC[name].ip}`, detail: 'from cache, TTL counting down', kind: 'state', note2: `Cache hit: the resolver answers immediately with the remaining TTL (${left(cache[aKey], now)} s). No root, TLD or authoritative traffic.` })
  } else {
    const zKey = `${zone}. NS`
    const tKey = `${tld}. NS`
    if (!fresh(cache[zKey], now)) {
      if (!fresh(cache[tKey], now)) {
        msgs.push({ from: 1, to: 2, label: `A? ${name}`, detail: 'to a root server', kind: 'req', note2: 'Nothing useful is cached, so the resolver starts at a root server (it knows their addresses from its built-in root hints).' })
        msgs.push({ from: 2, to: 1, label: `referral: ${tld}. NS ${TLD_NS[tld]}`, detail: `TTL ${DELEG_TTL} (+ glue A records)`, kind: 'network', note2: `The root does not know the answer; it refers the resolver to the .${tld} TLD servers. The resolver caches this delegation for 2 days.` })
        cache[tKey] = { key: tKey, value: TLD_NS[tld], ttl: DELEG_TTL, at: now }
        ms += RTT.root
      } else kind = 'partial'
      msgs.push({ from: 1, to: 3, label: `A? ${name}`, detail: `to ${TLD_NS[tld]}`, kind: 'req', note2: `The resolver asks a .${tld} TLD server${kind === 'partial' ? ' (it already had the TLD delegation cached, so the root was skipped)' : ''}.` })
      msgs.push({ from: 3, to: 1, label: `referral: ${zone}. NS ${ZONE_NS}`, detail: `TTL ${DELEG_TTL}`, kind: 'network', note2: `The TLD knows which name servers are authoritative for ${zone} and refers the resolver there.` })
      cache[zKey] = { key: zKey, value: ZONE_NS, ttl: DELEG_TTL, at: now }
      ms += RTT.tld
    } else kind = 'partial'
    msgs.push({ from: 1, to: 4, label: `A? ${name}`, detail: `to ${ZONE_NS}`, kind: 'req', note2: `The resolver asks the authoritative server for ${zone}${kind === 'partial' && msgs.length === 1 ? ' directly: the zone delegation was still cached' : ''}.` })
    msgs.push({ from: 4, to: 1, label: `${name}. ${A_REC[name].ttl} A ${A_REC[name].ip}`, detail: 'flags: aa (authoritative answer)', kind: 'state', note2: `The zone owner chose a TTL of ${A_REC[name].ttl} s: how long anyone may cache this answer. Short TTLs allow fast changes; long TTLs mean fewer lookups.` })
    cache[aKey] = { key: aKey, value: A_REC[name].ip, ttl: A_REC[name].ttl, at: now }
    ms += RTT.auth
    msgs.push({ from: 1, to: 0, label: `${name}. ${A_REC[name].ttl} A ${A_REC[name].ip}`, detail: 'answer, now cached', kind: 'state', note2: `The resolver returns the answer to the stub and keeps it for ${A_REC[name].ttl} s.` })
  }
  const lk: Lookup = { name, at: now, msgs, ms, kind }
  return { clock: now, cache, last: lk, history: [...st.history, lk].slice(-6) }
}

function fmtDur(s: number) {
  if (s < 120) return `${s} s`
  if (s < 7200) return `${Math.round(s / 60)} min`
  if (s < 172800) return `${+(s / 3600).toFixed(1)} h`
  return `${+(s / 86400).toFixed(1)} days`
}

const START: State = { clock: 0, cache: {}, history: [] }

export default function DnsResolution() {
  const [st, setSt] = useState<State>(() => resolve(START, 'www.example.com'))
  const [name, setName] = useState<Name>('www.example.com')
  const msgs = st.last?.msgs ?? []
  const s = useStepper(msgs.length, 1300)
  const cur = msgs[Math.min(s.index, msgs.length - 1)]

  const lookup = () => {
    setSt((x) => resolve(x, name))
    s.setIndex(0)
    s.setPlaying(true)
  }
  const advance = (sec: number) => setSt((x) => ({ ...x, clock: x.clock + sec }))
  const reset = () => { setSt(resolve(START, 'www.example.com')); setName('www.example.com'); s.reset() }

  const entries = Object.values(st.cache)
  const last = st.last!
  const aEntry = st.cache[`${last.name} A`]
  const digTtl = last.kind === 'cache' && aEntry ? left(aEntry, last.at) : A_REC[last.name].ttl
  const dig = `$ dig +noall +answer +stats ${last.name}
${last.name}.\t${digTtl}\tIN\tA\t${A_REC[last.name].ip}
;; Query time: ${last.ms} msec
;; SERVER: 192.168.1.1#53(192.168.1.1) (UDP)
(abbreviated)

# Do the iterative walk yourself, starting at the root:
$ dig +trace ${last.name}

# Ask one specific server, without recursion:
$ dig @${TLD_NS[tldOf(last.name)].slice(0, -1)} ${last.name} A +norecurse`

  const kindTag = last.kind === 'cache' ? <Tag tone="ok" icon="⚡">served from cache</Tag> : last.kind === 'partial' ? <Tag tone="info" icon="½">partly cached</Tag> : <Tag tone="warn" icon="❄">cold cache: full walk</Tag>

  return (
    <Scenario
      title="DNS resolution: from name to address"
      intro={<>Your program asks for <code>www.example.com</code>. A recursive resolver does the legwork: root, then TLD, then the domain's authoritative server, caching each answer for its <b>TTL</b>. Advance the clock and look up again.</>}
      controls={
        <div className="space-y-2">
          <ControlBar>
            <Seg label="Name" value={name} onChange={setName} options={NAMES.map((n) => ({ value: n, label: <span className="font-mono">{n}</span> }))} />
            <Btn variant="primary" onClick={lookup}>Look up</Btn>
          </ControlBar>
          <ControlBar>
            <span className="text-xs text-ink-3">Clock: <span className="font-mono text-ink">t = {fmtDur(st.clock)}</span></span>
            <Btn onClick={() => advance(30)}>+30 s</Btn>
            <Btn onClick={() => advance(300)}>+5 min</Btn>
            <Btn onClick={() => advance(3 * 86400)}>+3 days</Btn>
            <Btn variant="ghost" onClick={reset}>⟲ Reset</Btn>
          </ControlBar>
          <StepControls s={s} label="Query steps" />
        </div>
      }
      main={
        <>
          <div className="flex flex-wrap items-center gap-2 text-xs text-ink-2">
            Last lookup: <span className="font-mono text-ink">{last.name}</span> at t = {fmtDur(last.at)} {kindTag}
            <span className="ml-auto font-mono">≈ <Num value={last.ms} /> ms</span>
          </div>
          {cur && <Narration title={`Step ${s.index + 1}: ${cur.label}`}>{cur.note2}</Narration>}
          <SeqDiagram actors={['stub (your app)', 'recursive resolver', 'root server', `.${tldOf(last.name)} TLD server`, `${zoneOf(last.name)} auth`]} msgs={msgs} upto={s.index} ariaLabel={`DNS query sequence for ${last.name}, ${msgs.length} messages`} rowH={38} />
          <div className="grid gap-3 @3xl:grid-cols-2">
          <div className="rounded-lg border border-line">
            <div className="border-b border-line px-3 py-1 text-[11px] font-semibold uppercase tracking-wide text-ink-3">Recursive resolver cache at t = {fmtDur(st.clock)}</div>
            <table className="w-full text-left font-mono text-[12px]" style={noLig}>
              <thead className="text-ink-3"><tr><th className="px-3 py-1 font-normal">record</th><th className="px-2 py-1 font-normal">value</th><th className="px-2 py-1 font-normal">TTL left</th></tr></thead>
              <tbody>
                {entries.length === 0 && <tr><td colSpan={3} className="px-3 py-1 text-ink-3">(empty)</td></tr>}
                {entries.map((e) => {
                  const ok = fresh(e, st.clock)
                  return (
                    <tr key={e.key} className={cx('border-t border-line/60', !ok && 'text-ink-3')}>
                      <td className="px-3 py-1 break-all">{e.key}</td>
                      <td className="px-2 py-1 break-all">{e.value}</td>
                      <td className="px-2 py-1 whitespace-nowrap">{ok ? <Tag tone="ok">{fmtDur(left(e, st.clock))}</Tag> : <Tag tone="err">expired</Tag>}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          <ConfigPanel files={[{ name: 'dig', lang: 'shell', code: dig, mark: [2, 3], note: 'Output reconstructed from the model. Real query times depend on your resolver and network.' }]} />
          </div>
          {st.history.length > 1 && (
            <ol className="flex flex-wrap gap-1.5 text-[11px] text-ink-2" aria-label="Recent lookups">
              {st.history.map((h, i) => (
                <li key={i} className="rounded border border-line px-1.5 py-0.5 font-mono">{h.name} @ {fmtDur(h.at)}: {h.ms} ms ({h.kind})</li>
              ))}
            </ol>
          )}
        </>
      }
      legend={<KindLegend kinds={[{ kind: 'req', label: 'query' }, { kind: 'network', label: 'referral (delegation)' }, { kind: 'state', label: 'answer' }]} />}
      guide={[
        { try: 'Step through the first (cold) lookup of www.example.com.', observe: `Four round trips: stub → resolver, then root, TLD and authoritative: ≈ ${RTT.stub + RTT.root + RTT.tld + RTT.auth} ms.`, why: 'No single server knows every name. DNS is a delegated tree; referrals point one level down.' },
        { try: 'Click Look up again immediately (same name).', observe: `Served from cache in ${RTT.stub} ms, and the TTL in the answer is lower.`, why: 'Resolvers return the remaining TTL, so downstream caches never keep a record longer than the owner allowed.' },
        { try: 'Look up api.example.com.', observe: 'The resolver skips the root and the TLD and asks the authoritative server directly.', why: 'The example.com delegation (NS, 2-day TTL) is cached; only the new name is missing.' },
        { try: 'Press +5 min, then look up www.example.com.', observe: 'The A record expired (TTL 300 s) but the delegations did not: one round trip to the authoritative server.', why: 'Different records have different TTLs. Lowering a TTL before a migration makes the change propagate faster.' },
        { try: 'Press +3 days, then look up www.example.org.', observe: 'A full walk again: every cached record has expired.', why: 'Root hints are the only thing a resolver never needs to learn.' },
      ]}
      assumptions={
        <ul>
          <li>One recursive resolver with an empty cache at t = 0 and fixed round-trip times. Real resolvers pre-fetch, have many TLD delegations cached and pick the fastest server.</li>
          <li>The resolver sends the full name to every server, as in classic descriptions. Modern resolvers use QNAME minimisation (RFC 9156) and ask the root only about <code>com.</code></li>
          <li>Browsers, the OS and Go's resolver may also cache; Go's pure-Go resolver does not cache, but the system resolver it talks to usually does.</li>
          <li>Addresses are from documentation ranges; the authoritative name server name is illustrative (the real example.com zone is hosted elsewhere) and TTLs are illustrative. DNSSEC, IPv6 (AAAA), CNAMEs and negative caching are not modelled.</li>
        </ul>
      }
      docs={[
        { label: 'RFC 1034: Domain names, concepts and facilities', url: 'https://www.rfc-editor.org/rfc/rfc1034' },
        { label: 'RFC 1035: Domain names, implementation', url: 'https://www.rfc-editor.org/rfc/rfc1035' },
        { label: 'RFC 9499: DNS terminology', url: 'https://www.rfc-editor.org/rfc/rfc9499' },
        { label: 'RFC 9156: QNAME minimisation', url: 'https://www.rfc-editor.org/rfc/rfc9156' },
        { label: 'IANA: root servers', url: 'https://www.iana.org/domains/root/servers' },
        { label: 'BIND 9 manual pages (dig)', url: 'https://bind9.readthedocs.io/en/latest/manpages.html' },
        { label: 'Go net package: name resolution', url: 'https://pkg.go.dev/net#hdr-Name_Resolution' },
      ]}
    />
  )
}
