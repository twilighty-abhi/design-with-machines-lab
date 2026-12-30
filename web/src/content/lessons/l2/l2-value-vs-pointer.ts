import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md.ts'

const traceCode = `package main

import "fmt"

type Money struct {
	Cents int64
}

func (m Money) Add(o Money) Money {
	return Money{m.Cents + o.Cents}
}

type Account struct {
	Balance Money
}

func (a *Account) Deposit(m Money) {
	a.Balance = a.Balance.Add(m)
}

func main() {
	fee := Money{50}
	total := fee.Add(Money{25})
	acct := &Account{}
	alias := acct
	alias.Deposit(total)
	fmt.Println(fee.Cents, total.Cents, acct.Balance.Cents)
}`

const fee = { name: 'fee', type: 'Money', value: '{50}', addr: '0xc000012080' }
const total = { name: 'total', type: 'Money', value: '{75}', addr: '0xc000012088' }
const acct = (bal: string, changed = false) => ({ id: 'acct', label: 'Account', fields: [{ name: 'Balance', type: 'Money', value: `{${bal}}`, changed: changed || undefined }] })
const ptr = (name: string, changed = false) => ({ name, type: '*Account', value: '0xc000014070', pointsTo: 'acct', changed: changed || undefined })

export const lesson: Lesson = {
  id: 'l2-value-vs-pointer',
  moduleId: 'l2-m12-value-pointer-semantics',
  title: 'Value vs pointer semantics',
  minutes: 14,
  glossary: ['value-semantics', 'pointer', 'pass-by-value', 'pointer-receiver', 'shallow-copy'],
  objectives: [
    'Classify a type as having value semantics (like `time.Time`) or pointer semantics (like `*os.File`)',
    'Apply one semantic consistently: constructors, receivers, parameters, and collection element types',
    'Predict mutation visibility for each semantic',
    'Avoid the hybrids that break value semantics (shared slices inside "values", copied entities)',
  ],
  skills: ['fundamentals', 'data-structures'],
  intro: md(
    "Go makes you choose, for every type, how its values are **shared**. With **value semantics**, each copy is independent: assigning or passing a `time.Time` gives the receiver its own time, and operations like `t.Add(d)` return a new value instead of changing `t`. With **pointer semantics**, there is one underlying thing with an **identity**, and everyone holds a pointer to it: an `*os.File` represents one open file, and copying the pointer never duplicates the file.",
    "The standard library is a good guide. Value semantics: `time.Time`, `time.Duration`, `netip.Addr`. Pointer semantics: `*os.File`, `*bytes.Buffer`, `*http.Client`, `*sql.DB`, `*strings.Builder`.",
    "The rule that matters most is **consistency**. Once you decide a type is a value or an entity, every API touching it should agree: how it's constructed, its receivers, how it's passed, and how it's stored in slices and maps. Mixing them is where the bugs are.",
  ),
  analogy: md(
    "A value is like a number written on paper: if I copy \"42\" onto my paper and change it to 43, your 42 is unaffected, and two 42s are interchangeable. An entity is like a bank account: there is exactly one account #1001, and whoever has its number sees the same balance. Photocopying a bank statement does not create a second account; pretending it does is how money \"disappears\".",
  ),
  visual: {
    spec: {
      kind: 'exec',
      props: {
        title: 'Money is a value; Account is an entity',
        code: traceCode,
        steps: [
          { line: 22, note: '`fee` is a `Money` value in `main`\'s frame.', frames: [{ func: 'main', vars: [{ ...fee, changed: true }] }] },
          { line: 10, note: '`fee.Add(...)` receives a **copy** of `fee` as `m` and builds a new `Money`. Nothing is modified.', frames: [{ func: 'main', vars: [fee] }, { func: 'Add', vars: [{ name: 'm', type: 'Money', value: '{50}', changed: true }, { name: 'o', type: 'Money', value: '{25}', changed: true }] }] },
          { line: 23, note: 'The result is a separate value, `total`. `fee` is still 50: value semantics.', frames: [{ func: 'main', vars: [fee, { ...total, changed: true }] }] },
          { line: 24, note: '`acct` points at the one `Account` entity (on the heap in this model).', frames: [{ func: 'main', vars: [fee, total, ptr('acct', true)] }], heap: [acct('0')] },
          { line: 25, note: '`alias := acct` copies the **pointer**: still one account, two handles.', frames: [{ func: 'main', vars: [fee, total, ptr('acct'), ptr('alias', true)] }], heap: [acct('0')] },
          { line: 18, note: '`Deposit` has a pointer receiver; it replaces the balance with a new `Money` value computed by `Add`.', frames: [{ func: 'main', vars: [fee, total, ptr('acct'), ptr('alias')] }, { func: 'Deposit', vars: [ptr('a', true), { name: 'm', type: 'Money', value: '{75}' }] }], heap: [acct('75', true)] },
          { line: 27, note: 'The deposit made through `alias` is visible through `acct`. `fee` and `total` never changed.', frames: [{ func: 'main', vars: [fee, total, ptr('acct'), ptr('alias')] }], heap: [acct('75')], output: '50 75 75\n' },
        ],
      },
    },
    caption: md(
      "`Money` values are copied freely and never mutated in place. The `Account` exists once; every `*Account` is a handle to it. Note the combination: the entity *contains* a value-semantic field and updates it by replacement. Addresses and heap placement are illustrative.",
    ),
  },
  internals: md(
    "### What the language gives you",
    "- Assignment and argument passing always copy the value (spec). A struct copy is independent **except** for what its pointer, slice, map, channel and func fields refer to.\n- Methods with value receivers operate on a copy; methods with pointer receivers operate on the original. Method sets differ: only `*T` has pointer-receiver methods.\n- Comparability: value types made of comparable fields support `==` and can be map keys. For entities, `==` on pointers compares identity.",
    "### How to tell which semantic a type wants",
    "- **Value semantics** fits data defined entirely by its contents: dates, amounts, coordinates, IDs, small configs. Two equal values are interchangeable. Typical API: `func New(...) T`, value receivers, methods return modified copies, `[]T` and `map[K]T` storage.\n- **Pointer semantics** fits things with identity or lifecycle: open files, connections, caches, accounts, anything with a mutex. Typical API: `func New(...) *T`, pointer receivers, `[]*T` or `map[K]*T` storage, and the zero value or constructor documented.",
    "### gc implementation detail",
    "Value types are copied with plain memory moves, often in registers, and can stay on the stack. Pointer-semantic types usually live on the heap because they are shared. Neither is \"faster\" in general: small values avoid allocation and GC work; large values passed by pointer avoid copying. Choose by meaning first.",
  ),
  deepDive: md(
    "### time.Time: a value done right",
    "`time.Time` has value receivers everywhere. `t.Add(d)`, `t.UTC()`, `t.Truncate(d)` all return new times. The docs say programs \"should typically store and pass them as values, not pointers\". It contains a `*Location` pointer, but locations are never mutated after creation, so sharing it doesn't break the value semantic.",
    "### os.File: an entity done right",
    "`os.Open` returns `*os.File`, every method has a pointer receiver, and there is no way to obtain a meaningful `os.File` value. There is one file descriptor, so a copy could never be an independent file. (The `os.File` struct itself holds only a pointer to its real state; the source notes this extra indirection stops clients from overwriting that state, which could make the finalizer close the wrong descriptor.)",
    "### The hybrid trap",
    "A struct with value receivers but a slice field is only *shallowly* a value. Methods that modify the slice's elements leak changes into every copy:",
    fence(`type Polygon struct{ Pts []Point }

func (p Polygon) Scale(k float64) Polygon {
	for i := range p.Pts {
		p.Pts[i].X *= k // writes into the shared backing array!
	}
	return p
}`),
    "A true value-semantic `Scale` clones `Pts` before writing. Either make the slice immutable in practice, clone on write, or switch the type to pointer semantics.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"fmt"
	"time"
)

type Date struct {
	Y int
	M time.Month
	D int
}

func (d Date) AddDays(n int) Date {
	t := time.Date(d.Y, d.M, d.D+n, 0, 0, 0, 0, time.UTC)
	return Date{t.Year(), t.Month(), t.Day()}
}

func (d Date) String() string {
	return fmt.Sprintf("%04d-%02d-%02d", d.Y, d.M, d.D)
}

type Account struct {
	ID      int
	Owner   string
	Balance int
}

func NewAccount(id int, owner string) *Account {
	return &Account{ID: id, Owner: owner}
}

func (a *Account) Deposit(n int) { a.Balance += n }

type Bank struct {
	accounts map[int]*Account
}

func main() {
	start := Date{2026, time.December, 30}
	due := start.AddDays(3)
	fmt.Println(start, due)

	holidays := map[Date]string{{2026, time.December, 25}: "xmas"}
	fmt.Println(holidays[Date{2026, 12, 25}])

	a := NewAccount(1, "ann")
	bank := Bank{accounts: map[int]*Account{a.ID: a}}
	bank.accounts[1].Deposit(100)
	a.Deposit(5)
	fmt.Println(a.Balance, bank.accounts[1] == a)

	byValue := []Account{{ID: 2, Balance: 10}}
	for _, acc := range byValue {
		acc.Deposit(1)
	}
	byPtr := []*Account{{ID: 3, Balance: 10}}
	for _, acc := range byPtr {
		acc.Deposit(1)
	}
	fmt.Println(byValue[0].Balance, byPtr[0].Balance)
}`,
    expectedOutput: `2026-12-30 2027-01-02
xmas
105 true
10 11`,
  },
  walkthrough: [
    { lines: [8, 21], text: "`Date` has value semantics: small, comparable, value receivers, and `AddDays` returns a new `Date` (using `time.Date`, which normalizes December 33 to January 2)." },
    { lines: [40, 42], text: "`start` is untouched by `AddDays`; `due` is a separate value." },
    { lines: [44, 45], text: "Because `Date` is a comparable value, it works as a map key, and a freshly built equal `Date` finds the entry." },
    { lines: [23, 37], text: "`Account` has pointer semantics: a constructor returning `*Account`, a pointer receiver, and a `Bank` that stores `*Account` in its map." },
    { lines: [47, 51], text: "Deposits through the map and through `a` hit the same entity: 105. Pointer equality checks identity." },
    { lines: [53, 61], text: "The cost of inconsistency: storing entities as values (`[]Account`) means `range` hands out copies, and deposits vanish. `[]*Account` keeps identity: 10 vs 11." },
  ],
  mistakes: [
    {
      title: 'Treating an entity as a value',
      wrong: `func payInterest(a Account) {
	a.Balance += a.Balance / 100 // updates a copy
}`,
      right: `func payInterest(a *Account) {
	a.Balance += a.Balance / 100
}`,
      explanation: "If a type has identity, every function that receives it should take `*T`. A value parameter creates a second, diverging \"account\" that is thrown away. No compiler error; the money just disappears.",
    },
    {
      title: 'Sharing a pointer to a value type',
      wrong: `deadline := &cfg.Start // *Date
*deadline = deadline.AddDays(7) // silently changes cfg.Start too`,
      right: `deadline := cfg.Start.AddDays(7) // a new, independent Date`,
      explanation: "Value-semantic types should be passed and stored as values. Pointers to them reintroduce shared mutation, the very thing the value semantic was meant to rule out. `time.Time`'s docs make the same recommendation.",
    },
    {
      title: 'A "value" type whose methods write into a shared slice',
      wrong: `func (p Polygon) Scale(k float64) Polygon {
	for i := range p.Pts {
		p.Pts[i].X *= k
	}
	return p
}`,
      right: `func (p Polygon) Scale(k float64) Polygon {
	p.Pts = slices.Clone(p.Pts)
	for i := range p.Pts {
		p.Pts[i].X *= k
	}
	return p
}`,
      explanation: "The receiver is a copy, but `Pts` still points at the caller's backing array, so the caller's polygon is scaled too. Clone before writing to keep value semantics honest.",
    },
  ],
  bestPractices: [
    "Decide per type: value (defined by contents) or entity (has identity/lifecycle). Write it in the doc comment if it's not obvious.",
    "Value types: return `T` from constructors, use value receivers, return new values from \"modifying\" methods, store as `[]T`/`map[K]T`.",
    "Entity types: return `*T`, use pointer receivers, pass `*T`, store `[]*T`/`map[K]*T`.",
    "Don't take pointers to value types to \"optimize\"; don't pass entities by value.",
    "Keep value types free of mutable shared internals (or clone on write).",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'One value type, one entity type. What does this print?',
      code: `package main

import "fmt"

type Point struct{ X, Y int }

func (p Point) Move(dx int) Point {
	p.X += dx
	return p
}

type Player struct {
	Name string
	Pos  Point
}

func (pl *Player) Step() { pl.Pos = pl.Pos.Move(1) }

func main() {
	a := Point{0, 0}
	b := a.Move(5)
	p1 := &Player{Name: "ann", Pos: a}
	p2 := p1
	p2.Step()
	p2.Step()
	fmt.Println(a, b, p1.Pos, p1 == p2)
}`,
      answer: '{0 0} {5 0} {2 0} true',
      explanation: "`Move` works on a copy and returns it, so `a` stays `{0 0}`. `p1` and `p2` are the same player; two steps through either move the one `Pos` to `{2 0}`.",
    },
    {
      kind: 'mcq',
      prompt: 'Which standard library type is designed for value semantics?',
      options: ['`os.File`', '`time.Time`', '`bytes.Buffer`', '`sync.Mutex`'],
      answer: 1,
      explanation: "`time.Time` is used as a value (methods return new times). Files are entities; `Buffer` and `Mutex` are stateful and must not be copied after use.",
    },
    {
      kind: 'findbug',
      prompt: 'Deposits made via `Find` never show up in `bank.accounts`. Click the line responsible.',
      code: `type Bank struct {
	accounts []Account
}

func (b *Bank) Find(id int) *Account {
	for _, a := range b.accounts {
		if a.ID == id {
			return &a
		}
	}
	return nil
}`,
      bugLines: [8],
      explanation: "`a` is a copy of the element, so `&a` points at the copy. Return `&b.accounts[i]` (loop with an index), or store entities as `[]*Account`.",
    },
  ],
  exercises: [
    {
      id: 'l2-value-vs-pointer-ex1',
      title: 'Find a player in place',
      kind: 'debug',
      difficulty: 'easy',
      prompt: md(
        "`Team.Find` should return a pointer to the player **inside** the team, so that `team.Find(\"ann\").Score += 5` updates the team. It currently returns a pointer to a copy. Fix it, keeping `players []Player` as the storage. Return `nil` if no player matches.",
      ),
      starter: `package main

import "fmt"

type Player struct {
	Name  string
	Score int
}

type Team struct {
	players []Player
}

func (t *Team) Add(name string) {
	t.players = append(t.players, Player{Name: name})
}

func (t *Team) Find(name string) *Player {
	for _, p := range t.players {
		if p.Name == name {
			return &p
		}
	}
	return nil
}

func main() {
	var t Team
	t.Add("ann")
	t.Add("bob")
	t.Find("bob").Score += 5
	fmt.Println(t.players)
}`,
      solution: `package main

import "fmt"

type Player struct {
	Name  string
	Score int
}

type Team struct {
	players []Player
}

func (t *Team) Add(name string) {
	t.players = append(t.players, Player{Name: name})
}

func (t *Team) Find(name string) *Player {
	for i := range t.players {
		if t.players[i].Name == name {
			return &t.players[i]
		}
	}
	return nil
}

func main() {
	var t Team
	t.Add("ann")
	t.Add("bob")
	t.Find("bob").Score += 5
	fmt.Println(t.players)
}`,
      hints: [
        "The range value variable `p` is a copy of each element.",
        "Loop with the index and take the address of the slice element: `&t.players[i]`.",
        "Such a pointer stays valid until the next `append` reallocates the slice; that's fine here, and worth remembering.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import "testing"

func TestFind(t *testing.T) {
	var team Team
	team.Add("ann")
	team.Add("bob")
	p := team.Find("bob")
	if p == nil || p.Name != "bob" {
		t.Fatalf("Find(bob) = %v", p)
	}
	p.Score += 5
	team.Find("bob").Score += 2
	if team.players[1].Score != 7 {
		t.Fatalf("bob's score in the team = %d, want 7", team.players[1].Score)
	}
	if team.Find("cid") != nil {
		t.Fatal("Find(cid) should be nil")
	}
}`,
      },
      expectedOutputDescription: '`TestFind` passes.',
    },
  ],
  summary: [
    'Value semantics: copies are independent, operations return new values (time.Time).',
    'Pointer semantics: one entity with identity, shared through pointers (*os.File).',
    'Pick one per type and apply it everywhere: constructors, receivers, parameters, slices and maps.',
    'Entities passed or stored by value lose updates; values shared by pointer lose their safety.',
    'Value types with slice or map fields must clone before writing to stay true values.',
  ],
  furtherReading: [
    { title: 'Package time: Time (store and pass as values)', url: 'https://pkg.go.dev/time#Time', kind: 'package' },
    { title: 'Package os: File', url: 'https://pkg.go.dev/os#File', kind: 'package' },
    { title: 'Go FAQ: Should I define methods on values or pointers?', url: 'https://go.dev/doc/faq#methods_on_values_or_pointers', kind: 'official' },
    { title: 'Go Code Review Comments: Receiver Type', url: 'https://go.dev/wiki/CodeReviewComments#receiver-type', kind: 'official' },
  ],
  thinking: {
    model:
      'Every type is either a value (like a number: copies are interchangeable and independent) or an entity (like a bank account: one thing with identity that everyone refers to). Decide which it is once, then let that decision drive constructors, receivers, parameters and the element type of every slice and map.',
    questions: [
      'If I copy this, do I have two equal values or a fake second copy of one real thing?',
      'Does it own a resource with identity: a file, connection, lock, cache or counter?',
      'Should operations change it in place or return a new value?',
      'Does a "value" type hide a slice or map field that copies would share?',
      'Do the constructor, receivers, parameters and collections all agree on the choice?',
    ],
    approach: [
      'Classify the type with the copy test: can two copies exist without lying about the world?',
      'For values: return `T` from constructors, use value receivers, make methods return new values, store `[]T`.',
      'For entities: return `*T`, use pointer receivers, pass `*T`, store `[]*T` or `map[K]*T`.',
      'Audit value types for reference-typed fields; clone them before writing, or make the type an entity.',
      'Grep for the odd one out: a `*Time`-style pointer to a value type, or an entity passed by value.',
    ],
    rulesOfThumb: [
      'Anything wrapping an OS resource, a mutex or a cache is an entity.',
      'Small, immutable, comparable data (money amounts, IDs, coordinates, times) is a value.',
      'Use a pointer to a value type only to express "optional", and prefer a separate `ok` flag or zero value when you can.',
      'Copying an entity by value is the bug that loses updates silently; the compiler will not warn you.',
    ],
    misconceptions: [
      {
        myth: 'Choosing value or pointer is a per-function decision about efficiency.',
        reality: 'It is a per-type decision about meaning. Mixing them for one type causes lost updates and surprising sharing.',
      },
      {
        myth: 'A struct passed by value is always safe from changes elsewhere.',
        reality: 'If it contains a slice, map or pointer, the copy still shares that data with the original.',
      },
    ],
    models: ['one-owner-per-resource', 'where-is-the-state', 'invariants-first'],
  },
}
