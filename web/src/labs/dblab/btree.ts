/**
 * A real B+tree (keys only, set semantics) used both by the teaching SQL engine's
 * indexes and by the B-tree view. Order m = max children of an internal node;
 * a node holds at most m-1 keys. Leaves are linked left→right for range scans.
 *
 * Textbook rebalancing on delete (borrow / merge). PostgreSQL's nbtree differs:
 * it never merges half-empty pages; VACUUM only removes pages that become empty.
 */

export type Cmp<K> = (a: K, b: K) => number

export interface BNode<K> {
  id: number
  leaf: boolean
  keys: K[]
  children: BNode<K>[]
  next: BNode<K> | null
}

/** Plain, immutable copy of a tree for rendering. */
export interface SnapNode<K> {
  id: number
  leaf: boolean
  keys: K[]
  children?: SnapNode<K>[]
}

export type FrameKind = 'visit' | 'insert' | 'overflow' | 'split' | 'root' | 'found' | 'notfound' | 'scan' | 'delete' | 'borrow' | 'merge' | 'shrink' | 'done'
export interface BFrame<K> {
  kind: FrameKind
  tree: SnapNode<K> | null
  /** Node ids to highlight. */
  hl: number[]
  note: string
}
export type Rec = (kind: FrameKind, hl: number[], note: string) => void

export class BTree<K> {
  readonly order: number
  readonly cmp: Cmp<K>
  root: BNode<K>
  size = 0
  private nextId = 1
  /** Write counters (node writes), for the write-amplification view. */
  splits = 0

  constructor(order: number, cmp: Cmp<K>) {
    if (order < 3) throw new Error('B-tree order must be at least 3')
    this.order = order
    this.cmp = cmp
    this.root = this.node(true)
  }

  get maxKeys() {
    return this.order - 1
  }
  get minLeafKeys() {
    return Math.ceil((this.order - 1) / 2)
  }
  get minChildren() {
    return Math.ceil(this.order / 2)
  }

  private node(leaf: boolean): BNode<K> {
    return { id: this.nextId++, leaf, keys: [], children: [], next: null }
  }

  /** Index of the child to descend into for `key` (keys equal to a separator live to its right). */
  private childIndex(n: BNode<K>, key: K): number {
    let lo = 0
    let hi = n.keys.length
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if (this.cmp(n.keys[mid], key) <= 0) lo = mid + 1
      else hi = mid
    }
    return lo
  }

  /** First position in a leaf with keys[pos] >= key. */
  private lowerBound(keys: K[], key: K): number {
    let lo = 0
    let hi = keys.length
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if (this.cmp(keys[mid], key) < 0) lo = mid + 1
      else hi = mid
    }
    return lo
  }

  height(): number {
    let h = 1
    let n = this.root
    while (!n.leaf) {
      n = n.children[0]
      h++
    }
    return h
  }

  stats() {
    let nodes = 0
    let leaves = 0
    let keysInLeaves = 0
    const walk = (n: BNode<K>) => {
      nodes++
      if (n.leaf) {
        leaves++
        keysInLeaves += n.keys.length
      } else n.children.forEach(walk)
    }
    walk(this.root)
    return { nodes, leaves, height: this.height(), size: this.size, fill: leaves ? keysInLeaves / (leaves * this.maxKeys) : 0 }
  }

  snapshot(): SnapNode<K> {
    const s = (n: BNode<K>): SnapNode<K> => (n.leaf ? { id: n.id, leaf: true, keys: [...n.keys] } : { id: n.id, leaf: false, keys: [...n.keys], children: n.children.map(s) })
    return s(this.root)
  }

  /** Descend to the leaf that would contain `key`. Returns the path (root first). */
  private path(key: K): { nodes: BNode<K>[]; idx: number[] } {
    const nodes: BNode<K>[] = [this.root]
    const idx: number[] = []
    let n = this.root
    while (!n.leaf) {
      const i = this.childIndex(n, key)
      idx.push(i)
      n = n.children[i]
      nodes.push(n)
    }
    return { nodes, idx }
  }

  has(key: K): boolean {
    const { nodes } = this.path(key)
    const leaf = nodes[nodes.length - 1]
    const p = this.lowerBound(leaf.keys, key)
    return p < leaf.keys.length && this.cmp(leaf.keys[p], key) === 0
  }

  search(key: K, rec?: Rec): { found: boolean; path: number[] } {
    const { nodes } = this.path(key)
    nodes.forEach((n, d) => rec?.('visit', [n.id], d === 0 ? `Start at the root (level 1).` : `Descend to level ${d + 1}.`))
    const leaf = nodes[nodes.length - 1]
    const p = this.lowerBound(leaf.keys, key)
    const found = p < leaf.keys.length && this.cmp(leaf.keys[p], key) === 0
    rec?.(found ? 'found' : 'notfound', [leaf.id], found ? `Found in the leaf after reading ${nodes.length} node(s).` : `Not in the leaf: the key does not exist (${nodes.length} node reads).`)
    return { found, path: nodes.map((n) => n.id) }
  }

  insert(key: K, rec?: Rec): boolean {
    const { nodes, idx } = this.path(key)
    nodes.forEach((n, d) => rec?.('visit', [n.id], d === 0 ? 'Start at the root.' : `Descend to level ${d + 1}.`))
    const leaf = nodes[nodes.length - 1]
    const p = this.lowerBound(leaf.keys, key)
    if (p < leaf.keys.length && this.cmp(leaf.keys[p], key) === 0) {
      rec?.('notfound', [leaf.id], 'Key already present; nothing inserted.')
      return false
    }
    leaf.keys.splice(p, 0, key)
    this.size++
    if (leaf.keys.length <= this.maxKeys) {
      rec?.('insert', [leaf.id], `Insert into the leaf (${leaf.keys.length}/${this.maxKeys} keys). No split needed.`)
      return true
    }
    rec?.('overflow', [leaf.id], `Leaf now has ${leaf.keys.length} keys > max ${this.maxKeys}: it must split.`)
    // split leaf
    let level = nodes.length - 1
    const mid = Math.ceil(leaf.keys.length / 2)
    const right = this.node(true)
    right.keys = leaf.keys.splice(mid)
    right.next = leaf.next
    leaf.next = right
    this.splits++
    let upKey = right.keys[0]
    let newChild: BNode<K> = right
    let left: BNode<K> = leaf
    while (true) {
      if (level === 0) {
        const r = this.node(false)
        r.keys = [upKey]
        r.children = [left, newChild]
        this.root = r
        rec?.('root', [r.id, left.id, newChild.id], 'The root split: a new root is created and the tree grows one level taller.')
        return true
      }
      const parent = nodes[level - 1]
      const ci = idx[level - 1]
      parent.keys.splice(ci, 0, upKey)
      parent.children.splice(ci + 1, 0, newChild)
      rec?.('split', [left.id, newChild.id, parent.id], `Split into two nodes; separator pushed up to the parent (now ${parent.children.length} children).`)
      if (parent.children.length <= this.order) return true
      // split internal node
      const leftCount = Math.ceil(parent.children.length / 2)
      const r = this.node(false)
      upKey = parent.keys[leftCount - 1]
      r.keys = parent.keys.splice(leftCount)
      parent.keys.pop() // the separator moving up
      r.children = parent.children.splice(leftCount)
      this.splits++
      rec?.('overflow', [parent.id], `Internal node exceeded ${this.order} children: it splits too.`)
      left = parent
      newChild = r
      level--
    }
  }

  delete(key: K, rec?: Rec): boolean {
    const { nodes, idx } = this.path(key)
    nodes.forEach((n, d) => rec?.('visit', [n.id], d === 0 ? 'Start at the root.' : `Descend to level ${d + 1}.`))
    const leaf = nodes[nodes.length - 1]
    const p = this.lowerBound(leaf.keys, key)
    if (!(p < leaf.keys.length && this.cmp(leaf.keys[p], key) === 0)) {
      rec?.('notfound', [leaf.id], 'Key not found; nothing deleted.')
      return false
    }
    leaf.keys.splice(p, 1)
    this.size--
    rec?.('delete', [leaf.id], `Removed from the leaf (${leaf.keys.length} keys left; minimum ${this.minLeafKeys}).`)
    let level = nodes.length - 1
    while (level > 0) {
      const n = nodes[level]
      const parent = nodes[level - 1]
      const ci = idx[level - 1]
      const under = n.leaf ? n.keys.length < this.minLeafKeys : n.children.length < this.minChildren
      if (!under) break
      const ls = ci > 0 ? parent.children[ci - 1] : null
      const rs = ci < parent.children.length - 1 ? parent.children[ci + 1] : null
      if (n.leaf) {
        if (ls && ls.keys.length > this.minLeafKeys) {
          n.keys.unshift(ls.keys.pop()!)
          parent.keys[ci - 1] = n.keys[0]
          rec?.('borrow', [ls.id, n.id, parent.id], 'Underflow: borrow a key from the left sibling and update the separator.')
          break
        }
        if (rs && rs.keys.length > this.minLeafKeys) {
          n.keys.push(rs.keys.shift()!)
          parent.keys[ci] = rs.keys[0]
          rec?.('borrow', [rs.id, n.id, parent.id], 'Underflow: borrow a key from the right sibling and update the separator.')
          break
        }
        if (ls) {
          ls.keys.push(...n.keys)
          ls.next = n.next
          parent.keys.splice(ci - 1, 1)
          parent.children.splice(ci, 1)
          rec?.('merge', [ls.id, parent.id], 'Underflow: merge with the left sibling; the parent loses a separator.')
        } else if (rs) {
          n.keys.push(...rs.keys)
          n.next = rs.next
          parent.keys.splice(ci, 1)
          parent.children.splice(ci + 1, 1)
          rec?.('merge', [n.id, parent.id], 'Underflow: merge with the right sibling; the parent loses a separator.')
        }
      } else {
        if (ls && ls.children.length > this.minChildren) {
          n.children.unshift(ls.children.pop()!)
          n.keys.unshift(parent.keys[ci - 1])
          parent.keys[ci - 1] = ls.keys.pop()!
          rec?.('borrow', [ls.id, n.id, parent.id], 'Internal underflow: rotate a child from the left sibling through the parent.')
          break
        }
        if (rs && rs.children.length > this.minChildren) {
          n.children.push(rs.children.shift()!)
          n.keys.push(parent.keys[ci])
          parent.keys[ci] = rs.keys.shift()!
          rec?.('borrow', [rs.id, n.id, parent.id], 'Internal underflow: rotate a child from the right sibling through the parent.')
          break
        }
        if (ls) {
          ls.keys.push(parent.keys[ci - 1], ...n.keys)
          ls.children.push(...n.children)
          parent.keys.splice(ci - 1, 1)
          parent.children.splice(ci, 1)
          rec?.('merge', [ls.id, parent.id], 'Internal underflow: merge with the left sibling, pulling the separator down.')
        } else if (rs) {
          n.keys.push(parent.keys[ci], ...rs.keys)
          n.children.push(...rs.children)
          parent.keys.splice(ci, 1)
          parent.children.splice(ci + 1, 1)
          rec?.('merge', [n.id, parent.id], 'Internal underflow: merge with the right sibling, pulling the separator down.')
        }
      }
      level--
    }
    if (!this.root.leaf && this.root.children.length === 1) {
      this.root = this.root.children[0]
      rec?.('shrink', [this.root.id], 'The root has a single child: it is removed and the tree gets one level shorter.')
    }
    return true
  }

  /**
   * Ordered scan starting at the first key >= `from` (or the leftmost key when null).
   * `visit` returns false to stop. Returns the number of nodes read
   * (descent + every leaf touched) — the "pages" of an index scan.
   */
  scan(from: K | null, visit: (k: K) => boolean, rec?: Rec): { nodesRead: number; leavesRead: number } {
    let n = this.root
    let nodesRead = 1
    rec?.('visit', [n.id], 'Start at the root.')
    while (!n.leaf) {
      n = from === null ? n.children[0] : n.children[this.childIndex(n, from)]
      nodesRead++
      rec?.('visit', [n.id], 'Descend.')
    }
    let leavesRead = 1
    let p = from === null ? 0 : this.lowerBound(n.keys, from)
    let cur: BNode<K> | null = n
    while (cur) {
      for (; p < cur.keys.length; p++) {
        if (!visit(cur.keys[p])) {
          rec?.('done', [cur.id], 'Stop: the next key is past the end of the range.')
          return { nodesRead, leavesRead }
        }
      }
      cur = cur.next
      p = 0
      if (cur) {
        nodesRead++
        leavesRead++
        rec?.('scan', [cur.id], 'Follow the right-link to the next leaf (no need to go back up the tree).')
      }
    }
    rec?.('done', [], 'Reached the end of the last leaf.')
    return { nodesRead, leavesRead }
  }

  keys(): K[] {
    const out: K[] = []
    this.scan(null, (k) => (out.push(k), true))
    return out
  }

  /** Structural invariants. Returns a list of violations (empty = valid). */
  check(): string[] {
    const errs: string[] = []
    let leafDepth = -1
    const walk = (n: BNode<K>, depth: number, lo: K | null, hi: K | null, isRoot: boolean) => {
      for (let i = 1; i < n.keys.length; i++) if (this.cmp(n.keys[i - 1], n.keys[i]) >= 0) errs.push(`node ${n.id}: keys not strictly sorted`)
      for (const k of n.keys) {
        if (lo !== null && this.cmp(k, lo) < 0) errs.push(`node ${n.id}: key below its lower bound`)
        if (hi !== null && this.cmp(k, hi) >= 0) errs.push(`node ${n.id}: key not below its upper bound`)
      }
      if (n.keys.length > this.maxKeys) errs.push(`node ${n.id}: ${n.keys.length} keys > max ${this.maxKeys}`)
      if (n.leaf) {
        if (leafDepth === -1) leafDepth = depth
        else if (leafDepth !== depth) errs.push(`leaf ${n.id} at depth ${depth}, expected ${leafDepth} (unbalanced)`)
        if (!isRoot && n.keys.length < this.minLeafKeys) errs.push(`leaf ${n.id}: ${n.keys.length} keys < min ${this.minLeafKeys}`)
        return
      }
      if (n.children.length !== n.keys.length + 1) errs.push(`node ${n.id}: ${n.children.length} children for ${n.keys.length} keys`)
      if (n.children.length > this.order) errs.push(`node ${n.id}: ${n.children.length} children > order ${this.order}`)
      if (!isRoot && n.children.length < this.minChildren) errs.push(`node ${n.id}: ${n.children.length} children < min ${this.minChildren}`)
      if (isRoot && n.children.length < 2) errs.push('internal root with < 2 children')
      n.children.forEach((c, i) => walk(c, depth + 1, i === 0 ? lo : n.keys[i - 1], i === n.keys.length ? hi : n.keys[i], false))
    }
    walk(this.root, 0, null, null, true)
    const ks = this.keys()
    for (let i = 1; i < ks.length; i++) if (this.cmp(ks[i - 1], ks[i]) >= 0) errs.push('leaf chain not sorted')
    if (ks.length !== this.size) errs.push(`leaf chain has ${ks.length} keys, size is ${this.size}`)
    return errs
  }
}

/** Run an operation and capture a frame (tree snapshot + highlight) at every step. */
export function traced<K>(t: BTree<K>, op: (rec: Rec) => void): BFrame<K>[] {
  const frames: BFrame<K>[] = [{ kind: 'visit', tree: t.snapshot(), hl: [], note: 'Before the operation.' }]
  op((kind, hl, note) => frames.push({ kind, tree: t.snapshot(), hl, note }))
  frames.push({ kind: 'done', tree: t.snapshot(), hl: frames[frames.length - 1]?.hl ?? [], note: 'Done.' })
  return frames
}

export const numCmp: Cmp<number> = (a, b) => a - b
