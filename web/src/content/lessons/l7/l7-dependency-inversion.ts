import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l7a.ts'

export const lesson: Lesson = {
  id: 'l7-dependency-inversion',
  moduleId: 'l7-m05-dependency-inversion',
  title: 'Inverting dependencies',
  minutes: 14,
  glossary: ['sd-dependency-inversion', 'consumer-side-interface', 'accept-interfaces', 'interface', 'dependency-injection'],
  objectives: [
    'Explain dependency inversion as a change in who owns the interface, not just "use interfaces"',
    'Refactor a high-level package so it declares the abstraction and a low-level package satisfies it',
    'Apply "accept interfaces, return structs" and know its exceptions',
    'Inject time and randomness so high-level policy is deterministic under test',
    'Avoid the typed-nil trap when injecting optional dependencies',
  ],
  skills: ['production', 'interfaces', 'testing'],
  intro: md(
    "The dependency inversion principle has two halves: high-level modules shouldn't depend on low-level modules (both should depend on abstractions), and abstractions shouldn't depend on details. The word that matters is *inversion*: in a naive design, policy code imports the infrastructure it calls. Inverted, the policy package **owns** an interface, and the infrastructure package conforms to it.",
    "Go makes the inversion almost free. Because interfaces are satisfied implicitly, the low-level package doesn't need to import, or even know about, the interface. That is why Go style says **interfaces belong to the consumer**, and why the proverb is \"accept interfaces, return structs\".",
    "This lesson does the refactor end to end on a session manager that depends on a clock and a token generator, the two hidden dependencies that most often make Go code hard to test.",
  ),
  analogy: md(
    "A power tool manufacturer could build each drill to fit one brand of wall socket: drill depends on socket. Instead, the national standard (owned by the people who *use* electricity) defines the plug shape, and both drill makers and socket makers build to it. Neither depends on the other; both depend on the standard. In Go, the standard is written by the consumer, and manufacturers fit it without ever signing anything.",
  ),
  visual: {
    spec: {
      kind: 'interface',
      props: {
        interfaces: [
          { name: 'session.Clock', methods: [{ sig: 'Now() time.Time' }] },
          { name: 'session.TokenSource', methods: [{ sig: 'NewToken() string' }] },
        ],
        types: [
          { name: 'ClockFunc', methods: [{ sig: 'Now() time.Time', receiver: 'value' }] },
          { name: 'randomTokens', methods: [{ sig: 'NewToken() string', receiver: 'value' }] },
          { name: 'seqTokens', methods: [{ sig: 'NewToken() string', receiver: 'pointer' }] },
        ],
      },
    },
    caption: md(
      "The `session` package owns two one-method interfaces. Production passes `ClockFunc(time.Now)` and a `crypto/rand` token source; tests pass a controllable clock and `*seqTokens`, which needs a pointer receiver because it increments a counter. Notice that `ClockFunc` turns any `func() time.Time` into a `Clock`.",
    ),
  },
  internals: md(
    "### Before and after",
    fence(`before:  session ──imports──▶ time.Now, crypto/rand      (policy depends on details)
after:   session declares Clock, TokenSource
         main ──▶ session, and passes ClockFunc(time.Now), randomTokens{}
         tests ──▶ session, and pass a fake clock and seqTokens`, 'text'),
    "Nothing about the *runtime* call changed: `Start` still ends up calling `time.Now`. What changed is the compile-time arrow and who decides which implementation runs.",
    "### Accept interfaces, return structs",
    "- **Accept interfaces:** parameters typed as the smallest interface the function uses let callers pass any implementation, including fakes.\n- **Return structs:** constructors return concrete types (`*Sessions`), so callers get the full method set and can define their own narrower interfaces. Returning an interface hides methods and forces a type assertion to get them back.\n- **Exceptions:** return an interface when the concrete type must stay hidden or several implementations are chosen at run time (`errors.New` returns `error`; `crypto/sha256.New` returns `hash.Hash`).",
    "### Function types vs interfaces",
    "For a single behavior, a function value (`now func() time.Time`) is the lightest injection. Prefer an interface when there are several related methods, when implementations carry state, or when you want a named concept in docs. `ClockFunc` gives you both: an interface for the API and a function adapter for convenience.",
    "### The typed-nil trap",
    "**Spec guarantee:** an interface holding a nil pointer is not a nil interface. If `main` writes `var c *redisCache; svc := New(c)` and `New` checks `if cache != nil`, the check passes and the first call panics. Inject a real no-op implementation instead of nil, or pass the literal `nil`.",
  ),
  deepDive: md(
    "### Production adapters",
    fence(`import (
	"crypto/rand"
	"time"
)

type randomTokens struct{}

// rand.Text (Go 1.24) returns at least 128 bits of randomness, base32-encoded.
func (randomTokens) NewToken() string { return rand.Text() }

sessions := session.NewSessions(session.ClockFunc(time.Now), randomTokens{}, 30*time.Minute)`),
    "### Don't invert everything",
    "Inversion is for *volatile* or *external* dependencies: storage, network, time, randomness, other teams' services. Depending directly on stable packages (`strings`, `sort`, your own value types) is fine. An interface in front of `strings.ToUpper` buys nothing.",
    "### DI containers",
    "Containers resolve a graph of constructors at run time (reflection) or generate the wiring code. Go services usually skip them: explicit wiring in the composition root is short, type-checked, and readable without knowing a framework. See [Wiring it together in main](/lesson/l7-hexagonal-wiring).",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"errors"
	"fmt"
	"time"
)

// ---- high-level policy: it owns the abstractions it needs ----

type Clock interface{ Now() time.Time }

type TokenSource interface{ NewToken() string }

var ErrExpired = errors.New("session expired")

type Sessions struct {
	clock  Clock
	tokens TokenSource
	ttl    time.Duration
	expiry map[string]time.Time
}

// NewSessions accepts interfaces and returns a concrete type.
func NewSessions(c Clock, t TokenSource, ttl time.Duration) *Sessions {
	return &Sessions{clock: c, tokens: t, ttl: ttl, expiry: map[string]time.Time{}}
}

func (s *Sessions) Start() string {
	tok := s.tokens.NewToken()
	s.expiry[tok] = s.clock.Now().Add(s.ttl)
	return tok
}

func (s *Sessions) Check(tok string) error {
	exp, ok := s.expiry[tok]
	if !ok || !s.clock.Now().Before(exp) {
		delete(s.expiry, tok)
		return ErrExpired
	}
	return nil
}

// ---- details: they satisfy the interfaces without importing the policy ----

type ClockFunc func() time.Time

func (f ClockFunc) Now() time.Time { return f() }

type seqTokens struct{ n int }

func (s *seqTokens) NewToken() string {
	s.n++
	return fmt.Sprintf("tok-%d", s.n)
}

func main() {
	now := time.Date(2026, 1, 1, 9, 0, 0, 0, time.UTC)
	clock := ClockFunc(func() time.Time { return now })
	s := NewSessions(clock, &seqTokens{}, 30*time.Minute)

	a := s.Start()
	now = now.Add(20 * time.Minute)
	b := s.Start()
	fmt.Println(a, s.Check(a), b, s.Check(b))

	now = now.Add(15 * time.Minute)
	fmt.Println(a, s.Check(a), b, s.Check(b))
	fmt.Println(s.Check("forged"))
}`,
    expectedOutput: `tok-1 <nil> tok-2 <nil>
tok-1 session expired tok-2 <nil>
session expired`,
  },
  walkthrough: [
    { lines: [9, 13], text: "The policy package declares the two abstractions it depends on, in its own words. They are one method each." },
    { lines: [15, 27], text: "`Sessions` stores its dependencies in unexported fields. `NewSessions` is **constructor injection**: it accepts interfaces and returns `*Sessions`, so callers see every method." },
    { lines: [29, 42], text: "The policy itself: a session is valid until `ttl` after it started. It asks `s.clock` for the time instead of calling `time.Now()`, so the rule can be tested at any moment." },
    { lines: [44, 55], text: "Two details. `ClockFunc` adapts any function to `Clock`; in production `ClockFunc(time.Now)` is the real clock. `seqTokens` is a deterministic token source with a pointer receiver because it mutates its counter." },
    { lines: [57, 70], text: "`main` (standing in for a test) controls time through the closure over `now`. At 09:35, session `a` (expires 09:30) is rejected and removed; `b` (expires 09:50) is still valid. Unknown tokens are rejected the same way." },
  ],
  mistakes: [
    {
      title: 'Hidden dependencies on time and randomness',
      wrong: `func (s *Sessions) Start() string {
	tok := rand.Text()
	s.expiry[tok] = time.Now().Add(s.ttl)
	return tok
}`,
      right: `func (s *Sessions) Start() string {
	tok := s.tokens.NewToken()
	s.expiry[tok] = s.clock.Now().Add(s.ttl)
	return tok
}`,
      explanation: "Calling `time.Now()` inside policy code forces tests to `time.Sleep` for expiry and makes failures depend on timing. Inject the clock; tests then move time instantly and deterministically.",
    },
    {
      title: 'Injecting a typed nil',
      wrong: `var cache *redisCache // nil: caching disabled
svc := NewService(store, cache)

func NewService(s Store, c Cache) *Service {
	if c == nil { /* never true: c holds (*redisCache)(nil) */ }
	...
}`,
      right: `type noCache struct{}

func (noCache) Get(string) ([]byte, bool) { return nil, false }
func (noCache) Set(string, []byte)        {}

svc := NewService(store, noCache{})`,
      explanation: "An interface holding a nil `*redisCache` is not `nil`, so the guard is skipped and the first method call dereferences nil. Use a no-op implementation (the null object) for optional dependencies.",
    },
    {
      title: 'Returning an interface from a constructor by default',
      wrong: `type SessionManager interface{ Start() string; Check(string) error }

func NewSessions(...) SessionManager { return &Sessions{...} }`,
      right: `func NewSessions(...) *Sessions { return &Sessions{...} }`,
      explanation: "Returning the interface hides any method you add later (`Revoke`, `Count`) until it's also added to the interface, and invites one interface per struct. Return the concrete type; consumers declare the subset they need.",
    },
  ],
  bestPractices: [
    "Let the high-level package declare the interfaces it needs; low-level packages satisfy them implicitly.",
    "Accept the smallest interface you use; return concrete types unless hiding the implementation is the point.",
    "Inject clocks, randomness, IDs and I/O; never call `time.Now()` or `rand` directly in policy code you want to test.",
    "Use function types (`ClockFunc`) for single-method dependencies to make adapters one-liners.",
    "Use a no-op implementation for optional dependencies instead of a nil pointer.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'An "optional" dependency is injected as a nil pointer. What is printed?',
      code: `package main

import "fmt"

type Cache interface{ Get(k string) string }

type redisCache struct{ addr string }

func (r *redisCache) Get(k string) string { return "redis:" + k }

func lookup(c Cache, k string) string {
	if c == nil {
		return "no cache"
	}
	return "cached? " + fmt.Sprint(c != nil)
}

func main() {
	var r *redisCache
	fmt.Println(lookup(nil, "a"))
	fmt.Println(lookup(r, "a"))
}`,
      answer: `no cache
cached? true`,
      explanation: "`lookup(r, ...)` converts a nil `*redisCache` into a non-nil `Cache` (dynamic type `*redisCache`, value nil), so the nil check fails. Had it called `c.Get` and `Get` read `r.addr`, it would have panicked.",
    },
    {
      kind: 'mcq',
      prompt: 'What exactly is "inverted" by the dependency inversion principle?',
      options: [
        'The order in which functions are called at run time',
        'The direction of the compile-time dependency: the high-level package owns the abstraction and the low-level package conforms to it',
        'The direction of data flow between client and server',
        'The order of constructor arguments',
      ],
      answer: 1,
      explanation: "Calls still flow from policy to detail at run time. The source-code dependency now points from the detail (and from `main`) toward the policy's interface.",
    },
    {
      kind: 'mcq',
      prompt: 'Which constructor signature follows "accept interfaces, return structs"?',
      options: [
        '`func NewSessions(c *SystemClock, t *RandomTokens) SessionManager`',
        '`func NewSessions(c Clock, t TokenSource) *Sessions`',
        '`func NewSessions(c Clock, t TokenSource) SessionManager`',
        '`func NewSessions(deps map[string]any) *Sessions`',
      ],
      answer: 1,
      explanation: "Interfaces in, concrete pointer out. A `map[string]any` of dependencies loses type checking entirely.",
    },
    {
      kind: 'findbug',
      prompt: 'This policy code is meant to be testable without waiting. Click the line that makes the test need `time.Sleep`.',
      code: `type Limiter struct {
	clock Clock
	last  time.Time
	every time.Duration
}

func (l *Limiter) Allow() bool {
	now := l.clock.Now()
	if now.Sub(l.last) < l.every {
		return false
	}
	l.last = time.Now()
	return true
}`,
      bugLines: [12],
      explanation: "It reads the injected clock for the comparison but records the real `time.Now()`. Under a fake clock, `last` jumps to the wall-clock time and the limiter misbehaves. Use `l.last = now`.",
    },
  ],
  exercises: [
    {
      id: 'l7-dependency-inversion-ex1',
      title: 'Sliding sessions with an injected clock',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "Extend `Sessions` with sliding expiry. All time must come from the injected `Clock`.",
        "1. `Touch(tok string) error`: if the session is unknown or expired (now is not before its expiry), delete it and return `ErrExpired`. Otherwise move its expiry to `now + ttl` and return nil.\n2. `Sweep() int`: delete every session whose expiry is not after now, and return how many were removed.",
        "The tests use a fake clock they advance by hand, so there's no sleeping and no flakiness.",
      ),
      starter: `package main

import (
	"errors"
	"fmt"
	"time"
)

type Clock interface{ Now() time.Time }

var ErrExpired = errors.New("session expired")

type Sessions struct {
	clock  Clock
	ttl    time.Duration
	expiry map[string]time.Time
}

func NewSessions(c Clock, ttl time.Duration) *Sessions {
	return &Sessions{clock: c, ttl: ttl, expiry: map[string]time.Time{}}
}

func (s *Sessions) Start(tok string) {
	s.expiry[tok] = s.clock.Now().Add(s.ttl)
}

// Touch extends a live session to now+ttl.
func (s *Sessions) Touch(tok string) error {
	// TODO
	return nil
}

// Sweep removes expired sessions and reports how many.
func (s *Sessions) Sweep() int {
	// TODO
	return 0
}

func main() {
	fmt.Println("run the tests")
}`,
      solution: `package main

import (
	"errors"
	"fmt"
	"time"
)

type Clock interface{ Now() time.Time }

var ErrExpired = errors.New("session expired")

type Sessions struct {
	clock  Clock
	ttl    time.Duration
	expiry map[string]time.Time
}

func NewSessions(c Clock, ttl time.Duration) *Sessions {
	return &Sessions{clock: c, ttl: ttl, expiry: map[string]time.Time{}}
}

func (s *Sessions) Start(tok string) {
	s.expiry[tok] = s.clock.Now().Add(s.ttl)
}

// Touch extends a live session to now+ttl.
func (s *Sessions) Touch(tok string) error {
	now := s.clock.Now()
	exp, ok := s.expiry[tok]
	if !ok || !now.Before(exp) {
		delete(s.expiry, tok)
		return ErrExpired
	}
	s.expiry[tok] = now.Add(s.ttl)
	return nil
}

// Sweep removes expired sessions and reports how many.
func (s *Sessions) Sweep() int {
	now := s.clock.Now()
	n := 0
	for tok, exp := range s.expiry {
		if !exp.After(now) {
			delete(s.expiry, tok)
			n++
		}
	}
	return n
}

func main() {
	fmt.Println("run the tests")
}`,
      hints: [
        "Read the clock once per method (`now := s.clock.Now()`) and use that value everywhere in the method.",
        "\"Expired\" means `!now.Before(exp)`: a session whose expiry equals now is already expired.",
        "Deleting map entries while ranging over the same map is allowed in Go, so `Sweep` can delete inside its `for` loop.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"errors"
	"testing"
	"time"
)

type fakeClock struct{ t time.Time }

func (f *fakeClock) Now() time.Time          { return f.t }
func (f *fakeClock) Advance(d time.Duration) { f.t = f.t.Add(d) }

func TestTouchSlides(t *testing.T) {
	c := &fakeClock{t: time.Date(2026, 1, 1, 9, 0, 0, 0, time.UTC)}
	s := NewSessions(c, 10*time.Minute)
	s.Start("a")
	for i := 0; i < 5; i++ {
		c.Advance(9 * time.Minute)
		if err := s.Touch("a"); err != nil {
			t.Fatalf("touch %d after 9m: %v (sliding expiry should keep it alive)", i, err)
		}
	}
	c.Advance(10 * time.Minute)
	if err := s.Touch("a"); !errors.Is(err, ErrExpired) {
		t.Fatalf("touch exactly at expiry: got %v, want ErrExpired", err)
	}
	if _, ok := s.expiry["a"]; ok {
		t.Fatal("expired session should be deleted by Touch")
	}
	if err := s.Touch("nope"); !errors.Is(err, ErrExpired) {
		t.Fatalf("unknown token: got %v, want ErrExpired", err)
	}
}

func TestSweep(t *testing.T) {
	c := &fakeClock{t: time.Date(2026, 1, 1, 9, 0, 0, 0, time.UTC)}
	s := NewSessions(c, 10*time.Minute)
	s.Start("a")
	c.Advance(5 * time.Minute)
	s.Start("b")
	s.Start("c")
	c.Advance(5 * time.Minute)
	if n := s.Sweep(); n != 1 {
		t.Fatalf("Sweep at 09:10 removed %d, want 1 (a expires exactly now)", n)
	}
	c.Advance(time.Hour)
	if n := s.Sweep(); n != 2 || len(s.expiry) != 0 {
		t.Fatalf("Sweep later removed %d (left %d), want 2 (left 0)", n, len(s.expiry))
	}
}`,
      },
      expectedOutputDescription: 'Both tests pass.',
    },
  ],
  summary: [
    'Dependency inversion changes who owns the abstraction: the policy package declares it, details conform.',
    'Go\'s implicit interfaces make the inversion cheap: low-level packages never import the interface.',
    'Accept interfaces, return structs; return an interface only when hiding the implementation is the goal.',
    'Inject time, randomness and I/O to make policy deterministic under test.',
    'Never inject a typed nil; use a no-op implementation for optional dependencies.',
  ],
  furtherReading: [
    { title: 'Go Code Review Comments: Interfaces', url: 'https://go.dev/wiki/CodeReviewComments#interfaces', kind: 'official' },
    { title: 'Go FAQ: Why is my nil error value not equal to nil?', url: 'https://go.dev/doc/faq#nil_error', kind: 'official', note: 'The typed-nil rule behind the injection trap.' },
    { title: 'Package crypto/rand: Text', url: 'https://pkg.go.dev/crypto/rand#Text', kind: 'package' },
    { title: 'Dave Cheney: SOLID Go Design', url: 'https://dave.cheney.net/2016/08/20/solid-go-design', kind: 'blog' },
  ],
  thinking: {
    model:
      'Dependency inversion is about who writes the contract. The policy package states what it needs ("tell me the time", "store this session") in its own interface, and low-level packages fit that shape without knowing it exists, so the import arrow now points from details to policy.',
    questions: [
      'Which hidden dependencies does this code reach for directly: time.Now, randomness, os.Getenv, a global database?',
      'Which package should own the interface: the one that calls it, or the one that implements it?',
      'Does the constructor return a concrete type, so callers keep access to its full API?',
      'Could an optional dependency arrive as a typed nil that passes a `!= nil` check?',
    ],
    approach: [
      'Find each direct use of time, randomness, I/O or globals inside the policy code.',
      'Declare a minimal interface or function type for it in the policy package.',
      'Accept it as a constructor parameter and pass the real implementation from main.',
      'In tests, pass a fixed clock and a deterministic generator and assert exact outcomes.',
      'For optional dependencies, default to a no-op implementation instead of nil.',
    ],
    rulesOfThumb: [
      'Accept interfaces, return structs; return an interface only when hiding the implementation is the point.',
      'A `func() time.Time` is often all the clock abstraction you need.',
      'Never pass a nil `*T` as an interface to mean "none"; the interface value is not nil.',
    ],
    misconceptions: [
      {
        myth: 'Dependency inversion just means using interfaces everywhere.',
        reality: 'It means the high-level side owns the abstraction; an interface declared beside its only implementation inverts nothing.',
      },
      {
        myth: 'A nil pointer stored in an interface makes the interface nil.',
        reality: 'An interface holding a typed nil pointer is non-nil, so a nil check passes and the call may then panic.',
      },
    ],
    models: ['small-interfaces', 'boundaries-and-contracts', 'zero-value-useful'],
  },
}
