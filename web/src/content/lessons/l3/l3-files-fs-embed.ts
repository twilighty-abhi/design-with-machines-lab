import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l3a.ts'

export const lesson: Lesson = {
  id: 'l3-files-fs-embed',
  moduleId: 'l3-m05-files',
  title: 'io/fs and embedded files',
  minutes: 12,
  glossary: ['fs-fs', 'embed-directive', 'os-root', 'interface'],
  objectives: [
    'Write functions against fs.FS so they work with disk, embedded and in-memory files',
    'Use fs.ReadFile, fs.ReadDir, fs.WalkDir, fs.Glob and fs.Sub on any file system',
    'Embed static files into the binary with //go:embed and embed.FS',
    'Test file-reading code with testing/fstest.MapFS instead of real files',
  ],
  skills: ['interfaces', 'testing'],
  intro: md(
    "`io/fs` (Go 1.16) defines a read-only file system as an interface with **one** method: `Open(name string) (fs.File, error)`. Anything that can open slash-separated names can be an `fs.FS`: a directory on disk (`os.DirFS`), files compiled into your binary (`embed.FS`), a zip archive (`*zip.Reader`), or a map in memory (`fstest.MapFS`).",
    "Code that takes an `fs.FS` instead of a directory path becomes testable without touching the disk, and the same template loader can read from `./templates` during development and from embedded files in production. Helper functions in `io/fs` (`ReadFile`, `ReadDir`, `Stat`, `Glob`, `Sub`, `WalkDir`) work on every implementation, using faster optional interfaces when the implementation provides them.",
  ),
  analogy: md(
    "`fs.FS` is a standard library card. The library might be a building downtown (`os.DirFS`), a box of books sealed inside your suitcase (`embed.FS`) or a stack on your desk for practice (`fstest.MapFS`). A reader who only asks \"open the book named X\" works with all three, and never needs to know which one it is.",
  ),
  internals: md(
    "### API guarantees",
    "- `fs.FS` has one method, `Open`. Optional interfaces add capabilities: `fs.ReadFileFS`, `fs.ReadDirFS`, `fs.StatFS`, `fs.GlobFS`, `fs.SubFS`. The package functions (`fs.ReadFile` etc.) use them when present and fall back to `Open` otherwise.\n- Names are **slash-separated and unrooted**: `posts/hello.md`, never `/posts/hello.md`, `./x` or `a/../b`. `fs.ValidPath` reports whether a name is acceptable; implementations reject others.\n- `fs.WalkDir` and `fs.ReadDir` return entries in lexical order. `fs.Glob` uses `path.Match` syntax and returns `path.ErrBadPattern` for malformed patterns.\n- `fs.Sub(fsys, dir)` returns an `fs.FS` rooted at `dir`.\n- `os.DirFS(dir)` is an `fs.FS` for a directory tree. Since Go 1.24 `(*os.Root).FS()` gives one with the same confinement as the `Root`.",
    "### embed (spec of the go command, Go 1.16)",
    "- A `//go:embed pattern` comment directly above a **package-level** `var` of type `string`, `[]byte` or `embed.FS` makes the compiler store those files in the binary. The file must import `embed` (a blank import `_ \"embed\"` for `string`/`[]byte`).\n- Patterns are relative to the package directory and may not contain `.` or `..` elements or begin with `/`: you cannot embed files from outside the module directory tree of the package.\n- Embedding a directory includes its files recursively but **excludes names beginning with `.` or `_`**; prefix the pattern with `all:` to include them.\n- An `embed.FS` keeps the paths as written: embedding `static` gives names like `static/index.html`. Use `fs.Sub(site, \"static\")` to strip the prefix.",
    "### Implementation detail",
    "The go command passes the matched files to the compiler, which writes their contents into the binary's read-only data. An `embed.FS` is a small header pointing at a sorted file table, so `Open` is a binary search with no system calls and no allocation for the data itself.",
  ),
  deepDive: md(
    "### Embedding in practice",
    fence(`package web

import (
	"embed"
	"io/fs"
	"net/http"
)

//go:embed static
var static embed.FS

func Handler() http.Handler {
	sub, err := fs.Sub(static, "static")
	if err != nil {
		panic(err) // only fails for an invalid dir name
	}
	return http.FileServerFS(sub) // Go 1.22; before that: http.FileServer(http.FS(sub))
}`),
    "### Verifying your own FS",
    "`fstest.TestFS(fsys, \"expected/file.txt\", ...)` exercises an implementation (Open, ReadDir, Stat, Glob, Sub...) and reports inconsistencies. Use it if you write a custom `fs.FS`, for example over a database or a cloud bucket.",
    "### Writing is out of scope",
    "`io/fs` is read-only by design. Code that writes takes an `*os.Root`, a directory path, or its own small interface.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"strings"
	"testing/fstest"
)

// titles returns the first line of every .md file under dir in fsys.
func titles(fsys fs.FS, dir string) ([]string, error) {
	var out []string
	err := fs.WalkDir(fsys, dir, func(p string, d fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		if d.IsDir() || !strings.HasSuffix(p, ".md") {
			return nil
		}
		data, err := fs.ReadFile(fsys, p)
		if err != nil {
			return err
		}
		first, _, _ := strings.Cut(string(data), "\\n")
		out = append(out, p+": "+first)
		return nil
	})
	return out, err
}

func show(lines []string, err error) {
	for _, l := range lines {
		fmt.Println(l)
	}
	if err != nil {
		fmt.Println("error:", err)
	}
}

func main() {
	mem := fstest.MapFS{
		"posts/hello.md":   {Data: []byte("# Hello\\nbody")},
		"posts/2026/go.md": {Data: []byte("# Go 1.27\\nnews")},
		"posts/logo.png":   {Data: []byte{0x89, 'P', 'N', 'G'}},
	}
	show(titles(mem, "posts"))

	dir, err := os.MkdirTemp("", "site")
	if err != nil {
		fmt.Println(err)
		return
	}
	defer os.RemoveAll(dir)
	os.MkdirAll(filepath.Join(dir, "posts"), 0o755)
	os.WriteFile(filepath.Join(dir, "posts", "disk.md"), []byte("# From disk\\n"), 0o644)
	show(titles(os.DirFS(dir), "posts"))

	sub, _ := fs.Sub(mem, "posts/2026")
	names, _ := fs.Glob(sub, "*.md")
	fmt.Println(names)

	_, err = fs.ReadFile(mem, "/posts/hello.md")
	fmt.Println(err)
	fmt.Println(fs.ValidPath("posts/hello.md"), fs.ValidPath("/posts/hello.md"), fs.ValidPath("posts/../x"))
}`,
    expectedOutput: `posts/2026/go.md: # Go 1.27
posts/hello.md: # Hello
posts/disk.md: # From disk
[go.md]
open /posts/hello.md: file does not exist
true false false`,
  },
  walkthrough: [
    { lines: [12, 31], text: "`titles` only knows `fs.FS`. `fs.WalkDir` visits every entry under `dir` in lexical order; `fs.ReadFile` reads each `.md` file. `strings.Cut` takes the text before the first newline." },
    { lines: [42, 48], text: "`fstest.MapFS` is a `map[string]*fstest.MapFile`. Directories (`posts`, `posts/2026`) are implied by the file names. The PNG is skipped by the suffix check. `2026` sorts before `hello.md`, so its post comes first." },
    { lines: [50, 58], text: "The **same** function reads a real directory through `os.DirFS(dir)`. Names passed to it are still slash-separated and relative to `dir`." },
    { lines: [60, 62], text: "`fs.Sub` re-roots the file system at `posts/2026`; inside it, `fs.Glob(sub, \"*.md\")` sees just `go.md`." },
    { lines: [64, 66], text: "A leading `/` is not a valid `fs.FS` name, so the open fails. `fs.ValidPath` rejects rooted names and names with `..` elements." },
  ],
  mistakes: [
    {
      title: 'Forgetting that embed.FS keeps the directory prefix',
      wrong: `//go:embed static
var static embed.FS

http.Handle("/", http.FileServerFS(static))
// GET /index.html -> 404; the file is at static/index.html`,
      right: `//go:embed static
var static embed.FS

sub, _ := fs.Sub(static, "static")
http.Handle("/", http.FileServerFS(sub))`,
      explanation: "Embedded names are exactly the paths you matched, so everything lives under `static/`. Re-root with `fs.Sub` before serving or reading by short names.",
    },
    {
      title: 'Using //go:embed on a local variable or without importing embed',
      wrong: `import "fmt"

func main() {
	//go:embed static/index.html
	var index string
	fmt.Print(index)
}`,
      right: `import (
	_ "embed"
	"fmt"
)

//go:embed static/index.html
var index string

func main() {
	fmt.Print(index)
}`,
      explanation: md(
        "The directive only applies to package-level variables, and the file must import `embed`. The compiler reports, respectively:",
        fence(`./main.go:21:4: go:embed cannot apply to var inside func
./main.go:5:3: go:embed requires import "embed" (or import _ "embed", if package is not used)`, 'text'),
        "A pattern climbing out of the package directory (`//go:embed ../static`) fails with `pattern ../static: invalid pattern syntax`.",
      ),
    },
    {
      title: 'Using OS paths or leading slashes with fs.FS',
      wrong: `data, err := fs.ReadFile(fsys, "/templates/base.html")
data, err = fs.ReadFile(fsys, filepath.Join("templates", "base.html"))`,
      right: `data, err := fs.ReadFile(fsys, "templates/base.html")
data, err = fs.ReadFile(fsys, path.Join("templates", "base.html"))`,
      explanation: "`fs.FS` names are always forward-slash and unrooted, on every OS. A leading `/` fails, and `filepath.Join` would produce `\\` on Windows. Build names with `path.Join`.",
    },
  ],
  bestPractices: [
    "Accept an `fs.FS` (not a directory string) in code that only reads files; let `main` decide between `os.DirFS`, `embed.FS` or `(*os.Root).FS()`.",
    "Test file-reading code with `fstest.MapFS`; no temp files, no cleanup, fully deterministic.",
    "Embed assets that must ship with the binary (templates, migrations, static web files) and `fs.Sub` away the directory prefix.",
    "Remember that directory embeds skip `.` and `_` files; use `all:` deliberately, not by habit (it would also pick up `.env` files).",
    "Build `fs.FS` names with `path`, not `path/filepath`, and check untrusted names with `fs.ValidPath`.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'What does this print?',
      code: `package main

import (
	"fmt"
	"io/fs"
	"testing/fstest"
)

func main() {
	fsys := fstest.MapFS{
		"a/x.txt":   {Data: []byte("1")},
		"a/b/y.txt": {Data: []byte("22")},
		"c.txt":     {Data: []byte("333")},
	}
	names, err := fs.Glob(fsys, "*/*.txt")
	fmt.Println(names, err)
	entries, _ := fs.ReadDir(fsys, "a")
	for _, e := range entries {
		fmt.Println(e.Name(), e.IsDir())
	}
	fmt.Println(fs.ValidPath("./c.txt"))
}`,
      answer: `[a/x.txt] <nil>
b true
x.txt false
false`,
      explanation: "In a glob `*` never matches `/`, so `*/*.txt` matches only one level down: `a/x.txt`. `fs.ReadDir` returns entries sorted by name, and the directory `a/b` is implied by `a/b/y.txt`. `./c.txt` contains a `.` element, so it is not a valid `fs.FS` name.",
    },
    {
      kind: 'mcq',
      prompt: 'A package has `//go:embed web` and the directory contains `web/index.html`, `web/.env` and `web/_draft.html`. Which names end up in the `embed.FS`?',
      options: [
        'Only `web/index.html`',
        '`web/index.html` and `web/_draft.html`',
        'All three files',
        '`index.html`, `.env` and `_draft.html` without the `web/` prefix',
      ],
      answer: 0,
      explanation: "Embedding a directory skips files whose names begin with `.` or `_`. Names keep the `web/` prefix. `//go:embed all:web` would include the other two.",
    },
    {
      kind: 'findbug',
      prompt: 'The site works in development but every page is 404 after switching to embedded files. Click the buggy line.',
      code: `//go:embed public
var public embed.FS

func main() {
	mux := http.NewServeMux()
	mux.Handle("/", http.FileServerFS(public))
	log.Fatal(http.ListenAndServe(":8080", mux))
}`,
      bugLines: [6],
      explanation: "The embedded files are named `public/index.html` and so on, so `/index.html` doesn't exist in `public`. Serve `fs.Sub(public, \"public\")` instead.",
    },
    {
      kind: 'mcq',
      prompt: 'Why is `func Load(fsys fs.FS) (*Config, error)` usually a better signature than `func Load(dir string) (*Config, error)`?',
      options: [
        'fs.FS reads files faster than os.Open',
        'It works with disk, embedded and in-memory file systems, so it is reusable and testable without real files',
        'fs.FS lets Load write the config back',
        'The compiler can inline fs.FS calls',
      ],
      answer: 1,
      explanation: "Accepting the interface decouples the loader from where files live. Tests pass an `fstest.MapFS`, production passes `os.DirFS` or an `embed.FS`. `fs.FS` is read-only and no faster.",
    },
  ],
  exercises: [
    {
      id: 'l3-files-fs-embed-ex1',
      title: 'Count lines across a file system',
      kind: 'complete',
      difficulty: 'easy',
      prompt: md(
        "Implement `lineCounts(fsys fs.FS, pattern string) (map[string]int, error)`. For every file in `fsys` that matches the glob `pattern` (`path.Match` syntax, as used by `fs.Glob`), it records the number of `\\n` bytes in the file, keyed by the file's name.",
        "Return an **empty, non-nil** map when nothing matches, and return the error from a malformed pattern (it must satisfy `errors.Is(err, path.ErrBadPattern)`). The tests use `fstest.MapFS`.",
      ),
      starter: `package main

import (
	"bytes"
	"fmt"
	"io/fs"
	"testing/fstest"
)

// lineCounts returns, for every file in fsys matching the glob pattern,
// the number of newline characters it contains, keyed by file name.
func lineCounts(fsys fs.FS, pattern string) (map[string]int, error) {
	// TODO: glob the pattern, read each match, count newlines
	_ = bytes.Count
	return nil, nil
}

func main() {
	fsys := fstest.MapFS{
		"templates/base.html": {Data: []byte("<html>\\n</html>\\n")},
		"templates/home.html": {Data: []byte("<h1>Home</h1>\\n")},
		"README.md":           {Data: []byte("docs\\n")},
	}
	counts, err := lineCounts(fsys, "templates/*.html")
	fmt.Println(counts, err)
}`,
      solution: `package main

import (
	"bytes"
	"fmt"
	"io/fs"
	"testing/fstest"
)

// lineCounts returns, for every file in fsys matching the glob pattern,
// the number of newline characters it contains, keyed by file name.
func lineCounts(fsys fs.FS, pattern string) (map[string]int, error) {
	names, err := fs.Glob(fsys, pattern)
	if err != nil {
		return nil, err
	}
	counts := make(map[string]int, len(names))
	for _, name := range names {
		data, err := fs.ReadFile(fsys, name)
		if err != nil {
			return nil, err
		}
		counts[name] = bytes.Count(data, []byte("\\n"))
	}
	return counts, nil
}

func main() {
	fsys := fstest.MapFS{
		"templates/base.html": {Data: []byte("<html>\\n</html>\\n")},
		"templates/home.html": {Data: []byte("<h1>Home</h1>\\n")},
		"README.md":           {Data: []byte("docs\\n")},
	}
	counts, err := lineCounts(fsys, "templates/*.html")
	fmt.Println(counts, err)
}`,
      hints: [
        "`fs.Glob(fsys, pattern)` returns the matching names, or `path.ErrBadPattern`.",
        "Create the result with `make(map[string]int)` before the loop so it is non-nil even with no matches.",
        "Read each file with `fs.ReadFile(fsys, name)` and count with `bytes.Count(data, []byte(\"\\n\"))`.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"errors"
	"maps"
	"path"
	"testing"
	"testing/fstest"
)

func TestLineCounts(t *testing.T) {
	fsys := fstest.MapFS{
		"templates/base.html":       {Data: []byte("<html>\\n<body>\\n</body>\\n</html>\\n")},
		"templates/home.html":       {Data: []byte("<h1>Home</h1>\\n")},
		"templates/empty.html":      {Data: []byte("")},
		"templates/partials/a.html": {Data: []byte("x\\ny\\n")},
		"README.md":                 {Data: []byte("docs\\n")},
	}
	got, err := lineCounts(fsys, "templates/*.html")
	if err != nil {
		t.Fatal(err)
	}
	want := map[string]int{"templates/base.html": 4, "templates/home.html": 1, "templates/empty.html": 0}
	if !maps.Equal(got, want) {
		t.Fatalf("lineCounts = %v, want %v", got, want)
	}
}

func TestLineCountsNoMatches(t *testing.T) {
	got, err := lineCounts(fstest.MapFS{"a.txt": {Data: []byte("1\\n")}}, "*.md")
	if err != nil {
		t.Fatal(err)
	}
	if got == nil || len(got) != 0 {
		t.Fatalf("lineCounts = %#v, want an empty, non-nil map", got)
	}
}

func TestLineCountsBadPattern(t *testing.T) {
	_, err := lineCounts(fstest.MapFS{}, "[")
	if !errors.Is(err, path.ErrBadPattern) {
		t.Fatalf("err = %v, want path.ErrBadPattern", err)
	}
}`,
      },
      expectedOutputDescription: 'All three tests pass.',
    },
  ],
  summary: [
    'fs.FS is a one-method, read-only file system interface; disk, embed, zip and in-memory maps all implement it.',
    'fs.ReadFile, ReadDir, Stat, Glob, Sub and WalkDir work on any fs.FS.',
    'fs.FS names are slash-separated and unrooted; build them with path, check with fs.ValidPath.',
    '//go:embed puts files into the binary as a string, []byte or embed.FS; package-level vars only, embed must be imported.',
    'Directory embeds skip . and _ files (use all: to include them) and keep the directory prefix (use fs.Sub).',
    'fstest.MapFS makes file-reading code trivially testable.',
  ],
  furtherReading: [
    { title: 'Package io/fs', url: 'https://pkg.go.dev/io/fs', kind: 'package' },
    { title: 'Package embed', url: 'https://pkg.go.dev/embed', kind: 'package' },
    { title: 'Package testing/fstest', url: 'https://pkg.go.dev/testing/fstest', kind: 'package' },
    { title: 'Go by Example: Embed Directive', url: 'https://gobyexample.com/embed-directive', kind: 'tutorial' },
  ],
  thinking: {
    model: md(
      '`fs.FS` separates what your code needs (open a file by name) from where the files live (disk, binary, zip archive, a map in a test). Write code against that one-method question and let `main` decide which file system answers it.',
    ),
    questions: [
      'Does this function need the disk, or only the ability to open named files?',
      'Where should the files come from in production, in development and in tests?',
      'Are these names slash-separated and unrooted, as `fs.FS` requires?',
      'If embedding: which files does the pattern really include, and under what prefix?',
    ],
    approach: [
      'Change the parameter from a directory string to an `fs.FS`, and use `fs.ReadFile`, `fs.ReadDir`, `fs.WalkDir` or `fs.Glob` inside.',
      'In `main`, choose the implementation: `embed.FS` for a self-contained binary, `os.DirFS` for live editing during development.',
      'Use `fs.Sub` to strip a directory prefix so callers see `index.html`, not `static/index.html`.',
      'In tests, build an `fstest.MapFS` with exactly the files each case needs; if you implement your own FS, check it with `fstest.TestFS`.',
    ],
    rulesOfThumb: [
      'Build `fs.FS` names with `path.Join`, never `filepath.Join`, and never with a leading slash.',
      'Embed what ships with the code (templates, migrations, static assets); read from disk what operators change (config, data).',
      '`fs.FS` is read-only by design; code that must write needs a different abstraction.',
    ],
    misconceptions: [
      {
        myth: '`//go:embed static` gives me files named `index.html`.',
        reality: 'An `embed.FS` keeps the path as written, so the name is `static/index.html`; use `fs.Sub` to re-root it.',
      },
      {
        myth: '`os.DirFS` is a sandbox for untrusted names.',
        reality: 'It rejects `..` and rooted names, but symlinks inside the directory can still lead outside it. Use `os.Root` when containment is a security requirement.',
      },
    ],
    models: ['small-interfaces', 'boundaries-and-contracts'],
  },
}
