import type { ReferenceSection } from '../types/content.ts'

/**
 * Quick reference. Every Go snippet is either a complete program (compiled and vetted
 * with Go 1.27) or a fragment that is syntactically valid inside a function body or at
 * package level. Shell snippets live in the "go command" section only.
 */
export const reference: ReferenceSection[] = [
  // ---------------------------------------------------------------------------
  {
    id: 'syntax',
    title: 'Syntax',
    items: [
      {
        title: 'Program skeleton',
        code: `package main

import (
	"fmt"
	"os"
)

func main() {
	if len(os.Args) < 2 {
		fmt.Println("usage: hello NAME")
		os.Exit(2)
	}
	fmt.Printf("Hello, %s!\\n", os.Args[1])
}`,
        description: 'An executable is `package main` with a `func main()`. Imports are per file; an unused import is a compile error.',
      },
      {
        title: 'Variables and constants',
        code: `var count int            // zero value: 0
var name = "gopher"      // type inferred: string
x, y := 1, 2.5           // short declaration (inside functions only)
const Pi = 3.14159       // untyped constant
const (
	KB = 1 << (10 * (iota + 1)) // 1024
	MB                          // 1048576
)
_ = count`,
        description: 'Every variable starts at its [zero value](https://go.dev/ref/spec#The_zero_value). `:=` declares at least one new variable on its left. `iota` counts from 0 in each `const` block.',
      },
      {
        title: 'Basic types',
        code: `var (
	b  bool    = true
	s  string  = "héllo"  // immutable UTF-8 bytes
	r  rune    = 'é'      // alias for int32: a Unicode code point
	by byte    = 'A'      // alias for uint8
	i  int     = -42      // 32 or 64 bits, platform word size
	u  uint64  = 1 << 63
	f  float64 = 0.1
	c  complex128 = 1 + 2i
)
n := float64(i) * f // conversions are always explicit`,
        description: '`len(s)` counts bytes, not characters; use `utf8.RuneCountInString(s)` or `for range s` for runes.',
      },
      {
        title: 'Composite literals',
        code: `arr := [3]int{1, 2, 3}             // array: length is part of the type
sl := []string{"a", "b"}            // slice
m := map[string]int{"go": 2009}     // map
p := Point{X: 1, Y: 2}              // struct (keyed fields)
pp := &Point{X: 3}                  // pointer to a new struct
grid := [][]int{{1, 2}, {3, 4}}     // nested; inner type elided`,
        description: 'Prefer keyed struct literals: they survive field reordering and additions.',
      },
      {
        title: 'Control flow',
        code: `if v, err := strconv.Atoi(s); err != nil {
	return err
} else if v > 10 {
	fmt.Println("big")
}

switch day {
case "sat", "sun":
	fmt.Println("weekend")
default:
	fmt.Println("weekday")
}

for i := 0; i < 3; i++ {}   // classic
for n < 100 { n *= 2 }      // while
for {                        // forever
	break
}
for i := range 5 {}          // range over int (Go 1.22+)
for i, v := range items {}   // index and copy of element
for k, v := range m {}       // map order is unspecified
for i, r := range "héllo" {} // byte offset and rune`,
        description: 'Go has one loop keyword. `switch` cases do not fall through unless you write `fallthrough`. Since Go 1.22 each loop iteration gets fresh loop variables.',
      },
      {
        title: 'Functions',
        code: `func divide(a, b float64) (float64, error) {
	if b == 0 {
		return 0, errors.New("division by zero")
	}
	return a / b, nil
}

func sum(nums ...int) (total int) { // variadic + named result
	for _, n := range nums {
		total += n
	}
	return total
}

func counter() func() int { // closure captures n
	n := 0
	return func() int { n++; return n }
}`,
        description: 'Arguments are passed by value. Call a variadic with a slice using `sum(xs...)`.',
      },
      {
        title: 'Structs, methods and embedding',
        code: `type Point struct{ X, Y float64 }

func (p Point) Dist() float64 { return math.Hypot(p.X, p.Y) } // value receiver
func (p *Point) Scale(k float64) { p.X *= k; p.Y *= k }      // pointer receiver mutates

type Named struct {
	Point        // embedded: fields and methods are promoted
	Name  string \`json:"name"\`
}`,
        description: 'Use a pointer receiver when the method mutates the receiver or the struct is large; keep receivers consistent per type.',
      },
      {
        title: 'Interfaces',
        code: `type Shape interface {
	Area() float64
}

type Square struct{ Side float64 }

func (s Square) Area() float64 { return s.Side * s.Side }

var _ Shape = Square{} // compile-time check: Square implements Shape`,
        description: 'Satisfaction is implicit: any type with the methods implements the interface. Keep interfaces small and define them where they are consumed.',
      },
      {
        title: 'Pointers',
        code: `x := 10
p := &x       // p is *int
*p = 20       // x is now 20
q := new(int) // pointer to a zero int
r := new(42)  // Go 1.26+: new accepts an expression; *r == 42
_, _ = q, r`,
        description: 'No pointer arithmetic (outside `unsafe`). Taking the address of a local is safe: escape analysis moves it to the heap if needed.',
      },
      {
        title: 'defer, panic, recover',
        code: `func safeDiv(a, b int) (q int, err error) {
	defer func() {
		if r := recover(); r != nil {
			err = fmt.Errorf("recovered: %v", r)
		}
	}()
	return a / b, nil
}`,
        description: 'Deferred calls run LIFO when the function returns; their arguments are evaluated at the `defer` statement. `recover` only works inside a deferred function.',
      },
    ],
  },
  // ---------------------------------------------------------------------------
  {
    id: 'go-command',
    title: 'The go command',
    items: [
      {
        title: 'Build and run',
        code: `go run .                     # compile and run the package in this directory
go build -o bin/app ./cmd/app  # build an executable
go install example.com/tool@latest  # build + install into $GOBIN (or $GOPATH/bin)
go build -race ./...           # build with the race detector
go build -trimpath -ldflags="-s -w -X main.version=1.2.3" .
GOOS=linux GOARCH=arm64 go build .   # cross-compile
go env GOPATH GOROOT GOMODCACHE  # inspect configuration`,
        description: '`./...` matches every package under the current directory.',
      },
      {
        title: 'Modules (go mod)',
        code: `go mod init example.com/myapp   # create go.mod
go get github.com/google/go-cmp@latest  # add or upgrade a dependency
go get example.com/dep@none     # remove a dependency
go get -tool golang.org/x/tools/cmd/stringer  # track a tool (Go 1.24+)
go tool stringer -type=Color    # run a tracked tool
go mod tidy                     # add missing, drop unused requirements
go mod why -m golang.org/x/text # why is this module needed?
go mod graph                    # requirement graph
go mod verify                   # check the module cache against go.sum
go mod download                 # prefetch into the module cache
go list -m -u all               # list modules with available upgrades`,
        description: '`go.mod` declares the module path, the `go` version and requirements; `go.sum` holds checksums and must be committed.',
      },
      {
        title: 'Workspaces (go work)',
        code: `go work init ./api ./shared   # create go.work using two local modules
go work use ./worker          # add another module
go work sync                  # push the workspace build list back to modules`,
        description: 'Use workspaces to develop several modules together locally. Usually `go.work` is not committed for library repos.',
      },
      {
        title: 'Testing (go test)',
        code: `go test ./...                       # all packages
go test -v -run 'TestParse/empty' ./parser  # one subtest
go test -race -count=1 ./...        # race detector, bypass the test cache
go test -cover -coverprofile=c.out ./... && go tool cover -html=c.out
go test -bench=. -benchmem -run='^$' # benchmarks only
go test -fuzz=FuzzParse -fuzztime=30s ./parser
go test -shuffle=on -failfast ./...`,
        description: '`-count=1` disables cached results. Since Go 1.27 `go test` also runs the `stdversion` vet check.',
      },
      {
        title: 'Formatting, vetting, fixing',
        code: `gofmt -l -w .        # format files in place, list changed ones
go fmt ./...         # gofmt -l -w on packages
go vet ./...         # static checks: printf args, copied locks, unreachable code...
go fix ./...         # apply modernizers (rewritten in Go 1.26)
go fix -diff ./...   # preview fixes as a diff
go tool fix help     # list available fixers`,
        description: 'Run `gofmt` and `go vet` in CI. `go fix` updates code to newer idioms and APIs without changing behavior.',
      },
      {
        title: 'Documentation (go doc)',
        code: `go doc strings.Cut        # one symbol
go doc -all net/http      # whole package
go doc -src sync.Once.Do  # show source
go doc -ex bytes          # list examples (Go 1.27)
go doc example.com/pkg@v1.2.3  # a specific version (Go 1.27)
go doc -http              # browse docs locally in a browser`,
      },
      {
        title: 'Profiling and diagnostics',
        code: `go test -cpuprofile cpu.out -memprofile mem.out -bench=. ./...
go tool pprof -http=localhost:8080 cpu.out
go tool trace trace.out
go build -gcflags=-m ./...   # print escape-analysis and inlining decisions
go version -m ./bin/app       # embedded module and build info`,
      },
    ],
  },
  // ---------------------------------------------------------------------------
  {
    id: 'stdlib',
    title: 'Standard library essentials',
    items: [
      {
        title: 'fmt',
        code: `fmt.Println("a", 1)               // spaces between operands, newline
fmt.Printf("%d %s %q %v\\n", 42, "s", "q", []int{1})
fmt.Printf("%+v %#v %T\\n", p, p, p) // fields, Go syntax, type
fmt.Printf("%5.2f|%-6s|%06d\\n", 3.14159, "go", 42)
s := fmt.Sprintf("%x", 255)         // "ff"
err := fmt.Errorf("load %s: %w", name, err) // wrap with %w`,
        description: 'Common verbs: `%v` default, `%+v` with field names, `%#v` Go syntax, `%T` type, `%q` quoted, `%x` hex, `%p` pointer, `%%` percent.',
      },
      {
        title: 'strings',
        code: `strings.Contains("seafood", "foo")     // true
strings.Split("a,b,c", ",")            // ["a" "b" "c"]
strings.Fields(" a  b ")               // ["a" "b"]
strings.TrimSpace("  hi \\n")           // "hi"
strings.ToUpper("go")                  // "GO"
before, after, ok := strings.Cut("k=v", "=")
dir, file, _ := strings.CutLast("a/b/c", "/") // Go 1.27: "a/b", "c"
var b strings.Builder
b.WriteString("efficient ")
b.WriteString("concatenation")
for line := range strings.Lines("a\\nb\\n") { _ = line } // Go 1.24 iterator`,
        description: 'Strings are immutable; build large strings with `strings.Builder`. Byte-slice equivalents live in `bytes`.',
      },
      {
        title: 'strconv',
        code: `n, err := strconv.Atoi("42")
s := strconv.Itoa(42)
f, err := strconv.ParseFloat("3.14", 64)
b, err := strconv.ParseBool("true")
i, err := strconv.ParseInt("ff", 16, 64)  // base 16, 64-bit
q := strconv.Quote("hi\\n")                // "\\"hi\\\\n\\""`,
        description: 'Parse errors are `*strconv.NumError`; check them with `errors.Is(err, strconv.ErrRange)` or `strconv.ErrSyntax`.',
      },
      {
        title: 'errors',
        code: `var ErrNotFound = errors.New("not found")        // sentinel
err := fmt.Errorf("get user %d: %w", id, ErrNotFound) // wrap
errors.Is(err, ErrNotFound)                       // walks the chain
var pe *fs.PathError
if errors.As(err, &pe) { fmt.Println(pe.Path) }  // extract a type
if pe, ok := errors.AsType[*fs.PathError](err); ok { _ = pe } // Go 1.26
joined := errors.Join(err1, err2)                 // multiple errors
errors.Unwrap(err)                                // one level`,
      },
      {
        title: 'os',
        code: `data, err := os.ReadFile("config.json")
err = os.WriteFile("out.txt", data, 0o644)
f, err := os.Open("in.txt")            // read-only
f, err = os.Create("out.txt")          // truncate or create
defer f.Close()
entries, err := os.ReadDir(".")
err = os.MkdirAll("a/b/c", 0o755)
v, ok := os.LookupEnv("HOME")
os.Exit(1) // skips deferred calls`,
        description: '`errors.Is(err, fs.ErrNotExist)` tests for a missing file. `os.Root` (Go 1.24) confines file access to one directory tree.',
      },
      {
        title: 'io',
        code: `type Reader interface { Read(p []byte) (n int, err error) }
type Writer interface { Write(p []byte) (n int, err error) }

n, err := io.Copy(dst, src)                // stream until EOF
all, err := io.ReadAll(r)                  // whole stream into memory
lr := io.LimitReader(r, 1<<20)             // cap at 1 MiB
mw := io.MultiWriter(os.Stdout, logFile)   // tee
pr, pw := io.Pipe()                        // synchronous in-memory pipe`,
        description: '`Read` may return `n > 0` together with an error; process the bytes first. End of stream is the sentinel `io.EOF`.',
      },
      {
        title: 'bufio',
        code: `sc := bufio.NewScanner(os.Stdin)
for sc.Scan() {
	line := sc.Text()
	_ = line
}
if err := sc.Err(); err != nil {
	log.Fatal(err)
}

w := bufio.NewWriter(os.Stdout)
defer w.Flush() // buffered output must be flushed
fmt.Fprintln(w, "fast output")`,
        description: '`Scanner` lines are limited to 64 KiB by default; raise it with `sc.Buffer(buf, max)`.',
      },
      {
        title: 'time',
        code: `start := time.Now()
elapsed := time.Since(start)
d := 1500 * time.Millisecond               // Duration
t, err := time.Parse(time.RFC3339, "2026-12-23T10:00:00Z")
s := t.Format("2006-01-02 15:04")          // layout uses the reference time
tomorrow := t.AddDate(0, 0, 1)
ticker := time.NewTicker(time.Second)
defer ticker.Stop()
select {
case <-time.After(2 * time.Second):
case <-ticker.C:
}`,
        description: 'Layouts are written with the reference time `Mon Jan 2 15:04:05 MST 2006`. Compare instants with `t.Equal`, not `==`.',
      },
      {
        title: 'encoding/json',
        code: `type User struct {
	ID    int       \`json:"id"\`
	Name  string    \`json:"name"\`
	Email string    \`json:"email,omitempty"\`
	Pass  string    \`json:"-"\`
	Tags  []string  \`json:"tags,omitzero"\`
}

b, err := json.Marshal(u)
err = json.Unmarshal(b, &u)

dec := json.NewDecoder(r.Body)   // streaming
dec.DisallowUnknownFields()
err = dec.Decode(&u)
err = json.NewEncoder(w).Encode(u)`,
        description: 'Only exported fields are encoded. In Go 1.27 `encoding/json` is backed by the new `encoding/json/v2` implementation; the v1 API keeps its behavior.',
      },
      {
        title: 'net/http',
        code: `mux := http.NewServeMux()
mux.HandleFunc("GET /users/{id}", func(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id") // Go 1.22 pattern wildcards
	w.Header().Set("Content-Type", "application/json")
	fmt.Fprintf(w, \`{"id":%q}\`, id)
})
srv := &http.Server{Addr: ":8080", Handler: mux, ReadHeaderTimeout: 5 * time.Second}
log.Fatal(srv.ListenAndServe())

client := &http.Client{Timeout: 10 * time.Second}
resp, err := client.Get("https://example.com")
if err != nil { return err }
defer resp.Body.Close()`,
        description: 'Always close response bodies and set client timeouts; the zero `http.Client` has no timeout.',
      },
      {
        title: 'context',
        code: `ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
defer cancel()                         // always release resources
req, err := http.NewRequestWithContext(ctx, "GET", url, nil)

select {
case <-ctx.Done():
	return ctx.Err() // context.Canceled or context.DeadlineExceeded
case v := <-results:
	_ = v
}`,
        description: 'Pass `ctx` as the first parameter, never store it in a struct. Use context values only for request-scoped data, not optional parameters.',
      },
      {
        title: 'sync',
        code: `var mu sync.Mutex
mu.Lock()
counter++
mu.Unlock()

var wg sync.WaitGroup
for _, url := range urls {
	wg.Go(func() { fetch(url) }) // Go 1.25: Add + go + Done
}
wg.Wait()

var once sync.Once
once.Do(initConfig)
loadConfig := sync.OnceValue(func() Config { return parse() }) // Go 1.21`,
        description: 'Never copy a `Mutex` or `WaitGroup` after first use (`go vet` reports this). `RWMutex` helps only for read-heavy workloads.',
      },
      {
        title: 'slices and maps',
        code: `s := []int{3, 1, 2}
slices.Sort(s)                       // [1 2 3]
i, found := slices.BinarySearch(s, 2)
slices.Contains(s, 3)                // true
idx := slices.Index(s, 3)
c := slices.Clone(s)
s = slices.DeleteFunc(s, func(v int) bool { return v%2 == 0 })
slices.SortFunc(people, func(a, b Person) int { return cmp.Compare(a.Age, b.Age) })

keys := slices.Sorted(maps.Keys(m))  // deterministic key order (Go 1.23)
m2 := maps.Clone(m)
maps.DeleteFunc(m2, func(k string, v int) bool { return v == 0 })`,
        description: 'Generic helpers added in Go 1.21; iterator-based `maps.Keys`/`maps.Values`/`slices.Collect` arrived in Go 1.23.',
      },
      {
        title: 'log/slog',
        code: `logger := slog.New(slog.NewJSONHandler(os.Stderr, &slog.HandlerOptions{Level: slog.LevelDebug}))
slog.SetDefault(logger)
slog.Info("request", "method", r.Method, "path", r.URL.Path, "status", 200)
logger.With("request_id", rid).Error("db failed", "err", err)
slog.LogAttrs(ctx, slog.LevelWarn, "slow", slog.Duration("took", d))`,
        description: 'Structured logging in the standard library since Go 1.21. Use `TextHandler` for humans, `JSONHandler` for machines.',
      },
      {
        title: 'testing',
        code: `func TestAdd(t *testing.T) {
	if got := Add(2, 3); got != 5 {
		t.Errorf("Add(2, 3) = %d, want 5", got)
	}
}

func BenchmarkAdd(b *testing.B) {
	for b.Loop() { // Go 1.24
		Add(2, 3)
	}
}`,
        description: 'Tests live in `*_test.go`. `t.Errorf` records failure and continues; `t.Fatalf` stops the test. Helpers: `t.Helper`, `t.Cleanup`, `t.TempDir`, `t.Context` (Go 1.24).',
      },
    ],
  },
  // ---------------------------------------------------------------------------
  {
    id: 'patterns',
    title: 'Common patterns',
    items: [
      {
        title: 'Comma-ok idiom',
        code: `v, ok := m["key"]       // map lookup: ok is false if missing
s, ok := x.(string)     // type assertion without panic
v, ok = <-ch            // ok is false once ch is closed and drained`,
      },
      {
        title: 'Constructor function',
        code: `type Server struct {
	addr    string
	timeout time.Duration
}

func NewServer(addr string) *Server {
	return &Server{addr: addr, timeout: 30 * time.Second}
}`,
        description: 'Go has no constructors; `NewT` functions set defaults and validate. Prefer making the zero value useful when possible.',
      },
      {
        title: 'Functional options',
        code: `type Option func(*Server)

func WithTimeout(d time.Duration) Option {
	return func(s *Server) { s.timeout = d }
}

func New(addr string, opts ...Option) *Server {
	s := &Server{addr: addr, timeout: 30 * time.Second}
	for _, o := range opts {
		o(s)
	}
	return s
}`,
        description: 'Useful for APIs with many optional settings. For a handful of options a `Config` struct is simpler.',
      },
      {
        title: 'Accept interfaces, return structs',
        code: `type Store interface {
	Get(ctx context.Context, id string) (User, error)
}

type Service struct{ store Store } // consumer defines the small interface

func NewService(s Store) *Service { return &Service{store: s} }`,
        description: 'Depending on a small interface makes the consumer easy to test with a fake.',
      },
      {
        title: 'Set with a map',
        code: `seen := make(map[string]struct{})
seen["a"] = struct{}{}
if _, ok := seen["a"]; ok {
	fmt.Println("dup")
}`,
        description: '`struct{}` takes zero bytes. `map[string]bool` is also fine and reads more simply.',
      },
      {
        title: 'Iterator function (range-over-func)',
        code: `package main

import (
	"fmt"
	"iter"
)

func Count(n int) iter.Seq[int] {
	return func(yield func(int) bool) {
		for i := range n {
			if !yield(i) {
				return
			}
		}
	}
}

func main() {
	for v := range Count(3) {
		fmt.Println(v) // 0, 1, 2
	}
}`,
        description: 'Since Go 1.23 `range` accepts functions of type `func(yield func(V) bool)`. Stop when `yield` returns false.',
      },
      {
        title: 'Enum with iota and String',
        code: `type Color int

const (
	Red Color = iota
	Green
	Blue
)

func (c Color) String() string {
	return [...]string{"Red", "Green", "Blue"}[c]
}`,
        description: '`fmt` calls `String()` automatically. `stringer` (golang.org/x/tools) can generate it.',
      },
      {
        title: 'Defer cleanup right after acquiring',
        code: `f, err := os.Open(path)
if err != nil {
	return err
}
defer f.Close()

mu.Lock()
defer mu.Unlock()`,
      },
    ],
  },
  // ---------------------------------------------------------------------------
  {
    id: 'errors',
    title: 'Error handling',
    items: [
      {
        title: 'Check, wrap, return',
        code: `cfg, err := loadConfig(path)
if err != nil {
	return fmt.Errorf("start server: %w", err)
}`,
        description: 'Handle an error once: either log it or return it with context, not both. Error strings are lowercase with no trailing punctuation.',
      },
      {
        title: 'Sentinel errors',
        code: `var ErrNotFound = errors.New("user: not found")

if errors.Is(err, ErrNotFound) {
	http.Error(w, "not found", http.StatusNotFound)
}`,
        description: 'Compare with `errors.Is`, not `==`, so wrapped errors still match.',
      },
      {
        title: 'Custom error types',
        code: `package main

import (
	"errors"
	"fmt"
)

type ValidationError struct {
	Field string
	Msg   string
}

func (e *ValidationError) Error() string { return e.Field + ": " + e.Msg }

func validate(age int) error {
	if age < 0 {
		return &ValidationError{Field: "age", Msg: "must be >= 0"}
	}
	return nil
}

func main() {
	err := fmt.Errorf("create user: %w", validate(-1))
	var ve *ValidationError
	if errors.As(err, &ve) {
		fmt.Println("bad field:", ve.Field) // bad field: age
	}
	if ve, ok := errors.AsType[*ValidationError](err); ok { // Go 1.26
		fmt.Println(ve.Msg) // must be >= 0
	}
}`,
        description: 'Use a type when callers need data from the error; use a sentinel when they only need identity.',
      },
      {
        title: 'The nil interface trap',
        code: `func find() error {
	var e *ValidationError // nil pointer
	return e               // non-nil error: (type=*ValidationError, value=nil)
}`,
        description: 'An interface is nil only if both its type and value are nil. Return a literal `nil` on success.',
      },
      {
        title: 'Joining errors',
        code: `var errs []error
for _, f := range fields {
	if err := validate(f); err != nil {
		errs = append(errs, err)
	}
}
return errors.Join(errs...) // nil if errs is empty`,
      },
      {
        title: 'panic is for bugs',
        code: `func MustCompile(expr string) *regexp.Regexp {
	re, err := regexp.Compile(expr)
	if err != nil {
		panic("regexp: " + err.Error())
	}
	return re
}`,
        description: 'Return errors for expected failures. `Must*` helpers that panic are for program initialization with constant input.',
      },
    ],
  },
  // ---------------------------------------------------------------------------
  {
    id: 'concurrency',
    title: 'Concurrency',
    items: [
      {
        title: 'Goroutines and channels',
        code: `ch := make(chan int)        // unbuffered: send waits for a receiver
buf := make(chan int, 10)   // buffered: send waits only when full
go func() {
	defer close(ch)         // only the sender closes
	for i := range 3 {
		ch <- i
	}
}()
for v := range ch {         // ends when ch is closed
	fmt.Println(v)
}
_ = buf`,
        description: 'Sending on a closed channel panics; receiving from a closed channel returns the zero value immediately. Operations on a nil channel block forever.',
      },
      {
        title: 'Channel directions',
        code: `func produce(out chan<- int) { out <- 1; close(out) } // send-only
func consume(in <-chan int) { for range in {} }       // receive-only`,
      },
      {
        title: 'select with timeout',
        code: `select {
case msg := <-msgs:
	fmt.Println(msg)
case <-time.After(time.Second):
	fmt.Println("timeout")
case <-ctx.Done():
	return ctx.Err()
default:
	// runs immediately if no case is ready (non-blocking)
}`,
        description: 'If several cases are ready, `select` picks one at random.',
      },
      {
        title: 'Worker pool',
        code: `package main

import (
	"fmt"
	"sync"
)

func main() {
	jobs := make(chan int)
	results := make(chan int)

	var wg sync.WaitGroup
	for range 3 {
		wg.Go(func() {
			for j := range jobs {
				results <- j * j
			}
		})
	}

	go func() {
		for i := 1; i <= 5; i++ {
			jobs <- i
		}
		close(jobs)
	}()
	go func() {
		wg.Wait()
		close(results)
	}()

	sum := 0
	for r := range results {
		sum += r
	}
	fmt.Println(sum) // 55
}`,
        description: 'Close `jobs` to stop workers; close `results` after all workers finish so the consumer loop ends.',
      },
      {
        title: 'errgroup (golang.org/x/sync)',
        code: `g, ctx := errgroup.WithContext(ctx)
g.SetLimit(8)
for _, url := range urls {
	g.Go(func() error { return fetch(ctx, url) })
}
if err := g.Wait(); err != nil { // first error; ctx is canceled for the rest
	return err
}`,
        description: 'Not in the standard library: `go get golang.org/x/sync`.',
      },
      {
        title: 'Mutex-protected type',
        code: `type Counter struct {
	mu sync.Mutex
	n  map[string]int
}

func (c *Counter) Inc(key string) {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.n[key]++
}`,
        description: 'Keep the mutex next to the data it protects and use pointer receivers so the lock is never copied.',
      },
      {
        title: 'Atomics',
        code: `var hits atomic.Int64
hits.Add(1)
fmt.Println(hits.Load())`,
        description: 'Typed atomics (`atomic.Int64`, `atomic.Bool`, `atomic.Pointer[T]`) cannot be misused with plain loads and stores.',
      },
      {
        title: 'Graceful shutdown',
        code: `ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
defer stop()

go func() {
	if err := srv.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
		log.Fatal(err)
	}
}()

<-ctx.Done()
shutdownCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
defer cancel()
if err := srv.Shutdown(shutdownCtx); err != nil {
	log.Printf("shutdown: %v", err)
}`,
      },
      {
        title: 'Rules of thumb',
        description:
          '- Know how every goroutine you start will stop.\n- Run tests with `-race`.\n- Share memory by communicating; use a mutex when it is simpler.\n- Since Go 1.22 closures in loops capture a fresh variable per iteration.\n- A goroutine blocked forever is a leak; Go 1.27 can report them with the `goroutineleak` profile.',
      },
    ],
  },
  // ---------------------------------------------------------------------------
  {
    id: 'testing',
    title: 'Testing',
    items: [
      {
        title: 'Table-driven test with subtests',
        code: `func TestAbs(t *testing.T) {
	tests := []struct {
		name string
		in   int
		want int
	}{
		{"positive", 3, 3},
		{"negative", -3, 3},
		{"zero", 0, 0},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()
			if got := Abs(tt.in); got != tt.want {
				t.Errorf("Abs(%d) = %d, want %d", tt.in, got, tt.want)
			}
		})
	}
}`,
      },
      {
        title: 'Helpers and cleanup',
        code: `func newTestDB(t *testing.T) *DB {
	t.Helper() // report failures at the caller's line
	dir := t.TempDir() // removed automatically
	db, err := Open(filepath.Join(dir, "test.db"))
	if err != nil {
		t.Fatalf("open: %v", err)
	}
	t.Cleanup(func() { db.Close() })
	return db
}`,
      },
      {
        title: 'HTTP handler test',
        code: `func TestHealth(t *testing.T) {
	req := httptest.NewRequest("GET", "/health", nil)
	rec := httptest.NewRecorder()
	healthHandler(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, want 200", rec.Code)
	}
}`,
        description: 'Use `httptest.NewServer` for end-to-end tests against a real listener.',
      },
      {
        title: 'Fuzz test',
        code: `func FuzzReverse(f *testing.F) {
	f.Add("hello")
	f.Fuzz(func(t *testing.T, s string) {
		if got := Reverse(Reverse(s)); got != s {
			t.Errorf("double reverse of %q = %q", s, got)
		}
	})
}`,
        description: 'Run with `go test -fuzz=FuzzReverse`. Failing inputs are saved under `testdata/fuzz` and rerun as regular tests.',
      },
      {
        title: 'Testing concurrent code with synctest',
        code: `func TestTimeout(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		ctx, cancel := context.WithTimeout(t.Context(), time.Hour)
		defer cancel()
		synctest.Sleep(time.Hour) // Go 1.27: fake clock, returns instantly
		if ctx.Err() == nil {
			t.Fatal("expected deadline exceeded")
		}
	})
}`,
        description: '`testing/synctest` (GA in Go 1.25) runs code in a bubble with a fake clock; `synctest.Wait` waits until all bubble goroutines are blocked.',
      },
      {
        title: 'Example test',
        code: `func ExampleGreet() {
	fmt.Println(Greet("Go"))
	// Output: Hello, Go
}`,
        description: 'Examples are compiled, run, checked against the `Output:` comment, and shown in documentation.',
      },
    ],
  },
  // ---------------------------------------------------------------------------
  {
    id: 'generics',
    title: 'Generics',
    items: [
      {
        title: 'Generic function',
        code: `package main

import (
	"fmt"
	"strconv"
)

func Map[T, U any](s []T, f func(T) U) []U {
	out := make([]U, 0, len(s))
	for _, v := range s {
		out = append(out, f(v))
	}
	return out
}

func main() {
	lens := Map([]string{"a", "bb"}, func(s string) int { return len(s) }) // T, U inferred
	strs := Map(lens, strconv.Itoa)
	fmt.Println(lens, strs) // [1 2] [1 2]
}`,
      },
      {
        title: 'Constraints',
        code: `type Number interface {
	~int | ~int64 | ~float64 // ~ includes types whose underlying type matches
}

func Sum[T Number](xs []T) T {
	var total T
	for _, x := range xs {
		total += x
	}
	return total
}

func Max[T cmp.Ordered](a, b T) T { return max(a, b) }`,
        description: '`any` allows every type; `comparable` allows `==`; `cmp.Ordered` allows `<`. Type sets with `|` can only be used as constraints.',
      },
      {
        title: 'Generic type',
        code: `type Stack[T any] struct {
	items []T
}

func (s *Stack[T]) Push(v T) { s.items = append(s.items, v) }

func (s *Stack[T]) Pop() (T, bool) {
	var zero T
	if len(s.items) == 0 {
		return zero, false
	}
	v := s.items[len(s.items)-1]
	s.items = s.items[:len(s.items)-1]
	return v, true
}`,
      },
      {
        title: 'Generic methods (Go 1.27)',
        code: `type List[T any] struct{ items []T }

// A method may now declare its own type parameters.
func (l *List[T]) Fold[A any](init A, f func(A, T) A) A {
	acc := init
	for _, v := range l.items {
		acc = f(acc, v)
	}
	return acc
}`,
        description: 'Interface methods cannot have type parameters, and a generic method cannot satisfy an interface method.',
      },
      {
        title: 'When to use generics',
        description:
          '- Containers and algorithms that work the same for many types (`slices`, `maps`, a cache).\n- Avoid when an ordinary interface expresses the behavior (e.g. `io.Reader`).\n- Do not start with type parameters; introduce them when you write the same code twice for different types.',
      },
    ],
  },
]
