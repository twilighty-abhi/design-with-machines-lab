import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l3a.ts'

export const lesson: Lesson = {
  id: 'l3-io-safe-writes',
  moduleId: 'l3-m06-file-io',
  title: 'Writing files safely',
  minutes: 10,
  glossary: ['atomic-rename', 'os-root', 'named-result', 'defer', 'bufio'],
  objectives: [
    'Choose between os.WriteFile and streaming writes, and know what each guarantees',
    'Explain why a crash or error halfway through a write can corrupt the file',
    'Replace a file atomically with a temp file in the same directory, Sync, Close and Rename',
    'Clean up temporary files on every error path',
  ],
  skills: ['production', 'errors'],
  intro: md(
    "`os.WriteFile(name, data, perm)` is the simplest way to save bytes: open with `O_TRUNC`, write, close. It is fine for scratch files, but it is **not** safe for files that matter. It truncates first, so if the program crashes, the disk fills up or the encoder fails halfway, the old content is gone and the new content is incomplete. A config file left as `{\"vers` will break the next start.",
    "The standard fix is **write to a temporary file, then rename it over the original**. On Unix, `rename` within one file system atomically replaces the target: other processes see either the complete old file or the complete new one, never a mix. This lesson builds that pattern and its error handling.",
  ),
  analogy: md(
    "Truncate-and-write is repainting a shop sign while it hangs over the door: for a while customers see half a word. The atomic pattern is painting a new sign in the back room, letting it dry (`Sync`), then swapping it in one motion (`Rename`). If you spill the paint, you throw the new board away (`Remove`) and the old sign was never touched.",
  ),
  internals: md(
    "### API guarantees (package os)",
    "- `os.WriteFile` creates the file with `perm` (before umask) if missing; otherwise it truncates it **without changing permissions**. Its doc warns that a failure mid-operation can leave the file partially written.\n- `os.CreateTemp(dir, pattern)` creates a new, uniquely named file with mode `0600` (before umask); a `*` in the pattern is replaced by a random string. It is the caller's job to remove it.\n- `(*File).Sync` commits the file's contents to stable storage.\n- `os.Rename(old, new)` replaces `new` if it exists and is not a directory. The doc says that **on non-Unix platforms Rename is not atomic, even within one directory**, and that restrictions apply across directories.",
    "### Operating-system behaviour",
    "- POSIX `rename(2)` within one file system is atomic with respect to other processes: a reader opening the path gets the old file or the new one.\n- Rename **cannot cross file systems** (`invalid cross-device link`, `EXDEV`). That is why the temp file must be created in the **same directory** as the target, not in `os.TempDir()`, which is often a separate `tmpfs`.\n- After `Write` returns, data may still be only in the page cache. Without `Sync`, a power loss right after the rename can leave a renamed but empty or partial file on some file systems. For full durability you also sync the **directory** so the rename itself is persisted.",
  ),
  deepDive: md(
    "### Syncing the directory",
    "A rename is a change to the directory. To make it survive power loss on Linux, open the directory and `Sync` it after the rename:",
    fence(`d, err := os.Open(filepath.Dir(path))
if err != nil {
	return err
}
defer d.Close()
return d.Sync()`),
    "Databases and package managers do this; a CLI saving its settings usually doesn't need to. Know the trade-off: each `Sync` waits for the disk, often milliseconds.",
    "### Windows",
    "`os.Rename` on Windows replaces the target, but the doc makes no atomicity promise and the rename can fail if another process has the file open. Cross-platform tools often retry briefly on Windows.",
    "### Streaming vs whole-buffer writes",
    "`os.WriteFile` needs the whole content in memory. For large or generated output, stream into the temp file through `bufio.Writer`, an encoder or `io.Copy`; the atomic rename works the same way.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
)

// writeAtomic replaces path with whatever write produces, or leaves it untouched.
func writeAtomic(path string, perm os.FileMode, write func(io.Writer) error) (err error) {
	tmp, err := os.CreateTemp(filepath.Dir(path), "."+filepath.Base(path)+".tmp-*")
	if err != nil {
		return err
	}
	defer func() {
		if err != nil {
			tmp.Close()
			os.Remove(tmp.Name())
		}
	}()
	if err := write(tmp); err != nil {
		return err
	}
	if err := tmp.Chmod(perm); err != nil {
		return err
	}
	if err := tmp.Sync(); err != nil {
		return err
	}
	if err := tmp.Close(); err != nil {
		return err
	}
	return os.Rename(tmp.Name(), path)
}

func main() {
	dir, err := os.MkdirTemp("", "atomic")
	if err != nil {
		fmt.Println(err)
		return
	}
	defer os.RemoveAll(dir)
	cfg := filepath.Join(dir, "config.json")

	err = writeAtomic(cfg, 0o644, func(w io.Writer) error {
		_, err := io.WriteString(w, \`{"version": 1}\`)
		return err
	})
	fmt.Println("v1:", err)

	err = writeAtomic(cfg, 0o644, func(w io.Writer) error {
		io.WriteString(w, \`{"vers\`)
		return errors.New("encoder crashed")
	})
	fmt.Println("v2:", err)

	data, _ := os.ReadFile(cfg)
	fmt.Println(string(data))

	entries, _ := os.ReadDir(dir)
	for _, e := range entries {
		info, _ := e.Info()
		fmt.Println(e.Name(), info.Mode())
	}
}`,
    expectedOutput: `v1: <nil>
v2: encoder crashed
{"version": 1}
config.json -rw-r--r--`,
  },
  walkthrough: [
    { lines: [12, 16], text: "The temp file goes in the **same directory** as the target, so the final rename stays on one file system. A leading `.` keeps it out of casual listings, and `*` becomes a random suffix, so concurrent writers never collide." },
    { lines: [17, 22], text: "One deferred cleanup covers every failure below: if the named result `err` is non-nil, close and delete the temp file. On success it does nothing." },
    { lines: [23, 25], text: "The caller's `write` function streams into the temp file. If it fails, we return before touching the real file." },
    { lines: [26, 34], text: "Set the final permissions (CreateTemp uses `0600`), `Sync` the data to stable storage, and `Close`, checking each error. Only a fully written, closed file proceeds." },
    { lines: [35, 35], text: "`os.Rename` swaps the new file in. Readers see either the old or the new file." },
    { lines: [47, 57], text: "The first save succeeds. The second writes half a JSON document and then fails: the temp file is removed and `config.json` is untouched." },
    { lines: [59, 66], text: "The file still holds version 1 and has mode `-rw-r--r--`; no temp file is left in the directory." },
  ],
  mistakes: [
    {
      title: 'Overwriting important files in place',
      wrong: `data, err := json.Marshal(cfg)
if err != nil {
	return err
}
return os.WriteFile("config.json", data, 0o644)`,
      right: `return writeAtomic("config.json", 0o644, func(w io.Writer) error {
	return json.NewEncoder(w).Encode(cfg)
})`,
      explanation: "`os.WriteFile` truncates before writing. A crash, a full disk or a killed process mid-write leaves a truncated or empty file, and the previous good version is gone. Use the temp-file-and-rename pattern for anything you can't regenerate.",
    },
    {
      title: 'Creating the temp file in the system temp directory',
      wrong: `tmp, err := os.CreateTemp("", "config-*")`,
      right: `tmp, err := os.CreateTemp(filepath.Dir(path), ".config-*")`,
      explanation: "`/tmp` is frequently a different file system from the target, and `os.Rename` across file systems fails with `invalid cross-device link`. Whether it happens to share a file system with your target is a deployment detail you don't control. Create the temp file next to its destination.",
    },
    {
      title: 'Renaming before closing, or ignoring Close and Sync errors',
      wrong: `tmp.Write(data)
os.Rename(tmp.Name(), path) // still open, errors unchecked
tmp.Close()`,
      right: `if _, err := tmp.Write(data); err != nil {
	return err
}
if err := tmp.Sync(); err != nil {
	return err
}
if err := tmp.Close(); err != nil {
	return err
}
return os.Rename(tmp.Name(), path)`,
      explanation: "Write errors may only surface at `Sync` or `Close`. Renaming first installs a file that may be incomplete, which defeats the point. Finish and verify the temp file, then rename.",
    },
  ],
  bestPractices: [
    "Use `os.WriteFile` for scratch output; use temp-file-plus-rename for configs, state files and anything users would lose.",
    "Create the temp file in the destination's directory with `os.CreateTemp(filepath.Dir(path), \".name-*\")`.",
    "Check every error in order: write, (flush), `Chmod`, `Sync`, `Close`, `Rename`; remove the temp file on any failure.",
    "Set permissions explicitly with `Chmod`, since `CreateTemp` uses `0600`.",
    "Sync the parent directory too when durability across power loss matters.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: '`os.WriteFile` is called twice on the same path with different permissions. What does this print?',
      code: `package main

import (
	"fmt"
	"os"
	"path/filepath"
)

func main() {
	dir, _ := os.MkdirTemp("", "q")
	defer os.RemoveAll(dir)
	p := filepath.Join(dir, "secret.txt")

	os.WriteFile(p, []byte("first"), 0o600)
	os.WriteFile(p, []byte("2nd"), 0o644)

	info, _ := os.Stat(p)
	data, _ := os.ReadFile(p)
	fmt.Println(info.Mode(), string(data))
}`,
      answer: `-rw------- 2nd`,
      explanation: "The first call creates the file with `0600`. The second truncates and rewrites the existing file **without changing permissions**, so the `0644` argument is ignored.",
    },
    {
      kind: 'mcq',
      prompt: 'Why must the temporary file be created in the same directory as the file it will replace?',
      options: [
        'os.CreateTemp cannot create files in /tmp',
        'So the rename stays within one file system, where it is atomic and permitted',
        'So the temp file inherits the target\'s permissions',
        'Because os.Rename only accepts relative paths',
      ],
      answer: 1,
      explanation: "`rename` only works within one file system (otherwise `EXDEV`, invalid cross-device link), and that is also where it is atomic. The system temp directory is often a different mount.",
    },
    {
      kind: 'findbug',
      prompt: 'After an error in `encode`, the directory slowly fills with `.state-*` files. Click the line where the cleanup is missing.',
      code: `func save(path string, s State) error {
	tmp, err := os.CreateTemp(filepath.Dir(path), ".state-*")
	if err != nil {
		return err
	}
	if err := encode(tmp, s); err != nil {
		return err
	}
	if err := tmp.Close(); err != nil {
		os.Remove(tmp.Name())
		return err
	}
	return os.Rename(tmp.Name(), path)
}`,
      bugLines: [7],
      explanation: "When `encode` fails, the function returns with the temp file still open and on disk. Close and remove it there too, or better, use one deferred cleanup keyed on a named `err` result so no path can forget.",
    },
  ],
  exercises: [
    {
      id: 'l3-io-safe-writes-ex1',
      title: 'Save without losing data',
      kind: 'debug',
      difficulty: 'medium',
      prompt: md(
        "`saveLines` writes one line per string to `path` (mode `0644`). It rejects any line containing `\\n`, but by then it has already truncated the file, destroying the user's data.",
        "Rewrite it so that the replacement is **atomic**: on success the file contains exactly the new lines with mode `0644`; on any error the existing file is left exactly as it was; and in both cases **no temporary files remain** in the directory. A missing directory must return an error.",
      ),
      starter: `package main

import (
	"bufio"
	"fmt"
	"os"
	"path/filepath"
	"strings"
)

// saveLines atomically replaces path with lines, one per line, mode 0644.
// If any line contains "\\n" it returns an error and the existing file at
// path is left exactly as it was. No temporary files may be left behind.
func saveLines(path string, lines []string) error {
	// TODO: this version truncates path immediately, so a failure halfway
	// destroys the old content. Write to a temporary file in the same
	// directory instead, then rename it over path.
	f, err := os.Create(path)
	if err != nil {
		return err
	}
	defer f.Close()
	w := bufio.NewWriter(f)
	for _, l := range lines {
		if strings.Contains(l, "\\n") {
			return fmt.Errorf("line %q contains a newline", l)
		}
		w.WriteString(l)
		w.WriteByte('\\n')
	}
	return w.Flush()
}

func main() {
	dir, err := os.MkdirTemp("", "save")
	if err != nil {
		fmt.Println(err)
		return
	}
	defer os.RemoveAll(dir)
	p := filepath.Join(dir, "todo.txt")
	fmt.Println(saveLines(p, []string{"write lesson", "verify"}))
	fmt.Println(saveLines(p, []string{"oops\\nbroken"}))
	b, _ := os.ReadFile(p)
	fmt.Print(string(b))
}`,
      solution: `package main

import (
	"bufio"
	"fmt"
	"os"
	"path/filepath"
	"strings"
)

// saveLines atomically replaces path with lines, one per line, mode 0644.
// If any line contains "\\n" it returns an error and the existing file at
// path is left exactly as it was. No temporary files may be left behind.
func saveLines(path string, lines []string) (err error) {
	tmp, err := os.CreateTemp(filepath.Dir(path), ".tmp-*")
	if err != nil {
		return err
	}
	defer func() {
		if err != nil {
			tmp.Close()
			os.Remove(tmp.Name())
		}
	}()
	w := bufio.NewWriter(tmp)
	for _, l := range lines {
		if strings.Contains(l, "\\n") {
			return fmt.Errorf("line %q contains a newline", l)
		}
		w.WriteString(l)
		w.WriteByte('\\n')
	}
	if err := w.Flush(); err != nil {
		return err
	}
	if err := tmp.Chmod(0o644); err != nil {
		return err
	}
	if err := tmp.Close(); err != nil {
		return err
	}
	return os.Rename(tmp.Name(), path)
}

func main() {
	dir, err := os.MkdirTemp("", "save")
	if err != nil {
		fmt.Println(err)
		return
	}
	defer os.RemoveAll(dir)
	p := filepath.Join(dir, "todo.txt")
	fmt.Println(saveLines(p, []string{"write lesson", "verify"}))
	fmt.Println(saveLines(p, []string{"oops\\nbroken"}))
	b, _ := os.ReadFile(p)
	fmt.Print(string(b))
}`,
      hints: [
        "Create the temp file with `os.CreateTemp(filepath.Dir(path), \".tmp-*\")` so it is on the same file system as `path`.",
        "Make `err` a named result and add a deferred function that closes and removes the temp file when `err != nil`.",
        "After the loop: `Flush` the `bufio.Writer`, `Chmod(0o644)`, `Close`, then `os.Rename(tmp.Name(), path)`, checking each error.",
      ],
      check: { type: 'test', testCode: `package main

import (
	"os"
	"path/filepath"
	"testing"
)

func onlyFile(t *testing.T, dir, want string) {
	t.Helper()
	entries, err := os.ReadDir(dir)
	if err != nil {
		t.Fatal(err)
	}
	if len(entries) != 1 || entries[0].Name() != want {
		var names []string
		for _, e := range entries {
			names = append(names, e.Name())
		}
		t.Fatalf("directory contains %q, want only %q (temp files left behind?)", names, want)
	}
}

func TestSaveLines(t *testing.T) {
	dir := t.TempDir()
	p := filepath.Join(dir, "todo.txt")
	if err := saveLines(p, []string{"a", "b"}); err != nil {
		t.Fatal(err)
	}
	if err := saveLines(p, []string{"c"}); err != nil {
		t.Fatal(err)
	}
	got, _ := os.ReadFile(p)
	if string(got) != "c\\n" {
		t.Fatalf("file = %q, want %q", got, "c\\n")
	}
	info, err := os.Stat(p)
	if err != nil {
		t.Fatal(err)
	}
	if info.Mode().Perm() != 0o644 {
		t.Fatalf("mode = %v, want -rw-r--r--", info.Mode().Perm())
	}
	onlyFile(t, dir, "todo.txt")
}

func TestSaveLinesFailureKeepsOriginal(t *testing.T) {
	dir := t.TempDir()
	p := filepath.Join(dir, "todo.txt")
	if err := os.WriteFile(p, []byte("keep me\\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := saveLines(p, []string{"fine", "bad\\nline", "never"}); err == nil {
		t.Fatal("expected an error for a line containing a newline")
	}
	got, _ := os.ReadFile(p)
	if string(got) != "keep me\\n" {
		t.Fatalf("original file changed to %q; a failed save must leave it untouched", got)
	}
	onlyFile(t, dir, "todo.txt")
}

func TestSaveLinesMissingDir(t *testing.T) {
	p := filepath.Join(t.TempDir(), "missing", "todo.txt")
	if err := saveLines(p, []string{"x"}); err == nil {
		t.Fatal("expected an error when the directory does not exist")
	}
}` },
      expectedOutputDescription: 'All three tests pass: content and mode are right, a failed save keeps the original, and no temp files are left.',
    },
  ],
  summary: [
    'os.WriteFile truncates then writes; a failure midway leaves a partial file.',
    'Atomic replace: CreateTemp in the same directory, write, Chmod, Sync, Close, Rename.',
    'Rename is atomic within one file system on Unix; it cannot cross file systems.',
    'Remove the temp file on every error path; a deferred cleanup on a named err does it once.',
    'CreateTemp uses mode 0600; set the final mode explicitly.',
    'Sync the directory too when the rename must survive power loss.',
  ],
  furtherReading: [
    { title: 'Package os: Rename, CreateTemp, WriteFile', url: 'https://pkg.go.dev/os', kind: 'package' },
    { title: 'Go by Example: Temporary Files and Directories', url: 'https://gobyexample.com/temporary-files-and-directories', kind: 'tutorial' },
    { title: 'rename(2) — Linux manual page', url: 'https://man7.org/linux/man-pages/man2/rename.2.html', kind: 'official' },
  ],
  thinking: {
    model: md(
      'At any instant a reader, or a machine rebooting after a crash, may look at your file. Design the write so that every such instant shows either the complete old version or the complete new one: build the new version off to the side, make it durable, then swap it in with one atomic rename.',
    ),
    questions: [
      'If the process dies after any line of this function, what does the file contain?',
      'Is the temp file in the same directory, and so on the same file system, as the target?',
      'Which errors am I checking: Write, Sync, Close, Rename?',
      'Who removes the temp file when something fails?',
      'Must this change survive power loss, or only a process crash?',
    ],
    approach: [
      'Classify the file: scratch (`os.WriteFile` is fine) or state someone depends on (atomic replace).',
      'Create the temp file in the target directory, write, set the final mode, Sync, Close, then Rename over the target.',
      'Wire cleanup once: on any error after the temp file exists, remove it.',
      'When the change must survive power loss, also Sync the parent directory after the Rename.',
      'Test the failure path: make the encoder fail halfway and check that the original is untouched and no temp file is left behind.',
    ],
    rulesOfThumb: [
      'Never truncate the only copy of something you cannot regenerate.',
      'Rename replaces atomically only within one file system on Unix; Windows semantics differ, so test there if you ship there.',
      'A recognisable temp name pattern (for example `.config-*.tmp`) makes leftovers easy to spot and clean up.',
    ],
    misconceptions: [
      {
        myth: '`os.WriteFile` is atomic because it is a single function call.',
        reality: 'It opens with `O_TRUNC` and then writes; a crash in between leaves an empty or partial file.',
      },
      {
        myth: 'Rename alone makes the change durable.',
        reality: 'Rename gives atomic visibility. Surviving power loss also needs Sync on the file before the rename and on the directory after it.',
      },
    ],
    models: ['what-if-it-fails', 'invariants-first'],
  },
}
