import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l3a.ts'

export const lesson: Lesson = {
  id: 'l3-files-open-close',
  moduleId: 'l3-m05-files',
  title: 'Opening, creating and closing files',
  minutes: 14,
  glossary: ['defer', 'named-result', 'errors-is', 'io-eof'],
  objectives: [
    'Choose between os.Open, os.Create and os.OpenFile and the flags each one implies',
    'Pick permission bits for new files and know that the umask can reduce them',
    'Close files reliably with defer, and surface Close errors for files you wrote',
    'Inspect open errors with errors.Is(err, fs.ErrNotExist) and *fs.PathError',
  ],
  skills: ['fundamentals', 'errors'],
  intro: md(
    "In Go a file is an `*os.File`: a handle to an open operating-system file descriptor, with `Read`, `Write`, `Seek` and `Close` methods. Three functions give you one. `os.Open(name)` opens **read-only**. `os.Create(name)` opens **read-write, creating the file or truncating it to zero length**. `os.OpenFile(name, flag, perm)` is the general form the other two call, where you choose the flags yourself.",
    "Every open file holds a descriptor, and a process has a limited number of them (often 1024 by default on Linux). Go has no destructors and the garbage collector is not a resource manager, so you close files explicitly, usually with `defer f.Close()` right after the error check. For files you **write**, `Close` can be the call that reports the failure (a full disk, a network filesystem flush), so its error matters.",
  ),
  analogy: md(
    "Opening a file is checking a book out of a library. `os.Open` is a reading-room pass: you may look but not write. `os.Create` hands you the book with every page erased. `os.OpenFile` with `O_APPEND` lets you add pages at the end only. Returning the book (`Close`) frees your borrowing slot, and only at the desk do you learn whether your additions were actually accepted.",
  ),
  internals: md(
    "### API guarantees (package os documentation)",
    "- `os.Open(name)` is `OpenFile(name, O_RDONLY, 0)`.\n- `os.Create(name)` is `OpenFile(name, O_RDWR|O_CREATE|O_TRUNC, 0666)`: it **truncates** an existing file.\n- Exactly one of `O_RDONLY`, `O_WRONLY`, `O_RDWR` must be given; the others are or-ed in: `O_APPEND` (writes go to the end), `O_CREATE` (create if missing), `O_EXCL` (with `O_CREATE`: fail if it exists), `O_TRUNC` (truncate on open), `O_SYNC`.\n- `perm` (for example `0o644`) is used only when the file is **created**, and on Unix the process umask is applied first, so `0666` usually becomes `0644`.\n- Errors from `os` functions are usually `*fs.PathError` with `Op`, `Path` and `Err`. Test the cause with `errors.Is(err, fs.ErrNotExist)`, `fs.ErrExist` or `fs.ErrPermission`, not by comparing strings.\n- Calling `Close` twice returns an error the second time (`os.ErrClosed`); it is not a crash.",
    "### gc / runtime implementation detail",
    "On Unix an `*os.File` wraps an integer descriptor registered with the runtime's network poller where possible. If you forget to close a file, a finalizer that package `os` sets with `runtime.SetFinalizer` eventually closes the descriptor when the `*os.File` is garbage-collected, but *when* is unpredictable and a busy program can run out of descriptors long before that (`too many open files`). Never rely on it.",
    "`Write` on a regular file usually copies your bytes into the kernel's page cache and returns; the disk write happens later. That is why a successful `Write` does not mean the data is durable, and why `Close` (or `Sync`, which asks the OS to flush to storage) can still fail.",
  ),
  deepDive: md(
    "### Why the named result in writeGreeting?",
    "`defer f.Close()` throws the close error away. The pattern below keeps the first error: if the write failed, that error wins; if the write succeeded but `Close` failed, the caller still learns about it.",
    fence(`func save(path string, data []byte) (err error) {
	f, err := os.Create(path)
	if err != nil {
		return err
	}
	defer func() {
		if cerr := f.Close(); cerr != nil && err == nil {
			err = cerr
		}
	}()
	_, err = f.Write(data)
	return err
}`),
    "Since Go 1.20 you can also write `err = errors.Join(err, f.Close())` in the deferred function to keep both errors.",
    "### Read-only files",
    "For a file you only read, ignoring the `Close` error with a plain `defer f.Close()` is the accepted idiom: nothing you care about can be lost.",
    "### O_EXCL for lock and \"create once\" files",
    "`os.OpenFile(p, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0o600)` atomically fails with an error satisfying `errors.Is(err, fs.ErrExist)` if the file is already there. Two processes cannot both win.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"errors"
	"fmt"
	"io"
	"io/fs"
	"os"
	"path/filepath"
)

func writeGreeting(path string) (err error) {
	f, err := os.Create(path)
	if err != nil {
		return err
	}
	defer func() {
		if cerr := f.Close(); cerr != nil && err == nil {
			err = cerr
		}
	}()
	_, err = fmt.Fprintln(f, "hello")
	return err
}

func main() {
	dir, err := os.MkdirTemp("", "files-demo")
	if err != nil {
		fmt.Println(err)
		return
	}
	defer os.RemoveAll(dir)
	path := filepath.Join(dir, "notes.txt")

	if err := writeGreeting(path); err != nil {
		fmt.Println("write:", err)
		return
	}

	f, err := os.OpenFile(path, os.O_APPEND|os.O_WRONLY, 0)
	if err != nil {
		fmt.Println(err)
		return
	}
	fmt.Fprintln(f, "world")
	if err := f.Close(); err != nil {
		fmt.Println("close:", err)
		return
	}

	r, err := os.Open(path)
	if err != nil {
		fmt.Println(err)
		return
	}
	defer r.Close()
	data, err := io.ReadAll(r)
	fmt.Printf("%q %v\\n", data, err)

	if err := os.Chmod(path, 0o600); err != nil {
		fmt.Println(err)
		return
	}
	info, _ := os.Stat(path)
	fmt.Println(info.Name(), info.Size(), info.Mode())

	_, err = os.Open(filepath.Join(dir, "missing.txt"))
	fmt.Println(errors.Is(err, fs.ErrNotExist))
	var pe *fs.PathError
	if errors.As(err, &pe) {
		fmt.Println(pe.Op, filepath.Base(pe.Path), pe.Err)
	}

	_, err = r.Write([]byte("x"))
	fmt.Println(err != nil)
}`,
    expectedOutput: `"hello\\nworld\\n" <nil>
notes.txt 12 -rw-------
true
open missing.txt no such file or directory
true`,
  },
  walkthrough: [
    { lines: [12, 24], text: "`os.Create` creates (or truncates) the file. The deferred closure closes it and, if the write itself succeeded, reports the `Close` error through the named result `err`." },
    { lines: [27, 33], text: "`os.MkdirTemp` makes a fresh directory under the system temp dir (`/tmp` here), so the program never touches your real files. `defer os.RemoveAll(dir)` cleans it up. `filepath.Join` builds the path with the OS separator." },
    { lines: [40, 49], text: "`os.OpenFile` with `O_APPEND|O_WRONLY` opens the existing file for writing at the end. No `O_CREATE`, so `perm` is irrelevant and `0` is fine. The file is closed explicitly, checking the error, because we wrote to it." },
    { lines: [51, 58], text: "`os.Open` is read-only. `io.ReadAll` reads until EOF and returns a nil error at a normal end of file: both lines are there, in order." },
    { lines: [60, 65], text: "`os.Chmod` sets the mode explicitly (the mode from `Create` would depend on the umask). `Stat` reports name, size in bytes (6 + 6 = 12) and `-rw-------`." },
    { lines: [67, 72], text: "Opening a missing file returns a `*fs.PathError`. `errors.Is` matches the cause against `fs.ErrNotExist` portably; `errors.As` exposes `Op`, `Path` and the underlying `syscall` error." },
    { lines: [74, 75], text: "Writing to a file opened with `os.Open` fails (`bad file descriptor`): the access mode is fixed at open time." },
  ],
  mistakes: [
    {
      title: 'Using os.Create when you meant to append',
      wrong: `f, err := os.Create("app.log") // truncates every time!
if err != nil {
	return err
}
defer f.Close()
fmt.Fprintln(f, msg)`,
      right: `f, err := os.OpenFile("app.log", os.O_APPEND|os.O_CREATE|os.O_WRONLY, 0o644)
if err != nil {
	return err
}
defer f.Close()
fmt.Fprintln(f, msg)`,
      explanation: "`os.Create` implies `O_TRUNC`, so each call wipes the previous contents and only the last message survives. For logs and journals use `O_APPEND|O_CREATE|O_WRONLY`.",
    },
    {
      title: 'Deferring Close before checking the error',
      wrong: `f, err := os.Open(name)
defer f.Close()
if err != nil {
	return err
}`,
      right: `f, err := os.Open(name)
if err != nil {
	return err
}
defer f.Close()`,
      explanation: "On error `f` is a nil `*os.File`. `(*os.File).Close` on nil returns `os.ErrInvalid` rather than panicking, so this happens to be harmless, but other resources (an `http.Response` body, a `sql.Rows`) do panic. Check the error first, then defer: the idiom is uniform and safe.",
    },
    {
      title: 'defer f.Close() inside a loop',
      wrong: `for _, name := range names {
	f, err := os.Open(name)
	if err != nil {
		return err
	}
	defer f.Close() // runs only when the function returns
	process(f)
}`,
      right: `for _, name := range names {
	if err := processFile(name); err != nil {
		return err
	}
}

func processFile(name string) error {
	f, err := os.Open(name)
	if err != nil {
		return err
	}
	defer f.Close()
	return process(f)
}`,
      explanation: "Deferred calls run when the **function** returns, not at the end of each iteration. With thousands of files every descriptor stays open until the loop finishes, and you can hit `too many open files`. Move the body into a helper function so each `defer` runs per file.",
    },
    {
      title: 'Ignoring the Close error on a written file',
      wrong: `f, _ := os.Create(path)
defer f.Close()
f.Write(data)
return nil`,
      right: `f, err := os.Create(path)
if err != nil {
	return err
}
if _, err := f.Write(data); err != nil {
	f.Close()
	return err
}
return f.Close()`,
      explanation: "Write errors can be delayed until `Close`, especially on network filesystems. Returning `nil` after a failed `Close` tells the caller data was saved when it may not have been.",
    },
  ],
  bestPractices: [
    "Check the open error first, then `defer f.Close()` on the next line.",
    "For files you write, return the `Close` error (named result plus deferred closure, or an explicit `return f.Close()`).",
    "Use `os.OpenFile` with explicit flags whenever you do not want truncation; `O_APPEND|O_CREATE|O_WRONLY` for logs, `O_CREATE|O_EXCL` to create exactly once.",
    "Use `0o644` for ordinary data files and `0o600` for secrets; write the `0o` prefix so the octal is obvious.",
    "Classify errors with `errors.Is(err, fs.ErrNotExist)` / `fs.ErrExist` / `fs.ErrPermission`, never by matching message text.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'The file starts as `abcdef`. What does this print? (Errors are ignored only to keep the quiz short.)',
      code: `package main

import (
	"fmt"
	"os"
	"path/filepath"
)

func main() {
	dir, _ := os.MkdirTemp("", "q")
	defer os.RemoveAll(dir)
	p := filepath.Join(dir, "f.txt")

	os.WriteFile(p, []byte("abcdef"), 0o644)
	f, _ := os.OpenFile(p, os.O_WRONLY, 0)
	f.WriteString("XY")
	f.Close()
	b, _ := os.ReadFile(p)
	fmt.Println(string(b))

	f, _ = os.Create(p)
	f.WriteString("XY")
	f.Close()
	b, _ = os.ReadFile(p)
	fmt.Println(string(b))
}`,
      answer: `XYcdef
XY`,
      explanation: "`O_WRONLY` without `O_TRUNC` or `O_APPEND` starts writing at offset 0 and **overwrites** the first two bytes, leaving the rest. `os.Create` truncates the file to zero length first, so only `XY` remains.",
    },
    {
      kind: 'mcq',
      prompt: 'Which call opens `audit.log` so that each run adds lines at the end, creating the file on first use?',
      options: [
        '`os.Create("audit.log")`',
        '`os.Open("audit.log")`',
        '`os.OpenFile("audit.log", os.O_APPEND|os.O_CREATE|os.O_WRONLY, 0o644)`',
        '`os.OpenFile("audit.log", os.O_CREATE|os.O_TRUNC|os.O_WRONLY, 0o644)`',
      ],
      answer: 2,
      explanation: "`O_APPEND` puts every write at the end, `O_CREATE` creates the file if needed, and `O_WRONLY` is the required access mode. `os.Create` and `O_TRUNC` wipe existing content; `os.Open` is read-only.",
    },
    {
      kind: 'findbug',
      prompt: 'This function is called with 50,000 file names and fails with `too many open files`. Click the line that causes it.',
      code: `func totalSize(names []string) (int64, error) {
	var total int64
	for _, name := range names {
		f, err := os.Open(name)
		if err != nil {
			return 0, err
		}
		defer f.Close()
		info, err := f.Stat()
		if err != nil {
			return 0, err
		}
		total += info.Size()
	}
	return total, nil
}`,
      bugLines: [8],
      explanation: "`defer` runs when `totalSize` returns, so every file stays open until the whole loop ends. Close each file inside the iteration (call `f.Close()` after `Stat`, or move the body into a helper with its own `defer`). Here `os.Stat(name)` would avoid opening the file at all.",
    },
    {
      kind: 'mcq',
      prompt: 'You call `os.OpenFile(p, os.O_CREATE|os.O_WRONLY, 0o666)` on Linux with the common umask `022`. The file did not exist. What mode does it get?',
      options: ['`0666`', '`0644`', '`0600`', '`0755`'],
      answer: 1,
      explanation: "The kernel clears the umask bits from the requested permissions: `0666 &^ 0022 = 0644`. Use `os.Chmod` (or `f.Chmod`) if you need an exact mode regardless of the umask.",
    },
  ],
  exercises: [
    {
      id: 'l3-files-open-close-ex1',
      title: 'Fix the log appender',
      kind: 'debug',
      difficulty: 'easy',
      prompt: md(
        "`appendLine` should add `line` plus a newline to the **end** of the file at `path`, creating the file with mode `0644` if it doesn't exist. Existing content must be kept, and any error from opening, writing **or closing** must be returned.",
        "The current version loses data. The tests write three lines and expect `\"a\\nb\\nc\\n\"`, check that pre-existing content survives, and check that a path inside a missing directory returns an error.",
      ),
      starter: `package main

import (
	"fmt"
	"os"
	"path/filepath"
)

// appendLine adds line plus a newline to the end of the file at path,
// creating the file (mode 0644) if it does not exist yet.
// It must return any error from opening, writing or closing.
func appendLine(path, line string) (err error) {
	f, err := os.Create(path)
	if err != nil {
		return err
	}
	defer f.Close()
	_, err = f.WriteString(line + "\\n")
	return err
}

func main() {
	dir, err := os.MkdirTemp("", "log")
	if err != nil {
		fmt.Println(err)
		return
	}
	defer os.RemoveAll(dir)
	p := filepath.Join(dir, "app.log")
	for _, l := range []string{"start", "work", "stop"} {
		if err := appendLine(p, l); err != nil {
			fmt.Println(err)
			return
		}
	}
	b, _ := os.ReadFile(p)
	fmt.Print(string(b))
}`,
      solution: `package main

import (
	"fmt"
	"os"
	"path/filepath"
)

// appendLine adds line plus a newline to the end of the file at path,
// creating the file (mode 0644) if it does not exist yet.
// It must return any error from opening, writing or closing.
func appendLine(path, line string) (err error) {
	f, err := os.OpenFile(path, os.O_APPEND|os.O_CREATE|os.O_WRONLY, 0o644)
	if err != nil {
		return err
	}
	defer func() {
		if cerr := f.Close(); cerr != nil && err == nil {
			err = cerr
		}
	}()
	_, err = f.WriteString(line + "\\n")
	return err
}

func main() {
	dir, err := os.MkdirTemp("", "log")
	if err != nil {
		fmt.Println(err)
		return
	}
	defer os.RemoveAll(dir)
	p := filepath.Join(dir, "app.log")
	for _, l := range []string{"start", "work", "stop"} {
		if err := appendLine(p, l); err != nil {
			fmt.Println(err)
			return
		}
	}
	b, _ := os.ReadFile(p)
	fmt.Print(string(b))
}`,
      hints: [
        "What does `os.Create` do to a file that already exists?",
        "Use `os.OpenFile(path, os.O_APPEND|os.O_CREATE|os.O_WRONLY, 0o644)`.",
        "`defer f.Close()` discards the close error. Use a deferred closure that assigns to the named result `err` when it is still nil.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"os"
	"path/filepath"
	"testing"
)

func TestAppendLine(t *testing.T) {
	p := filepath.Join(t.TempDir(), "app.log")
	for _, l := range []string{"a", "b", "c"} {
		if err := appendLine(p, l); err != nil {
			t.Fatalf("appendLine(%q): %v", l, err)
		}
	}
	got, err := os.ReadFile(p)
	if err != nil {
		t.Fatal(err)
	}
	if string(got) != "a\\nb\\nc\\n" {
		t.Fatalf("file = %q, want %q", got, "a\\nb\\nc\\n")
	}
}

func TestAppendLineExisting(t *testing.T) {
	p := filepath.Join(t.TempDir(), "app.log")
	if err := os.WriteFile(p, []byte("old\\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := appendLine(p, "new"); err != nil {
		t.Fatal(err)
	}
	got, _ := os.ReadFile(p)
	if string(got) != "old\\nnew\\n" {
		t.Fatalf("file = %q, want %q (existing content must be kept)", got, "old\\nnew\\n")
	}
}

func TestAppendLineMissingDir(t *testing.T) {
	p := filepath.Join(t.TempDir(), "no-such-dir", "app.log")
	if err := appendLine(p, "x"); err == nil {
		t.Fatal("expected an error for a file in a missing directory")
	}
}`,
      },
      expectedOutputDescription: 'All three tests pass: lines accumulate, existing content is kept, and a missing directory is reported as an error.',
    },
  ],
  summary: [
    'os.Open is read-only; os.Create is read-write and truncates; os.OpenFile takes explicit flags and a permission used only on creation.',
    'Exactly one of O_RDONLY, O_WRONLY, O_RDWR, plus O_APPEND, O_CREATE, O_EXCL, O_TRUNC as needed.',
    'The umask reduces requested permissions; use Chmod for an exact mode.',
    'Check the error, then defer Close. For written files, return the Close error too.',
    'defer runs at function return, so do not defer Close inside a long loop.',
    'Use errors.Is with fs.ErrNotExist, fs.ErrExist and fs.ErrPermission to classify failures.',
  ],
  furtherReading: [
    { title: 'Package os (Open, Create, OpenFile, File)', url: 'https://pkg.go.dev/os', kind: 'package' },
    { title: 'Package io/fs (PathError, ErrNotExist)', url: 'https://pkg.go.dev/io/fs', kind: 'package' },
    { title: 'Effective Go: Defer', url: 'https://go.dev/doc/effective_go#defer', kind: 'official' },
    { title: 'Go by Example: Writing Files', url: 'https://gobyexample.com/writing-files', kind: 'tutorial' },
  ],
  thinking: {
    model: md(
      'An `*os.File` is a borrowed slot in a small per-process table of descriptors, and the borrow ends only when you Close it. Every open needs exactly one owner who closes it, and for a file you wrote, Close is the last chance to hear that the write failed.',
    ),
    questions: [
      'Do I need to read, write, append, or create only if absent? Which flags does that imply?',
      'What should happen if the file already exists, or does not?',
      'Who owns this handle, and on which path does it get closed?',
      'Did I write to it? Then where does the Close error go?',
      'Am I opening files in a loop, and how many can be open at once?',
    ],
    approach: [
      'State the intent in words ("append to a log, create it if missing"), then map it to one access mode plus `O_APPEND`, `O_CREATE`, `O_EXCL` or `O_TRUNC`.',
      'Open, check the error, and only then `defer f.Close()`, in the function that owns the handle.',
      'For written files, make Close part of the result: return its error, or merge it into a named error result.',
      'Classify failures with `errors.Is` against `fs.ErrNotExist`, `fs.ErrExist` or `fs.ErrPermission`, never by matching message text.',
      'When processing many files, move the per-file work into its own function so each deferred Close runs as soon as that file is done.',
    ],
    rulesOfThumb: [
      'Read-only file: `defer f.Close()` and ignore its error. Written file: a Close error is a write error.',
      '`os.Create` truncates. If losing the old content would hurt, you meant `O_APPEND`, `O_EXCL`, or a temp file and rename.',
      'Request `0644` for ordinary data and `0600` for secrets; the umask can only remove bits, so Chmod when the exact mode matters.',
      'A defer inside a loop holds every file until the function returns: harmless for three files, a descriptor leak for thirty thousand.',
    ],
    misconceptions: [
      {
        myth: 'The garbage collector will close files I forget about.',
        reality: 'The runtime may eventually close an unreachable `*os.File`, but when is not guaranteed; a busy program runs out of descriptors long before. Closing is your job.',
      },
      {
        myth: 'If Write returned no error, the data is safely on disk.',
        reality: 'A successful Write usually means the kernel accepted the bytes. Errors can still surface at Close (on network file systems, for example), and only Sync asks for durability.',
      },
    ],
    models: ['one-owner-per-resource', 'errors-are-values', 'what-if-it-fails'],
  },
}
