import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l3a.ts'

export const lesson: Lesson = {
  id: 'l3-csv',
  moduleId: 'l3-m08-csv',
  title: 'Reading and writing CSV',
  minutes: 12,
  glossary: ['io-reader', 'io-eof', 'strconv', 'error-wrapping'],
  objectives: [
    'Stream records from any io.Reader with csv.Reader.Read, and know when ReadAll is acceptable',
    'Handle quoted fields, embedded commas, quotes and newlines correctly',
    'Control record shape with FieldsPerRecord and report errors with line numbers',
    'Write CSV with csv.Writer, remembering Flush and checking Error',
    'Map rows to typed values by header name',
  ],
  skills: ['backend', 'data-structures'],
  intro: md(
    "CSV looks too simple to need a library: split each line on commas. Then a field contains a comma (`\"Pen, blue\"`), a quote (`\"say \"\"hi\"\"\"`) or a newline, and the naive splitter breaks. `encoding/csv` implements the RFC 4180 format, including all of those quoting rules, on top of `io.Reader` and `io.Writer`.",
    "A `csv.Reader` hands you one **record** (a `[]string`, one element per field) per `Read` call. Everything is a string: converting `\"3\"` to an `int` or `\"12.50\"` to a float is your job, typically with `strconv`. A `csv.Writer` does the reverse and adds quotes only where needed.",
  ),
  analogy: md(
    "A CSV reader is a cashier reading items off a conveyor belt: one record at a time, never the whole truck at once. Quotes are the plastic divider bags that let an item containing a comma, or spanning two lines, travel as a single item. The writer is a packer who drops items into a box (a buffer) and only ships the box when you say `Flush`.",
  ),
  internals: md(
    "### Documented behavior",
    "- `Read` returns the next record, or `io.EOF` when the input is exhausted. Errors are `*csv.ParseError` values with `Line` and `Column`, which wrap sentinels such as `csv.ErrFieldCount`, `csv.ErrQuote` and `csv.ErrBareQuote`, so `errors.Is` and `errors.As` work.\n- `ReadAll` reads the remaining records into a `[][]string`. Convenient for small files; it holds everything in memory.\n- A field may be quoted. Inside quotes, `\"\"` is a literal quote, and commas and newlines are part of the field. A quote in an unquoted field is an error unless `LazyQuotes` is set.\n- `FieldsPerRecord`: `0` (default) means every record must have as many fields as the first; a positive value requires exactly that many; a negative value allows any number.\n- Empty lines are skipped. `Comma` changes the separator (e.g. `';'` or `'\\t'`), `Comment` sets a line-comment character, `TrimLeadingSpace` ignores leading spaces in fields.\n- `FieldPos(i)` returns the line and column where field `i` of the most recently read record started (1-based; columns count bytes).\n- `csv.Writer` quotes a field only when needed (separator, quote, `\\r`/`\\n`, or leading whitespace). It writes through a `bufio.Writer`: nothing is guaranteed to reach the underlying writer until `Flush`, and write errors are reported by `Error()` after `Flush`.",
    "### Implementation detail",
    "The Reader wraps the input in a `bufio.Reader` and parses line by line. By default each `Read` allocates a new `[]string`; setting `ReuseRecord = true` reuses the slice between calls for speed, so you must copy fields you want to keep.",
  ),
  deepDive: md(
    "### Mapping rows to structs",
    "`encoding/csv` has no struct tags. A common pattern is to read the header once, build a `map[string]int` from column name to index, and fill a struct per record. That makes your code robust to column reordering and gives you one place to validate required columns:",
    fence(`type Sale struct {
	Region string
	Qty    int
}

func parseSale(rec []string, col map[string]int) (Sale, error) {
	qty, err := strconv.Atoi(rec[col["qty"]])
	if err != nil {
		return Sale{}, err
	}
	return Sale{Region: rec[col["region"]], Qty: qty}, nil
}`),
    "### Spreadsheet injection",
    "If you export user-provided text that will be opened in a spreadsheet, a field starting with `=`, `+`, `-` or `@` may be interpreted as a formula. `encoding/csv` doesn't (and can't) sanitize this; escape such cells yourself when the consumer is a spreadsheet.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"encoding/csv"
	"errors"
	"fmt"
	"io"
	"maps"
	"os"
	"slices"
	"strconv"
	"strings"
)

const data = \`region,product,qty
north,"Pen, blue",3
south,Pad,2
north,Pad,5
\`

func totals(r io.Reader) (map[string]int, error) {
	cr := csv.NewReader(r)
	header, err := cr.Read()
	if err != nil {
		return nil, fmt.Errorf("read header: %w", err)
	}
	col := map[string]int{}
	for i, name := range header {
		col[name] = i
	}
	sums := map[string]int{}
	for {
		rec, err := cr.Read()
		if errors.Is(err, io.EOF) {
			return sums, nil
		}
		if err != nil {
			return nil, err
		}
		qty, err := strconv.Atoi(rec[col["qty"]])
		if err != nil {
			line, _ := cr.FieldPos(col["qty"])
			return nil, fmt.Errorf("line %d: bad qty: %w", line, err)
		}
		sums[rec[col["region"]]] += qty
	}
}

func main() {
	sums, err := totals(strings.NewReader(data))
	if err != nil {
		fmt.Println("error:", err)
		return
	}
	w := csv.NewWriter(os.Stdout)
	w.Write([]string{"region", "total"})
	for _, region := range slices.Sorted(maps.Keys(sums)) {
		w.Write([]string{region, strconv.Itoa(sums[region])})
	}
	w.Flush()
	if err := w.Error(); err != nil {
		fmt.Println("error:", err)
	}

	_, err = totals(strings.NewReader("region,qty\\nnorth,1\\nsouth,x\\n"))
	fmt.Println("error:", err)
	_, err = totals(strings.NewReader("region,qty\\nnorth,1,9\\n"))
	fmt.Println("error:", err)
}`,
    expectedOutput: `region,total
north,8
south,2
error: line 3: bad qty: strconv.Atoi: parsing "x": invalid syntax
error: record on line 2: wrong number of fields`,
  },
  walkthrough: [
    { lines: [15, 19], text: "The input has a header row and a quoted field containing a comma. Any `io.Reader` works: a file, an HTTP body, or here a `strings.Reader`." },
    { lines: [21, 30], text: "Read the header first and map column names to indexes, so the code doesn't depend on column order." },
    { lines: [31, 39], text: "Stream records with `Read` until `io.EOF`. Any other error (like a ragged row) is returned as-is: it already says which line." },
    { lines: [40, 46], text: "Fields are strings; convert with `strconv`. On failure, `FieldPos` gives the line of the bad field so the error is actionable." },
    { lines: [55, 63], text: "`csv.Writer` buffers output. `Flush` pushes it to `os.Stdout`, and `Error` reports any write failure. Keys are sorted with `slices.Sorted(maps.Keys(...))` so the output is deterministic." },
    { lines: [65, 68], text: "A non-numeric quantity fails with our line-numbered error. A record with three fields where the header has two fails with `csv.ErrFieldCount`, wrapped in a `*csv.ParseError`." },
  ],
  mistakes: [
    {
      title: 'Splitting lines on commas yourself',
      wrong: `for _, line := range strings.Split(data, "\\n") {
	fields := strings.Split(line, ",")
	// "Pen, blue" becomes two fields
}`,
      right: `r := csv.NewReader(strings.NewReader(data))
records, err := r.ReadAll()`,
      explanation: "Quoted fields can contain commas, doubled quotes and even newlines. Only a real CSV parser handles them; `strings.Split` silently produces misaligned columns.",
    },
    {
      title: 'Forgetting Flush (or not checking Error)',
      wrong: `w := csv.NewWriter(f)
for _, row := range rows {
	w.Write(row)
}
return nil // last rows still in the buffer`,
      right: `w := csv.NewWriter(f)
for _, row := range rows {
	if err := w.Write(row); err != nil {
		return err
	}
}
w.Flush()
return w.Error()`,
      explanation: "The Writer buffers internally. Without `Flush`, output is truncated or missing entirely; and since `Flush` itself returns nothing, the only way to learn the underlying write failed is `w.Error()`.",
    },
    {
      title: 'Keeping records while ReuseRecord is on',
      wrong: `r.ReuseRecord = true
var all [][]string
for {
	rec, err := r.Read()
	if err != nil {
		break
	}
	all = append(all, rec) // every element shares one backing array
}`,
      right: `all = append(all, slices.Clone(rec))`,
      explanation: "With `ReuseRecord`, each `Read` may overwrite the slice returned by the previous call. Clone records you keep, or leave `ReuseRecord` off.",
    },
    {
      title: 'Treating a parse error as end of input',
      wrong: `rec, err := r.Read()
if err != nil {
	break
}`,
      right: `rec, err := r.Read()
if errors.Is(err, io.EOF) {
	break
}
if err != nil {
	return err
}`,
      explanation: md(
        "Malformed input stops silently and you process half a file. Real errors look like:",
        fence(`record on line 2: wrong number of fields
parse error on line 1, column 4: bare " in non-quoted-field`, 'text'),
      ),
    },
  ],
  bestPractices: [
    "Stream with `Read` in a loop for large or unbounded inputs; use `ReadAll` only for small files.",
    "Look up columns by header name rather than hard-coding indexes.",
    "Include the line number (`FieldPos` or `*csv.ParseError`) in conversion errors.",
    "Always `Flush` the Writer and return `w.Error()`.",
    "Keep the default `FieldsPerRecord = 0` unless your data is genuinely ragged; it catches broken rows early.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'Which fields get quoted? What does this print?',
      code: `package main

import (
	"encoding/csv"
	"os"
)

func main() {
	w := csv.NewWriter(os.Stdout)
	w.Write([]string{"plain", "Pen, blue", \`say "hi"\`, " lead"})
	w.Write([]string{"a", "", "b", "c"})
	w.Flush()
}`,
      answer: `plain,"Pen, blue","say ""hi"""," lead"
a,,b,c`,
      explanation: "Fields containing the separator or a quote, and fields with a leading space, are quoted; quotes inside are doubled. Plain and empty fields are written as-is.",
    },
    {
      kind: 'predict',
      prompt: 'How many records, and what is in the second field of the second record?',
      code: `package main

import (
	"encoding/csv"
	"fmt"
	"strings"
)

func main() {
	in := "id,note\\n1,\\"two\\nlines\\"\\n\\n2,ok\\n"
	recs, err := csv.NewReader(strings.NewReader(in)).ReadAll()
	fmt.Println(len(recs), err)
	fmt.Printf("%q\\n", recs[1][1])
}`,
      answer: `3 <nil>
"two\\nlines"`,
      explanation: "The quoted field spans two lines but is one field, and the blank line is skipped. That gives the header plus two data records.",
    },
    {
      kind: 'mcq',
      prompt: 'With the default `FieldsPerRecord` (0), what happens when row 5 has one more field than the header?',
      options: [
        'The extra field is dropped',
        'Read returns an error wrapping csv.ErrFieldCount',
        'The record is returned and the count is updated',
        'Read panics',
      ],
      answer: 1,
      explanation: "0 means \"same count as the first record\". A mismatch returns a `*csv.ParseError` wrapping `ErrFieldCount` (`record on line 5: wrong number of fields`). Set it to -1 to allow ragged rows.",
    },
    {
      kind: 'findbug',
      prompt: 'The exported file is often empty or cut off. Click the line that a missing call should come right before.',
      code: `func export(w io.Writer, rows [][]string) error {
	cw := csv.NewWriter(w)
	for _, row := range rows {
		if err := cw.Write(row); err != nil {
			return err
		}
	}
	return cw.Error()
}`,
      bugLines: [7],
      explanation: "`cw.Flush()` is missing after the loop. Data sits in the Writer's buffer, and `Error()` only reports errors from writes and flushes that already happened.",
    },
  ],
  exercises: [
    {
      id: 'l3-csv-ex1',
      title: 'Expense summary',
      kind: 'challenge',
      difficulty: 'medium',
      prompt: md(
        "Implement `Summarize(r io.Reader, w io.Writer) error`. The input is CSV with a header row that contains at least the columns `category` and `amount`, **in any order**, possibly among others. Write a CSV summary to `w`:",
        fence(`category,count,total
food,2,19.75
travel,1,40.00`, 'text'),
        "- one row per category, sorted by category, with the number of rows and the total formatted with two decimals;\n- quoted fields (commas, doubled quotes) must be handled correctly, in input and output;\n- return an error if the header lacks either column, if the input is empty, if a row has the wrong number of fields, or if an amount isn't a number. The bad-amount error must mention the line, e.g. `line 3: bad amount \"abc\"`.",
      ),
      starter: `package main

import (
	"fmt"
	"io"
	"os"
	"strings"
)

// Summarize reads expense rows (a header row naming at least the columns
// "category" and "amount", in any order) and writes one row per category:
// category,count,total, sorted by category, totals with two decimals.
func Summarize(r io.Reader, w io.Writer) error {
	// TODO: read the header with csv.NewReader(r), find the columns,
	// aggregate every record, then write the summary with csv.NewWriter(w).
	return nil
}

func main() {
	in := "date,category,amount\\n2026-01-02,food,12.50\\n2026-01-03,travel,40\\n2026-01-05,food,7.25\\n"
	if err := Summarize(strings.NewReader(in), os.Stdout); err != nil {
		fmt.Println("error:", err)
	}
}`,
      solution: `package main

import (
	"encoding/csv"
	"errors"
	"fmt"
	"io"
	"maps"
	"os"
	"slices"
	"strconv"
	"strings"
)

// Summarize reads expense rows (a header row naming at least the columns
// "category" and "amount", in any order) and writes one row per category:
// category,count,total, sorted by category, totals with two decimals.
func Summarize(r io.Reader, w io.Writer) error {
	cr := csv.NewReader(r)
	header, err := cr.Read()
	if err != nil {
		return fmt.Errorf("read header: %w", err)
	}
	catCol, amtCol := -1, -1
	for i, name := range header {
		switch name {
		case "category":
			catCol = i
		case "amount":
			amtCol = i
		}
	}
	if catCol < 0 || amtCol < 0 {
		return errors.New("header must contain category and amount")
	}

	counts := map[string]int{}
	totals := map[string]float64{}
	for {
		rec, err := cr.Read()
		if errors.Is(err, io.EOF) {
			break
		}
		if err != nil {
			return err
		}
		amt, err := strconv.ParseFloat(rec[amtCol], 64)
		if err != nil {
			line, _ := cr.FieldPos(amtCol)
			return fmt.Errorf("line %d: bad amount %q", line, rec[amtCol])
		}
		counts[rec[catCol]]++
		totals[rec[catCol]] += amt
	}

	cw := csv.NewWriter(w)
	if err := cw.Write([]string{"category", "count", "total"}); err != nil {
		return err
	}
	for _, cat := range slices.Sorted(maps.Keys(totals)) {
		row := []string{cat, strconv.Itoa(counts[cat]), strconv.FormatFloat(totals[cat], 'f', 2, 64)}
		if err := cw.Write(row); err != nil {
			return err
		}
	}
	cw.Flush()
	return cw.Error()
}

func main() {
	in := "date,category,amount\\n2026-01-02,food,12.50\\n2026-01-03,travel,40\\n2026-01-05,food,7.25\\n"
	if err := Summarize(strings.NewReader(in), os.Stdout); err != nil {
		fmt.Println("error:", err)
	}
}`,
      hints: [
        "Read the header with `cr.Read()` (an empty input returns `io.EOF` here, which is an error for us) and find the two column indexes.",
        "Loop on `cr.Read()` until `errors.Is(err, io.EOF)`; use `strconv.ParseFloat` and `cr.FieldPos(amtCol)` for the line number. Keep a count map and a total map.",
        "Write with `csv.NewWriter(w)`, iterate `slices.Sorted(maps.Keys(totals))`, format with `strconv.FormatFloat(x, 'f', 2, 64)`, then `Flush` and return `Error()`.",
      ],
      check: { type: 'test', testCode: `package main

import (
	"bytes"
	"strings"
	"testing"
)

func TestSummarize(t *testing.T) {
	in := \`amount,category,note
12.50,food,lunch
40,travel,"train, return"
7.25,food,"said ""thanks"""
0.10,"office, misc",
\`
	var out bytes.Buffer
	if err := Summarize(strings.NewReader(in), &out); err != nil {
		t.Fatalf("Summarize: %v", err)
	}
	want := "category,count,total\\nfood,2,19.75\\n\\"office, misc\\",1,0.10\\ntravel,1,40.00\\n"
	if out.String() != want {
		t.Fatalf("output:\\n got %q\\nwant %q", out.String(), want)
	}
}

func TestSummarizeErrors(t *testing.T) {
	var out bytes.Buffer
	err := Summarize(strings.NewReader("category,amount\\nfood,1\\nfood,abc\\n"), &out)
	if err == nil || !strings.Contains(err.Error(), "line 3") {
		t.Fatalf("bad amount: want an error mentioning line 3, got %v", err)
	}
	if err := Summarize(strings.NewReader("category,amount\\nfood,1,extra\\n"), &out); err == nil {
		t.Fatal("ragged row: want an error")
	}
	if err := Summarize(strings.NewReader("category,price\\nfood,1\\n"), &out); err == nil {
		t.Fatal("missing amount column: want an error")
	}
	if err := Summarize(strings.NewReader(""), &out); err == nil {
		t.Fatal("empty input: want an error")
	}
}` },
      expectedOutputDescription: '`TestSummarize` and `TestSummarizeErrors` pass.',
    },
  ],
  summary: [
    'encoding/csv implements RFC 4180: quoted fields may contain commas, doubled quotes and newlines.',
    'csv.Reader.Read streams one []string record at a time; io.EOF ends the input; ReadAll is for small inputs.',
    'Errors are *csv.ParseError with line and column; FieldsPerRecord controls ragged rows.',
    'All fields are strings: convert with strconv and report the line via FieldPos.',
    'csv.Writer buffers: always Flush, then check Error.',
  ],
  furtherReading: [
    { title: 'Package encoding/csv', url: 'https://pkg.go.dev/encoding/csv', kind: 'package' },
    { title: 'RFC 4180: Common Format and MIME Type for CSV Files', url: 'https://www.rfc-editor.org/rfc/rfc4180', kind: 'spec' },
  ],
  thinking: {
    model:
      'A CSV file is a stream of **records**, not a stream of lines: a quoted field can hold commas and newlines, so only a real parser knows where a record ends. Everything that comes out is a string, and turning strings into typed values is a second, separate step where most bugs live.',
    questions: [
      'How big can this input get: can I stream it with `Read`, or is `ReadAll` safe?',
      'Who produced the file, and which dialect did they use (separator, quoting, header row, BOM)?',
      'What should happen to a malformed row: stop, skip and report, or count it?',
      'Do I map columns by position or by header name?',
      'Will my output be opened in a spreadsheet, so formula injection matters?',
    ],
    approach: [
      'Read the header first, build a name-to-index map, and fail early if a required column is missing.',
      'Loop on `Read` until `io.EOF`; treat any other error as a real failure and report its line.',
      'Convert each row in one function per row type, wrapping `strconv` errors with the field position.',
      'On the write side: `Write` records, then `Flush`, then check `Error()` before reporting success.',
      'Test with a nasty fixture: embedded commas, doubled quotes, a newline inside a field, an empty file.',
    ],
    rulesOfThumb: [
      'Stream with `Read` by default; `ReadAll` is fine only when the input is known to be small (fixtures, config).',
      'Never split on commas yourself, even for files you control; someone eventually adds a quoted field.',
      'Leave `LazyQuotes` off unless you must accept a broken producer: it hides data problems instead of reporting them.',
      'If `ReuseRecord` is on, copy any field you keep past the next `Read`.',
    ],
    misconceptions: [
      {
        myth: 'A CSV row is one line of text.',
        reality: 'A quoted field may contain newlines, so one record can span several lines. Line numbers in errors count physical lines, not records.',
      },
      {
        myth: 'If `Write` returned nil, the data has been written.',
        reality: '`csv.Writer` buffers. Problems may only show up through `Error()` after `Flush`, and the underlying file still needs its own `Close` check.',
      },
    ],
    models: ['boundaries-and-contracts', 'errors-are-values'],
  },
}
