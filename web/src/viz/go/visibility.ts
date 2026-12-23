/**
 * Go visibility rules, as a pure model (runs under node for tests):
 * - exported identifiers: first character is a Unicode upper-case letter (Lu),
 *   per the language spec "Exported identifiers";
 * - the go command's `internal/` rule: a package whose path contains an
 *   `internal` element may be imported only by packages rooted at the parent
 *   of the LAST `internal` element (cmd/go/internal/load: findInternal).
 * Compiler / go command messages were captured with go1.27.5.
 */
import type { VisPackage, VisibilityPreset } from '../../types/viz.ts'

export function isExported(name: string): boolean {
  return /^\p{Lu}/u.test(name)
}

/** Package name used in qualified identifiers: last path element (a trailing /vN major suffix is skipped). */
export function pkgName(path: string): string {
  const parts = path.split('/')
  let last = parts[parts.length - 1]
  if (/^v\d+$/.test(last) && parts.length > 1) last = parts[parts.length - 2]
  return last.replace(/[^\p{L}\p{N}_]/gu, '_')
}

const hasPathPrefix = (s: string, prefix: string) => s === prefix || s.startsWith(prefix + '/')

/** The directory tree that may import `path`, or null if `path` has no internal element. */
export function internalRoot(path: string): string | null {
  let i: number
  if (path.endsWith('/internal')) i = path.length - 'internal'.length
  else if (path.includes('/internal/')) i = path.lastIndexOf('/internal/') + 1
  else if (path === 'internal' || path.startsWith('internal/')) i = 0
  else return null
  return i > 0 ? path.slice(0, i - 1) : ''
}

export interface ImportVerdict {
  ok: boolean
  /** Why, in one sentence. */
  reason: string
  /** go command error when not ok. */
  error?: string
}

/** A package that declares `main()` is treated as `package main`: a program, not importable. */
export const isCommand = (p: VisPackage) => (p.idents ?? []).includes('main()')

export function canImport(importer: string, target: string, pkgs: VisPackage[] = []): ImportVerdict {
  if (importer === target) return { ok: true, reason: 'same package (no import needed)' }
  const t = pkgs.find((p) => p.path === target)
  if (t && isCommand(t))
    return { ok: false, reason: 'package main is a program: no other package can import it', error: `import "${target}" is a program, not an importable package` }
  const root = internalRoot(target)
  if (root === null) return { ok: true, reason: 'no internal element: any package may import it' }
  if (root !== '' && hasPathPrefix(importer, root))
    return { ok: true, reason: `internal package: ${importer} is inside ${root}/, the parent of internal/` }
  return {
    ok: false,
    reason: root ? `internal package: only packages under ${root}/ may import it` : 'internal package at the root: only the standard library may import it',
    error: `use of internal package ${target} not allowed`,
  }
}

export interface Ident {
  /** `New()`, `Cart`, `Cart.Items`, `Cart.Total()` … */
  raw: string
  /** Owning type for fields/methods. */
  owner?: string
  name: string
  kind: 'func' | 'name' | 'field' | 'method'
}

export function parseIdent(raw: string): Ident {
  const call = raw.endsWith('()')
  const body = call ? raw.slice(0, -2) : raw
  const dot = body.indexOf('.')
  if (dot < 0) return { raw, name: body, kind: call ? 'func' : 'name' }
  return { raw, owner: body.slice(0, dot), name: body.slice(dot + 1), kind: call ? 'method' : 'field' }
}

/** A value of the owner type, as a learner would name it: `Cart` → `c`. */
export const recvVar = (owner: string) => owner.charAt(0).toLowerCase()

export interface RefVerdict extends ImportVerdict {
  /** Go code making the reference from the importer. */
  code: string
  /** Which rule decided: import (internal), export, or same package. */
  rule: 'internal' | 'export' | 'same-package'
}

/** Split `example.com/shop/cart.Cart.discount` into package path and identifier. */
export function splitRef(ref: string, pkgs: VisPackage[]): { pkg: string; ident: Ident } {
  const match = pkgs
    .map((p) => p.path)
    .filter((p) => ref.startsWith(p + '.'))
    .sort((a, b) => b.length - a.length)[0]
  if (!match) throw new Error(`reference ${JSON.stringify(ref)} names no known package`)
  return { pkg: match, ident: parseIdent(ref.slice(match.length + 1)) }
}

export function checkRef(from: string, ref: string, pkgs: VisPackage[]): RefVerdict {
  const { pkg, ident } = splitRef(ref, pkgs)
  const same = from === pkg
  const q = same ? '' : pkgName(pkg) + '.'
  const code =
    ident.kind === 'func'
      ? `${q}${ident.name}()`
      : ident.kind === 'name'
        ? `${q}${ident.name}`
        : `${recvVar(ident.owner!)}.${ident.name}${ident.kind === 'method' ? '()' : ''}`
  if (same) return { ok: true, rule: 'same-package', code, reason: 'inside its own package every identifier is visible, exported or not' }
  const imp = canImport(from, pkg, pkgs)
  if (!imp.ok) return { ...imp, rule: 'internal', code }
  if (isExported(ident.name))
    return { ok: true, rule: 'export', code, reason: `${ident.name} starts with an upper-case letter: exported` }
  const what = ident.kind === 'field' ? 'field' : ident.kind === 'method' ? 'method' : null
  return {
    ok: false,
    rule: 'export',
    code,
    reason: `${ident.name} starts with a lower-case letter: unexported, visible only inside package ${pkgName(pkg)}`,
    error: what
      ? `${recvVar(ident.owner!)}.${ident.name} undefined (cannot refer to unexported ${what} ${ident.name})`
      : `undefined: ${pkgName(pkg)}.${ident.name}`,
  }
}

// ---------------------------------------------------------------------------
// Presets (messages above verified with go1.27.5 on these exact packages)

export const VIS_PRESETS: Record<
  VisibilityPreset,
  { title: string; module: string; packages: VisPackage[]; tour: { from: string; ref: string }[] }
> = {
  exported: {
    title: 'Exported or not: the first letter decides',
    module: 'example.com/shop',
    packages: [
      {
        path: 'example.com/shop/cart',
        idents: ['Cart', 'Cart.Items', 'Cart.discount', 'Cart.Total()', 'Cart.applyDiscount()', 'New()', 'maxItems'],
      },
      { path: 'example.com/shop/cmd/shop', idents: ['main()'] },
    ],
    tour: [
      { from: 'example.com/shop/cmd/shop', ref: 'example.com/shop/cart.New()' },
      { from: 'example.com/shop/cmd/shop', ref: 'example.com/shop/cart.Cart.Items' },
      { from: 'example.com/shop/cmd/shop', ref: 'example.com/shop/cart.Cart.discount' },
      { from: 'example.com/shop/cmd/shop', ref: 'example.com/shop/cart.Cart.Total()' },
      { from: 'example.com/shop/cmd/shop', ref: 'example.com/shop/cart.Cart.applyDiscount()' },
      { from: 'example.com/shop/cmd/shop', ref: 'example.com/shop/cart.maxItems' },
      { from: 'example.com/shop/cart', ref: 'example.com/shop/cart.Cart.discount' },
    ],
  },
  internal: {
    title: 'internal/: importable only from the parent tree',
    module: 'example.com/shop',
    packages: [
      { path: 'example.com/shop/cart', idents: ['Cart', 'New()'] },
      { path: 'example.com/shop/cart/internal/pricing', idents: ['Apply()'] },
      { path: 'example.com/shop/internal/db', idents: ['Open()'] },
      { path: 'example.com/shop/cmd/shop', idents: ['main()'] },
      { path: 'example.com/other/app', idents: ['main()'] },
    ],
    tour: [
      { from: 'example.com/shop/cmd/shop', ref: 'example.com/shop/internal/db.Open()' },
      { from: 'example.com/shop/cart', ref: 'example.com/shop/cart/internal/pricing.Apply()' },
      { from: 'example.com/shop/cmd/shop', ref: 'example.com/shop/cart/internal/pricing.Apply()' },
      { from: 'example.com/shop/cart/internal/pricing', ref: 'example.com/shop/internal/db.Open()' },
      { from: 'example.com/other/app', ref: 'example.com/shop/cart.New()' },
      { from: 'example.com/other/app', ref: 'example.com/shop/internal/db.Open()' },
    ],
  },
}
