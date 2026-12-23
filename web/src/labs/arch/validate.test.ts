/**
 * Tests for the architecture validator and graph helpers.
 * Run: `node web/src/labs/arch/validate.test.ts` (Node 22+ strips the TS types).
 */
// @ts-ignore -- node types are not part of the app tsconfig; this file only runs under node
import assert from 'node:assert/strict'
import type { ArchComponentKind, ArchDesign, ArchEdge, ArchNode, ArchProtocol } from '../../types/viz.ts'
import { validate, RULES, type RuleId } from './validate.ts'
import { archTemplates } from './templates.ts'
import { blastRadius, flowImpact, parseDesign, suggestFlow } from './model.ts'

let passed = 0
const failures: string[] = []
function test(name: string, fn: () => void) {
  try { fn(); passed++ } catch (e) { failures.push(`${name}: ${(e as Error).message}`) }
}

// --- tiny design builder ----------------------------------------------------------
type N = [id: string, kind: ArchComponentKind, replicas?: number, config?: ArchNode['config']]
type E = [from: string, to: string, protocol: ArchProtocol, async?: boolean, label?: string]
function design(ns: N[], es: E[], flows: ArchDesign['flows'] = []): ArchDesign {
  return {
    nodes: ns.map(([id, kind, replicas, config], i) => ({ id, kind, label: id, x: i * 150, y: 0, ...(replicas ? { replicas } : {}), ...(config ? { config } : {}) })),
    edges: es.map(([from, to, protocol, async, label], i): ArchEdge => ({ id: `e${i + 1}`, from, to, protocol, ...(async ? { async } : {}), ...(label ? { label } : {}) })),
    flows,
  }
}
const rules = (d: ArchDesign) => validate(d).map((f) => f.rule)
const find = (d: ArchDesign, r: RuleId) => validate(d).filter((f) => f.rule === r)
const has = (d: ArchDesign, r: RuleId) => assert.ok(rules(d).includes(r), `expected ${r}, got [${rules(d).join(', ')}]`)
const hasNot = (d: ArchDesign, r: RuleId) => assert.ok(!rules(d).includes(r), `did not expect ${r}: ${find(d, r).map((f) => f.message).join(' | ')}`)

// A healthy baseline used to show rules do NOT fire on good designs.
const good = (): ArchDesign => design(
  [['c', 'client'], ['lb', 'load-balancer', 2], ['api', 'go-service', 3], ['db', 'postgres', 2], ['mon', 'monitoring']],
  [['c', 'lb', 'https'], ['lb', 'api', 'http'], ['api', 'db', 'sql'], ['api', 'mon', 'otlp', true]],
)

test('templates produce no findings', () => {
  for (const t of archTemplates) assert.deepEqual(validate(t.design).map((f) => f.rule), [], t.name)
})
test('good baseline has no findings', () => assert.deepEqual(rules(good()), []))
test('every finding has why + fix and a registered rule', () => {
  const d = design([['c', 'client'], ['db', 'postgres'], ['w', 'worker'], ['x', 'redis']], [['c', 'db', 'http']])
  for (const f of validate(d)) {
    assert.ok(f.why.length > 20 && f.fix.length > 10, f.rule)
    assert.ok(f.rule in RULES)
  }
})
test('findings sorted error → warning → info', () => {
  const sev = validate(design([['c', 'client'], ['db', 'postgres'], ['s', 'object-storage']], [['c', 'db', 'sql'], ['c', 's', 's3']])).map((f) => f.severity)
  const order = { error: 0, warning: 1, info: 2 }
  assert.deepEqual(sev, [...sev].sort((a, b) => order[a] - order[b]))
})

test('dangling-edge', () => {
  const d = good(); d.edges.push({ id: 'bad', from: 'api', to: 'ghost', protocol: 'http' })
  has(d, 'dangling-edge')
  const d2 = good(); d2.edges.push({ id: 'self', from: 'api', to: 'api', protocol: 'http' })
  has(d2, 'dangling-edge')
})
test('client-to-datastore', () => {
  for (const k of ['postgres', 'redis', 'kafka', 'rabbitmq', 'search'] as ArchComponentKind[]) {
    const d = design([['c', 'client'], ['x', k, 3]], [['c', 'x', 'tcp']])
    const f = find(d, 'client-to-datastore')
    assert.equal(f.length, 1, k); assert.equal(f[0].severity, 'error'); assert.deepEqual(f[0].edgeIds, ['e1'])
  }
  hasNot(good(), 'client-to-datastore')
})
test('protocol-mismatch', () => {
  has(design([['a', 'go-service'], ['b', 'redis']], [['a', 'b', 'sql']]), 'protocol-mismatch') // sql → non-db
  has(design([['a', 'go-service'], ['b', 'postgres']], [['a', 'b', 'redis']]), 'protocol-mismatch') // redis → non-redis
  has(design([['a', 'go-service'], ['b', 'rabbitmq']], [['a', 'b', 'kafka']]), 'protocol-mismatch') // kafka, no kafka end
  has(design([['a', 'go-service'], ['b', 'kafka']], [['a', 'b', 'amqp']]), 'protocol-mismatch')
  has(design([['a', 'go-service'], ['b', 'postgres']], [['a', 'b', 's3']]), 'protocol-mismatch')
  has(design([['a', 'go-service'], ['b', 'postgres']], [['a', 'b', 'https']]), 'protocol-mismatch') // http to postgres
  has(design([['a', 'go-service'], ['b', 'microservice']], [['a', 'b', 'otlp']]), 'protocol-mismatch')
  const odd = find(design([['w', 'worker'], ['cdn', 'cdn']], [['w', 'cdn', 'https']]), 'protocol-mismatch')
  assert.equal(odd[0]?.severity, 'info')
  // valid combinations
  hasNot(design([['k', 'kafka'], ['w', 'worker']], [['k', 'w', 'kafka', true]]), 'protocol-mismatch')
  hasNot(design([['a', 'go-service'], ['b', 'postgres']], [['a', 'b', 'tcp']]), 'protocol-mismatch')
  assert.equal(find(design([['a', 'go-service'], ['b', 'redis']], [['a', 'b', 'sql']]), 'protocol-mismatch')[0].severity, 'error')
})
test('plaintext-public', () => {
  has(design([['c', 'client'], ['lb', 'load-balancer', 2]], [['c', 'lb', 'http']]), 'plaintext-public')
  hasNot(good(), 'plaintext-public')
})
test('datastore-initiates', () => {
  has(design([['a', 'go-service'], ['db', 'postgres']], [['db', 'a', 'http']]), 'datastore-initiates')
  hasNot(design([['a', 'go-service'], ['db', 'postgres']], [['db', 'a', 'http', true]]), 'datastore-initiates') // CDC/async ok
  hasNot(design([['db', 'postgres'], ['db2', 'postgres']], [['db', 'db2', 'sql']]), 'datastore-initiates') // replication
})
test('sync-cycle', () => {
  const d = design([['a', 'microservice', 2], ['b', 'microservice', 2], ['c', 'microservice', 2]], [['a', 'b', 'grpc'], ['b', 'c', 'grpc'], ['c', 'a', 'grpc']])
  const f = find(d, 'sync-cycle')
  assert.equal(f.length, 1); assert.equal(f[0].edgeIds.length, 3); assert.equal(f[0].severity, 'error')
  hasNot(design([['a', 'microservice'], ['b', 'microservice']], [['a', 'b', 'grpc'], ['b', 'a', 'amqp', true]]), 'sync-cycle')
})
test('deep-sync-chain', () => {
  const ns: N[] = [['c', 'client'], ['s1', 'microservice', 2], ['s2', 'microservice', 2], ['s3', 'microservice', 2], ['s4', 'microservice', 2], ['db', 'postgres', 2]]
  const long = design(ns, [['c', 's1', 'https'], ['s1', 's2', 'grpc'], ['s2', 's3', 'grpc'], ['s3', 's4', 'grpc'], ['s4', 'db', 'sql']])
  assert.equal(find(long, 'deep-sync-chain')[0]?.edgeIds.length, 5)
  const short = design(ns.slice(0, 5), [['c', 's1', 'https'], ['s1', 's2', 'grpc'], ['s2', 's3', 'grpc'], ['s3', 's4', 'grpc']])
  hasNot(short, 'deep-sync-chain')
  // async edges break the chain
  hasNot(design(ns, [['c', 's1', 'https'], ['s1', 's2', 'grpc'], ['s2', 's3', 'grpc', true], ['s3', 's4', 'grpc'], ['s4', 'db', 'sql']]), 'deep-sync-chain')
})
test('spof-on-path', () => {
  const d = good(); d.nodes.find((n) => n.id === 'api')!.replicas = 1
  const f = find(d, 'spof-on-path')
  assert.deepEqual(f.map((x) => x.nodeIds[0]), ['api'])
  // not on a path to a store → no finding
  hasNot(design([['c', 'client'], ['lb', 'load-balancer', 2], ['a', 'go-service']], [['c', 'lb', 'https'], ['lb', 'a', 'http']]), 'spof-on-path')
})
test('single-entry-point', () => {
  const d = good(); d.nodes.find((n) => n.id === 'lb')!.replicas = 1
  has(d, 'single-entry-point')
})
test('single-stateful-store', () => {
  const d = good(); d.nodes.find((n) => n.id === 'db')!.replicas = 1
  has(d, 'single-stateful-store')
  // a second postgres node connected as a replica satisfies the rule
  d.nodes.push({ id: 'db2', kind: 'postgres', label: 'replica', x: 0, y: 0 })
  d.edges.push({ id: 'rep', from: 'db', to: 'db2', protocol: 'sql', async: true, label: 'replication' })
  hasNot(d, 'single-stateful-store')
  has(design([['p', 'go-service'], ['k', 'kafka'], ['w', 'worker']], [['p', 'k', 'kafka', true], ['k', 'w', 'kafka', true]]), 'single-stateful-store')
})
test('missing-load-balancer', () => {
  const d = design([['c', 'client'], ['api', 'go-service', 3], ['db', 'postgres', 2]], [['c', 'api', 'https'], ['api', 'db', 'sql']])
  assert.equal(find(d, 'missing-load-balancer')[0]?.severity, 'warning')
  const internal = design([['a', 'microservice', 2], ['b', 'microservice', 3]], [['a', 'b', 'grpc']])
  assert.equal(find(internal, 'missing-load-balancer')[0]?.severity, 'info')
  hasNot(good(), 'missing-load-balancer')
})
test('replicas-local-state', () => {
  const d = good(); d.nodes.find((n) => n.id === 'api')!.config = { sessions: 'in-memory' }
  assert.equal(find(d, 'replicas-local-state')[0]?.severity, 'warning')
  const noStore = design([['c', 'client'], ['lb', 'load-balancer', 2], ['a', 'go-service', 2]], [['c', 'lb', 'https'], ['lb', 'a', 'http']])
  assert.equal(find(noStore, 'replicas-local-state')[0]?.severity, 'info')
})
test('broker-no-consumer / broker-no-producer', () => {
  has(design([['p', 'go-service'], ['k', 'kafka', 3]], [['p', 'k', 'kafka', true]]), 'broker-no-consumer')
  has(design([['k', 'rabbitmq', 3], ['w', 'worker']], [['k', 'w', 'amqp', true]]), 'broker-no-producer')
  // pull-style consumer edge (worker → broker labelled "consume") counts as a consumer
  const pull = design([['p', 'go-service'], ['k', 'kafka', 3], ['w', 'worker']], [['p', 'k', 'kafka', true], ['w', 'k', 'kafka', false, 'consume']])
  hasNot(pull, 'broker-no-consumer'); hasNot(pull, 'worker-no-queue')
})
test('worker-no-queue', () => {
  has(design([['w', 'worker'], ['db', 'postgres', 2]], [['w', 'db', 'sql']]), 'worker-no-queue')
  hasNot(design([['w', 'worker', 1, { schedule: '0 * * * *' }], ['db', 'postgres', 2]], [['w', 'db', 'sql']]), 'worker-no-queue')
})
test('cache-no-source', () => {
  has(design([['a', 'go-service'], ['r', 'redis', 2]], [['a', 'r', 'redis']]), 'cache-no-source')
  hasNot(design([['a', 'go-service'], ['r', 'redis', 2], ['db', 'postgres', 2]], [['a', 'r', 'redis'], ['a', 'db', 'sql']]), 'cache-no-source')
  hasNot(design([['a', 'go-service'], ['r', 'redis', 2, { role: 'primary' }]], [['a', 'r', 'redis']]), 'cache-no-source')
})
test('storage-without-cdn', () => {
  const d = design([['c', 'client'], ['s', 'object-storage']], [['c', 's', 's3']])
  assert.equal(find(d, 'storage-without-cdn')[0]?.severity, 'info')
  hasNot(design([['c', 'client'], ['cdn', 'cdn'], ['s', 'object-storage']], [['c', 'cdn', 'https'], ['cdn', 's', 's3'], ['c', 's', 's3', false, 'upload']]), 'storage-without-cdn')
})
test('external-on-request-path', () => {
  const d = design([['c', 'client'], ['a', 'go-service'], ['x', 'external-api']], [['c', 'a', 'https'], ['a', 'x', 'https']])
  has(d, 'external-on-request-path')
  d.nodes[2].config = { timeout: '2s' }
  hasNot(d, 'external-on-request-path')
  // a worker behind a queue is not on the request path
  hasNot(design([['c', 'client'], ['a', 'go-service'], ['k', 'kafka', 3], ['w', 'worker'], ['x', 'external-api']],
    [['c', 'a', 'https'], ['a', 'k', 'kafka', true], ['k', 'w', 'kafka', true], ['w', 'x', 'https']]), 'external-on-request-path')
})
test('no-monitoring', () => {
  const d = good(); d.nodes = d.nodes.filter((n) => n.id !== 'mon'); d.edges = d.edges.filter((e) => e.to !== 'mon')
  has(d, 'no-monitoring')
  const unwired = good(); unwired.edges = unwired.edges.filter((e) => e.to !== 'mon')
  assert.ok(find(unwired, 'no-monitoring')[0].message.includes('nothing is connected'))
  hasNot(unwired, 'disconnected') // not reported twice
})
test('disconnected', () => {
  const d = good(); d.nodes.push({ id: 'lonely', kind: 'redis', label: 'lonely', x: 0, y: 0, replicas: 2 })
  assert.deepEqual(find(d, 'disconnected').map((f) => f.nodeIds[0]), ['lonely'])
})
test('flow-gap', () => {
  const d = good()
  d.flows = [{ id: 'f', name: 'f', steps: [{ edge: 'e1' }, { edge: 'e3' }, { edge: 'nope' }] }]
  const f = find(d, 'flow-gap')
  assert.equal(f.length, 2)
  d.flows = [{ id: 'f', name: 'f', steps: [{ edge: 'e1' }, { edge: 'e2' }, { edge: 'e2', reverse: true }, { edge: 'e1', reverse: true }] }]
  hasNot(d, 'flow-gap')
})

// --- graph helpers ----------------------------------------------------------------
test('blastRadius: sync callers impacted, async/telemetry degraded', () => {
  const d = design(
    [['c', 'client'], ['api', 'go-service', 2], ['db', 'postgres', 2], ['k', 'kafka', 3], ['w', 'worker'], ['mon', 'monitoring']],
    [['c', 'api', 'https'], ['api', 'db', 'sql'], ['api', 'k', 'kafka', true], ['k', 'w', 'kafka', true], ['api', 'mon', 'otlp', true]],
  )
  const r = blastRadius(d, ['db'])
  assert.equal(r.get('db'), 'down'); assert.equal(r.get('api'), 'impacted'); assert.equal(r.get('c'), 'impacted'); assert.equal(r.get('w'), undefined)
  const r2 = blastRadius(d, ['k'])
  assert.equal(r2.get('api'), 'degraded'); assert.equal(r2.get('w'), 'degraded'); assert.equal(r2.get('c'), undefined)
  assert.equal(blastRadius(d, ['mon']).get('api'), 'degraded')
})
test('suggestFlow + flowImpact', () => {
  const d = archTemplates[0].design
  const f = suggestFlow(d)!
  assert.ok(f.steps.length >= 6)
  assert.equal(f.steps[0].edge, 'e1') // DNS first
  assert.deepEqual(rules({ ...d, flows: [f] }), []) // suggested flow is contiguous
  assert.equal(flowImpact(d, f, new Set(['db'])).status, 'broken')
  assert.equal(flowImpact(d, f, new Set()).status, 'ok')
})
test('parseDesign rejects junk and accepts templates', () => {
  assert.ok(parseDesign('{').error)
  assert.ok(parseDesign('{"nodes":[{"id":"a","kind":"toaster"}],"edges":[]}').error)
  const t = archTemplates[1].design
  assert.deepEqual(parseDesign(JSON.stringify(t)).design, t)
})

// --- new kinds and the consume role ------------------------------------------------
test('etcd quorum: < 3 members warns, even count is info, 3 and 5 are fine', () => {
  const mk = (r: number) => design([['api', 'kube-apiserver', 2], ['etcd', 'etcd', r]], [['api', 'etcd', 'grpc']])
  assert.equal(find(mk(1), 'etcd-quorum')[0].severity, 'warning')
  assert.equal(find(mk(2), 'etcd-quorum')[0].severity, 'warning')
  assert.equal(find(mk(4), 'etcd-quorum')[0].severity, 'info')
  hasNot(mk(3), 'etcd-quorum')
  hasNot(mk(5), 'etcd-quorum')
})
test('etcd bypass: only with an API server in front; telemetry and peers are fine', () => {
  const k8s = design(
    [['api', 'kube-apiserver', 2], ['etcd', 'etcd', 3], ['ctl', 'worker', 1, { schedule: 'controller' }], ['mon', 'monitoring']],
    [['api', 'etcd', 'grpc'], ['ctl', 'etcd', 'grpc'], ['etcd', 'mon', 'otlp', true]],
  )
  const f = find(k8s, 'etcd-bypass')
  assert.equal(f.length, 1)
  assert.deepEqual(f[0].edgeIds, ['e2'])
  // an application's own etcd (locks, elections) has no API server: no finding
  hasNot(design([['svc', 'go-service', 3], ['etcd', 'etcd', 3]], [['svc', 'etcd', 'grpc']]), 'etcd-bypass')
})
test('etcd: wrong protocol warns, clients must not reach it', () => {
  has(design([['svc', 'go-service', 2], ['etcd', 'etcd', 3]], [['svc', 'etcd', 'http']]), 'protocol-mismatch')
  hasNot(design([['svc', 'go-service', 2], ['etcd', 'etcd', 3]], [['svc', 'etcd', 'grpc']]), 'protocol-mismatch')
  has(design([['c', 'client'], ['etcd', 'etcd', 3]], [['c', 'etcd', 'grpc']]), 'client-to-datastore')
  // etcd is a datastore: it does not call services
  has(design([['svc', 'go-service', 2], ['etcd', 'etcd', 3]], [['etcd', 'svc', 'grpc']]), 'datastore-initiates')
})
test('secret manager over plaintext warns; HTTPS is fine', () => {
  has(design([['svc', 'go-service', 2], ['sm', 'secret-manager']], [['svc', 'sm', 'http']]), 'secret-plaintext')
  hasNot(design([['svc', 'go-service', 2], ['sm', 'secret-manager']], [['svc', 'sm', 'https']]), 'secret-plaintext')
})
test("role 'consume': counts as a consumer, does not break the consumer, round-trips through JSON", () => {
  const d = design(
    [['api', 'go-service', 2], ['k', 'kafka', 3], ['w', 'worker', 2], ['db', 'postgres', 2], ['mon', 'monitoring']],
    [['api', 'k', 'kafka', true], ['w', 'k', 'kafka', true], ['w', 'db', 'sql'], ['api', 'mon', 'otlp', true], ['w', 'mon', 'otlp', true]],
  )
  // without the role (and no label) the worker looks like a second producer
  has(d, 'broker-no-consumer')
  has(d, 'worker-no-queue')
  const withRole: ArchDesign = { ...d, edges: d.edges.map((e) => (e.id === 'e2' ? { ...e, role: 'consume' as const } : e)) }
  hasNot(withRole, 'broker-no-consumer')
  hasNot(withRole, 'worker-no-queue')
  // broker down: the consumer is degraded, not impacted
  assert.equal(blastRadius(withRole, ['k']).get('w'), 'degraded')
  assert.deepEqual(parseDesign(JSON.stringify(withRole)).design!.edges[1].role, 'consume')
  // on a non-broker the role is flagged (info)
  const odd: ArchDesign = { ...withRole, edges: withRole.edges.map((e) => (e.id === 'e3' ? { ...e, role: 'consume' as const } : e)) }
  assert.equal(find(odd, 'consume-role')[0].severity, 'info')
})

console.log(`${passed} passed, ${failures.length} failed`)
for (const f of failures) console.log('FAIL', f)
if (failures.length) throw new Error(`${failures.length} validator test(s) failed`)
