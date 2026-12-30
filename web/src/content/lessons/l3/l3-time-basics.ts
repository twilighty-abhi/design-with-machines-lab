import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l3c.ts'

export const lesson: Lesson = {
  id: 'l3-time-basics',
  moduleId: 'l3-m15-time',
  title: 'Times and durations',
  minutes: 12,
  objectives: [
    'Treat time.Time as an immutable value that names an instant plus a location',
    'Do arithmetic with time.Duration: Add, Sub, Since, Until, Round and Truncate',
    'Compare instants with Before, After, Compare and Equal instead of ==',
    'Explain what the monotonic clock reading is and when Go uses it',
    'Make time-dependent code testable by passing "now" in',
  ],
  skills: ['fundamentals'],
  intro: md(
    "Package `time` has two core types. A `time.Time` is an **instant** (a point on the timeline, with nanosecond precision) plus a **location** used only for display. A `time.Duration` is the elapsed time between two instants, stored as an `int64` count of nanoseconds, so it spans about ±292 years.",
    "Go keeps the two apart on purpose. You can't add two times together, and you can't pass a bare `5` where a duration is expected without writing a conversion. Units are explicit (`90 * time.Second`), so a whole class of \"was that milliseconds or seconds?\" bugs becomes a type error.",
    "`time.Time` is a small struct used **by value**, like an `int`: methods such as `Add` return a new `Time` and never modify the receiver. Copy it, pass it and store it freely; don't use `*time.Time` just to avoid copying.",
  ),
  analogy: md(
    "A `time.Time` is a photo with a timestamp burned into it and a caption saying which city's clock to show it on. Changing the caption (`In(loc)`) doesn't change when the photo was taken. A `time.Duration` is a stopwatch reading: it has no date and no time zone, only \"how long\".",
  ),
  visual: {
    spec: {
      kind: 'exec',
      props: {
        title: 'Time arithmetic: Time + Duration = Time, Time − Time = Duration',
        code: `package main

import (
	"fmt"
	"time"
)

func main() {
	start := time.Date(2026, 3, 14, 9, 30, 0, 0, time.UTC)
	ttl := 90 * time.Minute
	expires := start.Add(ttl)
	now := time.Date(2026, 3, 14, 10, 45, 0, 0, time.UTC)
	left := expires.Sub(now)
	fmt.Println(left, now.Before(expires))
}`,
        steps: [
          {
            line: 9,
            note: "`time.Date` builds an instant from calendar fields in a location. `start` is a value of struct type `time.Time`; there is no pointer.",
            frames: [{ func: 'main', vars: [{ name: 'start', type: 'time.Time', value: '2026-03-14 09:30:00 UTC', changed: true }] }],
          },
          {
            line: 10,
            note: "`time.Minute` is a typed constant (`60_000_000_000` ns). Multiplying the untyped constant `90` by it gives a `Duration` of 5.4e12 nanoseconds, printed as `1h30m0s`.",
            frames: [{ func: 'main', vars: [
              { name: 'start', type: 'time.Time', value: '2026-03-14 09:30:00 UTC' },
              { name: 'ttl', type: 'time.Duration', value: '1h30m0s (5400000000000 ns)', changed: true },
            ] }],
          },
          {
            line: 11,
            note: "`Add` returns a **new** `Time`. `start` is unchanged: `Time` methods never mutate the receiver.",
            frames: [{ func: 'main', vars: [
              { name: 'start', type: 'time.Time', value: '2026-03-14 09:30:00 UTC' },
              { name: 'ttl', type: 'time.Duration', value: '1h30m0s (5400000000000 ns)' },
              { name: 'expires', type: 'time.Time', value: '2026-03-14 11:00:00 UTC', changed: true },
            ] }],
          },
          {
            line: 12,
            note: "A fixed \"now\". Real code would call `time.Now()`, but a fixed value keeps the output deterministic and testable.",
            frames: [{ func: 'main', vars: [
              { name: 'start', type: 'time.Time', value: '2026-03-14 09:30:00 UTC' },
              { name: 'ttl', type: 'time.Duration', value: '1h30m0s (5400000000000 ns)' },
              { name: 'expires', type: 'time.Time', value: '2026-03-14 11:00:00 UTC' },
              { name: 'now', type: 'time.Time', value: '2026-03-14 10:45:00 UTC', changed: true },
            ] }],
          },
          {
            line: 13,
            note: "`Sub` subtracts two instants and returns a `Duration`: 11:00 − 10:45 = 15 minutes.",
            frames: [{ func: 'main', vars: [
              { name: 'start', type: 'time.Time', value: '2026-03-14 09:30:00 UTC' },
              { name: 'ttl', type: 'time.Duration', value: '1h30m0s (5400000000000 ns)' },
              { name: 'expires', type: 'time.Time', value: '2026-03-14 11:00:00 UTC' },
              { name: 'now', type: 'time.Time', value: '2026-03-14 10:45:00 UTC' },
              { name: 'left', type: 'time.Duration', value: '15m0s (900000000000 ns)', changed: true },
            ] }],
          },
          {
            line: 14,
            note: "`Duration` has a `String` method, so it prints as `15m0s`. `Before` compares instants.",
            frames: [{ func: 'main', vars: [
              { name: 'expires', type: 'time.Time', value: '2026-03-14 11:00:00 UTC' },
              { name: 'now', type: 'time.Time', value: '2026-03-14 10:45:00 UTC' },
              { name: 'left', type: 'time.Duration', value: '15m0s (900000000000 ns)' },
            ] }],
            output: '15m0s true\n',
          },
        ],
      },
    },
    caption: md(
      "Step through the arithmetic. The types do the bookkeeping: `Time.Add(Duration)` gives a `Time`, and `Time.Sub(Time)` gives a `Duration`. Each value is printed the way `fmt.Println` would print it, with the duration's nanosecond count in parentheses. There are no pointers or heap objects: `time.Time` is a plain value.",
    ),
  },
  internals: md(
    "### Spec and package guarantees",
    "- `type Duration int64`: a count of nanoseconds. The constants `Nanosecond` … `Hour` are typed `Duration` constants, so `90 * time.Second` is a `Duration` and `n * time.Second` with `n int` is a compile error until you write `time.Duration(n) * time.Second`.\n- `Time` methods use value receivers and return new values; a `Time` is safe to share between goroutines (the docs say so, except for the methods that decode into it: `GobDecode`, `UnmarshalBinary`, `UnmarshalJSON` and `UnmarshalText`).\n- The zero `Time` is January 1, year 1, 00:00:00 UTC. Test it with `t.IsZero()`.\n- `Equal` compares instants. `==` compares the struct fields: the wall clock, the monotonic reading **and the `*Location` pointer**. Two `Time` values for the same instant in different locations are `Equal` but not `==`.",
    "### The monotonic clock",
    "The operating system offers a **wall clock**, which can jump when NTP corrects it or an admin changes it, and a **monotonic clock**, which only moves forward. `time.Now()` reads both. Comparisons and subtraction (`Sub`, `Since`, `Until`, `Before`, `After`, `Equal`) use the monotonic readings when **both** operands have one, so measuring elapsed time is immune to clock jumps. You can see the reading when you print `time.Now()`: it ends in `m=+0.000085753`.",
    "Values built with `time.Date`, `time.Parse` or `time.Unix` have no monotonic reading, and `t.Round(0)` strips it. Monotonic readings only mean something inside the current process, so never persist or compare them across machines.",
    "### gc implementation detail",
    "Internally a `Time` is three words: `wall uint64`, `ext int64` and `loc *Location`. When a monotonic reading is present, `wall` packs the seconds since 1885 and the nanoseconds, and `ext` holds the monotonic nanoseconds; otherwise `ext` holds full seconds since year 1. The layout is unexported and has changed before, so rely only on the documented behavior.",
  ),
  deepDive: md(
    "### Since, Until and injecting the clock",
    "`time.Since(t)` is shorthand for `time.Now().Sub(t)`, and `time.Until(t)` for `t.Sub(time.Now())`. They are the idiomatic way to time an operation:",
    fence(`start := time.Now()
doWork()
log.Printf("took %v", time.Since(start)) // monotonic, safe across clock changes`),
    "Business logic that asks \"has this expired?\" should **take `now` as a parameter** (or a `func() time.Time`) rather than calling `time.Now()` inside. Production passes `time.Now()`; tests pass fixed instants and stay deterministic. For concurrent code with sleeps and timers, `testing/synctest` (Go 1.25) runs goroutines against a fake clock.",
    "### Timers and tickers",
    fence(`timer := time.NewTimer(2 * time.Second)
defer timer.Stop()
select {
case <-timer.C:
	fmt.Println("timed out")
case r := <-results:
	fmt.Println(r)
}

ticker := time.NewTicker(time.Minute)
defer ticker.Stop()
for t := range ticker.C {
	fmt.Println("tick at", t)
}`),
    "Since Go 1.23 an unreferenced `Timer` or `Ticker` can be garbage-collected even if you never call `Stop`, and timer channels are unbuffered, so after `Stop` or `Reset` no stale value is waiting in `C`. Go 1.27 removed the `asynctimerchan` GODEBUG that restored the old behavior. Calling `Stop` with `defer` is still clear and cheap.",
    "`time.After(d)` is fine in a one-off `select`. Inside a hot loop, reuse one `Timer` instead of allocating a new one per iteration.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"fmt"
	"time"
)

func main() {
	start := time.Date(2026, time.March, 14, 9, 30, 0, 0, time.UTC)
	timeout := 90 * time.Second
	deadline := start.Add(timeout)
	fmt.Println(deadline)

	end := time.Date(2026, time.March, 14, 11, 0, 0, 0, time.UTC)
	elapsed := end.Sub(start)
	fmt.Println(elapsed, elapsed.Minutes())
	fmt.Println(deadline.Before(end), end.Compare(deadline))

	nextWeek := start.AddDate(0, 0, 7)
	fmt.Println(nextWeek.Weekday(), nextWeek.Format(time.DateOnly))

	ist := time.FixedZone("IST", 5*60*60+30*60)
	local := start.In(ist)
	fmt.Println(local.Hour(), local.Minute())
	fmt.Println(local == start, local.Equal(start))

	var zero time.Time
	fmt.Println(zero.IsZero(), zero.Year())
}`,
    expectedOutput: `2026-03-14 09:31:30 +0000 UTC
1h30m0s 90
true 1
Saturday 2026-03-21
15 0
false true
true 1`,
  },
  walkthrough: [
    { lines: [9, 12], text: "`time.Date` takes year, month, day, hour, min, sec, nsec and a `*Location`. `90 * time.Second` is a `Duration`; `Add` returns a new instant 90 s later. A `Time` prints in the default `String` layout, including the zone." },
    { lines: [14, 16], text: "`Sub` between two instants yields a `Duration`. `Duration.String` prints `1h30m0s`; `Minutes()` converts to a `float64` count." },
    { lines: [17, 17], text: "`Before`/`After` return booleans. `Compare` (Go 1.20) returns -1, 0 or +1, which is handy for `slices.SortFunc`. `end` is after `deadline`, so it returns 1." },
    { lines: [19, 20], text: "`AddDate(years, months, days)` does **calendar** arithmetic, unlike `Add(7 * 24 * time.Hour)`, which adds exact nanoseconds. They differ across daylight-saving changes. `time.DateOnly` (Go 1.20) is the layout `\"2006-01-02\"`." },
    { lines: [22, 25], text: "`In` re-labels the same instant for display in another zone: 09:30 UTC is 15:00 IST. `==` sees different `Location` pointers and says `false`; `Equal` compares the instant and says `true`." },
    { lines: [27, 28], text: "The zero `Time` is year 1 in UTC. Check it with `IsZero()`; it is the natural \"not set\" value for struct fields." },
  ],
  mistakes: [
    {
      title: 'Multiplying an int variable by a Duration',
      wrong: `n := 3
time.Sleep(n * time.Second)`,
      right: `n := 3
time.Sleep(time.Duration(n) * time.Second)`,
      explanation: md(
        "`90 * time.Second` works because `90` is an untyped constant. A variable of type `int` is a different type from `Duration`, and Go never converts numeric types implicitly:",
        fence(`./main.go:10:14: invalid operation: n * time.Second (mismatched types int and time.Duration)`, 'text'),
        "Convert the count, then multiply by the unit. Writing `time.Second * time.Duration(n)` is equally fine.",
      ),
    },
    {
      title: 'Passing a bare number where a Duration is expected',
      wrong: `time.Sleep(5)            // sleeps 5 nanoseconds
ctx, cancel := context.WithTimeout(ctx, 30) // 30 ns timeout`,
      right: `time.Sleep(5 * time.Second)
ctx, cancel := context.WithTimeout(ctx, 30*time.Second)`,
      explanation: "An untyped constant converts silently to `Duration`, whose unit is the **nanosecond**. This compiles and is almost never what you meant. Always attach a unit constant.",
    },
    {
      title: 'Comparing times with ==',
      wrong: `if a == b { // same instant in different zones: false
	...
}
seen := map[time.Time]bool{} // keys differ by location/monotonic reading`,
      right: `if a.Equal(b) {
	...
}
seen := map[int64]bool{} // key by a.UnixNano(), or normalize with a.UTC().Round(0)`,
      explanation: "`==` compares the internal fields, including the `*Location` and the monotonic reading, so the same instant can compare unequal. Use `Equal`, `Before`, `After` or `Compare`. If you need a `Time` as a map key, normalize it first (for example `t.UTC().Round(0)`) or key by `UnixNano()`.",
    },
    {
      title: 'Calling time.Now() deep inside business logic',
      wrong: `func (t Token) Expired() bool {
	return time.Now().After(t.IssuedAt.Add(t.TTL))
}`,
      right: `func (t Token) Expired(now time.Time) bool {
	return now.After(t.IssuedAt.Add(t.TTL))
}`,
      explanation: "A hidden `time.Now()` makes the function's result change from run to run, so tests either flake or need sleeps. Pass `now` in; the caller at the edge of the program supplies `time.Now()`.",
    },
  ],
  bestPractices: [
    "Pass and store `time.Time` and `time.Duration` by value; use `t.IsZero()` for \"unset\" rather than a `*time.Time`.",
    "Always write units: `500 * time.Millisecond`, `time.Duration(n) * time.Second`. Accept a `time.Duration` in APIs instead of an `int` of unknown unit.",
    "Compare with `Equal`, `Before`, `After` or `Compare`, never `==`.",
    "Measure elapsed time with `time.Since(start)`; it uses the monotonic clock.",
    "Inject the current time (`now time.Time` or `func() time.Time`) into logic you want to test.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'Duration arithmetic and printing. What does this print?',
      code: `package main

import (
	"fmt"
	"time"
)

func main() {
	d := 2*time.Hour + 45*time.Minute + 500*time.Millisecond
	fmt.Println(d)
	fmt.Println(d.Round(time.Minute), d.Truncate(time.Hour))
	fmt.Println(time.Duration(1500), 1500*time.Microsecond)
}`,
      answer: `2h45m0.5s
2h45m0s 2h0m0s
1.5µs 1.5ms`,
      explanation: "`Duration.String` uses the largest sensible units. `Round(time.Minute)` drops the half second; `Truncate(time.Hour)` rounds down to whole hours. `time.Duration(1500)` is 1500 **nanoseconds**, printed with the micro sign.",
    },
    {
      kind: 'mcq',
      prompt: "`a` is 09:30 UTC and `b := a.In(time.FixedZone(\"IST\", 19800))`. Which is true?",
      options: [
        '`a == b` and `a.Equal(b)` are both true',
        '`a == b` is false, `a.Equal(b)` is true',
        '`a == b` is true, `a.Equal(b)` is false',
        'Both are false, because b is 15:00',
      ],
      answer: 1,
      explanation: "`In` keeps the instant and changes only the location. `Equal` compares instants (true). `==` compares the struct fields, and the `*Location` differs (false).",
    },
    {
      kind: 'predict',
      prompt: 'Calendar arithmetic with `AddDate`. What is printed?',
      code: `package main

import (
	"fmt"
	"time"
)

func main() {
	jan31 := time.Date(2026, 1, 31, 0, 0, 0, 0, time.UTC)
	fmt.Println(jan31.AddDate(0, 1, 0).Format(time.DateOnly))
}`,
      answer: `2026-03-03`,
      explanation: "`AddDate` adds to the fields and then **normalizes**: \"February 31, 2026\" doesn't exist, so it rolls over by three days into March 3 (2026 is not a leap year). If you want \"end of next month\", compute it explicitly.",
    },
    {
      kind: 'findbug',
      prompt: 'This retry helper is meant to wait 2 seconds between attempts, but retries happen almost instantly. Click the buggy line.',
      code: `func retry(attempts int, f func() error) error {
	var err error
	for i := 0; i < attempts; i++ {
		if err = f(); err == nil {
			return nil
		}
		time.Sleep(2)
	}
	return err
}`,
      bugLines: [7],
      explanation: "`time.Sleep(2)` sleeps for 2 **nanoseconds**: the untyped constant becomes `Duration(2)`. Write `time.Sleep(2 * time.Second)`.",
    },
    {
      kind: 'mcq',
      prompt: 'Why is `time.Since(start)` with `start := time.Now()` safe even if NTP moves the wall clock back by a minute in between?',
      options: [
        'Since always uses UTC',
        'Both readings carry a monotonic clock value, and Sub uses it when both have one',
        'The runtime blocks clock changes while a Time is live',
        'It is not safe; you must use Unix timestamps',
      ],
      answer: 1,
      explanation: "`time.Now()` records a monotonic reading. When both operands have one, `Sub` (and so `Since`) uses the monotonic values, which never jump backwards.",
    },
  ],
  exercises: [
    {
      id: 'l3-time-basics-ex1',
      title: 'Token expiry with an injected clock',
      kind: 'complete',
      difficulty: 'easy',
      prompt: md(
        "Implement two functions that take the current time as a parameter, so they're testable:",
        "- `Expired(issued time.Time, ttl time.Duration, now time.Time) bool` reports whether the token has expired. A token issued at 10:00 with a 30-minute TTL is valid **until** 10:30, and at exactly 10:30 it counts as expired.\n- `Remaining(issued time.Time, ttl time.Duration, now time.Time) time.Duration` returns how long is left, or `0` if it has expired.",
      ),
      starter: `package main

import (
	"fmt"
	"time"
)

// Expired reports whether a token issued at issued with lifetime ttl
// has expired at now. At exactly issued+ttl it is expired.
func Expired(issued time.Time, ttl time.Duration, now time.Time) bool {
	// TODO
	return false
}

// Remaining returns the time left before expiry, or 0 if expired.
func Remaining(issued time.Time, ttl time.Duration, now time.Time) time.Duration {
	// TODO
	return 0
}

func main() {
	issued := time.Date(2026, 3, 14, 10, 0, 0, 0, time.UTC)
	now := time.Date(2026, 3, 14, 10, 20, 0, 0, time.UTC)
	fmt.Println(Expired(issued, 30*time.Minute, now), Remaining(issued, 30*time.Minute, now))
}`,
      solution: `package main

import (
	"fmt"
	"time"
)

// Expired reports whether a token issued at issued with lifetime ttl
// has expired at now. At exactly issued+ttl it is expired.
func Expired(issued time.Time, ttl time.Duration, now time.Time) bool {
	return !now.Before(issued.Add(ttl))
}

// Remaining returns the time left before expiry, or 0 if expired.
func Remaining(issued time.Time, ttl time.Duration, now time.Time) time.Duration {
	left := issued.Add(ttl).Sub(now)
	if left < 0 {
		return 0
	}
	return left
}

func main() {
	issued := time.Date(2026, 3, 14, 10, 0, 0, 0, time.UTC)
	now := time.Date(2026, 3, 14, 10, 20, 0, 0, time.UTC)
	fmt.Println(Expired(issued, 30*time.Minute, now), Remaining(issued, 30*time.Minute, now))
}`,
      hints: [
        "The expiry instant is `issued.Add(ttl)`.",
        "\"Expired at exactly the expiry instant\" means: expired unless `now` is strictly **before** the expiry, i.e. `!now.Before(exp)`.",
        "`exp.Sub(now)` is negative once expired; clamp it to `0`.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"testing"
	"time"
)

func TestExpiry(t *testing.T) {
	issued := time.Date(2026, 3, 14, 10, 0, 0, 0, time.UTC)
	ttl := 30 * time.Minute
	cases := []struct {
		now     time.Time
		expired bool
		left    time.Duration
	}{
		{time.Date(2026, 3, 14, 10, 0, 0, 0, time.UTC), false, 30 * time.Minute},
		{time.Date(2026, 3, 14, 10, 29, 59, 0, time.UTC), false, time.Second},
		{time.Date(2026, 3, 14, 10, 30, 0, 0, time.UTC), true, 0},
		{time.Date(2026, 3, 14, 12, 0, 0, 0, time.UTC), true, 0},
		// same instant as 10:15 UTC, expressed in another zone
		{time.Date(2026, 3, 14, 15, 45, 0, 0, time.FixedZone("IST", 19800)), false, 15 * time.Minute},
	}
	for _, c := range cases {
		if got := Expired(issued, ttl, c.now); got != c.expired {
			t.Errorf("Expired(now=%v) = %v, want %v", c.now, got, c.expired)
		}
		if got := Remaining(issued, ttl, c.now); got != c.left {
			t.Errorf("Remaining(now=%v) = %v, want %v", c.now, got, c.left)
		}
	}
}`,
      },
      expectedOutputDescription: '`TestExpiry` passes, including the boundary at exactly 10:30 and a `now` given in another time zone.',
    },
    {
      id: 'l3-time-basics-ex2',
      title: 'Add business days',
      kind: 'challenge',
      difficulty: 'medium',
      prompt: md(
        "Write `AddBusinessDays(t time.Time, n int) time.Time` that moves `t` forward by `n` working days, skipping Saturdays and Sundays. Keep the time of day and location of `t`. Assume `n >= 0`.",
        "Examples: Friday 2026-03-13 + 1 → Monday 2026-03-16. Wednesday 2026-03-11 + 5 → Wednesday 2026-03-18. Saturday 2026-03-14 + 1 → Monday 2026-03-16. With `n == 0`, return `t` unchanged.",
      ),
      starter: `package main

import (
	"fmt"
	"time"
)

// AddBusinessDays moves t forward by n weekdays (Mon–Fri).
func AddBusinessDays(t time.Time, n int) time.Time {
	// TODO: step one calendar day at a time, counting only weekdays
	return t
}

func main() {
	fri := time.Date(2026, 3, 13, 17, 0, 0, 0, time.UTC)
	fmt.Println(AddBusinessDays(fri, 1).Format("Mon 2006-01-02 15:04"))
}`,
      solution: `package main

import (
	"fmt"
	"time"
)

// AddBusinessDays moves t forward by n weekdays (Mon–Fri).
func AddBusinessDays(t time.Time, n int) time.Time {
	for n > 0 {
		t = t.AddDate(0, 0, 1)
		if wd := t.Weekday(); wd != time.Saturday && wd != time.Sunday {
			n--
		}
	}
	return t
}

func main() {
	fri := time.Date(2026, 3, 13, 17, 0, 0, 0, time.UTC)
	fmt.Println(AddBusinessDays(fri, 1).Format("Mon 2006-01-02 15:04"))
}`,
      hints: [
        "Loop while `n > 0`: advance one calendar day with `t.AddDate(0, 0, 1)` (calendar arithmetic, safe across DST).",
        "Only decrement `n` when the new day's `Weekday()` is not `time.Saturday` or `time.Sunday`.",
        "Because `t` is a value, reassigning `t` inside the function doesn't affect the caller's variable; just return it.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"testing"
	"time"
)

func TestAddBusinessDays(t *testing.T) {
	d := func(day int) time.Time { return time.Date(2026, 3, day, 17, 0, 0, 0, time.UTC) }
	cases := []struct {
		from time.Time
		n    int
		want time.Time
	}{
		{d(13), 1, d(16)}, // Fri -> Mon
		{d(11), 5, d(18)}, // Wed -> Wed
		{d(14), 1, d(16)}, // Sat -> Mon
		{d(15), 0, d(15)}, // n == 0
		{d(16), 10, d(30)},
	}
	for _, c := range cases {
		if got := AddBusinessDays(c.from, c.n); !got.Equal(c.want) {
			t.Errorf("AddBusinessDays(%s, %d) = %s, want %s", c.from.Format("Mon Jan 2"), c.n, got.Format("Mon Jan 2 15:04"), c.want.Format("Mon Jan 2 15:04"))
		}
	}
}`,
      },
      expectedOutputDescription: '`TestAddBusinessDays` passes.',
    },
  ],
  summary: [
    'time.Time is an instant plus a display location, used by value; time.Duration is int64 nanoseconds.',
    'Time.Add(Duration) gives a Time; Time.Sub(Time) gives a Duration; AddDate does calendar arithmetic.',
    'Always attach units: a bare number passed as a Duration means nanoseconds.',
    'Compare instants with Equal, Before, After or Compare; == also compares location and monotonic data.',
    'time.Now carries a monotonic reading, so Since/Sub measure elapsed time safely across clock jumps.',
    'Pass "now" into logic that depends on time so tests can use fixed instants.',
  ],
  furtherReading: [
    { title: 'Package time', url: 'https://pkg.go.dev/time', kind: 'package' },
    { title: 'Package time: Monotonic Clocks', url: 'https://pkg.go.dev/time#hdr-Monotonic_Clocks', kind: 'package' },
    { title: 'Go by Example: Time', url: 'https://gobyexample.com/time', kind: 'tutorial' },
    { title: 'Go 1.23 release notes: Timer changes', url: 'https://go.dev/doc/go1.23#timer-changes', kind: 'official' },
  ],
  glossary: ['time-duration', 'value-semantics', 'zero-value', 'untyped-constant', 'monotonic-clock', 'reference-time'],
  thinking: {
    model:
      'Separate three things: an **instant** (a point on the universal timeline, `time.Time`), a **length** (`time.Duration`, int64 nanoseconds), and a **wall-clock label** (how the instant is shown in some location). Most time bugs come from mixing these up, or from asking the machine clock "what time is it" deep inside logic.',
    questions: [
      'Is this value an instant, a length of time, or a calendar idea such as "next business day"?',
      'Am I measuring elapsed time (needs the monotonic reading) or recording when something happened?',
      'Where does "now" come from, and can a test control it?',
      'Is every bare number in a duration expression carrying an explicit unit?',
      'Do I compare instants, or whole `Time` values including location?',
    ],
    approach: [
      'Name the kind of value first: instant, duration, or calendar step.',
      'Use `Add`/`Sub`/`Since` for durations, and `AddDate` for calendar steps like months or days.',
      'Compare with `Before`, `After`, `Compare` or `Equal`, never `==`.',
      'Read the clock once at the edge (handler, job start) and pass `now` or a clock function into the logic.',
      'Write tests with fixed instants on both sides of each boundary (just before, exactly at, just after).',
    ],
    rulesOfThumb: [
      'Write `5 * time.Second`, never a bare `5`; and convert an int variable with `time.Duration(n) * time.Second`.',
      'Measure elapsed time with `time.Since(start)`; it uses the monotonic reading and survives clock jumps.',
      'Store and compare instants in UTC; locations are for display.',
      '"One day" is not always 24 hours on a local calendar; use `AddDate(0, 0, 1)` when you mean the calendar day.',
    ],
    misconceptions: [
      {
        myth: '`t1 == t2` tells me whether two times are the same moment.',
        reality: '`==` also compares location and monotonic data, so the same instant can compare unequal. Use `Equal`.',
      },
      {
        myth: 'The wall clock only moves forward.',
        reality: 'NTP corrections and manual changes can move it backwards or jump it; that is why `time.Now` also carries a monotonic reading for measuring durations.',
      },
    ],
    models: ['clocks-lie', 'invariants-first', 'short-feedback-loops'],
  },
}
