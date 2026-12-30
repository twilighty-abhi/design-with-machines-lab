import type { Lesson } from '../../../types/content.ts'
import { fence, go, list, md } from './md-l7b.ts'

export const lesson: Lesson = {
  id: 'l7-protobuf-schemas',
  moduleId: 'l7-m10-protobuf',
  title: 'Writing .proto schemas',
  minutes: 14,
  glossary: ['sd-protobuf', 'sd-varint', 'sd-zigzag', 'sd-field-presence'],
  objectives: [
    'Write proto3 messages and enums with deliberate field numbers',
    'Explain how the wire format encodes tags, varints and length-delimited fields',
    'Predict the Go types protoc-gen-go generates and use them correctly',
    'Know proto3 field presence rules: when a zero value is indistinguishable from "unset"',
  ],
  skills: ['networking', 'backend', 'data-structures'],
  intro: md(
    "Protocol Buffers (protobuf) is a schema language plus a compact binary encoding. You describe messages in a `.proto` file, and `protoc-gen-go` (from `google.golang.org/protobuf`) generates Go structs with methods to marshal them. gRPC uses protobuf for its messages, and it is also common for events on Kafka and for storage.",
    "Unlike JSON, field **names never go on the wire**. Each field is identified by its **number**, and values are packed tightly: small integers take one byte, and fields at their zero value take none. That is where most of the size and speed advantage comes from, and why field numbers, not names, are the contract you must never break.",
  ),
  analogy: md(
    "A protobuf message is like a form where each box has a printed number instead of a label. Two offices can exchange forms quickly by writing \"box 2: go\" instead of \"customer name: go\", as long as both agree what box 2 means. Renaming the label on your copy of the form changes nothing on the wire; re-using box 2 for something else corrupts every form in flight.",
  ),
  visual: {
    spec: { kind: 'bits', props: { type: 'uint16', initial: 150 } },
    caption: md(
      "150 in binary is `1001 0110`. A varint splits it into 7-bit groups, least significant first: `0010110` and `0000001`. Each byte stores a group in its low 7 bits, with the high bit set when more bytes follow: `1001 0110` (0x96) then `0000 0001` (0x01). So 150 encodes as `96 01`, the example straight from the protobuf encoding guide.",
    ),
  },
  internals: md(
    "### A proto3 schema",
    fence(`syntax = "proto3";

package shop.v1;

option go_package = "example.com/shop/gen/shopv1;shopv1";

import "google/protobuf/timestamp.proto";

enum Status {
  STATUS_UNSPECIFIED = 0; // proto3 enums must start at 0; make 0 mean "unknown"
  STATUS_ACTIVE = 1;
  STATUS_BANNED = 2;
}

message User {
  int64 id = 1;
  string name = 2;
  repeated int32 scores = 3;
  bool active = 4;
  Status status = 5;
  optional string nickname = 6;            // explicit presence: HasNickname-style check
  map<string, string> labels = 7;
  google.protobuf.Timestamp created_at = 8;
  oneof contact {
    string email = 9;
    string phone = 10;
  }
}`, 'proto'),
    "### The wire format",
    list(
      "Each field is a **tag** followed by a value. Tag = `field_number << 3 | wire_type`, itself a varint.",
      "Wire types: `0` VARINT (int32, int64, uint*, bool, enum), `1` I64 (fixed64, double), `2` LEN (string, bytes, nested messages, packed repeated), `5` I32 (fixed32, float).",
      "**Varints** use 7 bits per byte, low group first; small numbers are short. Negative `int32`/`int64` always take 10 bytes; `sint32`/`sint64` use ZigZag encoding so small negatives stay small.",
      "Field numbers 1–15 fit in a one-byte tag; 16–2047 need two. Give the hottest fields low numbers.",
      "In proto3, repeated scalar numeric fields are **packed** by default: one LEN record holding all the varints.",
    ),
    "### Presence",
    "Plain proto3 scalars have **implicit presence**: the zero value (`0`, `\"\"`, `false`) is not sent, so the receiver can't distinguish \"set to 0\" from \"not set\". Mark a field `optional` when that distinction matters; message-typed fields and `oneof` members always track presence (they are pointers / interface values in Go).",
    "### Generated Go",
    list(
      "`message User` → `type User struct` with exported fields `Id`, `Name`, `Scores []int32`, `Status Status`, `Nickname *string`, `Labels map[string]string`, `CreatedAt *timestamppb.Timestamp`, and `Contact isUser_Contact` (an interface for the oneof).",
      "Nil-safe getters for every field: `u.GetName()` works on a nil `*User`.",
      "Enums become typed `int32` constants like `Status_STATUS_ACTIVE`, with a `String` method.",
      "Messages contain internal state: always use `*User`, never copy a message by value (`go vet` flags copies), and compare with `proto.Equal`, not `==` or `reflect.DeepEqual`.",
    ),
  ),
  deepDive: md(
    "### Marshal and unmarshal",
    fence(go`u := &shopv1.User{Id: 150, Name: "go", Scores: []int32{3, 270}, Active: true}
b, err := proto.Marshal(u) // 08 96 01 12 02 67 6f 1a 03 03 8e 02 20 01
if err != nil {
	return err
}
var back shopv1.User
if err := proto.Unmarshal(b, &back); err != nil {
	return err
}
fmt.Println(proto.Equal(u, &back)) // true

js, _ := protojson.Marshal(u) // JSON mapping: {"id":"150","name":"go",...}`),
    "The protobuf JSON mapping writes 64-bit integers as strings (JavaScript numbers can't hold them exactly) and uses lowerCamelCase field names. Don't feed generated messages to `encoding/json`; use `protojson`.",
    "### Determinism",
    "`proto.Marshal` output is not guaranteed to be stable across library versions or even across runs for maps. Don't hash or compare serialized bytes; compare messages with `proto.Equal`. `proto.MarshalOptions{Deterministic: true}` sorts map keys, but is still not a cross-version canonical form.",
  ),
  example: {
    runnable: true,
    code: go`package main

import (
	"encoding/binary"
	"fmt"
)

// message User {
//   int64 id = 1;
//   string name = 2;
//   repeated int32 scores = 3; // packed by default in proto3
//   bool active = 4;
// }

const (
	wireVarint = 0
	wireLen    = 2
)

func appendVarint(b []byte, v uint64) []byte {
	for v >= 0x80 {
		b = append(b, byte(v)|0x80) // low 7 bits, continuation bit set
		v >>= 7
	}
	return append(b, byte(v))
}

func appendTag(b []byte, field int, wire int) []byte {
	return appendVarint(b, uint64(field)<<3|uint64(wire))
}

type User struct {
	ID     int64
	Name   string
	Scores []int32
	Active bool
}

func (u User) Marshal() []byte {
	var b []byte
	if u.ID != 0 { // proto3: zero values are not sent
		b = appendTag(b, 1, wireVarint)
		b = appendVarint(b, uint64(u.ID))
	}
	if u.Name != "" {
		b = appendTag(b, 2, wireLen)
		b = appendVarint(b, uint64(len(u.Name)))
		b = append(b, u.Name...)
	}
	if len(u.Scores) > 0 {
		var packed []byte
		for _, s := range u.Scores {
			packed = appendVarint(packed, uint64(int64(s)))
		}
		b = appendTag(b, 3, wireLen)
		b = appendVarint(b, uint64(len(packed)))
		b = append(b, packed...)
	}
	if u.Active {
		b = appendTag(b, 4, wireVarint)
		b = appendVarint(b, 1)
	}
	return b
}

func main() {
	fmt.Printf("150 -> % x (stdlib agrees: % x)\n", appendVarint(nil, 150), binary.AppendUvarint(nil, 150))
	fmt.Printf("% x\n", User{ID: 150, Name: "go", Scores: []int32{3, 270}, Active: true}.Marshal())
	fmt.Printf("% x\n", User{Name: "go"}.Marshal())
	fmt.Println(len(User{}.Marshal()), "bytes for the zero value")
}`,
    expectedOutput: `150 -> 96 01 (stdlib agrees: 96 01)
08 96 01 12 02 67 6f 1a 03 03 8e 02 20 01
12 02 67 6f
0 bytes for the zero value`,
  },
  walkthrough: [
    { lines: [8, 13], text: "The schema this program encodes by hand. Real code would call `proto.Marshal` on generated types; this shows exactly what that produces." },
    { lines: [20, 26], text: "A varint: emit the low 7 bits with the continuation bit (0x80) while more remain. 150 → `96 01`. The standard library's `binary.AppendUvarint` uses the same encoding." },
    { lines: [28, 30], text: "A tag is the field number shifted left 3, OR the wire type. Field 1 varint → `08`; field 2 LEN → `12`." },
    { lines: [41, 44], text: "`id = 150`: tag `08`, value `96 01`. Zero values are skipped entirely (implicit presence)." },
    { lines: [45, 49], text: "`name = \"go\"`: tag `12`, length `02`, then the UTF-8 bytes `67 6f`. No field name anywhere." },
    { lines: [50, 58], text: "Packed repeated: tag `1a` (field 3, LEN), length `03`, then varints `03` and `8e 02` (270)." },
    { lines: [59, 62], text: "`active = true`: tag `20` (field 4, varint), value `01`." },
    { lines: [66, 71], text: "The full user is 14 bytes; the same data as JSON is about 50. A message with only a name is 4 bytes, and the zero value is empty." },
  ],
  mistakes: [
    {
      title: 'Enum without a meaningful zero value',
      wrong: `enum Status {
  STATUS_ACTIVE = 0;
  STATUS_BANNED = 1;
}`,
      right: `enum Status {
  STATUS_UNSPECIFIED = 0;
  STATUS_ACTIVE = 1;
  STATUS_BANNED = 2;
}`,
      explanation: "An unset enum field reads as 0. If 0 means ACTIVE, every message from an old client that never set `status` looks active. Reserve 0 for \"unspecified\" so missing data is detectable.",
    },
    {
      title: 'Relying on zero to mean "not provided"',
      wrong: `message UpdateUserRequest {
  int64 id = 1;
  int32 age = 2; // 0 = "don't change"?
}`,
      right: `message UpdateUserRequest {
  int64 id = 1;
  optional int32 age = 2; // Go: Age *int32; nil = not provided
}`,
      explanation: "With implicit presence, `age: 0` is never sent, so the server can't tell \"set age to 0\" from \"leave age alone\". `optional` (or a field mask) makes presence explicit.",
    },
    {
      title: 'Copying or comparing messages like plain structs',
      wrong: go`a := *req       // copies internal state; go vet: assignment copies lock value
if *req == *other { // doesn't compile: generated messages are deliberately not comparable
}`,
      right: go`a := proto.Clone(req).(*pb.User)
if proto.Equal(req, other) {
}`,
      explanation: "Generated messages embed internal bookkeeping and must be handled by pointer. Use `proto.Clone` and `proto.Equal`.",
    },
  ],
  bestPractices: [
    "Use package names with a version (`shop.v1`) and set `go_package`.",
    "Make enum value 0 `*_UNSPECIFIED`, and prefix enum values with the enum name.",
    "Give frequently set fields numbers 1–15; never reuse a number.",
    "Use `optional` or wrapper messages when \"unset\" must differ from zero.",
    "Use well-known types (`Timestamp`, `Duration`) instead of inventing your own.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'Tags are `field << 3 | wire_type` encoded as a varint. What is printed?',
      code: go`package main

import (
	"encoding/binary"
	"fmt"
)

func tag(field, wireType uint64) []byte {
	return binary.AppendUvarint(nil, field<<3|wireType)
}

func main() {
	fmt.Printf("% x | % x | % x | % x\n", tag(1, 0), tag(2, 2), tag(15, 2), tag(16, 0))
}`,
      answer: '08 | 12 | 7a | 80 01',
      explanation: "1<<3|0 = 8; 2<<3|2 = 18 = 0x12; 15<<3|2 = 122 = 0x7a; 16<<3|0 = 128, which needs a second varint byte: `80 01`. That's why fields 1–15 are the cheap ones.",
    },
    {
      kind: 'mcq',
      prompt: 'A proto3 message has `int32 retries = 3;` and the sender sets `retries = 0`. What does the receiver see?',
      options: [
        'retries = 0, and it can tell the field was set',
        'retries = 0, and it cannot tell whether the field was set',
        'An error: required field missing',
        'retries = -1',
      ],
      answer: 1,
      explanation: "Implicit presence: zero values aren't encoded, so set-to-zero and unset are identical on the wire. Use `optional` to track presence.",
    },
    {
      kind: 'mcq',
      prompt: 'Which field type encodes `-1` most compactly?',
      options: ['int32', 'int64', 'sint32', 'uint32 (after casting)'],
      answer: 2,
      explanation: "`sint32` uses ZigZag encoding (-1 → 1), one byte. `int32` and `int64` encode negative values as 10-byte varints.",
    },
  ],
  exercises: [
    {
      id: 'l7-protobuf-schemas-ex1',
      title: 'Varints and ZigZag by hand',
      kind: 'challenge',
      difficulty: 'medium',
      prompt: md(
        "Implement the three primitives at the bottom of every protobuf encoder:",
        list(
          "`AppendVarint(b, v)`: append `v` as a base-128 varint (low 7-bit group first, high bit set on all bytes but the last).",
          "`ConsumeVarint(b)`: decode the varint at the start of `b`, returning the value and the number of bytes used. Return `ErrTruncated` if the input ends mid-varint (or is empty) and `ErrOverflow` if 10 bytes go by without a terminating byte.",
          "`ZigZag(n)`: map signed to unsigned so 0, -1, 1, -2, 2 become 0, 1, 2, 3, 4.",
        ),
        "The tests compare your encoder with `encoding/binary`, which uses the same format. Don't call it in your solution.",
      ),
      starter: go`package main

import (
	"errors"
	"fmt"
)

var (
	ErrTruncated = errors.New("varint: truncated")
	ErrOverflow  = errors.New("varint: more than 10 bytes")
)

// AppendVarint appends v in base-128 varint form: 7 bits per byte, least
// significant group first, high bit set on every byte except the last.
func AppendVarint(b []byte, v uint64) []byte {
	// TODO
	return b
}

// ConsumeVarint decodes a varint from the start of b and reports how many
// bytes it used.
func ConsumeVarint(b []byte) (v uint64, n int, err error) {
	// TODO: return ErrTruncated or ErrOverflow for bad input
	return 0, 0, nil
}

// ZigZag maps signed to unsigned so small negatives stay small (sint32/sint64):
// 0->0, -1->1, 1->2, -2->3, ...
func ZigZag(n int64) uint64 {
	// TODO
	return 0
}

func main() {
	for _, v := range []uint64{1, 150, 300, 1 << 63} {
		b := AppendVarint(nil, v)
		back, n, err := ConsumeVarint(b)
		fmt.Printf("%d -> % x -> %d (%d bytes, %v)\n", v, b, back, n, err)
	}
	fmt.Println(ZigZag(0), ZigZag(-1), ZigZag(1), ZigZag(-2), ZigZag(-64))
}`,
      solution: go`package main

import (
	"errors"
	"fmt"
)

var (
	ErrTruncated = errors.New("varint: truncated")
	ErrOverflow  = errors.New("varint: more than 10 bytes")
)

// AppendVarint appends v in base-128 varint form: 7 bits per byte, least
// significant group first, high bit set on every byte except the last.
func AppendVarint(b []byte, v uint64) []byte {
	for v >= 0x80 {
		b = append(b, byte(v)|0x80)
		v >>= 7
	}
	return append(b, byte(v))
}

// ConsumeVarint decodes a varint from the start of b and reports how many
// bytes it used.
func ConsumeVarint(b []byte) (v uint64, n int, err error) {
	for i := 0; i < len(b); i++ {
		if i == 10 {
			return 0, 0, ErrOverflow
		}
		v |= uint64(b[i]&0x7f) << (7 * i)
		if b[i] < 0x80 {
			return v, i + 1, nil
		}
	}
	if len(b) >= 10 {
		return 0, 0, ErrOverflow
	}
	return 0, 0, ErrTruncated
}

// ZigZag maps signed to unsigned so small negatives stay small (sint32/sint64):
// 0->0, -1->1, 1->2, -2->3, ...
func ZigZag(n int64) uint64 {
	return uint64(n<<1) ^ uint64(n>>63)
}

func main() {
	for _, v := range []uint64{1, 150, 300, 1 << 63} {
		b := AppendVarint(nil, v)
		back, n, err := ConsumeVarint(b)
		fmt.Printf("%d -> % x -> %d (%d bytes, %v)\n", v, b, back, n, err)
	}
	fmt.Println(ZigZag(0), ZigZag(-1), ZigZag(1), ZigZag(-2), ZigZag(-64))
}`,
      hints: [
        "Encode: `for v >= 0x80 { b = append(b, byte(v)|0x80); v >>= 7 }` then append the last byte.",
        "Decode: OR in `uint64(b[i]&0x7f) << (7*i)` and stop at the first byte below 0x80; a uint64 never needs more than 10 bytes.",
        "ZigZag: `uint64(n<<1) ^ uint64(n>>63)`. The arithmetic shift `n>>63` is all ones for negative numbers.",
      ],
      check: { type: 'test', testCode: go`package main

import (
	"bytes"
	"encoding/binary"
	"errors"
	"math"
	"testing"
)

var values = []uint64{0, 1, 127, 128, 150, 255, 300, 16383, 16384, 1<<32 - 1, 1 << 56, math.MaxUint64}

func TestAppendVarint(t *testing.T) {
	for _, v := range values {
		got := AppendVarint([]byte{0xAA}, v)
		want := binary.AppendUvarint([]byte{0xAA}, v)
		if !bytes.Equal(got, want) {
			t.Errorf("AppendVarint(%d) = % x, want % x", v, got, want)
		}
	}
}

func TestConsumeVarint(t *testing.T) {
	for _, v := range values {
		enc := binary.AppendUvarint(nil, v)
		got, n, err := ConsumeVarint(append(enc, 0x01, 0x02)) // trailing bytes belong to the next field
		if err != nil || got != v || n != len(enc) {
			t.Errorf("ConsumeVarint(% x ...) = %d, %d, %v; want %d, %d, nil", enc, got, n, err, v, len(enc))
		}
	}
	if _, _, err := ConsumeVarint(nil); !errors.Is(err, ErrTruncated) {
		t.Errorf("empty input: err = %v, want ErrTruncated", err)
	}
	if _, _, err := ConsumeVarint([]byte{0x96}); !errors.Is(err, ErrTruncated) {
		t.Errorf("0x96 alone: err = %v, want ErrTruncated", err)
	}
	long := bytes.Repeat([]byte{0xff}, 11)
	if _, _, err := ConsumeVarint(long); !errors.Is(err, ErrOverflow) {
		t.Errorf("11 continuation bytes: err = %v, want ErrOverflow", err)
	}
}

func TestZigZag(t *testing.T) {
	cases := map[int64]uint64{0: 0, -1: 1, 1: 2, -2: 3, 2: 4, 2147483647: 4294967294, -2147483648: 4294967295, math.MinInt64: math.MaxUint64}
	for in, want := range cases {
		if got := ZigZag(in); got != want {
			t.Errorf("ZigZag(%d) = %d, want %d", in, got, want)
		}
	}
}` },
      expectedOutputDescription: '`TestAppendVarint`, `TestConsumeVarint` and `TestZigZag` pass.',
    },
  ],
  summary: [
    'A .proto file defines messages and enums; protoc-gen-go generates Go structs and getters.',
    'On the wire each field is tag (number<<3 | wire type) + value; names are never sent.',
    'Varints make small numbers small; use sint32/sint64 for frequently negative values.',
    'Proto3 scalars have implicit presence; use optional when unset must differ from zero.',
    'Handle messages by pointer; compare with proto.Equal and serialize JSON with protojson.',
  ],
  furtherReading: [
    { title: 'Protocol Buffers: Language guide (proto3)', url: 'https://protobuf.dev/programming-guides/proto3/', kind: 'official' },
    { title: 'Protocol Buffers: Encoding', url: 'https://protobuf.dev/programming-guides/encoding/', kind: 'spec' },
    { title: 'Protocol Buffers: Go generated code guide', url: 'https://protobuf.dev/reference/go/go-generated/', kind: 'official' },
    { title: 'Package google.golang.org/protobuf/proto', url: 'https://pkg.go.dev/google.golang.org/protobuf/proto', kind: 'package' },
  ],
  thinking: {
    model:
      'On the wire a protobuf message is a list of (field number, value) pairs; names exist only in your code. So field numbers are the contract that must never change meaning, and zero values are usually not sent at all, which is why "unset" and "zero" look identical unless you ask for presence.',
    questions: [
      'Is this field number new, and has it ever been used before?',
      'Must "not provided" be distinguishable from zero for this field?',
      'Does the enum have an UNSPECIFIED zero value?',
      'Will old readers and old writers cope with this change (unknown fields, missing fields)?',
      'Is the value often negative or large, so that sint or fixed encoding would be smaller?',
    ],
    approach: [
      'Number fields deliberately: 1 to 15 get one-byte tags, so give them to frequent fields, and never reuse numbers.',
      'Start every enum with an UNSPECIFIED value at 0.',
      'Mark a field `optional` when presence matters.',
      'When you remove a field, reserve its number and name.',
      'In Go, handle messages by pointer, compare them with proto.Equal and encode JSON with protojson.',
    ],
    rulesOfThumb: [
      'Renaming a field is safe for the binary format; renumbering or changing its type is not.',
      'Reserve deleted numbers and names so nobody can reuse them.',
      'Read through the generated getters (`GetX`), which are safe on nil messages.',
      'Never copy messages by value; generated structs carry internal state.',
    ],
    misconceptions: [
      {
        myth: 'Renaming a field breaks compatibility.',
        reality: 'The binary encoding uses numbers only, so renames are wire-safe; the JSON mapping, which uses names, is the exception.',
      },
      {
        myth: 'A zero in a proto3 field means the sender set it to zero.',
        reality: 'Scalars without `optional` have no presence; zero and unset are encoded the same way, as nothing.',
      },
    ],
    models: ['data-outlives-code', 'boundaries-and-contracts', 'invariants-first'],
  },
}
