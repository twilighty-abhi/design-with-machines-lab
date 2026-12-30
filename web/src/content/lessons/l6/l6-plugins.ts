import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l6d.ts'

export const lesson: Lesson = {
  id: 'l6-plugins',
  moduleId: 'l6-m27-plugins',
  title: 'Plugins and their alternatives',
  minutes: 14,
  glossary: ['cgo', 'package-main'],
  objectives: [
    'Build and load a Go plugin with -buildmode=plugin, plugin.Open and Lookup',
    'List the hard limitations of package plugin: platforms, cgo, toolchain lock-step, no unloading',
    'Implement compile-time registration with init functions and blank imports, as database/sql and image do',
    'Choose between in-process registration, subprocess/RPC plugins and WebAssembly for an extensible program',
  ],
  skills: ['production', 'interfaces'],
  intro: md(
    "Programs often need extension points: storage backends, exporters, auth providers, user-written rules. In many languages that means loading shared libraries at run time. Go has that too, **package `plugin`**, but its own documentation spends most of its length warning you off it.",
    "Go programs usually get extensibility in one of three other ways. **Compile-time registration**: implementations live in packages that register themselves in `init`, and the binary includes whichever ones you import. **Out-of-process plugins**: each plugin is a separate executable that talks to the host over pipes, sockets or RPC. **Embedded interpreters or WebAssembly runtimes** run untrusted extensions in a sandbox. This lesson shows what `plugin` does, why it's rarely the right choice, and how the alternatives work.",
  ),
  analogy: md(
    "Package `plugin` is a transplant: the new organ must match the body's blood type exactly (toolchain version, build flags, every shared dependency), and once it's in, it can't come out. Compile-time registration is choosing your car's options at the factory. A subprocess plugin is a trailer with a standard hitch: anything with the right connector can be attached or swapped, and if it breaks, the car keeps running.",
  ),
  internals: md(
    "### How package plugin works",
    "A plugin is a `package main` built with `go build -buildmode=plugin`, producing a shared object (`.so`). The host calls `plugin.Open(path)`, which loads it with the system dynamic loader (`dlopen`) and runs the `init` functions of every package not already in the host. `main` is not run. `p.Lookup(\"Name\")` returns a `plugin.Symbol` (an `any`) that is a **pointer** to an exported variable or a function value:",
    fence(`// plugin source: package main, built with
//   go build -buildmode=plugin -o greeter.so .
package main

var Greeting = "hello"

func Greet(name string) string { return Greeting + ", " + name }`),
    fence(`// host
p, err := plugin.Open("greeter.so")
if err != nil {
	log.Fatal(err)
}
g, err := p.Lookup("Greeting")
if err != nil {
	log.Fatal(err)
}
*g.(*string) = "hi" // variables come back as pointers

f, err := p.Lookup("Greet")
if err != nil {
	log.Fatal(err)
}
greet := f.(func(string) string) // functions come back as func values
fmt.Println(greet("gopher"))     // hi, gopher`),
    "### Documented limitations (package docs, Go 1.27)",
    "- Supported only on **Linux, FreeBSD and macOS**, and only with **cgo** enabled: on other systems, or with `CGO_ENABLED=0`, `Open` and `Lookup` return `plugin: not implemented`.\n- Host and plugins must be built with **exactly the same toolchain version, build tags and certain flags and environment variables**, and every shared dependency must come from **exactly the same source**. Otherwise loading fails or the program crashes at run time.\n- A plugin is initialized once and **cannot be closed or unloaded**.\n- The race detector supports plugins poorly, and initialization order becomes harder to reason about.\n- Loading code at run time is an attack surface: anyone who can place a `.so` where you load from can run code in your process.",
    "The docs conclude that, in practice, the application and its plugins must all be built together by one person or system, and that at that point it may be simpler to generate a file of blank imports and build one static binary.",
    "### Building and running it for real",
    "The course sandbox runs with cgo off, so the plugin can't be built there. On a Linux machine with a C compiler, the two programs above build and run like this (recorded with Go 1.27.5 on linux/amd64; the plugin and host are separate modules in sibling directories):",
    fence(`$ cd greeter && go build -buildmode=plugin -o ../host/greeter.so .
$ cd ../host && go run .
hi, gopher`, 'text'),
    "With cgo disabled (`CGO_ENABLED=0`, as in the sandbox or a typical static-binary build), the build fails immediately:",
    fence(`$ CGO_ENABLED=0 go build -buildmode=plugin -o greeter.so .
-buildmode=plugin requires external (cgo) linking, but cgo is not enabled`, 'text'),
  ),
  deepDive: md(
    "### Compile-time registration in the standard library",
    "`database/sql` defines `sql.Register(name, driver)`. Each driver package calls it from `init`, and programs pick drivers with a **blank import**: `import _ \"github.com/lib/pq\"`. The `image` package does the same for formats (`import _ \"image/png\"` makes `image.Decode` understand PNG). The registry panics on duplicate names, because two packages claiming one name is a build mistake that should fail loudly at startup.",
    "To make the set of extensions configurable without editing code, **generate** the import file: a tiny generator reads a list of modules and writes `plugins_gen.go` containing blank imports, then `go build` produces one static binary. This is how several Go projects with \"plugins\" (for example, Caddy's module system and its `xcaddy` builder) work.",
    "### Out-of-process plugins",
    "The plugin is its own executable. The host starts it with `os/exec`, and they talk over stdin/stdout, a Unix socket or gRPC. You gain crash isolation (a panicking plugin doesn't kill the host), independent builds and versions, plugins in any language, and the ability to restart or upgrade them. You pay for serialization and process management. HashiCorp's `go-plugin` library (used by Terraform providers) is a widely used implementation of this design.",
    fence(`cmd := exec.CommandContext(ctx, "./exporter-plugin")
stdin, _ := cmd.StdinPipe()
stdout, _ := cmd.StdoutPipe()
if err := cmd.Start(); err != nil {
	return err
}
enc, dec := json.NewEncoder(stdin), json.NewDecoder(stdout)
enc.Encode(Request{Op: "export", Data: data}) // one JSON message per line
var resp Response
err := dec.Decode(&resp)`),
    "### WebAssembly and interpreters",
    "For **untrusted** extensions (user-submitted rules, multi-tenant scripting), run them in a sandbox: compile them to WebAssembly and execute them with a pure-Go Wasm runtime, or embed an interpreter (Lua, Starlark, CEL). These bound what extension code can touch and work without cgo. Go itself can also *produce* Wasm (`GOOS=wasip1 GOARCH=wasm`) and, since Go 1.24, export functions to a Wasm host with `//go:wasmexport`.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"fmt"
	"maps"
	"slices"
	"strings"
	"sync"
)

// Exporter is the extension point. In a real program it lives in its own
// package, and each implementation lives in a package that registers itself.
type Exporter interface {
	Export(data map[string]int) string
}

var (
	mu        sync.RWMutex
	exporters = map[string]func() Exporter{}
)

// Register is called from the init functions of implementation packages.
func Register(name string, factory func() Exporter) {
	mu.Lock()
	defer mu.Unlock()
	if _, dup := exporters[name]; dup {
		panic("exporter: Register called twice for " + name)
	}
	exporters[name] = factory
}

func New(name string) (Exporter, error) {
	mu.RLock()
	defer mu.RUnlock()
	f, ok := exporters[name]
	if !ok {
		return nil, fmt.Errorf("exporter: unknown %q (have %v)", name, names())
	}
	return f(), nil
}

func names() []string {
	return slices.Sorted(maps.Keys(exporters))
}

// ---- "package csvexport" ----

type csvExporter struct{}

func (csvExporter) Export(data map[string]int) string {
	var b strings.Builder
	for _, k := range slices.Sorted(maps.Keys(data)) {
		fmt.Fprintf(&b, "%s,%d\\n", k, data[k])
	}
	return b.String()
}

func init() { Register("csv", func() Exporter { return csvExporter{} }) }

// ---- "package jsonexport" ----

type jsonExporter struct{}

func (jsonExporter) Export(data map[string]int) string {
	var parts []string
	for _, k := range slices.Sorted(maps.Keys(data)) {
		parts = append(parts, fmt.Sprintf("%q:%d", k, data[k]))
	}
	return "{" + strings.Join(parts, ",") + "}\\n"
}

func init() { Register("json", func() Exporter { return jsonExporter{} }) }

func main() {
	data := map[string]int{"requests": 120, "errors": 3}
	for _, name := range []string{"csv", "json", "xml"} {
		e, err := New(name)
		if err != nil {
			fmt.Println(err)
			continue
		}
		fmt.Print(e.Export(data))
	}
}`,
    expectedOutput: `errors,3
requests,120
{"errors":3,"requests":120}
exporter: unknown "xml" (have [csv json])`,
  },
  walkthrough: [
    { lines: [11, 20], text: "The extension point is an interface plus a registry of **factories** keyed by name. A real program puts this in its own package (say `exporter`)." },
    { lines: [22, 30], text: "`Register` panics on duplicates, like `sql.Register`. Registration happens during program initialization, so a conflict shows up immediately at startup, never in the middle of a request." },
    { lines: [32, 44], text: "`New` looks a name up and builds a fresh instance. The error lists the available names, which makes misconfiguration easy to diagnose." },
    { lines: [46, 72], text: "Two implementations, each registering itself in an `init` function. In a real layout these are separate packages, and `main` selects them with `import _ \"example.com/app/exporter/csvexport\"`. Leaving out an import leaves that exporter out of the binary." },
    { lines: [74, 84], text: "`main` picks implementations by name, as a config file or flag would. All `init` functions ran before `main`, so both exporters are registered; `xml` isn't." },
  ],
  mistakes: [
    {
      title: 'Asserting the wrong type on a plugin variable',
      wrong: `v, _ := p.Lookup("Greeting")
s := v.(string) // panics`,
      right: `v, _ := p.Lookup("Greeting")
s := *v.(*string)`,
      explanation: "`Lookup` returns a **pointer** for exported variables (so the host can modify them) and a func value for functions. Asserting the plain type panics with `interface conversion: plugin.Symbol is *string, not string`.",
    },
    {
      title: 'Building host and plugin separately',
      wrong: `# CI builds the host with Go 1.27.4 on Monday;
# a team builds its plugin with Go 1.27.5 and a newer dependency on Friday.`,
      right: `# Build host and all plugins in one pipeline, same toolchain,
# same go.sum, same flags. Or avoid package plugin entirely.`,
      explanation: "`plugin.Open` refuses plugins built against different versions of shared packages (with an error like `plugin was built with a different version of package …`), and mismatched toolchains or flags can crash at run time. If teams need to ship plugins independently, use out-of-process plugins instead.",
    },
    {
      title: 'Expecting to unload or reload a plugin',
      wrong: `p, _ := plugin.Open("rules.so")
// ...later, after rebuilding rules.so:
p, _ = plugin.Open("rules.so") // "reload"`,
      right: `// Restart the process, or run rules out of process
// (subprocess / Wasm) so they can be replaced at run time.`,
      explanation: "A plugin cannot be closed, and opening an already-opened path returns the existing `*Plugin`, so this \"reload\" silently keeps the old code. Hot reloading needs a design where the extension lives in a separate process or sandbox.",
    },
    {
      title: 'Silent duplicate registration',
      wrong: `func Register(name string, f Factory) {
	registry[name] = f // second package silently wins
}`,
      right: `func Register(name string, f Factory) {
	if _, dup := registry[name]; dup {
		panic("Register called twice for " + name)
	}
	registry[name] = f
}`,
      explanation: "Which `init` runs last depends on import order, so a silent overwrite makes behavior depend on an unrelated import. Panic on duplicates, as `database/sql` and `encoding/gob` do.",
    },
  ],
  bestPractices: [
    "Default to compile-time registration: an interface, a registry, `init` + blank imports, one static binary.",
    "Use out-of-process plugins when extensions are built and versioned independently or must not crash the host.",
    "Use WebAssembly or an embedded interpreter for untrusted extensions.",
    "If you must use package `plugin`, build the host and all plugins together with one toolchain and one `go.sum`, on Linux, FreeBSD or macOS with cgo.",
    "Make registries panic on duplicate names and report the available names on lookup failure.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'Which statement about package `plugin` is true in Go 1.27?',
      options: [
        'Plugins can be unloaded with `p.Close()` to free memory',
        'It works on every platform Go supports, including Windows',
        'Host and plugins must be built with the same toolchain and the same versions of shared dependencies',
        'Plugins run in a separate process, so a panic can\'t crash the host',
      ],
      answer: 2,
      explanation: "The package docs require lock-step builds. There is no `Close`, it works only on Linux, FreeBSD and macOS (with cgo), and a plugin runs **inside** the host process.",
    },
    {
      kind: 'mcq',
      prompt: 'A plugin declares `var Limit int`. What does `p.Lookup("Limit")` return?',
      options: [
        'An `int` holding the current value',
        'A `plugin.Symbol` holding an `*int`',
        'A `reflect.Value`',
        'A `func() int` getter',
      ],
      answer: 1,
      explanation: "Exported variables are returned as pointers, so `*sym.(*int) = 10` changes the plugin's variable.",
    },
    {
      kind: 'findbug',
      prompt: 'This program is meant to support PNG input, but `image.Decode` returns `image: unknown format` for PNG files. Click the line to fix.',
      code: `package main

import (
	"fmt"
	"image"
	"os"
)

func main() {
	f, _ := os.Open("photo.png")
	defer f.Close()
	_, format, err := image.Decode(f)
	fmt.Println(format, err)
}`,
      bugLines: [3, 4, 5, 6, 7],
      explanation: "Image formats register themselves with `image` in their package `init`. Nothing imports `image/png`, so no PNG decoder is registered. Add the blank import `_ \"image/png\"` to the import block.",
    },
    {
      kind: 'mcq',
      prompt: 'A SaaS product wants customers to upload their own data-transformation code. Which design fits best?',
      options: [
        'Package plugin: customers upload .so files',
        'Compile-time registration: rebuild the service for each customer',
        'Run customer code in a sandbox, such as a WebAssembly runtime or an embedded interpreter, with strict resource limits',
        'Load customer Go source with go/parser and call it via reflection',
      ],
      answer: 2,
      explanation: "Customer code is untrusted. A `.so` would run with full access to your process (and needs lock-step builds). A Wasm or interpreter sandbox limits what the code can reach. Parsing Go source doesn't execute it.",
    },
  ],
  exercises: [
    {
      id: 'l6-plugins-ex1',
      title: 'A filter registry',
      kind: 'complete',
      difficulty: 'easy',
      prompt: md(
        "Implement the registry that compile-time \"plugins\" register into. `Registry`'s zero value must be usable.",
        "- `Register(name, f)` panics if `name` is empty, `f` is nil, or `name` is already registered. A rejected duplicate must not replace the original.\n- `Lookup(name)` returns the filter and whether it exists.\n- `Names()` returns all names, **sorted**.\n- All three must be safe for concurrent use (use the `mu` field).",
      ),
      starter: `package main

import (
	"fmt"
	"strings"
	"sync"
)

// Filter transforms a line of text.
type Filter func(string) string

// Registry holds named filters. The zero value is ready to use.
type Registry struct {
	mu      sync.RWMutex
	filters map[string]Filter
}

// Register adds f under name. It panics if name is empty, f is nil,
// or name is already registered (like database/sql.Register).
func (r *Registry) Register(name string, f Filter) {
	// TODO: validate, lock, create the map if needed, reject duplicates.
}

// Lookup returns the filter registered under name.
func (r *Registry) Lookup(name string) (Filter, bool) {
	// TODO
	return nil, false
}

// Names returns the registered names in sorted order.
func (r *Registry) Names() []string {
	// TODO
	return nil
}

func main() {
	var r Registry
	r.Register("upper", strings.ToUpper)
	r.Register("trim", strings.TrimSpace)
	f, _ := r.Lookup("upper")
	fmt.Println(f("hello"), r.Names())
}`,
      solution: `package main

import (
	"fmt"
	"maps"
	"slices"
	"strings"
	"sync"
)

// Filter transforms a line of text.
type Filter func(string) string

// Registry holds named filters. The zero value is ready to use.
type Registry struct {
	mu      sync.RWMutex
	filters map[string]Filter
}

// Register adds f under name. It panics if name is empty, f is nil,
// or name is already registered (like database/sql.Register).
func (r *Registry) Register(name string, f Filter) {
	if name == "" || f == nil {
		panic("filters: Register with empty name or nil filter")
	}
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.filters == nil {
		r.filters = make(map[string]Filter)
	}
	if _, dup := r.filters[name]; dup {
		panic("filters: Register called twice for " + name)
	}
	r.filters[name] = f
}

// Lookup returns the filter registered under name.
func (r *Registry) Lookup(name string) (Filter, bool) {
	r.mu.RLock()
	defer r.mu.RUnlock()
	f, ok := r.filters[name]
	return f, ok
}

// Names returns the registered names in sorted order.
func (r *Registry) Names() []string {
	r.mu.RLock()
	defer r.mu.RUnlock()
	return slices.Sorted(maps.Keys(r.filters))
}

func main() {
	var r Registry
	r.Register("upper", strings.ToUpper)
	r.Register("trim", strings.TrimSpace)
	f, _ := r.Lookup("upper")
	fmt.Println(f("hello"), r.Names())
}`,
      hints: [
        "In `Register`, validate first, then `r.mu.Lock()` and create `r.filters` with `make` if it is nil.",
        "Check `if _, dup := r.filters[name]; dup { panic(...) }` before storing.",
        "`slices.Sorted(maps.Keys(r.filters))` returns the sorted names (add the `maps` and `slices` imports).",
      ],
      check: { type: 'test', testCode: `package main

import (
	"slices"
	"strings"
	"testing"
)

func mustPanic(t *testing.T, what string, f func()) {
	t.Helper()
	defer func() {
		if recover() == nil {
			t.Errorf("%s: expected a panic", what)
		}
	}()
	f()
}

func TestRegistry(t *testing.T) {
	var r Registry
	r.Register("upper", strings.ToUpper)
	r.Register("lower", strings.ToLower)
	r.Register("trim", strings.TrimSpace)

	f, ok := r.Lookup("trim")
	if !ok || f("  go  ") != "go" {
		t.Fatalf(\`Lookup("trim") did not return the trim filter\`)
	}
	if _, ok := r.Lookup("missing"); ok {
		t.Fatal(\`Lookup("missing") reported ok\`)
	}
	if got, want := r.Names(), []string{"lower", "trim", "upper"}; !slices.Equal(got, want) {
		t.Fatalf("Names() = %v, want %v", got, want)
	}

	mustPanic(t, "duplicate name", func() { r.Register("upper", strings.ToLower) })
	mustPanic(t, "empty name", func() { r.Register("", strings.ToLower) })
	mustPanic(t, "nil filter", func() { r.Register("nil", nil) })
	if g, _ := r.Lookup("upper"); g("a") != "A" {
		t.Fatal("a rejected duplicate replaced the original filter")
	}
}` },
      expectedOutputDescription: '`TestRegistry` passes.',
    },
  ],
  summary: [
    'Package plugin loads .so files built with -buildmode=plugin; Lookup returns pointers to variables and func values.',
    'It works only on Linux, FreeBSD and macOS with cgo, needs lock-step builds, and plugins can never be unloaded.',
    'Most Go programs extend themselves at compile time: init registration plus blank imports, one static binary.',
    'Out-of-process plugins give isolation and independent releases; Wasm or interpreters sandbox untrusted code.',
  ],
  furtherReading: [
    { title: 'Package plugin (read the Warnings section)', url: 'https://pkg.go.dev/plugin', kind: 'package' },
    { title: 'Package database/sql: Register', url: 'https://pkg.go.dev/database/sql#Register', kind: 'package' },
    { title: 'Package image: RegisterFormat', url: 'https://pkg.go.dev/image#RegisterFormat', kind: 'package' },
    { title: 'Command go: build modes', url: 'https://pkg.go.dev/cmd/go#hdr-Build_modes', kind: 'official' },
    { title: 'hashicorp/go-plugin', url: 'https://github.com/hashicorp/go-plugin', kind: 'repo' },
  ],
  thinking: {
    model:
      'Extensibility is a question of where the boundary sits: inside the binary at build time (registration), inside the process at run time (package plugin), or outside the process (subprocess, RPC, Wasm). The further out the boundary, the more isolation and independent releases you get, paid for with serialization and latency.',
    questions: [
      'Who writes the extensions: our team, trusted partners, or untrusted users?',
      'Must extensions ship on their own schedule, or can we rebuild the binary?',
      'What happens to the host when an extension crashes, leaks memory or hangs?',
      'Which platforms do we run on, and is cgo available there?',
      'How hot is the call path between host and extension?',
    ],
    approach: [
      'Define the extension contract first: a small Go interface, or an RPC or Wasm interface.',
      'Default to compile-time registration (init plus a blank import) when you control the builds.',
      'Move to subprocess plugins over RPC when extensions need independent releases or crash isolation.',
      'Use Wasm or an embedded interpreter when extension code is untrusted and must be sandboxed.',
      'Consider package plugin only on Linux, FreeBSD or macOS with cgo, lock-step builds and no need to unload.',
    ],
    rulesOfThumb: [
      'If you can rebuild the binary, use registration: one static binary with full type checking.',
      'Panic on duplicate registration names, as database/sql does, so silent overrides cannot happen.',
      'Untrusted code never runs inside your process; isolate or sandbox it.',
      'With package plugin, host and plugins share one toolchain and dependency set, so treat them as one deployable unit.',
    ],
    misconceptions: [
      {
        myth: "Package plugin is Go's normal way to add extensions.",
        reality: 'Its own documentation warns against it; most Go projects use compile-time registration or out-of-process plugins.',
      },
      {
        myth: 'A loaded plugin can be reloaded to update it.',
        reality: 'Plugins can never be unloaded; updating one means restarting the process.',
      },
    ],
    models: ['boundaries-and-contracts', 'blast-radius', 'reversible-decisions'],
  },
}
