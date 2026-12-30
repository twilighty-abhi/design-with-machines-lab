import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l3c.ts'

export const lesson: Lesson = {
  id: 'l3-regexp',
  moduleId: 'l3-m17-regexp',
  title: 'Regular expressions with regexp',
  minutes: 14,
  objectives: [
    'Compile patterns once with regexp.MustCompile, written as raw string literals',
    'Match, find and extract submatches, including named groups with SubexpIndex',
    'Replace with $1 / ${name} templates and ReplaceAllStringFunc',
    'Explain the RE2 linear-time guarantee and what it rules out (backreferences, lookaround)',
    'Decide when strings functions are the better tool',
  ],
  skills: ['fundamentals'],
  intro: md(
    "Package `regexp` implements regular expressions with the **RE2** syntax and semantics. You compile a pattern into a `*regexp.Regexp`, then call methods on it: `MatchString`, `FindString`, `FindStringSubmatch`, `ReplaceAllString`, and their many variants.",
    "Go's engine makes a promise most engines don't: matching runs in time **linear in the size of the input**, whatever the pattern. Backtracking engines (PCRE, Java, JavaScript, Python) can take exponential time on patterns like `(a+)+$` against a long string of `a`s followed by a `b`. That failure mode, called ReDoS, has taken down real services. Go gives up features that need backtracking (backreferences like `\\1`, lookahead and lookbehind) to make the guarantee.",
    "Regular expressions are the right tool for real patterns: log formats, identifiers like `ABC-123`, loose validation. For fixed separators and prefixes, the `strings` functions from the previous module are faster and clearer.",
  ),
  analogy: md(
    "A backtracking engine is a hiker exploring a maze by trying every path and walking back on dead ends; on a nasty maze that takes forever. RE2 sends out a crowd of hikers in parallel, one per possible state, all stepping forward together, one character at a time. The crowd is never bigger than the maze has rooms, so the walk always ends after one pass over the input.",
  ),
  visual: {
    spec: {
      kind: 'exec',
      props: {
        title: 'Compile once, then extract submatches',
        code: `package main

import (
	"fmt"
	"regexp"
)

var kv = regexp.MustCompile(\`(\\w+)=(\\d+)\`)

func main() {
	s := "retries=3 timeout=30"
	m := kv.FindStringSubmatch(s)
	all := kv.FindAllStringSubmatch(s, -1)
	fmt.Println(m[1], m[2], len(all), all[1][1])
}`,
        steps: [
          {
            line: 8,
            note: "Package-level variables are initialized before `main` runs. `MustCompile` parses and compiles the pattern once; it would panic here at startup if the pattern were invalid. The pattern has two capture groups.",
            frames: [{ func: 'package init', vars: [{ name: 'kv', type: '*regexp.Regexp', value: '(\\w+)=(\\d+)', changed: true }] }],
          },
          {
            line: 11,
            note: "The input string.",
            frames: [{ func: 'main', vars: [{ name: 's', type: 'string', value: '"retries=3 timeout=30"', changed: true }] }],
          },
          {
            line: 12,
            note: "`FindStringSubmatch` returns the **leftmost** match: element 0 is the whole match, then one element per capture group. It returns `nil` if nothing matches.",
            frames: [{ func: 'main', vars: [
              { name: 's', type: 'string', value: '"retries=3 timeout=30"' },
              { name: 'm', type: '[]string', value: '[retries=3 retries 3]', changed: true },
            ] }],
          },
          {
            line: 13,
            note: "The `All` variant returns every non-overlapping match; `-1` means no limit. Each element has the same shape as `m`.",
            frames: [{ func: 'main', vars: [
              { name: 's', type: 'string', value: '"retries=3 timeout=30"' },
              { name: 'm', type: '[]string', value: '[retries=3 retries 3]' },
              { name: 'all', type: '[][]string', value: '[[retries=3 retries 3] [timeout=30 timeout 30]]', changed: true },
            ] }],
          },
          {
            line: 14,
            note: "`m[1]` and `m[2]` are the groups of the first match; `all[1][1]` is group 1 of the second match.",
            frames: [{ func: 'main', vars: [
              { name: 'm', type: '[]string', value: '[retries=3 retries 3]' },
              { name: 'all', type: '[][]string', value: '[[retries=3 retries 3] [timeout=30 timeout 30]]' },
            ] }],
            output: 'retries 3 2 timeout\n',
          },
        ],
      },
    },
    caption: md(
      "Follow the shape of submatch results: index 0 is the whole match, index *n* is capture group *n*. The `All` variants wrap that shape in another slice, one entry per match.",
    ),
  },
  internals: md(
    "### Guarantees (package docs)",
    "- Syntax is RE2's, documented in `regexp/syntax`. There are no backreferences (`\\1`) and no lookaround (`(?=…)`, `(?<=…)`); compiling them returns an error.\n- Matching takes time linear in the input length (for a fixed pattern).\n- When several matches are possible, Go picks the one a backtracking engine would pick first (**leftmost-first**, Perl-like). `regexp.CompilePOSIX` selects **leftmost-longest** instead.\n- A `*Regexp` is safe for concurrent use by multiple goroutines.\n- Named groups are written `(?P<name>re)` or, since Go 1.22, `(?<name>re)`.",
    "### The method matrix",
    "Method names follow a pattern: `Find(All)?(String)?(Submatch)?(Index)?`. `String` variants take and return `string` instead of `[]byte`; `Submatch` adds capture groups; `Index` returns byte offsets instead of text; `All` returns every match with an optional limit `n` (`-1` = all). So `FindAllStringSubmatchIndex` is \"every match, string input, with groups, as offsets\".",
    "### Replacement templates",
    "In `ReplaceAllString`, `$1` or `${1}` inserts group 1, `$name` or `${name}` a named group, and `$0` the whole match. A name is the **longest** sequence of letters, digits and underscores, so `$1x` means the group named `1x` (which doesn't exist, so it expands to nothing); write `${1}x`. Use `ReplaceAllLiteralString` when the replacement must not be expanded, and `ReplaceAllStringFunc` to compute replacements in code.",
    "### gc implementation detail",
    "`Compile` parses the pattern into a syntax tree, simplifies it, and compiles it to a program for a small virtual machine. At match time the package chooses among a one-pass matcher (for patterns that never need to consider two alternatives), a bounded backtracker (for small inputs, with a visited-state bitmap so it stays linear) and a Pike VM that simulates the NFA. Go's engine is simpler than RE2's C++ DFA and is often slower than PCRE on easy patterns, but it never blows up.",
  ),
  deepDive: md(
    "### Why linear time matters",
    "Matching `^(a+)+$` against `\"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaab\"` makes a backtracking engine try exponentially many ways to split the `a`s before failing. If such a pattern validates user input in an HTTP handler, one request can pin a CPU. With Go's `regexp`, the same call returns `false` immediately. Russ Cox's article series below explains the automata theory behind this.",
    "### Flags",
    fence(`regexp.MustCompile(\`(?i)error\`)      // case-insensitive
regexp.MustCompile(\`(?m)^\\s*#\`)      // ^ and $ match at line boundaries
regexp.MustCompile(\`(?s)begin.*end\`)  // . also matches \\n`),
    "### Escaping user input",
    "To match a literal string from a user, escape it: `regexp.QuoteMeta(\"1.5+2\")` returns `1\\.5\\+2`. Or skip regexp entirely and use `strings.Contains`.",
    "### Longest match",
    "`re.Longest()` switches an already compiled `Regexp` to leftmost-longest matching. With the default leftmost-first rule, the lazy `a+?` on `\"baaab\"` finds `\"a\"`; after `re.Longest()` the same pattern finds `\"aaa\"`, because laziness no longer matters when the longest match wins.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"fmt"
	"regexp"
)

// Compile once, at package level. MustCompile panics on a bad pattern.
var (
	logLine = regexp.MustCompile(\`^(\\S+) \\[(\\w+)\\] (?P<msg>.*)$\`)
	ticket  = regexp.MustCompile(\`[A-Z]+-\\d+\`)
	date    = regexp.MustCompile(\`(\\d{4})-(\\d{2})-(\\d{2})\`)
)

func main() {
	line := "2026-03-14T09:30:00Z [ERROR] payment failed for ORD-1042"
	m := logLine.FindStringSubmatch(line)
	fmt.Printf("%d %q %q\\n", len(m), m[1], m[2])
	fmt.Println(m[logLine.SubexpIndex("msg")])

	text := "fixes ABC-12 and GO-7, see XY-0003"
	fmt.Println(ticket.MatchString(text), ticket.FindString(text))
	fmt.Println(ticket.FindAllString(text, -1))
	fmt.Println(ticket.ReplaceAllString(text, "<$0>"))
	fmt.Println(date.ReplaceAllString("due 2026-03-14", "$3/$2/$1"))

	_, err := regexp.Compile(\`(\\w+) \\1\`)
	fmt.Println(err)
}`,
    expectedOutput: `4 "2026-03-14T09:30:00Z" "ERROR"
payment failed for ORD-1042
true ABC-12
[ABC-12 GO-7 XY-0003]
fixes <ABC-12> and <GO-7>, see <XY-0003>
due 14/03/2026
error parsing regexp: invalid escape sequence: \`\\1\``,
  },
  walkthrough: [
    { lines: [8, 13], text: "Patterns are **raw string literals** (backquotes), so `\\S` and `\\d` reach the regexp parser unchanged. They're compiled once at package initialization; a typo would panic at startup, not on the first request." },
    { lines: [16, 18], text: "`^` and `$` anchor the log pattern to the whole line. `FindStringSubmatch` returns 4 strings: the whole match plus three groups (timestamp, level, message)." },
    { lines: [19, 19], text: "`SubexpIndex(\"msg\")` finds a named group's index, so code doesn't break when someone adds a group earlier in the pattern." },
    { lines: [21, 23], text: "Without anchors, a pattern matches anywhere. `FindString` returns the leftmost match; `FindAllString(text, -1)` returns all of them." },
    { lines: [24, 25], text: "In replacements, `$0` is the whole match and `$1`…`$3` are groups, so the date is reordered to day/month/year." },
    { lines: [27, 28], text: "Backreferences need backtracking, so RE2 syntax rejects them. `Compile` returns the error; `MustCompile` would panic with it." },
  ],
  mistakes: [
    {
      title: 'Writing patterns in interpreted string literals',
      wrong: `re := regexp.MustCompile("\\d+")`,
      right: `re := regexp.MustCompile(\`\\d+\`)`,
      explanation: md(
        "In a double-quoted string, `\\d` is an escape sequence Go doesn't know, so the program doesn't compile:",
        fence(`./main.go:6:29: unknown escape`, 'text'),
        "Worse, escapes Go *does* know (`\\b`, `\\t`) compile silently into the wrong bytes: `\"\\bword\\b\"` contains backspace characters, not word boundaries. Always use backquotes for patterns.",
      ),
    },
    {
      title: 'Compiling inside a hot function',
      wrong: `func isTicket(s string) bool {
	return regexp.MustCompile(\`^[A-Z]+-\\d+$\`).MatchString(s)
}`,
      right: `var ticketRe = regexp.MustCompile(\`^[A-Z]+-\\d+$\`)

func isTicket(s string) bool {
	return ticketRe.MatchString(s)
}`,
      explanation: "Compiling parses and builds the program every call, which usually costs far more than matching. Compile once into a package-level variable; a `*Regexp` is safe to share between goroutines. Use `regexp.Compile` (with error handling) only for patterns that come from users or config.",
    },
    {
      title: 'Forgetting anchors in validation',
      wrong: `var idRe = regexp.MustCompile(\`[a-z]+\\d*\`)
idRe.MatchString("DROP TABLE x; abc") // true!`,
      right: `var idRe = regexp.MustCompile(\`^[a-z]+\\d*$\`)
idRe.MatchString("DROP TABLE x; abc") // false`,
      explanation: "`MatchString` reports whether the pattern matches **anywhere** in the input. For validation, anchor both ends with `^…$` (or `\\A…\\z`).",
    },
    {
      title: 'Using regexp where strings is enough',
      wrong: `parts := regexp.MustCompile(\`,\`).Split(s, -1)
ok := regexp.MustCompile(\`^https://\`).MatchString(u)`,
      right: `parts := strings.Split(s, ",")
ok := strings.HasPrefix(u, "https://")`,
      explanation: "For fixed text, `strings` is several times faster, allocates less and is easier to read. Use `regexp` when the input has a real pattern (character classes, repetition, alternatives).",
    },
  ],
  bestPractices: [
    "Write patterns as raw string literals and compile them once with `MustCompile` at package level.",
    "Anchor validation patterns with `^` and `$`.",
    "Prefer named groups and `SubexpIndex` over magic group numbers in non-trivial patterns.",
    "Use `regexp.Compile` and handle the error for patterns from users or config; escape literal user text with `QuoteMeta`.",
    "Reach for `strings` first; use `regexp` for genuine patterns, knowing RE2 keeps matching linear-time.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'Finding and replacing. What does this print?',
      code: `package main

import (
	"fmt"
	"regexp"
)

func main() {
	re := regexp.MustCompile(\`(\\d{4})-(\\d{2})\`)
	s := "from 2025-11 to 2026-03"
	fmt.Println(re.FindString(s))
	fmt.Println(re.FindAllString(s, 1))
	fmt.Println(re.ReplaceAllString(s, "$2/$1"))
	fmt.Println(re.ReplaceAllString(s, "$1x"))
	fmt.Println(re.ReplaceAllString(s, "\${1}x"))
}`,
      answer: `2025-11
[2025-11]
from 11/2025 to 03/2026
from  to
from 2025x to 2026x`,
      explanation: "`FindString` returns the leftmost match; `FindAllString(s, 1)` stops after one. `$2/$1` swaps the groups. `$1x` refers to a group **named** `1x`, which doesn't exist, so each match is replaced by the empty string; `${1}x` is the fix.",
    },
    {
      kind: 'mcq',
      prompt: 'Why does compiling the pattern `(\\w+) \\1` return an error in Go?',
      options: [
        '`\\w` is not supported in Go',
        'Backreferences require backtracking, which RE2 syntax excludes to guarantee linear-time matching',
        'The pattern must be anchored',
        'Capture groups must be named',
      ],
      answer: 1,
      explanation: "Matching with backreferences is NP-hard in general. RE2 drops them (and lookaround) so every match runs in time linear in the input.",
    },
    {
      kind: 'predict',
      prompt: 'Submatches and no-match results. What is printed?',
      code: `package main

import (
	"fmt"
	"regexp"
)

func main() {
	re := regexp.MustCompile(\`(?P<key>\\w+)=(?P<val>\\w+)\`)
	m := re.FindStringSubmatch("user=gopher id=7")
	fmt.Println(len(m), m[re.SubexpIndex("val")])
	fmt.Println(re.FindStringSubmatch("no pairs here") == nil)
	fmt.Println(re.MatchString("x=1"), re.MatchString("x="))
}`,
      answer: `3 gopher
true
true false`,
      explanation: "Whole match plus two groups gives 3 elements; the first match is `user=gopher`. No match returns `nil`. `x=` fails because `\\w+` needs at least one character after `=`.",
    },
    {
      kind: 'findbug',
      prompt: 'This validator accepts `"abc12345xyz"` as a valid 5-digit ZIP code. Click the buggy line.',
      code: `var zipRe = regexp.MustCompile(\`\\d{5}\`)

func validZIP(s string) bool {
	return zipRe.MatchString(s)
}`,
      bugLines: [1],
      explanation: "The pattern isn't anchored, so it matches five digits anywhere in the input. Use `^\\d{5}$`.",
    },
  ],
  exercises: [
    {
      id: 'l3-regexp-ex1',
      title: 'Parse access-log lines',
      kind: 'challenge',
      difficulty: 'medium',
      prompt: md(
        "Web servers write access logs in the Common Log Format:",
        fence(`127.0.0.1 - frank [07/Mar/2026:12:00:00 -0500] "GET /index.html HTTP/1.1" 200 2326`, 'text'),
        "Fields: client IP, identity (`-`), user, `[timestamp]`, `\"METHOD path protocol\"`, a 3-digit status, and a byte count, which is `-` when no body was sent.",
        "Write the pattern `accessRe` and implement `ParseAccess(line string) (Entry, bool)`. Return `false` for any line that doesn't match the whole format (wrong status width, trailing junk, missing brackets...). A `-` byte count means `0`.",
      ),
      starter: `package main

import (
	"fmt"
	"regexp"
	"strconv"
)

// Entry is one parsed access-log line.
type Entry struct {
	IP     string
	Method string
	Path   string
	Status int
	Bytes  int
}

// TODO: write the pattern (anchored, with capture groups).
var accessRe = regexp.MustCompile(\`TODO\`)

// ParseAccess parses a Common Log Format line.
func ParseAccess(line string) (Entry, bool) {
	// TODO: use accessRe.FindStringSubmatch and strconv.Atoi
	_ = strconv.Atoi
	return Entry{}, false
}

func main() {
	fmt.Println(ParseAccess(\`127.0.0.1 - frank [07/Mar/2026:12:00:00 -0500] "GET /index.html HTTP/1.1" 200 2326\`))
}`,
      solution: `package main

import (
	"fmt"
	"regexp"
	"strconv"
)

// Entry is one parsed access-log line.
type Entry struct {
	IP     string
	Method string
	Path   string
	Status int
	Bytes  int
}

var accessRe = regexp.MustCompile(\`^(\\S+) \\S+ \\S+ \\[[^\\]]+\\] "([A-Z]+) (\\S+) [^"]*" (\\d{3}) (\\d+|-)$\`)

// ParseAccess parses a Common Log Format line.
func ParseAccess(line string) (Entry, bool) {
	m := accessRe.FindStringSubmatch(line)
	if m == nil {
		return Entry{}, false
	}
	status, _ := strconv.Atoi(m[4]) // \\d{3} guarantees digits
	bytes := 0
	if m[5] != "-" {
		bytes, _ = strconv.Atoi(m[5])
	}
	return Entry{IP: m[1], Method: m[2], Path: m[3], Status: status, Bytes: bytes}, true
}

func main() {
	fmt.Println(ParseAccess(\`127.0.0.1 - frank [07/Mar/2026:12:00:00 -0500] "GET /index.html HTTP/1.1" 200 2326\`))
}`,
      hints: [
        "Anchor with `^…$`. Use `\\S+` for space-free fields and `\\[[^\\]]+\\]` for the bracketed timestamp.",
        "Inside the quotes: `\"([A-Z]+) (\\S+) [^\"]*\"` captures method and path and skips the protocol.",
        "Finish with `(\\d{3}) (\\d+|-)$`. `FindStringSubmatch` returns `nil` on no match; groups are at indexes 1 to 5.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import "testing"

func TestParseAccess(t *testing.T) {
	good := []struct {
		line string
		want Entry
	}{
		{\`127.0.0.1 - frank [07/Mar/2026:12:00:00 -0500] "GET /index.html HTTP/1.1" 200 2326\`,
			Entry{IP: "127.0.0.1", Method: "GET", Path: "/index.html", Status: 200, Bytes: 2326}},
		{\`10.0.0.7 - - [14/Mar/2026:09:30:00 +0000] "POST /api/orders?id=9 HTTP/2.0" 201 -\`,
			Entry{IP: "10.0.0.7", Method: "POST", Path: "/api/orders?id=9", Status: 201, Bytes: 0}},
		{\`::1 - - [14/Mar/2026:09:30:01 +0000] "DELETE /items/42 HTTP/1.1" 404 19\`,
			Entry{IP: "::1", Method: "DELETE", Path: "/items/42", Status: 404, Bytes: 19}},
	}
	for _, c := range good {
		got, ok := ParseAccess(c.line)
		if !ok || got != c.want {
			t.Errorf("ParseAccess(%q) = %+v, %v; want %+v, true", c.line, got, ok, c.want)
		}
	}
	bad := []string{
		\`\`,
		\`127.0.0.1 - - [07/Mar/2026:12:00:00 -0500] "GET /index.html HTTP/1.1" 2000 12\`,
		\`127.0.0.1 - - [07/Mar/2026:12:00:00 -0500] "GET /index.html HTTP/1.1" 200 12 trailing\`,
		\`garbage 127.0.0.1 - - [07/Mar/2026:12:00:00 -0500] "GET / HTTP/1.1" 200 12\`,
		\`127.0.0.1 - - 07/Mar/2026:12:00:00 -0500 "GET / HTTP/1.1" 200 12\`,
	}
	for _, line := range bad {
		if e, ok := ParseAccess(line); ok {
			t.Errorf("ParseAccess(%q) = %+v, true; want false", line, e)
		}
	}
}`,
      },
      expectedOutputDescription: '`TestParseAccess` passes: three valid lines parse into the right fields and five malformed lines are rejected.',
    },
    {
      id: 'l3-regexp-ex2',
      title: 'Fix the version validator',
      kind: 'debug',
      difficulty: 'easy',
      prompt: md(
        "`ValidVersion` should accept exactly `v` followed by three dot-separated numbers, like `v1.27.5` or `v10.0.12`, and nothing else. It currently accepts `v1x27x5` and `go v1.2.3 now`. Find and fix the two bugs in the pattern.",
      ),
      starter: `package main

import (
	"fmt"
	"regexp"
)

var versionRe = regexp.MustCompile(\`v\\d+.\\d+.\\d+\`)

// ValidVersion reports whether s is exactly vMAJOR.MINOR.PATCH.
func ValidVersion(s string) bool {
	return versionRe.MatchString(s)
}

func main() {
	fmt.Println(ValidVersion("v1.27.5"), ValidVersion("v1x27x5"))
}`,
      solution: `package main

import (
	"fmt"
	"regexp"
)

var versionRe = regexp.MustCompile(\`^v\\d+\\.\\d+\\.\\d+$\`)

// ValidVersion reports whether s is exactly vMAJOR.MINOR.PATCH.
func ValidVersion(s string) bool {
	return versionRe.MatchString(s)
}

func main() {
	fmt.Println(ValidVersion("v1.27.5"), ValidVersion("v1x27x5"))
}`,
      hints: [
        "In a regexp, `.` matches any character. How do you match a literal dot?",
        "`MatchString` succeeds if the pattern matches **anywhere** in `s`.",
        "Escape the dots as `\\.` and anchor the pattern with `^` and `$`.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import "testing"

func TestValidVersion(t *testing.T) {
	cases := map[string]bool{
		"v1.27.5":       true,
		"v10.0.12":      true,
		"v0.0.0":        true,
		"v1x27x5":       false,
		"go v1.2.3 now": false,
		"v1.2":          false,
		"1.2.3":         false,
		"v1.2.3-rc1":    false,
		"":              false,
	}
	for in, want := range cases {
		if got := ValidVersion(in); got != want {
			t.Errorf("ValidVersion(%q) = %v, want %v", in, got, want)
		}
	}
}`,
      },
      expectedOutputDescription: '`TestValidVersion` passes.',
    },
  ],
  summary: [
    'regexp uses RE2 syntax: matching is linear in the input, so there are no backreferences or lookaround.',
    'Write patterns as raw strings and compile once with MustCompile; *Regexp is safe for concurrent use.',
    'Method names compose: Find(All)?(String)?(Submatch)?(Index)?; submatch index 0 is the whole match.',
    'Use ${1} / ${name} in replacement templates; $1x means a group named 1x.',
    'Anchor validation patterns, and prefer strings functions for fixed text.',
  ],
  furtherReading: [
    { title: 'Package regexp', url: 'https://pkg.go.dev/regexp', kind: 'package' },
    { title: 'Package regexp/syntax (RE2 syntax reference)', url: 'https://pkg.go.dev/regexp/syntax', kind: 'package' },
    { title: 'Russ Cox: Regular Expression Matching Can Be Simple And Fast', url: 'https://swtch.com/~rsc/regexp/regexp1.html', kind: 'blog' },
    { title: 'Go by Example: Regular Expressions', url: 'https://gobyexample.com/regular-expressions', kind: 'tutorial' },
  ],
  glossary: ['string', 'package-initialization', 're2'],
  thinking: {
    model:
      'A Go regexp is a small machine compiled once and run many times, with a promise: matching time grows **linearly** with the input, never exponentially. That promise is why it rejects backreferences and lookaround, and why it is safe to run on untrusted input.',
    questions: [
      'Could plain `strings` functions do this (fixed text, a prefix, a single separator)?',
      'Must the pattern match the whole input (validation, so anchored with `^...$`) or find pieces inside it?',
      'Which parts do I need to extract, and should those groups be named?',
      'Where is the pattern compiled: once at package level, or on every call?',
      'Does the input come from users, and how long can it be?',
    ],
    approach: [
      'Write the pattern as a raw string literal and compile it once with `regexp.MustCompile` in a package variable.',
      'Anchor it if you are validating; leave it unanchored if you are searching.',
      'Pick the method from its name parts: `Find`, `All`, `String`, `Submatch`, `Index`.',
      'Use named groups with `SubexpIndex` so extraction survives edits to the pattern.',
      'Test a table of matching and non-matching inputs, including near-misses at both ends.',
    ],
    rulesOfThumb: [
      'If a `strings` function can do it, use that: it is faster and clearer.',
      'Validation patterns without `^` and `$` accept strings with junk around the valid part.',
      'A `*regexp.Regexp` is safe for concurrent use; share one instance.',
      'In replacement templates write `${1}` rather than `$1` when letters follow.',
    ],
    misconceptions: [
      {
        myth: 'Any regex engine can be brought down by a nasty pattern and input (ReDoS).',
        reality: 'Go\'s RE2-based engine has no catastrophic backtracking; time is linear in the input. Large inputs still cost time, so cap input size.',
      },
      {
        myth: '`MatchString` checks that the whole string matches.',
        reality: 'It reports whether the pattern matches anywhere in the string unless you anchor it.',
      },
    ],
    models: ['think-like-an-attacker', 'predict-then-check', 'simplest-thing-then-evolve'],
  },
}
