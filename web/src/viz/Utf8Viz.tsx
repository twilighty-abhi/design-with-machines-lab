/**
 * Utf8Viz — a Go string is bytes. Shows each rune with its code point and its
 * UTF-8 bytes (with byte indices), len(s) vs rune count, and the difference
 * between indexing bytes (s[i]) and ranging over runes.
 */
import { useId, useMemo, useState } from 'react'
import type { Utf8VizProps } from '../types/viz.ts'
import { Legend, VizFrame, entityColor } from './kit.tsx'
import { CodePanel, NoteBox, Panel, Segmented, chipCls } from './a/common.tsx'
import { hex2, quoteByte, runes, uplus } from './a/utf8.ts'

const PRESETS = ['héllo', 'Go 🚀', '日本語', 'naïve café', '👍🏽', 'abc']
const MAX_RUNES = 40

const BYTE_CODE = `for i := 0; i < len(s); i++ {
	fmt.Printf("%d: %x %q\\n", i, s[i], s[i])
}`
const RANGE_CODE = `for i, r := range s {
	fmt.Printf("%d: %U %c\\n", i, r, r)
}`

function Bits({ b, lead, n }: { b: number; lead: boolean; n: number }) {
  const bin = b.toString(2).padStart(8, '0')
  const k = !lead ? 2 : n === 1 ? 1 : n + 1
  return (
    <span className="font-mono text-[9.5px] tracking-tight" aria-hidden>
      <span className="font-bold text-e-lock">{bin.slice(0, k)}</span>
      <span className="text-ink-3">{bin.slice(k)}</span>
    </span>
  )
}

export default function Utf8Viz({ initial }: Utf8VizProps) {
  const [text, setText] = useState(initial)
  const [view, setView] = useState<'bytes' | 'range'>('range')
  const [sel, setSel] = useState<number | null>(null)
  const inputId = useId()
  const all = useMemo(() => runes(text), [text])
  const rs = all.slice(0, MAX_RUNES)
  const nBytes = all.reduce((a, r) => a + r.bytes.length, 0)
  const byteRows = rs.flatMap((r, ri) => r.bytes.map((b, k) => ({ b, ri, k, i: r.offset + k })))
  const multi = all.some((r) => r.bytes.length > 1)

  return (
    <VizFrame
      title="Strings, bytes and runes (UTF-8)"
      fidelity="exact"
      fidelityNote="Encoding, byte indices, len and rune counts match Go exactly."
      footer={
        <Legend
          items={[
            { entity: 'var', label: 'rune (code point)', shape: '▭' },
            { entity: 'heap', label: 'byte', shape: '□' },
            { entity: 'lock', label: 'UTF-8 prefix bits', shape: '110…' },
          ]}
        />
      }
    >
      <div className="@container [font-variant-ligatures:none] flex flex-col gap-4">
        <div className="flex flex-col gap-2">
          <label htmlFor={inputId} className="text-xs font-medium text-ink-2">
            s := <span className="font-mono">"…"</span>
          </label>
          <input
            id={inputId}
            value={text}
            onChange={(e) => {
              setText(e.target.value)
              setSel(null)
            }}
            spellCheck={false}
            className="rounded-md border border-line bg-surface px-2.5 py-1.5 font-mono text-[15px] text-ink"
          />
          <div className="flex flex-wrap gap-1.5" aria-label="Examples">
            {PRESETS.map((p) => (
              <button key={p} type="button" className={chipCls} onClick={() => { setText(p); setSel(null) }}>
                {p}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 gap-2 @md:grid-cols-3">
          <div className="rounded-lg border border-line bg-surface-2/60 px-3 py-2">
            <div className="font-mono text-[12px] text-ink-3">len(s)</div>
            <div className="font-mono text-xl font-semibold text-ink">{nBytes}</div>
            <div className="text-[11px] text-ink-3">bytes</div>
          </div>
          <div className="rounded-lg border border-line bg-surface-2/60 px-3 py-2">
            <div className="font-mono text-[12px] text-ink-3">utf8.RuneCountInString(s)</div>
            <div className="font-mono text-xl font-semibold text-ink">{all.length}</div>
            <div className="text-[11px] text-ink-3">runes (same as len([]rune(s)))</div>
          </div>
          <div className="rounded-lg border border-line bg-surface-2/60 px-3 py-2 text-xs leading-relaxed text-ink-2">
            {nBytes === all.length
              ? 'Every rune here is ASCII, so 1 rune = 1 byte and both counts agree.'
              : `${nBytes - all.length} extra byte${nBytes - all.length === 1 ? '' : 's'}: some runes need 2–4 bytes in UTF-8.`}
          </div>
        </div>

        <Panel title="Runes and their UTF-8 bytes" icon="▭" aside={<span className="text-[10.5px] text-ink-3">click a rune</span>}>
          <div className="overflow-x-auto pb-1">
            {rs.length === 0 && <p className="text-sm text-ink-3 italic">Empty string: len(s) == 0.</p>}
            <div className="flex min-w-max gap-1.5">
              {rs.map((r, ri) => {
                const on = sel === ri
                return (
                  <button
                    key={ri}
                    type="button"
                    aria-pressed={on}
                    aria-label={`rune ${uplus(r.cp)} at byte ${r.offset}, ${r.bytes.length} byte${r.bytes.length > 1 ? 's' : ''}: ${r.bytes.map(hex2).join(' ')}`}
                    onClick={() => setSel(on ? null : ri)}
                    className={'flex flex-col items-stretch rounded-lg border-2 bg-surface p-1 text-left transition-shadow duration-200 ' + (on ? 'shadow-[0_0_0_2px_var(--accent)]' : '')}
                    style={{ borderColor: `color-mix(in srgb, ${entityColor.var} ${on ? 90 : 45}%, transparent)` }}
                  >
                    <div className="text-center text-xl leading-7 text-ink">{r.cp === 32 ? '␠' : r.text}</div>
                    <div className="text-center font-mono text-[10.5px] text-ink-2">{uplus(r.cp)}</div>
                    <div className="mt-1 flex gap-0.5">
                      {r.bytes.map((b, k) => (
                        <div key={k} className="flex w-[4.1rem] flex-col items-center rounded border border-dashed bg-surface-2/60 px-0.5 py-0.5" style={{ borderColor: entityColor.heap }}>
                          <span className="font-mono text-[12px] font-semibold text-ink">{hex2(b)}</span>
                          <Bits b={b} lead={k === 0} n={r.bytes.length} />
                          <span className="font-mono text-[10px] text-ink-3">[{r.offset + k}]</span>
                        </div>
                      ))}
                    </div>
                  </button>
                )
              })}
              {all.length > MAX_RUNES && <span className="self-center font-mono text-xs text-ink-3">… +{all.length - MAX_RUNES} runes</span>}
            </div>
          </div>
          <p className="mt-1.5 text-xs text-ink-3">
            Prefix bits tell the decoder the length: <span className="font-mono">0…</span> = 1 byte,{' '}
            <span className="font-mono">110…</span> = 2, <span className="font-mono">1110…</span> = 3,{' '}
            <span className="font-mono">11110…</span> = 4; continuation bytes start with <span className="font-mono">10…</span>. [n] = byte index.
          </p>
        </Panel>

        <div className="flex flex-col gap-2">
          <Segmented
            label="Iteration style"
            value={view}
            onChange={setView}
            options={[
              { value: 'bytes', label: 'Index bytes: s[i]' },
              { value: 'range', label: 'Range runes: for i, r := range s' },
            ]}
          />
          <div className="grid gap-3 @2xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
            <CodePanel code={view === 'bytes' ? BYTE_CODE : RANGE_CODE} label="Loop code" maxHeight={140} />
            <div className="max-h-64 overflow-auto rounded-lg border border-line">
              <table className="w-full whitespace-nowrap font-mono text-[12px]">
                <thead className="sticky top-0 bg-surface-2 text-left text-[11px] text-ink-3">
                  {view === 'bytes' ? (
                    <tr>
                      <th className="px-2 py-1 font-medium">i</th>
                      <th className="px-2 py-1 font-medium">%x of s[i]</th>
                      <th className="px-2 py-1 font-medium">%q</th>
                      <th className="px-2 py-1 font-medium">belongs to</th>
                    </tr>
                  ) : (
                    <tr>
                      <th className="px-2 py-1 font-medium">i (byte offset)</th>
                      <th className="px-2 py-1 font-medium">%U of r</th>
                      <th className="px-2 py-1 font-medium">%c</th>
                      <th className="px-2 py-1 font-medium">size</th>
                    </tr>
                  )}
                </thead>
                <tbody>
                  {view === 'bytes'
                    ? byteRows.map((row) => {
                        const r = rs[row.ri]
                        const broken = r.bytes.length > 1
                        return (
                          <tr key={row.i} className={'border-t border-line ' + (sel === row.ri ? 'bg-accent-soft' : '')}>
                            <td className="px-2 py-0.5 text-ink-3">{row.i}</td>
                            <td className="px-2 py-0.5 text-ink">{row.b.toString(16)} <span className="text-ink-3">({row.b})</span></td>
                            <td className={'px-2 py-0.5 ' + (broken ? 'text-err' : 'text-ink')}>
                              {quoteByte(row.b)}
                              {broken && <span className="ml-1 font-sans text-[10px]" aria-label="not the real character">⚠ not “{r.text}”</span>}
                            </td>
                            <td className="px-2 py-0.5 text-ink-2">
                              {r.cp === 32 ? '␠' : r.text}{' '}
                              {broken && <span className="text-ink-3">byte {row.k + 1}/{r.bytes.length}</span>}
                            </td>
                          </tr>
                        )
                      })
                    : rs.map((r, ri) => (
                        <tr key={ri} className={'border-t border-line ' + (sel === ri ? 'bg-accent-soft' : '')}>
                          <td className="px-2 py-0.5 text-ink-3">{r.offset}</td>
                          <td className="px-2 py-0.5 text-ink">{uplus(r.cp)} <span className="text-ink-3">({r.cp})</span></td>
                          <td className="px-2 py-0.5 text-ink">{r.text}</td>
                          <td className="px-2 py-0.5 text-ink-2">{r.bytes.length} byte{r.bytes.length > 1 ? 's' : ''}</td>
                        </tr>
                      ))}
                </tbody>
              </table>
            </div>
          </div>
          <NoteBox tone={view === 'bytes' && multi ? 'warn' : 'info'}>
            {view === 'bytes'
              ? multi
                ? 's[i] is a single byte (uint8). Printing a byte of a multi-byte rune on its own shows a different character (Go treats the byte value as a code point U+0000–U+00FF), so text gets garbled. Loop ' + nBytes + ' times — once per byte.'
                : 's[i] is a single byte (uint8). For pure ASCII text each byte is a whole character, so this happens to work.'
              : `range decodes UTF-8: each iteration gives the byte offset i of the rune's first byte and the rune r (int32). It runs ${all.length} times; i skips ahead by the rune's size, so offsets can jump (${rs.map((r) => r.offset).slice(0, 8).join(', ')}${rs.length > 8 ? ', …' : ''}).`}
          </NoteBox>
          {all.some((r) => r.cp >= 0x1f3fb && r.cp <= 0x1f3ff) || all.some((r) => r.cp === 0x200d || r.cp === 0xfe0f) ? (
            <p className="text-xs text-ink-3">
              One visible symbol can be several runes: skin-tone modifiers, variation selectors and zero-width joiners are separate code points.
            </p>
          ) : null}
        </div>
      </div>
    </VizFrame>
  )
}
