import { Eyebrow } from '../components/ui.tsx'
import { Playground } from '../components/Playground.tsx'

const HELLO = `package main

import "fmt"

func main() {
	fmt.Println("Hello, Gopher!")
}
`
export default function PlaygroundPage() {
  return (
    <div className="mx-auto max-w-4xl space-y-4">
      <div>
        <Eyebrow>Playground</Eyebrow>
        <h1 className="text-3xl font-semibold tracking-tight text-ink">Scratchpad</h1>
        <p className="mt-1 text-ink-2">A single-file <code className="font-mono text-sm">package main</code> program, compiled and run by the real Go toolchain in an isolated sandbox: no network, no host files, limited CPU, memory and time. Your code is saved locally.</p>
      </div>
      <Playground initialCode={HELLO} draftKey="scratch" />
    </div>
  )
}
