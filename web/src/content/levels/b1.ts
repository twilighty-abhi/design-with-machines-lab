import type { Level } from '../../types/content.ts'

/** TRACK B · LEVEL 1 structure (lead-owned contract; lesson files in lessons/sd/b1/<id>.ts). */
export const levelB1: Level = {
  id: 'b1',
  track: 'sd',
  number: 1,
  title: 'Computer Science & Networking Foundations',
  goal: 'Understand what actually happens between a process, the machine and the network — the ground every architecture stands on.',
  objectives: [
    'Explain processes, threads and how the OS schedules them (and how goroutines differ)',
    'Reason with the memory/storage/network latency hierarchy',
    'Explain IP, TCP, UDP, DNS, HTTP and TLS well enough to debug them',
    'Trace everything that happens when a browser loads a URL',
    'Estimate traffic, storage and bandwidth and read latency percentiles',
  ],
  prerequisites: [],
  estimatedHours: 12,
  completionCriteria: [
    'All Level B1 lessons completed',
    'Average quiz score of 70% or better',
    'Back-of-the-envelope estimation exercise passed',
  ],
  projectIds: [],
  status: 'in-progress',
  modules: [
    {
      id: 'b1-m1-machines',
      number: 1,
      title: 'How machines run code',
      summary: 'Processes, threads, scheduling, and the memory hierarchy.',
      concepts: ['Process', 'Thread', 'Context switch', 'Syscall', 'Memory hierarchy', 'Latency numbers'],
      dependsOn: [],
      lessons: [
        { id: 'b1-cs-processes-threads', title: 'Processes, threads and scheduling', summary: 'What the OS gives a program, and what goroutines add on top.', minutes: 16, status: 'planned' },
        { id: 'b1-cs-memory-latency', title: 'The memory hierarchy and latency numbers', summary: 'Cache, RAM, SSD, network: orders of magnitude that drive design.', minutes: 14, status: 'planned' },
      ],
    },
    {
      id: 'b1-m2-networking',
      number: 2,
      title: 'Networking',
      summary: 'Layers, IP, TCP vs UDP, and DNS.',
      concepts: ['OSI/TCP-IP layers', 'IP addressing', 'TCP', 'UDP', 'Ports', 'DNS', 'TTL'],
      dependsOn: ['b1-m1-machines'],
      lessons: [
        { id: 'b1-net-layers', title: 'Network layers, IP and ports', summary: 'How packets find a machine and a process.', minutes: 14, status: 'planned' },
        { id: 'b1-net-tcp-udp', title: 'TCP and UDP', summary: 'Handshakes, reliability, flow and congestion control — and when UDP wins.', minutes: 16, status: 'planned' },
        { id: 'b1-net-dns', title: 'DNS', summary: 'How names become addresses, caching and TTLs.', minutes: 12, status: 'planned' },
      ],
    },
    {
      id: 'b1-m3-web',
      number: 3,
      title: 'The web stack',
      summary: 'HTTP versions, TLS, and the full life of a request.',
      concepts: ['HTTP/1.1', 'HTTP/2', 'HTTP/3', 'TLS 1.3', 'Certificates', 'Keep-alive'],
      dependsOn: ['b1-m2-networking'],
      lessons: [
        { id: 'b1-web-http', title: 'HTTP/1.1, HTTP/2 and HTTP/3', summary: 'Messages, methods, status codes, multiplexing, and QUIC.', minutes: 16, status: 'planned' },
        { id: 'b1-web-tls', title: 'TLS and HTTPS', summary: 'What the handshake proves and what it costs.', minutes: 14, status: 'planned' },
        { id: 'b1-web-url-to-page', title: 'What happens when you load a URL', summary: 'DNS → TCP → TLS → HTTP → server → response, end to end.', minutes: 14, status: 'planned' },
      ],
    },
    {
      id: 'b1-m4-estimation',
      number: 4,
      title: 'Measuring and estimating',
      summary: 'Latency, throughput, percentiles and back-of-the-envelope math.',
      concepts: ['Latency vs throughput', 'Percentiles', "Little's law", 'Estimation', 'Capacity'],
      dependsOn: ['b1-m1-machines', 'b1-m3-web'],
      lessons: [
        { id: 'b1-est-latency-throughput', title: 'Latency, throughput and percentiles', summary: "Why averages lie, p99, and Little's law.", minutes: 14, status: 'planned' },
        { id: 'b1-est-back-of-envelope', title: 'Back-of-the-envelope estimation', summary: 'Traffic, storage and bandwidth estimates you can defend.', minutes: 16, status: 'planned' },
      ],
    },
  ],
}
