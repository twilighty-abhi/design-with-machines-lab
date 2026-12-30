import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l5c.ts'

export const lesson: Lesson = {
  id: 'l5-api-docs',
  moduleId: 'l5-m27-api-docs',
  title: 'Documenting APIs with OpenAPI',
  minutes: 12,
  glossary: ['embed-directive', 'sd-contract-test', 'sd-breaking-change'],
  objectives: [
    'Read and write the core of an OpenAPI 3.1 document: paths, operations, parameters, schemas, responses',
    'Compare spec-first (generate code from the document) with code-first (generate the document from code)',
    'Document errors and examples, not just the happy path',
    'Keep documentation honest with contract tests that compare real responses to the schema',
  ],
  skills: ['backend', 'testing'],
  intro: md(
    "An API is only as usable as its documentation. **OpenAPI** (formerly Swagger) is the standard machine-readable format for describing HTTP APIs: every path and method, its parameters, request body, possible responses and their JSON schemas. From one document you get rendered reference docs, generated client SDKs, mock servers, request validation and contract tests.",
    "The hard problem is not writing the document but keeping it **true**. Docs drift the moment a handler changes and the YAML does not. This lesson covers the two workflows teams use to fight drift, spec-first and code-first, and ends with the safety net that works with either: a test that checks real responses against the documented schema.",
  ),
  analogy: md(
    "An OpenAPI document is the restaurant menu: what you can order, what goes into each dish, what comes back, and what happens if the kitchen is out of something. Spec-first is printing the menu and then training the kitchen to match it; code-first is photographing whatever the kitchen cooks and printing that. Either way, a health inspector who orders every dish and compares it to the menu (the contract test) is what catches the day the soup quietly changed.",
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
      "Every route on the mux is an OpenAPI **operation**: `GET /users/{id}` is `paths./users/{id}.get`. Go 1.22 mux patterns even share the `{id}` placeholder syntax. As you step through a request, note each thing the docs must describe: the path parameter, the request body for `POST`, the status codes and the JSON response body. Timings and data are illustrative.",
    ),
  },
  internals: md(
    "### Anatomy of an OpenAPI 3.1 document",
    fence(`openapi: 3.1.0
info:
  title: Users API
  version: 1.2.0
paths:
  /users/{id}:
    get:
      summary: Get a user
      operationId: getUser
      parameters:
        - name: id
          in: path
          required: true
          schema: { type: integer, minimum: 1 }
      responses:
        "200":
          description: The user
          content:
            application/json:
              schema: { $ref: "#/components/schemas/User" }
              example: { id: 42, name: Ada, email: ada@example.com }
        "404":
          description: No such user
          content:
            application/problem+json:
              schema: { $ref: "#/components/schemas/Problem" }
components:
  schemas:
    User:
      type: object
      required: [id, name, email]
      properties:
        id: { type: integer }
        name: { type: string }
        email: { type: string, format: email }
    Problem:
      type: object
      properties:
        type: { type: string }
        title: { type: string }
        status: { type: integer }
        detail: { type: string }`, 'yaml'),
    "**Paths** contain **operations** (one per method); operations have **parameters** (`path`, `query`, `header`, `cookie`), an optional **requestBody**, and **responses** keyed by status code. Reusable schemas live under `components` and are referenced with `$ref`. OpenAPI 3.1 schemas are JSON Schema (2020-12), so the same validators work. Document **error responses** (here as RFC 9457 problem details) and **examples**: they are what client developers read first.",
    "### Spec-first",
    "Write the document, review it like code, then generate server stubs and types from it. `github.com/oapi-codegen/oapi-codegen` generates Go types and a server interface (including for plain `net/http`) that your handlers implement; the compiler then refuses handlers that don't match the spec. Good for APIs with external consumers, where the contract is agreed before implementation.",
    "### Code-first",
    "Annotate handlers and generate the document. `github.com/swaggo/swag` reads comments like these and its `swag init` command writes a Swagger 2.0 (OpenAPI 2) document:",
    fence(`// GetUser godoc
// @Summary  Get a user
// @Tags     users
// @Produce  json
// @Param    id   path      int  true  "User ID"
// @Success  200  {object}  User
// @Failure  404  {object}  Problem
// @Router   /users/{id} [get]
func (h *Handler) GetUser(w http.ResponseWriter, r *http.Request) {`),
    "Comments are not checked by the compiler, so annotations drift too, just more slowly. Code-first suits internal APIs that evolve with one codebase.",
    "### Contract tests",
    "Whichever way the document is produced, add tests that run real handlers (with `httptest`) and validate responses against the documented schema, and that every registered route appears in the document. Libraries such as `github.com/getkin/kin-openapi` (its `openapi3filter` package) validate requests and responses against a loaded document; the example below shows the idea with nothing but `encoding/json`.",
  ),
  deepDive: md(
    "### Serving the docs",
    "Embed the document with `//go:embed openapi.yaml` and serve it at a stable URL (`GET /openapi.yaml`). Rendered UIs (Swagger UI, Redoc and others) can load that URL; keep them off production hosts if the API is internal.",
    "### Versioning the document",
    "`info.version` is the version of the *document* (bump it on every change); the API's own version usually lives in the path (`/v1`) or a header. Additive changes (new optional fields, new endpoints) are compatible; removing or renaming fields, tightening validation, or changing types is breaking. Tools exist that diff two OpenAPI documents and flag breaking changes in CI.",
    "### Request validation",
    "The same schema can validate incoming requests in middleware, so invalid bodies are rejected with a precise `400` before reaching handlers. Do this at the edge or in the handler, not both, or the two rule sets will drift apart.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
)

// A fragment of the service's OpenAPI document (JSON is valid OpenAPI too).
const openapi = \`{
  "openapi": "3.1.0",
  "info": {"title": "Users API", "version": "1.2.0"},
  "paths": {
    "/users/{id}": {"get": {"summary": "Get a user"}},
    "/users": {"post": {"summary": "Create a user"}}
  },
  "components": {"schemas": {
    "User": {
      "type": "object",
      "required": ["id", "name", "email"],
      "properties": {
        "id": {"type": "integer"},
        "name": {"type": "string"},
        "email": {"type": "string"}
      }
    }
  }}
}\`

type Schema struct {
	Type       string            \`json:"type"\`
	Required   []string          \`json:"required"\`
	Properties map[string]Schema \`json:"properties"\`
}

type Doc struct {
	Paths      map[string]map[string]any \`json:"paths"\`
	Components struct {
		Schemas map[string]Schema \`json:"schemas"\`
	} \`json:"components"\`
}

// check compares a decoded JSON object with an object schema.
func check(s Schema, obj map[string]any) []string {
	var problems []string
	for _, name := range s.Required {
		if _, ok := obj[name]; !ok {
			problems = append(problems, "missing required property "+name)
		}
	}
	for name, v := range obj {
		want, ok := s.Properties[name]
		if !ok {
			problems = append(problems, "undocumented property "+name)
			continue
		}
		_, isNum := v.(float64)
		_, isStr := v.(string)
		if (want.Type == "integer" && !isNum) || (want.Type == "string" && !isStr) {
			problems = append(problems, fmt.Sprintf("property %s: want %s, got %T", name, want.Type, v))
		}
	}
	slices.Sort(problems)
	return problems
}

// The handler drifted: someone renamed "email" to "mail" without updating the docs.
func getUser(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(map[string]any{"id": 1, "name": "ada", "mail": "ada@example.com"})
}

func main() {
	var doc Doc
	if err := json.Unmarshal([]byte(openapi), &doc); err != nil {
		panic(err)
	}

	// 1. Every route the server registers must be documented.
	for _, route := range []string{"GET /users/{id}", "POST /users", "DELETE /users/{id}"} {
		method, path, _ := strings.Cut(route, " ")
		_, ok := doc.Paths[path][strings.ToLower(method)]
		fmt.Printf("%-20s documented=%v\\n", route, ok)
	}

	// 2. Real responses must match the documented schema.
	mux := http.NewServeMux()
	mux.HandleFunc("GET /users/{id}", getUser)
	rec := httptest.NewRecorder()
	mux.ServeHTTP(rec, httptest.NewRequest("GET", "/users/1", nil))

	var body map[string]any
	json.Unmarshal(rec.Body.Bytes(), &body)
	for _, p := range check(doc.Components.Schemas["User"], body) {
		fmt.Println("contract violation:", p)
	}
}`,
    expectedOutput: `GET /users/{id}      documented=true
POST /users          documented=true
DELETE /users/{id}   documented=false
contract violation: missing required property email
contract violation: undocumented property mail`,
  },
  walkthrough: [
    { lines: [12, 31], text: "A fragment of the OpenAPI document, in JSON so `encoding/json` can read it (YAML needs a third-party parser). In a real project this would be `//go:embed openapi.json`." },
    { lines: [33, 45], text: "Only the fields the test needs are decoded: the paths map and the component schemas. Unknown fields are ignored by `encoding/json`." },
    { lines: [46, 68], text: "`check` reports missing required properties, properties the schema doesn't know about, and type mismatches (JSON numbers decode as `float64`). Problems are sorted because map iteration order is random." },
    { lines: [70, 74], text: "The handler has drifted from the docs: it returns `mail` where the contract promises `email`. Nothing fails at compile time, and clients break in production." },
    { lines: [82, 87], text: "Route coverage: each mux pattern maps to `paths[path][method]`. `DELETE /users/{id}` is served but undocumented, so clients can't discover it." },
    { lines: [89, 99], text: "The contract test runs the real handler through the real mux with `httptest`, decodes the body and compares it with the `User` schema, catching the rename." },
  ],
  mistakes: [
    {
      title: 'Documenting only the happy path',
      wrong: `responses:
  "200":
    description: OK`,
      right: `responses:
  "200": { description: The user, content: { application/json: { schema: { $ref: "#/components/schemas/User" } } } }
  "400": { $ref: "#/components/responses/BadRequest" }
  "404": { $ref: "#/components/responses/NotFound" }
  "429": { $ref: "#/components/responses/TooManyRequests" }`,
      explanation: "Clients must handle errors, so they need to know which status codes can occur and what the error body looks like. Document every error status a handler can return, with a shared error schema.",
    },
    {
      title: 'Hand-editing a document that nothing checks',
      wrong: `# openapi.yaml updated "when someone remembers"`,
      right: `func TestUserMatchesContract(t *testing.T) {
	rec := httptest.NewRecorder()
	newMux().ServeHTTP(rec, httptest.NewRequest("GET", "/users/1", nil))
	assertMatchesSchema(t, spec, "User", rec.Body.Bytes())
}`,
      explanation: "Documentation without verification drifts. Generate code from the spec, generate the spec from code, or test responses against the spec in CI; ideally at least the last.",
    },
    {
      title: 'Breaking clients with a "small" rename',
      wrong: `type User struct {
	ID   int    \`json:"id"\`
	Mail string \`json:"mail"\` // was "email"
}`,
      right: `type User struct {
	ID    int    \`json:"id"\`
	Email string \`json:"email"\`
}`,
      explanation: "Renaming or removing a field is a breaking change for every client, even if the Go code compiles. Add the new field alongside the old one, deprecate the old one in the document, and remove it only in a new API version.",
    },
  ],
  bestPractices: [
    "Keep one OpenAPI document per service in the repository and review changes to it like code.",
    "Describe every operation's parameters, request body, success and error responses, with examples and a shared error schema.",
    "Pick a workflow: spec-first with generated types for external contracts, code-first annotations for fast-moving internal APIs.",
    "Add contract tests: every route documented, every documented response schema matched by real handler output.",
    "Treat field renames, removals and type changes as breaking; deprecate first.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'In an OpenAPI document, where is the request `GET /users/{id}` described?',
      options: [
        'Under `components.schemas.users`',
        'Under `paths["/users/{id}"].get`',
        'Under `info.endpoints`',
        'Under `servers[0].routes`',
      ],
      answer: 1,
      explanation: "`paths` maps URL templates to path items; each HTTP method on a path item is an operation.",
    },
    {
      kind: 'mcq',
      prompt: 'What is the main risk of code-first documentation with comment annotations (for example swag)?',
      options: [
        'It cannot describe path parameters',
        'Annotations are not checked by the compiler, so they can drift from what the handler actually does',
        'It only works for gRPC',
        'It requires writing the document by hand anyway',
      ],
      answer: 1,
      explanation: "The generator trusts the comments. A handler that starts returning a new status code or field still produces the old docs unless someone updates the annotations, which is why contract tests are still useful.",
    },
    {
      kind: 'predict',
      prompt: 'How does `encoding/json` decode this JSON into `any`? What is printed?',
      code: `package main

import (
	"encoding/json"
	"fmt"
)

func main() {
	var v map[string]any
	json.Unmarshal([]byte(\`{"id": 7, "tags": ["a"], "ok": true, "name": "ada"}\`), &v)
	fmt.Printf("%T %T %T %T\\n", v["id"], v["tags"], v["ok"], v["name"])
}`,
      answer: 'float64 []interface {} bool string',
      explanation: "Into `any`, JSON numbers become `float64`, arrays `[]any` (printed as `[]interface {}`), objects `map[string]any`. A schema checker must therefore treat \"integer\" as a `float64` without a fractional part.",
    },
  ],
  exercises: [
    {
      id: 'l5-api-docs-ex1',
      title: 'A tiny schema validator for contract tests',
      kind: 'challenge',
      difficulty: 'medium',
      prompt: md(
        "Implement `Validate(s, v, path)` for a subset of OpenAPI schemas, so contract tests can check decoded JSON responses. `v` comes from `json.Unmarshal` into `any`.",
        "- Types: `string`, `boolean`, `integer` (a `float64` with no fractional part), `array` (a `[]any`; validate each element against `Items`, at path `path[i]`) and `object` (a `map[string]any`).\n- A value of the wrong type yields exactly one problem: `\"<path>: want <type>\"`.\n- For objects, each missing required property yields `\"<path>.<name>: required\"`, and each present property that has a schema is validated at `<path>.<name>`. Unknown properties are allowed.",
        "The root path is `\"$\"`, so problems look like `$.tags[1]: want string`. Order does not matter.",
      ),
      starter: `package main

import (
	"encoding/json"
	"fmt"
)

// Schema is a small subset of an OpenAPI / JSON Schema object.
type Schema struct {
	Type       string             \`json:"type"\` // object, array, string, integer, boolean
	Required   []string           \`json:"required"\`
	Properties map[string]*Schema \`json:"properties"\`
	Items      *Schema            \`json:"items"\`
}

// Validate checks a value decoded by encoding/json (map[string]any, []any,
// string, float64, bool) against s. Each problem is "<path>: <message>",
// with the root path "$".
func Validate(s *Schema, v any, path string) []string {
	var problems []string
	// TODO: check v's type against s.Type ("<path>: want <type>"), report
	// missing required properties ("<path>.<name>: required"), and recurse
	// into object properties and array items.
	return problems
}

func main() {
	var s Schema
	json.Unmarshal([]byte(\`{"type":"object","required":["id"],"properties":{"id":{"type":"integer"}}}\`), &s)
	var v any
	json.Unmarshal([]byte(\`{"id":"1"}\`), &v)
	fmt.Println(Validate(&s, v, "$"))
}`,
      solution: `package main

import (
	"encoding/json"
	"fmt"
	"math"
)

// Schema is a small subset of an OpenAPI / JSON Schema object.
type Schema struct {
	Type       string             \`json:"type"\` // object, array, string, integer, boolean
	Required   []string           \`json:"required"\`
	Properties map[string]*Schema \`json:"properties"\`
	Items      *Schema            \`json:"items"\`
}

// Validate checks a value decoded by encoding/json (map[string]any, []any,
// string, float64, bool) against s. Each problem is "<path>: <message>",
// with the root path "$".
func Validate(s *Schema, v any, path string) []string {
	var problems []string
	bad := func() []string { return []string{path + ": want " + s.Type} }
	switch s.Type {
	case "string":
		if _, ok := v.(string); !ok {
			return bad()
		}
	case "boolean":
		if _, ok := v.(bool); !ok {
			return bad()
		}
	case "integer":
		f, ok := v.(float64)
		if !ok || f != math.Trunc(f) {
			return bad()
		}
	case "array":
		arr, ok := v.([]any)
		if !ok {
			return bad()
		}
		if s.Items != nil {
			for i, item := range arr {
				problems = append(problems, Validate(s.Items, item, fmt.Sprintf("%s[%d]", path, i))...)
			}
		}
	case "object":
		obj, ok := v.(map[string]any)
		if !ok {
			return bad()
		}
		for _, name := range s.Required {
			if _, ok := obj[name]; !ok {
				problems = append(problems, path+"."+name+": required")
			}
		}
		for name, val := range obj {
			if ps, ok := s.Properties[name]; ok {
				problems = append(problems, Validate(ps, val, path+"."+name)...)
			}
		}
	}
	return problems
}

func main() {
	var s Schema
	json.Unmarshal([]byte(\`{"type":"object","required":["id"],"properties":{"id":{"type":"integer"}}}\`), &s)
	var v any
	json.Unmarshal([]byte(\`{"id":"1"}\`), &v)
	fmt.Println(Validate(&s, v, "$"))
}`,
      hints: [
        "`switch s.Type` and use comma-ok type assertions: `v.(string)`, `v.(bool)`, `v.(float64)`, `v.([]any)`, `v.(map[string]any)`.",
        "For integers, `f == math.Trunc(f)` tells you there is no fractional part.",
        "Recurse with `Validate(ps, val, path+\".\"+name)` and `Validate(s.Items, item, fmt.Sprintf(\"%s[%d]\", path, i))`, appending the results.",
      ],
      check: { type: 'test', testCode: `package main

import (
	"encoding/json"
	"slices"
	"testing"
)

const userSchema = \`{
  "type": "object",
  "required": ["id", "name", "tags"],
  "properties": {
    "id": {"type": "integer"},
    "name": {"type": "string"},
    "admin": {"type": "boolean"},
    "tags": {"type": "array", "items": {"type": "string"}},
    "address": {
      "type": "object",
      "required": ["city"],
      "properties": {"city": {"type": "string"}}
    }
  }
}\`

func run(t *testing.T, body string) []string {
	t.Helper()
	var s Schema
	if err := json.Unmarshal([]byte(userSchema), &s); err != nil {
		t.Fatal(err)
	}
	var v any
	if err := json.Unmarshal([]byte(body), &v); err != nil {
		t.Fatal(err)
	}
	got := Validate(&s, v, "$")
	slices.Sort(got)
	return got
}

func expect(t *testing.T, body string, want ...string) {
	t.Helper()
	got := run(t, body)
	slices.Sort(want)
	if !slices.Equal(got, want) {
		t.Fatalf("Validate(%s)\\n got  %q\\n want %q", body, got, want)
	}
}

func TestValidBody(t *testing.T) {
	expect(t, \`{"id": 7, "name": "ada", "tags": ["x"], "admin": false, "address": {"city": "Paris"}, "extra": 1}\`)
}

func TestMissingRequired(t *testing.T) {
	expect(t, \`{"id": 7}\`, "$.name: required", "$.tags: required")
}

func TestWrongTypes(t *testing.T) {
	expect(t, \`{"id": "7", "name": 3, "tags": [], "admin": "yes"}\`,
		"$.id: want integer", "$.name: want string", "$.admin: want boolean")
}

func TestIntegerRejectsFractions(t *testing.T) {
	expect(t, \`{"id": 7.5, "name": "ada", "tags": []}\`, "$.id: want integer")
}

func TestNested(t *testing.T) {
	expect(t, \`{"id": 1, "name": "ada", "tags": ["a", 2, "c", false], "address": {"zip": "75001"}}\`,
		"$.tags[1]: want string", "$.tags[3]: want string", "$.address.city: required")
}

func TestRootMustBeObject(t *testing.T) {
	expect(t, \`[1, 2]\`, "$: want object")
}` },
      expectedOutputDescription: 'All six tests pass: valid bodies, required fields, types, integer fractions, nesting and the root type.',
    },
  ],
  summary: [
    'OpenAPI describes paths, operations, parameters, bodies and responses in one machine-readable document.',
    'Document errors and examples, and reuse schemas through components and $ref.',
    'Spec-first generates code from the document (oapi-codegen); code-first generates it from annotations (swag).',
    'Either way, contract tests that compare real handler output with the schema keep docs honest.',
    'Renames, removals and type changes are breaking changes for clients, even when Go compiles.',
  ],
  furtherReading: [
    { title: 'OpenAPI Specification 3.1.0', url: 'https://spec.openapis.org/oas/v3.1.0', kind: 'spec' },
    { title: 'OpenAPI Initiative: Learn OpenAPI', url: 'https://learn.openapis.org/', kind: 'tutorial' },
    { title: 'oapi-codegen', url: 'https://github.com/oapi-codegen/oapi-codegen', kind: 'repo' },
    { title: 'swaggo/swag', url: 'https://github.com/swaggo/swag', kind: 'repo' },
    { title: 'kin-openapi (openapi3filter)', url: 'https://pkg.go.dev/github.com/getkin/kin-openapi/openapi3filter', kind: 'package' },
  ],
  thinking: {
    model: 'An API document is a contract you publish to strangers. It is only worth something if a machine keeps checking that the running service and the document still say the same thing.',
    questions: [
      'Who reads this document: humans exploring, client generators, or a gateway that validates requests?',
      'Is the document or the code the source of truth, and what regenerates the other?',
      'Does every operation document its error responses and give an example, not only the 200 case?',
      'What test fails if a handler returns a field the schema does not describe?',
      'Would this change break an existing client that was generated from yesterday\'s document?',
    ],
    approach: [
      'Pick one source of truth (spec-first or code-first) and make the other a build output, never a hand-edited copy.',
      'For each operation, list the status codes it can really return, including validation, auth and not-found errors, and give each a schema.',
      'Add one realistic example per request and response so readers can see the shape at a glance.',
      'Run a contract test in CI that sends real requests to the handler and validates every response against the schema.',
      'Before merging a change, diff the old and new documents and classify each change as additive or breaking.',
    ],
    rulesOfThumb: [
      'Adding an optional field or a new endpoint is safe; renaming, removing or tightening a field is a breaking change, however small it looks.',
      'If no test reads the document, assume it is already out of date.',
      'Document the error format once (for example a problem-details shape) and reference it from every operation.',
      'Spec-first suits public or multi-team APIs; code-first is fine for an internal service with one client, as long as the document is generated.',
    ],
    misconceptions: [
      { myth: 'Generated docs are always accurate because they come from code.', reality: 'They describe the types you annotated, not what the handler actually writes; only a contract test against real responses proves they match.' },
    ],
    models: ['boundaries-and-contracts', 'short-feedback-loops'],
  },
}
