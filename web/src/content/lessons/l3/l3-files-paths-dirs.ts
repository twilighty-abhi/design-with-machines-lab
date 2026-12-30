import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l3a.ts'

export const lesson: Lesson = {
  id: 'l3-files-paths-dirs',
  moduleId: 'l3-m05-files',
  title: 'Paths, directories and walking trees',
  minutes: 14,
  glossary: ['os-root', 'fs-fs', 'test-helper'],
  objectives: [
    'Build and take apart OS paths with path/filepath instead of string concatenation',
    'Create and list directories with os.MkdirAll and os.ReadDir',
    'Walk a directory tree with filepath.WalkDir, skipping subtrees with fs.SkipDir',
    'Confine file access to one directory with os.Root (Go 1.24) and filepath.IsLocal',
  ],
  skills: ['fundamentals'],
  intro: md(
    "Paths look like strings, but they are OS-specific: `/` on Unix, `\\` on Windows, drive letters, `..` components. Go splits the job in two. `path/filepath` handles **operating-system paths** using the host's separator. The plain `path` package handles **slash-separated paths** such as URL paths and the names inside an `fs.FS` or a zip archive.",
    "Directories are read with `os.ReadDir` (one level, sorted by name) and whole trees with `filepath.WalkDir`, which calls your function once per file or directory in lexical order. When paths come from users, joining them onto a base directory is not enough to keep them inside it; Go 1.24 added `os.Root`, a handle that refuses to resolve names that escape a directory.",
  ),
  analogy: md(
    "`filepath` is a postal clerk who knows the local address format: you hand it parts (`city`, `street`, `house`) and it writes a valid address for this country. `WalkDir` is a building inspector who visits every room floor by floor, in alphabetical order, and who skips a whole wing when you say `SkipDir`. `os.Root` is a visitor badge that only opens doors inside one building, however creatively the visitor describes the route.",
  ),
  internals: md(
    "### API guarantees",
    "- `filepath.Join` joins elements with `filepath.Separator` and **cleans** the result (`Clean` removes `.`, resolves `..` lexically and collapses duplicate separators). It does not touch the filesystem, so it does not follow symlinks.\n- `filepath.Base`, `Dir`, `Ext`, `Rel`, `Abs`, `ToSlash` / `FromSlash` are lexical operations too (`Abs` only consults the working directory).\n- `os.ReadDir` returns `[]os.DirEntry` **sorted by filename**. A `DirEntry` knows its name and type from the directory listing; `Info()` performs a `Stat` only if you ask.\n- `filepath.WalkDir` (Go 1.16) visits entries in **lexical order**, directory before contents. Returning `fs.SkipDir` (also exported as `filepath.SkipDir`) from a directory skips it; from a file, it skips the rest of that directory. `fs.SkipAll` (Go 1.20) stops the walk without error. Any other non-nil return aborts the walk with that error. It does **not** follow symbolic links.\n- If reading a directory fails, the callback is called with a non-nil `err` (and, for the root, possibly a nil `d`): handle it first.\n- `os.Root` (Go 1.24): methods such as `Open`, `Create`, `OpenFile`, `Mkdir`, `Stat` (and since Go 1.25 `ReadFile`, `WriteFile`, `MkdirAll`, `Rename`, `RemoveAll`) resolve names inside the root, following symlinks only if they stay inside; anything that escapes fails.",
    "### Implementation detail",
    "On most platforms `os.OpenRoot` keeps a file descriptor for the directory and resolves each path component relative to it with `openat`-style system calls, checking for `..` and symlinks at every step. That is what makes it robust against path tricks and against a directory being renamed underneath you, which a string prefix check cannot be. The doc lists platform caveats (for example on `GOOS=js`).",
    "`WalkDir` is faster than the older `filepath.Walk` because it uses the type bits from the directory listing instead of calling `Lstat` on every entry.",
  ),
  deepDive: md(
    "### Joining untrusted names",
    "`filepath.Join(base, name)` with `name = \"../../etc/passwd\"` cleans to a path **outside** `base`. Three defences, from weakest to strongest:",
    "1. `filepath.IsLocal(name)` (Go 1.20) reports whether `name` is lexically inside the current directory: not absolute, no leading `..`, not empty, and on Windows no reserved names.\n2. `filepath.Localize(name)` (Go 1.23) converts a slash-separated, `fs.ValidPath` name to a local OS path or returns an error.\n3. `os.Root` checks every component at open time, including symlinks created after your check.",
    fence(`root, err := os.OpenRoot("/srv/uploads")
if err != nil {
	return err
}
defer root.Close()
f, err := root.Open(userSuppliedName) // fails if it escapes /srv/uploads`),
    "### Copying a tree",
    "`os.CopyFS(dir, fsys)` (Go 1.23) copies an entire `fs.FS` into a directory, for example extracting embedded templates.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
)

func main() {
	dir, err := os.MkdirTemp("", "tree")
	if err != nil {
		fmt.Println(err)
		return
	}
	defer os.RemoveAll(dir)

	for _, p := range []string{"docs/b.md", "docs/a.md", "src/main.go", "README.md"} {
		full := filepath.Join(dir, filepath.FromSlash(p))
		if err := os.MkdirAll(filepath.Dir(full), 0o755); err != nil {
			fmt.Println(err)
			return
		}
		if err := os.WriteFile(full, []byte(p), 0o644); err != nil {
			fmt.Println(err)
			return
		}
	}

	entries, err := os.ReadDir(dir)
	if err != nil {
		fmt.Println(err)
		return
	}
	for _, e := range entries {
		fmt.Println(e.Name(), e.IsDir())
	}

	err = filepath.WalkDir(dir, func(path string, d fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		if d.IsDir() && d.Name() == "src" {
			return filepath.SkipDir
		}
		rel, _ := filepath.Rel(dir, path)
		fmt.Println("walk:", filepath.ToSlash(rel))
		return nil
	})
	fmt.Println("walk err:", err)

	p := filepath.Join("docs", "..", "src", "main.go")
	fmt.Println(p, filepath.Base(p), filepath.Ext(p), filepath.Dir(p))

	root, err := os.OpenRoot(dir)
	if err != nil {
		fmt.Println(err)
		return
	}
	defer root.Close()
	data, err := root.ReadFile("docs/a.md")
	fmt.Println(string(data), err)
	_, err = root.Open("../etc/passwd")
	fmt.Println(err)
}`,
    expectedOutput: `README.md false
docs true
src true
walk: .
walk: README.md
walk: docs
walk: docs/a.md
walk: docs/b.md
walk err: <nil>
src/main.go main.go .go src
docs/a.md <nil>
openat ../etc/passwd: path escapes from parent`,
  },
  walkthrough: [
    { lines: [11, 16], text: "A throwaway directory under the system temp dir; everything below happens inside it and is removed at the end." },
    { lines: [18, 28], text: "The relative names are written with `/`; `filepath.FromSlash` converts them to the OS separator before `Join`. `os.MkdirAll` creates every missing parent (and is a no-op if the directory exists). `os.WriteFile` creates each file." },
    { lines: [30, 37], text: "`os.ReadDir` lists one level, sorted by name: uppercase `README.md` sorts before lowercase `docs` (byte order). Each `DirEntry` reports `IsDir` without an extra `Stat`." },
    { lines: [39, 50], text: "`WalkDir` visits the root (`.` relative to itself), then entries in lexical order, each directory before its contents. Returning `filepath.SkipDir` for `src` skips that whole subtree, so `src/main.go` never appears. The callback checks `err` first, as it must." },
    { lines: [52, 53], text: "`Join` cleans lexically: `docs/../src/main.go` becomes `src/main.go`. `Base`, `Ext` and `Dir` split it without touching the disk." },
    { lines: [55, 62], text: "`os.OpenRoot` opens a handle on the directory. `root.ReadFile` (Go 1.25) reads a file by a name relative to it." },
    { lines: [63, 64], text: "A name that climbs out of the root is rejected with `path escapes from parent`, before any file outside is opened." },
  ],
  mistakes: [
    {
      title: 'Building paths with string concatenation or package path',
      wrong: `full := dir + "/" + name
cfg := path.Join(home, ".config", "app.toml")`,
      right: `full := filepath.Join(dir, name)
cfg := filepath.Join(home, ".config", "app.toml")`,
      explanation: "Concatenation produces doubled or missing separators and never cleans `..`. Package `path` always uses `/`, which is wrong for OS paths on Windows. Use `path/filepath` for files on disk and `path` only for URL paths and `fs.FS` names.",
    },
    {
      title: 'Ignoring the err argument in a WalkDir callback',
      wrong: `filepath.WalkDir(root, func(p string, d fs.DirEntry, err error) error {
	if d.IsDir() { // d may be nil when err != nil
		return nil
	}
	...
})`,
      right: `filepath.WalkDir(root, func(p string, d fs.DirEntry, err error) error {
	if err != nil {
		return err // or log it and return nil to keep going
	}
	if d.IsDir() {
		return nil
	}
	...
})`,
      explanation: "When the root cannot be read (missing, permission denied) WalkDir calls the function with a non-nil `err` and a nil `d`, so `d.IsDir()` panics with a nil pointer dereference. Always handle `err` first; decide explicitly whether to abort or skip.",
    },
    {
      title: 'Trusting filepath.Join to keep user input inside a directory',
      wrong: `func serve(name string) ([]byte, error) {
	return os.ReadFile(filepath.Join("/srv/files", name))
}
// name = "../../etc/passwd" reads /etc/passwd`,
      right: `func serve(root *os.Root, name string) ([]byte, error) {
	return root.ReadFile(name) // escapes are rejected
}`,
      explanation: "`Join` cleans `..` lexically, which is exactly what lets the path walk out of the base directory. Check names with `filepath.IsLocal`, or better, open them through an `os.Root`, which also defends against symlinks pointing outside.",
    },
  ],
  bestPractices: [
    "Use `path/filepath` for OS paths and `path` for slash-separated names (URLs, `fs.FS`, archives).",
    "Prefer `filepath.WalkDir` over `filepath.Walk`; handle the callback's `err` first, and use `SkipDir`/`SkipAll` to prune.",
    "Use `os.MkdirAll` when creating nested directories; it is idempotent.",
    "Open user-named files through `os.Root` (Go 1.24+), or at minimum validate with `filepath.IsLocal`.",
    "Don't depend on the order of results from anything except `os.ReadDir` and `WalkDir`, which are documented as sorted / lexical.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'These are all lexical operations (no filesystem access). What does this print on Linux?',
      code: `package main

import (
	"fmt"
	"path/filepath"
)

func main() {
	fmt.Println(filepath.Join("a/b", "../c", "d.txt"))
	fmt.Println(filepath.Ext("backup.tar.gz"))
	fmt.Println(filepath.Base("/srv/data/"))
	fmt.Println(filepath.Dir("notes.txt"))
	fmt.Println(filepath.IsLocal("../secret"), filepath.IsLocal("img/logo.png"))
}`,
      answer: `a/c/d.txt
.gz
data
.
false true`,
      explanation: "`Join` cleans `a/b/../c/d.txt` to `a/c/d.txt`. `Ext` returns only the last extension. `Base` ignores trailing separators. `Dir` of a bare name is `.`. A name starting with `..` is not local.",
    },
    {
      kind: 'mcq',
      prompt: 'Inside a `filepath.WalkDir` callback you are at directory `node_modules`. What should you return to skip everything inside it but continue the walk elsewhere?',
      options: ['`nil`', '`filepath.SkipDir`', '`fs.SkipAll`', '`errors.New("skip")`'],
      answer: 1,
      explanation: "`SkipDir` returned for a directory skips its contents. `nil` descends into it, `SkipAll` stops the entire walk, and any other error aborts the walk and is returned by `WalkDir`.",
    },
    {
      kind: 'findbug',
      prompt: 'A download handler takes `name` from the URL. Which line lets a request read files outside `/srv/files`?',
      code: `func download(w http.ResponseWriter, r *http.Request) {
	name := r.URL.Query().Get("name")
	if name == "" {
		http.Error(w, "missing name", http.StatusBadRequest)
		return
	}
	data, err := os.ReadFile(filepath.Join("/srv/files", name))
	if err != nil {
		http.Error(w, "not found", http.StatusNotFound)
		return
	}
	w.Write(data)
}`,
      bugLines: [7],
      explanation: "`filepath.Join` happily resolves `name=../../etc/passwd` to `/etc/passwd`. Open the file through an `os.Root` for `/srv/files` (or reject names where `!filepath.IsLocal(name)`).",
    },
    {
      kind: 'mcq',
      prompt: 'Why is `filepath.WalkDir` usually faster than `filepath.Walk`?',
      options: [
        'It walks directories in parallel goroutines',
        'It skips hidden files by default',
        'It passes a DirEntry from the directory listing instead of calling Lstat on every file',
        'It caches results between calls',
      ],
      answer: 2,
      explanation: "`Walk` hands your function an `fs.FileInfo`, which costs an `Lstat` system call per entry. `WalkDir` passes the `fs.DirEntry` already returned by reading the directory; call `d.Info()` only when you need size or mtime.",
    },
  ],
  exercises: [
    {
      id: 'l3-files-paths-dirs-ex1',
      title: 'Find files by extension',
      kind: 'challenge',
      difficulty: 'medium',
      prompt: md(
        "Implement `findByExt(root, ext string) ([]string, error)`. It walks the tree under `root` and returns the paths of all **regular files** whose extension is `ext` (such as `\".go\"`), **relative to root**, with **forward slashes**, in lexical order.",
        "Directories whose name starts with `.` (like `.git` or `.cache`) are skipped entirely, but `root` itself is never skipped. A directory named like `pkg.go` is not a result. If `root` doesn't exist, return an error.",
        "The tests build real trees in `t.TempDir()`.",
      ),
      starter: `package main

import (
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"strings"
)

// findByExt walks the tree under root and returns the paths of all regular
// files whose extension is ext (for example ".go"), relative to root and
// using forward slashes, in lexical order. Directories whose name starts
// with "." (such as .git) are skipped entirely.
func findByExt(root, ext string) ([]string, error) {
	var out []string
	err := filepath.WalkDir(root, func(path string, d fs.DirEntry, err error) error {
		// TODO: handle err, skip hidden directories, collect matching files
		_ = strings.HasPrefix
		return nil
	})
	return out, err
}

func main() {
	dir, err := os.MkdirTemp("", "find")
	if err != nil {
		fmt.Println(err)
		return
	}
	defer os.RemoveAll(dir)
	for _, p := range []string{"main.go", "README.md", "internal/db/db.go", ".git/hooks/x.go"} {
		full := filepath.Join(dir, filepath.FromSlash(p))
		os.MkdirAll(filepath.Dir(full), 0o755)
		os.WriteFile(full, nil, 0o644)
	}
	fmt.Println(findByExt(dir, ".go"))
}`,
      solution: `package main

import (
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"strings"
)

// findByExt walks the tree under root and returns the paths of all regular
// files whose extension is ext (for example ".go"), relative to root and
// using forward slashes, in lexical order. Directories whose name starts
// with "." (such as .git) are skipped entirely.
func findByExt(root, ext string) ([]string, error) {
	var out []string
	err := filepath.WalkDir(root, func(path string, d fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		if d.IsDir() {
			if path != root && strings.HasPrefix(d.Name(), ".") {
				return filepath.SkipDir
			}
			return nil
		}
		if d.Type().IsRegular() && filepath.Ext(path) == ext {
			rel, err := filepath.Rel(root, path)
			if err != nil {
				return err
			}
			out = append(out, filepath.ToSlash(rel))
		}
		return nil
	})
	return out, err
}

func main() {
	dir, err := os.MkdirTemp("", "find")
	if err != nil {
		fmt.Println(err)
		return
	}
	defer os.RemoveAll(dir)
	for _, p := range []string{"main.go", "README.md", "internal/db/db.go", ".git/hooks/x.go"} {
		full := filepath.Join(dir, filepath.FromSlash(p))
		os.MkdirAll(filepath.Dir(full), 0o755)
		os.WriteFile(full, nil, 0o644)
	}
	fmt.Println(findByExt(dir, ".go"))
}`,
      hints: [
        "Handle the callback's `err` argument first: return it, which also makes a missing root an error.",
        "For directories: return `filepath.SkipDir` if the name starts with `.` and `path != root`; otherwise return nil to descend.",
        "For files: `d.Type().IsRegular()` and `filepath.Ext(path) == ext`; convert with `filepath.Rel(root, path)` then `filepath.ToSlash`. WalkDir's lexical order means no sorting is needed.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"os"
	"path/filepath"
	"slices"
	"testing"
)

func makeTree(t *testing.T, files ...string) string {
	t.Helper()
	root := t.TempDir()
	for _, f := range files {
		full := filepath.Join(root, filepath.FromSlash(f))
		if err := os.MkdirAll(filepath.Dir(full), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(full, []byte("x"), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	return root
}

func TestFindByExt(t *testing.T) {
	root := makeTree(t,
		"main.go", "README.md", "cmd/app/main.go", "internal/db/db.go",
		"internal/db/db_test.go", ".git/hooks/pre-commit.go", "web/.cache/x.go", "notes.go.txt",
	)
	got, err := findByExt(root, ".go")
	if err != nil {
		t.Fatal(err)
	}
	want := []string{"cmd/app/main.go", "internal/db/db.go", "internal/db/db_test.go", "main.go"}
	if !slices.Equal(got, want) {
		t.Fatalf("findByExt(.go) = %q, want %q", got, want)
	}

	got, err = findByExt(root, ".md")
	if err != nil {
		t.Fatal(err)
	}
	if !slices.Equal(got, []string{"README.md"}) {
		t.Fatalf("findByExt(.md) = %q, want [README.md]", got)
	}
}

func TestFindByExtDirNamedLikeFile(t *testing.T) {
	root := makeTree(t, "pkg.go/inner.go")
	got, err := findByExt(root, ".go")
	if err != nil {
		t.Fatal(err)
	}
	if !slices.Equal(got, []string{"pkg.go/inner.go"}) {
		t.Fatalf("got %q, want [pkg.go/inner.go] (directories are not results)", got)
	}
}

func TestFindByExtMissingRoot(t *testing.T) {
	if _, err := findByExt(filepath.Join(t.TempDir(), "nope"), ".go"); err == nil {
		t.Fatal("expected an error for a missing root")
	}
}`,
      },
      expectedOutputDescription: 'All three tests pass.',
    },
  ],
  summary: [
    'path/filepath is for OS paths; path is for slash-separated names (URLs, fs.FS).',
    'Join cleans lexically; Base, Dir, Ext, Rel never touch the disk.',
    'os.ReadDir lists one level sorted by name; os.MkdirAll creates nested directories idempotently.',
    'filepath.WalkDir visits in lexical order; handle err first, prune with SkipDir, stop with SkipAll.',
    'Join does not confine untrusted names: use os.Root (Go 1.24) or filepath.IsLocal.',
  ],
  furtherReading: [
    { title: 'Package path/filepath', url: 'https://pkg.go.dev/path/filepath', kind: 'package' },
    { title: 'Package os (ReadDir, MkdirAll, Root)', url: 'https://pkg.go.dev/os', kind: 'package' },
    { title: 'The Go Blog: Traversal-resistant file APIs', url: 'https://go.dev/blog/osroot', kind: 'blog' },
    { title: 'Go by Example: Directories', url: 'https://gobyexample.com/directories', kind: 'tutorial' },
  ],
  thinking: {
    model: md(
      'A path is a structured value with an OS-specific grammar, not a string to glue together; let `path/filepath` speak that grammar. And any path from outside is a route chosen by someone else: `Join` tells you where it points, not whether it stays inside.',
    ),
    questions: [
      'Is this an operating-system path (`filepath`) or a slash-separated name (`path`, URLs, `fs.FS`)?',
      'Does this call touch the disk, or is it purely lexical?',
      'Where did this path come from, and could it contain `..`, an absolute path or a symlink?',
      'In a walk: what should happen when one entry fails, and which subtrees can I skip?',
    ],
    approach: [
      'Decide the kind of path first, then use only the matching package for it.',
      'Build paths with `filepath.Join` and take them apart with `Base`, `Dir`, `Ext` and `Rel`, never with concatenation or splitting on "/".',
      'For untrusted names, open them through an `os.Root` for the base directory, or at least reject names that fail `filepath.IsLocal`.',
      'For trees, write the `WalkDir` callback error-first, return `fs.SkipDir` to prune and `fs.SkipAll` to stop, and decide whether a bad entry skips or fails the walk.',
      'Test with awkward inputs: spaces, `..`, a deep tree, a directory you cannot read.',
    ],
    rulesOfThumb: [
      'If you typed "/" inside a path expression, check it is not an operating-system path.',
      '`Clean` and `Join` are lexical and do not resolve symlinks, so they cannot prove containment; `os.Root` can.',
      'Prefer `WalkDir` over `Walk`: it hands you an `fs.DirEntry` and avoids a Stat call per file.',
    ],
    misconceptions: [
      {
        myth: '`filepath.Join(base, userInput)` keeps the result inside `base`.',
        reality: 'Join cleans `../../etc/passwd` into a path outside `base`, and symlinks inside `base` can point anywhere. Use `os.Root` or `filepath.IsLocal` for untrusted input.',
      },
    ],
    models: ['think-like-an-attacker', 'boundaries-and-contracts'],
  },
}
