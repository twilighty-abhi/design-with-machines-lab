import type { Lesson } from '../../../types/content.ts'
import { fence, go, md } from './md-l5a.ts'

export const lesson: Lesson = {
  id: 'l5-request-json',
  moduleId: 'l5-m05-requests',
  title: 'Decoding JSON bodies safely',
  minutes: 14,
  glossary: ['json-marshal', 'json-v2', 'io-eof', 'errors-as', 'struct-tag'],
  objectives: [
    'Bound request bodies with http.MaxBytesReader and detect *http.MaxBytesError',
    'Reject unknown fields and trailing data after the JSON object',
    'Map decode errors (syntax, wrong type, empty body, too large) to clear 400/413 responses',
    'Wrap it all in one reusable decodeJSON helper',
  ],
  skills: ['backend'],
  intro: md(
    "`json.NewDecoder(r.Body).Decode(&v)` is one line, and in production it has four problems. It reads a body of **any size** (a 5 GB POST will happily be streamed into your decoder). It **ignores unknown fields**, so a client's typo (`\"emial\"`) silently does nothing. It stops after the first JSON value, so `{\"a\":1}garbage` is accepted. And its errors are written for Go programmers, not API clients.",
    "This lesson builds a `decodeJSON` helper that fixes all four. Write it once, use it in every handler, and every endpoint behaves the same way.",
  ),
  analogy: md(
    "A mailroom that accepts parcels. Without rules it signs for a shipping container (no size limit), files letters addressed to departments that don't exist (unknown fields) without telling anyone, and doesn't notice a second envelope taped to the first (trailing data). A good mailroom has a size limit at the door, rejects unknown recipients, opens exactly one envelope, and tells the sender precisely what was wrong.",
  ),
  visual: {
    spec: {
      kind: 'http',
      props: {
        routes: ['POST /users', 'GET /users/{id}'],
        middleware: ['logging', 'recover'],
        withDB: true,
      },
    },
    caption: md(
      "Send `POST /users` with a JSON body and follow it to the handler, where the body is decoded. Everything before that point (routing, middleware) only looked at the method, path and headers; the body is read only when the handler decides to, which is exactly where the size limit must be applied.",
    ),
  },
  internals: md(
    "### http.MaxBytesReader",
    "`http.MaxBytesReader(w, r.Body, n)` returns a reader that fails after `n` bytes with an error of type `*http.MaxBytesError` (Go 1.19+, its `Limit` field holds `n`). Unlike `io.LimitReader`, it also tells the server to close the connection after the response, so the client can't keep streaming. Map it to **413 Content Too Large** (`http.StatusRequestEntityTooLarge`).",
    "### Decoder options",
    "`dec.DisallowUnknownFields()` makes `Decode` fail on JSON keys that don't match a struct field. Note that `encoding/json` matches keys to fields **case-insensitively** (`\"NAME\"` fills `Name`). After decoding one value, call `Decode` again: it must return `io.EOF`, otherwise there's trailing data.",
    "### Error types worth distinguishing",
    "- `io.EOF`: the body was empty.\n- `io.ErrUnexpectedEOF`: the JSON was cut off.\n- `*json.SyntaxError`: malformed JSON; `Offset` is the byte position.\n- `*json.UnmarshalTypeError`: a value of the wrong type; `Field` names the field path.\n- Unknown field: there is no exported type in `encoding/json` v1; the error text begins with `json: unknown field`.\n- `*http.MaxBytesError`: the limit was hit.",
    "### Go 1.27 note",
    "In Go 1.27, `encoding/json` is implemented on top of the new `encoding/json/v2` engine. Behavior is preserved, but the release notes warn that **the exact text of error messages may differ**. That's another reason to build your client-facing messages from error *types* rather than forwarding `err.Error()`. (The unknown-field prefix check is the one place v1 forces you to match on text; keep it in one helper.)",
    "### Content-Type",
    "Checking `Content-Type: application/json` (and answering **415 Unsupported Media Type** otherwise) stops HTML forms on other sites from posting JSON-looking bodies with `text/plain`, a classic CSRF trick. Use `mime.ParseMediaType` so `application/json; charset=utf-8` is accepted.",
  ),
  deepDive: md(
    "### Why not io.ReadAll then json.Unmarshal?",
    "Reading everything into memory first is fine for small bodies **if** you've applied `MaxBytesReader`. `Unmarshal` also rejects trailing data by itself. The decoder streams and lets you set `DisallowUnknownFields`; either is acceptable as long as the body is bounded.",
    "### encoding/json/v2",
    "Go 1.27 ships `encoding/json/v2`, whose defaults are stricter: it rejects invalid UTF-8 and duplicate object keys. `encoding/json` (v1) is still fully supported and is what this course uses for request bodies. Moving to v2 is a separate decision; see the release notes.",
    "### Pointers for optional fields",
    fence(`type UpdateUser struct {
	Name  *string ´json:"name"´  // nil: not sent; "" : sent empty
	Admin *bool   ´json:"admin"´
}`.replace(/´/g, '`')),
  ),
  example: {
    runnable: true,
    code: go`
package main

import (
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
)

type requestError struct {
	status int
	msg    string
}

func (e *requestError) Error() string { return e.msg }

func decodeJSON(w http.ResponseWriter, r *http.Request, dst any) error {
	r.Body = http.MaxBytesReader(w, r.Body, 1<<10) // 1 KiB for the demo
	dec := json.NewDecoder(r.Body)
	dec.DisallowUnknownFields()

	err := dec.Decode(dst)
	var syntaxErr *json.SyntaxError
	var typeErr *json.UnmarshalTypeError
	var maxErr *http.MaxBytesError
	switch {
	case err == nil:
	case errors.Is(err, io.EOF):
		return &requestError{400, "body must not be empty"}
	case errors.Is(err, io.ErrUnexpectedEOF):
		return &requestError{400, "body contains incomplete JSON"}
	case errors.As(err, &syntaxErr):
		return &requestError{400, fmt.Sprintf("malformed JSON at byte %d", syntaxErr.Offset)}
	case errors.As(err, &typeErr):
		return &requestError{400, fmt.Sprintf("field %q has the wrong type", typeErr.Field)}
	case strings.HasPrefix(err.Error(), "json: unknown field "):
		return &requestError{400, "unknown field " + strings.TrimPrefix(err.Error(), "json: unknown field ")}
	case errors.As(err, &maxErr):
		return &requestError{413, fmt.Sprintf("body must be at most %d bytes", maxErr.Limit)}
	default:
		return err
	}
	if err := dec.Decode(&struct{}{}); !errors.Is(err, io.EOF) {
		return &requestError{400, "body must contain a single JSON object"}
	}
	return nil
}

type CreateUser struct {
	Name string ´json:"name"´
	Age  int    ´json:"age"´
}

func createUser(w http.ResponseWriter, r *http.Request) {
	var in CreateUser
	if err := decodeJSON(w, r, &in); err != nil {
		var re *requestError
		if errors.As(err, &re) {
			http.Error(w, re.msg, re.status)
		} else {
			http.Error(w, "internal error", http.StatusInternalServerError)
		}
		return
	}
	fmt.Fprintf(w, "created %s (%d)", in.Name, in.Age)
}

func main() {
	for _, body := range []string{
		´{"name":"Ada","age":36}´,
		´´,
		´{"name":"Ada",}´,
		´{"name":"Ada","age":"old"}´,
		´{"name":"Ada","emial":"a@x"}´,
		´{"name":"Ada"}{"name":"Bob"}´,
		´{"name":"´ + strings.Repeat("a", 2000) + ´"}´,
	} {
		rec := httptest.NewRecorder()
		createUser(rec, httptest.NewRequest("POST", "/users", strings.NewReader(body)))
		fmt.Print(rec.Code, " ", strings.TrimSpace(rec.Body.String()), "\n")
	}
}
`,
    expectedOutput: `200 created Ada (36)
400 body must not be empty
400 malformed JSON at byte 15
400 field "age" has the wrong type
400 unknown field "emial"
400 body must contain a single JSON object
413 body must be at most 1024 bytes`,
  },
  walkthrough: [
    { lines: [13, 18], text: "A small error type that carries the HTTP status and a client-safe message, so the helper can tell the handler *how* to respond." },
    { lines: [20, 23], text: "Bound the body first. Replacing `r.Body` means any later reader is bounded too. Then reject unknown fields." },
    { lines: [25, 45], text: "Decode once and classify the error by **type**: empty body, truncated JSON, syntax error with its byte offset, wrong field type, unknown field, or body too large (413). Anything else is unexpected and passed up unchanged." },
    { lines: [46, 49], text: "A second `Decode` must hit `io.EOF`. If it finds anything else, the client sent more than one value, or garbage after the object." },
    { lines: [57, 69], text: "Handlers stay short: decode, and on a `requestError` answer with its status and message; on anything else answer 500 without leaking details." },
    { lines: [71, 84], text: "Seven bodies, seven outcomes. The last one is 2 KB against a 1 KiB limit, so `MaxBytesReader` stops the read and the client gets 413." },
  ],
  mistakes: [
    {
      title: 'No size limit on the body',
      wrong: go`
var in CreateUser
json.NewDecoder(r.Body).Decode(&in)`,
      right: go`
r.Body = http.MaxBytesReader(w, r.Body, 1<<20) // 1 MiB
dec := json.NewDecoder(r.Body)
dec.DisallowUnknownFields()
if err := dec.Decode(&in); err != nil { /* 400 or 413 */ }`,
      explanation: "`MaxHeaderBytes` and server timeouts don't bound the body. Without `MaxBytesReader` a single client can make the decoder allocate until the process is OOM-killed. This snippet also ignores the decode error, so a bad body proceeds with zero values.",
    },
    {
      title: 'Forwarding err.Error() to the client',
      wrong: go`
if err := dec.Decode(&in); err != nil {
	http.Error(w, err.Error(), http.StatusBadRequest)
	return
}`,
      right: go`
if err := decodeJSON(w, r, &in); err != nil {
	// client-safe message chosen by error type
}`,
      explanation: "Raw errors mention Go types (`Go struct field CreateUser.age of type int`), leak internals, and in Go 1.27 their exact text may differ from earlier releases. Classify by type and write your own messages.",
    },
    {
      title: 'Forgetting to return after the error response',
      wrong: go`
if err := decodeJSON(w, r, &in); err != nil {
	http.Error(w, err.Error(), http.StatusBadRequest)
}
svc.Create(r.Context(), in) // runs anyway, with a zero-value input`,
      right: go`
if err := decodeJSON(w, r, &in); err != nil {
	http.Error(w, err.Error(), http.StatusBadRequest)
	return
}
svc.Create(r.Context(), in)`,
      explanation: "`http.Error` writes a response; it doesn't stop the handler. Without `return` the handler goes on to create a record from garbage, and any later write logs `http: superfluous response.WriteHeader call`.",
    },
  ],
  bestPractices: [
    "Write one `decodeJSON` helper and use it in every handler.",
    "Always wrap the body with `http.MaxBytesReader`, sized per endpoint (small for JSON, larger for uploads).",
    "Call `DisallowUnknownFields` for request bodies, and check for trailing data with a second `Decode`.",
    "Map errors by type to 400 or 413 with client-safe messages; return 500 for anything unexpected.",
    "Require `Content-Type: application/json` on JSON endpoints (415 otherwise).",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'What does `http.MaxBytesReader` do that `io.LimitReader` doesn\'t?',
      options: [
        'It decompresses gzip bodies',
        'It returns a *http.MaxBytesError when the limit is exceeded and makes the server close the connection',
        'It limits headers as well as the body',
        'Nothing; they are aliases',
      ],
      answer: 1,
      explanation: "`io.LimitReader` silently returns EOF at the limit, so a truncated body might even decode. `MaxBytesReader` reports an error you can map to 413 and tells the server not to keep reading from that client.",
    },
    {
      kind: 'predict',
      prompt: 'What does this print?',
      code: go`
package main

import (
	"encoding/json"
	"fmt"
	"strings"
)

type In struct {
	Name string ´json:"name"´
}

func main() {
	dec := json.NewDecoder(strings.NewReader(´{"NAME":"ada"} {"name":"bob"}´))
	var a, b In
	fmt.Println(dec.Decode(&a), a.Name)
	fmt.Println(dec.Decode(&b), b.Name)
	fmt.Println(dec.More())
}
`,
      answer: `<nil> ada
<nil> bob
false`,
      explanation: "Keys match fields case-insensitively, so `NAME` fills `Name`. A Decoder reads a stream of values, so the second object decodes too, which is why a request decoder must check that the second `Decode` returns `io.EOF`.",
    },
    {
      kind: 'findbug',
      prompt: 'Which line lets a client exhaust the server\'s memory?',
      code: go`
func upload(w http.ResponseWriter, r *http.Request) {
	if r.Header.Get("Content-Type") != "application/json" {
		http.Error(w, "need JSON", http.StatusUnsupportedMediaType)
		return
	}
	data, err := io.ReadAll(r.Body)
	if err != nil {
		http.Error(w, "read failed", http.StatusBadRequest)
		return
	}
	var in Doc
	if err := json.Unmarshal(data, &in); err != nil {
		http.Error(w, "bad JSON", http.StatusBadRequest)
		return
	}
	save(in)
}`,
      bugLines: [6],
      explanation: "`io.ReadAll` on an unbounded body reads as much as the client sends. Wrap it first: `io.ReadAll(http.MaxBytesReader(w, r.Body, 1<<20))`, and answer 413 on `*http.MaxBytesError`.",
    },
  ],
  exercises: [
    {
      id: 'l5-request-json-ex1',
      title: 'Write the decodeJSON helper',
      kind: 'challenge',
      difficulty: 'hard',
      prompt: md(
        "Implement `decodeJSON(w http.ResponseWriter, r *http.Request, dst any, maxBytes int64) (status int, err error)`. On success return `(0, nil)`. Otherwise return the HTTP status to send and a non-nil error:",
        "- **415** if the `Content-Type` media type isn't `application/json` (parameters like `; charset=utf-8` are fine; use `mime.ParseMediaType`).\n- **413** if the body is larger than `maxBytes`.\n- **400** for an empty body, malformed or truncated JSON, wrong field types, unknown fields, or more than one JSON value.",
      ),
      starter: go`
package main

import (
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
)

func decodeJSON(w http.ResponseWriter, r *http.Request, dst any, maxBytes int64) (int, error) {
	// TODO
	return 0, errors.New("not implemented")
}

type Signup struct {
	Email string ´json:"email"´
	Age   int    ´json:"age"´
}

func main() {
	req := httptest.NewRequest("POST", "/signup", strings.NewReader(´{"email":"a@b.c","age":30}´))
	req.Header.Set("Content-Type", "application/json")
	var s Signup
	status, err := decodeJSON(httptest.NewRecorder(), req, &s, 1024)
	fmt.Println(status, err, s)
}
`,
      solution: go`
package main

import (
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"mime"
	"net/http"
	"net/http/httptest"
	"strings"
)

func decodeJSON(w http.ResponseWriter, r *http.Request, dst any, maxBytes int64) (int, error) {
	mt, _, err := mime.ParseMediaType(r.Header.Get("Content-Type"))
	if err != nil || mt != "application/json" {
		return http.StatusUnsupportedMediaType, errors.New("Content-Type must be application/json")
	}
	r.Body = http.MaxBytesReader(w, r.Body, maxBytes)
	dec := json.NewDecoder(r.Body)
	dec.DisallowUnknownFields()
	if err := dec.Decode(dst); err != nil {
		var maxErr *http.MaxBytesError
		if errors.As(err, &maxErr) {
			return http.StatusRequestEntityTooLarge, fmt.Errorf("body must be at most %d bytes", maxErr.Limit)
		}
		return http.StatusBadRequest, fmt.Errorf("invalid JSON body: %w", err)
	}
	if err := dec.Decode(&struct{}{}); !errors.Is(err, io.EOF) {
		return http.StatusBadRequest, errors.New("body must contain a single JSON object")
	}
	return 0, nil
}

type Signup struct {
	Email string ´json:"email"´
	Age   int    ´json:"age"´
}

func main() {
	req := httptest.NewRequest("POST", "/signup", strings.NewReader(´{"email":"a@b.c","age":30}´))
	req.Header.Set("Content-Type", "application/json")
	var s Signup
	status, err := decodeJSON(httptest.NewRecorder(), req, &s, 1024)
	fmt.Println(status, err, s)
}
`,
      hints: [
        "Check the media type first: `mt, _, err := mime.ParseMediaType(r.Header.Get(\"Content-Type\"))`.",
        "Wrap the body with `http.MaxBytesReader(w, r.Body, maxBytes)` and call `DisallowUnknownFields` before decoding. On error, `errors.As(err, &maxErr)` with `var maxErr *http.MaxBytesError` decides between 413 and 400.",
        "After a successful decode, `dec.Decode(&struct{}{})` must return `io.EOF`; anything else means extra data.",
      ],
      check: {
        type: 'test',
        testCode: go`
package main

import (
	"net/http/httptest"
	"strings"
	"testing"
)

func run(ct, body string, max int64) (int, error, Signup) {
	req := httptest.NewRequest("POST", "/signup", strings.NewReader(body))
	if ct != "" {
		req.Header.Set("Content-Type", ct)
	}
	var s Signup
	status, err := decodeJSON(httptest.NewRecorder(), req, &s, max)
	return status, err, s
}

func TestOK(t *testing.T) {
	status, err, s := run("application/json; charset=utf-8", ´{"email":"a@b.c","age":30}´, 1024)
	if status != 0 || err != nil || s.Email != "a@b.c" || s.Age != 30 {
		t.Fatalf("got (%d, %v, %+v), want (0, nil, {a@b.c 30})", status, err, s)
	}
}

func TestErrors(t *testing.T) {
	cases := []struct {
		name, ct, body string
		max            int64
		want           int
	}{
		{"wrong content type", "text/plain", ´{"email":"x"}´, 1024, 415},
		{"missing content type", "", ´{"email":"x"}´, 1024, 415},
		{"too large", "application/json", ´{"email":"´ + strings.Repeat("x", 200) + ´"}´, 64, 413},
		{"empty", "application/json", "", 1024, 400},
		{"malformed", "application/json", ´{"email":}´, 1024, 400},
		{"truncated", "application/json", ´{"email":"x"´, 1024, 400},
		{"wrong type", "application/json", ´{"age":"thirty"}´, 1024, 400},
		{"unknown field", "application/json", ´{"emial":"x"}´, 1024, 400},
		{"two objects", "application/json", ´{"age":1}{"age":2}´, 1024, 400},
		{"trailing garbage", "application/json", ´{"age":1} nope´, 1024, 400},
	}
	for _, c := range cases {
		status, err, _ := run(c.ct, c.body, c.max)
		if status != c.want || err == nil {
			t.Errorf("%s: got (%d, %v), want status %d and an error", c.name, status, err, c.want)
		}
	}
}
`,
      },
      expectedOutputDescription: 'Valid JSON decodes; wrong content type gives 415, oversized bodies 413, and every malformed body 400.',
    },
  ],
  summary: [
    'Always bound bodies with http.MaxBytesReader; map *http.MaxBytesError to 413.',
    'DisallowUnknownFields catches client typos; a second Decode must return io.EOF.',
    'Classify decode errors by type (EOF, ErrUnexpectedEOF, SyntaxError, UnmarshalTypeError) and write client-safe messages.',
    'In Go 1.27 encoding/json runs on the v2 engine; error text may differ, so don\'t forward err.Error() to clients.',
    'Put it all in one decodeJSON helper and return right after writing an error response.',
  ],
  furtherReading: [
    { title: 'net/http: MaxBytesReader', url: 'https://pkg.go.dev/net/http#MaxBytesReader', kind: 'package' },
    { title: 'encoding/json: Decoder', url: 'https://pkg.go.dev/encoding/json#Decoder', kind: 'package' },
    { title: 'Go 1.27 release notes', url: 'https://go.dev/doc/go1.27', kind: 'official' },
    { title: 'JSON and Go (Go blog)', url: 'https://go.dev/blog/json', kind: 'blog' },
  ],
  thinking: {
    model:
      'Decoding a body means letting a stranger choose how much you read and what shape it has. A safe decoder fixes both up front: a byte limit before reading, and a strict shape (no unknown fields, nothing after the object) while reading.',
    questions: [
      'What is the largest legitimate body for this endpoint?',
      'Should a field the server does not know be an error or ignored?',
      'Which decode failures are the client\'s fault, and what message helps them fix it?',
      'Am I leaking internal details by forwarding the decoder\'s error text?',
    ],
    approach: [
      'Wrap the body in MaxBytesReader with a limit sized for the endpoint.',
      'Decode into a struct with DisallowUnknownFields, then confirm a second Decode returns io.EOF.',
      'Classify the error by type into empty body, syntax, wrong type, too large, unknown field, and map each to a status and a short safe message.',
      'Return immediately after writing the error response.',
      'Put all of it in one helper and use it in every handler, so the rules cannot drift.',
    ],
    rulesOfThumb: [
      'No limit means a single client can make you allocate as much memory as it likes.',
      'Strict decoding is right for your own clients; for public APIs that must accept newer clients\' extra fields, decide deliberately and document it.',
      'Check error types with errors.As and errors.Is, never by matching error strings.',
    ],
    misconceptions: [
      {
        myth: 'json.Decoder.Decode reads the whole body and checks it is one JSON value.',
        reality: 'It reads one value and stops; trailing data is ignored unless you check for io.EOF yourself.',
      },
    ],
    models: ['think-like-an-attacker', 'errors-are-values', 'boundaries-and-contracts'],
  },
}
