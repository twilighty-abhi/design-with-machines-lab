/**
 * Tests for the visibility model. Run: `node src/viz/go/visibility.test.ts`.
 */
import { VIS_PRESETS, canImport, checkRef, internalRoot, isExported, pkgName } from './visibility.ts'

let failed = 0
let passed = 0
function check(name: string, cond: boolean, info?: unknown) {
  if (cond) passed++
  else {
    failed++
    console.log('FAIL', name, info ?? '')
  }
}

// exported: Unicode Lu only
for (const [n, want] of [['Cart', true], ['cart', false], ['_Cart', false], ['Ölçü', true], ['ölçü', false], ['Δ', true], ['δ', false], ['日本', false], ['X1', true]] as const)
  check(`isExported(${n})`, isExported(n) === want)

check('pkgName', pkgName('example.com/shop/cart') === 'cart' && pkgName('example.com/mod/v2') === 'mod')

// internal roots follow cmd/go findInternal (last internal element wins)
check('root a/internal', internalRoot('a/b/internal') === 'a/b')
check('root a/internal/x', internalRoot('a/b/internal/x') === 'a/b')
check('root last internal', internalRoot('a/internal/b/internal/c') === 'a/internal/b')
check('root none', internalRoot('a/internals/x') === null)
check('root top', internalRoot('internal/x') === '')

check('import: sibling of parent ok', canImport('example.com/shop/cmd/shop', 'example.com/shop/internal/db').ok)
check('import: parent itself ok', canImport('example.com/shop/cart', 'example.com/shop/cart/internal/pricing').ok)
check('import: outside parent tree rejected', !canImport('example.com/shop/cmd/shop', 'example.com/shop/cart/internal/pricing').ok)
check('import: prefix is by path element', !canImport('example.com/shopping', 'example.com/shop/internal/db').ok)
check('import: other module rejected', canImport('example.com/other/app', 'example.com/shop/internal/db').error === 'use of internal package example.com/shop/internal/db not allowed')
check('import: last internal is the restrictive one', !canImport('a/internal/x', 'a/internal/b/internal/c').ok && canImport('a/internal/b/y', 'a/internal/b/internal/c').ok)

// messages captured from go1.27.5
{
  const P = VIS_PRESETS.exported.packages
  const from = 'example.com/shop/cmd/shop'
  const f = checkRef(from, 'example.com/shop/cart.Cart.discount', P)
  check('field msg', f.error === 'c.discount undefined (cannot refer to unexported field discount)', f)
  const m = checkRef(from, 'example.com/shop/cart.Cart.applyDiscount()', P)
  check('method msg', m.error === 'c.applyDiscount undefined (cannot refer to unexported method applyDiscount)', m)
  const c = checkRef(from, 'example.com/shop/cart.maxItems', P)
  check('const msg', c.error === 'undefined: cart.maxItems' && c.code === 'cart.maxItems', c)
  check('exported ok', checkRef(from, 'example.com/shop/cart.New()', P).ok)
  check('same package ok', checkRef('example.com/shop/cart', 'example.com/shop/cart.Cart.discount', P).rule === 'same-package')
}

check('package main not importable', canImport('example.com/other/app', 'example.com/shop/cmd/shop', VIS_PRESETS.internal.packages).error === 'import "example.com/shop/cmd/shop" is a program, not an importable package')

// every preset tour resolves
for (const [id, p] of Object.entries(VIS_PRESETS)) for (const t of p.tour) check(`${id} tour resolves`, typeof checkRef(t.from, t.ref, p.packages).ok === 'boolean')

// tour verdict pattern for the internal preset
check(
  'internal tour',
  VIS_PRESETS.internal.tour.map((t) => (checkRef(t.from, t.ref, VIS_PRESETS.internal.packages).ok ? 'y' : 'n')).join('') === 'yynyyn',
)

console.log(`${passed} passed, ${failed} failed`)
if (failed) throw new Error(`${failed} visibility test(s) failed`)
