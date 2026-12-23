/**
 * Tests for the MVS model. Run: `node src/viz/go/mvs.test.ts` (Node 22+).
 * Exits non-zero on failure.
 */
import { PRESETS, compareVersions, runMvs } from './mvs.ts'
import type { ModGraph } from '../../types/viz.ts'

let failed = 0
let passed = 0
function check(name: string, cond: boolean, info?: unknown) {
  if (cond) passed++
  else {
    failed++
    console.log('FAIL', name, info ?? '')
  }
}

// 1. semantic version precedence (semver.org §11 examples + Go pseudo-versions)
{
  const ordered = ['v1.0.0-alpha', 'v1.0.0-alpha.1', 'v1.0.0-alpha.beta', 'v1.0.0-beta', 'v1.0.0-beta.2', 'v1.0.0-beta.11', 'v1.0.0-rc.1', 'v1.0.0', 'v1.0.1', 'v1.2.0', 'v1.10.0', 'v2.0.0']
  for (let i = 0; i < ordered.length; i++)
    for (let j = 0; j < ordered.length; j++)
      check(`cmp ${ordered[i]} ${ordered[j]}`, Math.sign(compareVersions(ordered[i], ordered[j])) === Math.sign(i - j))
  check('pseudo < release', compareVersions('v0.0.0-20170915032832-14c0d48ead0c', 'v0.0.0') < 0)
  check('pseudo ordering by time', compareVersions('v0.0.0-20170915032832-14c0d48ead0c', 'v0.0.0-20180101000000-aaaaaaaaaaaa') < 0)
  check('pseudo after tag', compareVersions('v1.2.4-0.20191109021931-daa7c04131f5', 'v1.2.3') > 0)
  check('+incompatible ignored', compareVersions('v2.0.0+incompatible', 'v2.0.0') === 0)
  let threw = false
  try {
    compareVersions('1.2.3', 'v1.2.3')
  } catch {
    threw = true
  }
  check('rejects missing v', threw)
}

// 2. the Go Modules Reference example: highest of the minimums
{
  const r = runMvs(PRESETS.basic.graph)
  check('basic: A', r.selected['example.com/a'] === 'v1.2.0', r.selected)
  check('basic: B', r.selected['example.com/b'] === 'v1.2.0', r.selected)
  check('basic: C is max of minimums, not latest', r.selected['example.com/c'] === 'v1.4.0', r.selected)
  check('basic: D', r.selected['example.com/d'] === 'v1.2.0', r.selected)
  check(
    'basic: build list',
    r.buildList.join('|') === 'example.com/app|example.com/a v1.2.0|example.com/b v1.2.0|example.com/c v1.4.0|example.com/d v1.2.0',
    r.buildList,
  )
  check('basic: unreached versions never visited', !r.steps.at(-1)!.visited.includes('example.com/c@v1.5.0'))
  check('basic: C v1.3.0 is visited even though not selected', r.steps.at(-1)!.visited.includes('example.com/c@v1.3.0'))
  check('basic: each node visited once', new Set(r.steps.at(-1)!.visited).size === r.steps.at(-1)!.visited.length)
  // max never decreases
  for (let i = 1; i < r.steps.length; i++)
    for (const [p, v] of Object.entries(r.steps[i - 1].max)) check('max monotonic', compareVersions(r.steps[i].max[p], v) >= 0)

  const u = runMvs(PRESETS.basic.graph, true)
  check('basic upgrade: C', u.selected['example.com/c'] === 'v1.5.0', u.selected)
  check('basic upgrade: D follows C v1.5.0', u.selected['example.com/d'] === 'v1.3.0', u.selected)
}

// 3. quote: real requirement chain, pseudo-version, go get raises sampler
{
  const r = runMvs(PRESETS.quote.graph)
  check(
    'quote: build list',
    r.buildList.join('|') ===
      'example.com/hello|golang.org/x/text v0.0.0-20170915032832-14c0d48ead0c|rsc.io/quote v1.5.2|rsc.io/sampler v1.3.0',
    r.buildList,
  )
  const u = runMvs(PRESETS.quote.graph, true)
  check('quote upgrade: sampler v1.3.1', u.selected['rsc.io/sampler'] === 'v1.3.1', u.selected)
  check('quote upgrade: v1.99.99 never picked', !Object.values(u.selected).includes('v1.99.99'))
}

// 4. major versions are separate paths
{
  const r = runMvs(PRESETS.major.graph)
  check('major: c v1', r.selected['example.com/c'] === 'v1.4.0', r.selected)
  check('major: c/v2', r.selected['example.com/c/v2'] === 'v2.1.0', r.selected)
  const u = runMvs(PRESETS.major.graph, true)
  check('major upgrade: v1 moves', u.selected['example.com/c'] === 'v1.5.0')
  check('major upgrade: v2 untouched', u.selected['example.com/c/v2'] === 'v2.1.0')
}

// 5. a cycle and a downgrade-looking requirement: still the max, terminates
{
  const g: ModGraph = {
    main: 'm',
    requires: ['x@v1.0.0'],
    modules: [
      { path: 'x', version: 'v1.0.0', requires: ['y@v1.1.0'] },
      { path: 'y', version: 'v1.1.0', requires: ['x@v1.2.0'] },
      { path: 'x', version: 'v1.2.0', requires: ['y@v1.0.0'] },
      { path: 'y', version: 'v1.0.0' },
    ],
  }
  const r = runMvs(g)
  check('cycle: x', r.selected.x === 'v1.2.0', r.selected)
  check('cycle: y keeps the higher version', r.selected.y === 'v1.1.0', r.selected)
  let threw = false
  try {
    runMvs({ main: 'm', requires: ['nope@v1.0.0'], modules: [] })
  } catch {
    threw = true
  }
  check('missing module version is an error', threw)
}

console.log(`${passed} passed, ${failed} failed`)
if (failed) throw new Error(`${failed} MVS test(s) failed`)
