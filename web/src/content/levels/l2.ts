import type { Level } from '../../types/content.ts'

/**
 * LEVEL 2 structure (planned). Lesson ids are the contract with future lesson
 * files in src/content/lessons/. Status is derived at runtime from the registry.
 */
export const level2: Level = {
  id: 'l2',
  number: 2,
  title: 'Core Go',
  goal: 'Model data with slices, maps, structs and pointers; organize code into packages and modules; design with interfaces and handle errors the Go way.',
  objectives: [
    'Explain how arrays and slices relate, and predict len, cap and aliasing after append, copy and reslicing',
    'Use maps idiomatically: comma-ok lookups, deletion, sets and counting, and never rely on iteration order',
    'Define structs, nest and tag them, and choose between value and pointer semantics deliberately',
    'Attach methods with value or pointer receivers and reason about method sets',
    'Organize code into packages and modules, control visibility, and manage dependencies with go.mod',
    'Design small interfaces, satisfy them implicitly, and use type assertions and type switches safely',
    'Compose types with embedding instead of inheritance',
    'Treat errors as values: wrap, inspect with errors.Is / errors.As, define custom errors, and know when panic is appropriate',
  ],
  prerequisites: ['l1'],
  estimatedHours: 32,
  completionCriteria: [
    'All Level 2 lessons completed',
    'Average quiz score of 70% or better',
    'At least one exercise passed in every module',
    'Two Level 2 projects finished (one must persist data to disk)',
  ],
  projectIds: ['p-expense-tracker', 'p-contact-manager', 'p-json-db', 'p-task-manager', 'p-inventory-manager'],
  status: 'planned',
  contentPlan: `Level 2 is authored in five groups, in this order. Every lesson follows the standard 13-part format and every code sample passes \`verify-content\` on Go 1.27.

### 1. Collections (modules 1–6) — authored first
- **Visuals:** \`slice\` viz for arrays vs slices, backing arrays, len/cap, reslicing, append-triggered reallocation and copy; \`exec\` traces for aliasing bugs (two slices sharing one backing array); \`map\` viz (labeled conceptual model, not the exact Swiss-table layout used since Go 1.24) for hashing, comma-ok, delete and random iteration order.
- **Exercises:** \`predict\` questions on len/cap after append; \`debug\` exercises for aliasing and nil-map writes; \`challenge\` exercises (word frequency, dedupe, grouping) graded with \`test\` checks.

### 2. Structs and pointers (modules 7–12)
- **Visuals:** \`exec\` traces showing struct values copied on assignment and call, pointers as arrows to the same variable, and value vs pointer receivers mutating (or not) the caller's data. Heap placement is shown only where escape analysis would decide it, and labeled as such.
- **Exercises:** \`complete\` exercises (constructors, JSON field tags verified with encoding/json output), \`findbug\` questions on value-receiver mutation, \`predict\` on struct copies.

### 3. Methods, packages and modules (modules 13–16)
- **Visuals:** \`interface\`-style method-set table for T vs *T (reused in group 4); \`toolchain\` viz to show how packages compile and link inside a module.
- **Exercises:** \`mcq\` concept checks on exported identifiers and import paths; \`complete\` exercises on method values. Multi-package layouts are shown as static code (the sandbox runs single-file programs).

### 4. Interfaces (modules 17–22)
- **Visuals:** \`interface\` viz throughout: connecting concrete types to interfaces, value vs pointer receiver method sets, the (type, data) pair, nil interface vs interface holding a nil pointer, assertions and type switches.
- **Exercises:** \`test\`-checked \`challenge\` exercises (Shape/Stringer/io.Writer implementations), \`debug\` exercise on the typed-nil-in-interface trap, \`predict\` on type switches and embedding promotion.

### 5. Errors and panics (modules 23–26)
- **Visuals:** \`exec\` traces of an error propagating up the call stack with wrapping, and of panic unwinding through deferred calls to a recover.
- **Exercises:** \`test\`-checked exercises asserting on \`errors.Is\` / \`errors.As\` results; \`findbug\` on ignored errors and shadowed \`err\`; \`debug\` exercise turning a panic into a returned error.`,
  modules: [
    {
      id: 'l2-m01-arrays',
      number: 1,
      title: 'Arrays',
      summary: 'Fixed-size, value-typed sequences: the length is part of the type, and assignment copies every element.',
      concepts: ['[N]T', 'Length is part of the type', 'Array literals', '[...]T', 'Value semantics', 'Comparing arrays', 'Iterating with range'],
      dependsOn: ['l1-m5-types', 'l1-m7-control-flow'],
      lessons: [
        { id: 'l2-arrays', title: 'Arrays: fixed-size values', summary: 'Declaring arrays, why [3]int and [4]int are different types, and why arrays copy on assignment.', minutes: 12, status: 'planned' },
        { id: 'l2-arrays-when', title: 'When arrays are the right tool', summary: 'Arrays as map keys, fixed buffers and hashes; why most code uses slices instead.', minutes: 8, status: 'planned' },
      ],
    },
    {
      id: 'l2-m02-slices',
      number: 2,
      title: 'Slices',
      summary: 'The everyday sequence type: a small descriptor that views a range of an underlying array.',
      concepts: ['[]T', 'Slice literals', 'make', 'Slicing arrays', 'nil vs empty slice', 'Indexing and bounds checks', 'range over slices', 'slices package'],
      dependsOn: ['l2-m01-arrays'],
      lessons: [
        { id: 'l2-slices-basics', title: 'Slices: dynamic views over arrays', summary: 'Creating slices with literals, make and slicing; nil vs empty; ranging and bounds checks.', minutes: 16, status: 'planned' },
        { id: 'l2-slices-package', title: 'The slices package', summary: 'slices.Contains, Index, Sort, SortFunc, BinarySearch, Equal and friends instead of hand-written loops.', minutes: 12, status: 'planned' },
      ],
    },
    {
      id: 'l2-m03-slice-internals',
      number: 3,
      title: 'Slice internals',
      summary: 'A slice header is (pointer, length, capacity). Understanding it explains sharing, growth and most slice bugs.',
      concepts: ['Slice header', 'Backing array', 'Sharing', 'Passing slices to functions', 'append and reallocation', 'copy'],
      dependsOn: ['l2-m02-slices'],
      lessons: [
        { id: 'l2-slices-internals', title: 'Slice internals: len, cap, append and copy', summary: 'The three-word header, how append grows the backing array, and how copy moves elements.', minutes: 18, status: 'planned' },
        { id: 'l2-slices-functions', title: 'Passing slices to functions', summary: 'Why a callee can change elements but not the caller’s length, and when to return the slice.', minutes: 12, status: 'planned' },
      ],
    },
    {
      id: 'l2-m04-len-cap',
      number: 4,
      title: 'Length and capacity',
      summary: 'len counts visible elements, cap counts room in the backing array; reslicing moves the window.',
      concepts: ['len', 'cap', 'Reslicing s[i:j]', 'Full slice expression s[i:j:k]', 'Preallocation with make([]T, 0, n)', 'Retaining large arrays'],
      dependsOn: ['l2-m03-slice-internals'],
      lessons: [
        { id: 'l2-len-cap-reslicing', title: 'Reslicing and the full slice expression', summary: 'How s[i:j] and s[i:j:k] set length and capacity, and limiting capacity to prevent overwrites.', minutes: 14, status: 'planned' },
        { id: 'l2-len-cap-prealloc', title: 'Preallocating and memory retention', summary: 'make with a capacity hint, and how a tiny subslice can keep a huge array alive.', minutes: 10, status: 'planned' },
      ],
    },
    {
      id: 'l2-m05-append-copy',
      number: 5,
      title: 'Append and copy',
      summary: 'Using append and copy correctly: growth, aliasing after append, and cloning, inserting and deleting elements.',
      concepts: ['append semantics', 'Always assign the result', 'Aliasing after append', 'copy return value', 'slices.Clone', 'slices.Insert / Delete', '2D slices'],
      dependsOn: ['l2-m04-len-cap'],
      lessons: [
        { id: 'l2-append-aliasing', title: 'append and the aliasing trap', summary: 'Why two appends to the same slice can overwrite each other, and how to reason about it.', minutes: 14, status: 'planned' },
        { id: 'l2-copy-clone-edit', title: 'copy, clone, insert and delete', summary: 'copy for exact transfers, slices.Clone for independence, slices.Insert/Delete for editing.', minutes: 12, status: 'planned' },
      ],
    },
    {
      id: 'l2-m06-maps',
      number: 6,
      title: 'Maps',
      summary: 'Built-in hash maps: creation, lookup with comma-ok, deletion, unordered iteration and common idioms.',
      concepts: ['map[K]V', 'make and literals', 'Comparable keys', 'Comma-ok', 'delete', 'clear', 'nil map writes panic', 'Random iteration order', 'Sets with map[K]struct{}', 'maps package'],
      dependsOn: ['l2-m02-slices'],
      lessons: [
        { id: 'l2-maps', title: 'Maps', summary: 'Creating maps, lookups with comma-ok, delete, nil maps, and why iteration order is randomized.', minutes: 16, status: 'planned' },
        { id: 'l2-maps-idioms', title: 'Map idioms: sets, counting and grouping', summary: 'map[K]struct{} sets, counters, grouping into slices, and sorted iteration with slices.Sorted(maps.Keys(m)).', minutes: 14, status: 'planned' },
        { id: 'l2-maps-reference', title: 'Maps are references (and not goroutine-safe)', summary: 'Passing maps to functions, values that are structs, and why concurrent writes are a fatal error.', minutes: 10, status: 'planned' },
      ],
    },
    {
      id: 'l2-m07-structs',
      number: 7,
      title: 'Structs',
      summary: 'Grouping named fields into a type: literals, zero values, comparison, anonymous structs and constructors.',
      concepts: ['type T struct', 'Field access', 'Keyed literals', 'Zero-value structs', 'Struct comparison', 'Anonymous structs', 'Constructor functions (NewT)', 'Useful zero values'],
      dependsOn: ['l1-m5-types', 'l1-m8-functions'],
      lessons: [
        { id: 'l2-structs', title: 'Structs', summary: 'Declaring struct types, keyed literals, zero values, copying and comparing structs.', minutes: 16, status: 'planned' },
        { id: 'l2-structs-constructors', title: 'Constructors and useful zero values', summary: 'NewT functions, validation at construction, and designing types whose zero value works.', minutes: 12, status: 'planned' },
      ],
    },
    {
      id: 'l2-m08-nested-structs',
      number: 8,
      title: 'Nested structs',
      summary: 'Structs containing structs, slices, maps and pointers, and what copying them really copies.',
      concepts: ['Struct fields of struct type', 'Nested literals', 'Shallow copies', 'Slices and maps inside structs', 'Pointer fields', 'Deep copy'],
      dependsOn: ['l2-m07-structs', 'l2-m06-maps'],
      lessons: [
        { id: 'l2-nested-structs', title: 'Nesting structs and composite fields', summary: 'Modeling hierarchies with nested structs, slices of structs and maps of structs.', minutes: 12, status: 'planned' },
        { id: 'l2-nested-copying', title: 'Shallow copies and deep copies', summary: 'Why copying a struct shares its slices and maps, and how to copy deliberately.', minutes: 12, status: 'planned' },
      ],
    },
    {
      id: 'l2-m09-struct-tags',
      number: 9,
      title: 'Struct tags',
      summary: 'String metadata on fields, read via reflection by packages like encoding/json.',
      concepts: ['Tag syntax', 'json:"name,omitempty"', 'json:"-"', 'Exported fields only', 'reflect.StructTag', 'go vet structtag check'],
      dependsOn: ['l2-m07-structs'],
      lessons: [
        { id: 'l2-struct-tags', title: 'Struct tags and JSON field mapping', summary: 'Tag syntax, json names, omitempty and "-", and why unexported fields are never marshaled.', minutes: 14, status: 'planned' },
      ],
    },
    {
      id: 'l2-m10-pointers',
      number: 10,
      title: 'Pointers',
      summary: 'Addresses, dereferencing and nil: sharing a variable instead of copying it, without pointer arithmetic.',
      concepts: ['*T', '&x', 'Dereference *p', 'nil pointers', 'new', 'Automatic dereference for struct fields', 'No pointer arithmetic', 'Pointers to escape copying'],
      dependsOn: ['l2-m07-structs', 'l1-m8-functions'],
      lessons: [
        { id: 'l2-pointers', title: 'Pointers', summary: 'Taking addresses, dereferencing, nil pointers and passing pointers to functions to mutate the caller’s data.', minutes: 16, status: 'planned' },
        { id: 'l2-pointers-new-escape', title: 'new, composite literal addresses and where values live', summary: 'new(T), new(expr) (Go 1.26), &T{...}, and a first look at escape analysis.', minutes: 12, status: 'planned' },
      ],
    },
    {
      id: 'l2-m11-pointer-receivers',
      number: 11,
      title: 'Pointer receivers',
      summary: 'Declaring methods, and choosing a value or pointer receiver depending on mutation and copying cost.',
      concepts: ['Method declarations', 'Receivers', 'Value receivers', 'Pointer receivers', 'Automatic & and * on calls', 'Addressability', 'Consistency rule'],
      dependsOn: ['l2-m10-pointers'],
      lessons: [
        { id: 'l2-methods-receivers', title: 'Methods and receivers', summary: 'Methods as functions with a receiver; value vs pointer receivers and when Go takes the address for you.', minutes: 16, status: 'planned' },
        { id: 'l2-receivers-choosing', title: 'Choosing a receiver type', summary: 'Mutation, large structs, sync fields and consistency: a decision checklist.', minutes: 10, status: 'planned' },
      ],
    },
    {
      id: 'l2-m12-value-pointer-semantics',
      number: 12,
      title: 'Value vs pointer semantics',
      summary: 'Designing types around one semantic: values that are copied safely, or entities shared through pointers.',
      concepts: ['Value semantics', 'Pointer semantics', 'Copying cost', 'Mutation visibility', 'Types that must not be copied (sync.Mutex)', 'go vet copylocks'],
      dependsOn: ['l2-m11-pointer-receivers'],
      lessons: [
        { id: 'l2-value-vs-pointer', title: 'Value vs pointer semantics', summary: 'time.Time vs *os.File: picking the semantic for a type and sticking to it.', minutes: 14, status: 'planned' },
        { id: 'l2-copy-safety', title: 'Types that must not be copied', summary: 'Why copying a struct containing a sync.Mutex is a bug, and how go vet catches it.', minutes: 10, status: 'planned' },
      ],
    },
    {
      id: 'l2-m13-methods',
      number: 13,
      title: 'Methods',
      summary: 'Methods on any defined type, method sets, and methods as values.',
      concepts: ['Methods on non-struct types', 'Method sets of T and *T', 'Method values', 'Method expressions', 'String() and fmt', 'No methods on non-local types'],
      dependsOn: ['l2-m11-pointer-receivers', 'l1-m8-functions', 'l1-m5-types'],
      lessons: [
        { id: 'l2-methods-defined-types', title: 'Methods on any defined type', summary: 'Methods on type Celsius float64 or type IDs []int, and the String() convention.', minutes: 12, status: 'planned' },
        { id: 'l2-method-sets', title: 'Method sets', summary: 'Which methods belong to T and to *T, and why that matters for interfaces.', minutes: 12, status: 'planned' },
        { id: 'l2-method-values', title: 'Method values and method expressions', summary: 'Binding t.M as a function value, and T.M as a function taking the receiver.', minutes: 10, status: 'planned' },
      ],
    },
    {
      id: 'l2-m14-packages',
      number: 14,
      title: 'Packages',
      summary: 'The unit of compilation and encapsulation: package clauses, imports, initialization and naming.',
      concepts: ['package clause', 'One package per directory', 'Import paths', 'Import aliases', 'Blank imports', 'init order across packages', 'Package naming', 'No import cycles'],
      dependsOn: ['l1-m3-first-program', 'l1-m2-setup'],
      lessons: [
        { id: 'l2-packages', title: 'Packages and imports', summary: 'Directories as packages, import paths vs package names, aliases and blank imports.', minutes: 14, status: 'planned' },
        { id: 'l2-packages-init', title: 'Package initialization and import cycles', summary: 'Dependency-ordered initialization, init functions, and why Go forbids import cycles.', minutes: 12, status: 'planned' },
      ],
    },
    {
      id: 'l2-m15-exported-identifiers',
      number: 15,
      title: 'Visibility and exported identifiers',
      summary: 'Capitalization is the access modifier: exported vs unexported names, and the internal directory rule.',
      concepts: ['Exported identifiers', 'Unexported identifiers', 'Exported fields and methods', 'internal/ packages', 'Unexported types with exported constructors', 'Doc comments'],
      dependsOn: ['l2-m14-packages', 'l2-m07-structs'],
      lessons: [
        { id: 'l2-exported-identifiers', title: 'Exported and unexported identifiers', summary: 'How the first letter controls visibility for types, fields, functions and methods.', minutes: 10, status: 'planned' },
        { id: 'l2-internal-packages', title: 'internal packages and API surface', summary: 'Restricting imports with internal/, and keeping a package’s exported API small.', minutes: 10, status: 'planned' },
      ],
    },
    {
      id: 'l2-m16-modules',
      number: 16,
      title: 'Modules and dependency management',
      summary: 'Versioned collections of packages: go.mod, go.sum, semantic import versioning and the go directive.',
      concepts: ['go.mod', 'go.sum', 'Module path', 'go get', 'go mod tidy', 'Semantic versioning', 'Major version suffix /v2', 'go and toolchain lines', 'Minimal version selection'],
      dependsOn: ['l2-m14-packages', 'l1-m2-setup'],
      lessons: [
        { id: 'l2-modules-deps', title: 'Adding and upgrading dependencies', summary: 'go get, go mod tidy, go.sum verification and reading a go.mod file.', minutes: 14, status: 'planned' },
        { id: 'l2-modules-versions', title: 'Versions, MVS and major versions', summary: 'Semantic versions, minimal version selection, /v2 import paths, and the go and toolchain lines.', minutes: 14, status: 'planned' },
      ],
    },
    {
      id: 'l2-m17-interfaces',
      number: 17,
      title: 'Interfaces',
      summary: 'Method-set contracts satisfied implicitly: the core abstraction mechanism in Go.',
      concepts: ['Interface types', 'Implicit satisfaction', 'Interface values (type, value)', 'Polymorphism', 'Small interfaces', 'io.Reader / io.Writer', 'fmt.Stringer'],
      dependsOn: ['l2-m13-methods'],
      lessons: [
        { id: 'l2-interfaces', title: 'Interfaces and implicit implementation', summary: 'Declaring interfaces, satisfying them without "implements", and calling through interface values.', minutes: 18, status: 'planned' },
        { id: 'l2-interfaces-stdlib', title: 'Interfaces in the standard library', summary: 'io.Reader, io.Writer, fmt.Stringer and error: why tiny interfaces compose so well.', minutes: 12, status: 'planned' },
      ],
    },
    {
      id: 'l2-m18-implicit-implementation',
      number: 18,
      title: 'Implicit implementation',
      summary: 'How satisfaction is checked, how to assert it at compile time, and why consumers should define interfaces.',
      concepts: ['Method sets and satisfaction', 'Pointer receivers and interfaces', 'var _ I = (*T)(nil)', 'Consumer-defined interfaces', 'Accept interfaces, return structs', 'Interface values: nil vs typed nil'],
      dependsOn: ['l2-m17-interfaces', 'l2-m13-methods'],
      lessons: [
        { id: 'l2-interface-satisfaction', title: 'Method sets and interface satisfaction', summary: 'Why *T satisfies an interface that T does not, and compile-time satisfaction checks.', minutes: 12, status: 'planned' },
        { id: 'l2-interface-design', title: 'Designing interfaces from the consumer side', summary: 'Define interfaces where they are used; accept interfaces, return concrete types.', minutes: 12, status: 'planned' },
        { id: 'l2-interface-nil', title: 'The nil interface trap', summary: 'An interface holding a nil pointer is not nil: the (type, value) pair explained.', minutes: 10, status: 'planned' },
      ],
    },
    {
      id: 'l2-m19-empty-interface-any',
      number: 19,
      title: 'The empty interface and any',
      summary: 'interface{} and its alias any: holding values of any type, and the type safety you give up.',
      concepts: ['interface{}', 'any (alias since Go 1.18)', 'Boxing values', 'Containers of any', 'fmt and any', 'Prefer generics or concrete types'],
      dependsOn: ['l2-m17-interfaces'],
      lessons: [
        { id: 'l2-any', title: 'any and the empty interface', summary: 'What any can hold, how values are stored in it, and when to prefer generics instead.', minutes: 10, status: 'planned' },
      ],
    },
    {
      id: 'l2-m20-type-assertions',
      number: 20,
      title: 'Type assertions',
      summary: 'Recovering the concrete type, or a different interface, from an interface value.',
      concepts: ['x.(T)', 'Comma-ok assertion', 'Panic on failed assertion', 'Asserting to an interface', 'Optional interface upgrades (e.g. io.WriterTo)'],
      dependsOn: ['l2-m19-empty-interface-any'],
      lessons: [
        { id: 'l2-type-assertions', title: 'Type assertions', summary: 'x.(T), the comma-ok form, and checking for optional capabilities with interface assertions.', minutes: 12, status: 'planned' },
      ],
    },
    {
      id: 'l2-m21-type-switches',
      number: 21,
      title: 'Type switches',
      summary: 'Branching on the dynamic type of an interface value.',
      concepts: ['switch v := x.(type)', 'Multiple types per case', 'nil case', 'default', 'Variable type per case'],
      dependsOn: ['l2-m20-type-assertions', 'l1-m7-control-flow'],
      lessons: [
        { id: 'l2-type-switches', title: 'Type switches', summary: 'Syntax, the bound variable’s type in each case, nil and multi-type cases.', minutes: 12, status: 'planned' },
      ],
    },
    {
      id: 'l2-m22-embedding',
      number: 22,
      title: 'Composition and embedding',
      summary: 'Building types from types: struct embedding, promoted fields and methods, and interface embedding.',
      concepts: ['Embedded fields', 'Promotion', 'Shadowing promoted names', 'Embedding pointers', 'Interface embedding', 'Composition over inheritance', 'Embedding is not subtyping'],
      dependsOn: ['l2-m17-interfaces', 'l2-m08-nested-structs'],
      lessons: [
        { id: 'l2-struct-embedding', title: 'Struct embedding and promotion', summary: 'Embedding a type, promoted fields and methods, and resolving name conflicts.', minutes: 14, status: 'planned' },
        { id: 'l2-interface-embedding', title: 'Embedding interfaces and composing behavior', summary: 'io.ReadWriter-style composition, and why embedding is delegation, not inheritance.', minutes: 12, status: 'planned' },
      ],
    },
    {
      id: 'l2-m23-error-handling',
      number: 23,
      title: 'Error handling',
      summary: 'The error interface, returning errors as the last result, checking them, and adding context.',
      concepts: ['error interface', 'errors.New', 'fmt.Errorf', 'if err != nil', 'Returning early', 'Adding context', 'Wrapping with %w', 'errors.Join', 'Handle once'],
      dependsOn: ['l2-m17-interfaces', 'l1-m8-functions'],
      lessons: [
        { id: 'l2-errors', title: 'Errors are values', summary: 'The error interface, (T, error) returns, checking and returning early, and why Go has no exceptions.', minutes: 16, status: 'planned' },
        { id: 'l2-errors-wrapping', title: 'Adding context and wrapping', summary: 'fmt.Errorf with %w, error chains, errors.Join, and handling an error exactly once.', minutes: 14, status: 'planned' },
      ],
    },
    {
      id: 'l2-m24-custom-errors',
      number: 24,
      title: 'Custom errors',
      summary: 'Sentinel errors and error types that carry structured information.',
      concepts: ['Sentinel errors (var ErrX = errors.New)', 'Error types', 'Pointer vs value receivers on Error()', 'Unwrap method', 'Exporting errors as API'],
      dependsOn: ['l2-m23-error-handling', 'l2-m11-pointer-receivers'],
      lessons: [
        { id: 'l2-sentinel-errors', title: 'Sentinel errors', summary: 'Package-level error values like io.EOF, and the API commitment they create.', minutes: 10, status: 'planned' },
        { id: 'l2-error-types', title: 'Custom error types', summary: 'Structs implementing error, carrying fields, and implementing Unwrap.', minutes: 14, status: 'planned' },
      ],
    },
    {
      id: 'l2-m25-errors-is-as',
      number: 25,
      title: 'errors.Is and errors.As',
      summary: 'Inspecting wrapped error chains by identity or by type.',
      concepts: ['errors.Is', 'errors.As', 'errors.AsType (Go 1.26)', 'errors.Unwrap', 'Is/As methods', 'Comparing with == is fragile'],
      dependsOn: ['l2-m24-custom-errors', 'l2-m20-type-assertions'],
      lessons: [
        { id: 'l2-errors-is-as', title: 'errors.Is, errors.As and errors.AsType', summary: 'Walking the error tree by value or by type, and why == and type assertions miss wrapped errors.', minutes: 14, status: 'planned' },
      ],
    },
    {
      id: 'l2-m26-panic-recover',
      number: 26,
      title: 'Panic and recover',
      summary: 'Panics for truly unrecoverable states, recover in deferred functions, and why they are not exceptions.',
      concepts: ['panic', 'Run-time panics', 'Unwinding and deferred calls', 'recover', 'An unrecovered panic in any goroutine crashes the program', 'Must-functions', 'Converting panics to errors at boundaries'],
      dependsOn: ['l2-m23-error-handling', 'l1-m7-control-flow'],
      lessons: [
        { id: 'l2-panic', title: 'panic and stack unwinding', summary: 'What triggers a panic, how deferred calls run during unwinding, and reading a panic trace.', minutes: 12, status: 'planned' },
        { id: 'l2-recover', title: 'recover and when to use it', summary: 'recover only works in deferred calls; recovering at API and goroutine boundaries.', minutes: 12, status: 'planned' },
      ],
    },
  ],
}
