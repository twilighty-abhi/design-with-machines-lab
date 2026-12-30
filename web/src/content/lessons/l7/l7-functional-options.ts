import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l7a.ts'

export const lesson: Lesson = {
  id: 'l7-functional-options',
  moduleId: 'l7-m05-dependency-inversion',
  title: 'Constructors and functional options',
  minutes: 12,
  glossary: ['functional-options', 'variadic-function', 'closure', 'useful-zero-value'],
  objectives: [
    'Write a constructor with sensible defaults and variadic functional options',
    'Validate options and return errors from the constructor',
    'Choose between functional options, a config struct and plain parameters',
    'Avoid shared mutable defaults and options for required values',
  ],
  skills: ['production', 'fundamentals'],
  intro: md(
    "Constructors are where dependencies and settings are injected. With two parameters, a plain function is perfect: `NewSessions(clock, ttl)`. With ten optional settings, you get either a parameter list nobody can read (`NewClient(url, 0, 3, nil, \"\", true)`) or a family of constructors (`NewClientWithTimeout`, `NewClientWithTimeoutAndRetries`...).",
    "**Functional options** solve this. Required values stay positional; optional settings are passed as values of a type like `type Option func(*Client) error`, created by small functions named for what they set: `NewClient(url, WithTimeout(2*time.Second), WithRetries(5))`. Defaults live in one place, the constructor, and adding an option later doesn't change any existing call.",
    "The pattern was popularized for Go by Rob Pike and Dave Cheney, and appears in widely used libraries such as gRPC-Go (`grpc.NewClient(target, opts ...grpc.DialOption)`).",
  ),
  analogy: md(
    "Ordering a coffee: the required part is positional (\"a latte\"). Everything else has a sensible house default (medium, whole milk, one shot), and you only mention what you want changed: \"oat milk, extra shot\". The barista applies each modifier in order to the default drink, and refuses impossible ones (\"twelve shots\") instead of quietly making something else.",
  ),
  visual: {
    spec: {
      kind: 'exec',
      props: {
        title: 'Applying an option',
        code: `package main

import "fmt"

type Server struct {
	port    int
	maxConn int
}

type Option func(*Server)

func WithPort(p int) Option {
	return func(s *Server) { s.port = p }
}

func New(opts ...Option) *Server {
	s := &Server{port: 8080, maxConn: 100}
	for _, opt := range opts {
		opt(s)
	}
	return s
}

func main() {
	s := New(WithPort(9000))
	fmt.Println(s.port, s.maxConn)
}`,
        steps: [
          { line: 13, note: 'Line 24 calls `WithPort(9000)` first and returns a closure that captures `p`. The closure is a value of type `Option`.', frames: [{ func: 'main', vars: [] }, { func: 'WithPort', vars: [{ name: 'p', type: 'int', value: '9000', changed: true }] }], heap: [{ id: 'clo', label: 'closure env (captures p)', fields: [{ name: 'p', type: 'int', value: '9000' }] }] },
          { line: 16, note: '`New` receives the options as a slice and builds the server with **defaults** first.', frames: [{ func: 'main', vars: [] }, { func: 'New', vars: [{ name: 'opts', type: '[]Option', value: '[WithPort.func1]', pointsTo: 'clo' }, { name: 's', type: '*Server', value: '0xc000012080', pointsTo: 'srv', changed: true }] }], heap: [{ id: 'clo', label: 'closure env (captures p)', fields: [{ name: 'p', type: 'int', value: '9000' }] }, { id: 'srv', label: 'Server', fields: [{ name: 'port', type: 'int', value: '8080', changed: true }, { name: 'maxConn', type: 'int', value: '100', changed: true }] }] },
          { line: 13, note: 'Inside the loop, `opt(s)` calls the closure with the server pointer. It overwrites only `port`.', frames: [{ func: 'main', vars: [] }, { func: 'New', vars: [{ name: 's', type: '*Server', value: '0xc000012080', pointsTo: 'srv' }] }, { func: 'WithPort.func1', vars: [{ name: 's', type: '*Server', value: '0xc000012080', pointsTo: 'srv' }] }], heap: [{ id: 'clo', label: 'closure env (captures p)', fields: [{ name: 'p', type: 'int', value: '9000' }] }, { id: 'srv', label: 'Server', fields: [{ name: 'port', type: 'int', value: '9000', changed: true }, { name: 'maxConn', type: 'int', value: '100' }] }] },
          { line: 20, note: 'After the loop, `New` returns the configured server. `maxConn` kept its default because no option touched it.', frames: [{ func: 'main', vars: [] }, { func: 'New', vars: [{ name: 's', type: '*Server', value: '0xc000012080', pointsTo: 'srv' }] }], heap: [{ id: 'srv', label: 'Server', fields: [{ name: 'port', type: 'int', value: '9000' }, { name: 'maxConn', type: 'int', value: '100' }] }] },
          { line: 25, note: 'Back in `main`: defaults plus overrides.', frames: [{ func: 'main', vars: [{ name: 's', type: '*Server', value: '0xc000012080', pointsTo: 'srv', changed: true }] }], heap: [{ id: 'srv', label: 'Server', fields: [{ name: 'port', type: 'int', value: '9000' }, { name: 'maxConn', type: 'int', value: '100' }] }], output: '9000 100\n' },
        ],
      },
    },
    caption: md(
      "An option is just a function that edits the object under construction. The constructor sets defaults, then applies each option in order, so later options win. Addresses are illustrative, and whether the closure and server live on the heap is decided by escape analysis.",
    ),
  },
  internals: md(
    "### The pieces",
    "- **Spec guarantee:** a variadic parameter `opts ...Option` is a slice inside the function; callers may pass zero or more values, or an existing slice with `preset...`.\n- **Spec guarantee:** function literals are closures: `WithTimeout(d)` returns a function that remembers `d`.\n- An unexported field set by an option can't be set any other way from outside the package, so options plus unexported fields give you a fully validated object.",
    "### Three common shapes",
    fence(`// 1. Plain: simplest, can't fail.
type Option func(*Client)

// 2. With validation: the constructor returns the first error.
type Option func(*Client) error

// 3. Interface (gRPC style): options can carry hidden state and be inspected.
type Option interface{ apply(*config) }
type timeoutOption time.Duration
func (t timeoutOption) apply(c *config) { c.timeout = time.Duration(t) }`),
    "The interface form with an unexported method prevents other packages from implementing `Option`, so the set of options stays under the package's control.",
    "### Options vs a config struct",
    "A config struct (`NewClient(url, Config{Timeout: 2*time.Second})`) is simpler, shows every setting in one doc page, and is a fine choice when the zero value of every field is a sensible default or when settings come from a file. Its weakness is that you can't tell \"not set\" from \"set to zero\" (is `Retries: 0` deliberate?). Options make *only what the caller mentioned* change, and can validate each value. Pick by audience: config structs for internal code and file-driven setup, options for public library APIs with many optional knobs.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"fmt"
	"time"
)

type Client struct {
	base    string
	timeout time.Duration
	retries int
	agent   string
}

type Option func(*Client) error

func WithTimeout(d time.Duration) Option {
	return func(c *Client) error {
		if d <= 0 {
			return fmt.Errorf("timeout must be positive, got %v", d)
		}
		c.timeout = d
		return nil
	}
}

func WithRetries(n int) Option {
	return func(c *Client) error {
		if n < 0 || n > 10 {
			return fmt.Errorf("retries must be 0..10, got %d", n)
		}
		c.retries = n
		return nil
	}
}

func WithUserAgent(ua string) Option {
	return func(c *Client) error {
		c.agent = ua
		return nil
	}
}

// NewClient takes the required base URL positionally; everything else is optional.
func NewClient(base string, opts ...Option) (*Client, error) {
	c := &Client{base: base, timeout: 5 * time.Second, retries: 2, agent: "library/1.0"}
	for _, opt := range opts {
		if err := opt(c); err != nil {
			return nil, fmt.Errorf("NewClient: %w", err)
		}
	}
	return c, nil
}

func (c *Client) String() string {
	return fmt.Sprintf("%s timeout=%v retries=%d agent=%q", c.base, c.timeout, c.retries, c.agent)
}

func main() {
	const api = "https://api.example.com"

	c1, _ := NewClient(api)
	fmt.Println(c1)

	c2, _ := NewClient(api, WithTimeout(2*time.Second), WithRetries(5))
	fmt.Println(c2)

	_, err := NewClient(api, WithRetries(99))
	fmt.Println(err)

	batch := []Option{WithUserAgent("batch-job/2"), WithRetries(0)}
	c3, _ := NewClient(api, append(batch, WithTimeout(time.Minute))...)
	fmt.Println(c3)
}`,
    expectedOutput: `https://api.example.com timeout=5s retries=2 agent="library/1.0"
https://api.example.com timeout=2s retries=5 agent="library/1.0"
NewClient: retries must be 0..10, got 99
https://api.example.com timeout=1m0s retries=0 agent="batch-job/2"`,
  },
  walkthrough: [
    { lines: [8, 15], text: "All fields are unexported, so the only way to configure a `Client` from outside the package is through `NewClient` and its options. `Option` can fail, which lets each option validate its input." },
    { lines: [17, 42], text: "Each `WithX` function returns a closure capturing its argument. Validation happens when the option is applied, and the error message names the bad value." },
    { lines: [44, 53], text: "The constructor: defaults in one literal, then options in order. The first invalid option aborts construction, so callers never receive a half-configured client." },
    { lines: [55, 57], text: "`String` gives `*Client` a readable `%v` form, which `fmt.Println` uses automatically." },
    { lines: [59, 74], text: "Defaults only; two overrides; an invalid option rejected with a wrapped error; and a reusable preset slice passed with `...`, where `WithRetries(0)` sets zero deliberately, something a config struct can't distinguish from \"unset\"." },
  ],
  mistakes: [
    {
      title: 'Making required values optional',
      wrong: `c, err := NewClient(WithBaseURL("https://api.example.com"), WithTimeout(time.Second))
// forgetting WithBaseURL compiles and fails at run time`,
      right: `c, err := NewClient("https://api.example.com", WithTimeout(time.Second))`,
      explanation: "If a value has no sensible default, make it a positional parameter so the compiler enforces it. Options are for genuinely optional settings.",
    },
    {
      title: 'Options that silently ignore bad values',
      wrong: `func WithRetries(n int) Option {
	return func(c *Client) {
		if n >= 0 {
			c.retries = n
		}
	}
}`,
      right: `func WithRetries(n int) Option {
	return func(c *Client) error {
		if n < 0 {
			return fmt.Errorf("retries must be >= 0, got %d", n)
		}
		c.retries = n
		return nil
	}
}`,
      explanation: "Silently keeping the default hides configuration bugs until production. If an option can be invalid, use the error-returning form and fail construction.",
    },
    {
      title: 'Mutating a shared default',
      wrong: `var defaultConfig = &config{timeout: 5 * time.Second}

func New(opts ...Option) *Client {
	cfg := defaultConfig // same pointer every time
	for _, o := range opts {
		o(cfg) // edits the package-level default
	}
	return &Client{cfg: cfg}
}`,
      right: `func New(opts ...Option) *Client {
	cfg := config{timeout: 5 * time.Second} // fresh value per call
	for _, o := range opts {
		o(&cfg)
	}
	return &Client{cfg: cfg}
}`,
      explanation: "With a shared pointer, the first caller's options leak into every later client (and concurrent constructors race). Build the defaults fresh inside the constructor.",
    },
  ],
  bestPractices: [
    "Keep required values positional; use options only for settings with sensible defaults.",
    "Set all defaults in one literal at the top of the constructor, then apply options in order.",
    "Use `func(*T) error` options when values can be invalid, and wrap the error in the constructor.",
    "Name options `WithX` and document the default next to each one.",
    "Prefer a config struct when every zero value is a good default or settings come from a file.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'Options are applied in order. What does this print?',
      code: `package main

import "fmt"

type cfg struct{ size, workers int }

type Option func(*cfg)

func Size(n int) Option    { return func(c *cfg) { c.size = n } }
func Workers(n int) Option { return func(c *cfg) { c.workers = n } }

func New(opts ...Option) cfg {
	c := cfg{size: 10, workers: 1}
	for _, o := range opts {
		o(&c)
	}
	return c
}

func main() {
	fmt.Println(New())
	fmt.Println(New(Size(3), Workers(4), Size(7)))
	preset := []Option{Workers(8)}
	fmt.Println(New(preset...))
}`,
      answer: `{10 1}
{7 4}
{10 8}`,
      explanation: "No options keeps the defaults. When `Size` appears twice, the later one wins. A slice of options can be passed with `...`.",
    },
    {
      kind: 'mcq',
      prompt: 'When is a config struct a better choice than functional options?',
      options: [
        'When the API is public and will gain many optional settings over time',
        'When settings are loaded from a file and every field\'s zero value is a sensible default',
        'When some settings need validation',
        'When the caller must not be able to set a field to zero deliberately',
      ],
      answer: 1,
      explanation: "A struct maps directly onto decoded configuration and documents every setting in one place. Options shine for public APIs, validation, and distinguishing \"unset\" from \"zero\".",
    },
    {
      kind: 'findbug',
      prompt: 'Two clients are created; the second unexpectedly has the first one\'s timeout. Click the line that causes it.',
      code: `var defaults = &config{timeout: 5 * time.Second, retries: 2}

func NewClient(opts ...Option) *Client {
	c := defaults
	for _, o := range opts {
		o(c)
	}
	return &Client{cfg: c}
}`,
      bugLines: [4],
      explanation: "`c` is the shared package-level pointer, so options modify the defaults for every later call. Use a fresh value: `c := &config{timeout: 5 * time.Second, retries: 2}` or copy with `cp := *defaults; c := &cp`.",
    },
  ],
  exercises: [
    {
      id: 'l7-functional-options-ex1',
      title: 'A worker pool constructor with validated options',
      kind: 'complete',
      difficulty: 'easy',
      prompt: md(
        "Implement the options and constructor for `Pool`. Defaults: `size` 4, `queue` 16, `name` `\"pool\"`.",
        "- `WithSize(n)`: n must be 1..64.\n- `WithQueue(n)`: n must be >= 0.\n- `WithName(s)`: s must not be empty.\n- `NewPool(opts ...Option) (*Pool, error)`: apply defaults, then options in order. Return the first option error, wrapped as `\"new pool: %w\"`. After all options, check the cross-field rule `queue >= size` (else return an error wrapping `ErrQueueTooSmall`).",
      ),
      starter: `package main

import (
	"errors"
	"fmt"
)

var ErrQueueTooSmall = errors.New("queue must be at least the pool size")

type Pool struct {
	size  int
	queue int
	name  string
}

type Option func(*Pool) error

func WithSize(n int) Option {
	return func(p *Pool) error {
		// TODO: validate 1..64
		return nil
	}
}

func WithQueue(n int) Option {
	return func(p *Pool) error {
		// TODO: validate >= 0
		return nil
	}
}

func WithName(s string) Option {
	return func(p *Pool) error {
		// TODO: validate non-empty
		return nil
	}
}

func NewPool(opts ...Option) (*Pool, error) {
	// TODO: defaults, apply options, cross-field check
	return &Pool{}, nil
}

func main() {
	p, err := NewPool(WithSize(8), WithName("thumbnails"))
	fmt.Println(p, err)
}`,
      solution: `package main

import (
	"errors"
	"fmt"
)

var ErrQueueTooSmall = errors.New("queue must be at least the pool size")

type Pool struct {
	size  int
	queue int
	name  string
}

type Option func(*Pool) error

func WithSize(n int) Option {
	return func(p *Pool) error {
		if n < 1 || n > 64 {
			return fmt.Errorf("size must be 1..64, got %d", n)
		}
		p.size = n
		return nil
	}
}

func WithQueue(n int) Option {
	return func(p *Pool) error {
		if n < 0 {
			return fmt.Errorf("queue must be >= 0, got %d", n)
		}
		p.queue = n
		return nil
	}
}

func WithName(s string) Option {
	return func(p *Pool) error {
		if s == "" {
			return errors.New("name must not be empty")
		}
		p.name = s
		return nil
	}
}

func NewPool(opts ...Option) (*Pool, error) {
	p := &Pool{size: 4, queue: 16, name: "pool"}
	for _, opt := range opts {
		if err := opt(p); err != nil {
			return nil, fmt.Errorf("new pool: %w", err)
		}
	}
	if p.queue < p.size {
		return nil, fmt.Errorf("new pool: queue %d < size %d: %w", p.queue, p.size, ErrQueueTooSmall)
	}
	return p, nil
}

func main() {
	p, err := NewPool(WithSize(8), WithName("thumbnails"))
	fmt.Println(p, err)
}`,
      hints: [
        "Each option validates its argument, returns an error if bad, and otherwise assigns the field.",
        "In `NewPool`, start from `&Pool{size: 4, queue: 16, name: \"pool\"}` and loop over `opts`, returning on the first error.",
        "The cross-field check must run after **all** options, because `WithQueue` may come before or after `WithSize`.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"errors"
	"strings"
	"testing"
)

func TestDefaults(t *testing.T) {
	p, err := NewPool()
	if err != nil || p.size != 4 || p.queue != 16 || p.name != "pool" {
		t.Fatalf("NewPool() = %+v, %v; want {4 16 pool}, nil", p, err)
	}
}

func TestOptionsApplied(t *testing.T) {
	p, err := NewPool(WithQueue(100), WithSize(64), WithName("img"))
	if err != nil || p.size != 64 || p.queue != 100 || p.name != "img" {
		t.Fatalf("got %+v, %v", p, err)
	}
}

func TestInvalidOptions(t *testing.T) {
	for name, opt := range map[string]Option{
		"size 0":     WithSize(0),
		"size 65":    WithSize(65),
		"queue -1":   WithQueue(-1),
		"empty name": WithName(""),
	} {
		p, err := NewPool(opt)
		if err == nil || p != nil {
			t.Errorf("%s: got %+v, %v; want nil pool and an error", name, p, err)
			continue
		}
		if !strings.HasPrefix(err.Error(), "new pool: ") {
			t.Errorf("%s: error %q should be wrapped with \\"new pool: \\"", name, err)
		}
	}
}

func TestCrossField(t *testing.T) {
	_, err := NewPool(WithQueue(2), WithSize(8))
	if !errors.Is(err, ErrQueueTooSmall) {
		t.Fatalf("queue 2 < size 8: got %v, want ErrQueueTooSmall", err)
	}
	if _, err := NewPool(WithSize(8), WithQueue(8)); err != nil {
		t.Fatalf("queue == size should be allowed: %v", err)
	}
}`,
      },
      expectedOutputDescription: 'All four tests pass.',
    },
  ],
  summary: [
    'Functional options keep required values positional and make optional settings self-describing.',
    'The constructor sets defaults once, then applies options in order; later options win.',
    'Use error-returning options to validate, and check cross-field rules after all options run.',
    'Never mutate a shared default; build fresh defaults per call.',
    'A config struct is simpler when zero values are good defaults or settings come from a file.',
  ],
  furtherReading: [
    { title: 'Rob Pike: Self-referential functions and the design of options', url: 'https://commandcenter.blogspot.com/2014/01/self-referential-functions-and-design.html', kind: 'blog' },
    { title: 'Dave Cheney: Functional options for friendly APIs', url: 'https://dave.cheney.net/2014/10/17/functional-options-for-friendly-apis', kind: 'blog' },
    { title: 'Language spec: Passing arguments to ... parameters', url: 'https://go.dev/ref/spec#Passing_arguments_to_..._parameters', kind: 'spec' },
    { title: 'gRPC-Go: DialOption', url: 'https://pkg.go.dev/google.golang.org/grpc#DialOption', kind: 'package', note: 'The interface form of options in a widely used library.' },
  ],
  thinking: {
    model:
      "A constructor's signature is an API you live with for years. Functional options split it into a fixed positional part for what is required and an open-ended tail of named changes applied to sensible defaults, so new settings can arrive without breaking a single caller.",
    questions: [
      'Which values must be present for the object to work at all? Those stay positional.',
      'Which settings have a default that most callers never change?',
      'Can an option receive a bad value, and how will the caller find out?',
      'Do options interact, so that validation must wait until all of them have run?',
      'Would a config struct read better, for example because settings come from a file?',
    ],
    approach: [
      'Make required values positional parameters.',
      'Build a fresh defaults value inside the constructor on every call.',
      'Apply the options in order and return an error from the constructor if any fails.',
      'Check cross-field rules after all options have run.',
      'Document the default and valid range of each `With...` function.',
    ],
    rulesOfThumb: [
      'With only a couple of optional settings, plain parameters or a small struct are simpler.',
      'When zero values make good defaults or config comes from a file, a config struct beats options.',
      'Never mutate a package-level default, or one instance leaks settings into the next.',
      'Later options win; say so in the docs so callers can layer them.',
    ],
    misconceptions: [
      {
        myth: 'Functional options are the idiomatic way to write every Go constructor.',
        reality: 'They pay off for public APIs with many optional settings; for two parameters they add indirection for nothing.',
      },
      {
        myth: 'Options are a fine place for required dependencies.',
        reality: 'Hiding a required value in an option turns a compile-time error into a run-time one.',
      },
    ],
    models: ['boundaries-and-contracts', 'zero-value-useful', 'name-the-tradeoff'],
  },
}
