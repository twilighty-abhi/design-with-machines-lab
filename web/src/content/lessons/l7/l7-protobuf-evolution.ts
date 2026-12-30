import type { Lesson } from '../../../types/content.ts'
import { fence, go, list, md } from './md-l7b.ts'

export const lesson: Lesson = {
  id: 'l7-protobuf-evolution',
  moduleId: 'l7-m10-protobuf',
  title: 'Evolving schemas safely',
  minutes: 12,
  glossary: ['sd-protobuf', 'sd-field-presence', 'sd-breaking-change', 'sd-tolerant-reader'],
  objectives: [
    'Explain backward and forward compatibility in terms of the wire format',
    'Apply the safe-change rules: add fields, reserve removed numbers, never reuse',
    'Describe how unknown fields are skipped and preserved',
    'Catch breaking changes in CI with buf breaking',
  ],
  skills: ['backend', 'distributed', 'production'],
  intro: md(
    "In a distributed system you never upgrade every reader and writer at once. During a deploy, old clients talk to new servers and new producers write events that old consumers read; messages stored in Kafka or a database may be read years later. A schema change is **safe** only if both directions keep working: new code reads old data (**backward** compatible) and old code reads new data (**forward** compatible).",
    "Protobuf is designed for this. Readers skip fields they don't know, and missing fields read as defaults. That works only if you follow its rules, and the central one is simple: **a field number, once used, means that field forever**.",
  ),
  analogy: md(
    "A form with numbered boxes again. Adding box 7 is fine: old clerks ignore it, and new clerks find it empty on old forms. Retiring box 3 is fine if you print \"box 3: do not use\" on the form. Reprinting the form with box 3 now meaning \"email\" when it used to mean \"age\" is a disaster: old forms in the filing cabinet will be read with ages as email addresses, and no one gets an error.",
  ),
  internals: md(
    "### Why unknown fields are harmless",
    "Every field on the wire carries its wire type, so a reader can always find where the field ends without knowing the schema: read a varint, skip 4 or 8 bytes, or read a length and skip that many bytes. Go's protobuf runtime keeps the bytes of unknown fields in the message and writes them back out when re-marshalling, so a middle service on an older schema doesn't drop data it passes through.",
    "### Safe changes",
    list(
      "**Add a field** with a new number. Old readers skip it; new readers see the default on old data. Code must cope with the default.",
      "**Remove a field** and `reserve` its number (and name), so nobody reuses them.",
      "**Rename a field**: binary-safe, since names aren't on the wire. It *does* break the JSON mapping (`protojson`) and generated code, so treat it as an API change for those consumers.",
      "**Add an enum value**. Old readers keep unknown values as their number (proto3 enums are open), so handle the unknown case in switches.",
    ),
    "### Breaking changes",
    list(
      "Changing a field's **number**, or reusing an old number for a new meaning.",
      "Changing a type in a wire-incompatible way (for example `string` ↔ `int64`, `int32` ↔ `sint32`). A few changes are compatible (`int32`, `uint32`, `int64`, `uint64` and `bool` share the varint encoding, with truncation), but they are rarely worth the risk.",
      "Moving existing fields into or out of a `oneof`.",
      "Deleting or renaming RPC methods and services that deployed clients still call.",
    ),
    "### Reserved",
    fence(`message User {
  reserved 3, 9 to 11;
  reserved "age", "legacy_score";
  int64 id = 1;
  string display_name = 2;
  string email = 4;
}`, 'proto'),
    "`protoc` refuses to compile a schema that uses a reserved number or name, which turns a future silent-corruption bug into a build error.",
  ),
  deepDive: md(
    "### buf breaking in CI",
    "[buf](https://buf.build/docs/breaking/) compares your schema against a previous version and fails on breaking changes. Rule categories range from `WIRE` (binary encoding only) through `WIRE_JSON` to `FILE` (also generated-code compatibility, the default).",
    fence(`# buf.yaml (v2)
version: v2
modules:
  - path: proto
breaking:
  use:
    - FILE`, 'yaml'),
    fence(`buf breaking --against '.git#branch=main'`, 'bash'),
    "### Versioned packages",
    "When you truly need incompatible changes, create a new package (`shop.v2`) and serve both versions side by side while clients migrate. That is why package names carry a version from day one.",
    "### Deploy order",
    "Even with compatible schemas, deploy readers before writers for new *meaning*: a consumer that understands `email` should be live before producers start relying on it being processed.",
  ),
  example: {
    runnable: true,
    code: go`package main

import (
	"encoding/binary"
	"errors"
	"fmt"
)

// v1 schema, compiled into the old reader:
//   message User { int64 id = 1; string name = 2; }

type UserV1 struct {
	ID      int64
	Name    string
	Unknown []byte // fields this version doesn't know, kept for re-encoding
}

func field(b []byte, num, wire uint64) []byte { return binary.AppendUvarint(b, num<<3|wire) }

func str(b []byte, num uint64, s string) []byte {
	b = field(b, num, 2)
	b = binary.AppendUvarint(b, uint64(len(s)))
	return append(b, s...)
}

func decodeV1(b []byte) (UserV1, error) {
	var u UserV1
	for len(b) > 0 {
		tag, n := binary.Uvarint(b)
		if n <= 0 {
			return u, errors.New("bad tag")
		}
		start := b
		b = b[n:]
		num, wire := tag>>3, tag&7
		var val []byte
		switch wire {
		case 0: // varint
			v, m := binary.Uvarint(b)
			if m <= 0 {
				return u, errors.New("bad varint")
			}
			val, b = b[:m], b[m:]
			if num == 1 {
				u.ID = int64(v)
			}
		case 2: // length-delimited
			l, m := binary.Uvarint(b)
			if m <= 0 || uint64(len(b)-m) < l {
				return u, errors.New("truncated")
			}
			val, b = b[m:m+int(l)], b[m+int(l):]
			if num == 2 {
				u.Name = string(val)
			}
		default:
			return u, fmt.Errorf("wire type %d not handled in this demo", wire)
		}
		if num != 1 && num != 2 {
			u.Unknown = append(u.Unknown, start[:len(start)-len(b)]...)
		}
	}
	return u, nil
}

func main() {
	// v2 writer added: string email = 3; repeated string roles = 4;
	v2 := field(nil, 1, 0)
	v2 = binary.AppendUvarint(v2, 7)
	v2 = str(v2, 2, "ada")
	v2 = str(v2, 3, "ada@example.com")
	v2 = str(v2, 4, "admin")
	u, err := decodeV1(v2)
	fmt.Printf("v2 -> v1: id=%d name=%q unknown=%d bytes err=%v\n", u.ID, u.Name, len(u.Unknown), err)

	// A bad v3 deleted name and reused number 2 for email.
	v3 := field(nil, 1, 0)
	v3 = binary.AppendUvarint(v3, 7)
	v3 = str(v3, 2, "ada@example.com")
	u, err = decodeV1(v3)
	fmt.Printf("v3 -> v1: id=%d name=%q err=%v\n", u.ID, u.Name, err)
}`,
    expectedOutput: `v2 -> v1: id=7 name="ada" unknown=24 bytes err=<nil>
v3 -> v1: id=7 name="ada@example.com" err=<nil>`,
  },
  walkthrough: [
    { lines: [9, 16], text: "The old reader only knows fields 1 and 2. Like Go's protobuf runtime, it keeps unknown fields' raw bytes so they survive re-encoding." },
    { lines: [18, 24], text: "Helpers to write a tag and a length-delimited string, using the stdlib varint functions (same encoding as protobuf)." },
    { lines: [26, 64], text: "A schema-agnostic decode loop: read the tag, use the **wire type** to find the end of the value, then either fill a known field or stash the bytes as unknown. This is why adding fields is safe." },
    { lines: [67, 74], text: "A v2 writer added `email = 3` and `roles = 4`. The v1 reader decodes id and name correctly and preserves the 24 bytes it doesn't understand." },
    { lines: [76, 81], text: "A careless v3 deleted `name` and reused number 2 for `email`. Same wire type, so there is **no error**: the old reader silently shows an email address as the user's name. `reserved 2;` would have prevented this at compile time." },
  ],
  mistakes: [
    {
      title: 'Reusing a deleted field number',
      wrong: `message User {
  int64 id = 1;
  // string name = 2;  (removed)
  string email = 2;
}`,
      right: `message User {
  reserved 2;
  reserved "name";
  int64 id = 1;
  string email = 3;
}`,
      explanation: "Old binaries and stored messages still interpret field 2 as `name`. With the same wire type nothing fails, so data is corrupted silently. Always reserve removed numbers and names.",
    },
    {
      title: 'Changing a field type in place',
      wrong: `message Order {
  string amount = 3; // was "12.50"
}
// later:
message Order {
  int64 amount = 3; // now cents
}`,
      right: `message Order {
  reserved 3;
  reserved "amount";
  int64 amount_cents = 4;
}`,
      explanation: "Old readers receive a varint where they expect a length-delimited string, and new readers get strings where they expect varints. Add a new field, migrate writers, then reserve the old one.",
    },
    {
      title: 'Assuming new fields are always set',
      wrong: go`// v2 code reading an event written by v1 producers
sendWelcome(evt.GetEmail()) // "" for every old event`,
      right: go`if email := evt.GetEmail(); email != "" {
	sendWelcome(email)
} else {
	// old event: look the email up, or skip
}`,
      explanation: "Backward compatibility means old data decodes, not that it contains the new field. New code must handle the default value.",
    },
  ],
  bestPractices: [
    "Never change or reuse a field number; reserve numbers and names of removed fields.",
    "Add fields instead of changing types; migrate, then reserve the old field.",
    "Write code that tolerates missing new fields and unknown enum values.",
    "Run `buf breaking` against the main branch in CI.",
    "Put a version in the package name and introduce `v2` for truly incompatible changes.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'A v1 service receives a message with field 9, which its schema does not define. What does Go\'s protobuf runtime do?',
      options: [
        'Returns an unmarshal error',
        'Skips it using its wire type and keeps the bytes as unknown fields',
        'Drops the entire message',
        'Panics',
      ],
      answer: 1,
      explanation: "The wire type tells the decoder how long the value is, so it can skip it. The bytes are retained and re-emitted on marshal.",
    },
    {
      kind: 'mcq',
      prompt: 'Which change is safe for binary protobuf consumers?',
      options: [
        'Changing `string id = 1` to `int64 id = 1`',
        'Deleting field 4 and later adding a different field with number 4',
        'Renaming `user_name = 2` to `display_name = 2`',
        'Changing `int32 delta = 5` to `sint32 delta = 5`',
      ],
      answer: 2,
      explanation: "Names aren't on the wire, so a rename is binary-safe (it does affect JSON and generated code). `int32` and `sint32` encode negatives differently, and the other two change the meaning of a number.",
    },
    {
      kind: 'findbug',
      prompt: 'This v2 schema will silently corrupt data written by v1, where field 3 was `int32 age`. Click the offending line.',
      code: `message User {
  reserved "age";
  int64 id = 1;
  string name = 2;
  int32 score = 3;
  string email = 4;
}`,
      bugLines: [5],
      explanation: "Number 3 used to be `age`. Only the name was reserved; the number must be reserved too (`reserved 3;`), and `score` needs a fresh number.",
    },
  ],
  exercises: [
    {
      id: 'l7-protobuf-evolution-ex1',
      title: 'A tiny breaking-change detector',
      kind: 'challenge',
      difficulty: 'medium',
      prompt: md(
        "Write `Breaking(old, new)`, a miniature `buf breaking` for one message. Consider every field number that appears in either version, in ascending order, and report:",
        list(
          "`field N \"name\" deleted without reserving its number`: in old, not in new, and N is not in `new.Reserved`.",
          "`field N changed type A -> B`: in both with different types. (Treat any type change as breaking, stricter than protobuf's rules.)",
          "`field N \"name\" uses a reserved number`: new in this version, and N is in `old.Reserved` or `new.Reserved`.",
        ),
        "Renaming a field (same number and type) is **not** reported. Return `nil` or an empty slice when nothing breaks.",
      ),
      starter: go`package main

import "fmt"

type Field struct {
	Name string
	Type string // "int64", "string", ...
}

type Message struct {
	Fields   map[int]Field // by field number
	Reserved []int         // reserved field numbers
}

// Breaking lists wire-breaking changes from old to new, sorted by field number.
func Breaking(old, new Message) []string {
	// TODO: compare field numbers present in either version.
	return nil
}

func main() {
	v1 := Message{Fields: map[int]Field{1: {"id", "int64"}, 2: {"name", "string"}, 3: {"age", "int32"}}}
	v2 := Message{
		Fields:   map[int]Field{1: {"id", "int64"}, 2: {"display_name", "string"}, 4: {"email", "string"}},
		Reserved: []int{3},
	}
	fmt.Println(Breaking(v1, v2)) // rename is wire-safe, 3 is reserved: no problems
	v3 := Message{Fields: map[int]Field{1: {"id", "string"}, 3: {"email", "string"}}}
	for _, p := range Breaking(v2, v3) {
		fmt.Println(p)
	}
}`,
      solution: go`package main

import (
	"fmt"
	"slices"
)

type Field struct {
	Name string
	Type string // "int64", "string", ...
}

type Message struct {
	Fields   map[int]Field // by field number
	Reserved []int         // reserved field numbers
}

// Breaking lists wire-breaking changes from old to new, sorted by field number.
func Breaking(old, new Message) []string {
	var out []string
	nums := make([]int, 0, len(old.Fields)+len(new.Fields))
	for n := range old.Fields {
		nums = append(nums, n)
	}
	for n := range new.Fields {
		if _, ok := old.Fields[n]; !ok {
			nums = append(nums, n)
		}
	}
	slices.Sort(nums)
	for _, n := range nums {
		of, inOld := old.Fields[n]
		nf, inNew := new.Fields[n]
		switch {
		case inOld && !inNew && !slices.Contains(new.Reserved, n):
			out = append(out, fmt.Sprintf("field %d %q deleted without reserving its number", n, of.Name))
		case inOld && inNew && of.Type != nf.Type:
			out = append(out, fmt.Sprintf("field %d changed type %s -> %s", n, of.Type, nf.Type))
		case !inOld && inNew && (slices.Contains(old.Reserved, n) || slices.Contains(new.Reserved, n)):
			out = append(out, fmt.Sprintf("field %d %q uses a reserved number", n, nf.Name))
		}
	}
	return out
}

func main() {
	v1 := Message{Fields: map[int]Field{1: {"id", "int64"}, 2: {"name", "string"}, 3: {"age", "int32"}}}
	v2 := Message{
		Fields:   map[int]Field{1: {"id", "int64"}, 2: {"display_name", "string"}, 4: {"email", "string"}},
		Reserved: []int{3},
	}
	fmt.Println(Breaking(v1, v2)) // rename is wire-safe, 3 is reserved: no problems
	v3 := Message{Fields: map[int]Field{1: {"id", "string"}, 3: {"email", "string"}}}
	for _, p := range Breaking(v2, v3) {
		fmt.Println(p)
	}
}`,
      hints: [
        "Collect the union of keys from both maps into a slice and sort it with `slices.Sort`, since map iteration order is random.",
        "Look each number up in both maps with the comma-ok form to know where it exists.",
        "`slices.Contains(new.Reserved, n)` answers the reserved checks. The quoted name uses `%q`.",
      ],
      check: { type: 'test', testCode: go`package main

import (
	"slices"
	"testing"
)

func msg(reserved []int, fs map[int]Field) Message { return Message{Fields: fs, Reserved: reserved} }

func TestBreaking(t *testing.T) {
	v1 := msg(nil, map[int]Field{1: {"id", "int64"}, 2: {"name", "string"}, 3: {"age", "int32"}})

	safe := msg([]int{3}, map[int]Field{1: {"id", "int64"}, 2: {"display_name", "string"}, 5: {"email", "string"}})
	if got := Breaking(v1, safe); len(got) != 0 {
		t.Errorf("rename + reserved delete + new field should be safe, got %q", got)
	}
	if got := Breaking(v1, v1); len(got) != 0 {
		t.Errorf("identical schemas: got %q", got)
	}

	bad := msg(nil, map[int]Field{1: {"id", "string"}, 4: {"email", "string"}})
	want := []string{
		"field 1 changed type int64 -> string",
		"field 2 \"name\" deleted without reserving its number",
		"field 3 \"age\" deleted without reserving its number",
	}
	if got := Breaking(v1, bad); !slices.Equal(got, want) {
		t.Errorf("Breaking(v1, bad) =\n%q\nwant\n%q", got, want)
	}

	reuse := msg([]int{3}, map[int]Field{1: {"id", "int64"}, 2: {"name", "string"}, 3: {"nickname", "string"}})
	want = []string{"field 3 \"nickname\" uses a reserved number"}
	if got := Breaking(msg([]int{3}, map[int]Field{1: {"id", "int64"}, 2: {"name", "string"}}), reuse); !slices.Equal(got, want) {
		t.Errorf("reusing a reserved number: got %q, want %q", got, want)
	}
}` },
      expectedOutputDescription: '`TestBreaking` passes.',
    },
  ],
  summary: [
    'Readers and writers upgrade at different times; changes must be backward and forward compatible.',
    'Unknown fields are skipped by wire type and preserved, so adding fields is safe.',
    'Field numbers are the contract: never change or reuse them; reserve removed ones.',
    'Renames are binary-safe but break JSON and generated code.',
    'Automate the rules with buf breaking in CI.',
  ],
  furtherReading: [
    { title: 'Protocol Buffers: Updating a message type', url: 'https://protobuf.dev/programming-guides/proto3/#updating', kind: 'official' },
    { title: 'Protocol Buffers: Proto best practices (dos and don\'ts)', url: 'https://protobuf.dev/programming-guides/dos-donts/', kind: 'official' },
    { title: 'buf: Breaking change detection', url: 'https://buf.build/docs/breaking/', kind: 'official' },
    { title: 'Protocol Buffers: Encoding', url: 'https://protobuf.dev/programming-guides/encoding/', kind: 'spec' },
  ],
  thinking: {
    model:
      'Treat every message ever written as a letter already in the post: it will be opened by readers you cannot update, some of them years from now. A field number is a promise to all of them, and a schema change is safe only if every reader still alive, old or new, reads every letter correctly.',
    questions: [
      'Who reads this message, and which of those readers will still be on the old schema when the change ships?',
      'Is the data stored anywhere (Kafka, a table, a cache), so that old bytes will meet new code long after the deploy?',
      'Does this change touch a field number, a wire type or a `oneof`, or only names and brand-new numbers?',
      'Does anyone consume this as JSON or through generated code, where names matter too?',
      'What will new code do when the new field is missing and reads as its zero value?',
    ],
    approach: [
      'List every producer and consumer and the order in which they will be upgraded.',
      'Classify the change against the wire rules: new number, reserved removal, rename, type change.',
      'For each reader version, run an old message through new code and a new message through old code in your head.',
      'Write the code that copes with the default or unknown value before you ship the producer that sets it.',
      'Let `buf breaking` in CI confirm your classification against the last released schema.',
    ],
    rulesOfThumb: [
      'Add, never mutate: a new meaning gets a new field number. The only exception is a pre-release schema with no stored data and no deployed clients.',
      'Reserve both the number and the name whenever you delete a field.',
      'Ship readers before writers: consumers that understand a field must be live before producers start setting it.',
      'Treat an enum `switch` with no default branch as a bug waiting for the next enum value.',
    ],
    misconceptions: [
      {
        myth: 'If it compiles and the tests pass, the schema change is compatible.',
        reality: 'Tests usually run one schema version against itself. Incompatibility shows up only when old bytes meet new code, which is why buf compares against the previously released schema.',
      },
      {
        myth: 'Renaming a field is always safe because names are not on the wire.',
        reality: 'It is binary-safe, but protojson output and generated code change, so JSON consumers and callers of the old getter break.',
      },
    ],
    models: ['data-outlives-code', 'boundaries-and-contracts', 'reversible-decisions'],
  },
}
