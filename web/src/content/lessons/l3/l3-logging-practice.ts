import type { Lesson } from '../../../types/content.ts'
import { md } from './md-l3d.ts'

export const lesson: Lesson = {
  id: 'l3-logging-practice',
  moduleId: 'l3-m28-logging',
  title: 'What and where to log',
  minutes: 10,
  glossary: ['slog', 'error-wrapping', 'request-context', 'log-valuer'],
  objectives: [
    'Log at boundaries (request handlers, main, background job loops) instead of in every layer',
    'Handle an error exactly once: either return it with context or log it, not both',
    'Choose what goes in a log line: an event, identifiers and the outcome',
    'Keep secrets and personal data out of logs, including through fmt verbs that bypass String',
  ],
  skills: ['production', 'errors'],
  intro: md(
    "Knowing the `log` API is the easy part. The hard part is deciding **where** a log line belongs and **what** it should say. Logs that are written everywhere become noise: the same failure appears five times, each with a slightly different message, and the one line you need is buried.",
    "Go's error values give a clean division of labor. Lower layers (libraries, repositories, parsers) **return** errors, wrapping them with context using `fmt.Errorf(\"...: %w\", err)`. The **boundary** that owns the unit of work (an HTTP handler, a queue consumer, `main`) decides what the error means for the outcome and logs it once, with the identifiers needed to investigate.",
    "Logs are also data that leaves your process: they're shipped, indexed, retained and read by many people. Anything you log should be safe to show to whoever can read the log store, so passwords, tokens and most personal data must never get there.",
  ),
  analogy: md(
    "Think of a hospital. Nurses and lab technicians don't each phone the family about a test result; they write findings into the chart (returning errors with context). The attending doctor, who owns the case, reads the chart and makes one call to the family (the single log line at the boundary). And nobody reads the patient's bank PIN aloud in the hallway, even if it happens to be in the file.",
  ),
  internals: md(
    "### Log or return, never both",
    "If every layer logs and returns, one failure produces a log line per layer, and the boundary logs it again. Wrapping instead builds one message that carries the whole path: `checkout for bob: order 9: not found`. `errors.Is` and `errors.As` still see the original sentinel or type through the `%w` chain, so the boundary can map it to a status code or a log level.",
    "### What a good log line contains",
    "- **The event**: what happened (`request finished`, `payment declined`), not what the code was doing (`in function x`).\n- **Identifiers**: request ID, user ID, order ID: whatever lets you correlate this line with others and with traces.\n- **The outcome**: status, duration, and the error message if any.\n- Stable, greppable keys (`req=r2 status=404`) beat prose. Structured logging (next module) makes this the default.",
    "### Levels in practice",
    "The `log` package has no levels; teams emulate them with prefixes or separate loggers, and `log/slog` adds real ones. A common convention: **error** for failures someone must look at, **warn** for degraded but handled situations, **info** for one line per significant unit of work, **debug** for detail that's off in production. An expected outcome (404 for an unknown ID) is usually info, not error.",
    "### How secrets leak through fmt",
    "A common defense is a named type whose `String` method returns `[REDACTED]`. `%v`, `%s` and `%+v` call `String`, but `%#v` calls `GoString` instead and otherwise prints the raw value, and a plain conversion like `string(pw)` removes the protection entirely. Redaction types reduce accidents; they don't replace not passing secrets to loggers at all. `log/slog` offers a stronger hook, `LogValuer`, covered in the slog lessons.",
  ),
  deepDive: md(
    "### Libraries should not log",
    "A library doesn't know the application's log format, destination, verbosity or what counts as noise. If it must report something that isn't an error (a deprecated option, a retry), accept a logger (`*slog.Logger` or `*log.Logger`) as an option, and default to discarding. Never write to the global default logger from a library.",
    "### Don't log in hot loops",
    "Each log call formats a string and performs a `Write`, often a system call. One line per request is fine; one line per item in a million-item loop is a performance problem and a storage bill. Aggregate (count, then log the total) or sample.",
    "### Personal data",
    "Data-protection rules such as the GDPR apply to logs, too. Prefer opaque IDs (`user=4821`) over e-mail addresses and names, and keep request bodies out of logs unless they're scrubbed.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"errors"
	"fmt"
	"log"
	"os"
)

var ErrNotFound = errors.New("not found")

// Secret wraps a credential so it can't be printed by accident.
type Secret string

func (Secret) String() string { return "[REDACTED]" }

type Request struct {
	ID    string
	User  string
	Token Secret
}

// Library layer: no logging, just a precise error.
func loadOrder(id int) (string, error) {
	if id != 7 {
		return "", fmt.Errorf("order %d: %w", id, ErrNotFound)
	}
	return "7 x coffee", nil
}

// Service layer: adds context and returns; still no logging.
func checkout(user string, orderID int) (string, error) {
	order, err := loadOrder(orderID)
	if err != nil {
		return "", fmt.Errorf("checkout for %s: %w", user, err)
	}
	return order, nil
}

// Boundary: the one place that decides what to log.
func handle(logger *log.Logger, req Request, orderID int) {
	order, err := checkout(req.User, orderID)
	switch {
	case errors.Is(err, ErrNotFound):
		logger.Printf("req=%s status=404 err=%q", req.ID, err)
	case err != nil:
		logger.Printf("req=%s status=500 err=%q", req.ID, err)
	default:
		logger.Printf("req=%s status=200 order=%q token=%v", req.ID, order, req.Token)
	}
}

func main() {
	logger := log.New(os.Stdout, "http ", log.Lmsgprefix)
	handle(logger, Request{ID: "r1", User: "ada", Token: "s3cr3t"}, 7)
	handle(logger, Request{ID: "r2", User: "bob", Token: "hunter2"}, 9)
}`,
    expectedOutput: `http req=r1 status=200 order="7 x coffee" token=[REDACTED]
http req=r2 status=404 err="checkout for bob: order 9: not found"`,
  },
  walkthrough: [
    { lines: [12, 15], text: "`Secret` is a `string` underneath, but its `String` method means `%v` and `%s` print `[REDACTED]`. It's a guard rail against accidents, not a vault." },
    { lines: [23, 29], text: "The lowest layer returns a precise error that wraps the sentinel `ErrNotFound`. It doesn't know whether a missing order is a bug, a typo or an attack, so it doesn't log." },
    { lines: [31, 38], text: "The service layer adds *its* context (`checkout for bob`) with `%w` and returns. Still no logging: logging here would duplicate whatever the caller does." },
    { lines: [40, 51], text: "The handler is the boundary. It classifies the error with `errors.Is` (the sentinel survives two layers of wrapping), picks a status, and writes **one** line with the request ID and outcome." },
    { lines: [53, 57], text: "Two requests, two lines. Even though `r1` logs the token field, it prints `[REDACTED]`. In real code you wouldn't log the token at all." },
  ],
  mistakes: [
    {
      title: 'Logging and returning the same error',
      wrong: `func loadUser(id int) (*User, error) {
	u, err := db.Find(id)
	if err != nil {
		log.Printf("find user %d: %v", id, err)
		return nil, err
	}
	return u, nil
}`,
      right: `func loadUser(id int) (*User, error) {
	u, err := db.Find(id)
	if err != nil {
		return nil, fmt.Errorf("find user %d: %w", id, err)
	}
	return u, nil
}`,
      explanation: "Every caller up the stack will log it again, so one failure shows up as several unrelated-looking lines, and the returned error lacks the context that was logged. Handle an error once: wrap and return, or log and stop (don't return it).",
    },
    {
      title: 'Logging secrets "just for debugging"',
      wrong: `log.Printf("login user=%s password=%s", user, password)`,
      right: `log.Printf("login user=%s", user)`,
      explanation: "Log stores are widely readable, copied into other systems and retained for a long time. A credential that reaches them must be treated as leaked and rotated. Log the fact (who, what, outcome), never the credential, even temporarily.",
    },
    {
      title: 'Trusting a String method to hide a value',
      wrong: `log.Printf("config: %#v", cfg) // cfg.APIKey is a Secret`,
      right: `log.Printf("config loaded: region=%s timeout=%s", cfg.Region, cfg.Timeout)`,
      explanation: "`%#v` ignores `String` and prints Go syntax, so `Secret(\"hunter2\")` appears as `\"hunter2\"`. Dumping whole structs is the usual way secrets end up in logs. Log the specific fields you need.",
    },
  ],
  bestPractices: [
    "Log at the boundary that owns the unit of work: handler, job loop, `main`.",
    "Wrap errors with `%w` on the way up, and log each one exactly once.",
    "Include identifiers (request ID, user ID) and the outcome; leave out the narration.",
    "Never log passwords, tokens, keys or session cookies; prefer opaque IDs to personal data.",
    "Log expected outcomes (not found, validation failures) below error level so real errors stand out.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: '`Secret` has a `String` method that redacts. What does this program print, and which lines leak the password?',
      code: `package main

import "fmt"

type Secret string

func (Secret) String() string { return "[REDACTED]" }

type Login struct {
	User     string
	Password Secret
}

func main() {
	pw := Secret("hunter2")
	l := Login{User: "ada", Password: pw}
	fmt.Println(pw)
	fmt.Printf("%v\\n", l)
	fmt.Printf("%+v\\n", l)
	fmt.Printf("%#v\\n", l)
	fmt.Println(string(pw))
}`,
      answer: `[REDACTED]
{ada [REDACTED]}
{User:ada Password:[REDACTED]}
main.Login{User:"ada", Password:"hunter2"}
hunter2`,
      explanation: "`%v` and `%+v` call `String` on the field, even inside a struct. `%#v` prints Go syntax and only honors a `GoString` method, and converting to `string` drops the method set. Redaction types help, but the real fix is not passing secrets to a logger.",
    },
    {
      kind: 'mcq',
      prompt: 'A repository function gets an error from the database driver. What should it usually do?',
      options: [
        'Log the error and return nil so the caller can continue',
        'Log the error and also return it',
        'Wrap it with context using %w and return it, without logging',
        'Call log.Fatal so the problem is noticed',
      ],
      answer: 2,
      explanation: "The repository can't know whether the failure matters (maybe the caller retries or falls back). Wrapping keeps `errors.Is/As` working and adds context; the boundary logs once.",
    },
    {
      kind: 'findbug',
      prompt: 'This handler code produces duplicate log lines for every failure. Click the line that should go.',
      code: `func (s *Service) Pay(ctx context.Context, id string) error {
	if err := s.gateway.Charge(ctx, id); err != nil {
		s.log.Printf("charge %s failed: %v", id, err)
		return fmt.Errorf("charge %s: %w", id, err)
	}
	return nil
}

func (h *Handler) pay(w http.ResponseWriter, r *http.Request) {
	if err := h.svc.Pay(r.Context(), r.PathValue("id")); err != nil {
		h.log.Printf("req=%s pay: %v", requestID(r), err)
		http.Error(w, "payment failed", http.StatusBadGateway)
	}
}`,
      bugLines: [3],
      explanation: "`Pay` both logs and returns the error, and the handler (the boundary) logs it again. Keep the wrap-and-return in the service and the single log line in the handler, where the request ID is known.",
    },
    {
      kind: 'mcq',
      prompt: 'Which log line is most useful for investigating a failed request later?',
      options: [
        '`entering payment function`',
        '`error!!!`',
        '`req=a91f user=4821 status=502 err="charge 77: gateway timeout"`',
        '`user ada@example.com with card 4242424242424242 failed`',
      ],
      answer: 2,
      explanation: "It names the request and user by opaque IDs, the outcome, and a wrapped error that explains the path. The last option leaks personal and payment data.",
    },
  ],
  exercises: [
    {
      id: 'l3-logging-practice-ex1',
      title: 'Log once, and never the password',
      kind: 'debug',
      difficulty: 'medium',
      prompt: md(
        "`login` is the boundary (think HTTP handler); `authenticate` is a lower layer. Right now a failed login is logged **twice**, and the first line contains the password.",
        "Fix it without changing any signatures:",
        "1. `authenticate` must not log. On bad credentials it returns an error that wraps `ErrInvalidCredentials` and mentions the user.\n2. `login` logs exactly **one** line per failure, containing `user=<name>`, and returns the error (so `errors.Is(err, ErrInvalidCredentials)` is true).\n3. The password must never appear in the log.\n4. A successful login logs nothing and returns nil.",
      ),
      starter: `package main

import (
	"errors"
	"log"
	"os"
)

var ErrInvalidCredentials = errors.New("invalid credentials")

var passwords = map[string]string{"ada": "correct horse"}

func authenticate(logger *log.Logger, user, password string) error {
	if passwords[user] != password {
		logger.Printf("auth failed user=%s password=%s", user, password)
		return ErrInvalidCredentials
	}
	return nil
}

func login(logger *log.Logger, user, password string) error {
	if err := authenticate(logger, user, password); err != nil {
		logger.Printf("login error: %v", err)
		return err
	}
	return nil
}

func main() {
	logger := log.New(os.Stdout, "", 0)
	_ = login(logger, "ada", "hunter2")
}`,
      solution: `package main

import (
	"errors"
	"fmt"
	"log"
	"os"
)

var ErrInvalidCredentials = errors.New("invalid credentials")

var passwords = map[string]string{"ada": "correct horse"}

func authenticate(logger *log.Logger, user, password string) error {
	if passwords[user] != password {
		return fmt.Errorf("authenticate %s: %w", user, ErrInvalidCredentials)
	}
	return nil
}

func login(logger *log.Logger, user, password string) error {
	if err := authenticate(logger, user, password); err != nil {
		logger.Printf("login failed user=%s err=%q", user, err)
		return err
	}
	return nil
}

func main() {
	logger := log.New(os.Stdout, "", 0)
	_ = login(logger, "ada", "hunter2")
}`,
      hints: [
        "Delete the `Printf` in `authenticate`; return `fmt.Errorf(\"authenticate %s: %w\", user, ErrInvalidCredentials)` instead.",
        "`login` keeps its single log line; add `user=` and the error, but not the password.",
        "`%w` keeps `errors.Is(err, ErrInvalidCredentials)` true after wrapping.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"bytes"
	"errors"
	"log"
	"strings"
	"testing"
)

func TestLoginFailure(t *testing.T) {
	var buf bytes.Buffer
	logger := log.New(&buf, "", 0)
	err := login(logger, "ada", "hunter2")
	if !errors.Is(err, ErrInvalidCredentials) {
		t.Fatalf("login returned %v; want an error wrapping ErrInvalidCredentials", err)
	}
	out := buf.String()
	if strings.Contains(out, "hunter2") {
		t.Errorf("the password leaked into the log: %q", out)
	}
	if n := strings.Count(out, "\\n"); n != 1 {
		t.Errorf("logged %d lines for one failure, want 1:\\n%s", n, out)
	}
	if !strings.Contains(out, "user=ada") {
		t.Errorf("log %q should contain user=ada", out)
	}
}

func TestAuthenticateDoesNotLog(t *testing.T) {
	var buf bytes.Buffer
	err := authenticate(log.New(&buf, "", 0), "bob", "x")
	if !errors.Is(err, ErrInvalidCredentials) || !strings.Contains(err.Error(), "bob") {
		t.Errorf("authenticate error = %v; want it to wrap ErrInvalidCredentials and mention bob", err)
	}
	if buf.Len() != 0 {
		t.Errorf("authenticate logged %q; lower layers should return errors, not log", buf.String())
	}
}

func TestLoginSuccess(t *testing.T) {
	var buf bytes.Buffer
	if err := login(log.New(&buf, "", 0), "ada", "correct horse"); err != nil {
		t.Fatalf("login with the right password: %v", err)
	}
	if buf.Len() != 0 {
		t.Errorf("successful login logged %q, want nothing", buf.String())
	}
}`,
      },
      expectedOutputDescription: 'All three tests pass.',
    },
  ],
  summary: [
    'Lower layers wrap errors with %w and return them; the boundary that owns the work logs once.',
    'Logging and returning the same error produces duplicate, inconsistent lines.',
    'A useful line names the event, the identifiers (request, user) and the outcome.',
    'Never log credentials; prefer opaque IDs to personal data.',
    'A String method that redacts helps, but %#v and conversions bypass it: do not pass secrets to loggers.',
  ],
  furtherReading: [
    { title: 'Working with Errors in Go 1.13', url: 'https://go.dev/blog/go1.13-errors', kind: 'blog', note: 'Wrapping with %w, errors.Is and errors.As.' },
    { title: 'Go Code Review Comments', url: 'https://go.dev/wiki/CodeReviewComments', kind: 'official' },
    { title: 'Package fmt: printing verbs', url: 'https://pkg.go.dev/fmt', kind: 'package', note: 'How %v, %+v and %#v use String and GoString.' },
    { title: 'OWASP Logging Cheat Sheet', url: 'https://cheatsheetseries.owasp.org/cheatsheets/Logging_Cheat_Sheet.html', kind: 'official', note: 'What not to log.' },
  ],
  thinking: {
    model:
      'Logs are a diary written for a stranger at 3 a.m. Lower layers **add context** to errors and pass them up; the boundary that owns the unit of work (handler, job loop, `main`) writes **one** entry saying what happened, to what, and how it ended. Anything in that diary may be read by many people, so secrets never go in.',
    questions: [
      'Which layer owns this unit of work, and so should write the log line?',
      'Am I about to log an error and also return it?',
      'Would someone reading only this line know the event, the identifiers and the outcome?',
      'Could any value here be a secret or personal data, directly or inside a struct?',
      'Who reads these logs, and how long are they kept?',
    ],
    approach: [
      'In lower layers, wrap errors with `fmt.Errorf("doing x: %w", err)` and return them without logging.',
      'At the boundary, log once with the event name, request or job ID, key identifiers, outcome and duration.',
      'Choose the level by who must act: errors for operators, info for normal milestones, debug for development.',
      'Pass only safe fields to the logger; refer to people and secrets by opaque IDs.',
      'Search a day of logs for duplicates and noise, and delete lines nobody would miss.',
    ],
    rulesOfThumb: [
      'Handle an error exactly once: return it with context, or log it, never both.',
      'Never log passwords, tokens, session cookies or full card numbers, even "temporarily".',
      'Log identifiers, not payloads; payloads are large and often personal.',
      'A log line nobody acts on or searches for is cost without value.',
    ],
    misconceptions: [
      {
        myth: 'A `String` method that redacts makes it safe to pass a secret to a logger.',
        reality: 'Verbs like `%#v`, type conversions and handlers that inspect fields can bypass `String`. The safe rule is not to pass the secret at all.',
      },
    ],
    models: ['follow-one-request', 'think-like-an-attacker', 'errors-are-values'],
  },
}
