/**
 * Starter architectures for the designer. Each is laid out on the 1000×600
 * canvas (node x/y = center) and includes at least one request flow.
 * They are teaching examples, not recommendations for every product.
 */
import type { ArchDesign } from '../../types/viz.ts'

export interface ArchTemplate {
  id: string
  name: string
  description: string
  design: ArchDesign
}

const simple: ArchDesign = {
  nodes: [
    { id: 'client', kind: 'client', label: 'Browser', x: 100, y: 300 },
    { id: 'dns', kind: 'dns', label: 'DNS', x: 100, y: 120 },
    { id: 'lb', kind: 'load-balancer', label: 'Load balancer', x: 320, y: 300, replicas: 2, config: { managed: true, healthCheck: '/healthz' } },
    { id: 'api', kind: 'go-service', label: 'API (Go)', x: 560, y: 300, replicas: 2, config: { port: 8080, maxConns: 20 } },
    { id: 'db', kind: 'postgres', label: 'Postgres', x: 820, y: 300, replicas: 2, config: { mode: 'primary + standby' } },
    { id: 'mon', kind: 'monitoring', label: 'Monitoring', x: 560, y: 480 },
  ],
  edges: [
    { id: 'e1', from: 'client', to: 'dns', protocol: 'udp', label: 'DNS lookup' },
    { id: 'e2', from: 'client', to: 'lb', protocol: 'https' },
    { id: 'e3', from: 'lb', to: 'api', protocol: 'http' },
    { id: 'e4', from: 'api', to: 'db', protocol: 'sql' },
    { id: 'e5', from: 'api', to: 'mon', protocol: 'otlp', async: true },
  ],
  flows: [
    {
      id: 'f1', name: 'GET /orders/42',
      steps: [
        { edge: 'e1', note: 'The browser resolves api.example.com to the load balancer\'s address (often cached).' },
        { edge: 'e1', reverse: true, note: 'DNS answers with an IP address and a TTL.' },
        { edge: 'e2', note: 'HTTPS request; TLS is terminated at the load balancer.' },
        { edge: 'e3', note: 'The LB picks a healthy API replica (round robin / least connections).' },
        { edge: 'e4', note: 'The handler runs SELECT … WHERE id = $1 on a pooled connection.' },
        { edge: 'e4', reverse: true, note: 'One row comes back.' },
        { edge: 'e3', reverse: true, note: 'The API encodes JSON and replies 200.' },
        { edge: 'e2', reverse: true, note: 'The LB forwards the response to the browser.' },
      ],
    },
  ],
}

const readHeavy: ArchDesign = {
  nodes: [
    { id: 'client', kind: 'client', label: 'Shoppers', x: 90, y: 320 },
    { id: 'cdn', kind: 'cdn', label: 'CDN', x: 300, y: 120, config: { ttl: '1h' } },
    { id: 's3', kind: 'object-storage', label: 'Images bucket', x: 560, y: 80 },
    { id: 'lb', kind: 'load-balancer', label: 'Load balancer', x: 300, y: 320, replicas: 2, config: { managed: true } },
    { id: 'api', kind: 'go-service', label: 'Catalog API', x: 540, y: 320, replicas: 3 },
    { id: 'cache', kind: 'redis', label: 'Redis cache', x: 800, y: 200, replicas: 2, config: { role: 'cache', ttl: '60s', eviction: 'allkeys-lru' } },
    { id: 'db', kind: 'postgres', label: 'Postgres', x: 800, y: 440, replicas: 3, config: { mode: '1 primary + 2 read replicas' } },
    { id: 'mon', kind: 'monitoring', label: 'Monitoring', x: 540, y: 520 },
  ],
  edges: [
    { id: 'e1', from: 'client', to: 'cdn', protocol: 'https', label: 'images, JS' },
    { id: 'e2', from: 'cdn', to: 's3', protocol: 's3', label: 'origin fetch' },
    { id: 'e3', from: 'client', to: 'lb', protocol: 'https', label: 'API' },
    { id: 'e4', from: 'lb', to: 'api', protocol: 'http' },
    { id: 'e5', from: 'api', to: 'cache', protocol: 'redis' },
    { id: 'e6', from: 'api', to: 'db', protocol: 'sql' },
    { id: 'e7', from: 'api', to: 'mon', protocol: 'otlp', async: true },
  ],
  flows: [
    {
      id: 'hit', name: 'Product page (cache hit)',
      steps: [
        { edge: 'e3', note: 'GET /products/7 over HTTPS.' },
        { edge: 'e4', note: 'Any of the 3 stateless replicas can serve it.' },
        { edge: 'e5', note: 'GET product:7 — cache-aside: look in the cache first.' },
        { edge: 'e5', reverse: true, note: 'Hit: sub-millisecond answer, the database is not touched.' },
        { edge: 'e4', reverse: true, note: '200 OK with JSON.' },
        { edge: 'e3', reverse: true },
      ],
    },
    {
      id: 'miss', name: 'Product page (cache miss)',
      steps: [
        { edge: 'e3', note: 'GET /products/9 over HTTPS.' },
        { edge: 'e4' },
        { edge: 'e5', note: 'GET product:9.' },
        { edge: 'e5', reverse: true, note: 'Miss (nil).' },
        { edge: 'e6', note: 'Read from a replica: SELECT … WHERE id = 9.' },
        { edge: 'e6', reverse: true, note: 'Row returned (replica may lag the primary slightly).' },
        { edge: 'e5', note: 'SET product:9 … EX 60 so the next reader hits the cache.' },
        { edge: 'e5', reverse: true, note: 'OK.' },
        { edge: 'e4', reverse: true },
        { edge: 'e3', reverse: true, note: '200 OK. Slower than a hit, by the database round trip.' },
      ],
    },
    {
      id: 'img', name: 'Product image via CDN',
      steps: [
        { edge: 'e1', note: 'GET /img/7.webp from the nearest edge location.' },
        { edge: 'e2', note: 'Edge miss: fetch once from the bucket (the origin).' },
        { edge: 'e2', reverse: true, note: 'The edge stores it for the TTL.' },
        { edge: 'e1', reverse: true, note: 'Later requests in that region are served from the edge.' },
      ],
    },
  ],
}

const eventDriven: ArchDesign = {
  nodes: [
    { id: 'client', kind: 'client', label: 'Mobile app', x: 90, y: 260 },
    { id: 'lb', kind: 'load-balancer', label: 'Load balancer', x: 280, y: 260, replicas: 2, config: { managed: true } },
    { id: 'orders', kind: 'go-service', label: 'Orders API', x: 480, y: 260, replicas: 2 },
    { id: 'db', kind: 'postgres', label: 'Orders DB', x: 480, y: 470, replicas: 2 },
    { id: 'kafka', kind: 'kafka', label: 'Kafka: orders', x: 700, y: 260, replicas: 3, config: { partitions: 12, replicationFactor: 3 } },
    { id: 'mailer', kind: 'worker', label: 'Email worker', x: 900, y: 120, replicas: 2, config: { group: 'emails' } },
    { id: 'mail', kind: 'external-api', label: 'Email provider', x: 900, y: 300, config: { timeout: '5s' } },
    { id: 'stats', kind: 'worker', label: 'Analytics worker', x: 700, y: 470, config: { group: 'analytics' } },
    { id: 'lake', kind: 'object-storage', label: 'Analytics bucket', x: 900, y: 470 },
    { id: 'mon', kind: 'monitoring', label: 'Monitoring', x: 280, y: 470 },
  ],
  edges: [
    { id: 'e1', from: 'client', to: 'lb', protocol: 'https' },
    { id: 'e2', from: 'lb', to: 'orders', protocol: 'http' },
    { id: 'e3', from: 'orders', to: 'db', protocol: 'sql' },
    { id: 'e4', from: 'orders', to: 'kafka', protocol: 'kafka', async: true, label: 'OrderPlaced' },
    { id: 'e5', from: 'kafka', to: 'mailer', protocol: 'kafka', async: true },
    { id: 'e6', from: 'mailer', to: 'mail', protocol: 'https' },
    { id: 'e7', from: 'kafka', to: 'stats', protocol: 'kafka', async: true },
    { id: 'e8', from: 'stats', to: 'lake', protocol: 's3' },
    { id: 'e9', from: 'orders', to: 'mon', protocol: 'otlp', async: true },
  ],
  flows: [
    {
      id: 'place', name: 'Place an order',
      steps: [
        { edge: 'e1', note: 'POST /orders with an Idempotency-Key header.' },
        { edge: 'e2' },
        { edge: 'e3', note: 'INSERT the order in a transaction.' },
        { edge: 'e3', reverse: true, note: 'Committed.' },
        { edge: 'e4', note: 'Publish OrderPlaced (key = order id, so one order\'s events stay ordered in a partition). Production systems often use an outbox table to make "commit + publish" atomic.' },
        { edge: 'e2', reverse: true, note: '201 Created — the user does not wait for emails or analytics.' },
        { edge: 'e1', reverse: true },
        { edge: 'e5', note: 'Later: the emails consumer group reads the event at its own pace.' },
        { edge: 'e6', note: 'Send the confirmation email (retry on failure; the provider dedupes by message id).' },
        { edge: 'e6', reverse: true, note: 'Accepted; the worker commits its Kafka offset.' },
        { edge: 'e7', note: 'Independently, the analytics group reads the same event.' },
        { edge: 'e8', note: 'Batch events into files in the bucket.' },
      ],
    },
  ],
}

const microservices: ArchDesign = {
  nodes: [
    { id: 'client', kind: 'client', label: 'Web + mobile', x: 70, y: 300 },
    { id: 'gw', kind: 'api-gateway', label: 'API gateway', x: 280, y: 300, replicas: 2, config: { auth: 'JWT', rateLimit: '100 req/s per user' } },
    { id: 'users', kind: 'microservice', label: 'Users', x: 480, y: 110, replicas: 2 },
    { id: 'orders', kind: 'microservice', label: 'Orders', x: 480, y: 300, replicas: 3 },
    { id: 'catalog', kind: 'microservice', label: 'Catalog', x: 480, y: 490, replicas: 2 },
    { id: 'usersdb', kind: 'postgres', label: 'Users DB', x: 720, y: 110, replicas: 2 },
    { id: 'ordersdb', kind: 'postgres', label: 'Orders DB', x: 720, y: 300, replicas: 2 },
    { id: 'search', kind: 'search', label: 'Catalog search', x: 720, y: 490, replicas: 2 },
    { id: 'mq', kind: 'rabbitmq', label: 'RabbitMQ', x: 900, y: 400, replicas: 3, config: { queues: 'quorum' } },
    { id: 'notify', kind: 'worker', label: 'Notifier', x: 900, y: 540, replicas: 2 },
    { id: 'mon', kind: 'monitoring', label: 'Monitoring', x: 280, y: 500 },
  ],
  edges: [
    { id: 'e1', from: 'client', to: 'gw', protocol: 'https' },
    { id: 'e2', from: 'gw', to: 'users', protocol: 'grpc' },
    { id: 'e3', from: 'gw', to: 'orders', protocol: 'grpc' },
    { id: 'e4', from: 'gw', to: 'catalog', protocol: 'grpc' },
    { id: 'e5', from: 'users', to: 'usersdb', protocol: 'sql' },
    { id: 'e6', from: 'orders', to: 'ordersdb', protocol: 'sql' },
    { id: 'e7', from: 'catalog', to: 'search', protocol: 'https' },
    { id: 'e8', from: 'orders', to: 'users', protocol: 'grpc', label: 'check account' },
    { id: 'e9', from: 'orders', to: 'mq', protocol: 'amqp', async: true, label: 'order.created' },
    { id: 'e10', from: 'mq', to: 'notify', protocol: 'amqp', async: true },
    { id: 'e11', from: 'gw', to: 'mon', protocol: 'otlp', async: true },
  ],
  flows: [
    {
      id: 'checkout', name: 'Checkout',
      steps: [
        { edge: 'e1', note: 'POST /checkout with a JWT.' },
        { edge: 'e3', note: 'The gateway verifies the token, applies the rate limit and routes to Orders.' },
        { edge: 'e8', note: 'Orders asks Users whether the account may order (sync dependency: if Users is down, checkout fails).' },
        { edge: 'e5', note: 'Users reads its own database — no other service touches it.' },
        { edge: 'e5', reverse: true },
        { edge: 'e8', reverse: true, note: 'Account OK.' },
        { edge: 'e6', note: 'INSERT the order.' },
        { edge: 'e6', reverse: true },
        { edge: 'e9', note: 'Publish order.created; notifications happen later.' },
        { edge: 'e3', reverse: true },
        { edge: 'e1', reverse: true, note: '201 Created.' },
        { edge: 'e10', note: 'The notifier gets the message and acks after sending.' },
      ],
    },
  ],
}

export const archTemplates: ArchTemplate[] = [
  { id: 'simple', name: 'Simple web app', description: 'Browser → load balancer → replicated Go API → Postgres with a standby. The baseline most products start from.', design: simple },
  { id: 'read-heavy', name: 'Read-heavy with cache + CDN', description: 'Static files from a CDN backed by object storage; API reads go through a Redis cache (cache-aside) in front of Postgres read replicas.', design: readHeavy },
  { id: 'event-driven', name: 'Event-driven with Kafka + workers', description: 'The API commits, publishes an event and answers; independent consumer groups send emails and feed analytics.', design: eventDriven },
  { id: 'microservices', name: 'Microservices behind API gateway', description: 'A gateway routes to services that each own their database; a queue decouples notifications.', design: microservices },
]

/** Empty canvas. */
export const emptyDesign = (): ArchDesign => ({ nodes: [], edges: [], flows: [] })
