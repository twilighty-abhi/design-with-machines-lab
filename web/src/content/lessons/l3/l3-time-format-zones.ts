import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l3c.ts'

export const lesson: Lesson = {
  id: 'l3-time-format-zones',
  moduleId: 'l3-m15-time',
  title: 'Formatting, parsing and time zones',
  minutes: 14,
  objectives: [
    'Write Format and Parse layouts using the reference time Mon Jan 2 15:04:05 MST 2006',
    'Use the predefined layouts: RFC 3339, DateOnly, DateTime, Kitchen',
    'Load IANA locations with LoadLocation and convert instants with In and UTC',
    'Choose between Parse and ParseInLocation for strings without an offset',
    'Store and exchange times in UTC / RFC 3339 and convert to local time only for display',
  ],
  skills: ['fundamentals'],
  intro: md(
    "Most languages format dates with codes like `%Y-%m-%d` or `yyyy-MM-dd`. Go uses an **example**: you write how one specific moment, the **reference time**, should look, and `Format` lays out your time the same way. The reference time is `Mon Jan 2 15:04:05 MST 2006`, chosen because its fields count up: month 1, day 2, hour 3 (15), minute 4, second 5, year 6, zone offset −7.",
    "So `\"2006-01-02\"` means year-month-day, and `\"3:04 PM\"` means a 12-hour clock with AM/PM. The layout is just a string that reads like the output, which is easy to check by eye. The cost is that you have to memorize the magic numbers, and a wrong number silently becomes literal text.",
    "Time zones are the other half. A `*time.Location` maps instants to wall-clock readings, including daylight-saving rules. Go reads the IANA time zone database (`America/New_York`, `Asia/Tokyo`) from the system or from an embedded copy.",
  ),
  analogy: md(
    "The layout string is a filled-in form held up as a template: \"write your date like this: *2006-01-02*\". Go recognizes each number from the sample and puts your value in that slot. The time zone is a pair of glasses: putting on New York glasses (`t.In(ny)`) changes what the clock face reads, not the moment you are looking at.",
  ),
  visual: {
    spec: {
      kind: 'exec',
      props: {
        title: 'One instant, two wall clocks',
        code: `package main

import (
	"fmt"
	"time"
	_ "time/tzdata"
)

func main() {
	layout := "2006-01-02 15:04"
	tokyo, err := time.LoadLocation("Asia/Tokyo")
	if err != nil {
		panic(err)
	}
	t, err := time.ParseInLocation(layout, "2026-11-02 09:00", tokyo)
	if err != nil {
		panic(err)
	}
	utc := t.UTC()
	fmt.Println(t.Format(time.RFC3339))
	fmt.Println(utc.Format(time.RFC3339))
	fmt.Println(t.Equal(utc))
}`,
        steps: [
          {
            line: 10,
            note: "The layout spells the reference time in the shape we expect: year-month-day, 24-hour clock, minutes.",
            frames: [{ func: 'main', vars: [{ name: 'layout', type: 'string', value: '"2006-01-02 15:04"', changed: true }] }],
          },
          {
            line: 11,
            note: "`LoadLocation` looks up the IANA name. The blank import of `time/tzdata` embeds the database in the binary, so this works even on a machine without `/usr/share/zoneinfo`.",
            frames: [{ func: 'main', vars: [
              { name: 'layout', type: 'string', value: '"2006-01-02 15:04"' },
              { name: 'tokyo', type: '*time.Location', value: 'Asia/Tokyo', changed: true },
              { name: 'err', type: 'error', value: '<nil>', changed: true },
            ] }],
          },
          {
            line: 15,
            note: "The string has no offset, so `ParseInLocation` interprets it as Tokyo wall-clock time: 09:00 JST, which is UTC+9.",
            frames: [{ func: 'main', vars: [
              { name: 'tokyo', type: '*time.Location', value: 'Asia/Tokyo' },
              { name: 't', type: 'time.Time', value: '2026-11-02 09:00:00 +0900 JST', changed: true },
              { name: 'err', type: 'error', value: '<nil>' },
            ] }],
          },
          {
            line: 19,
            note: "`UTC()` returns the same instant with the UTC location. The wall clock reads 00:00, nine hours earlier on the dial, but it is the same moment.",
            frames: [{ func: 'main', vars: [
              { name: 't', type: 'time.Time', value: '2026-11-02 09:00:00 +0900 JST' },
              { name: 'utc', type: 'time.Time', value: '2026-11-02 00:00:00 +0000 UTC', changed: true },
            ] }],
          },
          {
            line: 21,
            note: "RFC 3339 writes the offset (`+09:00`) or `Z` for UTC, so either string round-trips to the same instant.",
            frames: [{ func: 'main', vars: [
              { name: 't', type: 'time.Time', value: '2026-11-02 09:00:00 +0900 JST' },
              { name: 'utc', type: 'time.Time', value: '2026-11-02 00:00:00 +0000 UTC' },
            ] }],
            output: '2026-11-02T09:00:00+09:00\n2026-11-02T00:00:00Z\n',
          },
          {
            line: 22,
            note: "`Equal` compares instants and ignores the location: `true`.",
            frames: [{ func: 'main', vars: [
              { name: 't', type: 'time.Time', value: '2026-11-02 09:00:00 +0900 JST' },
              { name: 'utc', type: 'time.Time', value: '2026-11-02 00:00:00 +0000 UTC' },
            ] }],
            output: '2026-11-02T09:00:00+09:00\n2026-11-02T00:00:00Z\ntrue\n',
          },
        ],
      },
    },
    caption: md(
      "A `time.Time` carries the instant and the location to display it in. Parsing attaches a location; `UTC()` and `In(loc)` change only the location. Watch `t` and `utc` print different wall clocks while `Equal` reports the same instant.",
    ),
  },
  internals: md(
    "### Layout elements (documented in package time)",
    "- Year `2006` (or `06`); month `01`, `1`, `Jan`, `January`; day `02`, `2`, `_2` (space-padded); weekday `Mon`, `Monday`.\n- Hour `15` (24-hour) or `03`/`3` (12-hour) with `PM`; minute `04`/`4`; second `05`/`5`; fractional seconds `.000` (fixed width) or `.999` (trailing zeros dropped).\n- Zone: `MST` (abbreviation), `-0700`, `-07:00`, and `Z07:00` (writes `Z` for UTC).\n- Anything else is copied literally. `\"YYYY-MM-DD\"` contains no layout elements, so it formats every time as the literal text `YYYY-MM-DD`.",
    "Predefined layouts include `time.RFC3339` (`\"2006-01-02T15:04:05Z07:00\"`), `time.RFC3339Nano`, `time.DateTime` (`\"2006-01-02 15:04:05\"`), `time.DateOnly`, `time.TimeOnly` (the last three since Go 1.20) and `time.Kitchen` (`\"3:04PM\"`).",
    "### Parsing rules",
    "- `time.Parse(layout, s)`: if `s` has no zone information, the result is in **UTC**. If it has an offset, Go uses it (and a matching `Location` if the offset matches the local zone).\n- `time.ParseInLocation(layout, s, loc)`: a missing offset means \"wall-clock time in `loc`\". Use it for user input like `\"2026-12-25 09:00\"` that means a local time.\n- Errors are descriptive: `parsing time \"2026-13-01\": month out of range`.",
    "### Locations and the zone database",
    "`time.UTC` and `time.Local` are predefined. `time.LoadLocation(name)` reads IANA data: first `$ZONEINFO`, then system directories such as `/usr/share/zoneinfo`, then an embedded copy if the program imports `time/tzdata` (or was built with `-tags timetzdata`, which adds about 450 KB). Minimal container images often lack the system files, so `LoadLocation` fails there unless you embed the data. `time.FixedZone(name, offsetSeconds)` creates a zone with no DST rules.",
    "### Daylight saving",
    "Locations with DST make wall clocks skip and repeat. `t.Add(24 * time.Hour)` adds exact elapsed time, so across a spring-forward change it lands at 13:00 the next day; `t.AddDate(0, 0, 1)` keeps the wall clock at 12:00. Neither is wrong: choose elapsed time or calendar time on purpose.",
  ),
  deepDive: md(
    "### What to store",
    "Store and transmit instants in UTC, as RFC 3339 strings, Unix integers or your database's timestamp-with-time-zone type. Convert to a user's location only for display. `encoding/json` already marshals a `Time` as RFC 3339 with nanoseconds:",
    fence(`b, _ := json.Marshal(time.Date(2026, 3, 7, 12, 0, 0, 0, ny))
// "2026-03-07T12:00:00-05:00"`),
    "For **future** local events (\"9:00 every Monday in Berlin\"), store the wall-clock time and the IANA zone name, not a UTC instant: governments change DST rules, and the UTC instant of a future local event can move.",
    "### DST in action",
    fence(`ny, _ := time.LoadLocation("America/New_York")
sat := time.Date(2026, 3, 7, 12, 0, 0, 0, ny) // DST starts 2026-03-08
sat.Add(24 * time.Hour).Format("Jan 2 15:04 MST") // Mar 8 13:00 EDT
sat.AddDate(0, 0, 1).Format("Jan 2 15:04 MST")    // Mar 8 12:00 EDT`),
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"fmt"
	"time"
	_ "time/tzdata" // embed the IANA zone database
)

func main() {
	t := time.Date(2026, time.July, 4, 18, 5, 9, 0, time.UTC)
	fmt.Println(t.Format(time.RFC3339))
	fmt.Println(t.Format("2006-01-02 15:04:05"))
	fmt.Println(t.Format("Mon, 02 Jan 2006 3:04 PM"))

	ny, err := time.LoadLocation("America/New_York")
	if err != nil {
		fmt.Println(err)
		return
	}
	fmt.Println(t.In(ny).Format("2006-01-02 15:04 MST"))

	p, err := time.Parse(time.RFC3339, "2026-07-04T14:05:09-04:00")
	fmt.Println(p.Equal(t), err)

	meeting, err := time.ParseInLocation("2006-01-02 15:04", "2026-12-25 09:00", ny)
	if err != nil {
		fmt.Println(err)
		return
	}
	fmt.Println(meeting, "=", meeting.UTC().Format(time.Kitchen), "UTC")

	_, err = time.Parse(time.DateOnly, "2026-13-01")
	fmt.Println(err)
}`,
    expectedOutput: `2026-07-04T18:05:09Z
2026-07-04 18:05:09
Sat, 04 Jul 2026 6:05 PM
2026-07-04 14:05 EDT
true <nil>
2026-12-25 09:00:00 -0500 EST = 2:00PM UTC
parsing time "2026-13-01": month out of range`,
  },
  walkthrough: [
    { lines: [3, 7], text: "The blank import of `time/tzdata` embeds the zone database, so `LoadLocation` works in the sandbox and in minimal containers." },
    { lines: [10, 13], text: "Three layouts for one instant. `RFC3339` writes `Z` for UTC. In `\"3:04 PM\"`, `3` selects the 12-hour clock and `PM` prints AM or PM." },
    { lines: [15, 20], text: "`t.In(ny)` shows the same instant on New York's clock: July is daylight time, UTC−4, so 18:05 UTC is 14:05 EDT. `MST` in the layout prints the zone abbreviation." },
    { lines: [22, 23], text: "The string carries an offset, so `Parse` knows the exact instant: 14:05:09−04:00 is 18:05:09 UTC, `Equal` to `t`." },
    { lines: [25, 30], text: "No offset in the input, so `ParseInLocation` reads it as New York wall time. In December that's EST (UTC−5): 09:00 EST is 14:00 UTC, which `Kitchen` prints as `2:00PM`." },
    { lines: [32, 33], text: "Parse validates field ranges: there is no month 13." },
  ],
  mistakes: [
    {
      title: 'Using strftime-style or wrong reference numbers',
      wrong: `t.Format("YYYY-MM-DD")         // "YYYY-MM-DD"
t.Format("2006-01-02 03:04")   // 12-hour clock: 17:00 prints as 05:00`,
      right: `t.Format("2006-01-02")         // or time.DateOnly
t.Format("2006-01-02 15:04")   // 24-hour clock`,
      explanation: "There is no compile error and no runtime error: unrecognized text is copied literally, and `03` is a valid element (the 12-hour hour). Use the predefined constants where they exist, and test layouts with a time whose hour is after noon.",
    },
    {
      title: 'Parsing local input with time.Parse',
      wrong: `// the user meant 09:00 in New York
t, _ := time.Parse("2006-01-02 15:04", "2026-12-25 09:00")
fmt.Println(t) // 2026-12-25 09:00:00 +0000 UTC`,
      right: `t, err := time.ParseInLocation("2006-01-02 15:04", "2026-12-25 09:00", ny)
if err != nil {
	return err
}
fmt.Println(t) // 2026-12-25 09:00:00 -0500 EST`,
      explanation: "Without an offset, `Parse` assumes UTC, which is off by five hours here. Use `ParseInLocation` with the user's location, or require RFC 3339 input with an explicit offset.",
    },
    {
      title: 'Mismatched layout and input',
      wrong: `t, err := time.Parse(time.RFC3339, "2026-03-07 12:00:00")`,
      right: `t, err := time.Parse(time.DateTime, "2026-03-07 12:00:00")`,
      explanation: md(
        "The layout must match the input exactly, separators included. The error says where it diverged:",
        fence(`parsing time "2026-03-07 12:00:00" as "2006-01-02T15:04:05Z07:00": cannot parse " 12:00:00" as "T"`, 'text'),
        "Always check the error from `Parse`; ignoring it leaves you with the zero `Time` (year 1).",
      ),
    },
    {
      title: 'Assuming LoadLocation always works',
      wrong: `loc, _ := time.LoadLocation("Europe/Berlin")
t.In(loc) // panics if loc is nil`,
      right: `import _ "time/tzdata" // or build with -tags timetzdata

loc, err := time.LoadLocation("Europe/Berlin")
if err != nil {
	return fmt.Errorf("load zone: %w", err)
}`,
      explanation: "In a `scratch` or distroless image without `/usr/share/zoneinfo`, `LoadLocation` returns an error like `unknown time zone Europe/Berlin` and a nil `*Location`; `In(nil)` panics. Check the error and embed `time/tzdata` when you can't control the host.",
    },
  ],
  bestPractices: [
    "Use the predefined layouts (`time.RFC3339`, `time.DateOnly`, `time.DateTime`) instead of hand-typing reference numbers.",
    "Store and exchange UTC instants in RFC 3339; convert to a user's `*time.Location` only for display.",
    "Use `ParseInLocation` for wall-clock input without an offset; always check `Parse` errors.",
    "Load zones by IANA name (`America/New_York`), never by abbreviation (`EST` is ambiguous), and embed `time/tzdata` for portable binaries.",
    "Decide whether you mean elapsed time (`Add`) or calendar time (`AddDate`) when crossing days in zones with DST.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'Layouts built from the reference time. What does this print?',
      code: `package main

import (
	"fmt"
	"time"
)

func main() {
	t := time.Date(2026, time.March, 7, 17, 4, 9, 0, time.UTC)
	fmt.Println(t.Format("02/01/06 15h04"))
	fmt.Println(t.Format("Jan _2, 2006 3:04PM"))
	fmt.Println(t.Format("2006-01-02 03:04"))
	fmt.Println(t.Format("YYYY"))
}`,
      answer: `07/03/26 17h04
Mar  7, 2026 5:04PM
2026-03-07 05:04
YYYY`,
      explanation: "`02` is the day, `01` the month, `06` the two-digit year; `h` is literal. `_2` pads the day with a space. `03` is the 12-hour hour, so 17:04 prints `05:04` with no AM/PM marker. `YYYY` has no layout elements and is copied as-is.",
    },
    {
      kind: 'mcq',
      prompt: '`time.Parse("2006-01-02 15:04", "2026-12-25 09:00")` returns a time in which location?',
      options: ['The machine\'s local zone (time.Local)', 'UTC', 'It returns an error because there is no zone', 'A zone with offset 0 named "MST"'],
      answer: 1,
      explanation: "With no zone information in the input, `Parse` returns UTC. Use `ParseInLocation` to interpret it in a specific location.",
    },
    {
      kind: 'predict',
      prompt: 'Daylight saving time starts in New York on 2026-03-08. What does this print?',
      code: `package main

import (
	"fmt"
	"time"
	_ "time/tzdata"
)

func main() {
	ny, _ := time.LoadLocation("America/New_York")
	sat := time.Date(2026, 3, 7, 12, 0, 0, 0, ny)
	fmt.Println(sat.Add(24 * time.Hour).Format("Jan 2 15:04 MST"))
	fmt.Println(sat.AddDate(0, 0, 1).Format("Jan 2 15:04 MST"))
}`,
      answer: `Mar 8 13:00 EDT
Mar 8 12:00 EDT`,
      explanation: "The clocks skip from 02:00 to 03:00 on March 8, so that day is 23 hours long. Adding exactly 24 hours of elapsed time lands at 13:00 EDT. `AddDate` adds one calendar day and keeps the wall clock at 12:00.",
    },
    {
      kind: 'findbug',
      prompt: 'This handler should treat the form value as Berlin local time, but stored events are an hour or two off. Click the buggy line.',
      code: `func parseEvent(s string) (time.Time, error) {
	berlin, err := time.LoadLocation("Europe/Berlin")
	if err != nil {
		return time.Time{}, err
	}
	t, err := time.Parse("2006-01-02 15:04", s)
	if err != nil {
		return time.Time{}, err
	}
	_ = berlin
	return t.UTC(), nil
}`,
      bugLines: [6],
      explanation: "`time.Parse` interprets an offset-less string as UTC, so the location is never used. Use `time.ParseInLocation(\"2006-01-02 15:04\", s, berlin)`.",
    },
  ],
  exercises: [
    {
      id: 'l3-time-format-zones-ex1',
      title: 'Normalize access-log timestamps',
      kind: 'complete',
      difficulty: 'easy',
      prompt: md(
        "Web server access logs write timestamps like `07/Mar/2026:12:00:00 -0500` (day/month-name/year:hour:min:sec offset).",
        "Implement `ToRFC3339UTC(s string) (string, error)`: parse such a timestamp and return it as RFC 3339 **in UTC**, e.g. `2026-03-07T17:00:00Z`. Return the parse error for malformed input.",
      ),
      starter: `package main

import (
	"fmt"
	"time"
)

// accessLogLayout is the layout of "07/Mar/2026:12:00:00 -0500".
const accessLogLayout = "" // TODO: write it using the reference time

// ToRFC3339UTC converts an access-log timestamp to RFC 3339 in UTC.
func ToRFC3339UTC(s string) (string, error) {
	// TODO: parse with accessLogLayout, convert to UTC, format as RFC 3339
	_ = time.RFC3339
	return "", nil
}

func main() {
	fmt.Println(ToRFC3339UTC("07/Mar/2026:12:00:00 -0500"))
}`,
      solution: `package main

import (
	"fmt"
	"time"
)

// accessLogLayout is the layout of "07/Mar/2026:12:00:00 -0500".
const accessLogLayout = "02/Jan/2006:15:04:05 -0700"

// ToRFC3339UTC converts an access-log timestamp to RFC 3339 in UTC.
func ToRFC3339UTC(s string) (string, error) {
	t, err := time.Parse(accessLogLayout, s)
	if err != nil {
		return "", err
	}
	return t.UTC().Format(time.RFC3339), nil
}

func main() {
	fmt.Println(ToRFC3339UTC("07/Mar/2026:12:00:00 -0500"))
}`,
      hints: [
        "Spell the reference time in the log's shape: day `02`, month name `Jan`, year `2006`, then `15:04:05`, then the numeric offset `-0700`.",
        "The input has an offset, so plain `time.Parse` gives the exact instant.",
        "`t.UTC().Format(time.RFC3339)` writes `Z` for UTC.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import "testing"

func TestToRFC3339UTC(t *testing.T) {
	cases := map[string]string{
		"07/Mar/2026:12:00:00 -0500": "2026-03-07T17:00:00Z",
		"31/Dec/2026:23:30:15 +0530": "2026-12-31T18:00:15Z",
		"01/Jan/2027:00:00:00 +0000": "2027-01-01T00:00:00Z",
	}
	for in, want := range cases {
		got, err := ToRFC3339UTC(in)
		if err != nil || got != want {
			t.Errorf("ToRFC3339UTC(%q) = %q, %v; want %q, nil", in, got, err, want)
		}
	}
	for _, bad := range []string{"2026-03-07T12:00:00Z", "32/Mar/2026:12:00:00 -0500", ""} {
		if _, err := ToRFC3339UTC(bad); err == nil {
			t.Errorf("ToRFC3339UTC(%q): expected an error", bad)
		}
	}
}`,
      },
      expectedOutputDescription: '`TestToRFC3339UTC` passes, including the error cases.',
    },
    {
      id: 'l3-time-format-zones-ex2',
      title: 'Show a UTC instant on a local clock',
      kind: 'challenge',
      difficulty: 'medium',
      prompt: md(
        "Implement `LocalClock(t time.Time, zone string) (string, error)` that shows instant `t` on the wall clock of IANA zone `zone`, formatted like `Sat 12:00 EST` (weekday, 24-hour time, zone abbreviation).",
        "Return an error for an unknown zone name. Daylight saving must be handled (New York is `EST` in winter and `EDT` from 2026-03-08). The starter already embeds `time/tzdata`.",
      ),
      starter: `package main

import (
	"fmt"
	"time"
	_ "time/tzdata"
)

// LocalClock formats t on zone's wall clock as "Mon 15:04 MST".
func LocalClock(t time.Time, zone string) (string, error) {
	// TODO
	return "", nil
}

func main() {
	t := time.Date(2026, 3, 7, 17, 0, 0, 0, time.UTC)
	fmt.Println(LocalClock(t, "America/New_York"))
}`,
      solution: `package main

import (
	"fmt"
	"time"
	_ "time/tzdata"
)

// LocalClock formats t on zone's wall clock as "Mon 15:04 MST".
func LocalClock(t time.Time, zone string) (string, error) {
	loc, err := time.LoadLocation(zone)
	if err != nil {
		return "", err
	}
	return t.In(loc).Format("Mon 15:04 MST"), nil
}

func main() {
	t := time.Date(2026, 3, 7, 17, 0, 0, 0, time.UTC)
	fmt.Println(LocalClock(t, "America/New_York"))
}`,
      hints: [
        "`time.LoadLocation(zone)` returns a `*time.Location` or an error.",
        "`t.In(loc)` keeps the instant and changes the wall clock used for formatting; the zone's rules pick EST or EDT for you.",
        "The layout is the reference time in the requested shape: `\"Mon 15:04 MST\"`.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"testing"
	"time"
)

func TestLocalClock(t *testing.T) {
	cases := []struct {
		t    time.Time
		zone string
		want string
	}{
		{time.Date(2026, 3, 7, 17, 0, 0, 0, time.UTC), "America/New_York", "Sat 12:00 EST"},
		{time.Date(2026, 3, 9, 16, 0, 0, 0, time.UTC), "America/New_York", "Mon 12:00 EDT"},
		{time.Date(2026, 3, 7, 20, 30, 0, 0, time.UTC), "Asia/Kolkata", "Sun 02:00 IST"},
		{time.Date(2026, 3, 7, 12, 0, 0, 0, time.UTC), "UTC", "Sat 12:00 UTC"},
	}
	for _, c := range cases {
		got, err := LocalClock(c.t, c.zone)
		if err != nil || got != c.want {
			t.Errorf("LocalClock(%v, %q) = %q, %v; want %q", c.t, c.zone, got, err, c.want)
		}
	}
	if _, err := LocalClock(time.Now(), "Mars/Olympus_Mons"); err == nil {
		t.Error("expected an error for an unknown zone")
	}
}`,
      },
      expectedOutputDescription: '`TestLocalClock` passes for winter time, summer time, a half-hour offset zone and an unknown zone.',
    },
  ],
  summary: [
    'Layouts are the reference time Mon Jan 2 15:04:05 MST 2006 written in the shape you want.',
    'Unknown text in a layout is copied literally; 15 is the 24-hour hour and 03 the 12-hour hour.',
    'Parse returns UTC when the input has no offset; ParseInLocation interprets it in a given zone.',
    'In and UTC change the display location, never the instant; Equal compares instants.',
    'Store UTC / RFC 3339 and convert for display; embed time/tzdata where the host may lack zone files.',
  ],
  furtherReading: [
    { title: 'Package time: Format and layout constants', url: 'https://pkg.go.dev/time#pkg-constants', kind: 'package' },
    { title: 'Package time: LoadLocation', url: 'https://pkg.go.dev/time#LoadLocation', kind: 'package' },
    { title: 'Package time/tzdata', url: 'https://pkg.go.dev/time/tzdata', kind: 'package' },
    { title: 'RFC 3339: Date and Time on the Internet', url: 'https://www.rfc-editor.org/rfc/rfc3339', kind: 'spec' },
    { title: 'Go by Example: Time Formatting / Parsing', url: 'https://gobyexample.com/time-formatting-parsing', kind: 'tutorial' },
  ],
  glossary: ['time-duration', 'blank-identifier', 'reference-time', 'monotonic-clock'],
  thinking: {
    model:
      'Formatting is drawing one fixed example moment, `Mon Jan 2 15:04:05 MST 2006` (1 2 3 4 5 6 7 in American order), in the shape you want. Time zones never change the instant, only the label on it: convert at the edges, store UTC in the middle.',
    questions: [
      'Does this input string include an offset, or must I supply a zone to interpret it?',
      'Which zone did the person who typed it mean: theirs, the server\'s, or UTC?',
      'Is this a machine format (RFC 3339) or a human display format?',
      'Does the host where this runs have IANA zone data?',
      'What happens on the days the clocks change (missing and repeated local hours)?',
    ],
    approach: [
      'Write the layout by rewriting the reference time into your target shape, then check it against a real sample string.',
      'Parse machine timestamps with `time.RFC3339`; parse local human input with `ParseInLocation` and an explicit location.',
      'Convert to UTC right after parsing and keep it there in storage, logs and APIs.',
      'Convert with `In(loc)` only when rendering for a person.',
      'Test around a daylight-saving change in a zone that has one.',
    ],
    rulesOfThumb: [
      'Exchange and store timestamps as RFC 3339 in UTC.',
      'Use IANA names such as `Europe/Berlin`, never abbreviations like `CET` or `IST`, which are ambiguous.',
      'Import `time/tzdata` (or embed it with a build tag) when the binary may run in a minimal container without zone files.',
      '`15` is the 24-hour hour, `03` the 12-hour hour; `2006` the year, `01` the month, `02` the day.',
    ],
    misconceptions: [
      {
        myth: '`t.In(loc)` converts the time to another moment.',
        reality: 'It is the same instant with a different label; `Equal` still reports true.',
      },
      {
        myth: '`time.Parse` reads a bare date-time in the server\'s local zone.',
        reality: 'Without an offset in the input, `Parse` assumes UTC. Use `ParseInLocation` when the input means local time.',
      },
    ],
    models: ['clocks-lie', 'boundaries-and-contracts', 'data-outlives-code'],
  },
}
