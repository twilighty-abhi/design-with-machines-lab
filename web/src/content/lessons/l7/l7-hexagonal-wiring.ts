import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l7a.ts'

export const lesson: Lesson = {
  id: 'l7-hexagonal-wiring',
  moduleId: 'l7-m03-hexagonal',
  title: 'Wiring it together in main',
  minutes: 12,
  glossary: ['sd-composition-root', 'sd-adapter', 'sd-port', 'dependency-injection', 'package-main'],
  objectives: [
    'Use main (or a run function it calls) as the composition root that constructs every adapter',
    'Inject configuration, environment and output streams into run so the whole program is testable',
    'Choose adapters from configuration in one place',
    'Open resources in dependency order and close them in reverse, even when startup fails halfway',
  ],
  skills: ['production', 'testing'],
  intro: md(
    "Ports and adapters leave one question: who creates the adapters and hands them to the core? The answer is the **composition root**: a single place, as close to the program's entry point as possible, that reads configuration, constructs every concrete type and passes each one to the constructors that need it.",
    "In Go that place is `main`, or more usefully a `run` function that `main` calls. There is no container, no reflection and no annotations: just function calls, in the order dependencies require. When a constructor's signature changes, the compiler points at the one line in `run` that needs updating.",
    "This lesson shows the pattern, a configuration step that selects adapters, and the part most hand-written wiring gets wrong: cleaning up when startup fails halfway through.",
  ),
  analogy: md(
    "A composition root is a stage manager before the show. Actors (the core) don't fetch their own props or build the set; they expect what they need to be handed to them. The stage manager reads the night's cue sheet (configuration), places each prop in order, and after the show packs everything away in reverse, last in, first out. If the lighting rig fails during setup, the props already placed still get packed away.",
  ),
  visual: {
    spec: {
      kind: 'exec',
      props: {
        title: 'Constructor injection, step by step',
        code: `package main

import "fmt"

type Store struct{ name string }
type Service struct{ store *Store }
type Handler struct{ svc *Service }

func NewStore(name string) *Store      { return &Store{name: name} }
func NewService(s *Store) *Service     { return &Service{store: s} }
func NewHandler(svc *Service) *Handler { return &Handler{svc: svc} }

func main() {
	st := NewStore("memory")
	svc := NewService(st)
	h := NewHandler(svc)
	fmt.Println(h.svc.store.name, h.svc.store == st)
}`,
        steps: [
          { line: 14, note: 'Leaves first: the store depends on nothing, so it is built first. Its address escapes into `main`, so the object lives on the heap (escape analysis decides; addresses are illustrative).', frames: [{ func: 'main', vars: [{ name: 'st', type: '*Store', value: '0xc000010000', pointsTo: 'store', changed: true }] }], heap: [{ id: 'store', label: 'Store', fields: [{ name: 'name', type: 'string', value: '"memory"' }] }] },
          { line: 15, note: 'The service receives the store through its constructor. It does not know or care how the store was made.', frames: [{ func: 'main', vars: [{ name: 'st', type: '*Store', value: '0xc000010000', pointsTo: 'store' }, { name: 'svc', type: '*Service', value: '0xc000010010', pointsTo: 'service', changed: true }] }], heap: [{ id: 'store', label: 'Store', fields: [{ name: 'name', type: 'string', value: '"memory"' }] }, { id: 'service', label: 'Service', fields: [{ name: 'store', type: '*Store', value: '0xc000010000', pointsTo: 'store' }] }] },
          { line: 16, note: 'The handler is built last, from the service. The object graph now mirrors the dependency graph.', frames: [{ func: 'main', vars: [{ name: 'st', type: '*Store', value: '0xc000010000', pointsTo: 'store' }, { name: 'svc', type: '*Service', value: '0xc000010010', pointsTo: 'service' }, { name: 'h', type: '*Handler', value: '0xc000010020', pointsTo: 'handler', changed: true }] }], heap: [{ id: 'store', label: 'Store', fields: [{ name: 'name', type: 'string', value: '"memory"' }] }, { id: 'service', label: 'Service', fields: [{ name: 'store', type: '*Store', value: '0xc000010000', pointsTo: 'store' }] }, { id: 'handler', label: 'Handler', fields: [{ name: 'svc', type: '*Service', value: '0xc000010010', pointsTo: 'service' }] }] },
          { line: 17, note: 'Following the pointers from the handler reaches the same store `main` created: one instance, shared explicitly, no globals.', frames: [{ func: 'main', vars: [{ name: 'st', type: '*Store', value: '0xc000010000', pointsTo: 'store' }, { name: 'svc', type: '*Service', value: '0xc000010010', pointsTo: 'service' }, { name: 'h', type: '*Handler', value: '0xc000010020', pointsTo: 'handler' }] }], heap: [{ id: 'store', label: 'Store', fields: [{ name: 'name', type: 'string', value: '"memory"' }] }, { id: 'service', label: 'Service', fields: [{ name: 'store', type: '*Store', value: '0xc000010000', pointsTo: 'store' }] }, { id: 'handler', label: 'Handler', fields: [{ name: 'svc', type: '*Service', value: '0xc000010010', pointsTo: 'service' }] }], output: 'memory true\n' },
        ],
      },
    },
    caption: md(
      "Wiring is just construction in dependency order. Each constructor receives what it needs; nothing reaches for a global. Swapping the store for a Postgres adapter changes line 14 and nothing else.",
    ),
  },
  internals: md(
    "### The run pattern",
    fence(`func main() {
	if err := run(os.Args, os.Getenv, os.Stdout); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}

func run(args []string, getenv func(string) string, stdout io.Writer) error {
	// 1. parse config  2. build adapters  3. build core  4. start driving adapters
}`),
    "`main` becomes three lines that are not worth testing. Everything else takes its inputs as parameters: arguments, environment lookup, output streams, often a `context.Context` from `signal.NotifyContext`. A test calls `run` with a map-backed `getenv` and a `bytes.Buffer`, and exercises the real wiring.",
    "### Why `os.Exit` only in main",
    "**Documented behavior:** `os.Exit` terminates immediately and deferred functions are **not** run. If `run` used `os.Exit` (or `log.Fatal`, which calls it), its `defer db.Close()` would be skipped. Returning an error from `run` lets every defer execute first.",
    "### Startup and shutdown order",
    "Resources form a stack: open the database, then the cache that warms from it, then the HTTP server that uses both. Close them in reverse. `defer` gives you LIFO order for free within one function, but if a later step fails you must still close what was already opened, which `defer` handles too as long as each `defer` is registered right after its successful open.",
    "### DI containers",
    "Reflection-based containers (or code generators such as Wire) exist, but most Go services don't need them: explicit wiring is greppable, type-checked and runs in the order written. Reach for a generator only when the wiring itself has become a maintenance burden.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"errors"
	"fmt"
	"io"
	"os"
	"strconv"
)

// ---- core (normally its own package) ----

type Notifier interface {
	Notify(member, msg string) error
}

type Reminders struct {
	notify Notifier
	window int
}

func NewReminders(n Notifier, windowHours int) *Reminders {
	return &Reminders{notify: n, window: windowHours}
}

func (r *Reminders) Remind(members []string) error {
	for _, m := range members {
		if err := r.notify.Notify(m, fmt.Sprintf("due within %dh", r.window)); err != nil {
			return err
		}
	}
	return nil
}

// ---- adapters ----

type consoleNotifier struct{ w io.Writer }

func (c consoleNotifier) Notify(m, msg string) error {
	_, err := fmt.Fprintf(c.w, "  notify %s: %s\\n", m, msg)
	return err
}

type discardNotifier struct{}

func (discardNotifier) Notify(string, string) error { return nil }

// ---- configuration ----

type Config struct {
	Notifier    string
	WindowHours int
}

func loadConfig(getenv func(string) string) (Config, error) {
	cfg := Config{Notifier: "console", WindowHours: 48}
	if v := getenv("NOTIFIER"); v != "" {
		cfg.Notifier = v
	}
	if v := getenv("WINDOW_HOURS"); v != "" {
		n, err := strconv.Atoi(v)
		if err != nil || n <= 0 {
			return Config{}, fmt.Errorf("WINDOW_HOURS=%q: want a positive integer", v)
		}
		cfg.WindowHours = n
	}
	return cfg, nil
}

// ---- composition root ----

func run(args []string, getenv func(string) string, stdout io.Writer) error {
	cfg, err := loadConfig(getenv)
	if err != nil {
		return err
	}
	var n Notifier
	switch cfg.Notifier {
	case "console":
		n = consoleNotifier{w: stdout}
	case "none":
		n = discardNotifier{}
	default:
		return fmt.Errorf("unknown NOTIFIER %q", cfg.Notifier)
	}
	app := NewReminders(n, cfg.WindowHours)
	if len(args) < 2 {
		return errors.New("usage: remind MEMBER...")
	}
	return app.Remind(args[1:])
}

func main() {
	envs := []map[string]string{
		{},
		{"NOTIFIER": "none"},
		{"WINDOW_HOURS": "24"},
		{"NOTIFIER": "sms"},
		{"WINDOW_HOURS": "-1"},
	}
	for _, env := range envs {
		getenv := func(k string) string { return env[k] }
		err := run([]string{"remind", "ada", "bob"}, getenv, os.Stdout)
		fmt.Printf("env=%v err=%v\\n", env, err)
	}
	// A real binary's main is just:
	//	if err := run(os.Args, os.Getenv, os.Stdout); err != nil { ...; os.Exit(1) }
}`,
    expectedOutput: `  notify ada: due within 48h
  notify bob: due within 48h
env=map[] err=<nil>
env=map[NOTIFIER:none] err=<nil>
  notify ada: due within 24h
  notify bob: due within 24h
env=map[WINDOW_HOURS:24] err=<nil>
env=map[NOTIFIER:sms] err=unknown NOTIFIER "sms"
env=map[WINDOW_HOURS:-1] err=WINDOW_HOURS="-1": want a positive integer`,
  },
  walkthrough: [
    { lines: [11, 33], text: "The core: one driven port (`Notifier`) and a service that receives it plus a plain `int` setting through its constructor. It never reads the environment itself." },
    { lines: [35, 46], text: "Two adapters for the same port: one prints, one discards (useful for dry runs and tests)." },
    { lines: [48, 67], text: "`loadConfig` turns the environment into a typed `Config` with defaults and validation. It takes `getenv` as a function, so tests pass a map lookup instead of mutating the process environment." },
    { lines: [70, 91], text: "`run` is the **composition root**: config → adapters → core → drive it. Adapter selection happens in exactly one `switch`, and every failure is returned, not `os.Exit`ed, so deferred cleanup would run." },
    { lines: [93, 108], text: "`main` here drives `run` with five environments to show the outcomes. In a real binary it passes `os.Args`, `os.Getenv` and `os.Stdout` and converts an error into exit status 1." },
  ],
  mistakes: [
    {
      title: 'Package-level singletons instead of injection',
      wrong: `var DB *sql.DB // set in init() from an env var

func (s *Service) Lend(id string) error {
	_, err := DB.Exec(...)
	return err
}`,
      right: `type Service struct{ store BookStore }

func NewService(store BookStore) *Service { return &Service{store: store} }`,
      explanation: "Globals hide dependencies, make tests share state (and fail when run in parallel), and force `init` to do I/O at import time. Pass dependencies through constructors from the composition root.",
    },
    {
      title: 'Calling log.Fatal inside run',
      wrong: `func run() {
	db, err := openDB()
	if err != nil {
		log.Fatal(err)
	}
	defer db.Close()
	cache, err := openCache(db)
	if err != nil {
		log.Fatal(err) // db.Close never runs
	}
	defer cache.Close()
}`,
      right: `func run() error {
	db, err := openDB()
	if err != nil {
		return err
	}
	defer db.Close()
	cache, err := openCache(db)
	if err != nil {
		return err // deferred db.Close runs
	}
	defer cache.Close()
	return serve(db, cache)
}`,
      explanation: "`log.Fatal` calls `os.Exit(1)`, which does not run deferred calls. Return errors to `main` and exit there.",
    },
    {
      title: 'Wiring scattered across constructors',
      wrong: `func NewService() *Service {
	return &Service{store: postgres.New(os.Getenv("DSN"))}
}`,
      right: `func NewService(store BookStore) *Service {
	return &Service{store: store}
}
// in run: svc := NewService(postgres.New(cfg.DSN))`,
      explanation: "A constructor that builds its own dependencies can't be given a fake, reads the environment from inside the core, and hides the wiring in many places. Only the composition root should know concrete adapters.",
    },
  ],
  bestPractices: [
    "Keep main to a few lines: call `run(args, getenv, stdout)` and turn an error into `os.Exit(1)`.",
    "Parse configuration once into a typed struct with defaults and validation; pass values, not the environment, to constructors.",
    "Select adapters in one switch in the composition root.",
    "Register `defer x.Close()` immediately after each successful open so partial startups clean up in reverse order.",
    "Prefer explicit constructor calls over DI containers; the compiler checks the wiring for you.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'Startup fails at the third step. What is printed?',
      code: `package main

import (
	"errors"
	"fmt"
)

type res struct{ name string }

func (r res) Close() { fmt.Println("close", r.name) }

func open(name string) (res, error) {
	if name == "server" {
		return res{}, errors.New("port in use")
	}
	fmt.Println("open", name)
	return res{name}, nil
}

func run() error {
	db, err := open("db")
	if err != nil {
		return err
	}
	defer db.Close()
	cache, err := open("cache")
	if err != nil {
		return err
	}
	defer cache.Close()
	_, err = open("server")
	return err
}

func main() {
	fmt.Println("run:", run())
}`,
      answer: `open db
open cache
close cache
close db
run: port in use`,
      explanation: "Each `defer` is registered after a successful open, so when `run` returns early, the deferred closes run in reverse order before `main` prints the error.",
    },
    {
      kind: 'mcq',
      prompt: 'Why does `run` take `getenv func(string) string` instead of calling `os.Getenv` directly?',
      options: [
        '`os.Getenv` is deprecated',
        'Tests can pass a map-backed function and run in parallel without mutating the process environment',
        'It makes the binary smaller',
        'Function values are faster than package functions',
      ],
      answer: 1,
      explanation: "Injecting the lookup keeps `run` a pure function of its inputs. `t.Setenv` also exists, but it changes process-wide state and can't be used in parallel tests.",
    },
    {
      kind: 'findbug',
      prompt: 'The database is not closed when the cache fails to start. Click the line responsible.',
      code: `func run(cfg Config) error {
	db, err := sql.Open("pgx", cfg.DSN)
	if err != nil {
		return err
	}
	cache, err := newCache(db)
	if err != nil {
		return err
	}
	defer db.Close()
	defer cache.Close()
	return serve(db, cache)
}`,
      bugLines: [8, 10],
      explanation: "The early `return err` on line 8 happens before `defer db.Close()` (line 10) is registered. Move the `defer db.Close()` up to right after the successful `sql.Open`.",
    },
  ],
  exercises: [
    {
      id: 'l7-hexagonal-wiring-ex1',
      title: 'Open in order, close in reverse',
      kind: 'challenge',
      difficulty: 'medium',
      prompt: md(
        "Write the generic part of a composition root: `openAll(steps []Step) (closeAll func() error, err error)`.",
        "- Run each `Step.Open` in order.\n- If step *i* fails, close every already-opened resource in **reverse** order, then return `nil` and an error that wraps the open error as `open <name>: <err>` (use `%w`). If any of those closes also fail, combine everything with `errors.Join`.\n- On success, return a `closeAll` function that closes all resources in reverse order, keeps going if one `Close` fails, and returns `errors.Join` of the close errors (nil if none).",
      ),
      starter: `package main

import (
	"fmt"
	"io"
)

type Step struct {
	Name string
	Open func() (io.Closer, error)
}

func openAll(steps []Step) (func() error, error) {
	var opened []io.Closer
	for _, s := range steps {
		c, err := s.Open()
		if err != nil {
			// TODO: close what was opened (reverse order) and wrap the error
			return nil, err
		}
		opened = append(opened, c)
	}
	closeAll := func() error {
		// TODO: close in reverse order, join errors
		return nil
	}
	return closeAll, nil
}

func main() {
	fmt.Println("run the tests")
}`,
      solution: `package main

import (
	"errors"
	"fmt"
	"io"
)

type Step struct {
	Name string
	Open func() (io.Closer, error)
}

func closeReverse(cs []io.Closer) error {
	var errs []error
	for i := len(cs) - 1; i >= 0; i-- {
		if err := cs[i].Close(); err != nil {
			errs = append(errs, err)
		}
	}
	return errors.Join(errs...)
}

func openAll(steps []Step) (func() error, error) {
	var opened []io.Closer
	for _, s := range steps {
		c, err := s.Open()
		if err != nil {
			openErr := fmt.Errorf("open %s: %w", s.Name, err)
			return nil, errors.Join(openErr, closeReverse(opened))
		}
		opened = append(opened, c)
	}
	return func() error { return closeReverse(opened) }, nil
}

func main() {
	fmt.Println("run the tests")
}`,
      hints: [
        "A helper `closeReverse(cs []io.Closer) error` that loops `for i := len(cs) - 1; i >= 0; i--` serves both the failure path and `closeAll`.",
        "Collect close errors in a slice and return `errors.Join(errs...)`; it returns nil when the slice is empty or all nil.",
        "On failure: `errors.Join(fmt.Errorf(\"open %s: %w\", s.Name, err), closeReverse(opened))`. `errors.Join` drops nil arguments.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"errors"
	"io"
	"reflect"
	"strings"
	"testing"
)

type rec struct {
	log  *[]string
	name string
	fail error
}

func (r rec) Close() error {
	*r.log = append(*r.log, "close "+r.name)
	return r.fail
}

func step(log *[]string, name string, openErr, closeErr error) Step {
	return Step{Name: name, Open: func() (io.Closer, error) {
		if openErr != nil {
			*log = append(*log, "fail "+name)
			return nil, openErr
		}
		*log = append(*log, "open "+name)
		return rec{log, name, closeErr}, nil
	}}
}

func TestOpenAllSuccess(t *testing.T) {
	var log []string
	closeAll, err := openAll([]Step{step(&log, "db", nil, nil), step(&log, "cache", nil, nil), step(&log, "http", nil, nil)})
	if err != nil {
		t.Fatal(err)
	}
	if err := closeAll(); err != nil {
		t.Fatalf("closeAll: %v", err)
	}
	want := []string{"open db", "open cache", "open http", "close http", "close cache", "close db"}
	if !reflect.DeepEqual(log, want) {
		t.Fatalf("log = %q\\nwant  %q", log, want)
	}
}

func TestOpenAllFailureClosesInReverse(t *testing.T) {
	var log []string
	boom := errors.New("port in use")
	closeAll, err := openAll([]Step{step(&log, "db", nil, nil), step(&log, "cache", nil, nil), step(&log, "http", boom, nil), step(&log, "never", nil, nil)})
	if closeAll != nil {
		t.Fatal("closeAll should be nil on failure")
	}
	if !errors.Is(err, boom) || !strings.Contains(err.Error(), "open http: port in use") {
		t.Fatalf("err = %v, want it to wrap boom as \\"open http: port in use\\"", err)
	}
	want := []string{"open db", "open cache", "fail http", "close cache", "close db"}
	if !reflect.DeepEqual(log, want) {
		t.Fatalf("log = %q\\nwant  %q", log, want)
	}
}

func TestCloseErrorsAreJoined(t *testing.T) {
	var log []string
	e1, e2 := errors.New("flush failed"), errors.New("conn reset")
	closeAll, err := openAll([]Step{step(&log, "a", nil, e1), step(&log, "b", nil, nil), step(&log, "c", nil, e2)})
	if err != nil {
		t.Fatal(err)
	}
	err = closeAll()
	if !errors.Is(err, e1) || !errors.Is(err, e2) {
		t.Fatalf("closeAll = %v, want both close errors", err)
	}
	if len(log) != 6 || log[5] != "close a" {
		t.Fatalf("a failing Close must not stop the others: log = %q", log)
	}
}`,
      },
      expectedOutputDescription: 'All three tests pass.',
    },
  ],
  summary: [
    'The composition root (main, via run) is the one place that knows every concrete adapter.',
    'run takes args, an env lookup and output writers as parameters, so the real wiring is testable.',
    'Choose adapters from typed, validated config in a single switch.',
    'Return errors to main instead of os.Exit or log.Fatal so deferred cleanup runs.',
    'Open resources in dependency order and close them in reverse, including on partial startup.',
  ],
  furtherReading: [
    { title: 'Package os: Exit', url: 'https://pkg.go.dev/os#Exit', kind: 'package', note: 'Deferred functions are not run.' },
    { title: 'Effective Go: Defer', url: 'https://go.dev/doc/effective_go#defer', kind: 'official' },
    { title: 'Package os/signal: NotifyContext', url: 'https://pkg.go.dev/os/signal#NotifyContext', kind: 'package' },
    { title: 'Mat Ryer: How I write HTTP services in Go after 13 years', url: 'https://grafana.com/blog/2024/02/09/how-i-write-http-services-in-go-after-13-years/', kind: 'blog', note: 'The run(ctx, args, getenv, stdin, stdout, stderr) pattern in detail.' },
  ],
  thinking: {
    model:
      'main is the only place that knows the whole cast. It reads configuration, builds each concrete piece in dependency order, hands the pieces to the constructors that need them, and on exit or failure tears them down in reverse, like popping a stack.',
    questions: [
      'Can a test call run with fake arguments, environment and writers, and exercise the real wiring?',
      'In what order must resources open, and is cleanup the exact reverse?',
      'If startup fails at step four, are steps one to three closed?',
      'Is adapter selection done once from validated config, or scattered across packages?',
      'Does any constructor read a package-level global instead of receiving what it needs?',
    ],
    approach: [
      'Make main a one-line call to a run function that takes args, an env lookup and writers and returns an error.',
      'Parse and validate config into a typed struct first, failing fast with a clear message.',
      'Open each resource in dependency order and defer its Close immediately after it opens.',
      "Select adapters in one switch on config and pass them to the core's constructors.",
      'Serve until the context ends, then let the defers unwind in reverse.',
    ],
    rulesOfThumb: [
      'Defer each Close right after its open succeeds; partial startup then cleans up after itself.',
      'No os.Exit or log.Fatal inside run; return errors so deferred cleanup runs.',
      'No package-level singletons for dependencies; pass them explicitly.',
      'Hand-written wiring scales further than people expect; consider a DI tool only when main becomes hard to read.',
    ],
    misconceptions: [
      {
        myth: 'Go needs a dependency-injection framework.',
        reality: 'Plain constructor calls in main do the job, and the compiler flags every line to update when a signature changes.',
      },
      {
        myth: 'log.Fatal is fine during startup.',
        reality: 'It calls os.Exit, which skips the deferred cleanup of everything already opened.',
      },
    ],
    models: ['one-owner-per-resource', 'what-if-it-fails', 'errors-are-values'],
  },
}
