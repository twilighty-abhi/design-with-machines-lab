import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l6c.ts'

export const lesson: Lesson = {
  id: 'l6-cross-compilation',
  moduleId: 'l6-m19-cross-compilation',
  title: 'One machine, every platform',
  minutes: 14,
  glossary: ['cross-compilation', 'cgo', 'build-constraint', 'go-build'],
  objectives: [
    'Cross-compile with GOOS and GOARCH and list supported targets with go tool dist list',
    'Explain why pure-Go programs cross-compile with no extra tools, and what cgo changes',
    'Produce static binaries with CGO_ENABLED=0',
    'Make builds reproducible with -trimpath and verify the result',
    'Write code that stays correct across word sizes and byte orders',
  ],
  skills: ['production'],
  intro: md(
    "In most compiled languages, building a Windows binary on Linux means installing a cross toolchain: a compiler, a linker and a C library for the target. In Go it means setting two environment variables:",
    fence(`GOOS=windows GOARCH=amd64 go build -o app.exe .`, 'text'),
    "This works because the gc toolchain has **its own compiler, assembler and linker for every supported target**, and the standard library talks to each OS directly (system calls on Linux, the Win32 API on Windows) rather than through the platform's C library. As long as your program and its dependencies are pure Go, every target is one command away.",
    "The exception is **cgo**. Once C code is involved, you need a C compiler for the target, and cross-compilation gets as hard as it is in C. That's a big reason Go teams avoid cgo when they can.",
  ),
  analogy: md(
    "A pure-Go build is a self-contained print shop: it has its own presses for every paper size, so printing a different format is just a setting. Bringing in cgo is like ordering one component from an outside supplier: now every format needs a matching supplier, and you can't print until they deliver.",
  ),
  visual: {
    spec: { kind: 'toolchain', props: { command: 'build' } },
    caption: md(
      "The pipeline is the same for every target. GOOS and GOARCH change which files are selected (build constraints, at **load**), which backend generates code (**compile to machine code**: amd64, arm64, wasm, ...) and which object format the **linker** writes (ELF, Mach-O, PE, wasm). The build cache keys include the target, so a cross build doesn't reuse native artifacts.",
    ),
  },
  internals: md(
    "### Targets",
    "`go tool dist list` prints every supported GOOS/GOARCH pair. Go 1.27.5 lists 47:",
    fence(`aix/ppc64 android/386 android/amd64 android/arm android/arm64 darwin/amd64 darwin/arm64
dragonfly/amd64 freebsd/386 freebsd/amd64 freebsd/arm freebsd/arm64 illumos/amd64 ios/amd64
ios/arm64 js/wasm linux/386 linux/amd64 linux/arm linux/arm64 linux/loong64 linux/mips
linux/mips64 linux/mips64le linux/mipsle linux/ppc64 linux/ppc64le linux/riscv64 linux/s390x
netbsd/386 netbsd/amd64 netbsd/arm netbsd/arm64 openbsd/386 openbsd/amd64 openbsd/arm
openbsd/arm64 openbsd/ppc64 openbsd/riscv64 plan9/386 plan9/amd64 plan9/arm solaris/amd64
wasip1/wasm windows/386 windows/amd64 windows/arm64`, 'text'),
    "Some targets have extra knobs: `GOAMD64=v1..v4` (minimum x86-64 feature level, default v1), `GOARM` for 32-bit ARM, `GOARM64`. Run `go help environment` for the full list.",
    "### Recorded: one program, six platforms",
    "Built on linux/amd64 with Go 1.27.5, no extra tools installed. Output of `file` on the results:",
    fence(`hello-darwin-arm64:      Mach-O 64-bit arm64 executable, flags:<|DYLDLINK|PIE>
hello-js-wasm.wasm:      WebAssembly (wasm) binary module version 0x1 (MVP)
hello-linux-amd64:       ELF 64-bit LSB executable, x86-64, version 1 (SYSV), statically linked, ...
hello-linux-arm64:       ELF 64-bit LSB executable, ARM aarch64, version 1 (SYSV), statically linked, ...
hello-wasip1-wasm.wasm:  WebAssembly (wasm) binary module version 0x1 (MVP)
hello-windows-amd64.exe: PE32+ executable (console) x86-64, for MS Windows, 16 sections`, 'text'),
    "`ldd hello-linux-amd64` says `not a dynamic executable`: a pure-Go Linux binary needs no shared libraries at all, so it runs in a `FROM scratch` container. (On macOS, Go binaries link against the system's `libSystem`, as Apple requires, but still need no C toolchain to build.)",
    "### CGO_ENABLED",
    "From the cgo docs: cgo is *enabled by default for native builds* where it is expected to work, and *disabled by default when cross-compiling* and when no C compiler is found. With cgo disabled, files that `import \"C\"` are excluded from the build (cgo acts as an implicit build constraint), and packages like `net` and `os/user` fall back to pure-Go implementations. Setting `CGO_ENABLED=0` explicitly is the common way to guarantee a static, portable binary. If you force `CGO_ENABLED=1` without a C toolchain for the target, the build fails. Recorded on a linux/amd64 machine whose only C compiler is the native x86-64 gcc: the go command hands arm64 assembly to it, and it can't assemble it.",
    fence(`$ CGO_ENABLED=1 GOOS=linux GOARCH=arm64 go build .
# runtime/cgo
gcc_arm64.S: Assembler messages:
gcc_arm64.S:30: Error: no such instruction: \`stp x29,x30,[sp,'
gcc_arm64.S:34: Error: operand size mismatch for \`mov'
...`, 'text'),
    "On a machine with no gcc at all, the error is instead `cgo: C compiler \"gcc\" not found`. The fix is a cross C toolchain for the target, named with `CC=aarch64-linux-gnu-gcc` (or `zig cc`), which is exactly the extra setup pure Go avoids.",
    "### -trimpath and reproducible builds",
    "By default the binary records absolute source paths (for stack traces and debug info), so the same code built in two directories gives two different binaries. `-trimpath` rewrites them to module paths like `example.com/hello/main.go`. Recorded: building the same module in two directories with Go 1.27.5:",
    fence(`$ sha256sum x1/plain x2/plain x1/trimmed x2/trimmed
3395118510c61d24de32cddf0563a4246846126bc9c8e28be2e2ff3748f9aa71  x1/plain
843e933d49625d3e26e3e75e76d332699feda6d286417a89b1cc1a18ae5df5ad  x2/plain
4f7f45d0ad7bfe58d560f212046aaf05c06a1adf46ffc2c2c4f187d5e0f13f45  x1/trimmed
4f7f45d0ad7bfe58d560f212046aaf05c06a1adf46ffc2c2c4f187d5e0f13f45  x2/trimmed`, 'text'),
    "Without `-trimpath` the hashes differ; with it they're identical. The Go toolchain itself has been built reproducibly since Go 1.21, so with the same Go version, the same source, the same flags and `-trimpath`, anyone can rebuild your binary bit-for-bit and verify it.",
  ),
  deepDive: md(
    "### Reading the target back out of a binary",
    "`go version -m` prints the build settings the toolchain embedded (recorded for the trimmed linux/amd64 build):",
    fence(`$ go version -m hello
hello: go1.27.5
	path	example.com/hello
	mod	example.com/hello	(devel)
	build	-buildmode=exe
	build	-compiler=gc
	build	-trimpath=true
	build	CGO_ENABLED=0
	build	GOARCH=amd64
	build	GOOS=linux
	build	GOAMD64=v1`, 'text'),
    "This is invaluable when someone reports a bug against \"the binary\": you can tell exactly how it was built. The linker lesson covers this metadata in detail.",
    "### Running what you built",
    "Some foreign binaries run locally: a `GOARCH=386` binary runs on most amd64 Linux machines; `wasip1/wasm` runs under a WASI runtime such as wasmtime; with `binfmt_misc` and QEMU, Linux can run arm64 binaries transparently. `go test` can use this too: `go test -exec` names a program used to run the test binary on the target.",
    "### A typical release matrix",
    fence(`for target in linux/amd64 linux/arm64 darwin/arm64 windows/amd64; do
	os=\${target%/*}; arch=\${target#*/}
	ext=""; [ "$os" = windows ] && ext=.exe
	CGO_ENABLED=0 GOOS=$os GOARCH=$arch \\
		go build -trimpath -o "dist/app-$os-$arch$ext" .
done`, 'bash'),
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"encoding/binary"
	"fmt"
	"runtime"
	"strconv"
	"unsafe"
)

func main() {
	fmt.Println("target:", runtime.GOOS+"/"+runtime.GOARCH)
	fmt.Println("int bits:", strconv.IntSize)
	fmt.Println("pointer bytes:", unsafe.Sizeof(uintptr(0)))

	var b [2]byte
	binary.NativeEndian.PutUint16(b[:], 1)
	fmt.Println("little-endian:", b[0] == 1)
	fmt.Println("compiler:", runtime.Compiler)
}`,
    expectedOutput: `target: linux/amd64
int bits: 64
pointer bytes: 8
little-endian: true
compiler: gc`,
  },
  walkthrough: [
    { lines: [12, 12], text: "`runtime.GOOS` and `runtime.GOARCH` are constants fixed at **build** time: they describe the target the binary was compiled for, not the machine it happens to run on. The sandbox builds for linux/amd64." },
    { lines: [13, 14], text: "`int`, `uint` and `uintptr` follow the target's word size. Recorded: the same program built with `GOARCH=386` and run on the same machine prints `target: linux/386`, `int bits: 32` and `pointer bytes: 4`." },
    { lines: [16, 18], text: "`binary.NativeEndian` (Go 1.21) uses the target's byte order. amd64, arm64 and 386 are little-endian; s390x and ppc64 are big-endian. Code that writes memory directly to disk or the network inherits this difference." },
    { lines: [19, 19], text: "`runtime.Compiler` is `gc` for the standard toolchain, the same word used as a build tag." },
  ],
  mistakes: [
    {
      title: 'Assuming int is 64 bits',
      wrong: `var total int = 3_000_000_000 // fine on amd64`,
      right: `var total int64 = 3_000_000_000`,
      explanation: md(
        "`int` is 32 bits on 386, arm, mips and mipsle. A constant that doesn't fit is a compile error there, and `GOARCH=386 go vet` or build shows it:",
        fence(`cannot use 3_000_000_000 (untyped int constant 3000000000) as int value in variable declaration (overflows)`, 'text'),
        "Worse are run-time values that silently wrap. Use `int64` for quantities that can exceed 2^31, such as file sizes, byte counts and Unix-nanosecond timestamps.",
      ),
    },
    {
      title: 'Forgetting that cgo silently changes behavior',
      wrong: `# built natively with cgo on, deployed elsewhere
go build -o app .   # cgo on by default: dynamically links glibc`,
      right: `CGO_ENABLED=0 go build -trimpath -o app .`,
      explanation: "On a Linux machine with gcc, a native build may enable cgo (for `net` or `os/user`), producing a binary that is dynamically linked against glibc. It then fails in a `scratch` or Alpine (musl) container with a confusing \"not found\" error for the binary itself, because the dynamic loader is missing. Set `CGO_ENABLED=0` when you want a static binary, and check with `go version -m` or `ldd`.",
    },
    {
      title: 'Reading host values instead of target values',
      wrong: `// in a build script, deciding the output name:
name := "app"
if runtime.GOOS == "windows" { name += ".exe" } // the OS running the script!`,
      right: `goos := os.Getenv("GOOS")
if goos == "" {
	goos = runtime.GOOS
}
if goos == "windows" { name += ".exe" }`,
      explanation: "`runtime.GOOS` describes the binary it's compiled into. In a release tool that runs on Linux and builds for Windows, it says `linux`. Use the target you're passing to the build (or `go env GOOS`), not the tool's own platform.",
    },
  ],
  bestPractices: [
    "Build release binaries with `CGO_ENABLED=0 go build -trimpath` unless you truly need cgo.",
    "Cross-build every supported GOOS/GOARCH in CI, even if you only run tests natively; it catches missing build-constraint fallbacks.",
    "Use sized integers (`int64`, `uint32`) for data that crosses process boundaries, and `encoding/binary` with an explicit byte order.",
    "Record and verify build settings with `go version -m`.",
    "Pin the Go version (the `toolchain` line in go.mod) for reproducible release builds.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'Why can a pure-Go program be cross-compiled for Windows on a Linux laptop with no extra installs?',
      options: [
        'Go compiles to a portable bytecode that each OS interprets',
        'The gc toolchain contains compiler backends and linkers for all its targets, and the standard library calls each OS directly instead of through a C library',
        'Go downloads a Windows SDK automatically on first use',
        'Windows can run Linux ELF binaries',
      ],
      answer: 1,
      explanation: "Go produces native machine code, and the go command ships everything needed for every port. Only cgo brings back the need for a target C toolchain.",
    },
    {
      kind: 'mcq',
      prompt: 'On a Linux machine **without** gcc, you run `go build` on a package whose only file has `import "C"`. What happens?',
      options: [
        'It builds a static binary with the C code stubbed out',
        'It fails with `build constraints exclude all Go files`, because cgo is disabled and cgo files are excluded',
        'It downloads gcc',
        'It builds, but panics when the C function is called',
      ],
      answer: 1,
      explanation: "With no C compiler, CGO_ENABLED defaults to 0, and files importing \"C\" carry an implicit `cgo` constraint. Recorded message: `package example.com/cgoapp: build constraints exclude all Go files in ...`.",
    },
    {
      kind: 'mcq',
      prompt: 'Two engineers build the same commit with the same Go version and flags, in different directories, and get different SHA-256 hashes. Which flag most likely fixes this?',
      options: ['`-ldflags=-s`', '`-trimpath`', '`-race`', '`-a`'],
      answer: 1,
      explanation: "Absolute source paths are embedded in the binary. `-trimpath` replaces them with module-relative paths; the recorded experiment above produced identical hashes with it and different hashes without it.",
    },
    {
      kind: 'findbug',
      prompt: 'This code computes a byte offset and fails only on 32-bit ARM devices with files over 2 GiB. Click the line that causes it.',
      code: `func offsetOf(record int, recordSize int) int {
	return record * recordSize
}

func readRecord(f *os.File, record int) ([]byte, error) {
	buf := make([]byte, 512)
	_, err := f.ReadAt(buf, int64(offsetOf(record, 512)))
	return buf, err
}`,
      bugLines: [1],
      explanation: "On 32-bit targets `int` is 32 bits, so `record * recordSize` overflows past 2^31 before it is converted to `int64`. Do the arithmetic in `int64`: `func offsetOf(record, recordSize int64) int64`.",
    },
  ],
  exercises: [
    {
      id: 'l6-cross-compilation-ex1',
      title: 'Generate a release matrix',
      kind: 'challenge',
      difficulty: 'medium',
      prompt: md(
        "Implement `BuildCommand(app, target string) (string, error)`. `target` is `GOOS/GOARCH` as printed by `go tool dist list`. Return the shell command that builds a static, reproducible binary:",
        fence(`CGO_ENABLED=0 GOOS=linux GOARCH=arm64 go build -trimpath -o dist/app-linux-arm64 .`, 'text'),
        "Windows binaries get a `.exe` suffix and `wasm` binaries a `.wasm` suffix. Return an error if `target` isn't exactly two non-empty parts separated by `/`.",
      ),
      starter: `package main

import "fmt"

// BuildCommand returns the go build command line for app on target ("GOOS/GOARCH").
func BuildCommand(app, target string) (string, error) {
	// TODO
	return "", nil
}

func main() {
	cmd, err := BuildCommand("app", "windows/amd64")
	fmt.Println(cmd, err)
}`,
      solution: `package main

import (
	"fmt"
	"strings"
)

// BuildCommand returns the go build command line for app on target ("GOOS/GOARCH").
func BuildCommand(app, target string) (string, error) {
	goos, goarch, ok := strings.Cut(target, "/")
	if !ok || goos == "" || goarch == "" || strings.Contains(goarch, "/") {
		return "", fmt.Errorf("bad target %q, want GOOS/GOARCH", target)
	}
	ext := ""
	switch {
	case goos == "windows":
		ext = ".exe"
	case goarch == "wasm":
		ext = ".wasm"
	}
	out := fmt.Sprintf("dist/%s-%s-%s%s", app, goos, goarch, ext)
	return fmt.Sprintf("CGO_ENABLED=0 GOOS=%s GOARCH=%s go build -trimpath -o %s .", goos, goarch, out), nil
}

func main() {
	cmd, err := BuildCommand("app", "windows/amd64")
	fmt.Println(cmd, err)
}`,
      hints: [
        "`strings.Cut(target, \"/\")` splits on the first slash and reports whether it found one.",
        "Reject empty parts and a second slash in the remainder.",
        "Build the output path first (`dist/app-GOOS-GOARCH` plus the extension), then the whole command with `fmt.Sprintf`.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import "testing"

func TestBuildCommand(t *testing.T) {
	cases := map[string]string{
		"linux/arm64":   "CGO_ENABLED=0 GOOS=linux GOARCH=arm64 go build -trimpath -o dist/app-linux-arm64 .",
		"windows/amd64": "CGO_ENABLED=0 GOOS=windows GOARCH=amd64 go build -trimpath -o dist/app-windows-amd64.exe .",
		"wasip1/wasm":   "CGO_ENABLED=0 GOOS=wasip1 GOARCH=wasm go build -trimpath -o dist/app-wasip1-wasm.wasm .",
		"darwin/arm64":  "CGO_ENABLED=0 GOOS=darwin GOARCH=arm64 go build -trimpath -o dist/app-darwin-arm64 .",
	}
	for target, want := range cases {
		got, err := BuildCommand("app", target)
		if err != nil || got != want {
			t.Errorf("BuildCommand(%q) =\\n %q, %v\\nwant\\n %q", target, got, err, want)
		}
	}
}

func TestBadTargets(t *testing.T) {
	for _, bad := range []string{"linux", "/amd64", "linux/", "linux/amd64/v3", ""} {
		if _, err := BuildCommand("app", bad); err == nil {
			t.Errorf("BuildCommand(%q) should fail", bad)
		}
	}
}`,
      },
      expectedOutputDescription: 'Both tests pass.',
    },
    {
      id: 'l6-cross-compilation-ex2',
      title: 'Will it fit in an int?',
      kind: 'complete',
      difficulty: 'easy',
      prompt: md(
        "Portable code sometimes has to check whether an `int64` can be stored in an `int` on a given target. Implement `FitsInt(n int64, intBits int) bool`, where `intBits` is 32 or 64 (what `strconv.IntSize` reports on that target).",
      ),
      starter: `package main

import (
	"fmt"
	"strconv"
)

// FitsInt reports whether n is representable as an int that is intBits wide.
func FitsInt(n int64, intBits int) bool {
	// TODO
	return true
}

func main() {
	fmt.Println(FitsInt(3_000_000_000, 32), FitsInt(3_000_000_000, strconv.IntSize))
}`,
      solution: `package main

import (
	"fmt"
	"math"
	"strconv"
)

// FitsInt reports whether n is representable as an int that is intBits wide.
func FitsInt(n int64, intBits int) bool {
	if intBits == 64 {
		return true
	}
	return n >= math.MinInt32 && n <= math.MaxInt32
}

func main() {
	fmt.Println(FitsInt(3_000_000_000, 32), FitsInt(3_000_000_000, strconv.IntSize))
}`,
      hints: [
        "Every int64 fits in a 64-bit int.",
        "For 32 bits, compare against `math.MinInt32` and `math.MaxInt32`.",
        "Both bounds are inclusive.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"math"
	"testing"
)

func TestFitsInt(t *testing.T) {
	cases := []struct {
		n    int64
		bits int
		want bool
	}{
		{0, 32, true},
		{math.MaxInt32, 32, true},
		{math.MaxInt32 + 1, 32, false},
		{math.MinInt32, 32, true},
		{math.MinInt32 - 1, 32, false},
		{3_000_000_000, 32, false},
		{3_000_000_000, 64, true},
		{math.MinInt64, 64, true},
	}
	for _, c := range cases {
		if got := FitsInt(c.n, c.bits); got != c.want {
			t.Errorf("FitsInt(%d, %d) = %v, want %v", c.n, c.bits, got, c.want)
		}
	}
}`,
      },
      expectedOutputDescription: '`TestFitsInt` passes.',
    },
  ],
  summary: [
    'GOOS=... GOARCH=... go build cross-compiles; go tool dist list shows all 47 targets in Go 1.27.',
    'Pure Go needs no extra tools because the toolchain has every backend and the std library calls each OS directly.',
    'cgo is off by default when cross-compiling or without a C compiler; CGO_ENABLED=0 gives static, portable binaries.',
    '-trimpath removes local paths, making builds reproducible across machines and directories.',
    'runtime.GOOS/GOARCH are the build target; int size and byte order vary by target.',
  ],
  furtherReading: [
    { title: 'Installing Go from source: $GOOS and $GOARCH', url: 'https://go.dev/doc/install/source#environment', kind: 'official' },
    { title: 'cmd/go: environment variables', url: 'https://pkg.go.dev/cmd/go#hdr-Environment_variables', kind: 'official' },
    { title: 'Perfectly Reproducible, Verified Go Toolchains', url: 'https://go.dev/blog/rebuild', kind: 'blog' },
    { title: 'cmd/cgo (when cgo is enabled)', url: 'https://pkg.go.dev/cmd/cgo', kind: 'official' },
  ],
  thinking: {
    model: 'A Go toolchain carries every pure-Go target with it, so cross-compiling is just setting GOOS and GOARCH. cgo is what ties a build to a C toolchain for the target; once it is in, cross-compiling becomes a C problem.',
    questions: [
      'Which targets do I ship to, including 32-bit and big-endian ones?',
      'Does anything in the build (my code or a dependency) use cgo?',
      'Is the binary meant to be static, and is CGO_ENABLED set explicitly so behaviour does not depend on the host?',
      'Does the code assume int is 64 bits, a byte order, or values from the host rather than the target?',
    ],
    approach: [
      'List targets with go tool dist list and build each in CI with explicit GOOS and GOARCH.',
      'Set CGO_ENABLED=0 for pure-Go static binaries, and note any dependency that changes behaviour without cgo (such as resolvers).',
      'Add -trimpath and pinned toolchain versions, then rebuild and compare hashes to confirm reproducibility.',
      'Run tests on at least one 32-bit target (GOARCH=386 runs on amd64 hosts) to catch int-size bugs.',
    ],
    rulesOfThumb: [
      'cgo is disabled by default when cross-compiling unless you configure a C compiler, which silently changes what gets built.',
      'Use int64 for values that can exceed 2^31, such as file sizes and timestamps.',
      'Use encoding/binary with an explicit byte order for anything that crosses machines.',
      'runtime.GOOS reflects the target the binary was built for, which is what code should check.',
    ],
    misconceptions: [
      { myth: 'If it builds for the target, it behaves the same there.', reality: 'Word size, byte order, cgo-dependent packages and OS behaviour can still differ; test on or emulate the target.' },
    ],
    models: ['boundaries-and-contracts', 'what-if-it-fails'],
  },
}
