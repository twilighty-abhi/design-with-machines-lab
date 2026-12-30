import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l7a.ts'

export const lesson: Lesson = {
  id: 'l7-ddd-strategic',
  moduleId: 'l7-m02-ddd',
  title: 'Bounded contexts and ubiquitous language',
  minutes: 14,
  glossary: ['sd-bounded-context', 'sd-ubiquitous-language', 'sd-anti-corruption-layer', 'sd-context-map', 'sd-published-language', 'sd-modular-monolith'],
  objectives: [
    'Explain ubiquitous language and why code identifiers should use the domain experts\' words',
    'Identify bounded contexts where the same word means different things',
    'Map a bounded context to a Go package (or module) with its own types for shared words',
    'Write an anti-corruption layer that translates another system\'s model at the boundary',
  ],
  skills: ['production', 'interfaces'],
  intro: md(
    "**Domain-driven design** (DDD, from Eric Evans' 2003 book) starts before any code: talk to the people who run the business, and model *their* concepts. It has a strategic half (where are the boundaries?) and a tactical half (how do we code the model inside a boundary?). This lesson is the strategic half; the next one is the tactical half in Go.",
    "The **ubiquitous language** is the shared vocabulary of developers and domain experts within one area. If librarians say a member *borrows a copy* and the copy becomes *overdue*, the code says `Borrow`, `Copy` and `Overdue`, not `CreateTransaction` on a `ResourceItem` with `status = 3`.",
    "Language only stays precise within limits. To the catalog team a *book* is a work with an ISBN, authors and subjects. To the lending desk it's a physical copy with a barcode and a condition. To billing it's a line on a fine. A **bounded context** is the boundary inside which one model and one meaning apply. Forcing a single `Book` struct to serve all three produces a god object that every team edits and nobody understands.",
    "For the architecture-level view (context maps, upstream/downstream relationships), see the system design track's [Bounded contexts and context maps](/lesson/b2-ddd-bounded-contexts). Here we focus on what it looks like in Go code.",
  ),
  analogy: md(
    "The word *table* means something different to a carpenter, a database admin and a restaurant host. Each is precise inside their own trade. Trouble starts when a single form tries to describe a \"table\" with legs, rows and seats at once. Bounded contexts let each trade keep its precise meaning, and agree on a translation where they meet: the host asks the carpenter for \"a table seating six\", not for a row in their schema.",
  ),
  internals: md(
    "### A context in Go is usually a package",
    "Go packages give each context its own namespace and its own encapsulation, so the same word can safely mean two things:",
    fence(`internal/
  catalog/    type Book struct{ ISBN, Title string; Authors []string }
  lending/    type Copy struct{ Barcode, ISBN string; Condition Condition }
              type Member struct{ ID string; MaxLoans int }
  fines/      type Fine struct{ LoanID string; Amount Money }
  legacymembers/   // adapter + anti-corruption layer for the old member system`, 'text'),
    "`catalog.Book` and `lending.Copy` share an ISBN *value*, not a type. Each context references the other by identifier and owns its own struct. In a modular monolith these are packages in one module; if a context is later extracted into a service, the package boundary becomes the network boundary.",
    "### Relationships between contexts",
    "- **Shared identifiers, not shared structs.** Lending stores an `ISBN string`; it doesn't import `catalog.Book` to embed it.\n- **Published language.** When one context exposes data to others, it does so through an explicit API type or event (`lending.LoanClosed`), documented and versioned like any API.\n- **Anti-corruption layer (ACL).** When you depend on a model you don't control (a legacy system, a vendor API), translate it into your own types at the edge so its quirks don't spread into your domain.",
    "### What the compiler gives you",
    "- **Spec guarantee:** `catalog.Book` and `lending.Book` would be distinct types even with identical fields; you can't pass one where the other is expected without an explicit conversion or mapping. That turns accidental model sharing into a compile error.\n- **Toolchain rule:** packages under `internal/` can't be imported from outside the module, so other teams' modules can't reach into a context's internals.",
  ),
  deepDive: md(
    "### Finding the boundaries",
    "Signals that you are crossing a context boundary: the same noun gets different attributes depending on who you ask; one team's change keeps breaking another's; a struct has fields only half its users understand; experts use the word with qualifiers (\"the *catalog* record\", \"the *physical* copy\").",
    "Good contexts tend to follow business capabilities (cataloguing, lending, billing) rather than technical layers or data tables. They are also natural ownership units for teams, which is why they later become candidate service boundaries (see [Drawing service boundaries](/lesson/l7-microservices-boundaries)).",
    "### Ubiquitous language in Go names",
    "Go naming conventions help: package name plus identifier reads as a phrase. `lending.Borrow(member, copy)`, `fines.Assess(loan)`, `catalog.Search(query)`. If a domain expert can read the exported API of a package and recognize their own vocabulary, the language is working.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"errors"
	"fmt"
	"strconv"
)

// ---- the legacy membership system's model (we don't control it) ----

type legacyRecord map[string]string // e.g. {"MBR_NO": "0042", "MBR_STAT": "A", "TIER_CD": "2"}

// ---- lending context: our model, in the librarians' language ----

type Member struct {
	ID       string
	Status   MemberStatus
	MaxLoans int
}

type MemberStatus int

const (
	Active MemberStatus = iota
	Suspended
)

func (m Member) CanBorrow(onLoan int) bool {
	return m.Status == Active && onLoan < m.MaxLoans
}

// ---- anti-corruption layer: legacy codes stop here ----

var ErrUnknownCode = errors.New("unknown legacy code")

func toMember(r legacyRecord) (Member, error) {
	m := Member{ID: "m-" + r["MBR_NO"]}
	switch r["MBR_STAT"] {
	case "A":
		m.Status = Active
	case "S", "X":
		m.Status = Suspended
	default:
		return Member{}, fmt.Errorf("MBR_STAT %q: %w", r["MBR_STAT"], ErrUnknownCode)
	}
	tier, err := strconv.Atoi(r["TIER_CD"])
	if err != nil || tier < 1 || tier > 3 {
		return Member{}, fmt.Errorf("TIER_CD %q: %w", r["TIER_CD"], ErrUnknownCode)
	}
	m.MaxLoans = []int{3, 6, 10}[tier-1]
	return m, nil
}

func main() {
	records := []legacyRecord{
		{"MBR_NO": "0042", "MBR_STAT": "A", "TIER_CD": "2"},
		{"MBR_NO": "0077", "MBR_STAT": "S", "TIER_CD": "3"},
		{"MBR_NO": "0099", "MBR_STAT": "?", "TIER_CD": "1"},
	}
	for _, r := range records {
		m, err := toMember(r)
		if err != nil {
			fmt.Println("rejected:", err)
			continue
		}
		fmt.Printf("%s max=%d canBorrow(with 5 on loan)=%t\\n", m.ID, m.MaxLoans, m.CanBorrow(5))
	}
}`,
    expectedOutput: `m-0042 max=6 canBorrow(with 5 on loan)=true
m-0077 max=10 canBorrow(with 5 on loan)=false
rejected: MBR_STAT "?": unknown legacy code`,
  },
  walkthrough: [
    { lines: [9, 11], text: "The upstream legacy system's model: stringly-typed codes we didn't design and can't change. Only the anti-corruption layer is allowed to look at these keys." },
    { lines: [13, 30], text: "The lending context's model in the librarians' words: a `Member` has a status and a loan limit, and `CanBorrow` states the rule directly. No `MBR_STAT` or tier codes appear here." },
    { lines: [32, 52], text: "The **anti-corruption layer**. `toMember` translates codes into domain values, decides what the legacy codes *mean* (`S` and `X` are both suspended for lending purposes), and rejects anything it doesn't understand with a wrapped domain error instead of guessing." },
    { lines: [54, 68], text: "The rest of the lending code only ever sees `Member`. When the legacy system adds a new status code, the change is one `case` in the ACL, and the unknown code fails loudly in the meantime." },
  ],
  mistakes: [
    {
      title: 'Leaking another context\'s codes into the domain',
      wrong: `func canBorrow(r legacyRecord, onLoan int) bool {
	return r["MBR_STAT"] == "A" && onLoan < 5
}`,
      right: `func (m Member) CanBorrow(onLoan int) bool {
	return m.Status == Active && onLoan < m.MaxLoans
}`,
      explanation: "When lending rules read legacy codes directly, every rule must know the legacy encoding, and a change upstream silently breaks rules spread across the codebase. Translate once, at the boundary, into types named in your own language.",
    },
    {
      title: 'One shared struct for every context',
      wrong: `package models

type Book struct {
	ISBN, Title  string
	Authors      []string
	Barcode      string  // lending
	Condition    string  // lending
	FineCents    int     // billing
	ShelfMark    string  // catalog
}`,
      right: `package catalog
type Book struct{ ISBN, Title string; Authors []string; ShelfMark string }

package lending
type Copy struct{ Barcode, ISBN string; Condition Condition }`,
      explanation: "A shared model couples every team to every change and makes most fields meaningless in most places (what is `Condition` of a catalog work?). Give each context its own type and link them by identifier.",
    },
    {
      title: 'Generic, technical names instead of the domain\'s',
      wrong: `func ProcessItem(e *Entity, op int) error // op 1 = checkout, 2 = return`,
      right: `func (l *Library) Borrow(m Member, c Copy) (Loan, error)
func (l *Library) Return(c Copy) error`,
      explanation: "Code that domain experts can't read can't be checked against their understanding. Use the nouns and verbs the business uses, and give each operation its own method.",
    },
  ],
  bestPractices: [
    "Name types and methods with the domain experts' vocabulary inside each context.",
    "Model each bounded context as its own package (in a modular monolith) with its own types for shared words.",
    "Reference other contexts by identifier (`ISBN string`, `MemberID`), not by importing and embedding their structs.",
    "Put an anti-corruption layer in front of any model you don't control, and fail loudly on values it can't translate.",
    "Draw context boundaries around business capabilities before drawing package or service boundaries.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'What is a bounded context?',
      options: [
        'A Go package with no exported identifiers',
        'A boundary within which a particular model and its language have one consistent meaning',
        'A database schema shared by several services',
        'A microservice with its own deployment pipeline',
      ],
      answer: 1,
      explanation: "It's a semantic boundary first. It often maps to a package, and sometimes later to a service, but neither is required by the definition.",
    },
    {
      kind: 'mcq',
      prompt: 'The catalog and lending contexts both need to talk about books. What is the usual DDD approach?',
      options: [
        'One `Book` struct in a shared `models` package both import',
        'Lending embeds `catalog.Book` in its `Copy` struct',
        'Each context has its own type (`catalog.Book`, `lending.Copy`) and they share the ISBN as an identifier',
        'Use `map[string]any` so both can add fields freely',
      ],
      answer: 2,
      explanation: "Separate models evolve independently; the shared identifier is the link. Embedding `catalog.Book` would make lending change whenever catalog does.",
    },
    {
      kind: 'findbug',
      prompt: 'This is in the `lending` package, which has an anti-corruption layer for the legacy member system. Click the line that bypasses it.',
      code: `func (s *Service) Borrow(memberNo, barcode string) error {
	rec, err := s.legacy.Fetch(memberNo)
	if err != nil {
		return err
	}
	if rec["MBR_STAT"] != "A" {
		return ErrSuspended
	}
	m, err := toMember(rec)
	if err != nil {
		return err
	}
	return s.lend(m, barcode)
}`,
      bugLines: [6],
      explanation: "The use case interprets a legacy code itself, duplicating the ACL's job. The two will drift: if the ACL later maps a new code (say `R` for reinstated) to `Active`, this check still rejects it, and an unknown code is reported as `ErrSuspended` instead of failing as `ErrUnknownCode`. Call `toMember` first and decide with `m.Status` (or `m.CanBorrow`).",
    },
    {
      kind: 'predict',
      prompt: 'Two contexts, two types with identical fields. What does this program print?',
      code: `package main

import "fmt"

type CatalogBook struct{ ISBN, Title string }
type LendingCopy struct{ ISBN, Title string }

func shelve(c LendingCopy) string { return "shelved " + c.ISBN }

func main() {
	b := CatalogBook{ISBN: "978-0134190440", Title: "The Go Programming Language"}
	c := LendingCopy(b)
	fmt.Println(shelve(c))
	fmt.Printf("%T %T\\n", b, c)
}`,
      answer: `shelved 978-0134190440
main.CatalogBook main.LendingCopy`,
      explanation: "Distinct named types are never interchangeable implicitly; passing `b` to `shelve` would not compile. Because the underlying struct types are identical, an explicit conversion is allowed. Real contexts usually differ in fields, so you write a mapping function instead.",
    },
  ],
  exercises: [
    {
      id: 'l7-ddd-strategic-ex1',
      title: 'An anti-corruption layer for a vendor catalog',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "The library buys catalog data from a vendor whose records look like `vendorItem{Code: \"ISBN:9780134190440\", Fmt: \"HB\", Pages: \"380\"}`. Translate them into the catalog context's `Edition` type.",
        "Implement `toEdition(v vendorItem) (Edition, error)`:\n- `Code` must start with `ISBN:`; the rest is the `ISBN` field. Anything else is an error.\n- `Fmt` maps `HB` → `Hardback`, `PB` → `Paperback`, `EB` → `Ebook`. Any other value is an error.\n- `Pages` is parsed with `strconv.Atoi`; for `Ebook` an empty `Pages` means 0. Otherwise it must be a positive integer.\n- Every error must wrap `ErrBadVendorData` (use `fmt.Errorf(\"...: %w\", ErrBadVendorData)`).",
      ),
      starter: `package main

import (
	"errors"
	"fmt"
)

var ErrBadVendorData = errors.New("bad vendor data")

// vendorItem is the vendor's model; only toEdition may read it.
type vendorItem struct {
	Code, Fmt, Pages string
}

type Format int

const (
	Hardback Format = iota + 1
	Paperback
	Ebook
)

// Edition is the catalog context's model.
type Edition struct {
	ISBN   string
	Format Format
	Pages  int
}

func toEdition(v vendorItem) (Edition, error) {
	// TODO: translate Code, Fmt and Pages; wrap ErrBadVendorData on any problem
	return Edition{}, nil
}

func main() {
	fmt.Println(toEdition(vendorItem{Code: "ISBN:9780134190440", Fmt: "HB", Pages: "380"}))
}`,
      solution: `package main

import (
	"errors"
	"fmt"
	"strconv"
	"strings"
)

var ErrBadVendorData = errors.New("bad vendor data")

// vendorItem is the vendor's model; only toEdition may read it.
type vendorItem struct {
	Code, Fmt, Pages string
}

type Format int

const (
	Hardback Format = iota + 1
	Paperback
	Ebook
)

// Edition is the catalog context's model.
type Edition struct {
	ISBN   string
	Format Format
	Pages  int
}

func toEdition(v vendorItem) (Edition, error) {
	isbn, ok := strings.CutPrefix(v.Code, "ISBN:")
	if !ok || isbn == "" {
		return Edition{}, fmt.Errorf("code %q: %w", v.Code, ErrBadVendorData)
	}
	e := Edition{ISBN: isbn}
	switch v.Fmt {
	case "HB":
		e.Format = Hardback
	case "PB":
		e.Format = Paperback
	case "EB":
		e.Format = Ebook
	default:
		return Edition{}, fmt.Errorf("format %q: %w", v.Fmt, ErrBadVendorData)
	}
	if e.Format == Ebook && v.Pages == "" {
		return e, nil
	}
	n, err := strconv.Atoi(v.Pages)
	if err != nil || n <= 0 {
		return Edition{}, fmt.Errorf("pages %q: %w", v.Pages, ErrBadVendorData)
	}
	e.Pages = n
	return e, nil
}

func main() {
	fmt.Println(toEdition(vendorItem{Code: "ISBN:9780134190440", Fmt: "HB", Pages: "380"}))
}`,
      hints: [
        "`strings.CutPrefix(v.Code, \"ISBN:\")` returns the remainder and whether the prefix was there.",
        "A `switch v.Fmt` with three cases and a `default` that returns the wrapped error keeps unknown formats out of your model.",
        "Handle the ebook-with-empty-pages case before calling `strconv.Atoi`, then reject parse errors and non-positive numbers.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"errors"
	"testing"
)

func TestToEditionValid(t *testing.T) {
	cases := []struct {
		in   vendorItem
		want Edition
	}{
		{vendorItem{"ISBN:9780134190440", "HB", "380"}, Edition{"9780134190440", Hardback, 380}},
		{vendorItem{"ISBN:9781491941195", "PB", "306"}, Edition{"9781491941195", Paperback, 306}},
		{vendorItem{"ISBN:9781617291784", "EB", ""}, Edition{"9781617291784", Ebook, 0}},
		{vendorItem{"ISBN:9781617291784", "EB", "264"}, Edition{"9781617291784", Ebook, 264}},
	}
	for _, c := range cases {
		got, err := toEdition(c.in)
		if err != nil || got != c.want {
			t.Errorf("toEdition(%+v) = %+v, %v; want %+v, nil", c.in, got, err, c.want)
		}
	}
}

func TestToEditionRejects(t *testing.T) {
	bad := []vendorItem{
		{"EAN:9780134190440", "HB", "380"},
		{"ISBN:", "HB", "380"},
		{"ISBN:9780134190440", "AUDIO", "1"},
		{"ISBN:9780134190440", "HB", ""},
		{"ISBN:9780134190440", "PB", "-3"},
		{"ISBN:9780134190440", "PB", "many"},
	}
	for _, v := range bad {
		if _, err := toEdition(v); !errors.Is(err, ErrBadVendorData) {
			t.Errorf("toEdition(%+v) error = %v, want ErrBadVendorData", v, err)
		}
	}
}`,
      },
      expectedOutputDescription: 'Both tests pass.',
    },
  ],
  summary: [
    'Ubiquitous language: code uses the domain experts\' words, inside one context.',
    'A bounded context is where one model and one meaning apply; the same word can mean different things in different contexts.',
    'In Go, a context is usually a package with its own types; contexts share identifiers, not structs.',
    'An anti-corruption layer translates foreign models at the edge and rejects what it does not understand.',
    'Contexts follow business capabilities and are the natural candidates for later service boundaries.',
  ],
  furtherReading: [
    { title: 'Martin Fowler: BoundedContext', url: 'https://martinfowler.com/bliki/BoundedContext.html', kind: 'blog' },
    { title: 'Martin Fowler: UbiquitousLanguage', url: 'https://martinfowler.com/bliki/UbiquitousLanguage.html', kind: 'blog' },
    { title: 'Eric Evans: Domain-Driven Design Reference (PDF)', url: 'https://www.domainlanguage.com/wp-content/uploads/2016/05/DDD_Reference_2015-03.pdf', kind: 'book', note: 'Free summary of the patterns by the author of the original book.' },
    { title: 'Go blog: Package names', url: 'https://go.dev/blog/package-names', kind: 'blog' },
  ],
  thinking: {
    model:
      'A word is only precise inside a fence. "Book" means a work to the catalog, a physical copy to the lending desk and a line item to billing; a bounded context is the fence inside which one meaning holds, and the real design work happens at the gates where meanings get translated.',
    questions: [
      'Which words do the domain experts use, and does the code use the same ones?',
      'Where does one word mean different things to different teams?',
      'Which team owns each meaning, and how often does each one change?',
      'Where do two contexts exchange data, and who translates at that gate?',
      'Is a shared struct forcing changes in one area to ripple into another?',
    ],
    approach: [
      'Listen to domain experts and write down their nouns and verbs with definitions.',
      'Mark words with conflicting definitions; each conflict hints at a context boundary.',
      'Give each context its own Go package and its own types, sharing only identifiers such as IDs.',
      'Put an anti-corruption layer wherever a context consumes a foreign model, translating and rejecting unknown values.',
      "Revisit boundaries when one team's changes keep forcing another team's changes.",
    ],
    rulesOfThumb: [
      'Contexts share identifiers, not structs.',
      'If the code uses words the business never says (Item, Record, status = 3), the model has drifted.',
      'Draw boundaries along business capabilities and team ownership, not database tables.',
      'An anti-corruption layer should fail loudly on values it does not understand instead of guessing.',
    ],
    misconceptions: [
      {
        myth: 'DDD is mainly about entities, repositories and aggregates.',
        reality: 'Those are the tactical half; the strategic half, language and boundaries, usually delivers more value.',
      },
      {
        myth: 'One canonical model for the whole company avoids duplication.',
        reality: 'It becomes a god object every team must change; a little duplication across contexts buys independence.',
      },
    ],
    models: ['boundaries-and-contracts', 'explain-it-simply', 'name-the-tradeoff'],
  },
}
