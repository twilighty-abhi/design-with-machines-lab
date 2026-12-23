/**
 * /labs/architecture — the full Architecture designer lab (page content only;
 * the app layout wraps it).
 */
import { Eyebrow } from '../../components/ui.tsx'
import ArchDesigner from './ArchDesigner.tsx'
import { RULES } from './validate.ts'
import { archTemplates } from './templates.ts'

export default function Page() {
  return (
    <div className="mx-auto max-w-[96rem] space-y-6">
      <header>
        <Eyebrow>Lab · System design</Eyebrow>
        <h1 className="text-3xl font-semibold tracking-tight text-ink">Architecture designer</h1>
        <p className="mt-2 max-w-3xl text-ink-2">
          Sketch a system from real building blocks — clients, load balancers, Go services, Postgres, Redis, Kafka, workers —
          and connect them with the protocols they actually speak. Then play a request through it hop by hop, fail a component
          to see its blast radius, and run heuristic checks that point at single points of failure, risky shortcuts and missing
          pieces. Your work autosaves in this browser; save named versions, or export JSON, SVG or PNG.
        </p>
      </header>

      <ArchDesigner storageKey="lab" initial={archTemplates[0].design} />

      <section className="grid gap-6 lg:grid-cols-2" aria-labelledby="arch-guide">
        <div className="space-y-2 text-sm leading-relaxed text-ink-2">
          <h2 id="arch-guide" className="text-lg font-semibold text-ink">How to use</h2>
          <ol className="list-decimal space-y-1.5 pl-5">
            <li><b>Add components:</b> drag from the palette onto the canvas, or select one and press <b>Add</b> (on small screens open <b>＋ Components</b>).</li>
            <li><b>Connect:</b> drag from the <b>+</b> port on a component's right edge to another component, or select it and press <b>C</b> / <b>Connect from selected</b>, then click (or Tab to and press Enter on) the target. The inspector also has <b>Connect to</b>.</li>
            <li><b>Describe each connection:</b> pick the protocol (HTTPS, gRPC, SQL, Kafka…) and whether it is sync (the caller waits; solid line) or async (a message; dashed). Arrows follow the request or message: caller → callee, producer → broker → consumer.</li>
            <li><b>Inspect:</b> rename, set replicas (drawn as a stack) and add config such as <code>timeout: 2s</code>, <code>schedule</code> for cron workers or <code>role: primary</code> for Redis used as a store.</li>
            <li><b>Flows:</b> <b>Suggest from client</b> walks the sync call tree; or record your own by clicking connections in order. Play it with the controls under the canvas.</li>
            <li><b>Impact:</b> select a component to see what it depends on and what needs it; <b>Fail</b> it to see which components and flows break.</li>
            <li><b>Keyboard:</b> Tab through components and connections; arrows move a component (Shift = bigger steps), Delete removes, Ctrl+Z / Ctrl+Shift+Z undo/redo; on the empty canvas arrows pan, + / − zoom, 0 fits.</li>
          </ol>
        </div>
        <div className="space-y-2 text-sm leading-relaxed text-ink-2">
          <h2 className="text-lg font-semibold text-ink">What the validator checks</h2>
          <p className="rounded-md border border-line bg-surface-2/60 px-3 py-2 text-xs"><b className="text-ink">Heuristic checks, not a proof the design works.</b> Each finding says why it matters and one way to fix it; a clean report only means none of these patterns were found.</p>
          <ul className="grid gap-x-4 gap-y-1 sm:grid-cols-2">
            {Object.entries(RULES).map(([id, text]) => (
              <li key={id} className="flex gap-1.5"><span aria-hidden className="text-ink-3">•</span><span>{text} <span className="font-mono text-[10px] text-ink-3">{id}</span></span></li>
            ))}
          </ul>
        </div>
      </section>
    </div>
  )
}
