import type { Level } from '../../types/content.ts'

/**
 * LEVEL 1 structure. Lesson ids here are the contract with the lesson files in
 * src/content/lessons/l1/<id>.ts. A lesson flips to status 'ready' only when its
 * full content exists and passes scripts/verify-content.
 */
export const level1: Level = {
  id: 'l1',
  number: 1,
  title: 'Go Foundations',
  goal: 'Understand what Go is and write your first Go programs.',
  objectives: [
    'Explain what Go is, why it exists, and where it fits next to other languages',
    'Install the toolchain, create a module, and use go run / build / install',
    'Write, run and reason about small Go programs',
    'Use variables, constants, basic types, operators and control flow idiomatically',
    'Write functions with multiple returns, variadic params, closures and recursion',
  ],
  prerequisites: [],
  estimatedHours: 14,
  completionCriteria: [
    'All Level 1 lessons completed',
    'Average quiz score of 70% or better',
    'At least one exercise passed in every module',
    'One Level 1 project finished',
  ],
  projectIds: ['p-cli-calculator', 'p-number-guessing', 'p-temperature-converter', 'p-cli-quiz'],
  status: 'complete',
  modules: [
    {
      id: 'l1-m1-intro',
      number: 1,
      title: 'Introduction to Go',
      summary: 'What Go is, why Google built it, and how it compares to other languages.',
      concepts: ['History', 'Philosophy', 'Compiled languages', 'Use cases', 'Trade-offs'],
      dependsOn: [],
      lessons: [
        { id: 'l1-intro-what-is-go', title: 'What Go is and why it exists', summary: 'The problems Go was designed to solve and the philosophy behind it.', minutes: 12, status: 'planned' },
        { id: 'l1-intro-compiled', title: 'Compiled languages and how Go compares', summary: 'Source to machine code, and Go vs Python, JavaScript, Java and Rust.', minutes: 14, status: 'planned' },
      ],
    },
    {
      id: 'l1-m2-setup',
      number: 2,
      title: 'Setting up Go',
      summary: 'Install the toolchain, understand GOROOT/GOPATH, modules and the go command.',
      concepts: ['Toolchain', 'GOROOT', 'GOPATH', 'Modules', 'go run / build / install', 'Editor setup'],
      dependsOn: ['l1-m1-intro'],
      lessons: [
        { id: 'l1-setup-install', title: 'Installing Go and the toolchain', summary: 'Install Go, verify it, set up your editor, and learn GOROOT vs GOPATH.', minutes: 12, status: 'planned' },
        { id: 'l1-setup-modules', title: 'Go modules', summary: 'go.mod, go.sum, module paths and the go directive.', minutes: 14, status: 'planned' },
        { id: 'l1-setup-commands', title: 'go run, go build and go install', summary: 'What each command does from source file to executable.', minutes: 12, status: 'planned' },
      ],
    },
    {
      id: 'l1-m3-first-program',
      number: 3,
      title: 'Your first Go program',
      summary: 'package main, func main, imports, printing, comments and execution order.',
      concepts: ['package main', 'func main', 'import', 'fmt', 'Comments', 'init order'],
      dependsOn: ['l1-m2-setup'],
      lessons: [
        { id: 'l1-first-hello', title: 'Anatomy of a Go program', summary: 'package main, imports and func main, line by line.', minutes: 10, status: 'planned' },
        { id: 'l1-first-fmt', title: 'Printing, formatting and comments', summary: 'Println vs Printf, formatting verbs, and doc comments.', minutes: 14, status: 'planned' },
        { id: 'l1-first-execution', title: 'How a Go program runs', summary: 'Package initialization, init functions, main, and exit.', minutes: 12, status: 'planned' },
      ],
    },
    {
      id: 'l1-m4-variables',
      number: 4,
      title: 'Variables and constants',
      summary: 'Declaring values, zero values, constants and scope.',
      concepts: ['var', ':=', 'Type inference', 'Zero values', 'const', 'iota', 'Scope', 'Shadowing', 'Naming'],
      dependsOn: ['l1-m3-first-program'],
      lessons: [
        { id: 'l1-vars-declaring', title: 'Declaring variables', summary: 'var, short declarations and type inference.', minutes: 12, status: 'planned' },
        { id: 'l1-vars-zero-values', title: 'Zero values', summary: 'Why Go has no uninitialized variables.', minutes: 10, status: 'planned' },
        { id: 'l1-vars-constants', title: 'Constants and iota', summary: 'Compile-time constants, untyped constants and enumerations.', minutes: 14, status: 'planned' },
        { id: 'l1-vars-scope', title: 'Scope, shadowing and naming', summary: 'Block scope, the shadowing trap, and Go naming conventions.', minutes: 12, status: 'planned' },
      ],
    },
    {
      id: 'l1-m5-types',
      number: 5,
      title: 'Data types',
      summary: 'Numbers, strings, bytes, runes, booleans, conversion and type aliases.',
      concepts: ['int / uint sizes', 'float64', 'Overflow', 'string', 'byte', 'rune', 'UTF-8', 'bool', 'Conversion', 'Defined types', 'Aliases'],
      dependsOn: ['l1-m4-variables'],
      lessons: [
        { id: 'l1-types-numbers', title: 'Integers and floating-point numbers', summary: 'Sizes, signedness, overflow and float precision.', minutes: 16, status: 'planned' },
        { id: 'l1-types-strings', title: 'Strings, bytes and runes', summary: 'UTF-8, len vs rune count, indexing vs ranging.', minutes: 16, status: 'planned' },
        { id: 'l1-types-bool-conversion', title: 'Booleans and type conversion', summary: 'Explicit conversion only, and strconv for strings.', minutes: 12, status: 'planned' },
        { id: 'l1-types-aliases', title: 'Defined types and type aliases', summary: 'type Celsius float64 vs type A = B.', minutes: 12, status: 'planned' },
      ],
    },
    {
      id: 'l1-m6-operators',
      number: 6,
      title: 'Operators and expressions',
      summary: 'Arithmetic, comparison, logical, bitwise and assignment operators, and precedence.',
      concepts: ['Arithmetic', 'Integer division', 'Comparison', 'Logical', 'Short-circuit', 'Bitwise', 'Assignment ops', 'Precedence'],
      dependsOn: ['l1-m5-types'],
      lessons: [
        { id: 'l1-ops-arith', title: 'Arithmetic and assignment operators', summary: 'Integer division, remainder, ++/-- statements, compound assignment.', minutes: 12, status: 'planned' },
        { id: 'l1-ops-logic', title: 'Comparison, logic and precedence', summary: 'Booleans, short-circuit evaluation and Go’s five precedence levels.', minutes: 14, status: 'planned' },
        { id: 'l1-ops-bitwise', title: 'Bitwise operators', summary: '&, |, ^, &^, shifts and bit flags.', minutes: 12, status: 'planned' },
      ],
    },
    {
      id: 'l1-m7-control-flow',
      number: 7,
      title: 'Control flow',
      summary: 'if, switch, the single for loop, range, break/continue and defer.',
      concepts: ['if with init', 'switch', 'for', 'range', 'Loop variables (Go 1.22+)', 'break / continue / labels', 'defer'],
      dependsOn: ['l1-m6-operators'],
      lessons: [
        { id: 'l1-flow-if', title: 'if and else', summary: 'Conditions, init statements and early returns.', minutes: 10, status: 'planned' },
        { id: 'l1-flow-switch', title: 'switch', summary: 'Expression and tagless switches, no implicit fallthrough.', minutes: 12, status: 'planned' },
        { id: 'l1-flow-for', title: 'for loops, break and continue', summary: 'Go’s one loop in all its forms, plus labels.', minutes: 14, status: 'planned' },
        { id: 'l1-flow-range', title: 'range', summary: 'Ranging over integers, strings, slices and maps; per-iteration variables.', minutes: 14, status: 'planned' },
        { id: 'l1-flow-defer', title: 'defer', summary: 'Deferred calls, LIFO order and argument evaluation.', minutes: 12, status: 'planned' },
      ],
    },
    {
      id: 'l1-m8-functions',
      number: 8,
      title: 'Functions',
      summary: 'Declarations, multiple and named returns, variadics, function values, closures, recursion.',
      concepts: ['Parameters', 'Multiple returns', 'Named returns', 'Variadic', 'Function values', 'Anonymous functions', 'Closures', 'Recursion'],
      dependsOn: ['l1-m7-control-flow'],
      lessons: [
        { id: 'l1-func-basics', title: 'Functions and multiple return values', summary: 'Declarations, pass-by-value, and returning (value, error).', minutes: 14, status: 'planned' },
        { id: 'l1-func-named-variadic', title: 'Named results and variadic functions', summary: 'Named return values, naked returns and ...T parameters.', minutes: 12, status: 'planned' },
        { id: 'l1-func-values-closures', title: 'Function values and closures', summary: 'Functions as values, anonymous functions, captured variables.', minutes: 16, status: 'planned' },
        { id: 'l1-func-recursion', title: 'Recursion', summary: 'Call stack growth, base cases, and when to iterate instead.', minutes: 12, status: 'planned' },
      ],
    },
  ],
}
