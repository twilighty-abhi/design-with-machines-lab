import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l3a.ts'

const traceCode = `package main

import (
	"bufio"
	"fmt"
	"io"
	"strings"
)

type logReader struct{ r io.Reader }

func (l logReader) Read(p []byte) (int, error) {
	n, err := l.r.Read(p)
	fmt.Printf("  Read(len %d) = %d, %v\\n", len(p), n, err)
	return n, err
}

func main() {
	src := logReader{strings.NewReader("alpha\\nbeta\\ngamma")}
	sc := bufio.NewScanner(src)
	for sc.Scan() {
		fmt.Printf("line %q\\n", sc.Text())
	}
	fmt.Println("err:", sc.Err())
}`

type V = { name: string; type: string; value: string; changed?: boolean; pointsTo?: string }
const scanner = (buf: string, start: number, end: number, changed = false) => ({
  id: 'sc',
  label: 'bufio.Scanner (simplified)',
  fields: [
    { name: 'buf', type: '[]byte (cap 4096)', value: buf, changed },
    { name: 'start', type: 'int', value: String(start), changed },
    { name: 'end', type: 'int', value: String(end), changed },
  ],
})
const mainVars = (extra: V[] = []): V[] => [
  { name: 'src', type: 'logReader', value: '{strings.Reader}' },
  { name: 'sc', type: '*bufio.Scanner', value: '0xc000120000', pointsTo: 'sc' },
  ...extra,
]
const BUF = '"alpha\\nbeta\\ngamma"'
const O1 = '  Read(len 4096) = 16, <nil>\n'
const O2 = O1 + 'line "alpha"\n'
const O3 = O2 + 'line "beta"\n'
const O4 = O3 + '  Read(len 4080) = 0, EOF\n'
const O5 = O4 + 'line "gamma"\n'

export const lesson: Lesson = {
  id: 'l3-io-bufio',
  moduleId: 'l3-m06-file-io',
  title: 'Buffered I/O with bufio',
  minutes: 12,
  glossary: ['bufio', 'io-reader', 'io-writer', 'io-eof'],
  objectives: [
    'Explain why buffering turns many small reads and writes into few system calls',
    'Read lines and words with bufio.Scanner and always check Scanner.Err',
    'Raise the Scanner token limit with Buffer, or switch to bufio.Reader for unbounded lines',
    'Write through bufio.Writer and Flush (checking its error) before the data is needed',
  ],
  skills: ['fundamentals', 'performance'],
  intro: md(
    "Each `Read` or `Write` on an `*os.File` is a system call, which costs on the order of a microsecond or more. Reading a file one line or one byte at a time that way is slow. Package `bufio` puts a memory buffer in between: `bufio.Reader` fetches a large chunk (4096 bytes by default) and hands it out in small pieces; `bufio.Writer` collects small writes and sends them in one large `Write`.",
    "On top of the buffer, `bufio.Scanner` gives you the most common loop in Go programs: `for sc.Scan() { line := sc.Text() }`. It splits the stream into tokens (lines by default, or words, runes, bytes, or your own split function) and handles short reads, `\\r\\n` line endings and a last line with no newline.",
  ),
  analogy: md(
    "Without a buffer you walk to the well for every glass of water. `bufio.Reader` brings back a full bucket and pours glasses from it at the table. `bufio.Writer` is the dirty-dishes tray: you keep stacking plates and carry the tray to the kitchen when it is full, and you must remember to carry the **last, half-full** tray (`Flush`) or those plates never get washed.",
  ),
  visual: {
    spec: {
      kind: 'exec',
      props: {
        title: 'A Scanner draining a reader in chunks',
        code: traceCode,
        steps: [
          { line: 19, note: '`logReader` wraps a `strings.Reader` and prints every underlying `Read` call, so we can see when the Scanner actually touches its source.', frames: [{ func: 'main', vars: [{ name: 'src', type: 'logReader', value: '{strings.Reader}', changed: true }] }] },
          { line: 20, note: '`NewScanner` allocates nothing yet: the buffer is created on the first `Scan`.', frames: [{ func: 'main', vars: mainVars() }], heap: [scanner('nil', 0, 0, true)] },
          { line: 13, note: 'First `Scan`: the buffer is empty, so it allocates 4096 bytes and calls `Read` once. The source has only 16 bytes, so one read gets everything.', frames: [{ func: 'main', vars: mainVars() }, { func: 'Scanner.Scan', vars: [] }, { func: 'logReader.Read', vars: [{ name: 'len(p)', type: 'int', value: '4096' }, { name: 'n', type: 'int', value: '16', changed: true }, { name: 'err', type: 'error', value: '<nil>', changed: true }] }], heap: [scanner(BUF, 0, 16, true)] },
          { line: 14, note: 'The logging line prints the read.', frames: [{ func: 'main', vars: mainVars() }, { func: 'Scanner.Scan', vars: [] }, { func: 'logReader.Read', vars: [{ name: 'len(p)', type: 'int', value: '4096' }, { name: 'n', type: 'int', value: '16' }, { name: 'err', type: 'error', value: '<nil>' }] }], heap: [scanner(BUF, 0, 16)], output: O1 },
          { line: 22, note: '`ScanLines` finds `\\n` at index 5. The token is `buf[0:5]`; `start` moves past the newline to 6.', frames: [{ func: 'main', vars: mainVars([{ name: 'sc.Text()', type: 'string', value: '"alpha"', changed: true }]) }], heap: [scanner(BUF, 6, 16, true)], output: O2 },
          { line: 22, note: 'Second `Scan`: `beta\\n` is already in the buffer. **No `Read` call at all.** That is the whole point of buffering.', frames: [{ func: 'main', vars: mainVars([{ name: 'sc.Text()', type: 'string', value: '"beta"', changed: true }]) }], heap: [scanner(BUF, 11, 16, true)], output: O3 },
          { line: 13, note: 'Third `Scan`: `gamma` has no newline yet and EOF has not been seen, so the Scanner reads more into the free space `buf[16:4096]` (4080 bytes). The source returns `0, EOF`.', frames: [{ func: 'main', vars: mainVars() }, { func: 'Scanner.Scan', vars: [] }, { func: 'logReader.Read', vars: [{ name: 'len(p)', type: 'int', value: '4080' }, { name: 'n', type: 'int', value: '0', changed: true }, { name: 'err', type: 'error', value: 'EOF', changed: true }] }], heap: [scanner(BUF, 11, 16)], output: O4 },
          { line: 22, note: 'At EOF, the remaining bytes form the final token even without a trailing newline.', frames: [{ func: 'main', vars: mainVars([{ name: 'sc.Text()', type: 'string', value: '"gamma"', changed: true }]) }], heap: [scanner(BUF, 16, 16, true)], output: O5 },
          { line: 21, note: 'Fourth `Scan` returns false: no data left, and the Scanner remembers EOF so it does not read again.', frames: [{ func: 'main', vars: mainVars() }], heap: [scanner(BUF, 16, 16)], output: O5 },
          { line: 24, note: '`Err` returns nil because EOF is a normal end. A real read error or `token too long` would show up here.', frames: [{ func: 'main', vars: mainVars() }], heap: [scanner(BUF, 16, 16)], output: O5 + 'err: <nil>\n' },
        ],
      },
    },
    caption: md(
      "Step through three `Scan` calls over a source that logs every `Read`. One read fills the buffer with all 16 bytes; two lines come out of memory; one more read discovers EOF. The `Scanner` fields shown (`buf`, `start`, `end`) are a simplified view of real unexported fields in `bufio/scan.go`; the read sizes in the output are real.",
    ),
  },
  internals: md(
    "### API guarantees",
    "- `bufio.NewReader(r)` and `bufio.NewWriter(w)` use a 4096-byte buffer; `NewReaderSize` / `NewWriterSize` choose another size.\n- `bufio.Scanner` stops at the first error or EOF. `Scan` returns false; then `Err()` returns nil for a clean EOF and the error otherwise. **Errors are only reported through `Err`.**\n- A token may be at most `bufio.MaxScanTokenSize` (64 KiB) by default. Longer lines make `Scan` fail with `bufio.ErrTooLong` (`bufio.Scanner: token too long`). `sc.Buffer(buf, max)` sets the initial buffer and the maximum, and must be called before the first `Scan`.\n- `ScanLines` strips the trailing `\\n` and an optional `\\r` before it, and returns a final line without newline. `ScanWords` splits on Unicode white space; `ScanRunes` yields UTF-8 runes.\n- `sc.Bytes()` returns a slice into the Scanner's buffer that the next `Scan` may overwrite; `sc.Text()` returns a fresh string.\n- `bufio.Writer` keeps data in memory until the buffer fills or you call `Flush`. Once a write error occurs, every later write and `Flush` returns that same error.",
    "### Implementation detail",
    "The Scanner's buffer starts at 4096 bytes and doubles (up to the maximum) when a token doesn't fit. Before reading more, it moves unread data to the front only if the buffer is full or more than half consumed; in the trace neither was true, so the second read filled the free space `buf[16:]` (4080 bytes). If the source keeps returning `0, nil`, `Scan` gives up after 100 empty reads with `io.ErrNoProgress`, and a split function that returns empty tokens forever makes it panic.",
    "If a write to `bufio.Writer` is larger than the buffer and the buffer is empty, it is passed straight to the underlying writer with no copy.",
  ),
  deepDive: md(
    "### When to use bufio.Reader instead of Scanner",
    "Use `bufio.Reader.ReadString('\\n')` or `ReadLine` when lines can be arbitrarily long and you don't want any limit, or when you need to mix line reads with binary reads (`ReadByte`, `Peek`).",
    fence(`br := bufio.NewReader(r)
for {
	line, err := br.ReadString('\\n')
	if len(line) > 0 {
		handle(strings.TrimRight(line, "\\r\\n"))
	}
	if err == io.EOF {
		break
	}
	if err != nil {
		return err
	}
}`),
    "### Iterator style (Go 1.24)",
    "For text that is already in memory, `strings.Lines(s)` returns an `iter.Seq[string]` of lines **including** their newline, so `for line := range strings.Lines(s)` needs no Scanner at all. Scanner remains the tool for streams.",
    "### Custom split functions",
    "`sc.Split(f)` accepts any `bufio.SplitFunc`, `func(data []byte, atEOF bool) (advance int, token []byte, err error)`; for example, splitting on commas or on fixed-size records.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"bufio"
	"fmt"
	"os"
	"strings"
)

func main() {
	input := "GET /a 200\\nPOST /b 500\\n\\nGET /c 404\\n"

	sc := bufio.NewScanner(strings.NewReader(input))
	lines, failures := 0, 0
	for sc.Scan() {
		line := sc.Text()
		if line == "" {
			continue
		}
		lines++
		if strings.HasSuffix(line, " 500") {
			failures++
		}
	}
	if err := sc.Err(); err != nil {
		fmt.Println("scan:", err)
		return
	}
	fmt.Println("lines:", lines, "failures:", failures)

	words := bufio.NewScanner(strings.NewReader("  the quick\\tbrown\\n fox "))
	words.Split(bufio.ScanWords)
	n := 0
	for words.Scan() {
		n++
	}
	fmt.Println("words:", n)

	long := strings.Repeat("x", 100) + "\\n"
	small := bufio.NewScanner(strings.NewReader(long))
	small.Buffer(make([]byte, 16), 64)
	for small.Scan() {
	}
	fmt.Println("small buffer:", small.Err())

	w := bufio.NewWriter(os.Stdout)
	fmt.Fprintln(w, "buffered:", w.Buffered())
	fmt.Fprintln(w, "now buffered:", w.Buffered())
	if err := w.Flush(); err != nil {
		fmt.Println("flush:", err)
	}
}`,
    expectedOutput: `lines: 3 failures: 1
words: 4
small buffer: bufio.Scanner: token too long
buffered: 0
now buffered: 12`,
  },
  walkthrough: [
    { lines: [13, 24], text: "The classic loop: `Scan` advances to the next line and `Text` returns it without the newline. The empty line is skipped explicitly; three log lines remain, one with status 500." },
    { lines: [25, 29], text: "After the loop, check `sc.Err()`. `Scan` returning false looks the same for EOF and for failure; only `Err` tells them apart." },
    { lines: [31, 37], text: "`Split(bufio.ScanWords)` changes the token rule: runs of spaces, tabs and newlines separate words, so leading and trailing space disappear: 4 words." },
    { lines: [39, 44], text: "`Buffer(make([]byte, 16), 64)` caps tokens at 64 bytes; a 100-byte line makes `Scan` stop with `bufio.ErrTooLong`. The default cap is 64 KiB, which real log files do exceed." },
    { lines: [46, 51], text: "`bufio.Writer` holds output in memory: when the first line is formatted nothing is buffered yet (0), and by the second line the first 12 bytes (`\"buffered: 0\\n\"`) are waiting. `Flush` writes everything to stdout and reports any error." },
  ],
  mistakes: [
    {
      title: 'Forgetting to Flush a bufio.Writer',
      wrong: `func save(w io.Writer, rows []string) error {
	bw := bufio.NewWriter(w)
	for _, r := range rows {
		fmt.Fprintln(bw, r)
	}
	return nil // up to 4096 bytes never leave the buffer
}`,
      right: `func save(w io.Writer, rows []string) error {
	bw := bufio.NewWriter(w)
	for _, r := range rows {
		fmt.Fprintln(bw, r)
	}
	return bw.Flush()
}`,
      explanation: "Small outputs vanish entirely and large ones lose their tail. `Flush` is also where write errors surface, so return it rather than `defer bw.Flush()`, which discards the error.",
    },
    {
      title: 'Not checking Scanner.Err',
      wrong: `for sc.Scan() {
	count++
}
return count, nil`,
      right: `for sc.Scan() {
	count++
}
if err := sc.Err(); err != nil {
	return 0, err
}
return count, nil`,
      explanation: "A read error or an over-long line silently ends the loop early, and the function reports a partial count as success. Always check `Err` after the loop.",
    },
    {
      title: 'Hitting the 64 KiB token limit on real data',
      wrong: `sc := bufio.NewScanner(f) // a minified JSON line is 300 KB
for sc.Scan() { ... }      // stops with "token too long"`,
      right: `sc := bufio.NewScanner(f)
sc.Buffer(make([]byte, 64*1024), 4*1024*1024) // allow 4 MiB lines
for sc.Scan() { ... }`,
      explanation: "The default maximum exists to bound memory. Raise it deliberately with `Buffer` before the first `Scan`, or use `bufio.Reader.ReadString` when no limit is acceptable.",
    },
    {
      title: 'Keeping sc.Bytes() past the next Scan',
      wrong: `var lines [][]byte
for sc.Scan() {
	lines = append(lines, sc.Bytes()) // aliases the scanner's buffer
}`,
      right: `var lines []string
for sc.Scan() {
	lines = append(lines, sc.Text()) // a copy
}`,
      explanation: "`Bytes` returns a view into the internal buffer that later scans overwrite, so stored slices change under you. Copy (`bytes.Clone`) or use `Text`.",
    },
  ],
  bestPractices: [
    "Wrap files and connections in `bufio` when you do many small reads or writes; `io.Copy` and `os.ReadFile` don't need it.",
    "Use `bufio.Scanner` for line- or word-oriented input and check `sc.Err()` after every loop.",
    "Decide the maximum line length explicitly with `sc.Buffer` when input is not under your control.",
    "End every `bufio.Writer` with `return bw.Flush()` (or check its error) before closing the underlying file.",
    "Accept an `io.Reader` and do the buffering inside the function, so callers can pass files, strings or network bodies.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'Two writers share stdout, one of them buffered. What does this print?',
      code: `package main

import (
	"bufio"
	"fmt"
	"os"
)

func main() {
	w := bufio.NewWriter(os.Stdout)
	fmt.Fprintln(w, "A")
	fmt.Println("B")
	w.Flush()
	fmt.Fprintln(w, "C")
}`,
      answer: `B
A`,
      explanation: "`A` sits in the buffer while `B` goes straight to stdout. `Flush` then writes `A`. `C` is buffered after the last `Flush` and is lost when the program exits.",
    },
    {
      kind: 'mcq',
      prompt: 'A `for sc.Scan()` loop over a log file ends after 1,200 of its 50,000 lines and no error is printed. What is the most likely cause?',
      options: [
        'Scanner skips lines with \\r\\n endings',
        'Line 1,201 is longer than 64 KiB and the code never checks sc.Err()',
        'The file is too large for bufio',
        'Scan returns false on blank lines',
      ],
      answer: 1,
      explanation: "An over-long token stops the Scanner with `bufio.ErrTooLong`, visible only through `sc.Err()`. CRLF is handled by `ScanLines`, and blank lines are returned as empty tokens.",
    },
    {
      kind: 'findbug',
      prompt: 'The CSV export is always missing its last few rows. Click the buggy line.',
      code: `func export(path string, rows []string) error {
	f, err := os.Create(path)
	if err != nil {
		return err
	}
	defer f.Close()
	w := bufio.NewWriter(f)
	for _, r := range rows {
		if _, err := w.WriteString(r + "\\n"); err != nil {
			return err
		}
	}
	return nil
}`,
      bugLines: [13],
      explanation: "The function returns without `w.Flush()`, so whatever is still in the 4096-byte buffer never reaches the file. Return `w.Flush()` (and ideally the `Close` error too).",
    },
    {
      kind: 'mcq',
      prompt: 'Why does reading a 1 MB file line by line through `bufio.Scanner` make far fewer system calls than calling `f.Read` with a 1-byte buffer?',
      options: [
        'Scanner memory-maps the whole file',
        'Scanner reads large chunks into its buffer and serves many lines from memory',
        'The kernel merges 1-byte reads automatically',
        'Scanner reads the file in a background goroutine',
      ],
      answer: 1,
      explanation: "One `Read` fills thousands of bytes of buffer; subsequent tokens come from memory with no system call, as the trace showed for `beta`.",
    },
  ],
  exercises: [
    {
      id: 'l3-io-bufio-ex1',
      title: 'wc: count lines and words',
      kind: 'challenge',
      difficulty: 'medium',
      prompt: md(
        "Implement `wc(r io.Reader) (lines, words int, err error)`: the number of lines and of whitespace-separated words in `r`, like the Unix `wc` tool.",
        "- A final line without a trailing newline still counts; `\\r\\n` endings are fine.\n- Lines may be up to **1 MiB** long.\n- Any read error must be returned.",
        "The tests use a table of inputs, a 200,000-byte line read through `iotest.HalfReader`, and `iotest.ErrReader`.",
      ),
      starter: `package main

import (
	"bufio"
	"fmt"
	"io"
	"strings"
)

// wc counts lines and whitespace-separated words in r, like the Unix wc tool.
// A final line without a trailing newline still counts. Lines may be up to
// 1 MiB long.
func wc(r io.Reader) (lines, words int, err error) {
	// TODO: scan r line by line with a bufio.Scanner whose buffer allows
	// 1 MiB tokens; count lines and strings.Fields words; return sc.Err().
	_ = bufio.ScanLines
	_ = strings.Fields
	return 0, 0, nil
}

func main() {
	fmt.Println(wc(strings.NewReader("to be\\nor not to be\\nthat is")))
}`,
      solution: `package main

import (
	"bufio"
	"fmt"
	"io"
	"strings"
)

// wc counts lines and whitespace-separated words in r, like the Unix wc tool.
// A final line without a trailing newline still counts. Lines may be up to
// 1 MiB long.
func wc(r io.Reader) (lines, words int, err error) {
	sc := bufio.NewScanner(r)
	sc.Buffer(make([]byte, 64*1024), 1024*1024)
	for sc.Scan() {
		lines++
		words += len(strings.Fields(sc.Text()))
	}
	return lines, words, sc.Err()
}

func main() {
	fmt.Println(wc(strings.NewReader("to be\\nor not to be\\nthat is")))
}`,
      hints: [
        "`sc := bufio.NewScanner(r)` with the default `ScanLines` split; count one line per `Scan`.",
        "`strings.Fields(sc.Text())` splits a line into words.",
        "The default token limit is 64 KiB: call `sc.Buffer(make([]byte, 64*1024), 1024*1024)` before scanning, and return `sc.Err()` at the end.",
      ],
      check: { type: 'test', testCode: `package main

import (
	"errors"
	"strings"
	"testing"
	"testing/iotest"
)

func TestWC(t *testing.T) {
	tests := []struct {
		in           string
		lines, words int
	}{
		{"", 0, 0},
		{"one", 1, 1},
		{"one two\\n", 1, 2},
		{"to be\\nor not to be\\nthat is", 3, 8},
		{"\\n\\n  spaced   out \\t words \\n", 3, 3},
		{"crlf line\\r\\nnext\\r\\n", 2, 3},
	}
	for _, tt := range tests {
		lines, words, err := wc(strings.NewReader(tt.in))
		if err != nil || lines != tt.lines || words != tt.words {
			t.Errorf("wc(%q) = %d, %d, %v; want %d, %d, nil", tt.in, lines, words, err, tt.lines, tt.words)
		}
	}
}

func TestWCLongLine(t *testing.T) {
	in := strings.Repeat("word ", 40000) + "\\nend\\n" // first line is 200,000 bytes
	lines, words, err := wc(iotest.HalfReader(strings.NewReader(in)))
	if err != nil {
		t.Fatalf("unexpected error %v (is the scanner buffer big enough?)", err)
	}
	if lines != 2 || words != 40001 {
		t.Fatalf("got %d lines, %d words; want 2, 40001", lines, words)
	}
}

func TestWCReadError(t *testing.T) {
	boom := errors.New("disk on fire")
	_, _, err := wc(iotest.ErrReader(boom))
	if !errors.Is(err, boom) {
		t.Fatalf("err = %v, want %v", err, boom)
	}
}` },
      expectedOutputDescription: 'TestWC, TestWCLongLine and TestWCReadError pass.',
    },
    {
      id: 'l3-io-bufio-ex2',
      title: 'The vanishing report',
      kind: 'debug',
      difficulty: 'easy',
      prompt: md(
        "`writeReport` should write one `name: score` line per entry and return any write error. Run it: nothing is printed at all. Fix it so the output appears and a failing writer's error is returned.",
      ),
      starter: `package main

import (
	"bufio"
	"fmt"
	"io"
	"os"
)

// writeReport writes one "name: score" line per entry through a bufio.Writer
// and returns any write error.
func writeReport(w io.Writer, names []string, scores []int) error {
	bw := bufio.NewWriter(w)
	for i, name := range names {
		fmt.Fprintf(bw, "%s: %d\\n", name, scores[i])
	}
	return nil
}

func main() {
	if err := writeReport(os.Stdout, []string{"ada", "linus"}, []int{91, 78}); err != nil {
		fmt.Println(err)
	}
}`,
      solution: `package main

import (
	"bufio"
	"fmt"
	"io"
	"os"
)

// writeReport writes one "name: score" line per entry through a bufio.Writer
// and returns any write error.
func writeReport(w io.Writer, names []string, scores []int) error {
	bw := bufio.NewWriter(w)
	for i, name := range names {
		fmt.Fprintf(bw, "%s: %d\\n", name, scores[i])
	}
	return bw.Flush()
}

func main() {
	if err := writeReport(os.Stdout, []string{"ada", "linus"}, []int{91, 78}); err != nil {
		fmt.Println(err)
	}
}`,
      hints: [
        "Where does the formatted text go after `fmt.Fprintf(bw, ...)`?",
        "`bufio.Writer` only passes data on when its buffer fills or when you call one particular method.",
        "Replace `return nil` with `return bw.Flush()`: it writes the buffer and reports the first write error.",
      ],
      check: { type: 'test', testCode: `package main

import (
	"errors"
	"strings"
	"testing"
)

func TestWriteReport(t *testing.T) {
	var sb strings.Builder
	if err := writeReport(&sb, []string{"ada", "linus"}, []int{91, 78}); err != nil {
		t.Fatal(err)
	}
	if want := "ada: 91\\nlinus: 78\\n"; sb.String() != want {
		t.Fatalf("output %q, want %q", sb.String(), want)
	}
}

type failWriter struct{ err error }

func (f failWriter) Write(p []byte) (int, error) { return 0, f.err }

func TestWriteReportError(t *testing.T) {
	boom := errors.New("disk full")
	err := writeReport(failWriter{boom}, []string{"ada"}, []int{1})
	if !errors.Is(err, boom) {
		t.Fatalf("err = %v, want %v", err, boom)
	}
}` },
      expectedOutputDescription: 'Both tests pass: the report is written and a write error is returned.',
    },
  ],
  summary: [
    'bufio puts a 4096-byte buffer between your code and the system calls.',
    'bufio.Scanner splits a stream into lines (default), words, runes or custom tokens.',
    'Scan returns false on both EOF and error: always check sc.Err().',
    'Tokens are limited to 64 KiB unless you call sc.Buffer before scanning.',
    'bufio.Writer holds data until Flush: return bw.Flush() so data and errors are not lost.',
    'sc.Bytes() aliases the buffer; sc.Text() is a copy.',
  ],
  furtherReading: [
    { title: 'Package bufio', url: 'https://pkg.go.dev/bufio', kind: 'package' },
    { title: 'Go by Example: Line Filters', url: 'https://gobyexample.com/line-filters', kind: 'tutorial' },
    { title: 'Go by Example: Reading Files', url: 'https://gobyexample.com/reading-files', kind: 'tutorial' },
  ],
  thinking: {
    model: md(
      'A buffer trades a little memory and delay for far fewer system calls, and the delay is the whole story: a `bufio.Reader` may hold bytes you have not consumed yet, and a `bufio.Writer` holds bytes the world has not seen yet. Nearly every bufio bug is forgetting what is still sitting in the buffer.',
    ),
    questions: [
      'How many system calls does this loop make per line or per byte?',
      'If this is a writer, where is Flush called, and is its error returned?',
      'Can one token (line) be longer than 64 KiB in real data?',
      'Am I keeping `sc.Bytes()` past the next Scan?',
      'After the loop, did I check `sc.Err()` to tell end-of-input from failure?',
    ],
    approach: [
      'Wrap the raw file or connection once, close to where it is opened, and pass the buffered value down.',
      'For line-oriented input use a Scanner; call `sc.Buffer` before the first Scan if lines can be long, or use `bufio.Reader.ReadString` for unbounded lines.',
      'After the loop, check `sc.Err()`.',
      'For output, call `bw.Flush()` at the end and return its error (or merge it into a named error result).',
      'Measure on a large input before and after: the win is big for many small writes and near zero for a few large ones.',
    ],
    rulesOfThumb: [
      'Many small writes to a file or socket? Buffer them. One big `[]byte`? Buffering adds nothing.',
      'Do not mix reads from a `bufio.Reader` and from the reader underneath it: the buffer has already taken bytes ahead of you.',
      'In a request-and-reply protocol, Flush before waiting for the reply, or both sides wait forever.',
    ],
    misconceptions: [
      {
        myth: 'Closing the file flushes the `bufio.Writer` on top of it.',
        reality: '`bufio.Writer` knows nothing about the file being closed; bytes still in its buffer are lost unless you call Flush first.',
      },
    ],
    models: ['measure-before-optimizing', 'run-it-in-your-head'],
  },
}
