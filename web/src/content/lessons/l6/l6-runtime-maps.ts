import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l6c.ts'

export const lesson: Lesson = {
  id: 'l6-runtime-maps',
  moduleId: 'l6-m24-runtime-internals',
  title: 'Inside maps: Swiss tables',
  minutes: 18,
  glossary: ['swiss-table', 'map', 'comparable', 'iterator'],
  objectives: [
    'Separate what the spec guarantees about maps from what the gc runtime implements',
    'Describe the Go 1.24+ Swiss-table layout: groups of 8 slots, control bytes, H1/H2 hash split',
    'Trace a lookup: pick a group with H1, filter slots by H2 in parallel, probe quadratically, stop at an empty slot',
    'Explain growth by table splitting (extendible hashing) and why map elements are not addressable',
    'Use this knowledge for practical decisions: size hints, memory, iteration and concurrency',
  ],
  skills: ['data-structures', 'performance'],
  intro: md(
    "A Go map is a hash table built into the language. The spec defines what you can rely on, and that is deliberately little: lookups, assignment, deletion, `len`, iteration in **unspecified** order, and that a nil map behaves like an empty read-only map. Everything else is the runtime's business, and it changed substantially in **Go 1.24**, when the gc runtime replaced its bucket-and-overflow-chain design with a **Swiss table**, an open-addressing design popularized by Google's Abseil C++ library.",
    "You never call the implementation directly, so why learn it? Because it explains performance (why maps with 8 or fewer entries are cheap, why a size hint saves work, how much memory a map really costs) and it explains the rules that seem arbitrary until you see the machinery: why `&m[k]` doesn't compile, why iteration order changes between runs, and why concurrent writes crash the program.",
  ),
  analogy: md(
    "Picture a coat check with numbered racks of 8 hooks. Each hook has a small colored tag showing a fragment of the owner's ticket number. To find a coat, the attendant goes to the rack your ticket number points to, glances at all 8 tags at once, and only checks the full ticket on hooks whose tag color matches. If the rack has a free hook and your coat isn't there, it isn't anywhere. If the rack is full, they try the next rack on a fixed route. When the room gets crowded, they don't rebuild the whole room; they split one section into two.",
  ),
  visual: {
    spec: { kind: 'map', props: { initial: { go: 2009, rust: 2015, zig: 2016, c: 1972 } } },
    caption: md(
      "This visualization is a **conceptual** hash map: keys hashed into groups, lookups, comma-ok and deletion, and randomized iteration order. Read it alongside the Swiss-table model below: in the gc runtime each group has **8 slots plus an 8-byte control word**, and each control byte stores 7 bits of the key's hash (H2) so a lookup can rule out non-matching slots without comparing keys. It is not an exact picture of the runtime's memory layout.",
    ),
  },
  internals: md(
    "### Spec guarantees (go.dev/ref/spec)",
    "- Keys must be comparable (`==` defined); lookups of a missing key return the zero value; `v, ok := m[k]` reports presence.\n- **Iteration order is not specified** and is not guaranteed to be the same from one iteration to the next. Entries added during iteration may or may not be produced; deleted ones that haven't been reached won't be.\n- A map element is **not addressable**: `&m[k]` is a compile error.\n- A nil map can be read, ranged over and deleted from, but assigning to it panics.\n- Nothing about concurrency: maps are not safe for concurrent use if any goroutine writes.",
    "### gc implementation (Go 1.24+): internal/runtime/maps",
    "The design is documented in the comment at the top of `src/internal/runtime/maps/map.go`. Its vocabulary:",
    "- **Slot**: one key/element pair. **Group**: 8 slots plus a **control word**, 8 bytes with one per slot.\n- **Control byte**: `0b10000000` means empty, `0b11111110` means deleted (a tombstone), and otherwise the top bit is 0 and the low 7 bits are the key's **H2**.\n- **H1** is the upper 57 bits of the 64-bit hash and chooses where probing starts; **H2** is the lower 7 bits and lives in the control byte.\n- **Table**: an array of groups (a power of two). **Directory**: an array of tables; the map selects a table using the hash's top bits.",
    "### A lookup, step by step",
    "1. Hash the key with the map's random per-map **seed** (so iteration order and collision patterns differ between maps and runs).\n2. Use the top bits to pick a table from the directory, then `H1 & mask` to pick the first group.\n3. Compare H2 against all 8 control bytes **at once**. On amd64 this uses SIMD instructions; elsewhere a bit trick over the 64-bit word. Only slots whose control byte matches have their keys compared. With 7 bits, a non-matching key passes this filter about 1 time in 128.\n4. If no slot matches and the group has an **empty** slot, the key isn't in the map: stop. Otherwise move to the next group by **quadratic probing**: offsets grow 1, 2, 3, ... (`offset = (offset + i) & mask`), which visits every group exactly once when the count is a power of two.",
    "### Load factor, growth and small maps",
    "A table grows when it would exceed an average load of **7 of 8 slots per group**. Because the probe sequence depends on the number of groups, growing a table means re-inserting all its entries. To keep any single growth step bounded, a table never exceeds **1024 slots** (`maxTableCapacity`): beyond that it **splits** into two tables, and the directory doubles when needed (*extendible hashing*). So a huge map grows a piece at a time instead of in one long pause.",
    "Maps that have only ever held **8 or fewer entries** skip all of this: the map points straight at a single group, with no table or directory.",
    "Moving entries during growth is exactly why `&m[k]` is forbidden: any insert might relocate the element, which would leave such a pointer dangling.",
  ),
  deepDive: md(
    "### Recorded: what the runtime detects",
    "Concurrent writes are detected on a best-effort basis and are **fatal**: they can't be recovered. Four goroutines writing one map, Go 1.27.5:",
    fence(`fatal error: concurrent map writes

goroutine 18 [running]:`, 'text'),
    "Use a `sync.Mutex`/`RWMutex` around the map, or `sync.Map` for the specific workloads it targets (keys written once and read many times, or disjoint key sets per goroutine).",
    "And the compile error for taking an element's address:",
    fence(`./main.go:5:8: invalid operation: cannot take address of m["a"] (map index expression of type int)`, 'text'),
    "### Iteration under growth",
    "The hardest part of the implementation is iteration, because the spec says adding or deleting entries during a `range` must never yield the same entry twice. If a table grows mid-iteration, the iterator keeps walking the **old** table to preserve its order, and looks each key up again in the new table to get the current value or skip deleted entries. The starting group and slot offsets are randomized for each iteration, which is where the \"random\" order comes from.",
    "### Practical consequences",
    "- `make(map[K]V, n)` sizes tables up front, avoiding repeated growth and re-insertion when you know roughly how many entries are coming.\n- Deleting entries leaves tombstones or empty slots but **never shrinks** a map. A map that once held a million entries keeps that memory until the map itself is unreachable; copy the survivors into a new map to reclaim it. `clear(m)` (Go 1.21) empties it but also keeps the capacity.\n- Each slot holds the key and the element inline, so large values make groups large. For big structs, `map[K]*V` can be cheaper to grow, at the cost of extra allocations and GC scanning.\n- The old bucket design and pre-1.24 blog posts about `hmap`, `bmap` and 6.5 load factors describe an implementation that no longer exists.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"fmt"
	"hash/fnv"
	"math/bits"
)

// A toy Swiss table: the same layout ideas as Go 1.24+ maps, minus
// growth, deletion and the real hash function.
const (
	slots = 8          // slots per group
	empty = 0b10000000 // control byte of an empty slot
	lsb   = 0x0101010101010101
	msb   = 0x8080808080808080
)

type group struct {
	ctrl uint64 // 8 control bytes, one per slot
	keys [slots]string
	vals [slots]int
}

type table struct{ groups []group }

func newTable(nGroups int) *table { // nGroups must be a power of two
	t := &table{groups: make([]group, nGroups)}
	for i := range t.groups {
		t.groups[i].ctrl = lsb * empty
	}
	return t
}

func hash(k string) uint64 { h := fnv.New64a(); h.Write([]byte(k)); return h.Sum64() }

// matchByte returns a bitset with the high bit set in each byte of ctrl equal to b.
func matchByte(ctrl uint64, b uint8) uint64 {
	v := ctrl ^ (lsb * uint64(b))
	return ((v - lsb) &^ v) & msb
}

func (t *table) put(k string, v int) {
	h := hash(k)
	h1, h2 := h>>7, uint8(h&0x7f)
	mask := uint64(len(t.groups) - 1)
	for i, g := uint64(0), h1&mask; ; i, g = i+1, (g+i+1)&mask { // quadratic probing
		grp := &t.groups[g]
		if m := matchByte(grp.ctrl, empty); m != 0 {
			s := firstSlot(m)
			grp.ctrl = grp.ctrl&^(0xff<<(8*s)) | uint64(h2)<<(8*s)
			grp.keys[s], grp.vals[s] = k, v
			fmt.Printf("put %-6s h2=%3d group=%d slot=%d\\n", k, h2, g, s)
			return
		}
	}
}

func (t *table) get(k string) (int, int, bool) {
	h := hash(k)
	h1, h2 := h>>7, uint8(h&0x7f)
	mask := uint64(len(t.groups) - 1)
	for i, g := uint64(0), h1&mask; ; i, g = i+1, (g+i+1)&mask {
		grp := &t.groups[g]
		for m := matchByte(grp.ctrl, h2); m != 0; m &= m - 1 { // candidates only
			if s := firstSlot(m); grp.keys[s] == k {
				return grp.vals[s], int(i) + 1, true
			}
		}
		if matchByte(grp.ctrl, empty) != 0 { // an empty slot ends the probe
			return 0, int(i) + 1, false
		}
	}
}

// firstSlot returns the index of the lowest slot set in a match bitset.
func firstSlot(m uint64) int { return bits.TrailingZeros64(m) / 8 }

func main() {
	t := newTable(2)
	for i, k := range []string{"go", "rust", "zig", "c", "java"} {
		t.put(k, i)
	}
	for _, k := range []string{"zig", "python"} {
		v, probes, ok := t.get(k)
		fmt.Println("get", k, v, ok, "groups probed:", probes)
	}
}`,
    expectedOutput: `put go     h2= 11 group=0 slot=0
put rust   h2= 39 group=0 slot=1
put zig    h2= 17 group=1 slot=0
put c      h2=114 group=1 slot=1
put java   h2= 69 group=1 slot=2
get zig 2 true groups probed: 1
get python 0 false groups probed: 1`,
  },
  walkthrough: [
    { lines: [9, 22], text: "A toy model, not the runtime's code: each `group` has a 64-bit control word plus 8 key and 8 value slots. `empty` is the runtime's real empty-control value, `0b10000000`." },
    { lines: [26, 32], text: "All control bytes start empty: `lsb * empty` repeats the byte 0x80 eight times." },
    { lines: [36, 40], text: "The bit trick behind \"compare 8 bytes at once\": XOR makes matching bytes zero, and `(v - lsb) &^ v` sets the high bit of each zero byte. This is the portable version in `internal/runtime/maps/group.go`; amd64 uses SIMD. It can report rare false positives, which is fine because keys are compared afterwards." },
    { lines: [42, 56], text: "Insert: split the hash into H1 (start group) and H2 (7-bit tag), find the first empty slot in the probe sequence, store the tag in the control byte and the key/value in the slot." },
    { lines: [58, 73], text: "Lookup: for each group in the probe sequence, compare keys only in slots whose tag matches H2; if the group has an empty slot, the key can't be further along, so stop." },
    { lines: [78, 87], text: "Five keys into two groups. `python` is not found after probing one group, because group 1 still has empty slots. The real map uses a seeded hash, so its placement differs from run to run." },
  ],
  mistakes: [
    {
      title: 'Depending on iteration order',
      wrong: `for k := range m {
	keys = append(keys, k) // assumed sorted or stable
}`,
      right: `keys := slices.Sorted(maps.Keys(m)) // Go 1.23`,
      explanation: "The spec leaves order unspecified, and the runtime deliberately randomizes the starting position of every iteration. Code and tests that rely on an order pass by luck and fail later. Sort the keys when order matters.",
    },
    {
      title: 'Expecting delete to free memory',
      wrong: `for k := range cache {
	delete(cache, k) // map shrinks?
}`,
      right: `cache = make(map[string][]byte, len(keep)) // a fresh map
for k, v := range keep {
	cache[k] = v
}`,
      explanation: "Deleting marks slots empty or deleted; the groups stay allocated. A map that grew to a million entries keeps that memory until the map value is dropped. Rebuild long-lived maps after large deletions if memory matters.",
    },
    {
      title: 'Writing a map from several goroutines',
      wrong: `go func() { counts["a"]++ }()
go func() { counts["b"]++ }()`,
      right: `var mu sync.Mutex
go func() { mu.Lock(); counts["a"]++; mu.Unlock() }()
go func() { mu.Lock(); counts["b"]++; mu.Unlock() }()`,
      explanation: "Inserts can move entries and grow tables while another goroutine is probing them. The runtime detects some cases and stops the program with `fatal error: concurrent map writes`, which `recover` cannot catch. Even different keys race.",
    },
    {
      title: 'Taking the address of a map element',
      wrong: `p := &m["a"]
p.count++`,
      right: `v := m["a"]
v.count++
m["a"] = v
// or store pointers: map[string]*Entry`,
      explanation: "Rejected at compile time (`cannot take address of m[\"a\"]`) because growth relocates elements. Read, modify, write back, or store pointers in the map.",
    },
  ],
  bestPractices: [
    "Pass a size hint to `make` when you know roughly how many entries a map will hold.",
    "Never rely on iteration order; sort keys with `slices.Sorted(maps.Keys(m))` when you need determinism.",
    "Protect shared maps with a mutex; reach for `sync.Map` only for its documented use cases.",
    "Rebuild long-lived maps after mass deletion if you need the memory back.",
    "Treat the Swiss-table details as implementation detail: use them to reason about performance, not to write code that depends on them.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'In the Go 1.24+ map implementation, what is stored in a slot\'s control byte when the slot is in use?',
      options: [
        'A pointer to the key',
        'The lower 7 bits of the key\'s hash (H2), with the top bit 0',
        'The slot\'s index in the probe sequence',
        'The full 64-bit hash',
      ],
      answer: 1,
      explanation: "Used slots store H2. The values with the top bit set are reserved for empty (0b10000000) and deleted (0b11111110). H1, the upper 57 bits, chooses the starting group.",
    },
    {
      kind: 'mcq',
      prompt: 'Why does a lookup for a missing key stop when it reaches a group that has an empty slot?',
      options: [
        'Because the map has a maximum of one probe',
        'Because inserts always take the first empty slot along the probe sequence, so the key would have been placed there or earlier',
        'Because empty slots contain the end-of-map marker',
        'Because Go maps never have collisions',
      ],
      answer: 1,
      explanation: "Insertion walks the same probe sequence and fills the first free slot. If a group on the sequence still has an empty slot, the key was never pushed past it. That's also why deletes from a full group must leave a tombstone instead of an empty marker.",
    },
    {
      kind: 'mcq',
      prompt: 'Why is `&m[k]` a compile error in Go?',
      options: [
        'Map values are always stored on the stack',
        'Inserts can grow and reorganize the table, moving elements, so a pointer could dangle',
        'Maps store values in compressed form',
        'Only to keep the syntax simple',
      ],
      answer: 1,
      explanation: "Growth re-inserts entries into new groups and tables, so an element has no stable address. Store pointers as values if you need to modify elements in place.",
    },
    {
      kind: 'predict',
      prompt: 'This uses the same bit trick the runtime\'s portable code uses. Each byte of `ctrl` is a control byte; the result has 0x80 in each byte that equals `b`. What does it print?',
      code: `package main

import "fmt"

const (
	lsb = 0x0101010101010101
	msb = 0x8080808080808080
)

func matchByte(ctrl uint64, b uint8) uint64 {
	v := ctrl ^ (lsb * uint64(b))
	return ((v - lsb) &^ v) & msb
}

func main() {
	ctrl := uint64(0x80_80_80_2a_80_11_2a_05)
	fmt.Printf("%#016x\\n", matchByte(ctrl, 0x2a))
	fmt.Printf("%#016x\\n", matchByte(ctrl, 0x80))
}`,
      answer: `0x0000008000008000
0x8080800080000000`,
      explanation: "Reading bytes from the low end: slot 0 is 0x05, slot 1 is 0x2a, slot 2 is 0x11, slot 3 is 0x80 (empty), slot 4 is 0x2a, slots 5–7 are empty. 0x2a matches slots 1 and 4; 0x80 (empty) matches slots 3, 5, 6 and 7.",
    },
  ],
  exercises: [
    {
      id: 'l6-runtime-maps-ex1',
      title: 'The probe sequence',
      kind: 'complete',
      difficulty: 'easy',
      prompt: md(
        "Implement `ProbeSeq(h1, mask uint64, n int) []uint64`, returning the first `n` group indexes the runtime visits. It mirrors `makeProbeSeq` and `next` in `internal/runtime/maps/table.go`: start at `offset = h1 & mask`; for each next step, increment `index` and set `offset = (offset + index) & mask`.",
        "With 8 groups (`mask = 7`) and `h1 = 5`, the sequence is 5, 6, 0, 3, 7, 4, 2, 1: every group exactly once.",
      ),
      starter: `package main

import "fmt"

// ProbeSeq returns the first n group indexes of the quadratic probe sequence.
func ProbeSeq(h1, mask uint64, n int) []uint64 {
	// TODO
	return nil
}

func main() {
	fmt.Println(ProbeSeq(5, 7, 8))
}`,
      solution: `package main

import "fmt"

// ProbeSeq returns the first n group indexes of the quadratic probe sequence.
func ProbeSeq(h1, mask uint64, n int) []uint64 {
	seq := make([]uint64, 0, n)
	offset := h1 & mask
	for index := uint64(0); len(seq) < n; {
		seq = append(seq, offset)
		index++
		offset = (offset + index) & mask
	}
	return seq
}

func main() {
	fmt.Println(ProbeSeq(5, 7, 8))
}`,
      hints: [
        "The first element is `h1 & mask` itself.",
        "Keep two variables, `offset` and `index`; increment `index` before adding it.",
        "Masking with `& mask` wraps around because the number of groups is a power of two.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"slices"
	"testing"
)

func TestProbeSeq(t *testing.T) {
	if got := ProbeSeq(5, 7, 8); !slices.Equal(got, []uint64{5, 6, 0, 3, 7, 4, 2, 1}) {
		t.Fatalf("ProbeSeq(5, 7, 8) = %v", got)
	}
	if got := ProbeSeq(0xfff3, 3, 4); !slices.Equal(got, []uint64{3, 0, 2, 1}) {
		t.Fatalf("ProbeSeq(0xfff3, 3, 4) = %v", got)
	}
}

func TestVisitsEveryGroup(t *testing.T) {
	for _, groups := range []uint64{1, 2, 16, 64} {
		for h1 := uint64(0); h1 < 100; h1 += 7 {
			seen := map[uint64]bool{}
			for _, g := range ProbeSeq(h1, groups-1, int(groups)) {
				seen[g] = true
			}
			if uint64(len(seen)) != groups {
				t.Fatalf("groups=%d h1=%d: visited %d distinct groups", groups, h1, len(seen))
			}
		}
	}
}`,
      },
      expectedOutputDescription: 'Both tests pass.',
    },
    {
      id: 'l6-runtime-maps-ex2',
      title: 'Match a control word',
      kind: 'challenge',
      difficulty: 'medium',
      prompt: md(
        "Implement `Match(ctrl uint64, b uint8) uint64`: for each of the 8 bytes of `ctrl` (byte 0 is the least significant), set that byte of the result to `0x80` if it equals `b`, else `0x00`. This is the operation a Swiss table uses to find candidate slots. The result must be **exact** (no false positives), so a straightforward loop over the 8 bytes is a fine answer.",
        "Then use it: implement `Candidates(ctrl uint64, h2 uint8) []int` returning the slot indexes (0–7) whose control byte equals `h2`, in increasing order.",
      ),
      starter: `package main

import "fmt"

// Match sets 0x80 in each byte of the result where ctrl's byte equals b.
func Match(ctrl uint64, b uint8) uint64 {
	// TODO
	return 0
}

// Candidates returns the slots whose control byte equals h2.
func Candidates(ctrl uint64, h2 uint8) []int {
	// TODO
	return nil
}

func main() {
	ctrl := uint64(0x80_80_80_2a_80_11_2a_05)
	fmt.Printf("%#x %v\\n", Match(ctrl, 0x2a), Candidates(ctrl, 0x2a))
}`,
      solution: `package main

import (
	"fmt"
	"math/bits"
)

// Match sets 0x80 in each byte of the result where ctrl's byte equals b.
func Match(ctrl uint64, b uint8) uint64 {
	var out uint64
	for i := 0; i < 8; i++ {
		if uint8(ctrl>>(8*i)) == b {
			out |= 0x80 << (8 * i)
		}
	}
	return out
}

// Candidates returns the slots whose control byte equals h2.
func Candidates(ctrl uint64, h2 uint8) []int {
	var slots []int
	for m := Match(ctrl, h2); m != 0; m &= m - 1 {
		slots = append(slots, bits.TrailingZeros64(m)/8)
	}
	return slots
}

func main() {
	ctrl := uint64(0x80_80_80_2a_80_11_2a_05)
	fmt.Printf("%#x %v\\n", Match(ctrl, 0x2a), Candidates(ctrl, 0x2a))
}`,
      hints: [
        "Byte i of `ctrl` is `uint8(ctrl >> (8*i))`.",
        "Set the result byte with `out |= 0x80 << (8*i)`.",
        "For `Candidates`, repeatedly take the lowest set bit: `bits.TrailingZeros64(m)/8` is its slot, and `m &= m - 1` clears it.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"slices"
	"testing"
)

func naive(ctrl uint64, b uint8) uint64 {
	var out uint64
	for i := 0; i < 8; i++ {
		if byte(ctrl>>(8*i)) == b {
			out |= 0x80 << (8 * i)
		}
	}
	return out
}

func TestMatch(t *testing.T) {
	ctrls := []uint64{0, 0x8080808080808080, 0x80_80_80_2a_80_11_2a_05, 0x0302, 0xfe_01_02_03_04_05_06_07, 0x7f7f7f7f7f7f7f7f}
	for _, c := range ctrls {
		for _, b := range []uint8{0x00, 0x02, 0x2a, 0x7f, 0x80, 0xfe} {
			if got, want := Match(c, b), naive(c, b); got != want {
				t.Errorf("Match(%#x, %#x) = %#x, want %#x", c, b, got, want)
			}
		}
	}
}

func TestCandidates(t *testing.T) {
	ctrl := uint64(0x80_80_80_2a_80_11_2a_05)
	if got := Candidates(ctrl, 0x2a); !slices.Equal(got, []int{1, 4}) {
		t.Fatalf("Candidates(0x2a) = %v, want [1 4]", got)
	}
	if got := Candidates(ctrl, 0x80); !slices.Equal(got, []int{3, 5, 6, 7}) {
		t.Fatalf("Candidates(empty) = %v, want [3 5 6 7]", got)
	}
	if got := Candidates(ctrl, 0x33); len(got) != 0 {
		t.Fatalf("Candidates(0x33) = %v, want none", got)
	}
}`,
      },
      expectedOutputDescription: 'Both tests pass.',
    },
  ],
  summary: [
    'The spec guarantees map semantics only: comparable keys, zero values for missing keys, unspecified iteration order, non-addressable elements.',
    'Since Go 1.24, gc maps are Swiss tables: groups of 8 slots with a control word holding each key\'s 7-bit H2.',
    'Lookups start at the group chosen by H1, filter all 8 slots at once by H2, probe quadratically, and stop at a group with an empty slot.',
    'Tables grow at 7/8 load and split beyond 1024 slots (extendible hashing); maps with at most 8 entries use a single group.',
    'Practical rules follow: size hints help, deletes never shrink, element addresses aren\'t stable, concurrent writes are fatal.',
  ],
  furtherReading: [
    { title: 'Faster Go maps with Swiss Tables (Go blog)', url: 'https://go.dev/blog/swisstable', kind: 'blog' },
    { title: 'Language spec: Map types', url: 'https://go.dev/ref/spec#Map_types', kind: 'spec' },
    { title: 'internal/runtime/maps/map.go (design comment)', url: 'https://cs.opensource.google/go/go/+/refs/tags/go1.27.5:src/internal/runtime/maps/map.go', kind: 'repo' },
    { title: 'Abseil: Swiss Tables design notes', url: 'https://abseil.io/about/design/swisstables', kind: 'official' },
  ],
  thinking: {
    model:
      'A Go map is a small promise sitting on a busy machine. The spec promises lookup, insert, delete and an unspecified order; underneath, a Swiss table moves entries between groups and splits tables as it grows. Every rule that looks arbitrary (no `&m[k]`, changing order, a crash on concurrent writes) exists because the machine must stay free to move entries.',
    questions: [
      "Am I relying on something the spec guarantees, or on what today's runtime happens to do?",
      'How many entries will this map hold at peak, and do I know that early enough to pass a size hint?',
      'Will the map empty out after a burst, leaving its memory at the high-water mark?',
      'Which goroutines write this map, and what keeps them from writing at the same time?',
      'Would a slice, an array or a switch serve a small fixed key set better than a map?',
    ],
    approach: [
      'Separate spec guarantees from implementation details before reasoning about any behaviour.',
      'Estimate peak entries and the size of each key and value, then allow for the table staying below 7/8 full.',
      'Pass the count to `make` when you know it, so the map skips repeated growth.',
      'If a map grows large and then empties, plan to replace it with a fresh map instead of deleting keys.',
      'Decide the concurrency story (one owning goroutine, a mutex, or sync.Map) before the first concurrent write.',
    ],
    rulesOfThumb: [
      'Sort the keys whenever output order matters, including in tests.',
      'To update a struct value in place, store a pointer in the map; `m[k].f = x` does not compile.',
      'Deletes never shrink a map; rebuild it after a large burst if memory matters.',
      'For large values, `map[K]*V` keeps slots small, unless the extra pointers add GC work you care about more.',
    ],
    misconceptions: [
      {
        myth: '`delete` frees the memory.',
        reality: 'Delete only clears slots; the table keeps its size until the whole map becomes unreachable.',
      },
      {
        myth: 'Map iteration order is random, so it is a fine source of randomness.',
        reality: 'Order is unspecified, not uniformly random; never use it for shuffling or sampling.',
      },
    ],
    models: ['where-is-the-state', 'estimate-first', 'one-owner-per-resource'],
  },
}
