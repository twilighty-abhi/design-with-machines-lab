/** Request/response plumbing shared by the experiments' clients. */
import type { Msg, Op, Sim } from './engine.ts'

interface Pending {
  op: Op
  client: string
  onReply: (m: Msg) => void
}

function table(sim: Sim): Map<number, Pending> {
  return (sim.g.__req ??= new Map<number, Pending>())
}

/**
 * Client sends a request; on timeout the op fails ("timeout") unless a reply
 * arrived first. Replies are messages of type `Reply` carrying `rid`.
 */
export function request(
  sim: Sim,
  client: string,
  server: string,
  type: string,
  body: Record<string, unknown>,
  op: Op,
  timeout: number,
  onReply: (m: Msg) => void,
  label?: string,
): number {
  const rid = (sim.g.__rid = (sim.g.__rid ?? 0) + 1)
  table(sim).set(rid, { op, client, onReply })
  sim.send(client, server, type, { ...body, rid, client }, { label: label ?? type })
  sim.setTimer(client, 'req' + rid, timeout, () => {
    const p = table(sim).get(rid)
    if (!p) return
    table(sim).delete(rid)
    sim.finish(p.op, 'fail', 'timeout: no reply')
    sim.g.__onTimeout?.(sim, client, p.op)
  })
  return rid
}

/** Server replies to a request (`req` is the incoming message body). */
export function reply(sim: Sim, from: string, req: { rid: number; client: string }, body: Record<string, unknown>, label = 'reply') {
  sim.send(from, req.client, 'Reply', { ...body, rid: req.rid }, { label })
}

/** Call from the client's onMsg for `Reply` messages. Returns true if handled. */
export function handleReply(sim: Sim, m: Msg): boolean {
  if (m.type !== 'Reply') return false
  const p = table(sim).get(m.body.rid)
  if (!p) return true // late reply after timeout: ignored
  table(sim).delete(m.body.rid)
  sim.clearTimer(p.client, 'req' + m.body.rid)
  p.onReply(m)
  return true
}

/** Workload switch shared by experiments with auto clients. */
export function workloadOn(sim: Sim): boolean {
  return sim.g.workload !== false
}
export function toggleWorkload(sim: Sim, on: boolean) {
  sim.g.workload = on
  sim.emit(on ? 'Client workload resumed' : 'Client workload paused (quiet period)', 'info')
}

export const short = (s: string, n = 28) => (s.length > n ? s.slice(0, n - 1) + '…' : s)
