/** Real config files used across scenarios (verified; see the lab report). */
import goMain from './snippets/main.go.txt?raw'
import dockerfile from './snippets/Dockerfile?raw'
import deploymentYaml from './snippets/deployment.yaml?raw'
import serviceYaml from './snippets/service.yaml?raw'
import ingressYaml from './snippets/ingress.yaml?raw'
import ciYaml from './snippets/ci.yml?raw'
import nginxConf from './snippets/nginx.conf?raw'
import caddyfile from './snippets/Caddyfile?raw'
import mainTf from './snippets/main.tf?raw'

export { goMain, dockerfile, deploymentYaml, serviceYaml, ingressYaml, ciYaml, nginxConf, caddyfile, mainTf }

/** 1-based line numbers of every line containing any of the needles. */
export function linesWith(code: string, ...needles: string[]): number[] {
  const out: number[] = []
  code.split('\n').forEach((l, i) => {
    if (needles.some((n) => l.includes(n))) out.push(i + 1)
  })
  return out
}

/** 1-based inclusive line range [from, to] where `from` contains `start` and `to` is the first later line containing `end`. */
export function blockLines(code: string, start: string, end: string): number[] {
  const lines = code.split('\n')
  const a = lines.findIndex((l) => l.includes(start))
  if (a < 0) return []
  let b = lines.findIndex((l, i) => i > a && l.includes(end))
  if (b < 0) b = a
  return Array.from({ length: b - a + 1 }, (_, i) => a + i + 1)
}
