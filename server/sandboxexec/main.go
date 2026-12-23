// Command sandboxexec is the tiny static helper that runs as the first process
// inside the bubblewrap sandbox. It applies resource limits (soft == hard, so
// they cannot be raised again) and then execs the target program.
//
// Limits are applied inside the sandbox on purpose: RLIMIT_NPROC is accounted
// per (user namespace, uid), so setting it after bwrap has created the new user
// namespace limits only the tasks of this sandbox, not every process the host
// user owns.
//
// Usage: sandboxexec -cpu S -as BYTES -fsize BYTES -nofile N -nproc N -- prog [args...]
package main

import (
	"flag"
	"fmt"
	"os"
	"strings"
	"syscall"
)

func main() {
	cpu := flag.Uint64("cpu", 10, "RLIMIT_CPU seconds")
	as := flag.Uint64("as", 1<<30, "RLIMIT_AS bytes (0: leave unlimited, for race mode in a cgroup)")
	fsize := flag.Uint64("fsize", 16<<20, "RLIMIT_FSIZE bytes")
	nofile := flag.Uint64("nofile", 64, "RLIMIT_NOFILE")
	nproc := flag.Uint64("nproc", 64, "RLIMIT_NPROC (tasks in this sandbox)")
	probe := flag.Bool("probe", false, "print ok and exit (sandbox self-test)")
	flag.Parse()

	if *probe {
		fmt.Println("sandbox-ok")
		return
	}
	args := flag.Args()
	if len(args) == 0 {
		fmt.Fprintln(os.Stderr, "sandboxexec: no program given")
		os.Exit(125)
	}

	limits := []struct {
		res int
		val uint64
	}{
		{syscall.RLIMIT_CPU, *cpu},
		{syscall.RLIMIT_AS, *as},
		{syscall.RLIMIT_FSIZE, *fsize},
		{syscall.RLIMIT_NOFILE, *nofile},
		{6 /* RLIMIT_NPROC */, *nproc},
		{4 /* RLIMIT_CORE */, 0},
	}
	for _, l := range limits {
		if l.res == syscall.RLIMIT_AS && l.val == 0 {
			continue
		}
		rl := syscall.Rlimit{Cur: l.val, Max: l.val}
		if l.res == syscall.RLIMIT_CPU && l.val > 0 {
			// SIGXCPU at the soft limit, SIGKILL one second later.
			rl.Max = l.val + 1
		}
		if err := syscall.Setrlimit(l.res, &rl); err != nil {
			fmt.Fprintf(os.Stderr, "sandboxexec: setrlimit %d: %v\n", l.res, err)
			os.Exit(125)
		}
	}
	// bwrap always sets PWD after its own setup; drop it so the program sees only
	// the variables the runner chose explicitly.
	env := make([]string, 0, len(os.Environ()))
	for _, kv := range os.Environ() {
		if !strings.HasPrefix(kv, "PWD=") {
			env = append(env, kv)
		}
	}
	err := syscall.Exec(args[0], args, env)
	fmt.Fprintf(os.Stderr, "sandboxexec: exec %s: %v\n", args[0], err)
	os.Exit(126)
}
