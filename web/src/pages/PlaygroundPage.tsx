import { PageHeader } from '../components/ui.tsx'
import { STATIC_SITE } from '../lib/site.ts'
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
      <PageHeader eyebrow="Playground" title="Scratchpad" lead={STATIC_SITE ? 'The website cannot compile Go. You can write code here and it is saved in this browser; install Design with Machines Lab to run it with the real toolchain.' : <>Write a single-file <code className="font-mono text-sm">package main</code> program and press Run. The real Go toolchain compiles and runs it in a sandbox with no network, no host files and limited CPU, memory and time. Your code is saved in this browser.</>} />
      <Playground initialCode={HELLO} draftKey="scratch" />
    </div>
  )
}
