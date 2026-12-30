# Spec 01 — Interactive Go Learning Academy

> Note (2026-12-30): the product is now called **Design with Machines Lab** (DECISIONS.md D-021). This spec keeps
> its original wording and file name.

> Received 2026-12-23. This is a faithful, condensed restatement of the original request. Every requirement
> and every curriculum item is preserved; only the explanatory prose is shortened.
> Follow-up instruction from the user: "implement all the phases in parallel."

## Goal
A visual-first, interactive, self-paced academy (Brilliant × roadmap.sh × visualgo × Exercism × Go docs)
that takes an experienced engineer who is new to Go to building production-grade Go independently.

## 1. Learner profile
Complete beginner in Go; software engineering background. Don't re-explain generic programming; explain
Go-specific concepts from first principles. Visual > text; interactive > passive; WHY > syntax.
For every major concept: what, why Go has it, problem solved, how it works internally, how to use, when to
use, common beginner mistakes.

## 2. Product
**A. Dashboard**: overall completion %, current level, current module and lesson, Continue button, roadmap,
completed lessons, upcoming lessons, daily streak, total learning time (if reliably measurable), quiz
performance, exercise completion, skills acquired, recommended next lesson. Progress bars, skill maps,
milestones. Immediately obvious where I am and what's next.
**B. Roadmap**: stages → modules → lessons. Each stage: objectives, concepts, prerequisites, estimated time,
exercises, mini projects, completion criteria. Show dependencies (Variables → Types → Functions → Structs →
Methods → Interfaces → Concurrency → Advanced). Explore, expand/collapse, completed vs locked, jump to
lessons, track prerequisites. **Never actually lock content**; show prerequisite recommendations.

## 3. Curriculum
**L1 Go Foundations** — goal: what Go is; first programs.
1 Intro (what/why/history/philosophy/where used/vs Python, JS, Java, Rust/strengths & limits/compiled
languages) · 2 Setup (install, toolchain, GOPATH & GOROOT, modules, editor, first program, go run/build/install)
· 3 First program (package main, func main, imports, printing, comments, execution flow) · 4 Variables &
constants (var, :=, const, naming, scope, zero values, type inference) · 5 Data types (ints, floats, strings,
bools, runes, bytes, conversion, aliases) · 6 Operators (arithmetic, comparison, logical, assignment,
precedence) · 7 Control flow (if/else, switch, for, range, break/continue, defer intro) · 8 Functions
(declarations, params, returns, multiple returns, named returns, variadic, anonymous, closures, recursion,
function values). Projects: CLI calculator, number guessing game, temperature converter, CLI quiz app.

**L2 Core Go** — 1 Arrays 2 Slices 3 Slice internals 4 Len & cap 5 Append & copy 6 Maps 7 Structs 8 Nested
structs 9 Struct tags 10 Pointers 11 Pointer receivers 12 Value vs pointer semantics 13 Methods 14 Packages
15 Visibility/exported identifiers 16 Modules & dependency mgmt 17 Interfaces 18 Implicit implementation
19 Empty interface & any 20 Type assertions 21 Type switches 22 Composition & embedding 23 Error handling
24 Custom errors 25 errors.Is/As 26 Panic & recover. Projects: expense tracker, contact manager, file-based
JSON DB, CLI task manager, inventory manager.

**L3 Intermediate Go** — 1 Project structure 2 Package design 3 Dependency mgmt 4 Stdlib exploration 5 Files
6 Read/write files 7 JSON 8 CSV 9 HTTP fundamentals 10 HTTP clients 11 HTTP servers 12 Routing
13 Middleware 14 context 15 Time & dates 16 Strings 17 Regexp 18 Reflection 19 Generics 20 Generic
functions & types 21 Constraints 22 Testing fundamentals 23 Table-driven tests 24 Fixtures 25 Benchmarks
26 Fuzzing 27 Mocking & DI 28 Logging 29 Structured logging. Projects: REST API, URL shortener, weather API
client, Markdown tool, file indexer, simple auth service.

**L4 Concurrency** (extensive visualization) — 1 Processes vs threads 2 Concurrency vs parallelism
3 Goroutines 4 How goroutines work 5 Scheduler 6 GOMAXPROCS 7 Channels 8 Buffered/unbuffered 9 Send/recv
10 Closing 11 Range over channels 12 select 13 Directions 14 Worker pools 15 Fan-in/out 16 Pipelines
17 Synchronization 18 Mutex 19 RWMutex 20 WaitGroup 21 Once 22 Atomics 23 Races 24 Deadlocks 25 Race
detector 26 Context cancellation 27 Timeouts/deadlines 28 Graceful shutdown 29 Patterns 30 Common mistakes.
Projects: concurrent scraper, parallel file processor, worker pool, URL checker, job system, concurrent
image processing.

**L5 Backend** — 1 HTTP architecture 2 REST design 3 net/http 4 Routing (stdlib & popular routers)
5 Requests 6 Responses 7 Middleware 8 Validation 9 Authn 10 JWT & sessions 11 Authz 12 Password hashing
13 SQL 14 PostgreSQL 15 database/sql 16 Drivers 17 Pooling 18 Transactions 19 Migrations 20 Repository
pattern 21 Caching 22 Redis 23 Background jobs 24 Message queues 25 WebSockets 26 Rate limiting 27 API docs
28 Config 29 Env vars 30 Graceful shutdown. Projects: production-style REST API, auth service, URL shortener
with analytics, task backend, real-time notification service.

**L6 Advanced Go** — 1 Memory model 2 Stack & heap 3 Escape analysis 4 GC 5 GC internals 6 Allocation
7 Struct layout 8 Alignment & padding 9 CPU profiling 10 Memory profiling 11 pprof 12 Execution tracing
13 Optimization 14 Compiler fundamentals 15 Interfaces internally 16 Reflection internals 17 unsafe
18 Build constraints 19 Cross-compilation 20 cgo 21 Assembly intro 22 Compiler optimizations 23 Linker
24 Runtime internals 25 Advanced generics 26 Advanced concurrency 27 Plugins 28 Custom tooling 29 CLI tools
30 Code generation. Projects: concurrent task scheduler, high-perf HTTP server, DI framework, logging
library, developer CLI.

**L7 Production Go** — 1 Clean architecture 2 DDD 3 Hexagonal 4 SOLID in Go 5 Dependency inversion
6 Maintainable packages 7 Microservices 8 Distributed systems 9 gRPC 10 Protobuf 11 Service-to-service
12 Distributed tracing 13 Metrics & observability 14 OpenTelemetry 15 Structured logging 16 Docker
17 Containerized Go 18 Kubernetes 19 CI/CD 20 GitHub Actions 21 Security 22 Vulnerability mgmt 23 Secrets
24 Production debugging 25 Performance monitoring 26 Load testing 27 Reliability 28 Deployment strategies
29 Incident handling. Capstones: SaaS backend, distributed job platform, real-time collaboration backend,
microservices app, production API (auth, PostgreSQL, Redis, Docker, tests, observability, CI/CD).

## 4. Visualizations (MOST IMPORTANT) — reusable, interactive, never decorative
A Memory (addresses, vars, values, pointers, stack/heap, step execution; pointers: deref & mutation;
slices: backing array, len, cap, append, reallocation) · B Code execution (current line, vars, call stack,
memory, returns, output; play/pause/next/prev/reset/speed) · C Goroutines (timelines, channels, blocking,
scheduler, sync, mutex; adjustable count; races, deadlocks; **label conceptual vs real runtime**)
· D Interfaces (method sets, implicit impl, interface values, assertions; connect type→interface)
· E HTTP (client → server → router → middleware → handler → DB → response; headers, status, JSON)
· F GC (heap, reachability, references, cycles, reclamation; add/remove refs) · G Database (connections,
pooling, queries, transactions, commit/rollback, concurrent ops).

## 5. Playground
Syntax highlighting, editable, Run, Reset, output & error panels, example solutions, challenge mode. Real Go
execution (WASM or sandboxed backend). Never pretend simulation is execution; label which is which.
Security: never run user code unisolated; timeouts; CPU/memory limits; no filesystem/network; no secrets.

## 6. Assessments
Concept checks, predict the output, find the bug, complete the code, coding challenges, debugging, mini
projects. Hints, expected output, tests, explanations, solutions (not revealed until attempted),
difficulty. Grade with real Go execution where possible.

## 7. Lesson format (every lesson)
1 Concept intro 2 Analogy 3 Visual 4 How Go implements it 5 Code example 6 Playground 7 Step-by-step
execution 8 Common mistakes 9 Best practices 10 Knowledge check 11 Hands-on exercise 12 Summary 13 Further
reading. Focused, progressive disclosure.

## 8. Resources
Official: go.dev, go.dev/doc, go.dev/tour, go.dev/play, go.dev/blog, pkg.go.dev, go.dev/ref/spec. Others:
gobyexample.com, exercism.org/tracks/go, roadmap.sh/golang, github.com/uber-go/guide,
github.com/golang-standards/project-layout, github.com/ardanlabs/gotraining. Verify every URL; never invent.
Target latest stable Go; verify version & changes.

## 9. Projects section
Per project: description, what I'll learn, required concepts, features, architecture, folder structure,
milestones, testing, stretch goals, evaluation. Tiers: beginner (calculator, CLI task manager, expense
tracker), intermediate (REST API, URL shortener, concurrent scraper, file tool), advanced (auth service,
job queue, real-time notifications, high-perf API), professional (SaaS backend, distributed workers,
microservices). Guide incrementally; don't hand out full source.

## 10. Gamification
Streaks, XP, module badges, skill levels, milestones, quiz scores, project achievements, stats. Track real
progress. Skill map: fundamentals, data structures, interfaces, errors, concurrency, networking, testing,
backend, performance, production. Spaced repetition for weak concepts. Mark lesson "needs revision".

## 11. Search & navigation
Global search (concepts, syntax, functions, packages, stdlib APIs, lessons, projects, exercises). Glossary.
Quick reference: syntax, commands, stdlib, patterns, errors, concurrency, testing.

## 12. Design
Premium, minimal, great typography, calm hierarchy, light/dark, beautiful code, subtle purposeful animation,
responsive. Avoid generic SaaS look, heavy gradients, glassmorphism, color overload, giant paragraphs,
decorative animation, clutter. Consistent visual language per entity (vars, memory, functions, goroutines,
channels, interfaces, requests, DB). Reduced-motion support.

## 13. Architecture
Inspect repo first. Suggested: React/TS, Tailwind, component system, Motion, Monaco/CodeMirror, SVG,
Zustand; Go backend if needed; local persistence for single-user MVP. Models: Course, Stage, Module, Lesson,
Exercise, Quiz, Project, Progress, Achievement, Preferences. Content separate from UI. Reusable viz.

## 14. UX
Responsive; autosave; resume last lesson; bookmarks; themes; keyboard nav; accessible labels; diagrams not
color-only; loading/empty/error states; no account; localStorage/IndexedDB; extensible for sync.

## 15. Content quality
Accurate, idiomatic, compiles on the target version, trade-offs, spec vs implementation, careful concurrency
& memory explanations, real-world examples, mistakes & debugging, small examples, gradual complexity. No
invented claims. Note version differences. Advanced: separate spec / stdlib / runtime / general CS.

## 16. Phases
1 Foundation (architecture, design system, dashboard, roadmap, lesson layout, nav, persistence) · 2 Learning
engine (lesson components, quizzes, exercises, completion, bookmarks, glossary) · 3 Visualization engine
· 4 Playground (real execution, editor, panels, evaluation, limits) · 5 Content (beginner first; no empty
placeholders claimed complete) · 6 Projects & assessments (milestones, tests, SRS) · 7 QA (navigation,
persistence, diagrams, execution, links, examples, responsive, a11y, console errors, performance).

## 17. Definition of done
Roadmap, dashboard, lesson navigation, real content, interactive visuals, runnable code, exercises & quizzes,
progress, persistence, search & glossary, projects, responsive, themes. **Level 1 fully implemented**; the
rest has a defined structure and content plan; never present unfinished content as complete.

## 18. Working style
Own it as lead engineer; implement, don't just plan; small verifiable milestones; no dead buttons; no fake
data; no decorative visuals; at each milestone run, test, fix, summarize, name the next milestone.
