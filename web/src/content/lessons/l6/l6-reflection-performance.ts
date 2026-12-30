import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l6b.ts'

const exampleCode = `package main

import (
	"fmt"
	"reflect"
	"strconv"
	"strings"
	"sync"
	"testing"
)

type Server struct {
	Host  string \`kv:"host"\`
	Port  int    \`kv:"port"\`
	Debug bool   // no tag: skipped
}

// encodeSlow inspects the type's fields and tags on every call.
func encodeSlow(v any) string {
	rv := reflect.ValueOf(v)
	rt := rv.Type()
	var parts []string
	for i := range rt.NumField() {
		key := rt.Field(i).Tag.Get("kv")
		if key == "" {
			continue
		}
		parts = append(parts, key+"="+format(rv.Field(i)))
	}
	return strings.Join(parts, ";")
}

type field struct {
	index int
	key   string
}

var plans sync.Map // reflect.Type -> []field

// encodeCached computes the field plan once per type.
func encodeCached(v any) string {
	rv := reflect.ValueOf(v)
	rt := rv.Type()
	p, ok := plans.Load(rt)
	if !ok {
		var fs []field
		for i := range rt.NumField() {
			if key := rt.Field(i).Tag.Get("kv"); key != "" {
				fs = append(fs, field{i, key})
			}
		}
		p, _ = plans.LoadOrStore(rt, fs)
	}
	var b strings.Builder
	b.Grow(64)
	for i, f := range p.([]field) {
		if i > 0 {
			b.WriteByte(';')
		}
		b.WriteString(f.key)
		b.WriteByte('=')
		b.WriteString(format(rv.Field(f.index)))
	}
	return b.String()
}

// encodeDirect is what a code generator would write for Server.
func encodeDirect(s *Server) string {
	return "host=" + s.Host + ";port=" + strconv.Itoa(s.Port)
}

func format(v reflect.Value) string {
	switch v.Kind() {
	case reflect.String:
		return v.String()
	case reflect.Int:
		return strconv.FormatInt(v.Int(), 10)
	}
	return "?"
}

func main() {
	s := Server{Host: "db.internal", Port: 5432}
	fmt.Println(encodeSlow(s))
	fmt.Println(encodeSlow(s) == encodeCached(s), encodeCached(s) == encodeDirect(&s))

	a := func(f func()) float64 { return testing.AllocsPerRun(1000, f) }
	fmt.Println("slow   allocs/op:", a(func() { encodeSlow(s) }))
	fmt.Println("cached allocs/op:", a(func() { encodeCached(s) }))
	fmt.Println("direct allocs/op:", a(func() { encodeDirect(&s) }))
}`

const exStarter = `package main

import (
	"fmt"
	"reflect"
	"strings"
	"sync/atomic"
)

// planBuilds counts how often column plans are computed.
var planBuilds atomic.Int32

// buildColumns derives column names from a struct type: the \`db\` tag,
// or the lowercased field name; fields tagged \`db:"-"\` are skipped.
func buildColumns(t reflect.Type) []string {
	planBuilds.Add(1)
	var cols []string
	for i := range t.NumField() {
		f := t.Field(i)
		if !f.IsExported() {
			continue
		}
		name := f.Tag.Get("db")
		if name == "-" {
			continue
		}
		if name == "" {
			name = strings.ToLower(f.Name)
		}
		cols = append(cols, name)
	}
	return cols
}

// Columns returns the column names for the struct value v.
// It is called for every query, so it must be fast.
func Columns(v any) []string {
	return buildColumns(reflect.TypeOf(v))
}

type User struct {
	ID       int64  \`db:"user_id"\`
	Email    string
	Password string \`db:"-"\`
	Created  int64  \`db:"created_at"\`
}

func main() {
	fmt.Println(Columns(User{}))
	fmt.Println(Columns(User{}), planBuilds.Load())
}`

const exSolution = `package main

import (
	"fmt"
	"reflect"
	"slices"
	"strings"
	"sync"
	"sync/atomic"
)

// planBuilds counts how often column plans are computed.
var planBuilds atomic.Int32

// buildColumns derives column names from a struct type: the \`db\` tag,
// or the lowercased field name; fields tagged \`db:"-"\` are skipped.
func buildColumns(t reflect.Type) []string {
	planBuilds.Add(1)
	var cols []string
	for i := range t.NumField() {
		f := t.Field(i)
		if !f.IsExported() {
			continue
		}
		name := f.Tag.Get("db")
		if name == "-" {
			continue
		}
		if name == "" {
			name = strings.ToLower(f.Name)
		}
		cols = append(cols, name)
	}
	return cols
}

var plans sync.Map // reflect.Type -> []string

// Columns returns the column names for the struct value v.
// It is called for every query, so it must be fast.
func Columns(v any) []string {
	t := reflect.TypeOf(v)
	cols, ok := plans.Load(t)
	if !ok {
		cols, _ = plans.LoadOrStore(t, buildColumns(t))
	}
	return slices.Clone(cols.([]string)) // callers may modify their copy
}

type User struct {
	ID       int64  \`db:"user_id"\`
	Email    string
	Password string \`db:"-"\`
	Created  int64  \`db:"created_at"\`
}

func main() {
	fmt.Println(Columns(User{}))
	fmt.Println(Columns(User{}), planBuilds.Load())
}`

const exTest = `package main

import (
	"slices"
	"sync"
	"testing"
)

type Order struct {
	ID    int64 \`db:"order_id"\`
	Total int64
	note  string
}

func TestColumnsCached(t *testing.T) {
	want := []string{"user_id", "email", "created_at"}
	before := planBuilds.Load()
	for range 100 {
		if got := Columns(User{}); !slices.Equal(got, want) {
			t.Fatalf("Columns(User{}) = %v, want %v", got, want)
		}
	}
	if got := Columns(Order{}); !slices.Equal(got, []string{"order_id", "total"}) {
		t.Fatalf("Columns(Order{}) = %v", got)
	}
	if n := planBuilds.Load() - before; n > 2 {
		t.Fatalf("plans were built %d times for 2 types; cache them per type", n)
	}
}

func TestColumnsCopy(t *testing.T) {
	a := Columns(User{})
	a[0] = "hacked"
	if b := Columns(User{}); b[0] != "user_id" {
		t.Fatalf("modifying a returned slice changed the cache: %v", b)
	}
}

func TestColumnsConcurrent(t *testing.T) {
	var wg sync.WaitGroup
	for range 8 {
		wg.Go(func() {
			for range 100 {
				if got := Columns(Order{}); len(got) != 2 {
					t.Errorf("got %v", got)
				}
			}
		})
	}
	wg.Wait()
}`

export const lesson: Lesson = {
  id: 'l6-reflection-performance',
  moduleId: 'l6-m16-reflection-internals',
  title: 'Making reflective code fast',
  minutes: 12,
  glossary: ['reflection', 'settability', 'go-generate', 'benchmark'],
  objectives: [
    'Explain where reflection spends time: boxing, descriptor walks, tag parsing, Value calls',
    'Cache per-type metadata once (sync.Map keyed by reflect.Type) and reuse it',
    'Keep per-call reflection to the minimum: field access by index on a cached plan',
    'Decide when to generate code instead of reflecting',
  ],
  skills: ['performance', 'interfaces'],
  intro: md(
    "Reflection is flexible and slow, but most of the slowness is **avoidable repetition**. A JSON encoder that, on every call, walks the struct's fields, parses each tag and looks fields up by name is redoing work whose answer depends only on the **type**, and types don't change while the program runs.",
    "The standard fix, used by `encoding/json`, `encoding/gob` and most ORMs, is to split the work: compute a **plan** per type once (which fields, at which indexes, with which encoders), cache it keyed by `reflect.Type`, and on each call only execute the plan. When even that is too slow, generate plain Go code for each type ahead of time.",
  ),
  analogy: md(
    "A courier who looks up the route to the same office on a paper map every morning, versus one who writes the route on a card the first day and follows the card afterwards. The deliveries are identical. The map (the type descriptor) is still there when a new address comes in; it just isn't consulted for addresses already on a card.",
  ),
  internals: md(
    "### Where the time goes",
    "- **Boxing**: `reflect.ValueOf(v)` takes `any`; a non-pointer struct is copied to the heap (the interface lessons).\n- **Descriptor walks**: `Type.Field(i)` builds a `StructField` (name, type, tag, offset, index slice) from the descriptor each time; `FieldByName` searches fields, including embedded ones.\n- **Tag parsing**: `StructTag.Get` scans the tag string on every call.\n- **Value operations**: each `Field`, `Int`, `String`, `Set*` checks flags and kinds; `Method(i).Call` builds an argument frame and goes through a trampoline.",
    "### Measured: three encoders",
    "The example encodes a `Server` struct as `host=...;port=...` three ways: re-reading fields and tags on every call, using a cached per-type plan, and a hand-written (\"generated\") function. Recorded with `go test -bench=. -benchmem -count=6`, summarized by benchstat:",
    fence(`          │   sec/op    │   B/op     │ allocs/op │
Slow-16     258.1n ± 4%   64.00 ± 0%   4.000 ± 0%
Cached-16   81.50n ± 2%   68.00 ± 0%   2.000 ± 0%
Direct-16   36.88n ± 2%   4.000 ± 0%   1.000 ± 0%`, 'text'),
    "Caching the plan made it about 3× faster. The remaining gap to direct code is boxing the struct into `any`, the `reflect.Value` operations and the switch on `Kind` per field. (Timings are from one run on the course machine at a quiet moment; the ratios matter, not the nanoseconds.)",
    "### Caching correctly",
    "- **Key by `reflect.Type`**. Types are comparable and unique per type, so they are ideal map keys.\n- **Use `sync.Map`** (or a mutex-guarded map): reflective helpers are called concurrently. `sync.Map` is designed for exactly this write-once, read-many pattern. A race between two first calls may build the plan twice; `LoadOrStore` keeps one, which is fine for pure computations.\n- **Never hand out cached mutable data**: return copies or keep the plan internal, or one caller's edit corrupts every later call.\n- **Store indexes, not names**: `rv.Field(i)` is a cheap offset calculation; `FieldByName` is a search.",
  ),
  deepDive: md(
    "### How encoding/json does it",
    "Since Go 1.27, `encoding/json` is backed by the `encoding/json/v2` implementation. It keeps a `sync.Map` (`lookupArshalerCache`) from `reflect.Type` to a pair of marshal/unmarshal functions built once per type and stored with `LoadOrStore`. For a struct type, the field list (names, indexes, tag options) is computed lazily on first use, once, under a `sync.Once`; because the struct's functions are cached before its fields are resolved, recursive types work. The older v1 implementation (still selectable with `GOEXPERIMENT=nojsonv2`) uses the same idea with `encoderCache` and `cachedTypeFields`.",
    "### Beyond caching",
    "- **Avoid boxing at the boundary**: accept a pointer (`Encode(&s)`) so `ValueOf` gets a pointer-shaped value and `Elem()` is free.\n- **Specialize hot kinds**: build a closure per field (`func(b *strings.Builder, v reflect.Value)`) during planning, so the per-call loop has no `switch` on `Kind`.\n- **Generics**: `func Encode[T any](v *T)` can't replace reflection for field walking (type parameters don't expose fields), but they let you keep a typed API in front of a reflective core.\n- **Code generation**: `go generate` with a generator that reads types via `go/types` produces per-type functions like `encodeDirect`. Use it when the reflective version shows up in profiles and the set of types is known at build time.",
  ),
  example: {
    runnable: true,
    code: exampleCode,
    expectedOutput: `host=db.internal;port=5432
true true
slow   allocs/op: 4
cached allocs/op: 2
direct allocs/op: 1`,
  },
  walkthrough: [
    { lines: [12, 16], text: "The struct to encode. `Debug` has no `kv` tag and must be skipped." },
    { lines: [18, 31], text: "`encodeSlow` walks every field and parses every tag on each call, collecting parts in a growing slice and joining them." },
    { lines: [33, 53], text: "`encodeCached` keys a `sync.Map` by `reflect.Type`. On the first call for a type it builds the plan (field index + key) and stores it with `LoadOrStore`; later calls only `Load`." },
    { lines: [54, 65], text: "Executing the plan: index-based `rv.Field(f.index)` and a pre-sized builder. No tag parsing, no name lookups." },
    { lines: [67, 70], text: "What a code generator would emit: plain field access, no reflection." },
    { lines: [82, 91], text: "All three agree. Allocation counts are deterministic, so the program prints them; the recorded benchmark in Internals shows the time difference." },
  ],
  mistakes: [
    {
      title: 'Caching in a plain map without synchronization',
      wrong: `var cache = map[reflect.Type][]field{}

func plan(t reflect.Type) []field {
	if p, ok := cache[t]; ok {
		return p
	}
	p := build(t)
	cache[t] = p // concurrent writes: fatal error
	return p
}`,
      right: `var cache sync.Map

func plan(t reflect.Type) []field {
	if p, ok := cache.Load(t); ok {
		return p.([]field)
	}
	p, _ := cache.LoadOrStore(t, build(t))
	return p.([]field)
}`,
      explanation: "Reflective helpers are called from many goroutines. Concurrent map writes crash the program with `fatal error: concurrent map writes` (not a recoverable panic). Use `sync.Map` or a mutex.",
    },
    {
      title: 'Returning the cached slice itself',
      wrong: `return cols.([]string) // caller appends or edits it`,
      right: `return slices.Clone(cols.([]string))`,
      explanation: "The cache is shared by every caller. If you return the cached slice, one caller's `cols[0] = ...` changes the result for everyone. Return a copy, or keep the plan internal and expose only behavior.",
    },
    {
      title: 'Keying the cache by type name',
      wrong: `cache.Load(t.Name())`,
      right: `cache.Load(t)`,
      explanation: "Different packages can have types with the same name (`user.Config`, `db.Config`), and unnamed types have an empty `Name()`. `reflect.Type` values are unique per type and comparable.",
    },
  ],
  bestPractices: [
    "Split reflective work into a per-type plan (cached) and a per-call execution.",
    "Key caches by `reflect.Type` in a `sync.Map`; store field indexes, not names.",
    "Accept pointers at the API boundary to avoid boxing copies.",
    "Don't share mutable cached data with callers.",
    "When reflection still dominates a profile and types are known at build time, generate code.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'Which part of a reflective encoder is safe to compute once per type and cache?',
      options: [
        'The field values',
        'The list of fields to encode, their indexes and parsed tag options',
        'The encoded output',
        'The reflect.Value of the argument',
      ],
      answer: 1,
      explanation: "Everything derived from the type alone (fields, indexes, tags, per-kind encoders) is fixed for the program's lifetime. Values change per call.",
    },
    {
      kind: 'mcq',
      prompt: 'Why is `reflect.Type` a good cache key?',
      options: [
        'It is a string, so it hashes quickly',
        'Each type has one descriptor, so Type values are unique and comparable',
        'It includes the package path in its Name()',
        'sync.Map only accepts reflect.Type keys',
      ],
      answer: 1,
      explanation: "A `reflect.Type` points at the single runtime type descriptor for that type, so `==` is identity and it works as a map key. Names can collide and unnamed types have none.",
    },
    {
      kind: 'findbug',
      prompt: 'This cached helper crashes under load with `fatal error: concurrent map writes`. Click the line responsible.',
      code: `var fieldCache = map[reflect.Type][]int{}

func exportedFields(t reflect.Type) []int {
	if idx, ok := fieldCache[t]; ok {
		return idx
	}
	var idx []int
	for i := range t.NumField() {
		if t.Field(i).IsExported() {
			idx = append(idx, i)
		}
	}
	fieldCache[t] = idx
	return idx
}`,
      bugLines: [13],
      explanation: "Unsynchronized writes to a plain map from concurrent callers crash the runtime. Use `sync.Map` with `LoadOrStore` (or guard the map with a mutex).",
    },
  ],
  exercises: [
    {
      id: 'l6-reflection-performance-ex1',
      title: 'Cache column plans per type',
      kind: 'challenge',
      difficulty: 'medium',
      prompt: md(
        "A tiny ORM calls `Columns(v)` for every query, and a CPU profile shows `buildColumns` (tag parsing and field walks) near the top. The columns depend only on the struct's type.",
        "Make `Columns` compute each type's plan **once**, safely for concurrent callers, and return a slice the caller may modify without affecting later calls. `planBuilds` counts how often `buildColumns` runs; the test calls `Columns` 100 times for one type and once for another and allows at most 2 builds.",
      ),
      starter: exStarter,
      solution: exSolution,
      hints: [
        "Add a package-level `sync.Map` keyed by `reflect.Type`.",
        "In `Columns`: `Load` first; on a miss, `LoadOrStore(t, buildColumns(t))`.",
        "Return `slices.Clone(...)` of the cached slice so callers can't corrupt it.",
      ],
      check: { type: 'test', testCode: exTest },
      expectedOutputDescription: 'All three tests pass: plans cached per type, copies returned, safe under concurrency.',
    },
  ],
  summary: [
    'Most reflection cost is repeated per-type work: field walks, tag parsing, name lookups.',
    'Compute a plan once per reflect.Type, cache it in a sync.Map, execute it per call.',
    'Store indexes and pre-parsed options; never hand out mutable cached data.',
    'Recorded: caching made the encoder ~3× faster; generated code was ~2× faster still.',
    'Generate code when reflection remains hot and the types are known at build time.',
  ],
  furtherReading: [
    { title: 'Go blog: The Laws of Reflection', url: 'https://go.dev/blog/laws-of-reflection', kind: 'blog' },
    { title: 'Package reflect', url: 'https://pkg.go.dev/reflect', kind: 'package' },
    { title: 'Package sync (Map)', url: 'https://pkg.go.dev/sync#Map', kind: 'package' },
    { title: 'Go blog: Generating code', url: 'https://go.dev/blog/generate', kind: 'blog' },
  ],
  thinking: {
    model: 'Reflection is slow when it rediscovers the same facts on every call. Split the work: inspect each type once, build a plan (field indexes, parsed tags, setters), cache it by reflect.Type, and make each call just follow the plan.',
    questions: [
      'Which reflective work depends only on the type, and which on the value?',
      'How many distinct types will flow through here, and is the cache keyed safely by reflect.Type?',
      'Is the cache safe for concurrent use, and can callers mutate what it returns?',
      'Is the hot path stable enough that generated code would be simpler and faster?',
    ],
    approach: [
      'Profile to confirm reflection is the cost, then separate type-level work (tag parsing, field lookup) from value-level work.',
      'Build a per-type plan once and store it in a sync.Map keyed by reflect.Type.',
      'Use field access by index from the plan on each call, avoiding name lookups and repeated tag parsing.',
      'If it is still hot and the types are known at build time, generate code with go generate instead.',
    ],
    rulesOfThumb: [
      'Key caches by reflect.Type, never by type name: different packages can have types with the same name.',
      'sync.Map suits write-once, read-many caches like this; a plain map needs a lock.',
      'Return copies or read-only views of cached plans so callers cannot corrupt shared state.',
    ],
    misconceptions: [
      { myth: 'Reflection is always too slow for production.', reality: 'encoding/json and database drivers rely on it; with per-type caching the remaining cost is often acceptable.' },
    ],
    models: ['measure-before-optimizing', 'name-the-tradeoff'],
  },
}
