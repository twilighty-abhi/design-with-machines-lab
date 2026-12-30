import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l3a.ts'

export const lesson: Lesson = {
  id: 'l3-json-streaming-custom',
  moduleId: 'l3-m07-json',
  title: 'Streaming and custom marshaling',
  minutes: 14,
  glossary: ['json-rawmessage', 'json-marshal', 'io-reader', 'io-eof'],
  objectives: [
    'Decode and encode JSON directly from an io.Reader and to an io.Writer with json.Decoder and json.Encoder',
    'Read a stream of many JSON values and stop cleanly at io.EOF',
    'Reject unexpected input with DisallowUnknownFields and keep exact numbers with UseNumber',
    'Defer decoding with json.RawMessage to handle tagged unions',
    'Implement MarshalJSON and UnmarshalJSON with the right receivers',
  ],
  skills: ['backend', 'interfaces'],
  intro: md(
    "`json.Marshal` and `json.Unmarshal` work on complete `[]byte` values. Real data usually arrives as a **stream**: an HTTP request body, a file, a socket. `json.NewDecoder(r io.Reader)` reads JSON values from a stream one at a time, and `json.NewEncoder(w io.Writer)` writes each value followed by a newline. You never need `io.ReadAll` just to decode.",
    "A `Decoder` also gives you knobs that `Unmarshal` lacks: `DisallowUnknownFields()` turns silently ignored members into errors (great for config files and strict APIs), and `UseNumber()` keeps numbers as `json.Number` strings instead of lossy `float64`.",
    "When the default mapping is wrong for a type (an enum that should be a string, money that should be `\"12.50\"`, a timestamp in a custom format) the type can take over its own encoding by implementing `json.Marshaler` and `json.Unmarshaler`. And when you can't know a value's type until you've read part of the message, `json.RawMessage` lets you postpone decoding.",
  ),
  analogy: md(
    "`Unmarshal` is reading a letter that has already been delivered in full. A `Decoder` is reading a ticker tape as it comes off the machine: you take one complete message, act on it, and pull the next. `RawMessage` is a sealed envelope inside the message: you look at the label (`\"type\": \"payment\"`) first, then open the envelope with the right tool. `MarshalJSON` is a type writing its own label instead of letting the post office guess.",
  ),
  internals: md(
    "### Documented behavior",
    "- `Decoder.Decode(&v)` reads the **next** JSON value from the stream. After the last value it returns `io.EOF`; a value cut off in the middle gives `io.ErrUnexpectedEOF` (printed `unexpected EOF`). Values may be separated by whitespace or newlines, which makes it a natural NDJSON reader.\n- The Decoder buffers: it may read **past** the current value from the underlying reader. Don't mix reads from the Decoder and the raw reader; use `dec.Buffered()` if you must recover the leftover bytes.\n- `Encoder.Encode(v)` writes the value **and a trailing newline**. It escapes `<`, `>` and `&` for HTML safety unless you call `SetEscapeHTML(false)`; `SetIndent` pretty-prints.\n- `json.RawMessage` is a `[]byte` that is copied verbatim during decoding and written verbatim during encoding.\n- If a type implements `Marshaler` (`MarshalJSON() ([]byte, error)`), `Marshal` calls it and checks the result is valid JSON. If it implements `Unmarshaler` (`UnmarshalJSON([]byte) error`), `Unmarshal` passes it the raw bytes of that value, including quotes for strings. By convention `UnmarshalJSON` treats the input `null` as a no-op.\n- `encoding.TextMarshaler` / `TextUnmarshaler` are also honored; they encode as a JSON string and are used for **map keys** too.",
    "### Receivers matter",
    "Put `MarshalJSON` on the **value** receiver so it works for both `T` and `*T`. `UnmarshalJSON` must be on the **pointer** receiver, because it modifies the value. In v1 semantics a pointer-receiver `MarshalJSON` is only called when the value is addressable, so `json.Marshal(v)` and `json.Marshal(&v)` can produce different JSON (see the quiz).",
    "### Implementation detail",
    "Errors returned from your methods are wrapped. Marshal reports them as `json: error calling MarshalJSON for type …: <your error>`; errors from `UnmarshalJSON` are returned as they are. In Go 1.27 v1 runs on the v2 engine, so error wording may differ slightly from older releases; match errors with `errors.Is`/`errors.As`, never by string.",
  ),
  deepDive: md(
    "### Token-level streaming",
    "For one huge array you don't want to hold in memory, walk it with `Token` and `More`:",
    fence(`dec := json.NewDecoder(r)
if _, err := dec.Token(); err != nil { // consume '['
	return err
}
for dec.More() {
	var item Item
	if err := dec.Decode(&item); err != nil {
		return err
	}
	process(item)
}
_, err := dec.Token() // consume ']'`),
    "### Avoiding infinite recursion",
    "Calling `json.Marshal(t)` inside `T.MarshalJSON` recurses forever. Convert to a local type that has the same fields but no methods first:",
    fence(`func (e Event) MarshalJSON() ([]byte, error) {
	type plain Event // same fields, no methods
	return json.Marshal(struct {
		plain
		Kind string \`json:"kind"\`
	}{plain(e), "event"})
}`),
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"encoding/json"
	"fmt"
	"io"
	"os"
	"strings"
)

type Status int

const (
	Active Status = iota + 1
	Suspended
)

func (s Status) MarshalJSON() ([]byte, error) {
	switch s {
	case Active:
		return []byte(\`"active"\`), nil
	case Suspended:
		return []byte(\`"suspended"\`), nil
	}
	return nil, fmt.Errorf("unknown status %d", int(s))
}

func (s *Status) UnmarshalJSON(b []byte) error {
	var str string
	if err := json.Unmarshal(b, &str); err != nil {
		return err
	}
	switch str {
	case "active":
		*s = Active
	case "suspended":
		*s = Suspended
	default:
		return fmt.Errorf("unknown status %q", str)
	}
	return nil
}

type Envelope struct {
	Type string          \`json:"type"\`
	Data json.RawMessage \`json:"data"\`
}

type Signup struct {
	User   string \`json:"user"\`
	Status Status \`json:"status"\`
}

type Payment struct {
	User  string \`json:"user"\`
	Cents int64  \`json:"cents"\`
}

func process(r io.Reader, w io.Writer) error {
	dec := json.NewDecoder(r)
	enc := json.NewEncoder(w)
	for {
		var env Envelope
		err := dec.Decode(&env)
		if err == io.EOF {
			return nil
		}
		if err != nil {
			return err
		}
		switch env.Type {
		case "signup":
			var s Signup
			if err := json.Unmarshal(env.Data, &s); err != nil {
				return err
			}
			if err := enc.Encode(s); err != nil {
				return err
			}
		case "payment":
			var p Payment
			if err := json.Unmarshal(env.Data, &p); err != nil {
				return err
			}
			fmt.Fprintf(w, "payment %s %d.%02d\\n", p.User, p.Cents/100, p.Cents%100)
		default:
			return fmt.Errorf("unknown event type %q", env.Type)
		}
	}
}

const stream = \`{"type":"signup","data":{"user":"ada","status":"active"}}
{"type":"payment","data":{"user":"ada","cents":1250}}
{"type":"signup","data":{"user":"bob","status":"suspended"}}
\`

func main() {
	if err := process(strings.NewReader(stream), os.Stdout); err != nil {
		fmt.Println("error:", err)
	}
	err := process(strings.NewReader(\`{"type":"signup","data":{"user":"eve","status":"banned"}}\`), os.Stdout)
	fmt.Println("error:", err)
	err = process(strings.NewReader(\`{"type":"refund","data":{}}\`), os.Stdout)
	fmt.Println("error:", err)
}`,
    expectedOutput: `{"user":"ada","status":"active"}
payment ada 12.50
{"user":"bob","status":"suspended"}
error: unknown status "banned"
error: unknown event type "refund"`,
  },
  walkthrough: [
    { lines: [11, 26], text: "`Status` is an `int` in Go but a readable string on the wire. `MarshalJSON` has a value receiver, so it applies to `Status` and `*Status`, and it returns an error for values outside the enum." },
    { lines: [28, 42], text: "`UnmarshalJSON` has a pointer receiver so it can store the result. It first decodes the raw bytes (`\"active\"`, with quotes) into a Go string, then maps it, rejecting unknown values." },
    { lines: [44, 47], text: "`Envelope.Data` is a `json.RawMessage`: the decoder keeps the bytes of `data` untouched until we know which type they hold." },
    { lines: [59, 70], text: "One `Decoder` reads value after value from the reader. `io.EOF` after a complete value means the stream ended cleanly; any other error stops processing." },
    { lines: [71, 88], text: "Dispatch on `Type`, then `json.Unmarshal` the raw bytes into the concrete struct. Signups are re-encoded with the `Encoder`, which calls `Status.MarshalJSON` and appends a newline." },
    { lines: [97, 105], text: "The first stream processes three events. The second fails inside `UnmarshalJSON` with our own error; the third fails on the unknown event type." },
  ],
  mistakes: [
    {
      title: 'Reading the whole body before decoding',
      wrong: `body, err := io.ReadAll(r.Body)
if err != nil {
	return err
}
err = json.Unmarshal(body, &req)`,
      right: `dec := json.NewDecoder(r.Body)
dec.DisallowUnknownFields()
err := dec.Decode(&req)`,
      explanation: "Not wrong, but it holds the whole payload in memory twice and loses the Decoder's options. Decode straight from the reader, and cap untrusted bodies with `http.MaxBytesReader` or `io.LimitReader`.",
    },
    {
      title: 'Pointer receiver on MarshalJSON',
      wrong: `func (l *Level) MarshalJSON() ([]byte, error) {
	return []byte(\`"lvl"\`), nil
}

json.Marshal(W{L: 1}) // {"L":1}  method not called`,
      right: `func (l Level) MarshalJSON() ([]byte, error) {
	return []byte(\`"lvl"\`), nil
}`,
      explanation: "With a pointer receiver, only `*Level` implements `json.Marshaler`. A field inside a struct passed **by value** is not addressable, so v1 skips the method and you get the default encoding. Use a value receiver for `MarshalJSON`.",
    },
    {
      title: 'Calling json.Marshal on the receiver inside MarshalJSON',
      wrong: `func (e Event) MarshalJSON() ([]byte, error) {
	return json.Marshal(e) // calls Event.MarshalJSON again
}`,
      right: `func (e Event) MarshalJSON() ([]byte, error) {
	type plain Event
	return json.Marshal(plain(e))
}`,
      explanation: "The inner `Marshal` sees an `Event`, finds the method and calls it again: infinite recursion, ending in `runtime: goroutine stack exceeds 1000000000-byte limit` and `fatal error: stack overflow`. A defined type `plain` has the same fields but none of the methods.",
    },
    {
      title: 'Treating io.EOF as a failure, or ignoring other errors',
      wrong: `for {
	var v T
	if err := dec.Decode(&v); err != nil {
		break // hides truncated input
	}
}`,
      right: `for {
	var v T
	err := dec.Decode(&v)
	if errors.Is(err, io.EOF) {
		break
	}
	if err != nil {
		return err
	}
}`,
      explanation: "`io.EOF` is the only \"normal\" end. A truncated final object returns `unexpected EOF`, which must be reported, not swallowed.",
    },
  ],
  bestPractices: [
    "Use `json.NewDecoder(r)` / `json.NewEncoder(w)` whenever you already have a reader or writer.",
    "Call `DisallowUnknownFields()` for config files and strict APIs so typos fail loudly.",
    "Put `MarshalJSON` on the value receiver and `UnmarshalJSON` on the pointer receiver; return errors for invalid values.",
    "Use `json.RawMessage` for envelopes and tagged unions instead of decoding into `map[string]any` and re-marshaling.",
    "Use `UseNumber()` (or concrete integer fields) when IDs or amounts may exceed 2^53.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: '`MarshalJSON` has a pointer receiver. What does this print?',
      code: `package main

import (
	"encoding/json"
	"fmt"
)

type Level int

func (l *Level) MarshalJSON() ([]byte, error) { return []byte(\`"lvl"\`), nil }

type W struct{ L Level }

func main() {
	b, _ := json.Marshal(W{L: 1})
	fmt.Println(string(b))
	b, _ = json.Marshal(&W{L: 1})
	fmt.Println(string(b))
}`,
      answer: `{"L":1}
{"L":"lvl"}`,
      explanation: "Through a `*W`, the field `L` is addressable, so `(*Level).MarshalJSON` is used. Passed by value, it isn't, and v1 semantics fall back to the default number encoding.",
    },
    {
      kind: 'predict',
      prompt: 'A stream of three values, the last one truncated. What is printed?',
      code: `package main

import (
	"encoding/json"
	"fmt"
	"strings"
)

func main() {
	dec := json.NewDecoder(strings.NewReader(\`{"id":1} {"id":2}
{"id":3\`))
	for {
		var v struct{ ID int }
		if err := dec.Decode(&v); err != nil {
			fmt.Println("err:", err)
			break
		}
		fmt.Println(v.ID)
	}
}`,
      answer: `1
2
err: unexpected EOF`,
      explanation: "The Decoder reads one value per call regardless of whitespace or newlines between them. The third value ends mid-object, so the error is `io.ErrUnexpectedEOF`, not `io.EOF`.",
    },
    {
      kind: 'mcq',
      prompt: 'What does `dec.DisallowUnknownFields()` change?',
      options: [
        'Fields missing from the JSON cause an error',
        'JSON members that match no struct field cause an error',
        'Unexported struct fields cause an error',
        'Duplicate member names cause an error',
      ],
      answer: 1,
      explanation: "It rejects members with no destination field, e.g. `json: unknown field \"stat\"`. Missing members are still allowed (they leave fields unchanged).",
    },
    {
      kind: 'findbug',
      prompt: 'This UnmarshalJSON never changes the caller\'s value. Click the buggy line.',
      code: `type Color int

func (c Color) UnmarshalJSON(b []byte) error {
	var s string
	if err := json.Unmarshal(b, &s); err != nil {
		return err
	}
	if s == "red" {
		c = 1
	}
	return nil
}`,
      bugLines: [3],
      explanation: "With a value receiver the method gets a copy of the value, so `c = 1` changes only the copy and the decoded result is lost. Use `func (c *Color) UnmarshalJSON` and assign `*c = 1`.",
    },
  ],
  exercises: [
    {
      id: 'l3-json-streaming-custom-ex1',
      title: 'Money as a decimal string',
      kind: 'challenge',
      difficulty: 'medium',
      prompt: md(
        "A billing service streams invoices, one JSON object after another (whitespace- or newline-separated), and represents money as a string with exactly two decimals:",
        fence(`{"id":"A1","total":"12.50"}
{"id":"A2","total":"0.07","paid":true}`, 'json'),
        "In Go, `Money` stores **cents** as an `int64`. Implement:",
        "1. `func (m Money) MarshalJSON() ([]byte, error)`: `1250` → `\"12.50\"`; return an error for negative amounts.\n2. `func (m *Money) UnmarshalJSON(b []byte) error`: accept only a JSON string with digits, a dot and exactly two decimals.\n3. `ReadInvoices(r io.Reader) ([]Invoice, error)`: decode every invoice in the stream, reject unknown fields, return an error for truncated input, and return no error for an empty stream.",
        "Re-encoding the decoded invoices must reproduce the same fields in the same format.",
      ),
      starter: `package main

import (
	"encoding/json"
	"fmt"
	"io"
	"strings"
)

// Money is an amount in cents. In JSON it is a string like "12.50".
type Money int64

// TODO: implement MarshalJSON on Money (value receiver) and
// UnmarshalJSON on *Money (pointer receiver).

type Invoice struct {
	ID    string \`json:"id"\`
	Total Money  \`json:"total"\`
	Paid  bool   \`json:"paid,omitempty"\`
}

// ReadInvoices decodes a stream of JSON invoice objects and rejects unknown fields.
func ReadInvoices(r io.Reader) ([]Invoice, error) {
	// TODO: use a json.Decoder, DisallowUnknownFields, and loop until io.EOF.
	return nil, nil
}

func main() {
	invs, err := ReadInvoices(strings.NewReader(\`{"id":"A1","total":"12.50"} {"id":"A2","total":"0.99","paid":true}\`))
	fmt.Println(invs, err)
	b, _ := json.Marshal(invs)
	fmt.Println(string(b))
}`,
      solution: `package main

import (
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"strconv"
	"strings"
)

// Money is an amount in cents. In JSON it is a string like "12.50".
type Money int64

func (m Money) MarshalJSON() ([]byte, error) {
	if m < 0 {
		return nil, fmt.Errorf("negative amount %d", int64(m))
	}
	return []byte(fmt.Sprintf(\`"%d.%02d"\`, m/100, m%100)), nil
}

func (m *Money) UnmarshalJSON(b []byte) error {
	var s string
	if err := json.Unmarshal(b, &s); err != nil {
		return err
	}
	whole, frac, ok := strings.Cut(s, ".")
	if !ok || len(frac) != 2 {
		return fmt.Errorf("money %q: want two decimal places", s)
	}
	w, err := strconv.ParseUint(whole, 10, 63)
	if err != nil {
		return fmt.Errorf("money %q: %w", s, err)
	}
	f, err := strconv.ParseUint(frac, 10, 8)
	if err != nil {
		return fmt.Errorf("money %q: %w", s, err)
	}
	*m = Money(w*100 + f)
	return nil
}

type Invoice struct {
	ID    string \`json:"id"\`
	Total Money  \`json:"total"\`
	Paid  bool   \`json:"paid,omitempty"\`
}

// ReadInvoices decodes a stream of JSON invoice objects and rejects unknown fields.
func ReadInvoices(r io.Reader) ([]Invoice, error) {
	dec := json.NewDecoder(r)
	dec.DisallowUnknownFields()
	var out []Invoice
	for {
		var inv Invoice
		err := dec.Decode(&inv)
		if errors.Is(err, io.EOF) {
			return out, nil
		}
		if err != nil {
			return nil, err
		}
		out = append(out, inv)
	}
}

func main() {
	invs, err := ReadInvoices(strings.NewReader(\`{"id":"A1","total":"12.50"} {"id":"A2","total":"0.99","paid":true}\`))
	fmt.Println(invs, err)
	b, _ := json.Marshal(invs)
	fmt.Println(string(b))
}`,
      hints: [
        "In `MarshalJSON`, format `m/100` and `m%100` with the verb pattern `%d.%02d` and wrap the result in double quotes, so `1250` becomes `\"12.50\"`.",
        "In `UnmarshalJSON`, decode `b` into a Go `string` first (that rejects JSON numbers), then split it with `strings.Cut(s, \".\")` and parse both halves with `strconv.ParseUint`.",
        "For the stream: `dec := json.NewDecoder(r)`, `dec.DisallowUnknownFields()`, then loop on `dec.Decode(&inv)` until `errors.Is(err, io.EOF)`.",
      ],
      check: { type: 'test', testCode: `package main

import (
	"encoding/json"
	"strings"
	"testing"
)

func TestMoneyRoundTrip(t *testing.T) {
	in := \`{"id":"A1","total":"12.50"}
{"id":"A2","total":"0.07","paid":true}
\`
	invs, err := ReadInvoices(strings.NewReader(in))
	if err != nil {
		t.Fatalf("ReadInvoices: %v", err)
	}
	if len(invs) != 2 || invs[0].Total != 1250 || invs[1].Total != 7 || !invs[1].Paid {
		t.Fatalf("decoded %+v", invs)
	}
	b, err := json.Marshal(invs)
	if err != nil {
		t.Fatal(err)
	}
	want := \`[{"id":"A1","total":"12.50"},{"id":"A2","total":"0.07","paid":true}]\`
	if string(b) != want {
		t.Fatalf("Marshal:\\n got %s\\nwant %s", b, want)
	}
}

func TestRejects(t *testing.T) {
	bad := map[string]string{
		"unknown field":   \`{"id":"A1","total":"1.00","note":"x"}\`,
		"one decimal":     \`{"id":"A1","total":"12.5"}\`,
		"number not text": \`{"id":"A1","total":12.50}\`,
		"truncated":       \`{"id":"A1","total":"1.00"} {"id":\`,
	}
	for name, in := range bad {
		if _, err := ReadInvoices(strings.NewReader(in)); err == nil {
			t.Errorf("%s: want an error, got nil", name)
		}
	}
	if _, err := json.Marshal(Money(-5)); err == nil {
		t.Error("Marshal(Money(-5)): want an error")
	}
}

func TestEmpty(t *testing.T) {
	invs, err := ReadInvoices(strings.NewReader(""))
	if err != nil || len(invs) != 0 {
		t.Fatalf("empty input: %v %v", invs, err)
	}
}` },
      expectedOutputDescription: 'All tests pass: round trip, rejected inputs (unknown field, wrong decimals, numeric total, truncated stream, negative amount) and the empty stream.',
    },
  ],
  summary: [
    'json.Decoder reads successive JSON values from an io.Reader; io.EOF marks a clean end, unexpected EOF a truncated value.',
    'json.Encoder writes each value plus a newline; SetIndent and SetEscapeHTML control the format.',
    'DisallowUnknownFields makes typos fail; UseNumber keeps numbers exact.',
    'json.RawMessage defers decoding, ideal for envelopes with a type discriminator.',
    'MarshalJSON on the value receiver, UnmarshalJSON on the pointer receiver; avoid recursion with a method-less local type.',
  ],
  furtherReading: [
    { title: 'Package encoding/json: Decoder', url: 'https://pkg.go.dev/encoding/json#Decoder', kind: 'package' },
    { title: 'Package encoding/json: Marshaler', url: 'https://pkg.go.dev/encoding/json#Marshaler', kind: 'package' },
    { title: 'The Go Blog: JSON and Go', url: 'https://go.dev/blog/json', kind: 'blog' },
  ],
  thinking: {
    model: md(
      'Treat JSON at a boundary as untrusted bytes arriving over time: a Decoder pulls one value at a time from the stream, and its strictness settings decide whether surprises fail loudly or slip through. When a type knows its wire form better than reflection does, let the type speak for itself.',
    ),
    questions: [
      'Is the input one value or a stream of values?',
      'Should unknown members be an error here (config, strict API) or ignored (tolerant client)?',
      'Can numbers exceed `float64` precision or need exact decimals?',
      'Do I know the payload type before reading, or does a field inside the message tell me?',
      'Does this type have a wire form different from its Go form (enum, money, time format)?',
    ],
    approach: [
      'Wrap the reader in `json.NewDecoder` (behind `http.MaxBytesReader` or `io.LimitReader` for request bodies) instead of reading it all first.',
      'Set strictness once: `DisallowUnknownFields` for formats you own, `UseNumber` when exactness matters.',
      'For envelopes, decode the discriminator plus a `json.RawMessage`, switch on the type, then decode the raw part into the right struct.',
      'For custom forms, put MarshalJSON on the value receiver and UnmarshalJSON on the pointer, and use a local method-less type to avoid recursion.',
      'For streams, loop on Decode until `io.EOF`; treat any other error, including `io.ErrUnexpectedEOF`, as truncated or bad input.',
    ],
    rulesOfThumb: [
      'Strict for inputs you own; tolerant for inputs from systems that evolve without you.',
      'For a single request body, if trailing data must be rejected, check that a second Decode returns `io.EOF`.',
      'A custom marshaler is a public contract: round-trip test it, including the zero value and `null`.',
    ],
    misconceptions: [
      {
        myth: '`json.NewDecoder(r).Decode(&v)` rejects trailing garbage the way Unmarshal does.',
        reality: 'Decode reads one value and stops; whatever follows stays in the stream unless you check for it.',
      },
    ],
    models: ['boundaries-and-contracts', 'think-like-an-attacker'],
  },
}
