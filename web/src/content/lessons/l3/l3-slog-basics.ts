import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l3d.ts'

export const lesson: Lesson = {
  id: 'l3-slog-basics',
  moduleId: 'l3-m29-structured-logging',
  title: 'Structured logging with log/slog',
  minutes: 14,
  objectives: [
    'Explain what a structured log record is: time, level, message and key-value attributes',
    'Log with slog key-value pairs and typed Attrs (slog.String, slog.Int, LogAttrs)',
    'Choose between TextHandler (key=value) and JSONHandler output',
    'Configure HandlerOptions: minimum Level, ReplaceAttr (for example, removing the time), AddSource',
    'Recognize the !BADKEY mistake and let go vet catch it',
  ],
  skills: ['production'],
  intro: md(
    "`log/slog`, added in **Go 1.21**, is the standard library's structured logger. Instead of a formatted sentence, each call produces a **record**: a time, a **level**, a constant message, and a list of **attributes** (key-value pairs). `logger.Info(\"order placed\", \"order_id\", 7)` says *what* happened in the message and puts the variable parts in fields.",
    "Why it matters: log pipelines (Loki, Elasticsearch, CloudWatch, and so on) can filter `order_id=7` or `level>=WARN` directly, without regular expressions that break when someone rewords a message. Before 1.21 Go services reached for third-party loggers (zap, zerolog, logrus) for this; `slog` standardizes the API so libraries and apps can share one logger type.",
    "`slog` splits the work in two. The **`Logger`** is the front end you call. A **`Handler`** decides whether a record is enabled and how it's formatted and written. The standard library ships `TextHandler` (`key=value` pairs) and `JSONHandler` (one JSON object per line), and you can write your own.",
  ),
  analogy: md(
    "An unstructured log line is a handwritten note: \"Ada paid 19.99 for order 7 at noon.\" A structured record is the same event entered in a form with labeled boxes: *event* = order placed, *order* = 7, *total* = 19.99. A person can read either, but only the form can be sorted, filtered and totaled by a machine. The handler is the printer that decides whether the form comes out as a line of `key=value` text or as JSON.",
  ),
  internals: md(
    "### Documented behavior",
    "- **Levels are integers**: `LevelDebug` = -4, `LevelInfo` = 0, `LevelWarn` = 4, `LevelError` = 8. The gaps leave room for custom levels; `LevelWarn+2` prints as `WARN+2`. A handler drops records below its minimum level (`HandlerOptions.Level`, default Info).\n- **Arguments** after the message are read as alternating key, value pairs; an argument that is already an `Attr` is used as is. A value without a key becomes the attribute `!BADKEY`.\n- **TextHandler** writes `time=… level=INFO msg=… k=v`, quoting values that contain spaces or special characters. **JSONHandler** writes one JSON object per line; `time.Duration` becomes integer nanoseconds and an `error` attribute becomes its `Error()` string.\n- **`ReplaceAttr`** is called for every non-group attribute, including the built-ins `time`, `level`, `msg` and (with `AddSource`) `source`. Returning a zero `Attr` removes it. This is how you rename keys, redact fields, or drop the time for stable output.\n- The package-level functions (`slog.Info`, ...) use the default logger. Until you call `slog.SetDefault`, it writes through the `log` package's default logger, which looks like `2026/12/23 10:00:00 INFO server started port=8080`.",
    "### Implementation detail",
    "`Logger.Info` first asks the handler `Enabled(ctx, level)`. If the level is disabled it returns before building a `Record`, so disabled debug logs are cheap, though the *arguments* are still evaluated by Go before the call. `Record` stores the first few attributes inline to avoid allocations, and `slog.Value` holds common values (ints, floats, bools, durations, times, strings) without boxing them in an `interface{}`. That's why `LogAttrs` with typed constructors like `slog.Int` is the fastest form.",
    "### go vet",
    "`go vet` includes a `slog` analyzer that flags mismatched key-value arguments before the program ever runs (see the mistakes below).",
  ),
  deepDive: md(
    "### Changing the level at run time",
    "`HandlerOptions.Level` accepts any `Leveler`. Pass a `*slog.LevelVar` and you can change the level while the program runs, for example from an admin endpoint:",
    fence(`var level slog.LevelVar // zero value is Info
h := slog.NewJSONHandler(os.Stdout, &slog.HandlerOptions{Level: &level})
slog.SetDefault(slog.New(h))
// later:
level.Set(slog.LevelDebug)`),
    "### Newer additions",
    "- `slog.DiscardHandler` (Go 1.24) is a handler that drops everything: handy as a default logger in libraries and tests.\n- `slog.NewMultiHandler` (Go 1.26) fans each record out to several handlers, for example JSON to a file and text to the terminal.",
    "### Source locations",
    "`AddSource: true` adds a `source` attribute with the function, file and line of the log call. It costs a `runtime.Callers` lookup per record, so many services enable it only at debug level or not at all.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"context"
	"log/slog"
	"os"
	"time"
)

// dropTime removes the top-level time attribute so the output is repeatable.
func dropTime(groups []string, a slog.Attr) slog.Attr {
	if a.Key == slog.TimeKey && len(groups) == 0 {
		return slog.Attr{}
	}
	return a
}

func main() {
	opts := &slog.HandlerOptions{Level: slog.LevelInfo, ReplaceAttr: dropTime}

	text := slog.New(slog.NewTextHandler(os.Stdout, opts))
	text.Info("server started", "port", 8080, "tls", false)
	text.Warn("slow request", "path", "/items", "took", 1500*time.Millisecond)
	text.Debug("cache miss", "key", "items:7") // below Info: dropped

	jsonLog := slog.New(slog.NewJSONHandler(os.Stdout, opts))
	jsonLog.Info("order placed", "order_id", 7, "total", 19.99, "note", \`say "hi"\`)
	jsonLog.Error("payment failed", slog.String("provider", "acme"), slog.Int("attempt", 3))

	// LogAttrs takes only Attrs: no key/value pairing mistakes, fewer allocations.
	jsonLog.LogAttrs(context.Background(), slog.LevelInfo, "done",
		slog.Bool("ok", true), slog.Duration("elapsed", 2*time.Second))
}`,
    expectedOutput: `level=INFO msg="server started" port=8080 tls=false
level=WARN msg="slow request" path=/items took=1.5s
{"level":"INFO","msg":"order placed","order_id":7,"total":19.99,"note":"say \\"hi\\""}
{"level":"ERROR","msg":"payment failed","provider":"acme","attempt":3}
{"level":"INFO","msg":"done","ok":true,"elapsed":2000000000}`,
  },
  walkthrough: [
    { lines: [10, 16], text: "A `ReplaceAttr` function sees every attribute before it's written. Returning the zero `Attr` for the top-level `time` key removes the timestamp. Real services keep the time; here it would make the output different on every run." },
    { lines: [18, 19], text: "One `HandlerOptions` value is shared by both handlers: minimum level Info, plus the time remover." },
    { lines: [21, 24], text: "The `TextHandler` writes `key=value` pairs and quotes values with spaces. Durations use `time.Duration.String` (`1.5s`). The `Debug` call is below the minimum level, so the handler reports it disabled and nothing is written." },
    { lines: [26, 28], text: "The `JSONHandler` writes one object per line. Numbers stay numbers, and strings are JSON-escaped. Typed constructors such as `slog.String` and `slog.Int` can be mixed with plain key-value pairs." },
    { lines: [30, 32], text: "`LogAttrs` accepts only `Attr` values. It can't produce `!BADKEY` and avoids converting arguments to `any`. Note that JSON encodes the duration as integer nanoseconds." },
  ],
  mistakes: [
    {
      title: 'A value without a key (!BADKEY)',
      wrong: `id := 42
logger.Info("user loaded", id)`,
      right: `logger.Info("user loaded", "id", id)
// or: logger.Info("user loaded", slog.Int("id", id))`,
      explanation: md(
        "Arguments are read as key, value pairs, so a lone value becomes `!BADKEY=42` in the output. `go vet` catches it:",
        fence(`main.go:16:24: slog.Logger.Info arg "id" should be a string or a slog.Attr (possible missing key or value)`, 'text'),
      ),
    },
    {
      title: 'Formatting values into the message',
      wrong: `logger.Info(fmt.Sprintf("order %d placed by %s", id, user))`,
      right: `logger.Info("order placed", "order_id", id, "user", user)`,
      explanation: "A message built with `Sprintf` is different on every call, so you can't group or count events by message, and the IDs aren't searchable fields. Keep the message constant and put the variable parts in attributes.",
    },
    {
      title: 'A missing final value',
      wrong: `logger.Warn("retrying", "attempt", n, "err")`,
      right: `logger.Warn("retrying", "attempt", n, "err", err)`,
      explanation: md(
        "The trailing key has no value and is logged as `!BADKEY=err`. `go vet` reports:",
        fence(`main.go:17:2: call to slog.Logger.Warn missing a final value`, 'text'),
      ),
    },
    {
      title: 'Removing the time with the wrong check',
      wrong: `ReplaceAttr: func(groups []string, a slog.Attr) slog.Attr {
	if a.Key == "time" {
		return slog.Attr{}
	}
	return a
}`,
      right: `ReplaceAttr: func(groups []string, a slog.Attr) slog.Attr {
	if a.Key == slog.TimeKey && len(groups) == 0 {
		return slog.Attr{}
	}
	return a
}`,
      explanation: "`ReplaceAttr` is also called for attributes inside groups. Without the `len(groups) == 0` check, a user attribute such as `slog.Group(\"job\", \"time\", t)` would silently disappear too. Use the `slog.TimeKey` constant rather than a string literal.",
    },
  ],
  bestPractices: [
    "Keep messages constant and lowercase (`\"order placed\"`); put variable data in attributes.",
    "Use consistent attribute keys across the codebase (`user_id`, not `uid` in one place and `userID` in another).",
    "Use `JSONHandler` for logs that machines ingest and `TextHandler` for local development.",
    "Prefer typed Attrs (`slog.Int`, `slog.String`) or `LogAttrs` in hot paths, and run `go vet` to catch pairing mistakes.",
    "Configure the handler once in `main` and pass the `*slog.Logger` down, or set it with `slog.SetDefault`.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'The handler\'s minimum level is Warn. What does this print?',
      code: `package main

import (
	"context"
	"log/slog"
	"os"
)

func main() {
	opts := &slog.HandlerOptions{
		Level: slog.LevelWarn,
		ReplaceAttr: func(groups []string, a slog.Attr) slog.Attr {
			if a.Key == slog.TimeKey && len(groups) == 0 {
				return slog.Attr{}
			}
			return a
		},
	}
	log := slog.New(slog.NewTextHandler(os.Stdout, opts))
	log.Info("starting", "port", 80)
	log.Warn("disk low", "free", "2GB", "path", "/var")
	log.Error("boom", "err", "bad thing")
	log.Log(context.Background(), slog.LevelWarn+2, "custom level")
}`,
      answer: `level=WARN msg="disk low" free=2GB path=/var
level=ERROR msg=boom err="bad thing"
level=WARN+2 msg="custom level"`,
      explanation: "Info (0) is below Warn (4), so it's dropped. Values with spaces are quoted (`\"bad thing\"`), single words aren't (`boom`). Levels are plain integers: Warn+2 = 6 is enabled and prints as `WARN+2`.",
    },
    {
      kind: 'mcq',
      prompt: 'What does `logger.Info("saved", "file")` log?',
      options: ['`msg=saved file=""`', '`msg=saved !BADKEY=file`', 'Nothing: it panics', 'It does not compile'],
      answer: 1,
      explanation: "It compiles (the arguments are `...any`), and slog never panics on bad arguments. A key with no value becomes a `!BADKEY` attribute. `go vet` reports \"missing a final value\".",
    },
    {
      kind: 'mcq',
      prompt: 'In slog, what is a Handler responsible for?',
      options: [
        'Providing the Info/Warn/Error methods that application code calls',
        'Deciding whether a record is enabled and formatting and writing it',
        'Rotating log files on disk',
        'Collecting stack traces for errors',
      ],
      answer: 1,
      explanation: "The `Logger` is the front end; the `Handler` interface (`Enabled`, `Handle`, `WithAttrs`, `WithGroup`) is the back end that filters and writes records. File rotation isn't part of slog.",
    },
    {
      kind: 'findbug',
      prompt: 'Operators complain they can\'t filter these logs by order ID. Click the line to change.',
      code: `func place(log *slog.Logger, o Order) error {
	if err := save(o); err != nil {
		log.Error("save failed", "order_id", o.ID, "err", err)
		return err
	}
	log.Info(fmt.Sprintf("order %d placed for %s", o.ID, o.User))
	return nil
}`,
      bugLines: [6],
      explanation: "The success line bakes the ID into the message string. Use `log.Info(\"order placed\", \"order_id\", o.ID, \"user\", o.User)` so `order_id` is a field, as it already is on line 3.",
    },
  ],
  exercises: [
    {
      id: 'l3-slog-basics-ex1',
      title: 'Configure a JSON logger',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "Write `newLogger(w io.Writer, level slog.Level) *slog.Logger` returning a logger that:",
        "1. writes JSON lines to `w`;\n2. drops records below `level`;\n3. has no `time` key;\n4. renames the message key from `msg` to `message`.",
        "For example, `newLogger(&buf, slog.LevelInfo).Info(\"hello\", \"n\", 1)` writes:",
        fence(`{"level":"INFO","message":"hello","n":1}`, 'json'),
        "The test parses each line with `encoding/json`, so key order doesn't matter.",
      ),
      starter: `package main

import (
	"io"
	"log/slog"
	"os"
)

func newLogger(w io.Writer, level slog.Level) *slog.Logger {
	// TODO: JSON handler, minimum level, no time, "msg" renamed to "message"
	return slog.New(slog.NewTextHandler(w, nil))
}

func main() {
	log := newLogger(os.Stdout, slog.LevelInfo)
	log.Info("hello", "n", 1)
	log.Debug("hidden")
}`,
      solution: `package main

import (
	"io"
	"log/slog"
	"os"
)

func newLogger(w io.Writer, level slog.Level) *slog.Logger {
	opts := &slog.HandlerOptions{
		Level: level,
		ReplaceAttr: func(groups []string, a slog.Attr) slog.Attr {
			if len(groups) > 0 {
				return a
			}
			switch a.Key {
			case slog.TimeKey:
				return slog.Attr{}
			case slog.MessageKey:
				a.Key = "message"
			}
			return a
		},
	}
	return slog.New(slog.NewJSONHandler(w, opts))
}

func main() {
	log := newLogger(os.Stdout, slog.LevelInfo)
	log.Info("hello", "n", 1)
	log.Debug("hidden")
}`,
      hints: [
        "`slog.NewJSONHandler(w, &slog.HandlerOptions{...})`; a `slog.Level` value satisfies the `Leveler` interface, so it can go straight into `Level`.",
        "In `ReplaceAttr`, return `slog.Attr{}` for `slog.TimeKey` to remove it.",
        "To rename, change `a.Key` (compare with `slog.MessageKey`) and return `a`. Only touch top-level attributes (`len(groups) == 0`).",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"bytes"
	"encoding/json"
	"log/slog"
	"strings"
	"testing"
)

func decodeLines(t *testing.T, s string) []map[string]any {
	t.Helper()
	var out []map[string]any
	for _, line := range strings.Split(strings.TrimSpace(s), "\\n") {
		if line == "" {
			continue
		}
		var m map[string]any
		if err := json.Unmarshal([]byte(line), &m); err != nil {
			t.Fatalf("line %q is not JSON: %v", line, err)
		}
		out = append(out, m)
	}
	return out
}

func TestNewLogger(t *testing.T) {
	var buf bytes.Buffer
	log := newLogger(&buf, slog.LevelWarn)
	log.Info("ignored")
	log.Warn("disk low", "free_mb", 512)
	log.Error("failed", slog.Group("job", "time", "nightly"))

	recs := decodeLines(t, buf.String())
	if len(recs) != 2 {
		t.Fatalf("got %d records, want 2 (Info is below Warn):\\n%s", len(recs), buf.String())
	}
	r := recs[0]
	if _, ok := r["time"]; ok {
		t.Errorf("record still has a time key: %v", r)
	}
	if _, ok := r["msg"]; ok {
		t.Errorf("record still has a msg key: %v", r)
	}
	if r["message"] != "disk low" || r["level"] != "WARN" || r["free_mb"] != float64(512) {
		t.Errorf("record = %v; want message=disk low, level=WARN, free_mb=512", r)
	}
	job, _ := recs[1]["job"].(map[string]any)
	if job["time"] != "nightly" {
		t.Errorf("a nested job.time attribute was changed or removed: %v", recs[1])
	}

	buf.Reset()
	newLogger(&buf, slog.LevelDebug).Debug("verbose")
	if recs := decodeLines(t, buf.String()); len(recs) != 1 || recs[0]["level"] != "DEBUG" {
		t.Errorf("with level Debug, Debug records should be written; got %q", buf.String())
	}
}`,
      },
      expectedOutputDescription: '`TestNewLogger` passes.',
    },
  ],
  summary: [
    'log/slog (Go 1.21) logs records: time, level, constant message and key-value attributes.',
    'A Logger is the front end; a Handler (TextHandler, JSONHandler or your own) filters and writes.',
    'Levels are integers (Debug -4, Info 0, Warn 4, Error 8); HandlerOptions.Level sets the minimum.',
    'ReplaceAttr rewrites or drops attributes, including the built-in time and msg; check len(groups) == 0 for top-level keys.',
    'A key without a value becomes !BADKEY; go vet catches it, and LogAttrs with typed Attrs avoids it.',
  ],
  furtherReading: [
    { title: 'Structured Logging with slog (Go blog)', url: 'https://go.dev/blog/slog', kind: 'blog' },
    { title: 'Package log/slog', url: 'https://pkg.go.dev/log/slog', kind: 'package' },
    { title: 'Go 1.21 release notes', url: 'https://go.dev/doc/go1.21', kind: 'official', note: 'Introduces log/slog and testing/slogtest.' },
  ],
  glossary: ['slog', 'io-writer', 'context'],
  thinking: {
    model:
      'A structured log record is a small row of data, not a sentence: a constant message names the event, and key-value attributes carry the facts. Write logs as if they will be queried (`level=ERROR order_id=42`) rather than read, and the Handler decides how the row is printed.',
    questions: [
      'What is the event, as a short constant message that I can search for?',
      'Which facts belong in attributes, with stable key names?',
      'Who consumes this output: a person at a terminal (text) or a log pipeline (JSON)?',
      'Which level should this be, and what is the minimum level in production?',
      'Is every key paired with a value?',
    ],
    approach: [
      'Build one logger in `main` with `slog.NewJSONHandler` (or TextHandler for local use) and set the level from configuration.',
      'Log with a constant message and attributes: `logger.Info("order placed", "order_id", id, "total_cents", total)`.',
      'Attach shared fields once with `logger.With(...)` and pass that logger down.',
      'Use `HandlerOptions.ReplaceAttr` to rename, redact or drop fields centrally.',
      'Run `go vet`, which flags unpaired keys, and switch hot paths to `LogAttrs` with typed attributes.',
    ],
    rulesOfThumb: [
      'Keep the message constant; never format values into it.',
      'Pick snake_case or camelCase keys once and keep them stable; dashboards and alerts depend on them.',
      'JSON in production, text for local development.',
    ],
    misconceptions: [
      {
        myth: '`slog.Info("user", u)` logs the user.',
        reality: 'A lone value with no key is recorded under `!BADKEY`. Pair every value with a key or use a typed `slog.Attr`.',
      },
    ],
    models: ['boundaries-and-contracts', 'follow-one-request', 'data-outlives-code'],
  },
}
