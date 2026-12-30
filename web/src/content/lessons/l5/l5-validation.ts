import type { Lesson } from '../../../types/content.ts'
import { fence, go, md } from './md-l5a.ts'

export const lesson: Lesson = {
  id: 'l5-validation',
  moduleId: 'l5-m08-validation',
  title: 'Validating requests',
  minutes: 14,
  glossary: ['errors-as', 'custom-error-type', 'sd-mass-assignment'],
  objectives: [
    'Separate decoding (is it JSON of the right shape?) from validation (are the values acceptable?)',
    'Write a Validate method per request type that returns all field errors at once',
    'Respond 400 for malformed requests and 422 for well-formed but invalid ones, with field-level details',
    'Normalize input and validate with allow-lists, never trusting client-side checks',
  ],
  skills: ['backend', 'errors'],
  intro: md(
    "Decoding tells you the body is JSON and the types fit your struct. It says nothing about whether `\"age\": -4`, `\"email\": \"bob\"` or a 40,000-character name is acceptable. That's **validation**, and it happens after decoding, before the service layer sees the data.",
    "The client may validate too (a form that turns red), but anyone can call your API with `curl`. Server-side validation is the only kind that counts for correctness and security. The idiomatic Go approach needs no library: each request type gets a `Validate()` method that collects every problem into a **field-error** value, and the handler turns that into one response listing all of them.",
  ),
  analogy: md(
    "A passport office checks two things. First: is this a passport application form at all, filled in legibly (decoding, 400 if not)? Second: are the answers acceptable, is the date of birth in the past, is the photo the right size (validation, 422)? A good clerk lists every problem on the form at once, rather than sending you back to the queue for each one.",
  ),
  visual: {
    spec: {
      kind: 'http',
      props: {
        routes: ['POST /users', 'GET /users/{id}'],
        middleware: ['logging'],
        withDB: true,
      },
    },
    caption: md(
      "Send `POST /users` and stop at the handler step. In a real service the handler does: decode (400 on failure) → normalize → `Validate()` (422 with field errors on failure) → call the service. Only input that passed both gates reaches the database step.",
    ),
  },
  internals: md(
    "### 400 vs 422",
    "**400 Bad Request**: the server can't parse the request at all: invalid JSON, wrong types, unknown fields, missing body. **422 Unprocessable Content** (RFC 9110, section 15.5.21): the content type is right and the syntax is fine, but the instructions can't be processed, such as an invalid email or a negative quantity. Many APIs use 400 for both; that's acceptable as long as you're consistent and include field details. Go's constant is `http.StatusUnprocessableEntity`.",
    "### Field errors as an error type",
    "A `map[string]string` from field name to message, with an `Error()` method, is an `error`, so `Validate()` can return it like any other error. The handler detects it with `errors.As` and renders it. Return **all** problems, not just the first, so clients can show every message at once. Return a **nil** `error` (not an empty map stored in an error variable) when valid, or you'll hit the typed-nil trap from Level 2.",
    "### Normalize, then validate",
    "Trim whitespace, lowercase emails, apply Unicode normalization if names are compared. Validate the normalized values, then store those. Prefer **allow-lists** (\"currency is one of USD, EUR, GBP\", \"sort is one of name, created_at\") over block-lists; anything you didn't anticipate is rejected by default. Validate lengths in runes or bytes deliberately: `len(s)` counts bytes, `utf8.RuneCountInString(s)` counts code points.",
    "### Where rules live",
    "Shape and format rules (required, length, format, range) belong to the request type. Rules that need state (\"email already registered\", \"enough stock\") belong to the service layer, which returns a domain error that the handler maps to 409 or 422. Never let validation depend on hidden form fields or client-provided prices; recompute from server-side data.",
  ),
  deepDive: md(
    "### go-playground/validator",
    "`github.com/go-playground/validator/v10` validates structs from tags:",
    fence(`type CreateUser struct {
	Email string ´json:"email" validate:"required,email"´
	Age   int    ´json:"age" validate:"gte=13,lte=130"´
}

v := validator.New()
err := v.Struct(in) // validator.ValidationErrors on failure`.replace(/´/g, '`')),
    "It's convenient for large DTO-heavy APIs, but rules hide in strings, cross-field logic gets awkward, and error messages need translation into your format. Hand-written `Validate` methods are explicit, typed and easy to test; many Go teams prefer them until the boilerplate genuinely hurts.",
    "### Validating against injection",
    "Validation reduces the attack surface but is not your SQL injection defense: parameterized queries are. It's also not an HTML-escaping step: escape on output with `html/template`. Validate for business meaning; encode for the destination.",
  ),
  example: {
    runnable: true,
    code: go`
package main

import (
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"net/mail"
	"strings"
	"unicode/utf8"
)

type FieldErrors map[string]string

func (fe FieldErrors) Error() string { return fmt.Sprintf("%d invalid field(s)", len(fe)) }

type CreateUser struct {
	Email string ´json:"email"´
	Name  string ´json:"name"´
	Age   int    ´json:"age"´
	Plan  string ´json:"plan"´
}

func (in *CreateUser) Normalize() {
	in.Email = strings.ToLower(strings.TrimSpace(in.Email))
	in.Name = strings.TrimSpace(in.Name)
	in.Plan = strings.ToLower(strings.TrimSpace(in.Plan))
}

func (in CreateUser) Validate() error {
	fe := FieldErrors{}
	if a, err := mail.ParseAddress(in.Email); err != nil || a.Address != in.Email {
		fe["email"] = "must be a valid email address"
	}
	if n := utf8.RuneCountInString(in.Name); n < 1 || n > 50 {
		fe["name"] = "must be 1 to 50 characters"
	}
	if in.Age < 13 || in.Age > 130 {
		fe["age"] = "must be between 13 and 130"
	}
	switch in.Plan {
	case "free", "pro":
	default:
		fe["plan"] = ´must be "free" or "pro"´
	}
	if len(fe) > 0 {
		return fe
	}
	return nil
}

func createUser(w http.ResponseWriter, r *http.Request) {
	var in CreateUser
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil {
		http.Error(w, ´{"error":"malformed JSON"}´, http.StatusBadRequest)
		return
	}
	in.Normalize()
	var fe FieldErrors
	if err := in.Validate(); errors.As(err, &fe) {
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusUnprocessableEntity)
		json.NewEncoder(w).Encode(map[string]any{"error": "validation failed", "fields": fe})
		return
	}
	fmt.Fprintf(w, "created %s <%s> on %s", in.Name, in.Email, in.Plan)
}

func main() {
	for _, body := range []string{
		´{"email":"  Ada@Example.COM ","name":" Ada ","age":36,"plan":"PRO"}´,
		´{"email":"bob","name":"","age":7,"plan":"gold"}´,
		´{"email":´,
	} {
		rec := httptest.NewRecorder()
		createUser(rec, httptest.NewRequest("POST", "/users", strings.NewReader(body)))
		fmt.Println(rec.Code, strings.TrimSpace(rec.Body.String()))
	}
}
`,
    expectedOutput: `200 created Ada <ada@example.com> on pro
422 {"error":"validation failed","fields":{"age":"must be between 13 and 130","email":"must be a valid email address","name":"must be 1 to 50 characters","plan":"must be \\"free\\" or \\"pro\\""}}
400 {"error":"malformed JSON"}`,
  },
  walkthrough: [
    { lines: [14, 16], text: "`FieldErrors` maps field names to messages and implements `error`, so `Validate` can return it through the normal error path." },
    { lines: [25, 29], text: "Normalize first: trim spaces and lowercase case-insensitive values, so `\"  Ada@Example.COM \"` and `\"ada@example.com\"` are the same user." },
    { lines: [31, 51], text: "`Validate` checks every field and collects **all** failures. `mail.ParseAddress` parses RFC 5322 addresses; comparing `a.Address` to the input rejects forms like `Ada <ada@x.com>`. The plan uses a `switch` as an allow-list. It returns a literal `nil` when valid." },
    { lines: [53, 58], text: "Decoding failure is a **400**: the request is malformed. (Simplified: real code uses the `decodeJSON` helper from [Decoding JSON bodies safely](/lesson/l5-request-json), and `http.Error` labels this JSON text `text/plain`, so use the `writeError` helper from [JSON responses and errors](/lesson/l5-responses-json) instead.)" },
    { lines: [59, 66], text: "Normalize, validate, and if `errors.As` finds `FieldErrors`, answer **422** with every field message. Maps encode with sorted keys, so the output order is stable." },
    { lines: [67, 67], text: "Only normalized, validated input reaches this point, where a real handler would call the service." },
    { lines: [70, 80], text: "Three requests: messy but valid input (normalized to `ada@example.com` and `pro`), well-formed input with four invalid fields (one 422 listing all four), and truncated JSON (400)." },
  ],
  mistakes: [
    {
      title: 'Returning a typed nil FieldErrors',
      wrong: go`
func (in CreateUser) Validate() error {
	var fe FieldErrors // nil map
	if in.Age < 13 {
		fe = FieldErrors{"age": "too young"}
	}
	return fe // never == nil when returned as error
}`,
      right: go`
func (in CreateUser) Validate() error {
	fe := FieldErrors{}
	if in.Age < 13 {
		fe["age"] = "too young"
	}
	if len(fe) > 0 {
		return fe
	}
	return nil
}`,
      explanation: "A nil map converted to `error` is a non-nil interface holding a nil `FieldErrors`, so `err != nil` is always true and every request fails validation. Return a literal `nil` on success.",
    },
    {
      title: 'Stopping at the first error',
      wrong: go`
if in.Email == "" {
	return errors.New("email is required")
}
if in.Age < 13 {
	return errors.New("age too low")
}`,
      right: go`
fe := FieldErrors{}
if in.Email == "" {
	fe["email"] = "is required"
}
if in.Age < 13 {
	fe["age"] = "must be at least 13"
}`,
      explanation: "One-at-a-time errors force clients through repeated round trips, and the messages aren't tied to fields, so UIs can't highlight the right input. Collect them all, keyed by the JSON field name.",
    },
    {
      title: 'Measuring length in bytes when you mean characters',
      wrong: go`
if len(in.Name) > 50 { /* "Zoë" is 4 bytes, an emoji is 4 */ }`,
      right: go`
if utf8.RuneCountInString(in.Name) > 50 { /* code points */ }`,
      explanation: "`len` counts bytes. A limit meant for users (\"50 characters\") should count runes; a limit meant to protect storage (\"at most 200 bytes\") should count bytes. Decide which one you mean.",
    },
    {
      title: 'Trusting client-calculated values',
      explanation: "Validating that `\"total\": 9.99` is a positive number doesn't make it the right total. Recompute prices, totals, roles and ownership on the server from your own data. Validation checks the shape of input; authorization and business logic decide what it's allowed to do.",
    },
  ],
  bestPractices: [
    "Decode first (400 on failure), then normalize, then validate (422, or 400 consistently, with field errors).",
    "Give each request type a `Validate() error` method returning all field errors at once.",
    "Key field errors by the JSON field name so clients can map them to inputs.",
    "Use allow-lists for enums and sort fields; reject anything unexpected.",
    "Keep stateful checks (uniqueness, stock) in the service layer and map their errors to 409/422.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'The body is valid JSON with all expected fields, but `quantity` is `-3`. Which status fits best?',
      options: ['400 Bad Request', '409 Conflict', '422 Unprocessable Content', '500 Internal Server Error'],
      answer: 2,
      explanation: "The request is syntactically fine but semantically invalid: 422. (Some APIs use 400 for all client input errors; consistency matters more than the choice.)",
    },
    {
      kind: 'predict',
      prompt: 'What does this print?',
      code: go`
package main

import (
	"fmt"
	"unicode/utf8"
)

type FieldErrors map[string]string

func (fe FieldErrors) Error() string { return "invalid" }

func validate(name string) error {
	var fe FieldErrors
	if utf8.RuneCountInString(name) > 3 {
		fe = FieldErrors{"name": "too long"}
	}
	return fe
}

func main() {
	fmt.Println(len("Zoë"), utf8.RuneCountInString("Zoë"))
	fmt.Println(validate("Zoë") == nil, validate("Zoëy") == nil)
}
`,
      answer: `4 3
false false`,
      explanation: "`ë` takes two bytes, so `len` is 4 but there are 3 runes. And `validate` always returns a non-nil error: even when `fe` is a nil map, converting it to `error` produces an interface with a dynamic type.",
    },
    {
      kind: 'findbug',
      prompt: 'Which line makes this validation unsafe?',
      code: go`
func (in ListParams) Validate() error {
	fe := FieldErrors{}
	if in.Limit < 1 || in.Limit > 100 {
		fe["limit"] = "must be 1..100"
	}
	if strings.ContainsAny(in.SortBy, ";'\"") {
		fe["sort_by"] = "invalid characters"
	}
	if len(fe) > 0 {
		return fe
	}
	return nil
}
// later: query := "SELECT ... ORDER BY " + in.SortBy`,
      bugLines: [6],
      explanation: "A block-list of characters is not a defense: attackers find other payloads. Column names can't be query parameters, so `SortBy` must be checked against an allow-list (`\"name\"`, `\"created_at\"`) before it goes anywhere near SQL.",
    },
  ],
  exercises: [
    {
      id: 'l5-validation-ex1',
      title: 'Validate a product',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "Implement `Normalize` and `Validate` for `CreateProduct`:",
        "- **Normalize**: trim spaces from `Name`; trim and **uppercase** `Currency`; trim each tag.\n- `name`: 1 to 100 characters (runes) after trimming.\n- `price_cents`: greater than 0.\n- `currency`: one of `USD`, `EUR`, `GBP`.\n- `tags`: at most 5, none empty.",
        "`Validate` returns `FieldErrors` keyed by the JSON names (`name`, `price_cents`, `currency`, `tags`) containing **every** failing field, or a literal `nil` if valid. Messages are up to you.",
      ),
      starter: go`
package main

import (
	"fmt"
)

type FieldErrors map[string]string

func (fe FieldErrors) Error() string { return fmt.Sprintf("%d invalid field(s)", len(fe)) }

type CreateProduct struct {
	Name       string   ´json:"name"´
	PriceCents int      ´json:"price_cents"´
	Currency   string   ´json:"currency"´
	Tags       []string ´json:"tags"´
}

func (p *CreateProduct) Normalize() {
	// TODO
}

func (p CreateProduct) Validate() error {
	// TODO
	return FieldErrors{"todo": "implement Validate"}
}

func main() {
	p := CreateProduct{Name: " Mug ", PriceCents: 1200, Currency: "usd", Tags: []string{" kitchen "}}
	p.Normalize()
	fmt.Printf("%+v %v\n", p, p.Validate())
}
`,
      solution: go`
package main

import (
	"fmt"
	"strings"
	"unicode/utf8"
)

type FieldErrors map[string]string

func (fe FieldErrors) Error() string { return fmt.Sprintf("%d invalid field(s)", len(fe)) }

type CreateProduct struct {
	Name       string   ´json:"name"´
	PriceCents int      ´json:"price_cents"´
	Currency   string   ´json:"currency"´
	Tags       []string ´json:"tags"´
}

func (p *CreateProduct) Normalize() {
	p.Name = strings.TrimSpace(p.Name)
	p.Currency = strings.ToUpper(strings.TrimSpace(p.Currency))
	for i, t := range p.Tags {
		p.Tags[i] = strings.TrimSpace(t)
	}
}

func (p CreateProduct) Validate() error {
	fe := FieldErrors{}
	if n := utf8.RuneCountInString(p.Name); n < 1 || n > 100 {
		fe["name"] = "must be 1 to 100 characters"
	}
	if p.PriceCents <= 0 {
		fe["price_cents"] = "must be greater than 0"
	}
	switch p.Currency {
	case "USD", "EUR", "GBP":
	default:
		fe["currency"] = "must be USD, EUR or GBP"
	}
	if len(p.Tags) > 5 {
		fe["tags"] = "at most 5 tags"
	} else {
		for _, t := range p.Tags {
			if t == "" {
				fe["tags"] = "tags must not be empty"
				break
			}
		}
	}
	if len(fe) > 0 {
		return fe
	}
	return nil
}

func main() {
	p := CreateProduct{Name: " Mug ", PriceCents: 1200, Currency: "usd", Tags: []string{" kitchen "}}
	p.Normalize()
	fmt.Printf("%+v %v\n", p, p.Validate())
}
`,
      hints: [
        "Normalize with `strings.TrimSpace` and `strings.ToUpper`; assign tags back by index (`p.Tags[i] = ...`).",
        "Start with `fe := FieldErrors{}`, add an entry per failing rule, and use a `switch` for the currency allow-list.",
        "End with `if len(fe) > 0 { return fe }; return nil`: never return an empty or nil `FieldErrors` as an `error`.",
      ],
      check: {
        type: 'test',
        testCode: go`
package main

import (
	"errors"
	"slices"
	"strings"
	"testing"
)

func TestNormalizeAndValid(t *testing.T) {
	p := CreateProduct{Name: "  Mug  ", PriceCents: 1200, Currency: " eur ", Tags: []string{" a ", "b"}}
	p.Normalize()
	if p.Name != "Mug" || p.Currency != "EUR" || !slices.Equal(p.Tags, []string{"a", "b"}) {
		t.Fatalf("normalized = %+v", p)
	}
	if err := p.Validate(); err != nil {
		t.Fatalf("valid product rejected: %v", err)
	}
}

func TestAllErrorsReported(t *testing.T) {
	p := CreateProduct{Name: "   ", PriceCents: 0, Currency: "btc", Tags: []string{"ok", " "}}
	p.Normalize()
	err := p.Validate()
	var fe FieldErrors
	if !errors.As(err, &fe) {
		t.Fatalf("want FieldErrors, got %v", err)
	}
	for _, k := range []string{"name", "price_cents", "currency", "tags"} {
		if fe[k] == "" {
			t.Errorf("missing error for %q (got %v)", k, fe)
		}
	}
}

func TestLimits(t *testing.T) {
	long := CreateProduct{Name: strings.Repeat("é", 101), PriceCents: 1, Currency: "USD"}
	var fe FieldErrors
	if !errors.As(long.Validate(), &fe) || fe["name"] == "" {
		t.Errorf("101-character name should be rejected")
	}
	exact := CreateProduct{Name: strings.Repeat("é", 100), PriceCents: 1, Currency: "GBP"}
	if err := exact.Validate(); err != nil {
		t.Errorf("100 characters (200 bytes) must be accepted: %v", err)
	}
	many := CreateProduct{Name: "x", PriceCents: 1, Currency: "USD", Tags: []string{"1", "2", "3", "4", "5", "6"}}
	if !errors.As(many.Validate(), &fe) || fe["tags"] == "" {
		t.Errorf("6 tags should be rejected")
	}
}
`,
      },
      expectedOutputDescription: 'Normalization trims and uppercases; every invalid field is reported; limits count characters, not bytes.',
    },
  ],
  summary: [
    'Decode, then normalize, then validate; only validated input reaches the service.',
    'Malformed requests get 400; well-formed but invalid ones get 422 (or a consistent 400) with field errors.',
    'A FieldErrors map type implementing error carries every problem at once; return a literal nil when valid.',
    'Validate with allow-lists, and count runes or bytes deliberately.',
    'Stateful rules (uniqueness, stock) belong to the service layer; recompute anything security- or money-related on the server.',
  ],
  furtherReading: [
    { title: 'RFC 9110: 422 Unprocessable Content', url: 'https://www.rfc-editor.org/rfc/rfc9110.html#name-422-unprocessable-content', kind: 'spec' },
    { title: 'net/mail: ParseAddress', url: 'https://pkg.go.dev/net/mail#ParseAddress', kind: 'package' },
    { title: 'go-playground/validator v10', url: 'https://pkg.go.dev/github.com/go-playground/validator/v10', kind: 'package' },
    { title: 'OWASP Input Validation Cheat Sheet', url: 'https://cheatsheetseries.owasp.org/cheatsheets/Input_Validation_Cheat_Sheet.html', kind: 'official' },
  ],
  thinking: {
    model:
      'Input passes three gates in order: is it parseable (decode), is it in a clean canonical form (normalize), is it acceptable (validate). Only values that passed all three get into the service, and rules that need the database live in the service itself.',
    questions: [
      'Is this request malformed (cannot be read) or well-formed but invalid?',
      'What should this value look like after trimming and normalizing?',
      'Am I allowing known-good values, or trying to block known-bad ones?',
      'Does this rule need other data (uniqueness, stock), or can it be checked from the request alone?',
      'Is the client sending a value I should be computing myself, like a price or a total?',
    ],
    approach: [
      'Decode strictly and send a 400 on failure.',
      'Normalize each field (trim, case, Unicode form) before checking it.',
      'Run every stateless check in one Validate method and collect all field errors, not just the first.',
      'Send field errors back with a 422 (or your agreed 400) in the shared error shape.',
      'In the service, check stateful rules and recompute anything that involves money, permissions or security.',
    ],
    rulesOfThumb: [
      'Allow-lists beat deny-lists: say what is valid, reject the rest.',
      'Client-side validation is for user experience; server-side validation is for correctness.',
      'Decide whether a limit counts bytes or characters, and write it down; storage limits are usually bytes, user-facing ones characters.',
      'The database constraint is the final gate: validation gives nice messages, constraints guarantee the rule.',
    ],
    misconceptions: [
      {
        myth: 'If the frontend validates the form, the API is safe.',
        reality: 'Anyone can call the API directly with curl; the server must check everything again.',
      },
      {
        myth: 'Returning a nil FieldErrors map as error means "no error".',
        reality: 'A typed nil stored in an error interface is not nil; return a literal nil when there are no problems.',
      },
    ],
    models: ['think-like-an-attacker', 'boundaries-and-contracts', 'invariants-first'],
  },
}
