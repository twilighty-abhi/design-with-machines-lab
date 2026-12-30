import type { Lesson } from '../../../types/content.ts'

export const lesson: Lesson = {
  id: 'l1-types-aliases',
  moduleId: 'l1-m5-types',
  title: 'Defined types and type aliases',
  minutes: 12,
  glossary: ['defined-type', 'type-alias', 'underlying-type', 'conversion', 'method-set'],
  objectives: [
    'Declare a defined type (`type Celsius float64`) and explain why it is a distinct type',
    'Attach methods to your own defined types',
    'Declare a type alias (`type A = B`) and explain that it is the same type under another name',
    'Know that a defined type does not inherit the methods of its underlying defined type',
    'Recognize when aliases are the right tool (refactoring, re-exporting) and when they are not',
  ],
  skills: ['fundamentals'],
  intro: `Go has two kinds of type declaration that look almost identical:

- **Type definition** — \`type Celsius float64\` creates a **new, distinct type** named \`Celsius\` whose *underlying type* is \`float64\`. A \`Celsius\` can't be mixed with a \`float64\` or a \`Fahrenheit\` without an explicit conversion, and you can give it its own methods.
- **Alias declaration** — \`type Temp = Celsius\` (note the \`=\`) creates **another name for the same type**. \`Temp\` and \`Celsius\` are interchangeable everywhere and share one method set. Aliases arrived in Go 1.9; generic aliases such as \`type Set[T comparable] = map[T]bool\` are fully supported since Go 1.24.

**Why defined types?** They let the compiler enforce units and meaning: you can't add meters to seconds, or pass a \`UserID\` where an \`OrderID\` is expected, even though both are \`int64\` underneath. And methods hang off defined types — that's how \`time.Duration\` (a defined \`int64\`) knows how to print itself as "1.5s".

**Why aliases?** They solve a narrower problem: **moving a type between packages** without breaking callers during a large refactor, and re-exporting a type under a new name. \`byte\` (= \`uint8\`) and \`rune\` (= \`int32\`) are built-in aliases.`,
  analogy: `A **defined type** is a new product made from the same raw material: "Celsius thermometer" and "Fahrenheit thermometer" are both glass and mercury, but you'd never swap one for the other, and each comes with its own manual (methods).

An **alias** is a **nickname**. "Bob" and "Robert" are the same person: same passport, same skills. Calling him Bob doesn't give him new abilities.`,
  visual: {
    spec: {
      kind: 'exec',
      props: {
        title: 'Alias vs defined type',
        code: `package main

import "fmt"

type Celsius float64
type Temp = Celsius

func main() {
	f := 36.6
	c := Celsius(f)
	var t Temp = c
	c += 1
	fmt.Printf("%v %T\\n", t, t)
	fmt.Printf("%v %T\\n", c, c)
}
`,
        steps: [
          {
            line: 9,
            note: '`f` is a plain `float64` (the default type of the constant 36.6).',
            frames: [{ func: 'main', vars: [{ name: 'f', type: 'float64', value: '36.6', changed: true }] }],
          },
          {
            line: 10,
            note: '`Celsius` is a **defined type**, distinct from `float64`. Assigning `f` directly would not compile; the conversion `Celsius(f)` is required. It costs nothing at runtime: same bits, new static type.',
            frames: [{ func: 'main', vars: [
              { name: 'f', type: 'float64', value: '36.6' },
              { name: 'c', type: 'Celsius', value: '36.6', changed: true },
            ] }],
          },
          {
            line: 11,
            note: '`Temp` is an **alias**: `Temp` and `Celsius` are the *same type*, so no conversion is needed. The value is copied into `t`.',
            frames: [{ func: 'main', vars: [
              { name: 'f', type: 'float64', value: '36.6' },
              { name: 'c', type: 'Celsius', value: '36.6' },
              { name: 't', type: 'Temp (= Celsius)', value: '36.6', changed: true },
            ] }],
          },
          {
            line: 12,
            note: 'Arithmetic on a defined numeric type works like its underlying type; the untyped constant 1 adapts to `Celsius`. `t` holds its own copy and does not change.',
            frames: [{ func: 'main', vars: [
              { name: 'f', type: 'float64', value: '36.6' },
              { name: 'c', type: 'Celsius', value: '37.6', changed: true },
              { name: 't', type: 'Temp (= Celsius)', value: '36.6' },
            ] }],
          },
          {
            line: 13,
            note: '`%T` prints the dynamic type. The alias name has vanished: `t`\'s type *is* `main.Celsius`.',
            frames: [{ func: 'main', vars: [
              { name: 'f', type: 'float64', value: '36.6' },
              { name: 'c', type: 'Celsius', value: '37.6' },
              { name: 't', type: 'Temp (= Celsius)', value: '36.6' },
            ] }],
            output: '36.6 main.Celsius\n',
          },
          {
            line: 14,
            note: '`c` is a `main.Celsius` too — the defined type has its own identity, distinct from `float64`.',
            frames: [{ func: 'main', vars: [
              { name: 'f', type: 'float64', value: '36.6' },
              { name: 'c', type: 'Celsius', value: '37.6' },
              { name: 't', type: 'Temp (= Celsius)', value: '36.6' },
            ] }],
            output: '36.6 main.Celsius\n37.6 main.Celsius\n',
          },
        ],
      },
    },
    caption: 'The trace shows the *static type* of each variable next to its value. Defined types need a conversion to cross the boundary; aliases don\'t, because they are the same type. Output matches the real program.',
  },
  internals: `### What the spec guarantees
- \`type T U\` (**type definition**) creates a new *named* type \`T\` with the same **underlying type** as \`U\`. \`T\` is different from every other type. It starts with **no methods**: it does **not** inherit methods declared on \`U\` (but it keeps the fields and embedded methods of a struct, and the method set of an interface).
- \`type A = B\` (**alias declaration**) binds the identifier \`A\` to the type \`B\`. No new type is created; \`A\` and \`B\` are *identical*.
- **Conversion** \`T(x)\` is allowed when \`x\`'s type and \`T\` have identical underlying types. **Assignability** without conversion: an untyped constant representable as \`T\` (\`var c Celsius = 100\`), or when at least one of the two types is not a named type (e.g. \`[]int\` → \`type Ints []int\`).
- **Methods** can be declared only on defined types in the *same package*. You can't add methods to \`int\` or \`time.Duration\` — and since an alias *is* the original type, \`type MyInt = int\` doesn't let you either.

### gc implementation detail
Defined types are a compile-time concept: \`Celsius\` and \`float64\` have identical memory layout, and \`Celsius(f)\` generates no instructions. Each defined type gets its own runtime type descriptor (that's what \`%T\` and reflection see); an alias gets none — it's resolved away by the type checker. Since Go 1.27, \`go/types\` always represents aliases with an explicit \`Alias\` node (the \`gotypesalias\` GODEBUG was removed), which matters only if you write tools.`,
  deepDive: `### Why aliases exist: gradual code repair
Suppose \`oldpkg.Client\` must move to \`newpkg.Client\`, used by hundreds of packages in many repositories. With an alias in the old location — \`type Client = newpkg.Client\` — both names refer to the same type, so old and new callers interoperate while you migrate them one by one. Without aliases, there'd be two incompatible types and you'd need one giant atomic change. This was the motivating use case (see Russ Cox's "Codebase Refactoring" article). The standard library uses it too: \`os.FileMode\` is an alias for \`io/fs.FileMode\`.

### Generic aliases (Go 1.24+)
An alias can have type parameters: \`type Set[T comparable] = map[T]bool\`. \`Set[int]\` is then *identical* to \`map[int]bool\`. Use a generic **defined** type (\`type Set[T comparable] map[T]bool\`) if you want methods.`,
  example: {
    code: `package main

import (
	"fmt"
	"time"
)

type Celsius float64
type Fahrenheit float64

func (c Celsius) ToF() Fahrenheit { return Fahrenheit(c*9/5 + 32) }

func (c Celsius) String() string { return fmt.Sprintf("%.1f°C", float64(c)) }

type Temp = Celsius

type Timeout time.Duration

func main() {
	c := Celsius(100)
	var t Temp = c
	fmt.Println(c, t.ToF())

	raw := 37.5
	body := Celsius(raw)
	fmt.Println(body)
	fmt.Printf("%T %T\\n", t, body)

	var b byte = 'A'
	var u uint8 = b
	fmt.Printf("%T %v\\n", u, u)

	d := 1500 * time.Millisecond
	fmt.Println(d, Timeout(d))
}
`,
    runnable: true,
    expectedOutput: `100.0°C 212
37.5°C
main.Celsius main.Celsius
uint8 65
1.5s 1500000000`,
  },
  walkthrough: [
    { lines: [8, 9], text: 'Two defined types with the same underlying type `float64`. The compiler keeps them apart, so you can\'t accidentally add a Celsius to a Fahrenheit.' },
    { lines: [11, 13], text: 'Methods on defined types. `ToF` converts units with an explicit conversion to `Fahrenheit`. `String()` makes `Celsius` a `fmt.Stringer`; it converts to `float64` so formatting doesn\'t recurse into `String()`.' },
    { lines: [15, 15], text: '`Temp` is an alias: the same type as `Celsius`, with the same methods.' },
    { lines: [17, 17], text: '`Timeout` is a *defined* type over `time.Duration`. It gets Duration\'s underlying `int64`, but **none of its methods**.' },
    { lines: [20, 22], text: '`t` needs no conversion and can call `ToF()`. `Println` uses `String()` for `c` (100.0°C); `Fahrenheit` has no `String` method, so 212 prints as a plain number.' },
    { lines: [24, 27], text: 'A `float64` variable must be converted to `Celsius`. `%T` shows `main.Celsius` for both: the alias name doesn\'t exist at runtime.' },
    { lines: [29, 31], text: '`byte` is a built-in alias for `uint8`, so assignment needs no conversion and `%T` prints `uint8`.' },
    { lines: [33, 34], text: '`time.Duration` prints as "1.5s" via its `String` method. `Timeout(d)` has the same value but lost the method, so it prints raw nanoseconds.' },
  ],
  mistakes: [
    {
      title: 'Trying to add methods through an alias',
      wrong: `type ID = int

func (id ID) String() string { return fmt.Sprintf("user-%d", int(id)) }`,
      right: `type ID int

func (id ID) String() string { return fmt.Sprintf("user-%d", int(id)) }`,
      explanation: 'Compile error: `cannot define new methods on non-local type ID`. The alias *is* `int`, a predeclared type you don\'t own. Drop the `=` to create a defined type you can attach methods to.',
    },
    {
      title: 'Mixing defined types without conversion',
      wrong: `var c Celsius = 100
var f Fahrenheit = 212
fmt.Println(c + f)`,
      right: `fmt.Println(c.ToF() + f) // convert units deliberately`,
      explanation: 'Compile error: `invalid operation: c + f (mismatched types Celsius and Fahrenheit)`. This is exactly the bug defined types exist to catch. Convert through a method that does the real unit math, not with a bare `Fahrenheit(c)`, which would just relabel the number.',
    },
    {
      title: 'Expecting a defined type to inherit methods',
      wrong: `type Timeout time.Duration

t := Timeout(2 * time.Second)
fmt.Println(t) // 2000000000, not 2s`,
      right: `type Timeout = time.Duration // alias, if you just want a name
// or keep the defined type and convert: time.Duration(t).String()`,
      explanation: 'A type definition copies the *underlying* type, not the method set. Use a struct that embeds the type, an alias, or convert back when you need the original methods.',
    },
    {
      title: 'Assigning a typed variable to a defined type',
      wrong: `f := 36.6
var c Celsius = f`,
      right: `f := 36.6
c := Celsius(f)`,
      explanation: 'Compile error: `cannot use f (variable of type float64) as Celsius value in variable declaration`. Untyped constants (`var c Celsius = 36.6`) are fine; typed values need a conversion.',
    },
  ],
  bestPractices: [
    'Use defined types to give domain meaning and safety to primitive values: IDs, units, enums, money.',
    'Put behavior on defined types as methods (`String()`, `Validate()`, unit conversions).',
    'Use aliases sparingly: for migrating a type between packages or re-exporting it, not to "rename" types for style.',
    'Prefer `byte` when you mean raw data and `rune` when you mean a code point; prefer `uint8`/`int32` when you mean numbers.',
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'Given `type A = B` and `type C B`, which is true?',
      options: [
        '`A` and `C` are both new, distinct types',
        '`A` is identical to `B`; `C` is a new type with `B`\'s underlying type and none of `B`\'s methods',
        '`A` is a new type; `C` is identical to `B`',
        'Both are identical to `B`',
      ],
      answer: 1,
      explanation: 'The `=` makes an alias (same type). Without it you get a type definition: a new type sharing only the underlying representation.',
    },
    {
      kind: 'predict',
      prompt: 'What does this print?',
      code: `package main

import (
	"fmt"
	"time"
)

type Wait time.Duration
type Delay = time.Duration

func main() {
	d := 3 * time.Second
	fmt.Println(Delay(d))
	fmt.Println(Wait(d))
	fmt.Printf("%T\\n", Delay(d))
}
`,
      answer: `3s
3000000000
time.Duration`,
      explanation: '`Delay` is an alias — the same type as `time.Duration`, including its `String` method and its runtime type name. `Wait` is a defined type that kept the `int64` representation but not the methods.',
    },
    {
      kind: 'findbug',
      prompt: 'This does not compile. Click the offending line.',
      code: `package main

import "fmt"

type Meters float64
type Seconds float64

func main() {
	var d Meters = 100
	var t Seconds = 9.58
	speed := d / t
	fmt.Println(speed)
}
`,
      bugLines: [11],
      explanation: '`invalid operation: d / t (mismatched types Meters and Seconds)`. Lines 9–10 are fine: untyped constants are assignable to defined types. To compute a speed, convert deliberately: `float64(d) / float64(t)`.',
    },
    {
      kind: 'mcq',
      prompt: 'What was the main motivation for adding type aliases in Go 1.9?',
      options: [
        'Shorter names for long types',
        'Gradual code repair: moving a type between packages without breaking every user at once',
        'Adding methods to types from other packages',
        'Making generics possible',
      ],
      answer: 1,
      explanation: 'Aliases let old and new names refer to the same type during a large-scale refactor. They intentionally can\'t add methods to other packages\' types.',
    },
  ],
  exercises: [
    {
      id: 'l1-types-aliases-ex1',
      title: 'Units with defined types',
      kind: 'complete',
      difficulty: 'easy',
      prompt: `Two defined types are declared: \`Meters\` and \`Feet\`. Implement:

- \`func (m Meters) ToFeet() Feet\` — 1 meter is 3.28084 feet.
- \`func (f Feet) ToMeters() Meters\` — the inverse.

Callers should never need to mix the two types directly.`,
      starter: `package main

import "fmt"

type Meters float64
type Feet float64

// ToFeet converts meters to feet (1 m = 3.28084 ft).
func (m Meters) ToFeet() Feet {
	// TODO
	return 0
}

// ToMeters converts feet to meters.
func (f Feet) ToMeters() Meters {
	// TODO
	return 0
}

func main() {
	fmt.Printf("%.2f\\n", Meters(10).ToFeet())
	fmt.Printf("%.2f\\n", Feet(328.084).ToMeters())
}
`,
      solution: `package main

import "fmt"

type Meters float64
type Feet float64

const feetPerMeter = 3.28084

// ToFeet converts meters to feet (1 m = 3.28084 ft).
func (m Meters) ToFeet() Feet {
	return Feet(m * feetPerMeter)
}

// ToMeters converts feet to meters.
func (f Feet) ToMeters() Meters {
	return Meters(f / feetPerMeter)
}

func main() {
	fmt.Printf("%.2f\\n", Meters(10).ToFeet())
	fmt.Printf("%.2f\\n", Feet(328.084).ToMeters())
}
`,
      hints: [
        '`m * 3.28084` has type `Meters` (the constant adapts). You need to return a `Feet`.',
        'Convert the result: `Feet(m * 3.28084)`.',
        'For the inverse, divide and convert to `Meters`. A named constant avoids repeating the magic number.',
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"math"
	"testing"
)

func TestConversions(t *testing.T) {
	if got := Meters(10).ToFeet(); math.Abs(float64(got)-32.8084) > 1e-9 {
		t.Errorf("Meters(10).ToFeet() = %v; want 32.8084", got)
	}
	if got := Feet(328.084).ToMeters(); math.Abs(float64(got)-100) > 1e-9 {
		t.Errorf("Feet(328.084).ToMeters() = %v; want 100", got)
	}
	if got := Meters(1.5).ToFeet().ToMeters(); math.Abs(float64(got)-1.5) > 1e-9 {
		t.Errorf("round trip = %v; want 1.5", got)
	}
}
`,
      },
    },
    {
      id: 'l1-types-aliases-ex2',
      title: 'Give ID a String method',
      kind: 'debug',
      difficulty: 'easy',
      prompt: 'This program should print `user-42`, but it doesn\'t compile. Fix the type declaration (and only that) so `ID` can have its own `String` method.',
      starter: `package main

import "fmt"

type ID = int

func (id ID) String() string {
	return fmt.Sprintf("user-%d", int(id))
}

func main() {
	var id ID = 42
	fmt.Println(id)
}
`,
      solution: `package main

import "fmt"

type ID int

func (id ID) String() string {
	return fmt.Sprintf("user-%d", int(id))
}

func main() {
	var id ID = 42
	fmt.Println(id)
}
`,
      hints: [
        'Read the compiler error: `cannot define new methods on non-local type ID`. Which type is `ID` really?',
        'With `=`, `ID` is just another name for `int`, and you can\'t add methods to `int`.',
        'Remove the `=` to make `ID` a new defined type.',
      ],
      check: { type: 'output', expected: 'user-42' },
    },
  ],
  summary: [
    '`type T U` defines a new, distinct type with U\'s underlying type — and none of U\'s methods.',
    '`type A = B` is an alias: the same type under another name, same methods, same runtime type.',
    'Converting between types with the same underlying type is explicit and free at runtime.',
    'Methods can only be declared on defined types in your own package.',
    'Aliases (Go 1.9, generic since 1.24) are for refactoring and re-exporting; `byte` and `rune` are built-in aliases.',
  ],
  furtherReading: [
    { title: 'Go spec: Type declarations', url: 'https://go.dev/ref/spec#Type_declarations', kind: 'spec', note: 'Covers both alias declarations and type definitions.' },
    { title: 'What\'s in an (Alias) Name?', url: 'https://go.dev/blog/alias-names', kind: 'blog', note: 'Aliases and generic aliases (Go 1.24).' },
    { title: 'Codebase Refactoring (with help from Go)', url: 'https://go.dev/talks/2016/refactor.article', kind: 'blog', note: 'Russ Cox on why aliases were added.' },
    { title: 'Go spec: Assignability', url: 'https://go.dev/ref/spec#Assignability', kind: 'spec' },
  ],
  thinking: {
    model: '`type A B` makes a new kind of thing that happens to be built from B; `type A = B` just gives B a second name tag. Ask "should the compiler stop me mixing these?" If yes, define a type; if you only need a second name during a move, alias.',
    questions: [
      'Should the compiler refuse to mix this with values of the underlying type?',
      'Do I want to attach methods to this type?',
      'Am I in the middle of moving a type between packages?',
      'Which methods does this type actually have, given that defined types inherit none?',
    ],
    approach: [
      'Spot primitive values that carry meaning (IDs, units, money) and give them a defined type.',
      'Add methods such as `String` or validation to the defined type.',
      'Convert explicitly at the edges (parsing, database, JSON) and keep the defined type inside.',
      'Use an alias only for gradual refactors or re-exports, and remove it when the move is done.',
    ],
    rulesOfThumb: [
      'Different units or IDs that must never be swapped deserve different defined types.',
      'A conversion between types with the same underlying type is free at run time; the safety costs nothing.',
      'Aliases are a refactoring tool, not a way to add behaviour.',
    ],
    misconceptions: [
      {
        myth: '`type MyTime time.Time` keeps all of time.Time\'s methods.',
        reality: 'A defined type gets the underlying structure but none of the methods; embed the type in a struct if you want them.',
      },
    ],
    models: ['invariants-first', 'boundaries-and-contracts'],
  },
}
