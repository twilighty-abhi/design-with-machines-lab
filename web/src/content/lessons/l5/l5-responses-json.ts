import type { Lesson } from '../../../types/content.ts'
import { fence, go, md } from './md-l5a.ts'

export const lesson: Lesson = {
  id: 'l5-responses-json',
  moduleId: 'l5-m06-responses',
  title: 'JSON responses and errors',
  minutes: 14,
  glossary: ['json-marshal', 'sd-problem-details', 'net-http'],
  objectives: [
    'Explain the ResponseWriter order: headers, then WriteHeader, then body',
    'Write a writeJSON helper that encodes before writing, so encoding failures become clean 500s',
    'Define one JSON error envelope and use it for every error response',
    'Avoid "superfluous WriteHeader" bugs and missing Content-Type headers',
  ],
  skills: ['backend'],
  intro: md(
    "Writing a response is three steps in a fixed order: set headers on `w.Header()`, call `w.WriteHeader(status)`, then write the body with `w.Write`. The first `Write` calls `WriteHeader(200)` for you if you haven't. Once the header is written, it's on its way to the client and **can't be changed**: not the status, not the headers.",
    "That rule shapes the helpers every Go API ends up with: a `writeJSON` that marshals **before** touching the ResponseWriter (so a marshaling failure can still become a 500), and a `writeError` that produces the same JSON error shape everywhere.",
  ),
  analogy: md(
    "A response is a printed letter in an envelope. The envelope (status line and headers) is sealed and handed to the courier the moment you start writing the letter. If you realize halfway through that you used the wrong address, it's too late; you should have checked before sealing. Marshaling to a buffer first is drafting the letter before addressing the envelope.",
  ),
  visual: {
    spec: {
      kind: 'http',
      props: {
        routes: ['GET /users/{id}', 'POST /users'],
        middleware: ['logging'],
        withDB: true,
      },
    },
    caption: md(
      "Follow the response on its way back: the handler sets `Content-Type`, writes the status and then the JSON body. Request an id that doesn't exist to see the error path: the status code says what happened, the JSON body explains it.",
    ),
  },
  internals: md(
    "### The ResponseWriter contract (net/http docs)",
    "- Changing the header map after `WriteHeader` (or after the first `Write`) has no effect, except for declared trailers.\n- If `WriteHeader` isn't called explicitly, the first `Write` triggers `WriteHeader(http.StatusOK)`.\n- If no `Content-Type` is set, `Write` sniffs the first 512 bytes with `http.DetectContentType`; JSON typically comes out as `text/plain; charset=utf-8`. Set it yourself.\n- Calling `WriteHeader` a second time does nothing except log `http: superfluous response.WriteHeader call` with the caller's file and line.\n- A 1xx status (other than 101) may be written before the final status; an informational header doesn't count as the final one.",
    "### Encode before you write",
    "Encoding can fail: an unsupported value such as a channel or a `NaN` float, or a `MarshalJSON` method returning an error. The common pattern `w.WriteHeader(status)` followed by `json.NewEncoder(w).Encode(v)` commits the status before encoding even starts; when encoding then fails, the client gets that status with an empty body (`Encoder.Encode` buffers one whole value internally and writes nothing on error), and an ignored error means no one notices. `json.Marshal` into a byte slice first, and only then write the headers, status and body, so a failure can still become a clean 500. The cost is one buffer per response, fine for typical API payloads.",
    "### http.Error",
    "`http.Error(w, msg, code)` deletes `Content-Length`, sets `Content-Type: text/plain; charset=utf-8` and `X-Content-Type-Options: nosniff`, writes the status and `msg` plus a newline. It's fine for plain-text services; a JSON API wants the same idea with a JSON body.",
    "### One error envelope",
    "Pick a shape and never deviate. Two common choices: RFC 9457 problem details (`application/problem+json`, lesson `l5-rest-conventions`), or a small envelope such as:",
    fence(`{"error": {"code": "not_found", "message": "user 42 does not exist"}}`, 'json'),
    "A stable machine-readable `code` lets clients branch without parsing English. Never put internal error text (SQL errors, stack traces) in the message for 5xx responses; log it server-side with a request ID instead.",
  ),
  example: {
    runnable: true,
    code: go`
package main

import (
	"encoding/json"
	"fmt"
	"log"
	"math"
	"net/http"
	"net/http/httptest"
)

func writeJSON(w http.ResponseWriter, status int, v any) {
	body, err := json.Marshal(v)
	if err != nil {
		log.Printf("writeJSON: %v", err) // log the real cause server-side
		writeError(w, http.StatusInternalServerError, "internal", "internal server error")
		return
	}
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	w.Write(append(body, '\n'))
}

type errorBody struct {
	Error struct {
		Code    string ´json:"code"´
		Message string ´json:"message"´
	} ´json:"error"´
}

func writeError(w http.ResponseWriter, status int, code, msg string) {
	var e errorBody
	e.Error.Code, e.Error.Message = code, msg
	body, _ := json.Marshal(e) // two strings: cannot fail
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	w.Write(append(body, '\n'))
}

type User struct {
	ID    int     ´json:"id"´
	Name  string  ´json:"name"´
	Score float64 ´json:"score"´
}

func main() {
	log.SetFlags(0)
	users := map[string]User{"1": {1, "Ada", 9.5}, "2": {2, "Bob", math.NaN()}}

	mux := http.NewServeMux()
	mux.HandleFunc("GET /users/{id}", func(w http.ResponseWriter, r *http.Request) {
		u, ok := users[r.PathValue("id")]
		if !ok {
			writeError(w, http.StatusNotFound, "not_found", "user "+r.PathValue("id")+" does not exist")
			return
		}
		writeJSON(w, http.StatusOK, u)
	})

	for _, id := range []string{"1", "9", "2"} {
		rec := httptest.NewRecorder()
		mux.ServeHTTP(rec, httptest.NewRequest("GET", "/users/"+id, nil))
		fmt.Print(rec.Code, " ", rec.Header().Get("Content-Type"), " ", rec.Body.String())
	}
}
`,
    expectedOutput: `200 application/json {"id":1,"name":"Ada","score":9.5}
404 application/json {"error":{"code":"not_found","message":"user 9 does not exist"}}
500 application/json {"error":{"code":"internal","message":"internal server error"}}`,
  },
  walkthrough: [
    { lines: [12, 22], text: "`writeJSON` marshals first. Only when that succeeds does it set `Content-Type`, write the status and the body, in that order. A marshaling failure is logged and turned into a proper 500." },
    { lines: [24, 38], text: "`writeError` builds the one error envelope used everywhere: a stable `code` for programs, a `message` for humans." },
    { lines: [40, 44], text: "`Score` is a `float64`. JSON has no representation for NaN or infinity, so `json.Marshal` returns an error for them." },
    { lines: [46, 58], text: "User 2 has a NaN score, a stand-in for any value that can't be encoded. The handler uses the helpers for both outcomes and `return`s after the error." },
    { lines: [60, 64], text: "200 with the user; 404 with the envelope; and for user 2 a clean 500. Had the handler written the 200 and then called `json.NewEncoder(w).Encode(u)`, the client would instead have received a 200 with an empty body. The real cause goes to the log (stderr), not to the client." },
  ],
  mistakes: [
    {
      title: 'Setting headers after WriteHeader or Write',
      wrong: go`
w.WriteHeader(http.StatusOK)
w.Header().Set("Content-Type", "application/json") // ignored
w.Write(body)`,
      right: go`
w.Header().Set("Content-Type", "application/json")
w.WriteHeader(http.StatusOK)
w.Write(body)`,
      explanation: "The header map is sent with the status line. Later changes are silently ignored, and the client sniffs the type itself (JSON often arrives as `text/plain`).",
    },
    {
      title: 'Writing twice: the superfluous WriteHeader',
      wrong: go`
if err != nil {
	writeError(w, http.StatusBadRequest, "bad_request", "invalid id")
}
writeJSON(w, http.StatusOK, user) // still runs`,
      right: go`
if err != nil {
	writeError(w, http.StatusBadRequest, "bad_request", "invalid id")
	return
}
writeJSON(w, http.StatusOK, user)`,
      explanation: "The second `WriteHeader(200)` is ignored and logged as `http: superfluous response.WriteHeader call from main.writeJSON (main.go:20)`; the client gets a 400 followed by two JSON documents glued together. Every error branch ends with `return`.",
    },
    {
      title: 'Streaming JSON straight into the response',
      wrong: go`
w.Header().Set("Content-Type", "application/json")
w.WriteHeader(http.StatusOK)
json.NewEncoder(w).Encode(v) // error ignored; the 200 is already sent`,
      right: go`
writeJSON(w, http.StatusOK, v) // marshal first, then write`,
      explanation: "The status is committed before encoding runs. If encoding fails, the client gets a 200 with an empty body, and the ignored error hides it. Marshal into memory first for normal API responses. Streaming is right only for very large or long-lived responses (next lesson), where you accept that an error mid-stream can only end the connection.",
    },
    {
      title: 'Leaking internal errors',
      wrong: go`
writeError(w, 500, "internal", err.Error()) // "pq: relation \"users\" does not exist"`,
      right: go`
log.Printf("get user %d: %v", id, err)
writeError(w, 500, "internal", "internal server error")`,
      explanation: "Database and library errors reveal table names, hostnames and versions to attackers. Log details with a request ID; return a generic message for 5xx.",
    },
  ],
  bestPractices: [
    "Order is headers, then `WriteHeader`, then body. Set `Content-Type` explicitly for every response.",
    "Marshal before writing (`json.Marshal`) so encoding errors can still produce a 500.",
    "Use one error envelope (or RFC 9457) for every error, with a stable machine-readable code.",
    "End every error branch with `return`; watch logs for \"superfluous response.WriteHeader call\".",
    "Keep 5xx messages generic and log the real cause with a request ID.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'What does this print?',
      code: go`
package main

import (
	"fmt"
	"net/http/httptest"
)

func main() {
	rec := httptest.NewRecorder()
	rec.Header().Set("X-A", "1")
	rec.Write([]byte(´{"ok":true}´))
	rec.Header().Set("X-B", "2")
	rec.WriteHeader(500)
	res := rec.Result()
	fmt.Println(res.StatusCode, res.Header.Get("X-A"), res.Header.Get("X-B") == "")
	fmt.Println(res.Header.Get("Content-Type"))
}
`,
      answer: `200 1 true
text/plain; charset=utf-8`,
      explanation: "The first `Write` implicitly sends 200 with the headers set so far (`X-A`). The later header and the `WriteHeader(500)` have no effect. Without an explicit `Content-Type`, the body was sniffed; JSON text is detected as `text/plain`. (`Result()` returns the response as the client would see it.)",
    },
    {
      kind: 'mcq',
      prompt: 'Why marshal to a byte slice before calling `WriteHeader`, instead of `w.WriteHeader(status)` followed by `json.NewEncoder(w).Encode(v)`?',
      options: [
        'json.Marshal is always faster',
        'Encoder doesn\'t support structs',
        'If encoding fails, nothing has been written yet, so you can still send a 500',
        'Encoder adds a BOM to the output',
      ],
      answer: 2,
      explanation: "Once bytes go to the ResponseWriter, the status is fixed. Encoding to memory first keeps the option to respond with an error. (Encoder does append a newline, but that's harmless.)",
    },
    {
      kind: 'findbug',
      prompt: 'Clients sometimes receive a 404 body followed by user JSON. Click the line to fix.',
      code: go`
func getUser(w http.ResponseWriter, r *http.Request) {
	u, err := store.Get(r.Context(), r.PathValue("id"))
	if errors.Is(err, ErrNotFound) {
		writeError(w, http.StatusNotFound, "not_found", "no such user")
	}
	if err != nil {
		writeError(w, http.StatusInternalServerError, "internal", "internal server error")
		return
	}
	writeJSON(w, http.StatusOK, u)
}`,
      bugLines: [4, 5],
      explanation: "There's no `return` after the 404, so execution continues: `err` is still non-nil, and a 500 envelope is appended (its `WriteHeader` is superfluous). Add `return` after the first `writeError`.",
    },
  ],
  exercises: [
    {
      id: 'l5-responses-json-ex1',
      title: 'writeJSON and writeError helpers',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "Implement the two helpers:",
        "- `writeJSON(w, status, v)`: marshal `v` with `json.Marshal`. On success set `Content-Type: application/json`, write `status`, then the JSON. On a marshal error, respond with `writeError(w, 500, \"internal\", \"internal server error\")` instead, and write **nothing else**.\n- `writeError(w, status, code, msg)`: respond with `status`, `Content-Type: application/json`, and the body `{\"error\":{\"code\":<code>,\"message\":<msg>}}`.",
      ),
      starter: go`
package main

import (
	"fmt"
	"net/http"
	"net/http/httptest"
)

func writeJSON(w http.ResponseWriter, status int, v any) {
	// TODO
}

func writeError(w http.ResponseWriter, status int, code, msg string) {
	// TODO
}

func main() {
	rec := httptest.NewRecorder()
	writeJSON(rec, http.StatusCreated, map[string]int{"id": 7})
	fmt.Println(rec.Code, rec.Header().Get("Content-Type"), rec.Body.String())
}
`,
      solution: go`
package main

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
)

func writeJSON(w http.ResponseWriter, status int, v any) {
	body, err := json.Marshal(v)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "internal", "internal server error")
		return
	}
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	w.Write(body)
}

type apiError struct {
	Code    string ´json:"code"´
	Message string ´json:"message"´
}

func writeError(w http.ResponseWriter, status int, code, msg string) {
	body, _ := json.Marshal(map[string]apiError{"error": {Code: code, Message: msg}})
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	w.Write(body)
}

func main() {
	rec := httptest.NewRecorder()
	writeJSON(rec, http.StatusCreated, map[string]int{"id": 7})
	fmt.Println(rec.Code, rec.Header().Get("Content-Type"), rec.Body.String())
}
`,
      hints: [
        "Marshal first: `body, err := json.Marshal(v)`; if it fails, call `writeError` and `return`.",
        "Order matters: `w.Header().Set(...)`, then `w.WriteHeader(status)`, then `w.Write(body)`.",
        "For the envelope, a `map[string]apiError{\"error\": {...}}` or a nested struct both produce `{\"error\":{...}}`.",
      ],
      check: {
        type: 'test',
        testCode: go`
package main

import (
	"encoding/json"
	"net/http/httptest"
	"testing"
)

func TestWriteJSON(t *testing.T) {
	rec := httptest.NewRecorder()
	writeJSON(rec, 201, map[string]int{"id": 7})
	if rec.Code != 201 || rec.Header().Get("Content-Type") != "application/json" {
		t.Fatalf("got %d %q, want 201 application/json", rec.Code, rec.Header().Get("Content-Type"))
	}
	var got map[string]int
	if err := json.Unmarshal(rec.Body.Bytes(), &got); err != nil || got["id"] != 7 {
		t.Fatalf("body %q is not {\"id\":7}", rec.Body.String())
	}
}

func TestWriteError(t *testing.T) {
	rec := httptest.NewRecorder()
	writeError(rec, 404, "not_found", "no such thing")
	var got struct {
		Error struct{ Code, Message string }
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &got); err != nil {
		t.Fatalf("body %q is not JSON: %v", rec.Body.String(), err)
	}
	if rec.Code != 404 || got.Error.Code != "not_found" || got.Error.Message != "no such thing" {
		t.Fatalf("got %d %+v", rec.Code, got)
	}
	if rec.Header().Get("Content-Type") != "application/json" {
		t.Fatalf("Content-Type = %q", rec.Header().Get("Content-Type"))
	}
}

func TestMarshalFailure(t *testing.T) {
	rec := httptest.NewRecorder()
	writeJSON(rec, 200, map[string]any{"ch": make(chan int)})
	if rec.Code != 500 {
		t.Fatalf("unencodable value: status %d, want 500", rec.Code)
	}
	var got struct {
		Error struct{ Code string }
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &got); err != nil || got.Error.Code != "internal" {
		t.Fatalf("body %q should be exactly one error envelope with code internal", rec.Body.String())
	}
}
`,
      },
      expectedOutputDescription: 'Success responses carry the status and JSON; errors use the envelope; an unencodable value yields a clean 500.',
    },
  ],
  summary: [
    'Headers first, then WriteHeader, then the body; the header is frozen once written.',
    'The first Write implies 200 and sniffs Content-Type if you didn\'t set it.',
    'Marshal before writing so encoding errors can still become a 500.',
    'Use one JSON error envelope everywhere with a stable code; keep 5xx messages generic.',
    'Return after every error response to avoid superfluous WriteHeader calls and mixed bodies.',
  ],
  furtherReading: [
    { title: 'net/http: ResponseWriter', url: 'https://pkg.go.dev/net/http#ResponseWriter', kind: 'package' },
    { title: 'net/http: Error', url: 'https://pkg.go.dev/net/http#Error', kind: 'package' },
    { title: 'encoding/json: Marshal', url: 'https://pkg.go.dev/encoding/json#Marshal', kind: 'package' },
  ],
  thinking: {
    model:
      'A response is a one-way door: once the status line leaves, you cannot take it back. So do everything that can fail (encoding, lookups) before the first byte is written, and make the moment of writing a single, final step.',
    questions: [
      'Has anything already been written to this ResponseWriter?',
      'Can the remaining work still fail after I start writing?',
      'Does every error path return a response with the same shape and a correct status?',
      'Does this error message tell a stranger anything about my internals?',
      'Does each branch return right after it responds?',
    ],
    approach: [
      'Compute the full result and encode it into a buffer or byte slice first.',
      'Only when encoding succeeded: set headers, call WriteHeader, write the bytes.',
      'Route every error through one helper that writes the shared error envelope.',
      'Log the real error with a request ID; send the client a stable code and a generic 5xx message.',
      'Scan the handler for any path that can write twice, and add the missing return.',
    ],
    rulesOfThumb: [
      'Marshal first, write second; streaming straight into w is for responses too large to buffer, and then you accept that mid-stream errors cannot change the status.',
      'A "superfluous WriteHeader" log line always means a missing return or a double write.',
      'Clients branch on a stable error code, never on the message text.',
    ],
    misconceptions: [
      {
        myth: 'If encoding fails halfway, I can still send a 500.',
        reality: 'If you encode straight into w, the 200 and part of the body may already be on the wire; nothing you do afterwards changes the status.',
      },
    ],
    models: ['reversible-decisions', 'boundaries-and-contracts', 'errors-are-values'],
  },
}
