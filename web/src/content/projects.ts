import type { Project } from '../types/content.ts'

/**
 * Projects. Each project guides the learner through milestones with checklists
 * and hints; it never hands out the full source. `requiredConcepts` are real
 * module/lesson ids from the level files.
 */
export const projects: Project[] = [
  // ======================================================================
  // LEVEL 1 — beginner
  // ======================================================================
  {
    id: 'p-cli-calculator',
    title: 'CLI calculator',
    tier: 'beginner',
    levelId: 'l1',
    summary: 'A terminal calculator that reads expressions like `3 * 4.5`, validates input and reports errors as values.',
    description: `Build a small interactive calculator that runs in your terminal. It reads a line such as \`12 / 4\`, parses the two operands and the operator, computes the result and prints it, looping until the user types \`quit\`.

The interesting part is not the arithmetic: it is handling bad input the Go way. Every parse step returns \`(value, error)\`, division by zero is an error rather than a crash, and \`main\` stays short because each job lives in its own function.`,
    learn: [
      'Reading user input line by line with bufio.Scanner',
      'Converting text to numbers with strconv.ParseFloat and checking the error',
      'Using switch on a string operator',
      'Returning (result, error) from your own functions',
      'Structuring a program as small functions called from main',
    ],
    requiredConcepts: ['l1-m3-first-program', 'l1-m4-variables', 'l1-m5-types', 'l1-m6-operators', 'l1-m7-control-flow', 'l1-m8-functions', 'l1-types-bool-conversion', 'l1-func-basics'],
    features: [
      'Prompt `> ` and read one expression per line',
      'Supports +, -, *, / and % (remainder on whole numbers only)',
      'Clear error messages for unknown operators, malformed numbers and division by zero',
      'Remembers the last result: `ans` can be used as an operand',
      '`quit` or end of input (Ctrl+D) exits cleanly',
    ],
    architecture: `One package, one file to start. \`main\` owns the read–eval–print loop and nothing else:

- \`parse(line string) (a float64, op string, b float64, err error)\` splits the line on spaces and converts both operands.
- \`calculate(a float64, op string, b float64) (float64, error)\` is a pure function with a \`switch op\`.
- \`main\` loops: read line → parse → calculate → print result or error.

Keeping \`calculate\` pure (no printing, no input) is what makes it testable later.`,
    folderStructure: `calculator/
├── go.mod
└── main.go`,
    milestones: [
      {
        id: 'p-cli-calculator-m1',
        title: 'Module and hello loop',
        description: 'Create the module and a loop that echoes each line you type.',
        tasks: [
          'Run `go mod init example.com/calculator`',
          'Create a bufio.Scanner over os.Stdin',
          'Print a `> ` prompt and echo each line back',
          'Exit the loop when Scan returns false (Ctrl+D)',
        ],
        hint: '`for scanner.Scan() { line := scanner.Text() ... }` is the whole loop. Print the prompt once before the loop and again at the end of each iteration.',
      },
      {
        id: 'p-cli-calculator-m2',
        title: 'Pure calculate function',
        description: 'Write `calculate` with a switch over the operator, returning an error for unknown operators and division by zero.',
        tasks: [
          'Write `calculate(a float64, op string, b float64) (float64, error)`',
          'Handle + - * / with a switch',
          'Return `errors.New` or `fmt.Errorf` for an unknown operator',
          'Return an error when dividing by zero instead of producing +Inf',
        ],
        hint: 'Floating-point division by zero does not panic in Go; it yields ±Inf or NaN. That is why you must check `b == 0` yourself.',
      },
      {
        id: 'p-cli-calculator-m3',
        title: 'Parsing input',
        description: 'Turn the text line into two numbers and an operator.',
        tasks: [
          'Split the line with strings.Fields and require exactly three parts',
          'Convert operands with strconv.ParseFloat(s, 64)',
          'Wrap parse errors with context: `fmt.Errorf("bad number %q: %w", s, err)`',
          'Print errors and keep the loop running',
        ],
        hint: 'strings.Fields returns a slice (Level 2 covers slices in depth); for now just check `len(parts) != 3` and index parts[0], parts[1], parts[2].',
      },
      {
        id: 'p-cli-calculator-m4',
        title: 'Remainder, ans and quit',
        description: 'Round out the features.',
        tasks: [
          'Support `%` only when both operands are whole numbers (compare with a conversion to int64 and back)',
          'Keep the last result in a variable and accept `ans` as an operand',
          'Handle `quit` and `exit` (case-insensitive with strings.EqualFold)',
          'Format results with %g so 3.0 prints as 3',
        ],
        hint: 'A float f is whole when `float64(int64(f)) == f` (for values in int64 range). Check this before using `%` on the converted integers.',
      },
      {
        id: 'p-cli-calculator-m5',
        title: 'Tidy and verify',
        description: 'Make the code idiomatic and check it with the toolchain.',
        tasks: [
          'Run `gofmt -l .` and `go vet ./...` until both are silent',
          'Keep main under ~25 lines by moving logic into functions',
          'Try 10 tricky inputs (empty line, `1 / 0`, `x + 1`, `2 ^ 3`) and confirm the messages',
        ],
        hint: 'Write the tricky inputs down first with the message you expect for each, then run them one by one. If `main` keeps growing, look for a block you can name, such as "read a line" or "evaluate", and make it a function that returns `(result, error)`.',
      },
    ],
    testing: [
      'Write a table of (a, op, b, want, wantErr) cases and check calculate in a loop inside main or, once you reach Level 3, in calculator_test.go',
      'Feed input from a file: `go run . < inputs.txt` to replay a session',
      'Check that division by zero and unknown operators return errors, not panics',
    ],
    stretchGoals: [
      'Support expressions with more than one operator using precedence (* / before + -)',
      'Add sqrt and pow via the math package',
      'Add a `-p` flag (flag package) for result precision',
    ],
    evaluation: [
      'No input crashes the program',
      'calculate has no I/O and returns (float64, error)',
      'Every error message names the bad input',
      'gofmt and go vet are clean',
    ],
    estimatedHours: 3,
  },
  {
    id: 'p-number-guessing',
    title: 'Number guessing game',
    tier: 'beginner',
    levelId: 'l1',
    summary: 'The computer picks a secret number; you guess with higher/lower hints, a limited number of attempts and a difficulty setting.',
    description: `A classic first game that exercises loops, conditionals, input handling and randomness. The program picks a number in a range, then repeatedly asks for a guess and answers *too high*, *too low* or *correct*, counting attempts.

You will use \`math/rand/v2\` (automatically seeded since its introduction, so no manual seeding), learn why invalid input must not cost the player a turn, and structure the game so the core logic is a pure function.`,
    learn: [
      'Random numbers with math/rand/v2 (IntN)',
      'Loop control with for, break and continue',
      'Validating integer input with strconv.Atoi',
      'Using constants and iota for difficulty levels',
      'Separating pure game logic from input/output',
    ],
    requiredConcepts: ['l1-m4-variables', 'l1-vars-constants', 'l1-m5-types', 'l1-m7-control-flow', 'l1-flow-for', 'l1-flow-switch', 'l1-m8-functions'],
    features: [
      'Difficulty menu: easy (1–50, 10 tries), normal (1–100, 7 tries), hard (1–1000, 10 tries)',
      'Higher / lower feedback after each guess',
      'Non-numeric or out-of-range input is rejected without using up an attempt',
      'Shows attempts used and offers to play again',
      'Tracks the best score for the session',
    ],
    architecture: `- \`type Difficulty int\` with iota constants, plus a function \`settings(d Difficulty) (max, tries int)\` that uses a switch.
- \`judge(secret, guess int) int\` returns -1, 0 or 1 (too low, correct, too high). Pure, easy to test.
- \`readInt(sc *bufio.Scanner, lo, hi int) (int, error)\` handles input validation.
- \`playRound\` ties them together; \`main\` handles the play-again loop and best score.`,
    folderStructure: `guess/
├── go.mod
└── main.go`,
    milestones: [
      {
        id: 'p-number-guessing-m1',
        title: 'Secret and a single guess',
        description: 'Pick a secret number and compare one guess.',
        tasks: [
          'Import math/rand/v2 and pick `rand.IntN(100) + 1`',
          'Read one line and convert it with strconv.Atoi',
          'Print too low / too high / correct',
        ],
        hint: 'rand.IntN(n) returns a value in [0, n). Add 1 to get 1..n.',
      },
      {
        id: 'p-number-guessing-m2',
        title: 'The game loop',
        description: 'Loop until the player wins or runs out of attempts.',
        tasks: [
          'Write `judge(secret, guess int) int`',
          'Use a for loop with an attempt counter and break on a win',
          'Print the secret when the player loses',
        ],
        hint: 'A three-clause for loop over attempts plus an early `break` on success reads more clearly than a flag variable.',
      },
      {
        id: 'p-number-guessing-m3',
        title: 'Robust input',
        description: 'Invalid input must not consume a turn.',
        tasks: [
          'Write `readInt` that returns an error for non-numbers and out-of-range values',
          'On error, print the reason and `continue` without incrementing the counter',
          'Handle end of input (Ctrl+D) by exiting gracefully',
        ],
        hint: 'Increment the attempt counter only after a valid guess; structure the loop so the increment happens after validation.',
      },
      {
        id: 'p-number-guessing-m4',
        title: 'Difficulty levels with iota',
        description: 'Add a difficulty menu.',
        tasks: [
          'Declare `type Difficulty int` and Easy/Normal/Hard with iota',
          'Write `settings(d Difficulty) (max, tries int)` using switch',
          'Ask for difficulty before each round',
        ],
        hint: '`settings` is a natural fit for an expression `switch` on `d` that returns two values from each case. Give the `default` case sensible values so an unexpected `Difficulty` cannot leave `max` at 0. Remember that `rand.IntN(0)` panics.',
      },
      {
        id: 'p-number-guessing-m5',
        title: 'Play again and best score',
        description: 'Wrap rounds in an outer loop.',
        tasks: [
          'Ask "play again? (y/n)" after each round',
          'Track the fewest attempts for a win across rounds',
          'Use a labeled break or a function return to leave the outer loop cleanly',
        ],
        hint: 'Put one round in `playRound(...) (won bool, attempts int)`. Then the outer loop only decides whether to continue. That is easier to read than a labeled `break`, but try both. Start `best` at 0, meaning "no win yet", and update it only on a win.',
      },
    ],
    testing: [
      'Exercise judge with fixed values (secret 50: guesses 1, 50, 100)',
      'Temporarily replace the random secret with a constant and replay a scripted session via `go run . < session.txt`',
      'Check that `abc`, empty lines and 0/101 never cost an attempt',
    ],
    stretchGoals: [
      'Binary-search "computer guesses your number" mode',
      'Warmer/colder feedback based on distance from the previous guess',
      'A `-seed` flag using rand.New(rand.NewPCG(seed, seed)) for reproducible games',
    ],
    evaluation: [
      'Game logic (judge, settings) contains no I/O',
      'Invalid input is handled without crashing or penalizing the player',
      'Constants are named, not magic numbers',
      'gofmt and go vet are clean',
    ],
    estimatedHours: 3,
  },
  {
    id: 'p-temperature-converter',
    title: 'Temperature converter',
    tier: 'beginner',
    levelId: 'l1',
    summary: 'Convert between Celsius, Fahrenheit and Kelvin using defined types so the compiler stops you mixing units.',
    description: `A converter that accepts input like \`100C\`, \`-40F\` or \`273.15K\` and prints the value in all three scales. It looks trivial, but it is the ideal place to meet one of Go's most useful habits: **defined types** such as \`type Celsius float64\`. With distinct types, adding a Fahrenheit to a Celsius is a compile error, and conversions become explicit functions.

You will also handle physically impossible input (below absolute zero) as an error and format floating-point output carefully.`,
    learn: [
      'Defined types (type Celsius float64) and explicit conversion',
      'Writing small conversion functions',
      'Parsing a number with a unit suffix',
      'Floating-point formatting with Printf verbs (%.2f, %g)',
      'Validating domain rules (absolute zero) and returning errors',
    ],
    requiredConcepts: ['l1-m5-types', 'l1-types-aliases', 'l1-types-numbers', 'l1-m4-variables', 'l1-first-fmt', 'l1-m8-functions', 'l1-m7-control-flow'],
    features: [
      'Accepts values with C, F or K suffix (case-insensitive)',
      'Prints the equivalent in the other two scales with 2 decimals',
      'Rejects temperatures below absolute zero',
      'Table mode: print a conversion table for a range and step',
      'Interactive loop and one-shot mode via command-line argument',
    ],
    architecture: `- Types: \`Celsius\`, \`Fahrenheit\`, \`Kelvin\` (all float64 underneath).
- Conversions: \`CToF\`, \`FToC\`, \`CToK\`, \`KToC\`; F↔K goes through Celsius so each formula exists once.
- \`parseTemp(s string) (Celsius, error)\` normalizes any input to Celsius.
- Printing lives in main; conversions stay pure.`,
    folderStructure: `tempconv/
├── go.mod
└── main.go`,
    milestones: [
      {
        id: 'p-temperature-converter-m1',
        title: 'Types and conversions',
        description: 'Declare the three types and the four conversion functions.',
        tasks: [
          'Declare `type Celsius float64` and friends',
          'Write CToF, FToC, CToK, KToC',
          'Try `var c Celsius = 10; var f Fahrenheit = 50; _ = c + f` and read the compile error',
        ],
        hint: 'The formulas: F = C×9/5 + 32, K = C + 273.15. Return the target type: `return Fahrenheit(c*9/5 + 32)`.',
      },
      {
        id: 'p-temperature-converter-m2',
        title: 'Parsing input with a unit',
        description: 'Turn `-40F` into a Celsius value.',
        tasks: [
          'Trim spaces, take the last byte as the unit and the rest as the number',
          'Use strconv.ParseFloat for the number',
          'Switch on the unit (strings.ToUpper first) and convert to Celsius',
          'Return a descriptive error for an unknown unit',
        ],
        hint: 'Unit letters are ASCII, so `s[len(s)-1]` and `s[:len(s)-1]` are safe here. Check `len(s) < 2` first.',
      },
      {
        id: 'p-temperature-converter-m3',
        title: 'Validation and output',
        description: 'Reject impossible values and print all scales.',
        tasks: [
          'Declare `const AbsoluteZeroC Celsius = -273.15` and reject lower values',
          'Print with `%.2f°C  %.2f°F  %.2fK`',
          'Add a String() method? Not yet — keep formatting in a print function (methods come in Level 2)',
        ],
        hint: 'Compare against the absolute-zero constant before converting, and return an error rather than printing from inside the conversion function. Kelvin is Celsius + 273.15. Check `-40` (°C == °F) as a sanity test.',
      },
      {
        id: 'p-temperature-converter-m4',
        title: 'Modes: one-shot, interactive, table',
        description: 'Choose behaviour from command-line arguments.',
        tasks: [
          'If os.Args has a value, convert it once and exit',
          'Otherwise run an interactive loop',
          '`table FROM TO STEP` prints a Celsius→Fahrenheit table with a for loop',
          'Exit with status 1 (os.Exit(1)) on a one-shot error',
        ],
        hint: 'Loop with a float counter carefully: accumulate `start + float64(i)*step` from an integer i rather than adding step repeatedly, which drifts.',
      },
    ],
    testing: [
      'Check known points: 0°C = 32°F, 100°C = 212°F, -40°C = -40°F, 0K = -273.15°C',
      'Round-trip: FToC(CToF(x)) ≈ x within 1e-9',
      'Below-absolute-zero and malformed inputs produce errors',
    ],
    stretchGoals: [
      'Add Rankine',
      'Use the flag package for `-from`, `-to` and `-precision`',
      'Accept `°C` with the degree sign (multi-byte UTF-8: use strings.TrimSuffix instead of byte indexing)',
    ],
    evaluation: [
      'Units are distinct defined types; no bare float64 crosses function boundaries',
      'Each formula appears exactly once',
      'Errors are returned, not printed deep inside helpers',
      'Output formatting is consistent',
    ],
    estimatedHours: 2,
  },
  {
    id: 'p-cli-quiz',
    title: 'CLI quiz app',
    tier: 'beginner',
    levelId: 'l1',
    summary: 'A timed-free terminal quiz with scoring, case-insensitive answers and a results summary, built from functions and switches.',
    description: `A quiz game that asks a fixed set of Go trivia questions, checks answers, keeps score and prints a summary. Because Level 1 has not covered slices or structs yet, questions come from a function \`question(n int) (prompt, answer string, ok bool)\` backed by a switch; you will refactor to a slice of structs in Level 2 and feel why those types exist.

The project practices closures (a scorer that remembers state), defer (printing the summary even on early quit) and normalizing user input.`,
    learn: [
      'Driving a program from a function that acts as a data source',
      'Closures that capture and update state',
      'defer for end-of-program reporting',
      'String normalization with strings.TrimSpace and strings.ToLower',
      'Integer vs float arithmetic when computing percentages',
    ],
    requiredConcepts: ['l1-m3-first-program', 'l1-m5-types', 'l1-m7-control-flow', 'l1-flow-defer', 'l1-m8-functions', 'l1-func-values-closures', 'l1-func-basics'],
    features: [
      'At least 10 questions with one accepted answer each (some with alternatives, e.g. "goroutine" or "goroutines")',
      'Case- and whitespace-insensitive answer checking',
      '`skip` skips a question; `quit` ends early',
      'Running score shown after each answer',
      'Final summary with correct/skipped/wrong counts and percentage',
    ],
    architecture: `- \`question(n int) (prompt, answer string, ok bool)\`: a switch over n; ok is false past the last question.
- \`normalize(s string) string\` and \`isCorrect(got, want string) bool\` (alternatives separated by \`|\` in want).
- \`newScorer() (record func(result int), summary func() string)\`: two closures sharing counters.
- \`main\`: defers printing the summary, then loops n = 1, 2, … until ok is false or the user quits.`,
    folderStructure: `quiz/
├── go.mod
└── main.go`,
    milestones: [
      {
        id: 'p-cli-quiz-m1',
        title: 'Questions as a function',
        description: 'Create the question source and print every question.',
        tasks: [
          'Write `question(n int) (string, string, bool)` with a switch',
          'Loop from 1 until ok is false and print each prompt',
        ],
        hint: 'An infinite `for n := 1; ; n++` with `if !ok { break }` is a natural fit.',
      },
      {
        id: 'p-cli-quiz-m2',
        title: 'Reading and checking answers',
        description: 'Ask, read and compare.',
        tasks: [
          'Read answers with bufio.Scanner',
          'Write normalize using strings.TrimSpace and strings.ToLower',
          'Support alternatives: split want on "|" and accept any',
        ],
        hint: 'strings.Split returns a slice you can range over; that is enough slice knowledge for now.',
      },
      {
        id: 'p-cli-quiz-m3',
        title: 'Scoring with closures',
        description: 'Keep score without global variables.',
        tasks: [
          'Write newScorer returning two closures over shared counters',
          'Use constants for result kinds (Correct, Wrong, Skipped) with iota',
          'Print the running score after each question',
        ],
        hint: '`func newScorer() (record func(Result), report func() string)` with the counters declared inside `newScorer`: both closures capture the same variables. Each call to `newScorer` gives an independent score.',
      },
      {
        id: 'p-cli-quiz-m4',
        title: 'Skip, quit and the deferred summary',
        description: 'Handle commands and always show results.',
        tasks: [
          'Handle `skip` and `quit` before checking the answer',
          'Defer the summary print at the top of main',
          'Compute the percentage with float64 conversion and print with %.0f%%',
        ],
        hint: 'A deferred call runs when main returns normally. It does NOT run if you call os.Exit, so return from main instead of exiting.',
      },
    ],
    testing: [
      'Check isCorrect with mixed case, extra spaces and alternatives',
      'Replay a scripted session from a file with input redirection and compare the summary',
      'Verify the summary prints after `quit` and after Ctrl+D',
    ],
    stretchGoals: [
      'Shuffle question order with math/rand/v2 (rand.Perm)',
      'Add a per-question time limit (revisit after Level 4 with select and time.After)',
      'After Level 2: load questions from a JSON file into a slice of structs',
    ],
    evaluation: [
      'No global mutable state; the scorer closure owns its counters',
      'Answer checking is a pure function',
      'Summary always prints, including early quit',
      'Percentages are computed without integer-division bugs',
    ],
    estimatedHours: 3,
  },

  // ======================================================================
  // LEVEL 2 — beginner
  // ======================================================================
  {
    id: 'p-expense-tracker',
    title: 'Expense tracker',
    tier: 'beginner',
    levelId: 'l2',
    summary: 'A CLI to record, list, filter and summarize expenses, persisted to a JSON file.',
    description: `Track your spending from the terminal: \`expense add -amount 12.50 -category food -note lunch\`, \`expense list -month 2026-12\`, \`expense summary\`. Data lives in a JSON file in your home directory.

This is the first project where you model a domain with **structs**, keep collections in **slices** and aggregate with **maps**. You will also hit a classic money bug: floating-point amounts. Storing cents as an integer type fixes it, and a \`String()\` method makes it print nicely.`,
    learn: [
      'Modeling records with structs and JSON struct tags',
      'Appending to, filtering and sorting slices (slices.SortFunc)',
      'Aggregating with maps (totals per category)',
      'Defined types with methods (type Cents int64 with String())',
      'Reading and writing JSON files with encoding/json and os',
      'Subcommands with flag.NewFlagSet',
    ],
    requiredConcepts: ['l2-m02-slices', 'l2-m05-append-copy', 'l2-m06-maps', 'l2-m07-structs', 'l2-m09-struct-tags', 'l2-m11-pointer-receivers', 'l2-m13-methods', 'l2-m23-error-handling', 'l1-m8-functions'],
    features: [
      '`add` with amount, category, note and optional date (default today)',
      '`list` with filters: -category, -month (YYYY-MM)',
      '`summary`: total per category, sorted by amount descending',
      '`delete -id N`',
      'Amounts stored as integer cents; printed as 12.50',
      'Data file at ~/.expenses.json (overridable with -file)',
    ],
    architecture: `Two packages keep concerns apart:

- \`expense\` (domain): \`type Cents int64\` with \`String()\` and \`ParseCents(string) (Cents, error)\`; \`type Expense struct { ID int; Amount Cents; Category, Note string; Date time.Time }\` with json tags; \`type Ledger struct { Expenses []Expense; NextID int }\` with methods \`Add\`, \`Delete\`, \`Filter\`, \`TotalsByCategory\`.
- \`main\`: subcommand parsing, loading/saving the file, printing.

Load → mutate in memory → save. Save writes to a temp file and renames it so a crash never leaves a half-written file.`,
    folderStructure: `expense-tracker/
├── go.mod
├── main.go            # subcommands, flags, printing
└── expense/
    ├── cents.go       # Cents type, parsing, String()
    ├── ledger.go      # Expense, Ledger and its methods
    └── store.go       # Load/Save JSON`,
    milestones: [
      {
        id: 'p-expense-tracker-m1',
        title: 'Domain types',
        description: 'Model money and an expense.',
        tasks: [
          'Declare `type Cents int64` and a `String()` method printing 1250 as "12.50"',
          'Write `ParseCents("12.5")` that accepts up to two decimals and rejects anything else',
          'Declare the Expense struct with json tags (`json:"amount_cents"` etc.)',
        ],
        hint: 'Parse the integer and fractional parts separately with strings.Cut on "." rather than going through float64; that is exactly the rounding bug you are avoiding.',
      },
      {
        id: 'p-expense-tracker-m2',
        title: 'The ledger',
        description: 'Collection behaviour as methods.',
        tasks: [
          'Ledger.Add assigns the next ID and appends (pointer receiver — why?)',
          'Ledger.Delete removes by ID and reports an error if not found',
          'Ledger.Filter returns a new slice; it must not modify the ledger',
          'Ledger.TotalsByCategory returns map[string]Cents',
        ],
        hint: 'slices.DeleteFunc or slices.IndexFunc + slices.Delete make deletion short. Remember Filter should allocate its own result slice to avoid aliasing the ledger’s backing array.',
      },
      {
        id: 'p-expense-tracker-m3',
        title: 'Persistence',
        description: 'Load and save the ledger as JSON.',
        tasks: [
          'Load returns an empty ledger (not an error) when the file does not exist: check errors.Is(err, fs.ErrNotExist)',
          'Save with json.MarshalIndent, write to a temp file in the same directory, then os.Rename',
          'Wrap errors with the file path for context',
        ],
        hint: 'os.CreateTemp(dir, "expenses-*.json") gives you a temp file on the same filesystem, which keeps os.Rename atomic on POSIX systems.',
      },
      {
        id: 'p-expense-tracker-m4',
        title: 'Subcommands',
        description: 'Wire the CLI.',
        tasks: [
          'Switch on os.Args[1] and give each subcommand its own flag.NewFlagSet',
          'Implement add, list, delete',
          'Print lists aligned with text/tabwriter',
          'Print usage and exit 2 for unknown subcommands',
        ],
        hint: 'Create one `flag.NewFlagSet(name, flag.ExitOnError)` per subcommand and call `fs.Parse(os.Args[2:])`. For tabwriter, write tab-separated cells and remember to call `Flush()`. Print usage to `os.Stderr`.',
      },
      {
        id: 'p-expense-tracker-m5',
        title: 'Summary and sorting',
        description: 'Aggregate and present.',
        tasks: [
          'Turn the totals map into a slice of (category, total) pairs',
          'Sort descending by total with slices.SortFunc and cmp.Compare',
          'Print a grand total and each category’s share as a percentage',
        ],
        hint: 'Map iteration order is random by design; you must sort a slice to get stable output.',
      },
    ],
    testing: [
      'ParseCents: "12", "12.5", "12.50", "0.01" valid; "12.505", "abc", "-" invalid',
      'Cents.String for 0, 5, 100, 123456',
      'Save then Load into a fresh Ledger and compare (round trip) using a temp dir',
      'Filter does not change the ledger’s length or order',
    ],
    stretchGoals: [
      'CSV export (encoding/csv)',
      'Monthly budgets per category with warnings when exceeded',
      'Recurring expenses',
    ],
    evaluation: [
      'No float64 anywhere in money handling',
      'Domain package has no fmt.Print calls or os.Args access',
      'Deterministic, sorted output',
      'Writes are atomic (temp file + rename)',
      'Errors carry context and are checked everywhere',
    ],
    estimatedHours: 6,
  },
  {
    id: 'p-contact-manager',
    title: 'Contact manager',
    tier: 'beginner',
    levelId: 'l2',
    summary: 'An address book with nested structs, validation via custom errors, fast lookup with maps and search across fields.',
    description: `Manage contacts from the terminal: add, edit, remove, search and list. Each contact has nested data (an address, several phone numbers with labels), which pushes you to design struct composition and decide where pointers make sense.

Validation is the second theme: an invalid email or a duplicate name returns a **custom error type** that the CLI inspects with \`errors.As\` to print a precise message, while \`errors.Is\` detects sentinel errors like \`ErrNotFound\`.`,
    learn: [
      'Nested structs and slices of structs',
      'Maps as indexes (lower-cased name → ID)',
      'Custom error types, sentinel errors, errors.Is and errors.As',
      'Value vs pointer semantics when editing records',
      'Interfaces for storage (a Store interface with a JSON-file implementation)',
    ],
    requiredConcepts: ['l2-m07-structs', 'l2-m08-nested-structs', 'l2-m06-maps', 'l2-m10-pointers', 'l2-m12-value-pointer-semantics', 'l2-m17-interfaces', 'l2-m24-custom-errors', 'l2-m25-errors-is-as'],
    features: [
      'Contact: name, email, phones (label + number), address (street, city, country), tags',
      'add / edit / remove / show / list / search',
      'Search is case-insensitive across name, email, city and tags',
      'Validation: required name, plausible email, unique name',
      'JSON file persistence behind a Store interface',
    ],
    architecture: `- \`contact\` package: \`Contact\`, \`Address\`, \`Phone\` structs; \`Validate() error\`; \`ValidationError{Field, Problem string}\`; \`var ErrNotFound = errors.New(...)\`, \`ErrDuplicate\`.
- \`Book\`: holds \`map[int]*Contact\` plus a \`byName map[string]int\` index; methods Add, Update, Remove, Get, Search, All (sorted).
- \`Store\` interface: \`Load() (*Book, error)\`, \`Save(*Book) error\`; \`JSONStore\` implements it.
- \`main\`: CLI only. It never reaches into the maps directly.`,
    folderStructure: `contacts/
├── go.mod
├── main.go
└── contact/
    ├── contact.go     # types + Validate
    ├── errors.go      # ValidationError, ErrNotFound, ErrDuplicate
    ├── book.go        # Book and its index
    └── store.go       # Store interface, JSONStore`,
    milestones: [
      {
        id: 'p-contact-manager-m1',
        title: 'Types and validation',
        description: 'Design the nested data model.',
        tasks: [
          'Declare Contact with an embedded-by-value Address and a []Phone',
          'Write Validate returning a *ValidationError for the first problem found',
          'Make ValidationError implement error with a pointer or value receiver — pick one and be consistent',
        ],
        hint: 'A cheap email check (contains exactly one "@" with text on both sides, via strings.Cut) is fine; perfect email validation is not the goal.',
      },
      {
        id: 'p-contact-manager-m2',
        title: 'Book with a map index',
        description: 'Fast lookups by ID and name.',
        tasks: [
          'Store contacts in map[int]*Contact and maintain byName on every add/update/remove',
          'Return ErrDuplicate (wrapped with the name) when adding an existing name',
          'Return ErrNotFound for missing IDs',
          'All() returns contacts sorted by name',
        ],
        hint: 'Keeping two maps consistent is the hard part: update byName whenever a name changes in Update, deleting the old key first.',
      },
      {
        id: 'p-contact-manager-m3',
        title: 'Search',
        description: 'Case-insensitive search across fields.',
        tasks: [
          'Write `func (c Contact) Matches(q string) bool`',
          'Search returns matches sorted by name',
          'Decide: should Search return copies or pointers? Document why',
        ],
        hint: 'Normalize case once (`strings.ToLower`) on both sides of the comparison. Use `slices.SortFunc` with `strings.Compare` on names. Returning copies keeps callers from mutating the store behind its back, which is the safer default here.',
      },
      {
        id: 'p-contact-manager-m4',
        title: 'Storage interface',
        description: 'Hide persistence behind an interface.',
        tasks: [
          'Define Store with Load and Save',
          'Implement JSONStore (serialize contacts as a JSON array; rebuild indexes on load)',
          'Implement an in-memory MemStore for tests',
          'Add a compile-time check: `var _ Store = (*JSONStore)(nil)`',
        ],
        hint: 'Maps with int keys marshal to JSON objects with string keys. Serializing a sorted slice instead keeps the file readable and diff-friendly.',
      },
      {
        id: 'p-contact-manager-m5',
        title: 'CLI and error presentation',
        description: 'Turn errors into helpful messages.',
        tasks: [
          'Wire subcommands with flag sets; phones via a repeatable flag (implement flag.Value)',
          'Use errors.As to print "invalid <field>: <problem>"',
          'Use errors.Is to print "no such contact" for ErrNotFound',
          'Exit non-zero on any error',
        ],
        hint: 'A repeatable flag is any type with `String() string` and `Set(string) error`; `Set` appends to a slice. Check `errors.Is(err, ErrNotFound)` first, then `errors.As` into your validation error type, then fall back to a generic message.',
      },
    ],
    testing: [
      'Validate: table of contacts with each kind of problem',
      'Book: add duplicate returns an error satisfying errors.Is(err, ErrDuplicate)',
      'Update renaming a contact keeps byName consistent',
      'JSONStore round trip in t.TempDir()',
    ],
    stretchGoals: [
      'Import/export vCard',
      'Fuzzy search (edit distance)',
      'Birthday reminders for the next 30 days',
    ],
    evaluation: [
      'Errors are inspected with errors.Is/As, never by comparing strings',
      'Indexes stay consistent after every mutation',
      'Store is an interface with at least two implementations',
      'Package boundaries: main does not touch internal maps',
    ],
    estimatedHours: 7,
  },
  {
    id: 'p-json-db',
    title: 'File-based JSON database',
    tier: 'beginner',
    levelId: 'l2',
    summary: 'A tiny document store: collections of JSON documents on disk with insert, get, update, delete and simple queries.',
    description: `Build a small embedded database library plus a CLI to poke at it. Each collection is a directory; each document is a JSON file named by its ID. The library exposes \`db.Collection("users").Insert(doc)\`, \`Get\`, \`Update\`, \`Delete\` and \`Find(field, value)\`.

Because documents are schemaless, you will work with \`map[string]any\` and **type assertions / type switches** to inspect values, and you will learn why atomic writes and good error types matter for anything that stores data.`,
    learn: [
      'Designing a small library API with exported and unexported identifiers',
      'map[string]any, any, type assertions and type switches',
      'Files and directories with os (MkdirAll, ReadDir, ReadFile, WriteFile, Rename, Remove)',
      'Sentinel errors and wrapping with %w',
      'Generating IDs with crypto/rand',
    ],
    requiredConcepts: ['l2-m06-maps', 'l2-m14-packages', 'l2-m15-exported-identifiers', 'l2-m16-modules', 'l2-m19-empty-interface-any', 'l2-m20-type-assertions', 'l2-m21-type-switches', 'l2-m23-error-handling', 'l2-m25-errors-is-as'],
    features: [
      'Open(dir) creates the database directory',
      'Collections as subdirectories; documents as <id>.json',
      'Insert assigns a random ID and returns it',
      'Get / Update (merge fields) / Delete by ID',
      'Find(field, value) with equality on strings, numbers and bools',
      'CLI: `jsondb insert users \'{"name":"ada"}\'`, `jsondb find users name ada`',
    ],
    architecture: `- Package \`jsondb\`: \`DB\` (root dir) → \`Collection\` (name, dir). \`type Doc = map[string]any\`.
- Errors: \`ErrNotFound\`, \`ErrInvalidName\` (collection names restricted to [a-z0-9_-] to prevent path traversal).
- Writes: marshal → temp file → rename. Reads: ReadFile → Unmarshal into Doc.
- \`equal(a, b any) bool\` uses a type switch; remember encoding/json decodes all numbers into float64 by default.
- \`cmd/jsondb\`: thin CLI over the library.`,
    folderStructure: `jsondb/
├── go.mod
├── jsondb.go          # DB, Open, Collection
├── collection.go      # Insert/Get/Update/Delete/Find
├── errors.go
├── id.go              # random IDs
└── cmd/
    └── jsondb/
        └── main.go`,
    milestones: [
      {
        id: 'p-json-db-m1',
        title: 'Library skeleton',
        description: 'Open a database and get collections safely.',
        tasks: [
          'Open(dir) runs os.MkdirAll and returns *DB',
          'DB.Collection(name) validates the name and creates its directory',
          'Decide what is exported: only DB, Collection, Doc, Open and the errors',
        ],
        hint: 'Reject names containing anything outside a small allow-list instead of trying to detect "..": allow-lists are much harder to get wrong.',
      },
      {
        id: 'p-json-db-m2',
        title: 'Insert and Get',
        description: 'Write and read one document.',
        tasks: [
          'Generate IDs from crypto/rand bytes, hex-encoded (or crypto/rand.Text)',
          'Insert stores the ID inside the doc under "_id" and writes atomically',
          'Get returns ErrNotFound (wrapped) when the file does not exist',
        ],
        hint: 'Map errors from os: `if errors.Is(err, fs.ErrNotExist) { return nil, fmt.Errorf("%w: %s", ErrNotFound, id) }`.',
      },
      {
        id: 'p-json-db-m3',
        title: 'Update and Delete',
        description: 'Mutations with clear semantics.',
        tasks: [
          'Update(id, patch Doc) merges top-level keys; refuse to change "_id"',
          'Delete removes the file; deleting a missing doc returns ErrNotFound',
        ],
        hint: 'Load the stored document, copy the patch keys into it with a loop (or `maps.Copy`), then reject the patch up front if it contains "_id". To detect a missing document, check `errors.Is(err, fs.ErrNotExist)` from `os.Remove` and translate it into your own `ErrNotFound`.',
      },
      {
        id: 'p-json-db-m4',
        title: 'Find with type switches',
        description: 'Query by field equality.',
        tasks: [
          'List files with os.ReadDir and skip non-.json entries',
          'Write equal(a, b any) with a type switch over string, float64, bool and nil',
          'Return matches sorted by _id for deterministic output',
        ],
        hint: 'A JSON number like 42 decodes into float64(42), so a query value parsed from the CLI must be converted the same way before comparison.',
      },
      {
        id: 'p-json-db-m5',
        title: 'CLI',
        description: 'A thin command over the library.',
        tasks: [
          'Subcommands insert, get, update, delete, find',
          'Parse the JSON argument with json.Unmarshal into a Doc',
          'Pretty-print results with json.MarshalIndent',
        ],
        hint: 'Unmarshalling into `map[string]any` gives `float64` for numbers. That is fine here, but note it in the usage text. `json.MarshalIndent(v, "", "  ")` gives readable output. Keep the CLI thin: it should only parse arguments and call the store.',
      },
    ],
    testing: [
      'Every test opens a DB in t.TempDir()',
      'Insert then Get returns an equal Doc',
      'Find matches numbers, strings and bools; does not match "1" against 1',
      'Invalid collection names like "../x" are rejected with ErrInvalidName',
      'Get after Delete returns an error matching ErrNotFound',
    ],
    stretchGoals: [
      'Secondary index on a field kept in a separate JSON file',
      'Nested field queries ("address.city")',
      'Make Collection safe for concurrent use (revisit after Level 4 with sync.RWMutex)',
    ],
    evaluation: [
      'Small exported API with doc comments on every exported identifier',
      'No path traversal possible through collection names or IDs',
      'Correct handling of JSON number types',
      'Writes are atomic; errors wrap sentinels',
    ],
    estimatedHours: 8,
  },
  {
    id: 'p-task-manager',
    title: 'CLI task manager',
    tier: 'beginner',
    levelId: 'l2',
    summary: 'A todo CLI with priorities, due dates, status transitions and JSON persistence; the classic first “real” Go tool.',
    description: `\`task add "write report" -p high -due 2026-12-31\`, \`task list\`, \`task done 3\`. A task manager is small enough to finish and rich enough to need real design: a \`Status\` type with valid transitions, a \`Priority\` enum with a \`String()\` method, sorting by several keys and safe persistence.

You will use methods with pointer receivers to mutate tasks, implement \`fmt.Stringer\` and \`json.Marshaler\`/\`Unmarshaler\` for an enum, and organize the code into packages.`,
    learn: [
      'Enums with iota plus String() (fmt.Stringer)',
      'Pointer vs value receivers when mutating state',
      'Custom JSON encoding for enums (MarshalText / UnmarshalText)',
      'Multi-key sorting with slices.SortFunc and cmp.Compare',
      'Package layout and exported API',
    ],
    requiredConcepts: ['l2-m07-structs', 'l2-m11-pointer-receivers', 'l2-m13-methods', 'l2-m14-packages', 'l2-m17-interfaces', 'l2-m09-struct-tags', 'l2-m05-append-copy', 'l2-m24-custom-errors', 'l1-vars-constants'],
    features: [
      'add with title, priority (low/medium/high) and optional due date',
      'list (default: open tasks sorted by priority, then due date), -all, -status',
      'start, done, reopen with validated status transitions',
      'edit and delete',
      'Overdue tasks are highlighted in the list',
      'JSON storage at a configurable path',
    ],
    architecture: `- Package \`task\`: \`Priority\` and \`Status\` (iota enums with String, MarshalText, UnmarshalText); \`Task\` struct; \`List\` type with methods.
- Status transitions in one place: \`func (t *Task) Transition(to Status) error\` returning an \`*InvalidTransitionError\`.
- Package \`storage\`: load/save JSON atomically.
- \`main\`: flag sets per subcommand, tabwriter output.`,
    folderStructure: `task-manager/
├── go.mod
├── main.go
├── task/
│   ├── enums.go       # Priority, Status
│   ├── task.go        # Task, Transition
│   └── list.go        # List: Add, Find, Sort, Filter
└── storage/
    └── json.go`,
    milestones: [
      {
        id: 'p-task-manager-m1',
        title: 'Enums that print and parse',
        description: 'Priority and Status types.',
        tasks: [
          'Declare Priority with iota (Low, Medium, High) and Status (Todo, InProgress, Done)',
          'Implement String() for both',
          'Implement MarshalText/UnmarshalText so JSON stores "high", not 2',
          'Return an error for unknown text',
        ],
        hint: 'encoding/json uses encoding.TextMarshaler for values and map keys. Implement MarshalText on the value receiver and UnmarshalText on the pointer receiver.',
      },
      {
        id: 'p-task-manager-m2',
        title: 'Task and transitions',
        description: 'Encode the rules once.',
        tasks: [
          'Declare Task (ID, Title, Priority, Status, Due *time.Time or zero time, CreatedAt, DoneAt)',
          'Transition(to Status) error enforces Todo→InProgress→Done and Done→Todo (reopen)',
          'Set DoneAt when entering Done; clear it when reopening',
        ],
        hint: 'A small table `map[Status][]Status` of allowed next states keeps Transition short and easy to extend.',
      },
      {
        id: 'p-task-manager-m3',
        title: 'List operations',
        description: 'Add, find, filter, sort.',
        tasks: [
          'List.Add assigns IDs; Find(id) returns *Task so callers can mutate',
          'Default sort: priority desc, then due date asc (no due date last), then ID',
          'Filter by status without mutating the list',
        ],
        hint: 'Chain comparisons with cmp.Or: `cmp.Or(cmp.Compare(b.Priority, a.Priority), compareDue(a, b), cmp.Compare(a.ID, b.ID))`.',
      },
      {
        id: 'p-task-manager-m4',
        title: 'Persistence',
        description: 'JSON storage package.',
        tasks: [
          'Load returns an empty list when the file is missing',
          'Save atomically (temp file + rename)',
          'Path from -file flag, else $TASKS_FILE, else a file under os.UserHomeDir()',
        ],
        hint: 'Treat `errors.Is(err, fs.ErrNotExist)` from `os.ReadFile` as "no tasks yet". For atomic saves, write to `os.CreateTemp` in the same directory, close it, then `os.Rename` over the real file. Resolve the path with a small function that checks the flag, then `os.LookupEnv`, then `os.UserHomeDir`.',
      },
      {
        id: 'p-task-manager-m5',
        title: 'CLI and output',
        description: 'Wire every subcommand.',
        tasks: [
          'Subcommands add, list, start, done, reopen, edit, delete',
          'Parse -due with time.Parse("2006-01-02", s)',
          'Aligned output with text/tabwriter; mark overdue tasks with "!"',
          'Friendly message for *InvalidTransitionError via errors.As',
        ],
        hint: 'The layout string for dates is "2006-01-02". Compare due dates against today truncated to midnight, or a task due today shows as overdue. Status changes should go through one method that returns `*InvalidTransitionError`, so the CLI has one place to present it.',
      },
    ],
    testing: [
      'Priority/Status: String, MarshalText and UnmarshalText round-trip for every value',
      'Transition: table of (from, to, wantErr)',
      'Sort order with ties on priority and missing due dates',
      'Storage round trip in a temp dir',
    ],
    stretchGoals: [
      'Tags and filtering by tag',
      'Subtasks (a Task with child IDs) and progress percentage',
      'Natural-language due dates ("tomorrow", "+3d")',
    ],
    evaluation: [
      'Business rules live in the task package, not in main',
      'Enums are type-safe and serialize readably',
      'Consistent receiver kinds per type',
      'Deterministic, well-formatted output',
    ],
    estimatedHours: 6,
  },
  {
    id: 'p-inventory-manager',
    title: 'Inventory manager',
    tier: 'beginner',
    levelId: 'l2',
    summary: 'Products, stock movements and low-stock reports, using interfaces and embedding to model different item kinds.',
    description: `Manage a small shop’s inventory: products with SKUs, stock levels, prices, and a movement log (received, sold, adjusted). Reports show low-stock items and inventory value.

The design focus is **interfaces and composition**: different product kinds (physical items with weight, digital items with no stock, perishables with expiry) share behaviour through a small interface and reuse fields through **struct embedding**, without any inheritance. You will also use \`panic\`/\`recover\` correctly: only for programmer errors, never for bad input.`,
    learn: [
      'Small interfaces discovered from use, not designed up front',
      'Struct embedding and promoted fields/methods',
      'Type switches to handle kind-specific behaviour',
      'Immutable movement log vs derived state',
      'When panic is appropriate and how recover works',
    ],
    requiredConcepts: ['l2-m17-interfaces', 'l2-m18-implicit-implementation', 'l2-m21-type-switches', 'l2-m22-embedding', 'l2-m06-maps', 'l2-m13-methods', 'l2-m24-custom-errors', 'l2-m26-panic-recover'],
    features: [
      'Product kinds: Physical, Digital (unlimited stock), Perishable (with expiry date)',
      'Stock movements: receive, sell, adjust — each logged with a timestamp and reason',
      'Selling more than available fails with an InsufficientStockError',
      'Reports: low stock (below reorder level), expiring within N days, total inventory value',
      'JSON persistence of products and movements',
    ],
    architecture: `- \`Item\` interface: \`SKU() string\`, \`Name() string\`, \`UnitPrice() Cents\`.
- \`base\` struct holds shared fields and implements those methods; \`Physical\`, \`Digital\`, \`Perishable\` embed \`base\`.
- \`Inventory\`: \`items map[string]Item\`, \`stock map[string]int\`, \`log []Movement\`. Stock is changed only through \`Apply(Movement) error\`.
- Persisting interface values needs a discriminator: store \`{"kind": "perishable", ...}\` and decode with a switch on kind.`,
    folderStructure: `inventory/
├── go.mod
├── main.go
└── inventory/
    ├── item.go        # Item interface, base, kinds
    ├── movement.go    # Movement, kinds of movement
    ├── inventory.go   # Inventory, Apply, reports
    ├── errors.go
    └── codec.go       # JSON with a "kind" discriminator`,
    milestones: [
      {
        id: 'p-inventory-manager-m1',
        title: 'Items via embedding',
        description: 'Model product kinds without inheritance.',
        tasks: [
          'Declare the Item interface with three methods',
          'Implement them once on base; embed base in Physical, Digital, Perishable',
          'Add kind-specific fields (Weight, DownloadURL, Expires)',
          'Add `var _ Item = Physical{}` style compile-time checks',
        ],
        hint: 'Embedding promotes base’s methods, so Physical satisfies Item automatically. Check whether you embed base by value or pointer and how that affects the method set.',
      },
      {
        id: 'p-inventory-manager-m2',
        title: 'Movements and stock',
        description: 'Derived state from a log.',
        tasks: [
          'Declare Movement (SKU, Delta, Reason, At)',
          'Apply validates and updates stock; Digital items skip stock tracking (type switch)',
          'Return *InsufficientStockError{SKU, Have, Want} on oversell',
        ],
        hint: 'Do all validation before mutating anything, so a failed `Apply` leaves the stock unchanged. In the type switch, give `Digital` its own case that records the movement but skips the stock check. Make `InsufficientStockError` use a pointer receiver for `Error()` and return it as `error`.',
      },
      {
        id: 'p-inventory-manager-m3',
        title: 'Reports',
        description: 'Answer real questions.',
        tasks: [
          'LowStock(threshold) sorted by SKU',
          'Expiring(within time.Duration) — only Perishable items, found with a type assertion',
          'TotalValue in Cents',
        ],
        hint: 'Collect matches into a slice and sort with `slices.SortFunc`. For `Expiring`, use `item, ok := it.(Perishable)` and skip anything that is not perishable. Keep money as integer cents throughout and format only when printing.',
      },
      {
        id: 'p-inventory-manager-m4',
        title: 'Persisting interfaces',
        description: 'Encode which concrete type each item is.',
        tasks: [
          'Write an envelope struct {Kind string; Data json.RawMessage}',
          'Encode by type switch; decode by switch on Kind',
          'Unknown kinds return an error, not a panic',
        ],
        hint: 'json.RawMessage lets you decode the envelope first and the payload second, once you know its concrete type.',
      },
      {
        id: 'p-inventory-manager-m5',
        title: 'CLI and a justified panic',
        description: 'User-facing commands and invariant checks.',
        tasks: [
          'Subcommands add-item, receive, sell, adjust, report',
          'Add an internal invariant check (stock never negative) that panics if violated — it signals a bug, not bad input',
          'In main, recover only to print a crash report and exit non-zero; do not swallow it',
        ],
        hint: 'Rule of thumb: errors for things a user can cause, panics for things only a bug can cause.',
      },
    ],
    testing: [
      'Each item kind satisfies Item (compile-time assertions)',
      'Apply: receive then sell, oversell error with errors.As',
      'Digital items never block a sale',
      'Encode/decode round trip preserves concrete types',
    ],
    stretchGoals: [
      'Suppliers and automatic reorder suggestions',
      'Undo the last movement by appending a compensating movement',
      'CSV import of products',
    ],
    evaluation: [
      'Interfaces are small and live where they are used',
      'No duplicated fields/methods across kinds',
      'Stock only changes through Apply',
      'panic used only for invariant violations',
    ],
    estimatedHours: 8,
  },

  // ======================================================================
  // LEVEL 3 — intermediate
  // ======================================================================
  {
    id: 'p-rest-api',
    title: 'REST API with net/http',
    tier: 'intermediate',
    levelId: 'l3',
    summary: 'A JSON CRUD API for a "books" resource using only the standard library: Go 1.22 routing patterns, middleware, context and tests.',
    description: `Build a complete REST API for a books catalogue using only \`net/http\`. Since Go 1.22 the standard \`ServeMux\` supports method and wildcard patterns such as \`GET /books/{id}\`, so you do not need a router library for this.

You will design JSON request/response shapes, validate input, map errors to status codes in one place, write middleware for logging (with \`log/slog\`) and panic recovery, and test every handler with \`net/http/httptest\` without opening a real port.`,
    learn: [
      'http.Handler, http.HandlerFunc and ServeMux patterns ("GET /books/{id}", r.PathValue)',
      'Decoding and encoding JSON bodies safely (MaxBytesReader, DisallowUnknownFields)',
      'Middleware as func(http.Handler) http.Handler',
      'Structured request logging with log/slog',
      'Handler tests with httptest.NewRecorder and httptest.NewServer',
      'Graceful shutdown with http.Server.Shutdown and signal.NotifyContext',
    ],
    requiredConcepts: ['l3-m09-http-fundamentals', 'l3-m11-http-servers', 'l3-m12-routing', 'l3-m13-middleware', 'l3-m07-json', 'l3-m14-context', 'l3-m29-structured-logging', 'l3-m22-testing', 'l3-m23-table-driven-tests', 'l2-m17-interfaces'],
    features: [
      'GET /books (with ?author= filter and limit/offset), GET /books/{id}',
      'POST /books, PUT /books/{id}, DELETE /books/{id}',
      'Validation errors return 422 with a JSON body listing field errors',
      'Consistent JSON error format {"error": "...", "details": ...}',
      'Request logging, panic recovery and request IDs as middleware',
      'In-memory store behind an interface, safe for concurrent requests',
    ],
    architecture: `Layers, each depending only on the one below via interfaces:

- \`internal/book\`: \`Book\` type, \`Validate\`, \`Store\` interface, errors (\`ErrNotFound\`).
- \`internal/book/memstore\`: map + \`sync.RWMutex\` implementation.
- \`internal/httpapi\`: handlers holding a \`book.Store\`; \`writeJSON\`/\`readJSON\` helpers; \`errorStatus(err) int\` mapping domain errors to HTTP codes; middleware.
- \`cmd/api/main.go\`: config from flags/env, wiring, \`http.Server\` with timeouts, graceful shutdown.`,
    folderStructure: `books-api/
├── go.mod
├── cmd/
│   └── api/
│       └── main.go
└── internal/
    ├── book/
    │   ├── book.go
    │   ├── store.go
    │   └── memstore/
    │       └── memstore.go
    └── httpapi/
        ├── server.go       # routes
        ├── handlers.go
        ├── json.go         # readJSON / writeJSON
        ├── middleware.go
        └── handlers_test.go`,
    milestones: [
      {
        id: 'p-rest-api-m1',
        title: 'Domain and store',
        description: 'Everything below HTTP.',
        tasks: [
          'Book struct with json tags; Validate returning field errors',
          'Store interface: List, Get, Create, Update, Delete (all take context.Context first)',
          'memstore with sync.RWMutex; return copies, not pointers into the map',
        ],
        hint: 'Returning a pointer into your map lets callers mutate stored data without the lock. Return values.',
      },
      {
        id: 'p-rest-api-m2',
        title: 'Routes and JSON helpers',
        description: 'Wire the mux with method patterns.',
        tasks: [
          'Register "GET /books", "GET /books/{id}", "POST /books", etc. on http.NewServeMux',
          'Read IDs with r.PathValue("id") and validate them',
          'readJSON: http.MaxBytesReader, json.Decoder with DisallowUnknownFields, reject trailing data',
          'writeJSON sets Content-Type and status before writing the body',
        ],
        hint: 'With method patterns, the mux replies 405 Method Not Allowed (with an Allow header) automatically when the path matches but the method does not.',
      },
      {
        id: 'p-rest-api-m3',
        title: 'Handlers and error mapping',
        description: 'One place decides status codes.',
        tasks: [
          'Implement all five handlers',
          'errorStatus maps ErrNotFound→404, validation errors→422, everything else→500',
          'Never leak internal error text in 500 responses; log it instead',
          'POST returns 201 with a Location header',
        ],
        hint: 'Write one `writeError(w, err)` that uses `errors.Is` / `errors.As` to choose the status, and call it from every handler. For 500s, log the real error with `slog` and send a generic message. Set the `Location` header before calling `WriteHeader(201)`.',
      },
      {
        id: 'p-rest-api-m4',
        title: 'Middleware',
        description: 'Cross-cutting concerns.',
        tasks: [
          'Logging middleware: method, path, status, duration via slog (wrap ResponseWriter to capture status)',
          'Recovery middleware converting panics to 500 and logging the stack',
          'Request ID middleware storing the ID in the context',
          'Compose them in a clear order and explain the order in a comment',
        ],
        hint: 'A small struct embedding http.ResponseWriter with a status field and an overridden WriteHeader is enough to capture the status code.',
      },
      {
        id: 'p-rest-api-m5',
        title: 'Tests',
        description: 'Test handlers without a network.',
        tasks: [
          'Table-driven tests per endpoint with httptest.NewRecorder',
          'Assert status, Content-Type and decoded body',
          'One end-to-end test with httptest.NewServer and a real http.Client',
          'Run with -race',
        ],
        hint: 'Build the mux once in a function (e.g. `newRouter(store)`) so tests can use the same routing as `main`. Decode response bodies into the same structs the API uses. For the end-to-end test, `defer srv.Close()` right after `httptest.NewServer`.',
      },
      {
        id: 'p-rest-api-m6',
        title: 'Production server',
        description: 'Timeouts and graceful shutdown.',
        tasks: [
          'Construct http.Server with ReadHeaderTimeout, ReadTimeout, WriteTimeout, IdleTimeout',
          'Use signal.NotifyContext for SIGINT/SIGTERM',
          'Call Shutdown with a timeout context and wait for it before exiting',
          'Read the listen address from a flag with an env var fallback',
        ],
        hint: 'ListenAndServe returns http.ErrServerClosed after Shutdown; treat that as a normal exit.',
      },
    ],
    testing: [
      'Handler tests for success, 400 (bad JSON), 404, 405, 422 cases',
      'memstore concurrency test with many goroutines under -race',
      'Middleware tests: recovery turns a panicking handler into a 500',
      'curl script for manual smoke testing',
    ],
    stretchGoals: [
      'ETag / If-None-Match support for GET /books/{id}',
      'OpenAPI document served at /openapi.json',
      'Swap memstore for SQLite or PostgreSQL in Level 5',
    ],
    evaluation: [
      'Standard library only',
      'Handlers are thin; domain rules are in the book package',
      'All error responses share one JSON shape',
      'Server has timeouts and shuts down gracefully',
      'Tests cover every route and pass with -race',
    ],
    estimatedHours: 12,
  },
  {
    id: 'p-url-shortener',
    title: 'URL shortener',
    tier: 'intermediate',
    levelId: 'l3',
    summary: 'Shorten URLs, redirect with the correct status code, count hits, and persist to disk; stdlib only.',
    description: `A service that turns long URLs into short codes: \`POST /shorten\` returns \`{"code":"a9X2kq","short_url":"http://localhost:8080/a9X2kq"}\` and \`GET /{code}\` redirects. It is small but touches validation (\`net/url\`), random code generation, collision handling, redirects, persistence and a tiny HTML form.

You will also write the first interface boundary that you will later swap for PostgreSQL/Redis in the Level 5 analytics version.`,
    learn: [
      'URL validation with net/url (scheme and host checks)',
      'Random codes from crypto/rand with collision retry',
      'Redirect semantics (301 vs 302 vs 307/308) with http.Redirect',
      'Persistence with periodic or write-through JSON snapshots',
      'html/template for a minimal form with automatic escaping',
    ],
    requiredConcepts: ['l3-m11-http-servers', 'l3-m12-routing', 'l3-m07-json', 'l3-m06-file-io', 'l3-m16-strings', 'l3-m22-testing', 'l2-m17-interfaces', 'l2-m06-maps'],
    features: [
      'POST /shorten with JSON or form input; optional custom alias',
      'GET /{code} redirects with 302 (configurable) and increments a hit counter',
      'GET /{code}/stats returns target, created time and hits',
      'Rejects non-http(s) URLs and self-referencing URLs',
      'Data survives restarts (JSON file)',
      'Simple HTML form at /',
    ],
    architecture: `- \`shortener\` package: \`Service\` with \`Shorten(ctx, url, alias)\`, \`Resolve(ctx, code)\`, \`Stats\`; depends on a \`Repository\` interface.
- \`filerepo\`: map + mutex + JSON file. Saves via temp file + rename.
- \`web\`: handlers, templates (embedded with \`embed\`), JSON helpers.
- Codes: 7 characters from a base62 alphabet generated from crypto/rand; retry on collision.`,
    folderStructure: `shortener/
├── go.mod
├── cmd/
│   └── shortener/
│       └── main.go
└── internal/
    ├── shortener/
    │   ├── service.go
    │   ├── code.go
    │   └── service_test.go
    ├── filerepo/
    │   └── repo.go
    └── web/
        ├── handlers.go
        ├── templates/
        │   └── index.html
        └── handlers_test.go`,
    milestones: [
      {
        id: 'p-url-shortener-m1',
        title: 'Codes and validation',
        description: 'The core rules.',
        tasks: [
          'Generate base62 codes from crypto/rand bytes',
          'Validate URLs with url.Parse: require http/https scheme and a host',
          'Validate custom aliases against an allow-list of characters and length',
        ],
        hint: 'Mapping a random byte with `b % 62` slightly biases the alphabet; rejecting bytes >= 248 (62×4) removes the bias. Worth knowing even if you accept the bias.',
      },
      {
        id: 'p-url-shortener-m2',
        title: 'Service and repository',
        description: 'Business logic behind an interface.',
        tasks: [
          'Define Repository: Save, Get, IncrementHits',
          'Service.Shorten retries on ErrCodeTaken up to N times',
          'In-memory repository for tests',
        ],
        hint: 'Generate codes from `crypto/rand` (e.g. `rand.Text()` truncated, or random bytes mapped to an alphabet). Let the repository report a collision as `ErrCodeTaken`, and have the service loop a bounded number of times. The in-memory repository is just a map plus a mutex.',
      },
      {
        id: 'p-url-shortener-m3',
        title: 'HTTP layer',
        description: 'Endpoints and redirects.',
        tasks: [
          'POST /shorten accepts JSON; respond 201 with the short URL',
          'GET /{code} uses http.Redirect with http.StatusFound',
          'GET /{code}/stats returns JSON',
          'Unknown codes return 404',
        ],
        hint: 'Think about why permanent redirects (301/308) make hit counting unreliable: browsers may cache them and never ask your server again.',
      },
      {
        id: 'p-url-shortener-m4',
        title: 'Persistence',
        description: 'Survive restarts.',
        tasks: [
          'filerepo loads on start and writes through on every change (or debounced)',
          'Guard the map with sync.RWMutex',
          'Atomic writes with temp file + rename',
        ],
        hint: 'Take the write lock for mutations and `RLock` for lookups. Persist while holding the lock (simple and correct) or snapshot the map under the lock and write outside it (faster). Reuse the temp-file-plus-rename helper from earlier projects.',
      },
      {
        id: 'p-url-shortener-m5',
        title: 'HTML form and polish',
        description: 'A minimal UI and production settings.',
        tasks: [
          'Embed templates with //go:embed and parse with html/template',
          'Server timeouts and graceful shutdown',
          'Structured logs for each redirect (code, status, duration)',
        ],
        hint: '`//go:embed templates/*.html` on an `embed.FS` variable, then `template.ParseFS`. Set `ReadHeaderTimeout`, `ReadTimeout` and `WriteTimeout` on `http.Server`. Use `signal.NotifyContext` plus `srv.Shutdown(ctx)` for graceful exit. Wrap the handler in a small middleware that records the status code.',
      },
    ],
    testing: [
      'Code generator: length, alphabet, and no duplicates in 10k samples',
      'URL validation table: javascript:, ftp:, missing host, valid https',
      'Handler tests for 201, 302 with Location header, 404 and 400',
      'filerepo round trip in t.TempDir()',
    ],
    stretchGoals: [
      'Expiring links',
      'QR code endpoint (third-party library allowed)',
      'Rate-limit POST /shorten per client IP',
    ],
    evaluation: [
      'Only valid http(s) URLs accepted; no open redirect to javascript: URLs',
      'Collisions handled, not ignored',
      'Repository interface allows swapping storage',
      'Correct status codes and headers',
    ],
    estimatedHours: 10,
  },
  {
    id: 'p-weather-client',
    title: 'Weather API client',
    tier: 'intermediate',
    levelId: 'l3',
    summary: 'A typed Go client library and CLI for a public weather API, with timeouts, context, retries and tests against a fake server.',
    description: `Write a reusable client package for a public HTTP weather API (for example Open-Meteo, which needs no API key) and a CLI on top: \`weather -city Lisbon -days 3\`.

The lessons are about being a good HTTP client: always set timeouts, pass \`context.Context\`, close response bodies, check status codes, decode JSON into typed structs, and make the client testable by injecting the base URL and \`*http.Client\`. Tests use \`httptest.NewServer\` so they never hit the network.`,
    learn: [
      'http.Client configuration and timeouts; why http.DefaultClient has none',
      'http.NewRequestWithContext and cancellation',
      'Decoding nested JSON into structs; handling missing fields',
      'Designing a client package API (options, typed errors)',
      'Testing HTTP clients with httptest.NewServer and golden files',
      'Retries with backoff for transient failures only',
    ],
    requiredConcepts: ['l3-m10-http-clients', 'l3-m07-json', 'l3-m14-context', 'l3-m15-time', 'l3-m02-package-design', 'l3-m24-test-fixtures', 'l3-m27-mocking-di', 'l2-m24-custom-errors'],
    features: [
      'Geocode a city name to coordinates, then fetch current weather and a daily forecast',
      'Client options: base URL, *http.Client, user agent',
      'Typed APIError with status code and message for non-2xx responses',
      'Retry 5xx and network timeouts up to 3 times with exponential backoff; never retry 4xx',
      'CLI output as a table or -json',
      'Optional on-disk cache of responses for 10 minutes',
    ],
    architecture: `- \`weather\` package: \`Client\` struct (baseURL, httpClient), \`New(opts ...Option)\`, methods \`Geocode(ctx, name)\` and \`Forecast(ctx, lat, lon, days)\`; response structs mirror the API JSON; \`APIError\`.
- Internal \`do(ctx, req, v any) error\` centralizes status checks, decoding and retries.
- \`cmd/weather\`: flags, context with timeout, formatting.
- Tests serve recorded JSON from \`testdata/\` via httptest.`,
    folderStructure: `weather/
├── go.mod
├── client.go
├── options.go
├── forecast.go
├── geocode.go
├── errors.go
├── client_test.go
├── testdata/
│   ├── geocode_lisbon.json
│   └── forecast_lisbon.json
└── cmd/
    └── weather/
        └── main.go`,
    milestones: [
      {
        id: 'p-weather-client-m1',
        title: 'Explore the API',
        description: 'Understand the JSON before writing types.',
        tasks: [
          'Call the API with curl and save responses into testdata/',
          'Write response structs with json tags for only the fields you need',
          'Decode the saved files in a test to validate your structs',
        ],
        hint: 'Read the provider’s docs and terms first. You do not have to model every field; unknown fields are ignored by default.',
      },
      {
        id: 'p-weather-client-m2',
        title: 'Client core',
        description: 'A configurable, testable client.',
        tasks: [
          'New(opts ...Option) with sensible defaults (10s timeout client)',
          'do(): NewRequestWithContext, set headers, check StatusCode, decode, always close the body',
          'Return *APIError for non-2xx including a snippet of the body (io.LimitReader)',
        ],
        hint: '`defer resp.Body.Close()` right after the error check. Build query strings with url.Values and Encode, never string concatenation.',
      },
      {
        id: 'p-weather-client-m3',
        title: 'Endpoints',
        description: 'Geocode and Forecast.',
        tasks: [
          'Geocode returns ErrCityNotFound when the result list is empty',
          'Forecast converts API arrays into a []Day with time.Time dates',
          'Validate inputs (days 1–16, lat/lon ranges) before calling the API',
        ],
        hint: 'Decode the API response into a struct that mirrors its JSON exactly (parallel arrays), then convert to your own `[]Day` in a separate function you can unit-test. Validate arguments before building the request URL with `url.Values`.',
      },
      {
        id: 'p-weather-client-m4',
        title: 'Retries and cancellation',
        description: 'Handle flaky networks properly.',
        tasks: [
          'Retry only on 5xx, 429 and timeouts; respect Retry-After when present',
          'Exponential backoff with jitter; stop immediately when ctx is done',
          'Test with an httptest server that fails twice then succeeds',
        ],
        hint: 'Wait with a select on ctx.Done() and time.After(backoff) so cancellation interrupts the sleep.',
      },
      {
        id: 'p-weather-client-m5',
        title: 'CLI',
        description: 'A pleasant command.',
        tasks: [
          'Flags -city, -days, -json, -timeout',
          'Overall deadline with context.WithTimeout',
          'Table output with text/tabwriter; -json uses json.Encoder with SetIndent',
          'Exit codes: 0 ok, 1 runtime error, 2 usage error',
        ],
        hint: 'Create the context with the `-timeout` value in `main` and pass it down; do not create contexts inside the client. Map usage errors to exit code 2 and everything else to 1 in one place at the end of `main`.',
      },
    ],
    testing: [
      'All tests use httptest.NewServer; none hit the real API',
      'Status code handling: 200, 404, 429 with Retry-After, 500 then 200',
      'Context cancellation aborts an in-flight request quickly',
      'Golden-file test for the table output',
    ],
    stretchGoals: [
      'Response cache keyed by URL in os.UserCacheDir()',
      'Concurrent forecasts for several cities (after Level 4: errgroup)',
      'Units option (metric/imperial)',
    ],
    evaluation: [
      'No use of http.Get/http.DefaultClient in library code',
      'Every response body is closed',
      'Errors are typed and inspectable with errors.As',
      'Tests are hermetic and fast',
    ],
    estimatedHours: 8,
  },
  {
    id: 'p-markdown-tool',
    title: 'Markdown to HTML tool',
    tier: 'intermediate',
    levelId: 'l3',
    summary: 'A CLI that converts a Markdown subset to safe HTML, with a table of contents, streaming I/O, golden tests and fuzzing.',
    description: `Write your own converter for a useful Markdown subset (headings, paragraphs, emphasis, inline code, fenced code blocks, lists, links) and a CLI: \`mdtool convert README.md -o out.html\`, \`mdtool toc README.md\`.

Parsing text is a great workout for \`bufio\`, \`strings\`, \`regexp\` and \`io.Reader\`/\`io.Writer\` composition. Because the input is untrusted, you will escape HTML properly, and you will use **fuzzing** to find inputs that crash your parser.`,
    learn: [
      'Line-oriented parsing with bufio.Scanner and a small state machine',
      'io.Reader / io.Writer composition (stdin/stdout or files)',
      'strings, strings.Builder and regexp for inline formatting',
      'HTML escaping (html.EscapeString) and why it matters',
      'Golden-file tests in testdata/ and an -update flag',
      'Native fuzzing with testing.F',
    ],
    requiredConcepts: ['l3-m06-file-io', 'l3-m16-strings', 'l3-m17-regexp', 'l3-m24-test-fixtures', 'l3-m26-fuzzing', 'l3-m23-table-driven-tests', 'l3-m25-benchmarks', 'l2-m17-interfaces'],
    features: [
      'Headings (# to ######) with generated slug ids',
      'Paragraphs, **bold**, *italic*, `inline code`, [links](url)',
      'Fenced code blocks with language class',
      'Unordered and ordered lists (one level)',
      'All text HTML-escaped; links restricted to http, https and relative URLs',
      '`toc` subcommand prints a nested table of contents',
      'Reads from a file or stdin; writes to a file or stdout',
    ],
    architecture: `Two stages:

1. **Block parser**: reads lines, tracks state (in paragraph / list / code fence), emits a slice of blocks (\`Heading\`, \`Paragraph\`, \`List\`, \`CodeBlock\`) — a small interface \`Block\` with a \`render(w io.Writer)\` method or a type switch in the renderer.
2. **Inline renderer**: escapes text, then applies inline rules in a careful order (code spans first so their content is not formatted).

\`Convert(r io.Reader, w io.Writer) error\` is the public API; the CLI is a thin wrapper.`,
    folderStructure: `mdtool/
├── go.mod
├── markdown/
│   ├── block.go
│   ├── inline.go
│   ├── render.go
│   ├── slug.go
│   ├── markdown_test.go
│   ├── fuzz_test.go
│   └── testdata/
│       ├── basic.md
│       └── basic.golden.html
└── cmd/
    └── mdtool/
        └── main.go`,
    milestones: [
      {
        id: 'p-markdown-tool-m1',
        title: 'Blocks',
        description: 'Recognize block structure.',
        tasks: [
          'Scan lines with bufio.Scanner (raise the buffer limit for long lines)',
          'Detect headings, blank-line-separated paragraphs and fenced code',
          'Represent blocks as types; print a debug dump to check your parser',
        ],
        hint: 'Inside a code fence nothing else is parsed: check for the closing fence before any other rule.',
      },
      {
        id: 'p-markdown-tool-m2',
        title: 'Inline formatting and escaping',
        description: 'Safe HTML first, formatting second.',
        tasks: [
          'Escape text with html.EscapeString',
          'Handle inline code first, then bold, italic, links',
          'Reject javascript: and data: link targets',
        ],
        hint: 'Splitting the text on backticks before applying other rules is simpler than one giant regexp.',
      },
      {
        id: 'p-markdown-tool-m3',
        title: 'Lists, slugs and TOC',
        description: 'Structure-aware features.',
        tasks: [
          'Ordered and unordered lists',
          'Heading slugs (lower-case, hyphens) with de-duplication (-1, -2)',
          'toc subcommand rendering a nested list from heading levels',
        ],
        hint: 'Track list state (inside list or not, ordered or not) as you scan lines, and close the list when a non-list line arrives. For slugs, keep a `map[string]int` of how many times each base slug was used. For the TOC, compare each heading level with the previous one to open or close nesting.',
      },
      {
        id: 'p-markdown-tool-m4',
        title: 'Golden tests',
        description: 'Lock down output.',
        tasks: [
          'Table of small inline cases',
          'Golden files in testdata/ compared byte-for-byte',
          'A -update test flag that rewrites golden files',
        ],
        hint: 'Declare `var update = flag.Bool("update", false, "rewrite golden files")` in the test file; go test passes unknown flags through to the test binary.',
      },
      {
        id: 'p-markdown-tool-m5',
        title: 'Fuzzing and benchmarks',
        description: 'Robustness and speed.',
        tasks: [
          'FuzzConvert: never panics, output never contains an unescaped "<script"',
          'Run `go test -fuzz=FuzzConvert -fuzztime=60s` and fix what it finds',
          'Benchmark converting a large document with b.Loop()',
        ],
        hint: 'Seed the corpus with `f.Add` using a few real documents and edge cases (empty input, lone `<`, unclosed code fence). When the fuzzer finds a failure it saves the input under `testdata/fuzz`; commit it so it becomes a regression test.',
      },
    ],
    testing: [
      'Inline rules table (nested emphasis, unterminated markers, escaped characters)',
      'Golden files for whole documents',
      'Fuzz test with seed corpus from testdata',
      'Benchmark with -benchmem to watch allocations',
    ],
    stretchGoals: [
      'Nested lists and blockquotes',
      'Watch mode that reconverts on file change (polling os.Stat)',
      'Compare output with a mature library (e.g. goldmark) on your test corpus',
    ],
    evaluation: [
      'No XSS: all user text escaped, dangerous URLs rejected',
      'Convert streams from io.Reader to io.Writer',
      'Golden and fuzz tests in place',
      'Parser code is readable: clear state machine',
    ],
    estimatedHours: 10,
  },
  {
    id: 'p-file-indexer',
    title: 'File indexer and search tool',
    tier: 'intermediate',
    levelId: 'l3',
    summary: 'Walk a directory tree, build an inverted word index with metadata, save it, and answer search queries fast.',
    description: `\`findx index ~/notes\` walks a directory, reads text files, tokenizes their contents and builds an **inverted index** (word → files and positions), saved as JSON or gob. \`findx search "goroutine leak"\` answers in milliseconds, ranking results by term frequency.

This is the "file tool" project: it covers walking file trees with \`filepath.WalkDir\`, skipping binaries and ignored folders, streaming large files, generics for a reusable set type, and benchmarking. In Level 4 you will parallelize the indexer.`,
    learn: [
      'filepath.WalkDir, fs.DirEntry and skipping directories with fs.SkipDir',
      'Detecting text vs binary files (unicode/utf8, http.DetectContentType)',
      'Tokenizing with strings.FieldsFunc and unicode',
      'Inverted index data structures with maps and slices',
      'A small generic Set[T comparable] type',
      'Serializing with encoding/gob or JSON; benchmarking build and query',
    ],
    requiredConcepts: ['l3-m05-files', 'l3-m06-file-io', 'l3-m16-strings', 'l3-m19-generics', 'l3-m20-generic-functions-types', 'l3-m25-benchmarks', 'l3-m01-project-structure', 'l2-m06-maps'],
    features: [
      'index <dir>: walks the tree, skips .git, node_modules and files over a size limit',
      'Skips binary files',
      'Case-insensitive tokens; configurable stop words',
      'search "<terms>": AND query, ranked by total term frequency, shows file and line snippets',
      'Incremental re-index: only files whose mtime changed',
      'stats: files, unique terms, index size',
    ],
    architecture: `- \`index\` package: \`Index{Docs []DocInfo; Postings map[string][]Posting}\` where \`Posting{Doc int; Lines []int}\`; \`Add(path, r io.Reader)\`, \`Search(query) []Result\`.
- \`tokenize\` package: \`Tokens(line string) []string\`.
- \`set\` package: \`Set[T comparable]\` with Add, Has, Intersect.
- \`walk\`: WalkDir with filters, returning paths to index.
- Persisted to \`.findx/index.gob\` with a format version number.`,
    folderStructure: `findx/
├── go.mod
├── cmd/
│   └── findx/
│       └── main.go
└── internal/
    ├── index/
    │   ├── index.go
    │   ├── search.go
    │   ├── persist.go
    │   └── index_test.go
    ├── tokenize/
    │   └── tokenize.go
    ├── set/
    │   └── set.go
    └── walk/
        └── walk.go`,
    milestones: [
      {
        id: 'p-file-indexer-m1',
        title: 'Walking the tree',
        description: 'Find the files worth indexing.',
        tasks: [
          'Use filepath.WalkDir; return fs.SkipDir for ignored directories',
          'Skip files larger than a limit using d.Info()',
          'Detect binary files by sniffing the first 512 bytes',
        ],
        hint: 'Errors passed into your WalkDirFunc (e.g. permission denied) should usually be logged and skipped rather than aborting the whole walk.',
      },
      {
        id: 'p-file-indexer-m2',
        title: 'Tokenizer and generic set',
        description: 'Building blocks.',
        tasks: [
          'Tokens: lower-case, split with strings.FieldsFunc on non-letter/digit runes',
          'Set[T comparable] backed by map[T]struct{}',
          'Intersect returns a new set; iterate the smaller set',
        ],
        hint: '`strings.FieldsFunc(s, func(r rune) bool { return !unicode.IsLetter(r) && !unicode.IsDigit(r) })` splits on everything else. For `Intersect`, range over the smaller set and keep elements the other set contains; this keeps the cost proportional to the smaller set.',
      },
      {
        id: 'p-file-indexer-m3',
        title: 'The inverted index',
        description: 'Add documents and search.',
        tasks: [
          'Add streams a file line by line, recording line numbers per token',
          'Search: intersect postings for all terms, rank by frequency, sort deterministically',
          'Show the first matching line as a snippet',
        ],
        hint: 'Store document paths once in Docs and refer to them by int index in postings: it shrinks the index dramatically.',
      },
      {
        id: 'p-file-indexer-m4',
        title: 'Persistence and incremental updates',
        description: 'Save and reuse work.',
        tasks: [
          'Save/Load with encoding/gob plus a version header',
          'Store each file’s mtime and size; re-index only changed files and drop deleted ones',
        ],
        hint: 'Write a small header struct (magic string + version) with gob before the index itself and check it on load. Refuse unknown versions instead of guessing. Compare stored `ModTime` and `Size` from `fs.FileInfo` to decide what needs re-indexing.',
      },
      {
        id: 'p-file-indexer-m5',
        title: 'Measure',
        description: 'Benchmarks guide optimizations.',
        tasks: [
          'Benchmark Add and Search with b.Loop() and -benchmem',
          'Try one optimization (e.g. pre-sizing maps, reusing buffers) and compare with benchstat',
          'Generate a synthetic corpus in testdata for repeatable numbers',
        ],
        hint: 'Generate the corpus deterministically (fixed seed with `math/rand/v2`\'s `rand.New(rand.NewPCG(1, 2))`) so runs are comparable. Run each benchmark with `-count=10` before and after the change and feed both outputs to benchstat. Only keep an optimization that the numbers support.',
      },
    ],
    testing: [
      'Tokenizer table including Unicode words and punctuation',
      'Index tests on an in-memory fstest.MapFS or small files in t.TempDir()',
      'Search ranking and AND semantics',
      'Persistence round trip',
    ],
    stretchGoals: [
      'Phrase queries using positions',
      'Parallel indexing with a worker pool (Level 4)',
      'Watch mode',
    ],
    evaluation: [
      'Handles unreadable files and odd encodings gracefully',
      'Deterministic search output',
      'Generic Set used where it simplifies code, not everywhere',
      'Benchmarks exist and inform at least one change',
    ],
    estimatedHours: 10,
  },
  {
    id: 'p-simple-auth',
    title: 'Simple auth service',
    tier: 'intermediate',
    levelId: 'l3',
    summary: 'Register, log in and log out with salted password hashes and server-side session cookies, using the standard library.',
    description: `A minimal authentication service: \`POST /register\`, \`POST /login\`, \`POST /logout\` and a protected \`GET /me\`. Passwords are stored as salted, slow hashes (PBKDF2 from \`crypto/pbkdf2\`, in the standard library since Go 1.24), sessions are random tokens stored server-side and sent as \`HttpOnly\`, \`Secure\`, \`SameSite\` cookies.

This is an introduction to security-minded backend code. The Level 5 auth service upgrades it with a database, bcrypt/argon2, JWTs and authorization.`,
    learn: [
      'Why plain or fast hashes are wrong for passwords; salts and work factors',
      'crypto/rand for tokens, crypto/subtle for constant-time comparison',
      'Cookies: HttpOnly, Secure, SameSite, expiry',
      'Auth middleware that puts the user in the request context',
      'Testing auth flows with httptest and a cookie jar',
    ],
    requiredConcepts: ['l3-m11-http-servers', 'l3-m12-routing', 'l3-m13-middleware', 'l3-m14-context', 'l3-m07-json', 'l3-m22-testing', 'l3-m27-mocking-di', 'l2-m25-errors-is-as'],
    features: [
      'Register with email + password; password policy (minimum length)',
      'Login sets a session cookie; logout deletes the server-side session',
      'GET /me returns the current user, 401 otherwise',
      'Sessions expire (absolute and idle timeouts)',
      'Identical error message and similar timing for unknown email and wrong password',
      'In-memory stores behind interfaces',
    ],
    architecture: `- \`password\` package: \`Hash(pw) (string, error)\` encoding algorithm, iterations, salt and key; \`Verify(pw, encoded) (bool, error)\` using subtle.ConstantTimeCompare.
- \`session\` package: \`Store\` interface; tokens from crypto/rand (or crypto/rand.Text); stores a hash of the token so a leaked store does not leak live sessions.
- \`user\` package: \`User\`, \`Store\` interface.
- \`httpapi\`: handlers, \`RequireAuth\` middleware putting the user in context via an unexported key type.`,
    folderStructure: `simple-auth/
├── go.mod
├── cmd/
│   └── auth/
│       └── main.go
└── internal/
    ├── password/
    │   ├── password.go
    │   └── password_test.go
    ├── session/
    │   └── session.go
    ├── user/
    │   └── user.go
    └── httpapi/
        ├── handlers.go
        ├── middleware.go
        └── auth_test.go`,
    milestones: [
      {
        id: 'p-simple-auth-m1',
        title: 'Password hashing',
        description: 'Store passwords safely.',
        tasks: [
          'Hash with crypto/pbkdf2.Key using SHA-256, a 16-byte random salt and a high iteration count',
          'Encode as "pbkdf2-sha256$iterations$salt$key" (base64)',
          'Verify with subtle.ConstantTimeCompare',
        ],
        hint: 'Store the parameters with the hash so you can raise the iteration count later and still verify old hashes.',
      },
      {
        id: 'p-simple-auth-m2',
        title: 'Users and registration',
        description: 'Create accounts.',
        tasks: [
          'User store interface + in-memory implementation (emails normalized to lower case)',
          'POST /register validates input and returns 201; duplicate email returns 409',
        ],
        hint: 'Normalize and validate the email before checking for duplicates, so `A@x.com` and `a@x.com` collide. Hash the password before calling the store, so plaintext never reaches it. Map a duplicate error from the store to 409 with `errors.Is`.',
      },
      {
        id: 'p-simple-auth-m3',
        title: 'Sessions and login',
        description: 'Issue and validate sessions.',
        tasks: [
          'Generate 32-byte random tokens; store sha256(token) → session',
          'Login sets the cookie with HttpOnly, Secure, SameSite=Lax, Path=/',
          'Same response for unknown user and wrong password; still run a hash for unknown users',
        ],
        hint: 'Running Verify against a dummy hash for unknown emails keeps response times similar, which avoids leaking which emails exist.',
      },
      {
        id: 'p-simple-auth-m4',
        title: 'Middleware and protected routes',
        description: 'Authenticate requests.',
        tasks: [
          'RequireAuth reads the cookie, loads the session, checks expiry, stores the user in the context',
          'Use an unexported context key type',
          'GET /me reads the user from the context',
          'POST /logout deletes the session and expires the cookie',
        ],
        hint: '`type ctxKey struct{}` keeps your key from colliding with other packages. The middleware returns 401 early on any failure and otherwise calls `next.ServeHTTP(w, r.WithContext(ctx))`. To expire the cookie, send it again with `MaxAge: -1`.',
      },
      {
        id: 'p-simple-auth-m5',
        title: 'Flow tests',
        description: 'Prove the whole thing works.',
        tasks: [
          'Use httptest.NewServer and an http.Client with a cookiejar',
          'Test register → login → me → logout → me (401)',
          'Test expired sessions with an injected clock (func() time.Time)',
        ],
        hint: '`jar, _ := cookiejar.New(nil)` and `&http.Client{Jar: jar}` make the client keep the session cookie across requests, like a browser. Give the server a `now func() time.Time` field; the test sets it to a function returning a time past the session expiry.',
      },
    ],
    testing: [
      'password: Verify accepts the right password, rejects others, rejects malformed encodings',
      'Session expiry via a fake clock',
      'Full flow test with cookie jar',
      'Handler tests for 400/401/409 responses',
    ],
    stretchGoals: [
      'CSRF protection for cookie-authenticated POSTs (look at http.CrossOriginProtection)',
      'Login rate limiting per account and IP',
      'Password change that invalidates other sessions',
    ],
    evaluation: [
      'Passwords never stored or logged in plain text',
      'Tokens from crypto/rand; constant-time comparisons',
      'Cookie flags set correctly',
      'Clock and stores injected for testability',
    ],
    estimatedHours: 10,
  },
  // ===================== LEVEL 4: Concurrency =====================
  {
    id: 'p-concurrent-scraper',
    title: 'Concurrent web scraper',
    tier: 'intermediate',
    levelId: 'l4',
    summary: 'Crawl a site with a bounded pool of goroutines, respecting depth, rate and cancellation.',
    description: `Build a command-line crawler that starts from a seed URL, fetches pages concurrently, extracts links and page titles, and stops at a configurable depth or page budget.

The interesting part is not HTML parsing but coordination: a shared "visited" set, a bounded number of in-flight requests, per-host politeness, and a clean stop when the user presses Ctrl+C or a deadline passes.`,
    learn: [
      'Bounding concurrency with a worker pool or a semaphore channel',
      'Protecting shared state (visited set) with sync.Mutex',
      'Propagating cancellation and timeouts with context.Context through HTTP requests',
      'Knowing when all work is done when work generates more work',
      'Writing concurrency tests that are deterministic',
    ],
    requiredConcepts: ['l4-m03-goroutines', 'l4-m07-channels', 'l4-m14-worker-pools', 'l4-m18-mutex', 'l4-m20-waitgroup', 'l4-m26-context-cancellation', 'l4-m27-timeouts-deadlines', 'l3-m10-http-clients', 'l3-m17-regexp'],
    features: [
      'Seed URL, max depth, max pages and concurrency limit as flags',
      'Only follows links on the same host (configurable)',
      'Per-request timeout and a global deadline',
      'Ctrl+C stops in-flight requests and prints what was collected',
      'Output as a sorted report or JSON lines',
      'Summary statistics: pages fetched, errors, duration',
    ],
    architecture: `Three parts connected by channels:

- **Frontier**: a coordinator goroutine owns the visited set and decides which discovered URLs become new jobs (depth and budget checks).
- **Fetchers**: N worker goroutines receive jobs, perform \`http.NewRequestWithContext\`, parse links, and send results back.
- **Collector**: aggregates results for the final report.

A single \`context.Context\` created by \`signal.NotifyContext\` plus \`context.WithTimeout\` flows into every request. The coordinator tracks outstanding jobs with a counter so it knows when the crawl has finished even though workers keep discovering new work.`,
    folderStructure: `scraper/
├── go.mod
├── main.go            # flags, signal handling, report printing
├── crawl/
│   ├── crawler.go     # coordinator + workers
│   ├── crawler_test.go
│   ├── links.go       # link extraction and URL normalization
│   └── links_test.go
└── testdata/
    └── pages/         # HTML fixtures served by httptest`,
    milestones: [
      { id: 'p-concurrent-scraper-m1', title: 'Fetch and extract (sequential)', description: 'Get a correct single-threaded crawler first; concurrency comes after correctness.', tasks: ['Fetch one page with an http.Client that has a Timeout', 'Extract href values and the <title> from the body', 'Resolve relative links against the page URL with net/url', 'Normalize URLs (drop fragments) and skip other hosts', 'Crawl breadth-first to a max depth sequentially'], hint: 'Use `url.Parse` on the base and `base.ResolveReference(ref)` for each link. A simple regexp is acceptable for this project; note its limits in a comment.' },
      { id: 'p-concurrent-scraper-m2', title: 'Bounded concurrency', description: 'Fetch many pages at once without opening unlimited connections.', tasks: ['Start N fetcher goroutines reading from a jobs channel', 'Send results (URL, title, links, error) on a results channel', 'Keep the visited set in one goroutine or behind a mutex', 'Track outstanding jobs so the coordinator knows when to stop', 'Close the jobs channel exactly once when the crawl is done'], hint: 'Increment the outstanding counter when you enqueue a URL and decrement when its result arrives; when it reaches zero, nothing else can be discovered.' },
      { id: 'p-concurrent-scraper-m3', title: 'Cancellation and deadlines', description: 'Make the crawler stop promptly and cleanly.', tasks: ['Create the root context with signal.NotifyContext for os.Interrupt', 'Add a -timeout flag via context.WithTimeout', 'Use http.NewRequestWithContext for every request', 'Make every channel send also select on ctx.Done()', 'Print partial results after cancellation'], hint: 'A worker blocked on `results <- r` will leak if the collector has stopped. Wrap sends in a `select` with `case <-ctx.Done(): return`.' },
      { id: 'p-concurrent-scraper-m4', title: 'Politeness and limits', description: 'Behave like a good citizen on the web.', tasks: ['Add a max-pages budget', 'Add a per-host delay using a time.Ticker or a token channel', 'Set a descriptive User-Agent header', 'Limit body size with io.LimitReader'], hint: 'A buffered channel of capacity K that you fill on a ticker is a tiny rate limiter you can build without dependencies.' },
      { id: 'p-concurrent-scraper-m5', title: 'Testing and race detection', description: 'Prove it works without touching the real internet.', tasks: ['Serve fixture pages from httptest.NewServer', 'Test depth limiting and same-host filtering', 'Test cancellation stops the crawl', 'Run all tests with go test -race'], hint: 'Fixture pages that link in a cycle (a → b → a) are the best test that your visited set works.' },
    ],
    testing: [
      'Unit tests for link extraction and URL normalization (table-driven)',
      'Integration tests against httptest.NewServer with a small linked site',
      'A test that cancels the context mid-crawl and asserts the crawler returns',
      'go test -race ./... must be clean',
    ],
    stretchGoals: [
      'Parse HTML properly with golang.org/x/net/html',
      'Respect robots.txt',
      'Export the crawl as a Graphviz DOT link graph',
      'Use errgroup from golang.org/x/sync with SetLimit instead of a hand-rolled pool',
    ],
    evaluation: [
      'Never more than N requests in flight',
      'No goroutine leaks after cancellation (check runtime.NumGoroutine in a test)',
      'Each URL fetched at most once',
      'Race detector clean',
    ],
    estimatedHours: 8,
  },
  {
    id: 'p-parallel-file-processor',
    title: 'Parallel file processor',
    tier: 'intermediate',
    levelId: 'l4',
    summary: 'Walk a directory tree and hash, count or transform files in parallel with an ordered report.',
    description: `A CLI that walks a directory, processes every matching file in parallel (checksum, line/word counts, duplicate detection), and prints a deterministic report.

You will build a classic three-stage pipeline: a walker that produces paths, a pool of workers that do CPU and I/O work, and a collector that merges results. The tool must give identical output regardless of how many workers run.`,
    learn: [
      'Building multi-stage pipelines with channels',
      'Choosing worker counts for CPU-bound vs I/O-bound work (runtime.NumCPU, GOMAXPROCS)',
      'Fan-out / fan-in and deterministic output from nondeterministic execution',
      'Error handling across goroutines',
      'Measuring speedup honestly with benchmarks',
    ],
    requiredConcepts: ['l4-m16-pipelines', 'l4-m15-fan-in-fan-out', 'l4-m14-worker-pools', 'l4-m06-gomaxprocs', 'l4-m10-closing-channels', 'l3-m05-files', 'l3-m06-file-io', 'l3-m25-benchmarks'],
    features: [
      'Walk a tree with filepath.WalkDir and glob filters',
      'SHA-256 per file, line and word counts',
      'Duplicate detection by size then hash',
      '-workers flag defaulting to runtime.GOMAXPROCS(0)',
      'Errors reported per file without aborting the run',
      'Sorted, deterministic report (text or JSON)',
    ],
    architecture: `walk → paths chan → N workers → results chan → collect → sort → print

The walker goroutine closes \`paths\` when done. Workers range over \`paths\`; a WaitGroup (use \`wg.Go\`, Go 1.25+) closes \`results\` after all workers finish. The collector stores results in a slice and sorts by path, so output order never depends on scheduling.`,
    folderStructure: `fileproc/
├── go.mod
├── main.go
├── internal/
│   ├── walk/walk.go
│   ├── process/process.go       # hash + counts for one file
│   ├── process/process_test.go
│   ├── pipeline/pipeline.go     # wiring of stages
│   └── pipeline/pipeline_test.go
└── testdata/tree/`,
    milestones: [
      { id: 'p-parallel-file-processor-m1', title: 'Process one file', description: 'Write the pure, testable core.', tasks: ['Stream a file through sha256.New with io.Copy', 'Count lines and words with bufio.Scanner', 'Return a Result struct including an Err field', 'Table-test it against files in testdata'], hint: 'Stream, do not os.ReadFile: a single io.MultiWriter can feed both the hasher and your counter.' },
      { id: 'p-parallel-file-processor-m2', title: 'Sequential walker', description: 'Produce file paths, honoring filters.', tasks: ['Use filepath.WalkDir and skip directories', 'Apply include/exclude glob patterns with filepath.Match', 'Run the processor sequentially and print a sorted report', 'Time the run as a baseline'], hint: 'Keep this version: it is the reference your parallel output must match exactly.' },
      { id: 'p-parallel-file-processor-m3', title: 'Pipeline', description: 'Split the work into concurrent stages.', tasks: ['Walker goroutine sends paths and closes the channel', 'Start -workers goroutines ranging over paths', 'Close results after all workers exit (WaitGroup)', 'Collector sorts results and prints the same report as M2'], hint: 'Only the sender closes a channel. Who sends on `results`? Many workers, so a separate goroutine must wait for all of them and then close it.' },
      { id: 'p-parallel-file-processor-m4', title: 'Duplicates and errors', description: 'Add a real feature and robust failures.', tasks: ['Group by size, then by hash, to report duplicates', 'Report unreadable files at the end with their error', 'Exit with a non-zero status if any file failed'], hint: 'A map[[32]byte][]string works directly: arrays are comparable, slices are not.' },
      { id: 'p-parallel-file-processor-m5', title: 'Measure', description: 'Find out whether parallelism actually helped.', tasks: ['Benchmark 1, 2, 4, 8 workers with sub-benchmarks and b.Loop', 'Compare a cold-cache vs warm-cache run', 'Write down where the bottleneck is (disk vs CPU)'], hint: 'If more workers stop helping, you are probably I/O bound; try a larger tree of small files vs a few large files.' },
    ],
    testing: [
      'Golden-file test: report for testdata/tree matches testdata/report.golden',
      'Same output with -workers=1 and -workers=8',
      'Unreadable file is reported, not fatal',
      'go test -race clean',
    ],
    stretchGoals: ['Cancel on first error with errgroup', 'Progress bar updated from an atomic counter', 'Content-defined chunking for near-duplicate detection', 'Cache hashes by (path, size, mtime)'],
    evaluation: ['Deterministic output', 'Channel ownership is clear (one closer per channel)', 'Speedup measured, not assumed', 'No data races'],
    estimatedHours: 7,
  },
  {
    id: 'p-worker-pool',
    title: 'Reusable worker pool library',
    tier: 'intermediate',
    levelId: 'l4',
    summary: 'A small, generic, context-aware worker pool package with tests, benchmarks and docs.',
    description: `Design a library package rather than an application: a worker pool that accepts tasks, runs them on a fixed number of goroutines, returns results, and shuts down cleanly.

The goal is API design under concurrency. Who closes what? What happens when Submit is called after Close? How do callers get errors? Can it be used without leaking goroutines?`,
    learn: ['Designing a concurrency-safe API', 'Generics for typed tasks and results', 'Graceful shutdown semantics: drain vs cancel', 'Testing concurrent code with testing/synctest', 'Benchmarking pool overhead'],
    requiredConcepts: ['l4-m14-worker-pools', 'l4-m20-waitgroup', 'l4-m21-once', 'l4-m26-context-cancellation', 'l4-m29-concurrency-patterns', 'l3-m20-generic-functions-types', 'l3-m25-benchmarks', 'l3-m02-package-design'],
    features: ['pool.New[T, R](workers int, fn func(context.Context, T) (R, error))', 'Submit with backpressure (blocks or returns error when full)', 'Results channel or callback', 'Close (drain) and Shutdown(ctx) (cancel)', 'Panics inside tasks are recovered and returned as errors', 'Metrics: submitted, completed, failed, in-flight'],
    architecture: `A Pool owns a buffered tasks channel, N worker goroutines and a results channel. \`Close\` is guarded by \`sync.Once\` so it is idempotent. Workers wrap each task call in a deferred \`recover\`. Shutdown cancels an internal context derived from the one passed to New and waits for workers (or for the caller's ctx to expire).`,
    folderStructure: `workerpool/
├── go.mod
├── pool.go
├── pool_test.go
├── example_test.go     # runnable examples shown by go doc
├── bench_test.go
└── cmd/demo/main.go`,
    milestones: [
      { id: 'p-worker-pool-m1', title: 'API sketch', description: 'Write the doc comments and example before code.', tasks: ['Write example_test.go showing intended use', 'Decide: results via channel or callback? Document why', 'Define behavior of Submit after Close'], hint: 'An Example function with an `// Output:` comment is both documentation and a test.' },
      { id: 'p-worker-pool-m2', title: 'Core pool', description: 'Fixed workers processing tasks.', tasks: ['Start workers with WaitGroup.Go', 'Workers range over the tasks channel', 'Close the tasks channel once via sync.Once', 'Close results after all workers exit'], hint: 'Submit after Close would panic with "send on closed channel". Guard with a closed flag under a mutex, or select on a done channel.' },
      { id: 'p-worker-pool-m3', title: 'Errors and panics', description: 'Never let one task kill the process.', tasks: ['Return task errors alongside results', 'Recover panics in a deferred function and convert to errors', 'Add counters with sync/atomic types'], hint: 'Use `atomic.Int64` fields; they cannot be copied accidentally if your Pool is always used via pointer.' },
      { id: 'p-worker-pool-m4', title: 'Cancellation', description: 'Support both draining and aborting.', tasks: ['Pass a context to every task', 'Implement Shutdown(ctx) that cancels in-flight work', 'Return ctx.Err() if workers do not finish in time'], hint: 'Wait for the WaitGroup in a goroutine that closes a done channel, then select on done and ctx.Done().' },
      { id: 'p-worker-pool-m5', title: 'Test and benchmark', description: 'Prove the guarantees.', tasks: ['Test with synctest.Test so time-based tests are instant and deterministic', 'Assert no goroutines remain after Close', 'Benchmark overhead per task vs a plain goroutine per task'], hint: 'Inside a synctest bubble, `synctest.Wait()` returns when every goroutine in the bubble is durably blocked — perfect for asserting "nothing is still running".' },
    ],
    testing: ['Example tests with // Output', 'Concurrency tests under synctest.Test', 'Leak check after Close', 'go test -race -count=20'],
    stretchGoals: ['Dynamic resizing of the worker count', 'Priority queue of tasks with container/heap', 'Per-task timeout option', 'Compare against golang.org/x/sync/errgroup with SetLimit'],
    evaluation: ['Idempotent Close; no panics on misuse', 'Documented semantics for every method', 'Deterministic tests', 'Zero leaks'],
    estimatedHours: 7,
  },
  {
    id: 'p-url-checker',
    title: 'Concurrent URL health checker',
    tier: 'intermediate',
    levelId: 'l4',
    summary: 'Check hundreds of URLs concurrently with timeouts, retries and a periodic watch mode.',
    description: `Read a list of URLs from a file or stdin, check each concurrently (status, latency, TLS expiry), and print a table. In watch mode the checker re-runs on an interval and reports changes.

Focus: select with timers, per-request deadlines, retries with backoff, and a long-running loop that shuts down cleanly.`,
    learn: ['select over results, tickers and ctx.Done()', 'Timeouts and deadlines per request and per run', 'Retry with exponential backoff and jitter', 'Long-running goroutines that stop on signal'],
    requiredConcepts: ['l4-m12-select', 'l4-m27-timeouts-deadlines', 'l4-m26-context-cancellation', 'l4-m28-graceful-shutdown', 'l4-m14-worker-pools', 'l3-m10-http-clients', 'l3-m15-time'],
    features: ['Input from file or stdin, one URL per line', 'Concurrency limit flag', 'Per-request timeout and N retries with backoff', 'Reports status, latency and TLS certificate expiry', 'Watch mode: re-check every interval, print only changes', 'Exit code reflects overall health (useful in CI)'],
    architecture: `A checker function takes ctx and URL and returns a Check. A bounded pool runs checks. In watch mode a loop selects on a \`time.Ticker\` and \`ctx.Done()\`; a map of last-known states (owned by the loop goroutine only) drives change detection. TLS expiry comes from \`resp.TLS.PeerCertificates\`.`,
    folderStructure: `urlcheck/
├── go.mod
├── main.go
├── check/check.go
├── check/check_test.go
├── check/retry.go
└── watch/watch.go`,
    milestones: [
      { id: 'p-url-checker-m1', title: 'Single check', description: 'One URL, done well.', tasks: ['HEAD request, falling back to GET on 405', 'Measure latency with time.Since', 'Read TLS expiry from the response', 'Always close the response body'], hint: 'Construct one http.Client and reuse it; its Transport pools connections.' },
      { id: 'p-url-checker-m2', title: 'Many checks concurrently', description: 'Bounded and ordered.', tasks: ['Bound concurrency with a semaphore channel', 'Keep output in input order', 'Print an aligned table with text/tabwriter'], hint: 'Pre-allocate `results := make([]Check, len(urls))` and let goroutine i write only results[i] — no mutex needed.' },
      { id: 'p-url-checker-m3', title: 'Retries and backoff', description: 'Handle flaky endpoints.', tasks: ['Retry on network errors and 5xx only', 'Exponential backoff with jitter (math/rand/v2)', 'Stop retrying when ctx is done'], hint: 'Wait between attempts with `select { case <-time.After(d): case <-ctx.Done(): return ctx.Err() }`.' },
      { id: 'p-url-checker-m4', title: 'Watch mode', description: 'Run forever, stop gracefully.', tasks: ['Ticker-driven loop', 'Report state transitions only', 'Stop on SIGINT/SIGTERM via signal.NotifyContext', 'Stop the ticker on exit'], hint: 'Keep state in the loop goroutine; checks send results back on a channel instead of writing the map.' },
      { id: 'p-url-checker-m5', title: 'Tests', description: 'Deterministic tests for timing logic.', tasks: ['httptest servers returning 200, 500, slow responses', 'Test retries count and backoff using synctest so sleeps are virtual', 'Test timeout produces a clear error'], hint: 'A handler that sleeps longer than the client timeout is the simplest timeout test.' },
    ],
    testing: ['httptest-based checks for each status class', 'Retry/backoff tests inside synctest.Test', 'Order of output preserved', 'Race detector clean'],
    stretchGoals: ['Prometheus-style /metrics endpoint in watch mode', 'Slack/webhook notification on state change', 'YAML/JSON config per URL (expected status, max latency)'],
    evaluation: ['Never exceeds concurrency limit', 'Timeouts honored precisely', 'Clean shutdown with no leaked tickers or goroutines', 'Useful exit codes'],
    estimatedHours: 6,
  },
  {
    id: 'p-job-system',
    title: 'In-process job queue',
    tier: 'advanced',
    levelId: 'l4',
    summary: 'A job queue with priorities, retries, scheduling, persistence and graceful shutdown.',
    description: `Build an embeddable job system: producers enqueue typed jobs, a pool of workers executes them with retries and backoff, delayed jobs run at their scheduled time, and state survives a restart through a simple append-only log.

This is the concurrency capstone of Level 4. It combines nearly every primitive: channels, select, mutexes, condition-like signaling, contexts, timers and careful shutdown.`,
    learn: ['Designing a job lifecycle (queued → running → succeeded/failed/dead)', 'Priority scheduling with container/heap behind a mutex', 'Delayed execution with timers without busy-waiting', 'At-least-once semantics and idempotent handlers', 'Graceful shutdown that finishes or re-queues in-flight jobs'],
    requiredConcepts: ['l4-m14-worker-pools', 'l4-m12-select', 'l4-m18-mutex', 'l4-m20-waitgroup', 'l4-m26-context-cancellation', 'l4-m28-graceful-shutdown', 'l4-m29-concurrency-patterns', 'l3-m07-json', 'l2-m17-interfaces'],
    features: ['Register handlers by job type', 'Enqueue with priority, delay and max attempts', 'Exponential backoff retries; dead-letter list', 'Append-only JSON-lines journal replayed at startup', 'Graceful shutdown with a deadline', 'Small HTTP admin endpoint: queue depth, running, failed'],
    architecture: `- **Store**: a mutex-protected priority heap of ready jobs plus a heap of delayed jobs ordered by run time.
- **Dispatcher**: one goroutine that waits on "a job became ready" (a 1-buffered notify channel), the next delayed-job timer, and ctx.Done().
- **Workers**: N goroutines receiving jobs from the dispatcher and calling the registered Handler interface.
- **Journal**: every state transition is appended; on start, replay to rebuild state; jobs that were running are re-queued (at-least-once).`,
    folderStructure: `jobs/
├── go.mod
├── cmd/jobsd/main.go        # demo server with admin endpoint
├── jobs/
│   ├── job.go               # Job, State, Handler
│   ├── queue.go             # heaps + notify
│   ├── worker.go
│   ├── journal.go
│   ├── system.go            # public API: New, Register, Enqueue, Run, Shutdown
│   └── *_test.go
└── testdata/`,
    milestones: [
      { id: 'p-job-system-m1', title: 'Job model and handlers', description: 'Types first.', tasks: ['Define Job (ID, Type, Payload json.RawMessage, Priority, RunAt, Attempts, MaxAttempts, State)', 'Define a Handler interface with Handle(ctx, Job) error', 'Registry mapping type → handler', 'Generate IDs with the uuid package (Go 1.27) or crypto/rand.Text'], hint: 'Keep Payload as json.RawMessage so the queue never needs to know handler types.' },
      { id: 'p-job-system-m2', title: 'Priority queue and workers', description: 'Ready jobs run highest priority first.', tasks: ['Implement heap.Interface for ready jobs', 'Protect the heap with a mutex', 'Signal availability through a buffered(1) notify channel', 'Workers execute jobs and record results'], hint: 'A non-blocking send on a 1-buffered channel (`select { case ch <- struct{}{}: default: }`) coalesces many "wake up" signals into one.' },
      { id: 'p-job-system-m3', title: 'Delays and retries', description: 'Time-based scheduling.', tasks: ['Delayed heap ordered by RunAt', 'Dispatcher resets a single time.Timer to the earliest RunAt', 'Retry failed jobs with exponential backoff', 'Move jobs past MaxAttempts to a dead list'], hint: 'Since Go 1.23 `Timer.Reset` and `Stop` are safe without draining the channel, and Go 1.27 removed the old asynctimerchan behavior entirely.' },
      { id: 'p-job-system-m4', title: 'Persistence', description: 'Survive restarts.', tasks: ['Append each transition as one JSON line and fsync on a configurable cadence', 'Replay the journal at startup', 'Re-queue jobs that were running when the process died', 'Compact the journal periodically'], hint: 'Replay must be idempotent: applying the same transition twice should leave the same state.' },
      { id: 'p-job-system-m5', title: 'Graceful shutdown and admin', description: 'Operate it.', tasks: ['Shutdown(ctx): stop dispatching, wait for running jobs or ctx deadline', 'Cancel handler contexts when the deadline passes', 'HTTP admin endpoint with queue stats (JSON)', 'Wire signal.NotifyContext in cmd/jobsd'], hint: 'Two contexts: one that stops new dispatch, one passed to handlers that you cancel only when the shutdown deadline expires.' },
      { id: 'p-job-system-m6', title: 'Test under virtual time', description: 'Deterministic scheduling tests.', tasks: ['Use synctest.Test to verify delays and backoff without real sleeping', 'Test crash recovery by replaying a hand-written journal', 'Stress test with go test -race -count=50'], hint: '`synctest.Sleep` (Go 1.27) advances the bubble clock and waits for goroutines to settle in one call.' },
    ],
    testing: ['Heap ordering unit tests', 'Virtual-time tests for delays/backoff with testing/synctest', 'Journal replay tests from fixtures', 'Shutdown with in-flight jobs', 'Race detector, repeated runs'],
    stretchGoals: ['Unique jobs (dedupe key)', 'Cron-style recurring jobs', 'Per-type concurrency limits', 'Swap the journal for SQLite or PostgreSQL behind an interface (preview of L5)'],
    evaluation: ['No busy-wait loops (CPU idle when queue empty)', 'At-least-once guarantee documented and tested', 'Shutdown respects its deadline', 'Clear separation of queue, dispatcher, workers and storage'],
    estimatedHours: 14,
  },
  {
    id: 'p-image-processor',
    title: 'Concurrent image processor',
    tier: 'intermediate',
    levelId: 'l4',
    summary: 'Resize and filter a folder of images in parallel, splitting large images into tiles across cores.',
    description: `A CLI that takes a directory of JPEG/PNG images and produces thumbnails and filtered versions (grayscale, blur) using only the standard image packages.

Two levels of parallelism: across files (I/O + decode) and within a single large image (CPU-bound per-row work). You will learn where parallelism pays and where it just adds overhead.`,
    learn: ['CPU-bound parallelism and GOMAXPROCS', 'Partitioning data so goroutines never share writes', 'Combining pipeline (files) and data parallelism (tiles)', 'Profiling to find the real bottleneck'],
    requiredConcepts: ['l4-m02-concurrency-parallelism', 'l4-m06-gomaxprocs', 'l4-m16-pipelines', 'l4-m20-waitgroup', 'l4-m15-fan-in-fan-out', 'l3-m05-files', 'l3-m25-benchmarks', 'l2-m02-slices'],
    features: ['Decode JPEG and PNG via image.Decode with registered formats', 'Grayscale, box blur and nearest/bilinear resize', 'Parallel across files with a worker limit', 'Parallel within an image by row bands', 'Output directory mirrors input tree', 'Timing summary per stage'],
    architecture: `files → decode workers → transform (each splits rows into bands, one goroutine per band, joined with a WaitGroup) → encode workers → write.

Each band goroutine writes only to its own rows of the destination \`*image.RGBA\`, so no locking is needed. Reading the source image concurrently is safe because nothing writes to it.`,
    folderStructure: `imgproc/
├── go.mod
├── main.go
├── filter/
│   ├── gray.go
│   ├── blur.go
│   ├── resize.go
│   ├── parallel.go      # band splitting helper
│   └── filter_test.go
└── testdata/`,
    milestones: [
      { id: 'p-image-processor-m1', title: 'Decode, transform, encode', description: 'Sequential baseline.', tasks: ['Blank-import image/jpeg and image/png to register decoders', 'Implement grayscale over image.Image bounds', 'Encode to PNG or JPEG by extension'], hint: 'Iterate from `b.Min.Y` to `b.Max.Y`, not from 0: image bounds need not start at the origin.' },
      { id: 'p-image-processor-m2', title: 'Data parallelism', description: 'Split one image across cores.', tasks: ['Helper that splits [minY, maxY) into k bands', 'Run each band in its own goroutine', 'Verify output is byte-identical to the sequential version'], hint: 'Blur reads neighbors outside a band — that is fine because reads come from the unchanged source, writes go to the destination.' },
      { id: 'p-image-processor-m3', title: 'File pipeline', description: 'Many files at once.', tasks: ['Walk the input directory', 'Bounded workers for decode/transform/encode', 'Collect per-file errors and continue'], hint: 'Too many files decoded at once can exhaust memory; the worker limit is also a memory limit.' },
      { id: 'p-image-processor-m4', title: 'Measure and tune', description: 'Profile instead of guessing.', tasks: ['Benchmark band counts 1..2×NumCPU', 'Capture a CPU profile with -cpuprofile and inspect with go tool pprof', 'Choose defaults based on data and document them'], hint: 'Accessing pixels through the image.Image interface (At/Set) is slow; working on `*image.RGBA` Pix slices directly is a big win you will see in the profile.' },
    ],
    testing: ['Golden images in testdata compared pixel by pixel', 'Parallel and sequential outputs are identical', 'Benchmarks with b.Loop for each filter', 'Race detector clean'],
    stretchGoals: ['Use golang.org/x/image/draw for high-quality scaling', 'Watch mode that processes new files as they appear', 'Serve thumbnails over HTTP with caching'],
    evaluation: ['Deterministic outputs', 'Measured speedup with explanation', 'No shared writes between goroutines', 'Clear error reporting'],
    estimatedHours: 7,
  },

  // ===================== LEVEL 5: Backend =====================
  {
    id: 'p-production-rest-api',
    title: 'Production-style REST API',
    tier: 'advanced',
    levelId: 'l5',
    summary: 'A layered REST API on net/http and PostgreSQL with validation, auth, migrations, pagination and graceful shutdown.',
    description: `Build a "bookmarks" (or any resource you like) API the way a professional team would ship it: stdlib routing with Go 1.22 patterns, a repository layer over PostgreSQL with database/sql (pgx stdlib driver), SQL migrations, request validation, consistent JSON errors, pagination, structured logging and graceful shutdown.

This is where everything from Level 5 meets. Keep the code boring and explicit; the goal is a service you would be happy to be on call for.`,
    learn: ['Layered architecture: handler → service → repository', 'database/sql with context, transactions and pooling settings', 'Versioned SQL migrations', 'Consistent error model and HTTP status mapping', 'Middleware for logging, recovery, request IDs and auth', 'Integration testing against a real PostgreSQL'],
    requiredConcepts: ['l5-m02-rest-design', 'l5-m03-net-http', 'l5-m04-routing', 'l5-m07-middleware', 'l5-m08-validation', 'l5-m15-database-sql', 'l5-m17-connection-pooling', 'l5-m18-transactions', 'l5-m19-migrations', 'l5-m20-repository-pattern', 'l5-m28-configuration', 'l5-m30-graceful-shutdown', 'l3-m29-structured-logging'],
    features: ['CRUD with ServeMux patterns like "GET /v1/bookmarks/{id}"', 'Cursor-based pagination and filtering', 'Input validation with field-level error messages', 'Problem-details style JSON errors', 'API-key or bearer token auth middleware', 'Request ID, slog access logs, panic recovery', 'Migrations applied at startup or via a subcommand', 'Health (/healthz) and readiness (/readyz) endpoints'],
    architecture: `\`\`\`
HTTP → middleware(recover, requestID, log, auth) → handler (decode/validate/encode)
     → service (business rules) → repository interface → postgres implementation → *sql.DB
\`\`\`
Handlers know HTTP, not SQL; repositories know SQL, not HTTP. Domain errors (ErrNotFound, ErrConflict) are mapped to status codes in one place. Configuration comes from environment variables parsed once at startup into a struct.`,
    folderStructure: `bookmarks-api/
├── go.mod
├── cmd/api/main.go
├── internal/
│   ├── config/config.go
│   ├── httpapi/
│   │   ├── server.go        # routes + middleware wiring
│   │   ├── handlers.go
│   │   ├── errors.go        # domain error → status
│   │   └── middleware.go
│   ├── bookmark/
│   │   ├── bookmark.go      # domain type + validation
│   │   ├── service.go
│   │   └── repository.go    # interface
│   └── postgres/
│       ├── bookmarks.go
│       └── bookmarks_test.go
├── migrations/
│   ├── 0001_create_bookmarks.up.sql
│   └── 0001_create_bookmarks.down.sql
└── compose.yaml             # local PostgreSQL`,
    milestones: [
      { id: 'p-production-rest-api-m1', title: 'Skeleton server', description: 'Routes, JSON helpers and shutdown.', tasks: ['Config struct from env with defaults', 'ServeMux with method+path patterns and r.PathValue', 'writeJSON / readJSON helpers using http.MaxBytesReader and DisallowUnknownFields', 'http.Server with Read/Write/Idle timeouts', 'Graceful shutdown with signal.NotifyContext and Server.Shutdown'], hint: 'Never use http.ListenAndServe directly in production code: you cannot set timeouts or shut it down.' },
      { id: 'p-production-rest-api-m2', title: 'Domain and in-memory repository', description: 'Business logic before the database.', tasks: ['Bookmark type with Validate() returning field errors', 'Repository interface (Create, Get, List, Update, Delete)', 'In-memory implementation behind a mutex for tests', 'Handlers + service wired to the in-memory repo'], hint: 'Define the interface in the package that uses it (bookmark), not in postgres.' },
      { id: 'p-production-rest-api-m3', title: 'PostgreSQL', description: 'Real persistence.', tasks: ['Run PostgreSQL with Docker Compose', 'Write up/down migrations and apply them (golang-migrate or goose)', 'Implement the repository with QueryRowContext/QueryContext and $1 placeholders', 'Map sql.ErrNoRows and unique violations to domain errors', 'Tune SetMaxOpenConns, SetMaxIdleConns, SetConnMaxLifetime'], hint: 'Always `defer rows.Close()` and check `rows.Err()` after the loop.' },
      { id: 'p-production-rest-api-m4', title: 'Pagination, filtering, errors', description: 'API polish.', tasks: ['Cursor pagination (created_at, id) with a limit cap', 'Filter by tag via query params', 'Consistent error body {type, title, status, detail, errors}', 'Correct status codes: 201+Location, 204, 400, 404, 409, 422'], hint: 'Encode the cursor as base64 of the last row\'s sort key; never expose raw OFFSET for large tables.' },
      { id: 'p-production-rest-api-m5', title: 'Middleware and auth', description: 'Cross-cutting concerns.', tasks: ['Recovery middleware that logs stack and returns 500', 'Request ID middleware storing the ID in context', 'slog access log with method, path, status, duration', 'Bearer token auth middleware; compare with crypto/subtle.ConstantTimeCompare'], hint: 'Capture the status code with a small ResponseWriter wrapper; implement Unwrap so http.ResponseController still works.' },
      { id: 'p-production-rest-api-m6', title: 'Tests', description: 'Confidence at every layer.', tasks: ['Handler tests with httptest.NewRecorder and the in-memory repo', 'Repository integration tests against PostgreSQL (skip if DSN unset)', 'Each test in a transaction rolled back, or a fresh schema', 'go vet and race detector in a Makefile/CI target'], hint: 'Use `t.Skip` when `TEST_DATABASE_URL` is empty so unit tests still run everywhere.' },
    ],
    testing: ['Table-driven handler tests for every status code path', 'Integration tests for repository against real PostgreSQL', 'Migration up/down round trip test', 'Shutdown test: in-flight request completes'],
    stretchGoals: ['OpenAPI 3 spec and generated docs', 'ETag + If-None-Match support', 'Rate limiting with golang.org/x/time/rate', 'sqlc-generated queries'],
    evaluation: ['Clear layering with no SQL in handlers', 'All DB calls take a context', 'Errors consistent and documented', 'Server has timeouts and shuts down gracefully', 'Tests run in CI'],
    estimatedHours: 18,
  },
  {
    id: 'p-auth-service',
    title: 'Authentication service',
    tier: 'advanced',
    levelId: 'l5',
    summary: 'Signup, login, sessions/JWT, refresh tokens, password reset and role-based authorization.',
    description: `A standalone auth service other apps can rely on: users register, log in, receive a short-lived access token and a rotating refresh token, and can reset passwords. Protected endpoints check roles.

Security is the subject here: password hashing with bcrypt or argon2id, constant-time comparisons, token rotation and revocation, rate limiting of login attempts, and never logging secrets.`,
    learn: ['Password hashing (golang.org/x/crypto/bcrypt or argon2id) and why not SHA-256', 'Sessions vs JWT trade-offs; signing with HMAC or Ed25519', 'Refresh-token rotation and reuse detection', 'RBAC authorization middleware', 'Rate limiting login to slow brute force', 'Security-focused testing'],
    requiredConcepts: ['l5-m09-authentication', 'l5-m10-jwt-sessions', 'l5-m11-authorization', 'l5-m12-password-hashing', 'l5-m26-rate-limiting', 'l5-m15-database-sql', 'l5-m18-transactions', 'l5-m07-middleware', 'l5-m29-env-vars'],
    features: ['POST /v1/signup, /v1/login, /v1/refresh, /v1/logout', 'Access JWT (15 min) + opaque refresh token (stored hashed)', 'Refresh rotation with reuse detection revoking the whole family', 'Password reset via single-use, expiring token', 'Roles (user, admin) with an authorization middleware', 'Per-IP and per-account login rate limits', 'Audit log of security events'],
    architecture: `HTTP API → auth service → user store + token store (PostgreSQL). Access tokens are verified statelessly with a public key or shared secret; refresh tokens are random (crypto/rand), only their SHA-256 hash is stored, keyed by family ID. Signing keys come from environment/secret files, never from source.`,
    folderStructure: `authsvc/
├── go.mod
├── cmd/authsvc/main.go
├── internal/
│   ├── auth/
│   │   ├── service.go
│   │   ├── password.go
│   │   ├── tokens.go
│   │   └── *_test.go
│   ├── store/postgres.go
│   ├── httpapi/
│   │   ├── handlers.go
│   │   └── middleware.go    # Authenticate, RequireRole, RateLimit
│   └── config/config.go
└── migrations/`,
    milestones: [
      { id: 'p-auth-service-m1', title: 'Users and passwords', description: 'Registration and verification.', tasks: ['users table with unique lower(email)', 'Hash with bcrypt (or argon2id) on signup', 'Login compares with the library compare function', 'Return the same error for unknown email and wrong password'], hint: 'To avoid a timing oracle on unknown emails, compare against a dummy hash when the user is not found.' },
      { id: 'p-auth-service-m2', title: 'Access tokens', description: 'Stateless verification.', tasks: ['Issue a signed JWT (github.com/golang-jwt/jwt/v5) with sub, role, exp, iat', 'Authenticate middleware validates signature, algorithm and expiry', 'Store claims in request context via a typed key'], hint: 'Pin the expected signing method when parsing; never accept "none" or a different algorithm than the one you issue.' },
      { id: 'p-auth-service-m3', title: 'Refresh tokens', description: 'Long sessions done safely.', tasks: ['Generate 32 random bytes, return base64url, store only the hash', 'Rotate on each refresh inside a transaction', 'Detect reuse of a rotated token and revoke the family', 'Logout revokes the current family'], hint: 'Use `SELECT ... FOR UPDATE` inside the refresh transaction so two concurrent refreshes cannot both succeed.' },
      { id: 'p-auth-service-m4', title: 'Authorization and rate limiting', description: 'Who can do what, and how often.', tasks: ['RequireRole middleware returning 403 vs 401 correctly', 'Per-IP token bucket with golang.org/x/time/rate', 'Per-account lockout/backoff after repeated failures'], hint: '401 = we do not know who you are; 403 = we know, and the answer is no.' },
      { id: 'p-auth-service-m5', title: 'Password reset and audit', description: 'Account recovery.', tasks: ['Single-use reset token with 30-minute expiry, stored hashed', 'Reset revokes all refresh tokens', 'Audit events via slog (never log passwords or tokens)'], hint: 'Add a slog.LogValuer on secret types so they always log as "[REDACTED]".' },
      { id: 'p-auth-service-m6', title: 'Security tests', description: 'Attack your own service.', tasks: ['Tests for expired, tampered and wrong-algorithm tokens', 'Refresh reuse test', 'Rate-limit test', 'Run govulncheck'], hint: 'Flip one byte of a valid token\'s signature: verification must fail.' },
    ],
    testing: ['Unit tests for hashing, token issue/verify', 'Handler tests for each auth flow', 'Integration tests for refresh rotation with PostgreSQL', 'Negative tests: tampered/expired tokens, brute force'],
    stretchGoals: ['TOTP two-factor auth', 'OAuth2 login via golang.org/x/oauth2', 'JWKS endpoint with key rotation', 'Email verification flow'],
    evaluation: ['No plaintext secrets stored or logged', 'Correct 401/403 semantics', 'Refresh reuse detection works', 'Rate limits enforced', 'govulncheck clean'],
    estimatedHours: 16,
  },
  {
    id: 'p-url-shortener-analytics',
    title: 'URL shortener with analytics',
    tier: 'advanced',
    levelId: 'l5',
    summary: 'Short links backed by PostgreSQL, Redis caching, asynchronous click analytics and rate limiting.',
    description: `Extend the Level 3 shortener into a service that could take real traffic: redirects served from a Redis cache, click events recorded asynchronously and aggregated, per-user link management, and abuse protection.

The key lesson is separating the hot path (redirect: must be fast and never block on analytics) from the cold path (analytics: batched, eventually consistent).`,
    learn: ['Cache-aside with Redis and cache invalidation', 'Asynchronous event recording with buffered channels and batching', 'Aggregation queries in PostgreSQL', 'Rate limiting create endpoints', 'Load testing a hot path'],
    requiredConcepts: ['l5-m21-caching', 'l5-m22-redis', 'l5-m23-background-jobs', 'l5-m26-rate-limiting', 'l5-m15-database-sql', 'l5-m04-routing', 'l4-m14-worker-pools', 'l5-m30-graceful-shutdown'],
    features: ['POST /v1/links (custom or generated code)', 'GET /{code} → 302 redirect', 'Redis cache for code → URL with TTL', 'Click events (time, referrer, user agent, country placeholder) batched to PostgreSQL', 'GET /v1/links/{code}/stats with daily counts', 'Rate limit on link creation; URL validation and blocklist'],
    architecture: `Redirect handler: Redis GET → on miss, PostgreSQL → populate cache → enqueue click event (non-blocking send; drop and count if the buffer is full) → 302.

Analytics writer: a goroutine reads events, batches up to N or T milliseconds, and inserts in one statement or COPY. On shutdown, flush the remaining batch before exit.`,
    folderStructure: `shorty/
├── go.mod
├── cmd/shorty/main.go
├── internal/
│   ├── links/      # domain, code generation, validation
│   ├── store/      # postgres repo
│   ├── cache/      # redis cache-aside
│   ├── analytics/  # event buffer + batch writer
│   └── httpapi/
├── migrations/
└── compose.yaml    # postgres + redis`,
    milestones: [
      { id: 'p-url-shortener-analytics-m1', title: 'Core service on PostgreSQL', description: 'Create and redirect.', tasks: ['links table with unique code', 'Code generation (base62 from crypto/rand) with collision retry', 'Create and redirect handlers', 'Validate URLs with net/url (scheme http/https only)'], hint: 'Let the unique constraint detect collisions; retry on that specific error rather than checking first.' },
      { id: 'p-url-shortener-analytics-m2', title: 'Redis cache', description: 'Fast redirects.', tasks: ['Connect with github.com/redis/go-redis/v9', 'Cache-aside on redirect with TTL', 'Invalidate on update/delete', 'Fall back to DB if Redis is down (log, do not fail)'], hint: 'Cache negative lookups briefly too, or a flood of unknown codes will hammer PostgreSQL.' },
      { id: 'p-url-shortener-analytics-m3', title: 'Async analytics', description: 'Never slow down a redirect.', tasks: ['Buffered event channel with non-blocking enqueue', 'Batch writer flushing by size or ticker', 'Counter of dropped events exposed on /debug/vars (expvar)', 'Flush on graceful shutdown'], hint: 'The writer loop is a `select` over the events channel, a ticker, and ctx.Done().' },
      { id: 'p-url-shortener-analytics-m4', title: 'Stats API', description: 'Aggregate clicks.', tasks: ['Daily counts with date_trunc and GROUP BY', 'Top referrers', 'Only the link owner can see stats'], hint: 'Add an index on (link_id, clicked_at) before you write the query; check it with EXPLAIN.' },
      { id: 'p-url-shortener-analytics-m5', title: 'Protection and load test', description: 'Prepare for the internet.', tasks: ['Rate limit creation per API key', 'Blocklist of domains', 'Load test the redirect with a tool like k6 or hey and record p50/p99', 'Profile with net/http/pprof under load'], hint: 'Compare p99 with the cache on vs off; write the numbers in the README.' },
    ],
    testing: ['Unit tests for code generation and validation', 'Cache tests against a real Redis (or skipped)', 'Batch writer tests with a fake repository and synctest for ticker flushing', 'End-to-end redirect test with httptest'],
    stretchGoals: ['Use Redis INCR for real-time counters', 'GeoIP lookup for countries', 'QR code generation', 'Expiring links'],
    evaluation: ['Redirect never blocks on analytics', 'Graceful degradation without Redis', 'No lost events on clean shutdown', 'Measured latency numbers'],
    estimatedHours: 14,
  },
  {
    id: 'p-task-backend',
    title: 'Task management backend',
    tier: 'advanced',
    levelId: 'l5',
    summary: 'Multi-user projects and tasks with authorization, transactions, background jobs and API docs.',
    description: `The backend for a team to-do app (think a tiny Trello): workspaces, members with roles, projects, tasks with assignees and due dates, comments, and reminder emails sent by background jobs.

The domain has real relationships and permissions, which forces careful transaction boundaries and authorization checks on every query.`,
    learn: ['Relational modeling with foreign keys and indexes', 'Authorization scoped by tenant/workspace in every query', 'Transactions spanning multiple writes', 'Background jobs for reminders with retries', 'Documenting an API with OpenAPI'],
    requiredConcepts: ['l5-m02-rest-design', 'l5-m11-authorization', 'l5-m13-sql', 'l5-m14-postgresql', 'l5-m18-transactions', 'l5-m20-repository-pattern', 'l5-m23-background-jobs', 'l5-m27-api-docs', 'l5-m08-validation'],
    features: ['Workspaces with owner/admin/member roles', 'Projects, tasks (status, priority, assignee, due date), comments', 'Moving a task between columns with ordered positions', 'Due-date reminder jobs', 'Activity feed per project', 'OpenAPI document served at /openapi.yaml'],
    architecture: `Handlers extract the authenticated user; services check membership and role through a policy function; repositories always filter by workspace_id. Multi-step operations (move task + write activity entry) run in one transaction via a \`WithTx(ctx, func(tx) error)\` helper. A job runner (the L4 job system or a jobs table polled with \`FOR UPDATE SKIP LOCKED\`) sends reminders.`,
    folderStructure: `taskd/
├── go.mod
├── cmd/taskd/main.go
├── internal/
│   ├── workspace/
│   ├── task/
│   ├── policy/          # authorization rules
│   ├── postgres/        # repos + WithTx
│   ├── jobs/            # reminder worker
│   └── httpapi/
├── api/openapi.yaml
└── migrations/`,
    milestones: [
      { id: 'p-task-backend-m1', title: 'Schema', description: 'Model the domain.', tasks: ['Tables: users, workspaces, memberships, projects, tasks, comments, activity', 'Foreign keys with ON DELETE behavior chosen deliberately', 'Indexes for the queries you will run'], hint: 'Write the five most common queries first, then design indexes for them.' },
      { id: 'p-task-backend-m2', title: 'Authorization', description: 'Every request is scoped.', tasks: ['Policy functions like CanEditTask(member, task)', 'Repositories take workspace ID and always filter by it', 'Tests proving a user cannot read another workspace'], hint: 'Return 404, not 403, for resources in workspaces the user cannot see — do not leak existence.' },
      { id: 'p-task-backend-m3', title: 'Transactions', description: 'Consistent multi-step writes.', tasks: ['WithTx helper that commits or rolls back (defer Rollback is safe after Commit)', 'Move task + reorder positions + activity entry atomically', 'Handle serialization failures with a retry'], hint: '`defer tx.Rollback()` right after BeginTx; after a successful Commit, Rollback returns sql.ErrTxDone, which you ignore.' },
      { id: 'p-task-backend-m4', title: 'Reminder jobs', description: 'Work outside the request.', tasks: ['jobs table claimed with SELECT ... FOR UPDATE SKIP LOCKED', 'Worker loop with backoff on failure', 'Fake email sender behind an interface'], hint: 'SKIP LOCKED lets several worker processes poll the same table without double-processing.' },
      { id: 'p-task-backend-m5', title: 'API docs and polish', description: 'Make it consumable.', tasks: ['Write openapi.yaml covering all endpoints', 'Serve it and validate examples against it in a test', 'Consistent pagination across list endpoints'], hint: 'Spec-first or code-first are both fine; what matters is a test that fails when they drift.' },
    ],
    testing: ['Policy unit tests (table of role × action)', 'Repository integration tests with PostgreSQL', 'Transaction rollback tests', 'Job worker tests with fake sender'],
    stretchGoals: ['WebSocket push of task updates', 'Full-text search on tasks with PostgreSQL tsvector', 'Soft deletes with restore'],
    evaluation: ['No cross-tenant data access', 'Atomic multi-step operations', 'Jobs retried and idempotent', 'Accurate API docs'],
    estimatedHours: 16,
  },
  {
    id: 'p-notification-service',
    title: 'Real-time notification service',
    tier: 'advanced',
    levelId: 'l5',
    summary: 'Push notifications to connected clients over WebSockets, fanned out through Redis pub/sub.',
    description: `Services publish notifications ("order shipped", "new comment") to an HTTP endpoint or a queue; connected browser clients receive them instantly over WebSockets; offline users get them from an inbox when they reconnect.

You will manage thousands of long-lived connections, each with its own goroutines, and fan messages out across multiple service instances through Redis.`,
    learn: ['WebSocket lifecycle: upgrade, read/write pumps, ping/pong, close', 'A hub that maps users to connections safely', 'Horizontal fan-out with Redis pub/sub', 'Backpressure for slow clients', 'Persisting an inbox for offline delivery'],
    requiredConcepts: ['l5-m25-websockets', 'l5-m22-redis', 'l5-m24-message-queues', 'l5-m09-authentication', 'l4-m12-select', 'l4-m18-mutex', 'l4-m28-graceful-shutdown', 'l5-m15-database-sql'],
    features: ['GET /ws upgrades authenticated clients (token in header or first message)', 'POST /v1/notify for internal publishers (service token)', 'Per-user and per-topic channels', 'Inbox stored in PostgreSQL; unread count; mark as read', 'Redis pub/sub so any instance can deliver to any user', 'Slow-client protection with bounded send buffers'],
    architecture: `Each connection has a read goroutine and a write goroutine with a buffered send channel. A Hub (mutex-protected map userID → set of conns) delivers locally. Publishers write to PostgreSQL (inbox) and publish to Redis; every instance subscribes and delivers to its local connections. If a client's buffer is full, the hub drops the connection rather than blocking everyone.`,
    folderStructure: `notifyd/
├── go.mod
├── cmd/notifyd/main.go
├── internal/
│   ├── hub/        # connection registry, delivery
│   ├── ws/         # upgrade, read/write pumps
│   ├── inbox/      # postgres store
│   ├── bus/        # redis pub/sub adapter
│   └── httpapi/
├── web/demo.html   # minimal client
└── compose.yaml`,
    milestones: [
      { id: 'p-notification-service-m1', title: 'Single-instance WebSockets', description: 'Connect and echo.', tasks: ['Upgrade with github.com/coder/websocket or github.com/gorilla/websocket', 'Separate read and write goroutines per connection', 'Ping/pong heartbeat and read deadlines', 'Clean close on either side'], hint: 'Only one goroutine may write to a connection at a time — that is why the write pump owns writes.' },
      { id: 'p-notification-service-m2', title: 'Hub and auth', description: 'Route messages to users.', tasks: ['Authenticate before registering in the hub', 'Hub register/unregister/deliver under a mutex', 'Bounded per-connection send channel; disconnect slow clients'], hint: 'Never hold the hub lock while doing a blocking send; use a non-blocking select with default.' },
      { id: 'p-notification-service-m3', title: 'Inbox persistence', description: 'Nothing is lost while offline.', tasks: ['notifications table with user_id, read_at', 'Publish writes the inbox, then delivers', 'On connect, send unread items', 'Mark-as-read endpoint'], hint: 'Give each notification an ID so clients can dedupe if they receive it both live and from the inbox.' },
      { id: 'p-notification-service-m4', title: 'Scale out with Redis', description: 'Multiple instances.', tasks: ['Publish to a Redis channel after inbox write', 'Each instance subscribes and delivers locally', 'Run two instances behind a simple proxy and test cross-instance delivery'], hint: 'Redis pub/sub is fire-and-forget; that is acceptable here because the inbox is the source of truth.' },
      { id: 'p-notification-service-m5', title: 'Operate it', description: 'Shutdown and metrics.', tasks: ['Graceful shutdown sends close frames to all clients', 'Expose active connections and dropped messages via expvar', 'Load test with many simulated clients'], hint: 'http.Server.Shutdown does not wait for hijacked (WebSocket) connections; use Server.RegisterOnShutdown to close them yourself.' },
    ],
    testing: ['Hub unit tests with fake connections', 'End-to-end WebSocket test with httptest.NewServer', 'Slow-client test proves others are not blocked', 'Race detector clean'],
    stretchGoals: ['Server-Sent Events fallback', 'Redis Streams for at-least-once fan-out', 'Per-topic subscriptions with wildcards', 'Presence (who is online)'],
    evaluation: ['No goroutine leak per disconnected client', 'Slow clients cannot stall delivery', 'Cross-instance delivery works', 'Offline users receive missed notifications'],
    estimatedHours: 16,
  },

  // ===================== LEVEL 6: Advanced Go =====================
  {
    id: 'p-task-scheduler',
    title: 'Concurrent task scheduler with DAG dependencies',
    tier: 'advanced',
    levelId: 'l6',
    summary: 'Execute a dependency graph of tasks with maximal parallelism, then profile and optimize it.',
    description: `Build a scheduler (like a tiny build system) that reads tasks and their dependencies, validates the graph, and runs tasks as soon as their dependencies finish, using a bounded number of workers.

Level 6 twist: you will profile it under thousands of tiny tasks, find allocation and lock contention hot spots, and optimize using what you learned about escape analysis, allocation and the memory model.`,
    learn: ['Topological scheduling and cycle detection', 'Lock contention analysis with mutex/block profiles', 'Reducing allocations (escape analysis, pooling, preallocation)', 'Reasoning with the Go memory model (happens-before)', 'Execution tracing to see scheduler behavior'],
    requiredConcepts: ['l6-m01-memory-model', 'l6-m03-escape-analysis', 'l6-m06-allocation', 'l6-m11-pprof', 'l6-m12-execution-tracing', 'l6-m26-advanced-concurrency', 'l4-m14-worker-pools', 'l3-m25-benchmarks'],
    features: ['Task graph defined in JSON or Go API', 'Cycle detection with a clear error path', 'Run with max parallelism N; fail-fast or continue-on-error modes', 'Per-task timeout and cancellation of dependents on failure', 'Critical-path and timing report', 'Benchmarks for 10k-node graphs'],
    architecture: `Precompute in-degree for each node. Ready nodes go to a channel consumed by workers; when a task completes, the scheduler (a single goroutine owning the counters) decrements dependents' in-degrees and enqueues those reaching zero. Keeping counters owned by one goroutine avoids locks; an alternative atomic-counter design is benchmarked against it.`,
    folderStructure: `dagrun/
├── go.mod
├── cmd/dagrun/main.go
├── dag/
│   ├── graph.go       # build + validate
│   ├── schedule.go    # executor
│   ├── report.go
│   ├── *_test.go
│   └── bench_test.go
└── testdata/graphs/`,
    milestones: [
      { id: 'p-task-scheduler-m1', title: 'Graph and validation', description: 'Correct structure.', tasks: ['Parse tasks and edges', 'Detect unknown dependencies', 'Detect cycles with DFS colors and report the cycle path', 'Topological order for a sequential run'], hint: 'Three colors (white/gray/black): reaching a gray node means you found a back edge, i.e. a cycle.' },
      { id: 'p-task-scheduler-m2', title: 'Parallel executor', description: 'Maximal safe parallelism.', tasks: ['In-degree counting and ready channel', 'Bounded workers', 'Fail-fast mode cancels the context for all pending tasks', 'Continue mode skips only dependents of failed tasks'], hint: 'Have workers report completion to the scheduler goroutine instead of touching shared counters.' },
      { id: 'p-task-scheduler-m3', title: 'Profile', description: 'Find the costs.', tasks: ['Benchmark 10k no-op tasks with -benchmem', 'Capture CPU, heap, mutex and block profiles', 'Record an execution trace and inspect with go tool trace', 'Write down the top three costs'], hint: 'Mutex and block profiling are off by default; enable them with runtime.SetMutexProfileFraction and runtime.SetBlockProfileRate in the benchmark.' },
      { id: 'p-task-scheduler-m4', title: 'Optimize', description: 'Change one thing at a time.', tasks: ['Check escapes with go build -gcflags=-m', 'Preallocate slices and index nodes by int instead of string', 'Try an atomic in-degree design and compare', 'Compare results with benchstat'], hint: 'Replacing map[string]*Node lookups on the hot path with []Node indexed by int often halves allocations.' },
      { id: 'p-task-scheduler-m5', title: 'Report', description: 'Explain results.', tasks: ['Compute the critical path', 'Print per-task timings and total parallel efficiency', 'Document before/after benchmark numbers'], hint: 'The critical path is the longest path weighted by duration — compute it in topological order.' },
    ],
    testing: ['Graph validation table tests (cycles, missing deps)', 'Ordering property: no task starts before its dependencies finish', 'Cancellation tests', 'Benchmarks with -benchmem; race detector'],
    stretchGoals: ['Incremental runs with content hashing (skip unchanged tasks)', 'Distributed execution over RPC', 'Live TUI progress'],
    evaluation: ['Correct dependency ordering under -race', 'Profiles and benchmarks backing every optimization', 'Clear explanation of happens-before edges in the design'],
    estimatedHours: 14,
  },
  {
    id: 'p-high-perf-http',
    title: 'High-performance HTTP API',
    tier: 'advanced',
    levelId: 'l6',
    summary: 'Take a JSON API from naive to fast with profiling, allocation work, caching and tuned servers.',
    description: `Start with a deliberately straightforward key-value/catalog HTTP API, establish a load-test baseline, then improve throughput and tail latency step by step, proving each change with profiles and benchmarks.

Performance work in Go is mostly about allocation, contention and I/O. This project makes you measure all three, and teaches you to stop when the numbers say you are done.`,
    learn: ['Load testing and reading latency percentiles', 'CPU/heap profiling of a live server via net/http/pprof', 'Allocation reduction (buffers, sync.Pool, avoiding interface boxing)', 'Sharded locks vs sync.Map vs RWMutex trade-offs', 'Profile-guided optimization (PGO) with default.pgo', 'GC tuning with GOGC and GOMEMLIMIT'],
    requiredConcepts: ['l6-m09-cpu-profiling', 'l6-m10-memory-profiling', 'l6-m11-pprof', 'l6-m13-optimization', 'l6-m05-gc-internals', 'l6-m06-allocation', 'l6-m22-compiler-optimizations', 'l6-m26-advanced-concurrency', 'l5-m03-net-http'],
    features: ['GET/PUT/DELETE items, batch GET, list with prefix', 'In-memory store with optional snapshot to disk', 'ETag responses and gzip for large bodies', '/debug/pprof on a separate admin port', 'Benchmark and load-test scripts with recorded results', 'PGO build using a production-like profile'],
    architecture: `Version 1: map + RWMutex, encoding/json, one handler per route. Later versions: N-way sharded store keyed by maphash, pooled buffers for encoding, precomputed responses for hot keys, tuned http.Server timeouts and MaxHeaderBytes. pprof served only on a localhost admin listener.`,
    folderStructure: `fastkv/
├── go.mod
├── cmd/fastkv/main.go
├── internal/
│   ├── store/          # v1 + sharded implementation
│   ├── api/            # handlers
│   └── admin/          # pprof + expvar on admin port
├── bench/
│   ├── store_bench_test.go
│   └── load.js         # k6 script (or hey commands in README)
├── default.pgo
└── RESULTS.md`,
    milestones: [
      { id: 'p-high-perf-http-m1', title: 'Baseline', description: 'Correct and measured.', tasks: ['Implement v1 API with tests', 'Load test: record RPS, p50, p99, allocations/request', 'Expose pprof on an admin port bound to localhost'], hint: 'Import net/http/pprof for side effects but mount it on a separate ServeMux so it is never on the public listener.' },
      { id: 'p-high-perf-http-m2', title: 'CPU profile', description: 'Where does time go?', tasks: ['Capture 30s CPU profile under load', 'Inspect with go tool pprof -http', 'Fix the top hot spot and re-measure'], hint: 'Look at the flame graph for encoding/json reflection and fmt calls on the hot path.' },
      { id: 'p-high-perf-http-m3', title: 'Allocations and GC', description: 'Less garbage, less GC.', tasks: ['Heap profile with -sample_index=alloc_space', 'Pool encoding buffers with sync.Pool', 'Check escapes with -gcflags=-m on hot functions', 'Experiment with GOGC and GOMEMLIMIT; record effects'], hint: 'Reset a pooled bytes.Buffer before reuse and do not put very large buffers back, or the pool pins memory.' },
      { id: 'p-high-perf-http-m4', title: 'Contention', description: 'Scale across cores.', tasks: ['Mutex profile under write-heavy load', 'Implement a sharded store; benchmark vs RWMutex and sync.Map', 'Pick per workload and document why'], hint: 'sync.Map shines for keys written once and read many times; mixed writes usually favor sharding.' },
      { id: 'p-high-perf-http-m5', title: 'PGO and wrap-up', description: 'Let the compiler help.', tasks: ['Collect a representative CPU profile as default.pgo in the main package', 'Rebuild and compare with benchstat', 'Write RESULTS.md with all before/after numbers'], hint: 'go build picks up default.pgo in the main package directory automatically (-pgo=auto).' },
    ],
    testing: ['Functional tests stay green after every optimization', 'Microbenchmarks with -benchmem and benchstat comparisons', 'Load-test results recorded per version', 'Race detector on the sharded store'],
    stretchGoals: ['Try encoding/json/v2 (Go 1.27) and compare', 'HTTP/2 cleartext (h2c) vs HTTP/1.1 comparison', 'Persist with a write-ahead log', 'Flight recorder (runtime/trace.FlightRecorder) capturing slow requests'],
    evaluation: ['Every change justified by a profile', 'p99 improved with numbers shown', 'No correctness regressions', 'pprof not publicly exposed'],
    estimatedHours: 14,
  },
  {
    id: 'p-di-framework',
    title: 'Dependency injection container',
    tier: 'advanced',
    levelId: 'l6',
    summary: 'A small DI container using reflection and generics, compared with a code-generated alternative.',
    description: `Build a dependency injection container: register constructor functions, resolve a type, and the container calls constructors in dependency order, detecting cycles and missing providers. Then build the same wiring with code generation and compare.

The point is to understand reflection deeply (reflect.Type, Func calls, type identity) and the real trade-offs behind "Go prefers explicit wiring".`,
    learn: ['reflect.Type/Value, calling functions via reflection', 'Generics as a typed facade over reflection (reflect.TypeFor)', 'Graph resolution and cycle detection', 'Lifecycle management (singletons, cleanup order)', 'Code generation with go generate and text/template as an alternative'],
    requiredConcepts: ['l6-m16-reflection-internals', 'l6-m25-advanced-generics', 'l6-m30-code-generation', 'l6-m15-interface-internals', 'l3-m18-reflection', 'l7-m05-dependency-inversion', 'l2-m17-interfaces'],
    features: ['Provide(constructor) where constructors are func(deps...) (T, error)', 'Resolve[T](c) typed generic helper', 'Singleton and transient scopes', 'Cycle and missing-dependency errors with readable paths', 'Close() runs cleanups in reverse creation order', 'Codegen mode that emits plain Go wiring code'],
    architecture: `Providers are indexed by output reflect.Type. Resolution walks constructor parameter types recursively with a visiting set for cycle detection, caching singletons. \`Resolve[T]\` uses \`reflect.TypeFor[T]()\` to look up the provider and type-asserts the result. The generator inspects the same provider list and writes a wire_gen.go with explicit calls.`,
    folderStructure: `di/
├── go.mod
├── container.go
├── resolve.go
├── container_test.go
├── example_test.go
├── cmd/digen/main.go     # code generator
└── examples/app/
    ├── providers.go
    └── wire_gen.go       # generated`,
    milestones: [
      { id: 'p-di-framework-m1', title: 'Provider registry', description: 'Validate constructors at registration.', tasks: ['Accept any; check Kind() == reflect.Func', 'Allow results (T) or (T, error)', 'Index by output type; reject duplicates'], hint: '`reflect.TypeFor[error]()` gives you the error interface type to compare the second result against.' },
      { id: 'p-di-framework-m2', title: 'Resolution', description: 'Build the graph lazily.', tasks: ['Recursively resolve parameters', 'Call constructors with reflect.Value.Call', 'Cache singletons', 'Report cycles as A → B → A'], hint: 'Keep a stack (slice) of types currently being resolved; a type already on the stack is a cycle.' },
      { id: 'p-di-framework-m3', title: 'Typed API and lifecycle', description: 'Ergonomics and cleanup.', tasks: ['Resolve[T] generic function', 'Constructors may also return a cleanup func()', 'Close runs cleanups in reverse order'], hint: 'Generic methods arrived in Go 1.27, but a top-level generic function Resolve[T](c *Container) keeps the API familiar; try both and decide.' },
      { id: 'p-di-framework-m4', title: 'Code generation', description: 'Same wiring, zero reflection at runtime.', tasks: ['digen reads provider names from a config or go/types analysis', 'Emit wire_gen.go with text/template and go/format', 'Hook into //go:generate'], hint: 'Run the output through go/format.Source so generated code is gofmt-clean.' },
      { id: 'p-di-framework-m5', title: 'Compare', description: 'Make a recommendation.', tasks: ['Benchmark reflective vs generated resolution', 'Compare error messages and compile-time safety', 'Write a short "when to use which" section'], hint: 'Note which errors each approach reports at compile time vs at startup.' },
    ],
    testing: ['Table tests for invalid providers', 'Cycle and missing dependency tests', 'Cleanup order test', 'Golden test for generated code'],
    stretchGoals: ['Interface binding (provide concrete, resolve interface)', 'Named/qualified providers', 'Request-scoped containers for HTTP'],
    evaluation: ['Clear, actionable error messages', 'No panics on user mistakes', 'Honest comparison with manual wiring'],
    estimatedHours: 12,
  },
  {
    id: 'p-logging-library',
    title: 'Structured logging library',
    tier: 'advanced',
    levelId: 'l6',
    summary: 'A fast slog.Handler with sampling, redaction and async output, benchmarked for zero allocations.',
    description: `Rather than writing a logger from scratch, write custom handlers for log/slog — the standard structured logging API since Go 1.21: a compact, allocation-conscious JSON handler, a sampling wrapper, a redaction middleware and an async buffered writer.

You will learn the slog.Handler contract (Enabled, Handle, WithAttrs, WithGroup) and how to make a hot path allocation-free.`,
    learn: ['The slog.Handler interface and its concurrency requirements', 'Pre-formatting attributes in WithAttrs for speed', 'Zero-allocation encoding techniques and AllocsPerRun tests', 'Async I/O with bounded buffers and flush on shutdown', 'Using testing/slogtest to verify handler correctness'],
    requiredConcepts: ['l3-m29-structured-logging', 'l6-m06-allocation', 'l6-m03-escape-analysis', 'l6-m13-optimization', 'l4-m18-mutex', 'l2-m17-interfaces', 'l3-m25-benchmarks'],
    features: ['JSON handler compatible with slog semantics (groups, attrs, levels)', 'Sampling handler: first N per message per second, then 1/M', 'Redaction handler by key name or by type (LogValuer)', 'Async writer with bounded queue and drop counter', 'Context-aware: pulls trace/request IDs from context', 'Passes testing/slogtest'],
    architecture: `Handlers compose like middleware: \`slog.New(redact(sample(async(jsonHandler))))\`. WithAttrs pre-encodes attributes into a byte prefix shared by derived handlers. Encoding appends into pooled []byte buffers and writes once per record under a mutex (or into the async queue).`,
    folderStructure: `fastlog/
├── go.mod
├── json.go
├── json_test.go
├── sample.go
├── redact.go
├── async.go
├── slogtest_test.go
└── bench_test.go`,
    milestones: [
      { id: 'p-logging-library-m1', title: 'JSON handler', description: 'Correct first.', tasks: ['Implement Enabled, Handle, WithAttrs, WithGroup', 'Handle groups, nested groups and empty groups per slog rules', 'Pass testing/slogtest.TestHandler'], hint: 'Read the "Writing a handler" guide in the log/slog package docs and the slogtest package docs; slogtest encodes the exact rules.' },
      { id: 'p-logging-library-m2', title: 'Make it fast', description: 'Allocation budget: zero per record for common types.', tasks: ['Append-style encoding (strconv.AppendInt, etc.)', 'Pool buffers with sync.Pool', 'Pre-encode WithAttrs output', 'Assert allocations with testing.AllocsPerRun'], hint: 'Benchmark against slog.NewJSONHandler; your goal is to understand where it allocates, not just beat it.' },
      { id: 'p-logging-library-m3', title: 'Sampling and redaction', description: 'Wrapper handlers.', tasks: ['Sampling keyed by level+message with per-second windows', 'Redact keys like password, token, authorization', 'Respect slog.LogValuer'], hint: 'Wrapper handlers must forward WithAttrs/WithGroup to the inner handler and wrap the result again.' },
      { id: 'p-logging-library-m4', title: 'Async output', description: 'Do not block the caller on I/O.', tasks: ['Bounded channel of encoded records', 'Writer goroutine with batching', 'Drop counter when full', 'Close/Flush with a timeout'], hint: 'Copy the encoded bytes before enqueueing — the pooled buffer will be reused immediately.' },
    ],
    testing: ['testing/slogtest conformance', 'AllocsPerRun assertions', 'Concurrent logging under -race', 'Benchmarks vs slog.NewJSONHandler'],
    stretchGoals: ['OpenTelemetry trace ID extraction', 'Log rotation writer', 'Pretty console handler with colors for development'],
    evaluation: ['slogtest passes', 'Measured allocations and throughput', 'No data races; no lost records on Close'],
    estimatedHours: 10,
  },
  {
    id: 'p-dev-cli',
    title: 'Developer CLI with static analysis',
    tier: 'advanced',
    levelId: 'l6',
    summary: 'A multi-command developer tool with a custom go/analysis checker, code generation and cross-platform releases.',
    description: `Build "gx", a developer CLI for Go projects: subcommands to scaffold packages, run a custom static-analysis check, generate code (e.g. String methods for enums), and report module/build info. Release it for multiple OS/architectures with version info stamped at link time.

This project ties together the tooling half of Level 6: go/ast, go/types, analysis, code generation, build constraints, cross-compilation and linker flags.`,
    learn: ['Subcommand CLIs with the flag package (FlagSet per command)', 'Parsing and type-checking Go code with go/parser and go/types', 'Writing an analyzer with golang.org/x/tools/go/analysis', 'Generating code with text/template + go/format', 'Cross-compiling with GOOS/GOARCH and stamping versions with -ldflags -X', 'Reading build info with runtime/debug.ReadBuildInfo'],
    requiredConcepts: ['l6-m28-custom-tooling', 'l6-m29-cli-tools', 'l6-m30-code-generation', 'l6-m18-build-constraints', 'l6-m19-cross-compilation', 'l6-m23-linker', 'l6-m14-compiler-fundamentals'],
    features: ['gx new <pkg>: scaffold package + test file', 'gx lint: custom analyzer (e.g. forbid fmt.Print in non-main packages)', 'gx enum <Type>: generate String() and Parse functions', 'gx version: version, commit and Go version from build info', 'Shell completion script output', 'Release builds for linux/darwin/windows × amd64/arm64'],
    architecture: `main.go dispatches to commands via a map of name → command (each with its own flag.FlagSet). The analyzer lives in its own package so it can run both inside gx and under go vet -vettool or singlechecker. Generators load packages with golang.org/x/tools/go/packages and walk go/types objects.`,
    folderStructure: `gx/
├── go.mod
├── main.go
├── internal/
│   ├── cli/          # command registry, help
│   ├── scaffold/
│   ├── enumgen/
│   └── version/
├── analyzers/noprint/
│   ├── noprint.go
│   ├── noprint_test.go
│   └── testdata/src/a/a.go
└── scripts/release.sh`,
    milestones: [
      { id: 'p-dev-cli-m1', title: 'Command framework', description: 'A pleasant CLI.', tasks: ['Command registry with per-command flag.FlagSet', 'Consistent help and exit codes', 'gx version using debug.ReadBuildInfo and an -X stamped variable'], hint: 'Stamp with `go build -ldflags "-X main.version=v1.2.3"`; the variable must be a package-level string, not a constant.' },
      { id: 'p-dev-cli-m2', title: 'Scaffolding', description: 'Templates on disk.', tasks: ['Embed templates with //go:embed', 'Render with text/template', 'Refuse to overwrite existing files without -force'], hint: 'embed.FS + template.ParseFS keeps the binary self-contained.' },
      { id: 'p-dev-cli-m3', title: 'Custom analyzer', description: 'Static analysis.', tasks: ['Write an analysis.Analyzer that inspects call expressions', 'Use pass.TypesInfo to resolve the callee precisely', 'Test with analysistest and testdata // want comments', 'Expose it via singlechecker and inside gx lint'], hint: 'Matching on identifier names is fragile; resolve the object with TypesInfo.Uses and compare its package path.' },
      { id: 'p-dev-cli-m4', title: 'Enum generator', description: 'Code generation.', tasks: ['Find constants of a named type via go/types', 'Generate String() and ParseX functions', 'gofmt output with go/format', 'Add a //go:generate example'], hint: 'Compare your output with golang.org/x/tools/cmd/stringer for inspiration — but do not copy it.' },
      { id: 'p-dev-cli-m5', title: 'Release', description: 'Ship binaries.', tasks: ['Build matrix with GOOS/GOARCH and CGO_ENABLED=0', 'Use build constraints for one OS-specific feature (e.g. opening a browser)', 'Checksums file', 'Install as a module tool with `go get -tool` (Go 1.24+) in another project'], hint: 'File suffixes like open_windows.go are implicit build constraints; //go:build lines are explicit ones.' },
    ],
    testing: ['analysistest for the analyzer', 'Golden tests for generated code', 'CLI tests that run commands in t.TempDir()', 'Cross-compile smoke test in CI'],
    stretchGoals: ['Suggested fixes in the analyzer (applied by go fix style tooling)', 'Plugin-free extensibility via external gx-* executables', 'Self-update command'],
    evaluation: ['Analyzer has no false positives on its testdata', 'Generated code is gofmt-clean and compiles', 'Binaries build for all targets with version info'],
    estimatedHours: 12,
  },

  // ===================== LEVEL 7: Production capstones =====================
  {
    id: 'p-saas-backend',
    title: 'Multi-tenant SaaS backend',
    tier: 'professional',
    levelId: 'l7',
    summary: 'A multi-tenant product backend with orgs, billing-ready plans, auth, PostgreSQL, Redis, observability and CI/CD.',
    description: `Capstone: the backend of a small SaaS product (e.g. a feedback-board or form-builder). Organizations sign up, invite members, choose a plan with usage limits, and use the core feature through a versioned API. It runs in Docker, is deployed by a CI/CD pipeline, and is observable in production.

You are graded like a senior engineer: architecture, tenancy isolation, operability, tests and documentation matter as much as features.`,
    learn: ['Hexagonal/clean architecture applied to a real domain', 'Tenant isolation (row-level scoping or PostgreSQL RLS)', 'Plan limits and usage metering', 'OpenTelemetry traces + metrics, slog logs correlated by trace ID', 'Container images, migrations in deploy, and CI/CD with GitHub Actions', 'Security reviews: secrets, govulncheck, dependency hygiene'],
    requiredConcepts: ['l7-m01-clean-architecture', 'l7-m03-hexagonal', 'l7-m02-ddd', 'l7-m14-opentelemetry', 'l7-m15-structured-logging', 'l7-m17-containerized-go', 'l7-m20-github-actions', 'l7-m21-security', 'l7-m23-secrets', 'l5-m11-authorization', 'l5-m22-redis', 'l5-m19-migrations'],
    features: ['Org signup, member invites, roles (owner/admin/member)', 'Auth with sessions or JWT + refresh rotation', 'Core domain feature with CRUD and search', 'Plans with usage limits enforced via Redis counters', 'Webhooks to customer endpoints with signed payloads and retries', 'Audit log', 'OpenTelemetry tracing and metrics; /healthz and /readyz', 'Docker image, Compose for local dev, GitHub Actions CI/CD'],
    architecture: `\`\`\`
cmd/api ──► adapters/http ─┐
cmd/worker ► adapters/jobs ┼─► app (use cases) ─► domain (entities, rules)
                           └─► ports (interfaces) ◄─ adapters/postgres, adapters/redis, adapters/email
\`\`\`
Every repository method takes a TenantID; optionally PostgreSQL row-level security as defense in depth. API and worker are separate binaries from one module. Telemetry is initialized in main and passed down through context; no global state in domain code.`,
    folderStructure: `saas/
├── go.mod
├── cmd/
│   ├── api/main.go
│   └── worker/main.go
├── internal/
│   ├── domain/           # org, member, plan, feature entities
│   ├── app/              # use cases
│   ├── ports/            # repository, cache, mailer interfaces
│   ├── adapters/
│   │   ├── http/
│   │   ├── postgres/
│   │   ├── redis/
│   │   └── webhooks/
│   └── platform/         # config, telemetry, logging
├── migrations/
├── deploy/
│   ├── Dockerfile
│   └── compose.yaml
├── .github/workflows/ci.yml
└── docs/adr/`,
    milestones: [
      { id: 'p-saas-backend-m1', title: 'Domain and architecture', description: 'Decide before building.', tasks: ['Write 3–5 ADRs (tenancy model, auth, architecture style)', 'Model domain entities and invariants with unit tests', 'Define ports (interfaces) owned by the app layer'], hint: 'If the domain package imports database/sql or net/http, the dependency arrow is pointing the wrong way.' },
      { id: 'p-saas-backend-m2', title: 'Tenancy and auth', description: 'Isolation from day one.', tasks: ['Orgs, members, invites with expiring tokens', 'Auth middleware puts user + tenant in context', 'Repositories require TenantID; tests prove cross-tenant reads fail', 'Optional: PostgreSQL RLS policies'], hint: 'Make TenantID its own type so you cannot accidentally pass a UserID.' },
      { id: 'p-saas-backend-m3', title: 'Core feature and plans', description: 'Value for users.', tasks: ['Implement the core feature end to end', 'Plan limits enforced with Redis INCR + expiry per period', 'Graceful behavior when Redis is unavailable (decide: fail open or closed, document it)'], hint: 'Limits checked in the app layer through a port keep the domain testable without Redis.' },
      { id: 'p-saas-backend-m4', title: 'Webhooks and worker', description: 'Async integration.', tasks: ['Outbox table written in the same transaction as the domain change', 'Worker delivers webhooks with HMAC-SHA256 signatures and retries', 'Dead-letter after N attempts, visible in an admin endpoint'], hint: 'The transactional outbox avoids "saved but never sent" and "sent but not saved".' },
      { id: 'p-saas-backend-m5', title: 'Observability', description: 'Know what production is doing.', tasks: ['OpenTelemetry SDK: HTTP server spans (otelhttp), DB spans, worker spans', 'RED metrics per endpoint', 'slog JSON logs with trace_id/span_id attributes', 'Run a local collector + Jaeger/Grafana via Compose'], hint: 'A custom slog.Handler wrapper can pull the span context from ctx in Handle and add trace IDs to every record.' },
      { id: 'p-saas-backend-m6', title: 'Containers and CI/CD', description: 'Repeatable delivery.', tasks: ['Multi-stage Dockerfile producing a static binary on distroless or scratch', 'GitHub Actions: gofmt check, go vet, tests with -race, PostgreSQL/Redis service containers, govulncheck', 'Build and push image on main; run migrations as a deploy step', 'Secrets only from the CI secret store/environment'], hint: 'Cache Go modules and build cache in CI with actions/setup-go caching to keep runs fast.' },
      { id: 'p-saas-backend-m7', title: 'Production readiness review', description: 'Prove it.', tasks: ['Load test core endpoints and record SLO-style targets', 'Runbook for the top 3 failure modes', 'Security checklist: headers, CSRF strategy, rate limits, dependency review'], hint: 'Write the runbook by actually breaking things locally: stop Redis, kill the DB, fill the disk.' },
    ],
    testing: ['Domain unit tests (no I/O)', 'App-layer tests with in-memory adapters', 'Adapter integration tests with real PostgreSQL/Redis in CI', 'End-to-end API tests against the Docker Compose stack', 'Tenant isolation tests'],
    stretchGoals: ['Stripe-style billing integration via webhooks', 'SSO with OIDC', 'Per-tenant data export', 'Blue/green deploy to a Kubernetes cluster'],
    evaluation: ['Tenant isolation is enforced and tested', 'Clear architecture with dependencies pointing inward', 'Traces/metrics/logs correlated', 'CI blocks merges on failing checks', 'ADRs and runbook present'],
    estimatedHours: 45,
  },
  {
    id: 'p-distributed-jobs',
    title: 'Distributed job processing platform',
    tier: 'professional',
    levelId: 'l7',
    summary: 'A scheduler and horizontally scaled workers coordinating over PostgreSQL/Redis with leases, retries and gRPC.',
    description: `Capstone: a distributed version of the Level 4 job system. A scheduler service accepts jobs over gRPC, stores them durably, and many worker processes on different machines lease and execute them with heartbeats, retries, timeouts and dead-lettering. Operators get a dashboard API and metrics.

Distributed-systems reality is the curriculum: partial failures, duplicate delivery, clock skew, leases that expire, and idempotency.`,
    learn: ['At-least-once processing with leases and heartbeats', 'Idempotency keys and exactly-once effects', 'gRPC services with Protobuf contracts', 'Leader election or single-writer coordination', 'Backpressure and autoscaling signals', 'Distributed tracing across service boundaries'],
    requiredConcepts: ['l7-m08-distributed-systems', 'l7-m09-grpc', 'l7-m10-protobuf', 'l7-m11-service-communication', 'l7-m12-distributed-tracing', 'l7-m27-reliability', 'l5-m24-message-queues', 'l5-m18-transactions', 'l4-m29-concurrency-patterns'],
    features: ['gRPC API: Enqueue, Get, Cancel, List', 'Jobs stored in PostgreSQL; workers lease with SKIP LOCKED and a lease expiry', 'Heartbeats extend leases; expired leases are re-queued', 'Retries with backoff, max attempts, dead-letter queue', 'Scheduled and recurring jobs', 'Idempotency key on enqueue', 'Metrics: queue depth, lag, throughput, failures; traces from enqueue to completion'],
    architecture: `Clients → gRPC Scheduler (stateless, N replicas) → PostgreSQL (jobs, attempts). Workers (M replicas) poll/lease from PostgreSQL or receive notifications via Redis/LISTEN-NOTIFY, run handlers, heartbeat, and report results. A reaper (single leader via PostgreSQL advisory lock) re-queues expired leases and triggers recurring jobs. Trace context is stored with the job so the worker span links back to the enqueue span.`,
    folderStructure: `djobs/
├── go.mod
├── proto/jobs/v1/jobs.proto
├── gen/                      # generated protobuf/gRPC code
├── cmd/
│   ├── scheduler/main.go
│   ├── worker/main.go
│   └── jobsctl/main.go       # CLI client
├── internal/
│   ├── store/                # postgres: lease, heartbeat, complete
│   ├── reaper/
│   ├── worker/
│   ├── server/               # gRPC handlers
│   └── telemetry/
├── deploy/compose.yaml
└── .github/workflows/ci.yml`,
    milestones: [
      { id: 'p-distributed-jobs-m1', title: 'Contract', description: 'Protobuf first.', tasks: ['Write jobs.proto with versioned package jobs.v1', 'Generate code with protoc-gen-go and protoc-gen-go-grpc (or buf)', 'Implement Enqueue/Get against PostgreSQL', 'Idempotency key unique constraint'], hint: 'Commit the generated code or generate in CI — pick one and document it in an ADR.' },
      { id: 'p-distributed-jobs-m2', title: 'Leasing workers', description: 'Safe concurrent consumption.', tasks: ['Lease N jobs in one UPDATE ... RETURNING using a SKIP LOCKED subquery', 'Set lease_until; heartbeat extends it', 'Complete/fail with a check that the lease is still yours (fencing via attempt ID)'], hint: 'A worker that resumes after a long GC pause must not overwrite the result of the worker that re-leased its job — that is what the fencing check prevents.' },
      { id: 'p-distributed-jobs-m3', title: 'Failure handling', description: 'Design for crashes.', tasks: ['Reaper re-queues expired leases under an advisory-lock leader', 'Backoff and dead-letter', 'Chaos test: kill -9 workers mid-job and verify completion'], hint: 'Use `pg_try_advisory_lock` so only one reaper is active at a time without extra infrastructure.' },
      { id: 'p-distributed-jobs-m4', title: 'Scheduling', description: 'Time-based jobs.', tasks: ['Delayed jobs with run_at', 'Recurring jobs from cron expressions', 'Guard against duplicate recurrences across replicas'], hint: 'Derive the recurrence instance ID from (schedule ID, scheduled time) so duplicates collide on a unique key.' },
      { id: 'p-distributed-jobs-m5', title: 'Observability', description: 'See the whole flow.', tasks: ['Propagate trace context via gRPC metadata and store it in the job row', 'Metrics for depth, lag (now - run_at), throughput, failures', 'Grafana dashboard JSON in the repo'], hint: 'Queue lag is the single most useful autoscaling signal — graph it first.' },
      { id: 'p-distributed-jobs-m6', title: 'Ship it', description: 'Run many replicas.', tasks: ['Docker images for scheduler and worker', 'Compose file with 2 schedulers, 4 workers, PostgreSQL, Redis, collector', 'CI: unit + integration tests with service containers, govulncheck, image build'], hint: 'Graceful worker shutdown: stop leasing, finish or release current jobs, then exit before the orchestrator kill deadline.' },
    ],
    testing: ['Store tests for leasing under concurrency (many goroutines, no double lease)', 'Fencing tests for stale workers', 'gRPC tests with bufconn in-memory listener', 'Chaos/integration test in Docker Compose'],
    stretchGoals: ['Kubernetes deployment with HPA on queue lag', 'Priority queues and per-tenant fairness', 'Workflow DAGs built on top of jobs', 'Swap PostgreSQL leasing for NATS JetStream or Kafka and compare'],
    evaluation: ['No job lost; duplicates bounded and handled idempotently', 'Survives worker and scheduler crashes', 'End-to-end traces across services', 'Documented delivery guarantees'],
    estimatedHours: 45,
  },
  {
    id: 'p-realtime-collab',
    title: 'Real-time collaboration backend',
    tier: 'professional',
    levelId: 'l7',
    summary: 'Shared documents edited live by many users: WebSockets, presence, operation ordering, persistence and scale-out.',
    description: `Capstone: the backend for a collaborative editor or whiteboard. Users join a document room, see each other's presence and cursors, and apply edits that converge to the same state on every client. Documents persist, rooms survive server restarts, and multiple instances serve the same room.

The core challenge is consistency under concurrency: ordering operations, handling reconnects, and keeping a room on one owner (or using a CRDT) when you scale out.`,
    learn: ['Room-based WebSocket architecture with per-room goroutines', 'Operation ordering via a server-assigned sequence (or CRDTs)', 'Snapshots + operation logs for persistence', 'Routing rooms to instances (consistent hashing or Redis-based ownership)', 'Presence with TTLs', 'Load and soak testing long-lived connections'],
    requiredConcepts: ['l5-m25-websockets', 'l5-m22-redis', 'l7-m08-distributed-systems', 'l7-m27-reliability', 'l7-m26-load-testing', 'l4-m12-select', 'l4-m29-concurrency-patterns', 'l5-m10-jwt-sessions', 'l5-m14-postgresql'],
    features: ['Authenticated WebSocket connections per document', 'Server-ordered operation log; clients rebase on ack', 'Presence and cursors with heartbeats', 'Periodic snapshots in PostgreSQL; op log for recovery', 'Reconnect with "resume from sequence N"', 'Multiple instances with room ownership leases in Redis', 'Metrics: rooms, connections, ops/sec, broadcast latency'],
    architecture: `Each active room is one goroutine (actor) owning the document state and sequence counter; connections send ops to the room's inbox channel and receive broadcasts on their own bounded outbox. Room ownership is a Redis lease (SET NX PX); non-owner instances proxy or redirect clients to the owner. State = latest snapshot + ops after it.`,
    folderStructure: `collab/
├── go.mod
├── cmd/collabd/main.go
├── internal/
│   ├── room/          # actor, op application, sequencing
│   ├── ot/            # or crdt/ — operation transforms
│   ├── conn/          # websocket pumps
│   ├── presence/
│   ├── store/         # snapshots + op log (postgres)
│   ├── cluster/       # redis ownership leases
│   └── telemetry/
├── web/demo/          # minimal client for testing
├── deploy/
└── .github/workflows/ci.yml`,
    milestones: [
      { id: 'p-realtime-collab-m1', title: 'Rooms on one instance', description: 'Actor-per-room.', tasks: ['Room goroutine owning state, with inbox channel', 'Join/leave, broadcast to members', 'Bounded outboxes; disconnect slow clients'], hint: 'If only the room goroutine touches document state, you need no mutex for it at all.' },
      { id: 'p-realtime-collab-m2', title: 'Convergent editing', description: 'Everyone ends with the same document.', tasks: ['Choose: server-sequenced ops with simple OT for text, or a CRDT (document the choice)', 'Clients send ops with their last-seen sequence', 'Property test: random concurrent ops converge'], hint: 'Start with a simpler data model (a list of shapes on a whiteboard) where last-writer-wins per object is acceptable.' },
      { id: 'p-realtime-collab-m3', title: 'Persistence and resume', description: 'Survive restarts and network blips.', tasks: ['Append ops to PostgreSQL; snapshot every N ops', 'Load room = snapshot + subsequent ops', 'Reconnect with resume-from-sequence'], hint: 'Batch op inserts in the room goroutine on a short ticker so the database is not hit per keystroke.' },
      { id: 'p-realtime-collab-m4', title: 'Presence', description: 'Who is here?', tasks: ['Presence updates throttled per client', 'Expire stale presence with TTL', 'Cursor broadcasts excluded from the op log'], hint: 'Presence is ephemeral: never persist it, and drop it first under load.' },
      { id: 'p-realtime-collab-m5', title: 'Scale out', description: 'Many instances.', tasks: ['Room ownership leases in Redis with renewal', 'Route clients to the owner (redirect or internal proxy)', 'Handover on owner crash (lease expiry → new owner loads from store)'], hint: 'Fence writes with the lease token so a paused old owner cannot append ops after losing ownership.' },
      { id: 'p-realtime-collab-m6', title: 'Production', description: 'Observe and test at scale.', tasks: ['Metrics + traces for join and op broadcast', 'Load test with thousands of simulated clients; record p99 broadcast latency', 'Docker images, Compose with 3 instances, CI pipeline'], hint: 'Measure memory per connection; goroutine stacks start small, but buffers per connection add up.' },
    ],
    testing: ['Room actor tests with fake connections', 'Convergence property tests (randomized, seeded)', 'Resume/reconnect tests', 'Multi-instance failover test in Compose', 'Soak test for leaks (goroutineleak profile, Go 1.27)'],
    stretchGoals: ['Undo/redo per user', 'Offline edits merged on reconnect', 'Permissions per document (viewer/editor)', 'Export to JSON/Markdown'],
    evaluation: ['Convergence demonstrated by tests', 'No state corruption on failover', 'Bounded memory per connection', 'Clear consistency model documented'],
    estimatedHours: 45,
  },
  {
    id: 'p-microservices',
    title: 'Microservices e-commerce system',
    tier: 'professional',
    levelId: 'l7',
    summary: 'Gateway + catalog, orders, payments and inventory services with gRPC, events, sagas, tracing and Kubernetes.',
    description: `Capstone: decompose a small e-commerce domain into services that communicate synchronously over gRPC and asynchronously through events. Implement an order saga across inventory and payment, with compensation when a step fails. Deploy everything to a local Kubernetes cluster (kind or k3d) through CI/CD.

You will feel the real cost of microservices — and learn to make it manageable with contracts, tracing, health checks and automation.`,
    learn: ['Service boundaries from DDD bounded contexts', 'gRPC with deadlines, retries and status codes', 'Event-driven integration and the transactional outbox', 'Sagas with compensation', 'Distributed tracing across sync and async hops', 'Kubernetes deployments, probes, config and secrets'],
    requiredConcepts: ['l7-m07-microservices', 'l7-m02-ddd', 'l7-m09-grpc', 'l7-m10-protobuf', 'l7-m11-service-communication', 'l7-m12-distributed-tracing', 'l7-m14-opentelemetry', 'l7-m18-kubernetes', 'l7-m19-ci-cd', 'l7-m28-deployment-strategies', 'l5-m24-message-queues'],
    features: ['API gateway (HTTP/JSON) → gRPC services', 'Catalog, Inventory, Orders, Payments (fake provider) services, each with its own database schema', 'Order saga: reserve stock → charge → confirm, with compensations', 'Events via NATS, Kafka or Redis Streams through an outbox relay', 'Per-call deadlines and retry policies', 'End-to-end traces visible in Jaeger/Tempo', 'Helm or Kustomize manifests; CI builds images and deploys to kind'],
    architecture: `\`\`\`
client → gateway ──gRPC──► catalog
                 ──gRPC──► orders ──events──► inventory, payments
                                   ◄─events── (reserved / charged / failed)
\`\`\`
Each service: hexagonal layout, own PostgreSQL schema, outbox table + relay publishing events. The Orders service runs the saga as a state machine persisted per order. Shared code is limited to generated protobuf packages and a small platform library (telemetry, config, health).`,
    folderStructure: `shop/
├── go.work                    # one module per service + platform
├── proto/                     # catalog/v1, orders/v1, ... .proto
├── platform/                  # telemetry, config, health, outbox relay
├── services/
│   ├── gateway/
│   ├── catalog/
│   ├── orders/
│   ├── inventory/
│   └── payments/
├── deploy/
│   ├── k8s/                   # kustomize bases/overlays
│   └── compose.yaml
└── .github/workflows/`,
    milestones: [
      { id: 'p-microservices-m1', title: 'Boundaries and contracts', description: 'Design before code.', tasks: ['Context map of the domain (ADR)', 'Protobuf APIs and event schemas, versioned', 'go.work workspace with a module per service'], hint: 'If two services must change together for every feature, they are probably one service.' },
      { id: 'p-microservices-m2', title: 'Synchronous path', description: 'Browse and place an order.', tasks: ['Gateway translates HTTP to gRPC with deadlines', 'Map gRPC status codes to HTTP statuses', 'Health checks (grpc.health.v1) on every service'], hint: 'Set a deadline at the edge and let it propagate through context; never call downstream without one.' },
      { id: 'p-microservices-m3', title: 'Events and outbox', description: 'Reliable async messaging.', tasks: ['Outbox table written in the business transaction', 'Relay publishes and marks rows sent', 'Idempotent consumers keyed by event ID'], hint: 'Consumers will see duplicates; store processed event IDs in the same transaction as the side effect.' },
      { id: 'p-microservices-m4', title: 'Order saga', description: 'Distributed transaction without 2PC.', tasks: ['Saga state machine persisted per order', 'Compensations: release stock if payment fails', 'Timeouts move stuck sagas to a failed state'], hint: 'Draw the state machine first, including every failure edge, then write table-driven tests for transitions.' },
      { id: 'p-microservices-m5', title: 'Observability', description: 'Follow one order across services.', tasks: ['OpenTelemetry in gateway and services (gRPC interceptors / stats handlers)', 'Propagate trace context through event headers', 'Dashboards for RED metrics per service'], hint: 'Without trace propagation in event metadata, your traces will stop at the first queue.' },
      { id: 'p-microservices-m6', title: 'Kubernetes and CI/CD', description: 'Deploy the system.', tasks: ['Distroless images per service', 'Deployments with readiness/liveness probes, resource limits, ConfigMaps and Secrets', 'CI: test each module, build images, deploy to kind, run smoke tests', 'Rolling update with zero failed requests'], hint: 'Readiness should fail during shutdown so Kubernetes stops routing before your server stops accepting.' },
    ],
    testing: ['Unit tests per service', 'Contract tests on protobuf/event schemas', 'Saga transition table tests', 'End-to-end order flow in Compose and in kind', 'Failure injection: payment service down'],
    stretchGoals: ['Service mesh (mTLS) experiment', 'Canary deployment of one service', 'Consumer-driven contract testing', 'Load test the checkout path'],
    evaluation: ['Clear boundaries; no shared database', 'Saga handles failures with compensation', 'Traces span sync and async hops', 'Automated deployment with health checks'],
    estimatedHours: 55,
  },
  {
    id: 'p-production-api',
    title: 'Production API (end-to-end)',
    tier: 'professional',
    levelId: 'l7',
    summary: 'One service done completely: auth, PostgreSQL, Redis, Docker, tests, observability and CI/CD to production standards.',
    description: `Capstone: a single, complete production API — the reference implementation of everything in Levels 5–7. Choose a domain you care about (a booking system works well). It must have authentication, PostgreSQL with migrations, Redis caching and rate limiting, a Docker image, a full test pyramid, OpenTelemetry observability, and a CI/CD pipeline that deploys on merge.

Breadth over novelty: every production concern done properly and documented.`,
    learn: ['Assembling all production concerns into one coherent service', 'Test pyramid: unit, integration, end-to-end, load', 'Operational docs: runbooks, SLOs, dashboards', 'Secure defaults and supply-chain hygiene', 'Deployment strategies and rollback'],
    requiredConcepts: ['l7-m06-maintainable-packages', 'l7-m13-metrics-observability', 'l7-m14-opentelemetry', 'l7-m16-docker', 'l7-m20-github-actions', 'l7-m21-security', 'l7-m22-vulnerability-management', 'l7-m24-production-debugging', 'l7-m26-load-testing', 'l7-m28-deployment-strategies', 'l7-m29-incident-handling', 'l5-m09-authentication', 'l5-m21-caching', 'l5-m26-rate-limiting'],
    features: ['Versioned REST API with OpenAPI docs', 'Auth: password + refresh-token flow, RBAC', 'PostgreSQL with migrations and transactions', 'Redis cache-aside and rate limiting', 'Structured logs, metrics, traces; pprof on admin port', 'Health/readiness, graceful shutdown, config via env', 'Distroless Docker image; Compose for local dev', 'GitHub Actions: lint, vet, test -race, integration, govulncheck, build, deploy'],
    architecture: `A single binary with a clean internal structure (http adapters → app services → domain, with postgres/redis adapters behind ports). Platform concerns (config, logging, telemetry, health, shutdown) live in internal/platform and are wired explicitly in main. Deployed as a container with migrations run as a separate job before rollout.`,
    folderStructure: `booking-api/
├── go.mod
├── cmd/api/main.go
├── internal/
│   ├── domain/
│   ├── app/
│   ├── adapters/{http,postgres,redis}/
│   └── platform/{config,log,telemetry,health}/
├── migrations/
├── api/openapi.yaml
├── deploy/{Dockerfile,compose.yaml,k8s/}
├── loadtest/
├── docs/{adr/,runbook.md,slo.md}
└── .github/workflows/{ci.yml,deploy.yml}`,
    milestones: [
      { id: 'p-production-api-m1', title: 'Foundation', description: 'Platform wiring.', tasks: ['Config struct from env with validation at startup', 'slog JSON logger, request IDs', 'http.Server with timeouts; graceful shutdown on SIGTERM', 'Health and readiness endpoints'], hint: 'Readiness should check dependencies (DB ping with a short timeout); liveness should not.' },
      { id: 'p-production-api-m2', title: 'Domain and persistence', description: 'The business.', tasks: ['Domain model with invariants and unit tests', 'Migrations; repository adapters with transactions', 'Prevent double booking with a constraint or SELECT ... FOR UPDATE'], hint: 'A PostgreSQL exclusion constraint on a time range is a database-enforced guarantee against overlapping bookings.' },
      { id: 'p-production-api-m3', title: 'Auth and protection', description: 'Secure by default.', tasks: ['Password auth with bcrypt/argon2id; JWT access + rotating refresh', 'RBAC middleware', 'Redis rate limiting per user/IP', 'Security headers; request size limits'], hint: 'Reuse your Level 5 auth service code as a package — and refactor what you now know was wrong.' },
      { id: 'p-production-api-m4', title: 'Performance', description: 'Fast enough, measured.', tasks: ['Redis cache-aside for hot reads with invalidation', 'Load test with k6; define SLOs (e.g. p99 < 200 ms at N RPS)', 'Profile and fix the top bottleneck'], hint: 'Write the SLO before the load test so the result is a pass/fail, not a number.' },
      { id: 'p-production-api-m5', title: 'Observability', description: 'Debuggable in production.', tasks: ['OpenTelemetry traces for HTTP, SQL and Redis', 'Metrics: RED + DB pool stats (sql.DB.Stats)', 'Dashboards and alerts as code', 'Admin port with pprof (not public)'], hint: 'Export sql.DBStats (InUse, Idle, WaitCount) — pool exhaustion is a classic hidden latency source.' },
      { id: 'p-production-api-m6', title: 'Delivery', description: 'Ship safely and repeatedly.', tasks: ['Multi-stage Dockerfile, non-root user, static binary', 'CI: gofmt, go vet, staticcheck, go test -race, integration tests with service containers, govulncheck', 'CD: build/push image, run migrations, rolling deploy, smoke test, automatic rollback on failure'], hint: 'Make migrations backward compatible (expand → migrate → contract) so a rollback of the binary never breaks on the new schema.' },
      { id: 'p-production-api-m7', title: 'Operate', description: 'Day-2 readiness.', tasks: ['Runbook for DB outage, Redis outage, high latency, bad deploy', 'Game day: inject a failure and follow the runbook', 'Blameless postmortem write-up of the game day'], hint: 'A runbook step is only good if someone else could follow it at 3 a.m.' },
    ],
    testing: ['Unit tests for domain and app layers', 'Integration tests against real PostgreSQL and Redis in CI', 'End-to-end tests against the Compose stack', 'Load tests with SLO thresholds', 'Security tests for auth flows'],
    stretchGoals: ['Kubernetes deploy with canary releases', 'Feature flags', 'Multi-region read replicas', 'Chaos testing in CI'],
    evaluation: ['All production concerns present and documented', 'CI/CD green and gating merges', 'SLOs defined and met in load tests', 'Runbook and postmortem demonstrate operability', 'Clean, maintainable code a team could own'],
    estimatedHours: 50,
  },
]
