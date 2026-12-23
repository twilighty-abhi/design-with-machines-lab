/**
 * Transactional outbox vs dual write: an order service, its database, a
 * polling relay, a broker and a consumer. Crashes in the gap between two
 * writes either lose an event (dual write) or duplicate it (outbox relay,
 * at-least-once); an inbox in the consumer turns duplicates into no-ops.
 */
import type { Experiment, Sim, Table } from './engine.ts'
import { toggleWorkload, workloadOn } from './common.ts'

interface Row {
  id: string
  order: number
  published: boolean
  t: number
}
export interface OutboxNode {
  // service
  n: number
  // database
  orders: { order: number; t: number }[]
  outbox: Row[]
  // relay: one batch at a time (poll → publish → wait for acks → mark → next poll)
  busy: boolean
  batch: Record<string, 'sent' | 'acked'>
  // broker
  log: { id: string; order: number; t: number }[]
  // consumer
  inbox: string[]
  effects: Record<number, number>
}

const RESTART_AFTER = 10
const LOST_AFTER = 30

const mode = (sim: Sim) => sim.opt<string>('mode')

function autoRestart(sim: Sim, id: string) {
  sim.at(RESTART_AFTER, () => {
    if (!sim.node(id).up) {
      sim.emit(`${sim.node(id).name} is restarted by its supervisor`, 'info', id)
      sim.restart(id, true)
    }
  })
}

function placeOrder(sim: Sim) {
  const s = sim.node<OutboxNode>('S')
  if (!s.up) return
  s.d.n++
  const order = s.d.n
  if (mode(sim) === 'outbox') {
    sim.send('S', 'DB', 'Tx', { order }, { label: `tx: order ${order} + outbox row` })
  } else {
    sim.send('S', 'DB', 'Tx', { order }, { label: `INSERT order ${order}` })
  }
}

const BATCH_TIMEOUT = 20

function pollLoop(sim: Sim) {
  sim.setTimer('R', 'poll', sim.opt<number>('poll'), () => {
    const r = sim.node<OutboxNode>('R')
    if (mode(sim) === 'outbox' && !r.d.busy) {
      r.d.busy = true
      r.d.batch = {}
      sim.send('R', 'DB', 'Poll', {}, { label: 'SELECT unpublished' })
      sim.setTimer('R', 'batch', BATCH_TIMEOUT, () => {
        r.d.busy = false
        r.d.batch = {}
        sim.emit('Relay: batch timed out (lost reply or ack); unmarked rows will be published again on the next poll', 'warn', 'R')
      })
    }
    pollLoop(sim)
  })
}

function relayIdle(sim: Sim) {
  const r = sim.node<OutboxNode>('R')
  r.d.busy = false
  r.d.batch = {}
  sim.clearTimer('R', 'batch')
}

function stats(sim: Sim) {
  const db = sim.node<OutboxNode>('DB').d
  const log = sim.node<OutboxNode>('B').d.log
  const c = sim.node<OutboxNode>('C').d
  const inLog = new Set(log.map((e) => e.order))
  const unpublished = new Set(db.outbox.filter((r) => !r.published).map((r) => r.order))
  const lost = db.orders.filter((o) => !inLog.has(o.order) && !unpublished.has(o.order) && sim.t - o.t > LOST_AFTER).length
  const dupEffects = Object.values(c.effects).reduce((a, k) => a + Math.max(0, k - 1), 0)
  return {
    committed: db.orders.length,
    published: inLog.size,
    backlog: unpublished.size,
    lost,
    dupDeliveries: log.length - inLog.size,
    dupEffects,
  }
}

export const outbox: Experiment<OutboxNode> = {
  layout: () => [
    { id: 'S', name: 'Orders', kind: 'service', x: 6, y: 15 },
    { id: 'DB', name: 'DB', kind: 'storage', x: 28, y: 85 },
    { id: 'R', name: 'Relay', kind: 'producer', x: 50, y: 15 },
    { id: 'B', name: 'Broker', kind: 'queue', x: 72, y: 85 },
    { id: 'C', name: 'Consumer', kind: 'consumer', x: 94, y: 15 },
  ],
  init: () => ({ n: 0, orders: [], outbox: [], busy: false, batch: {}, log: [], inbox: [], effects: {} }),
  // DB, broker and consumer state are durable; the service keeps its order counter (it would read it from the DB).
  persist: (d) => ({ n: d.n, orders: d.orders, outbox: d.outbox, log: d.log, inbox: d.inbox, effects: d.effects }),
  start(sim) {
    sim.g.workload = sim.opt('auto') !== false
    const loop = () =>
      sim.setTimer('S', 'loop', sim.opt<number>('every'), () => {
        if (workloadOn(sim)) placeOrder(sim)
        loop()
      })
    sim.at(1, () => placeOrder(sim))
    loop()
    pollLoop(sim)
  },
  onRestart(sim, n) {
    if (n.id === 'S') {
      const loop = () =>
        sim.setTimer('S', 'loop', sim.opt<number>('every'), () => {
          if (workloadOn(sim)) placeOrder(sim)
          loop()
        })
      loop()
    }
    if (n.id === 'R') {
      n.d.busy = false
      n.d.batch = {}
      pollLoop(sim)
    }
  },
  onAction(sim, a) {
    if (a.id === 'workload') return toggleWorkload(sim, a.arg === 'on')
    if (a.id === 'order') return placeOrder(sim)
    if (a.id === 'crash-relay') {
      if (mode(sim) !== 'outbox') return sim.emit('The relay only runs in outbox mode', 'info')
      sim.g.armRelay = true
      sim.emit('Armed: the relay will crash right after its next publish is acknowledged, before it marks the row published', 'fault')
    }
    if (a.id === 'crash-svc') {
      sim.g.armSvc = true
      sim.emit(
        mode(sim) === 'outbox'
          ? 'Armed: the service will crash right after its next commit (in outbox mode the event is already in the outbox row)'
          : 'Armed: the service will crash after its next DB commit, before it publishes',
        'fault',
      )
    }
  },
  onMsg(sim, me, m) {
    const b = m.body
    switch (me.id) {
      case 'DB': {
        if (m.type === 'Tx') {
          me.d.orders.push({ order: b.order, t: sim.t })
          if (mode(sim) === 'outbox') me.d.outbox.push({ id: `ev-${b.order}`, order: b.order, published: false, t: sim.t })
          sim.send('DB', 'S', 'TxOk', { order: b.order }, { label: 'COMMIT ok' })
        } else if (m.type === 'Poll') {
          const rows = me.d.outbox.filter((r) => !r.published).slice(0, 3)
          sim.send('DB', 'R', 'Rows', { rows: rows.map((r) => ({ id: r.id, order: r.order })) }, { label: `${rows.length} row(s)` })
        } else if (m.type === 'Mark') {
          for (const id of b.ids as string[]) {
            const r = me.d.outbox.find((x) => x.id === id)
            if (r) r.published = true
          }
          sim.send('DB', 'R', 'MarkOk', {}, { label: 'UPDATE ok' })
        }
        return
      }
      case 'S': {
        if (m.type !== 'TxOk') return
        if (sim.g.armSvc) {
          sim.g.armSvc = false
          sim.crash('S')
          if (mode(sim) === 'dual') sim.emit(`Order ${b.order} is committed but its event was never published: nothing durable remembers it is owed`, 'err', 'S')
          else sim.emit(`Order ${b.order} committed together with its outbox row: the relay will still publish it`, 'ok', 'S')
          autoRestart(sim, 'S')
          return
        }
        if (mode(sim) === 'dual') sim.send('S', 'B', 'Publish', { id: `ev-${b.order}`, order: b.order }, { label: `publish OrderPlaced ${b.order}` })
        return
      }
      case 'R': {
        if (!me.d.busy) return // reply to a batch that already timed out
        if (m.type === 'Rows') {
          const rows = b.rows as { id: string; order: number }[]
          if (!rows.length) return relayIdle(sim)
          for (const r of rows) {
            me.d.batch[r.id] = 'sent'
            sim.send('R', 'B', 'Publish', r, { label: `publish ${r.id}` })
          }
        } else if (m.type === 'PubAck') {
          if (me.d.batch[b.id] !== 'sent') return
          if (sim.g.armRelay) {
            sim.g.armRelay = false
            sim.emit(`Relay: ${b.id} is in the broker, but the relay crashes before marking the row`, 'fault', 'R')
            sim.crash('R')
            autoRestart(sim, 'R')
            return
          }
          me.d.batch[b.id] = 'acked'
          const ids = Object.keys(me.d.batch)
          if (ids.every((id) => me.d.batch[id] === 'acked')) sim.send('R', 'DB', 'Mark', { ids }, { label: `mark ${ids.length} published` })
        } else if (m.type === 'MarkOk') {
          relayIdle(sim)
        }
        return
      }
      case 'B': {
        if (m.type !== 'Publish') return
        const dup = me.d.log.some((e) => e.id === b.id)
        me.d.log.push({ id: b.id, order: b.order, t: sim.t })
        if (dup) sim.emit(`Broker: ${b.id} appended AGAIN (at-least-once republish)`, 'warn', 'B')
        sim.send('B', m.from, 'PubAck', { id: b.id }, { label: 'ack' })
        sim.send('B', 'C', 'Deliver', { id: b.id, order: b.order }, { label: b.id })
        return
      }
      case 'C': {
        if (m.type !== 'Deliver') return
        if (sim.opt('dedup') && me.d.inbox.includes(b.id)) {
          sim.emit(`Consumer: ${b.id} already in the inbox → skipped (no second effect)`, 'ok', 'C')
          return
        }
        me.d.effects[b.order] = (me.d.effects[b.order] ?? 0) + 1
        if (sim.opt('dedup')) me.d.inbox.push(b.id)
        const k = me.d.effects[b.order]
        sim.emit(k > 1 ? `Consumer: reserved stock for order ${b.order} AGAIN (effect #${k})` : `Consumer: reserved stock for order ${b.order}`, k > 1 ? 'err' : 'ok', 'C')
        return
      }
    }
  },
  view(sim, n) {
    const d = n.d
    switch (n.id) {
      case 'S':
        return { role: 'Service', badge: `order ${d.n}`, lines: [mode(sim) === 'outbox' ? 'one local tx' : 'DB write, then publish'] }
      case 'DB': {
        const backlog = d.outbox.filter((r) => !r.published).length
        return { role: 'Database', badge: `${d.orders.length} orders`, lines: mode(sim) === 'outbox' ? [`outbox: ${backlog} unpublished`] : ['no outbox table'] }
      }
      case 'R':
        return mode(sim) === 'outbox'
          ? { role: 'Relay', badge: `poll ${sim.opt('poll')}`, lines: [d.busy ? `batch of ${Object.keys(d.batch).length}` : 'idle'] }
          : { role: 'Relay (unused)', lines: ['dual write: no relay'] }
      case 'B':
        return { role: 'Broker', badge: `${d.log.length} msgs`, lines: [`${new Set(d.log.map((e) => e.id)).size} distinct events`] }
      default: {
        const dup = Object.values(d.effects).filter((k) => k > 1).length
        return { role: 'Consumer', badge: sim.opt('dedup') ? 'inbox on' : 'no dedup', lines: [`${Object.keys(d.effects).length} orders handled`, dup ? `${dup} DUPLICATED` : 'no duplicates'], tone: dup ? 'err' : undefined }
      }
    }
  },
  metrics(sim) {
    return stats(sim)
  },
  tables(sim) {
    const db = sim.node<OutboxNode>('DB').d
    const log = sim.node<OutboxNode>('B').d.log
    const eff = sim.node<OutboxNode>('C').d.effects
    const rows: string[][] = []
    const tones: ('ok' | 'warn' | 'err' | undefined)[] = []
    for (const o of db.orders.slice(-8)) {
      const row = db.outbox.find((r) => r.order === o.order)
      const pubs = log.filter((e) => e.order === o.order).length
      const k = eff[o.order] ?? 0
      const lost = !pubs && (!row || row.published) && sim.t - o.t > LOST_AFTER
      rows.push([
        `order ${o.order}`,
        `t=${o.t}`,
        mode(sim) === 'outbox' ? (row ? (row.published ? 'published' : 'pending') : '—') : 'no outbox',
        String(pubs),
        String(k),
        lost ? '✗ EVENT LOST' : k > 1 ? '✗ DUPLICATE EFFECT' : pubs > 1 ? '✓ duplicate absorbed' : pubs ? '✓' : '…',
      ])
      tones.push(lost || k > 1 ? 'err' : pubs > 1 ? 'warn' : undefined)
    }
    const t: Table[] = [{ title: 'Orders (latest 8): committed → published → applied', head: ['order', 'committed', 'outbox row', 'published', 'applied', ''], rows, tones }]
    return t
  },
  banner(sim) {
    const s = stats(sim)
    if (s.lost) return { tone: 'err', text: `${s.lost} committed order(s) whose event was never published. Dual write has no durable record that the publish is still owed.` }
    if (s.dupEffects) return { tone: 'err', text: `${s.dupEffects} duplicate effect(s): the relay republished an event and the consumer applied it twice. Turn on the inbox.` }
    if (s.dupDeliveries) return { tone: 'ok', text: `${s.dupDeliveries} duplicate delivery(ies), all absorbed by the consumer's inbox: at-least-once delivery + dedup = exactly-once effect.` }
    return mode(sim) === 'outbox'
      ? { tone: 'info', text: 'Outbox: the order and its event row commit in one local transaction; the relay publishes rows and marks them after the broker acks.' }
      : { tone: 'info', text: 'Dual write: the service commits to the DB, then publishes to the broker. Nothing ties the two writes together.' }
  },
  buttons: () => [
    { id: 'crash-relay', label: 'Crash relay after publish', help: 'The relay crashes after the broker acks, before it marks the row published (outbox mode)' },
    { id: 'crash-svc', label: 'Crash service after commit', help: 'The service crashes right after the DB commit, before publishing (dual write loses the event)' },
    { id: 'order', label: 'Place an order' },
    { id: 'workload', arg: 'off', label: 'Pause auto orders' },
    { id: 'workload', arg: 'on', label: 'Resume auto orders' },
  ],
}

