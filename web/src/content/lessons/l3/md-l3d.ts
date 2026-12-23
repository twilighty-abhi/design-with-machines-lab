/** Authoring helpers for Level 3 modules 22–29 (testing and logging). Pure functions and strings, no UI. */

/** Joins markdown paragraphs/blocks with a blank line. */
export const md = (...parts: string[]): string => parts.join('\n\n')

/** A static (non-runnable) fenced code block for use inside Md. */
export const fence = (code: string, lang = 'go'): string =>
  '```' + lang + '\n' + code.replace(/^\n+/, '').replace(/\s+$/, '') + '\n```'

/**
 * Go source of a grader helper for exercises where the learner writes tests.
 * `passes(f)` runs f as a separate, isolated test (via testing.RunTests) with
 * its output discarded and reports whether it passed. Graders use it to run
 * the learner's test function against deliberately broken implementations
 * (mutants) without failing the outer test. Needs imports "os" and "testing".
 */
export const goPasses = `// passes runs test in isolation, with its output discarded, and reports
// whether it passed. The grader uses it to run your tests against
// deliberately broken implementations: a good test must fail on them.
func passes(test func(t *testing.T)) bool {
	if null, err := os.OpenFile(os.DevNull, os.O_WRONLY, 0); err == nil {
		stdout := os.Stdout
		os.Stdout = null
		defer func() {
			os.Stdout = stdout
			null.Close()
		}()
	}
	return testing.RunTests(func(string, string) (bool, error) { return true, nil },
		[]testing.InternalTest{{Name: "mutant", F: test}})
}`
