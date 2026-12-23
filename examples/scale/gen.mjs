import fs from 'node:fs'
const names = { tokenbucket: 'tokenBucket', hashring: 'hashRing', lru: 'lru', singleflight: 'singleflight', balancer: 'balancer', cdnkey: 'cdnEdge', mq: 'partitionedQueue', shed: 'loadShedding' }
let out = `/**
 * Go snippets shown next to the visualizations. Each is a complete
 * \`package main\` program. All were gofmt'd, compiled, vetted, run and
 * unit-tested with the pinned toolchain (go1.27.5) before being pasted here;
 * re-verify any edit the same way (save as main.go, \`go vet\`, \`go run\`).
 */
export const GO_SNIPPETS = {
`
for (const [dir, key] of Object.entries(names)) {
  const code = fs.readFileSync(new URL(dir + '/main.go', import.meta.url), 'utf8').trimEnd()
  out += `  ${key}: ${JSON.stringify(code)},\n`
}
out += `} as const\nexport type SnippetId = keyof typeof GO_SNIPPETS\n`
fs.writeFileSync(new URL('../../web/src/labs/scale/snippets.ts', import.meta.url), out)
