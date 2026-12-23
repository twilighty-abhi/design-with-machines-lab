import type { Lesson } from '../../../types/content.ts'
import { lesson as processesThreads } from './b1/b1-cs-processes-threads.ts'
import { lesson as memoryLatency } from './b1/b1-cs-memory-latency.ts'
import { lesson as netLayers } from './b1/b1-net-layers.ts'
import { lesson as netTcpUdp } from './b1/b1-net-tcp-udp.ts'
import { lesson as netDns } from './b1/b1-net-dns.ts'
import { lesson as webHttp } from './b1/b1-web-http.ts'
import { lesson as webTls } from './b1/b1-web-tls.ts'
import { lesson as webUrlToPage } from './b1/b1-web-url-to-page.ts'
import { lesson as estLatency } from './b1/b1-est-latency-throughput.ts'
import { lesson as estEnvelope } from './b1/b1-est-back-of-envelope.ts'

// Registry for Level B1 system design lessons, in curriculum order.
export const lessons: Lesson[] = [processesThreads, memoryLatency, netLayers, netTcpUdp, netDns, webHttp, webTls, webUrlToPage, estLatency, estEnvelope]
