# Spec 02 — Extension: System Design and Software Architecture Academy

> Note (2026-12-30): the product is now called **Design with Machines Lab** (DECISIONS.md D-021). This spec keeps
> its original wording and file name.

> Received 2026-12-23, verbatim below. Status: **queued — starts after Spec 01 (Go academy) milestone is finished.**
> Note: the spec mentions "the eight-level curriculum described in the accompanying course specification";
> no such document was provided. Track B's eight levels are therefore designed by us (see DECISIONS.md D-012)
> following the outline in section 1 below.

---

Extend the existing Go Learning Academy into a comprehensive software engineering education platform.

I want a second equally important learning track dedicated to System Design, Software Architecture, Distributed Systems, Database Architecture, Scalability, Cloud Infrastructure, and Production Engineering.

The existing Go curriculum must remain intact.

The new learning track must integrate naturally with the Go curriculum, allowing me to learn concepts theoretically, visualize how they work, and implement them using Go.

## 1. Learning architecture

Create two independent but interconnected learning paths:

TRACK A: GO ENGINEERING
- Go fundamentals.
- Core Go.
- Intermediate Go.
- Advanced Go.
- Concurrency.
- Backend development.
- Production Go engineering.

TRACK B: SYSTEM DESIGN & SOFTWARE ARCHITECTURE
- Computer science and networking foundations.
- Software architecture fundamentals.
- Database systems.
- Distributed systems.
- Scalability and performance.
- Cloud and infrastructure.
- Reliability and security.
- Real-world system design.

Add a third combined learning path:

TRACK C: PRODUCTION SYSTEM ENGINEERING

This track should combine Go programming and system design through progressively challenging practical projects.

## 2. Detailed system design curriculum

Implement the complete eight-level curriculum described in the accompanying course specification.

Every level must contain:
- Modules.
- Individual lessons.
- Learning objectives.
- Prerequisites.
- Visual explanations.
- Interactive demonstrations.
- Practical exercises.
- Knowledge checks.
- Real-world examples.
- Recommended resources.
- Project milestones.

Do not create superficial placeholder lessons.

## 3. Interactive system architecture designer

Build a dedicated architecture playground.

I should be able to visually construct software architectures using components such as:

- Client.
- API gateway.
- Load balancer.
- Reverse proxy.
- Go application server.
- Microservice.
- PostgreSQL.
- Redis.
- Kafka.
- RabbitMQ.
- Object storage.
- CDN.
- Background workers.
- Monitoring systems.

Allow me to:
- Drag components onto a canvas.
- Connect components.
- Define communication protocols.
- Configure request flows.
- Add and remove services.
- Inspect components.
- View architecture dependencies.
- Save architecture designs.
- Export diagrams.

Show animated request flows through the architecture.

Provide architecture validation where possible, identifying potential problems such as single points of failure, missing dependencies, and inappropriate communication patterns.

Do not pretend static diagrams are validated architectures.

## 4. Distributed systems simulation laboratory

Create a simulator where I can experiment with distributed systems.

Simulate:
- Multiple nodes.
- Replication.
- Network latency.
- Network partitions.
- Node failures.
- Leader election.
- Message delivery.
- Queue processing.
- Retry mechanisms.
- Distributed locks.
- Consistency behavior.

Let me deliberately introduce failures and observe what happens.

Include guided experiments for:
- CAP theorem.
- Eventual consistency.
- Strong consistency.
- Leader-follower replication.
- Quorum-based systems.
- Distributed transactions.
- Saga patterns.
- Idempotency.
- Backpressure.

Clearly label simulations and explain their assumptions.

## 5. Database internals laboratory

Create interactive demonstrations for:

- SQL execution.
- Database indexes.
- B-tree structures.
- Transactions.
- ACID.
- Isolation levels.
- MVCC.
- Row locking.
- Deadlocks.
- Replication.
- Sharding.
- Connection pooling.
- Caching.

Allow me to modify queries, insert records, create indexes and execute transactions in simulated environments.

Show how database behavior changes as the data grows.

## 6. Scalability simulator

Create a visual application that simulates increasing workloads.

I should be able to configure:
- Number of users.
- Requests per second.
- Number of application servers.
- CPU capacity.
- Memory.
- Database capacity.
- Cache hit rate.
- Network latency.
- Queue capacity.

Visualize:
- Request throughput.
- Response latency.
- Error rate.
- CPU utilization.
- Memory usage.
- Database connections.
- Queue length.

Allow me to add infrastructure components and compare the resulting architecture.

Use transparent, documented assumptions in the simulation. Do not present synthetic metrics as real production benchmarks.

## 7. Cloud infrastructure laboratory

Build interactive lessons for:
- Linux processes.
- Docker containers.
- Container networking.
- Kubernetes architecture.
- Pods.
- Deployments.
- Services.
- Ingress.
- Service discovery.
- CI/CD.
- Reverse proxies.
- Cloud infrastructure.
- Infrastructure as Code.

Show the relationships between components and animate deployment workflows.

## 8. Real-world system design challenges

Create a dedicated interview-style and practical system design challenge section.

Each challenge must include:

1. Problem statement.
2. Functional requirements.
3. Non-functional requirements.
4. Clarifying questions.
5. Traffic and storage estimation.
6. API design.
7. Database schema.
8. High-level architecture.
9. Low-level design.
10. Scalability considerations.
11. Reliability and failure handling.
12. Security considerations.
13. Cost trade-offs.
14. Evaluation criteria.

Do not immediately reveal reference architectures.

Let me propose my own solution first, then compare it with a reference design and explain trade-offs.

Include beginner, intermediate and advanced challenges.

## 9. Integrate Go with System Design

For every relevant system design concept, include a practical Go implementation.

Examples:

- HTTP architecture → Build a Go HTTP server.
- Worker pools → Implement a concurrent job processing system.
- Message queues → Build a Go producer and consumer.
- Caching → Implement a caching layer using Go and Redis.
- Database architecture → Build a PostgreSQL-backed Go service.
- Distributed systems → Implement a service communicating with other services.
- Rate limiting → Implement token bucket or another suitable algorithm.
- Observability → Instrument a Go application using OpenTelemetry.
- Microservices → Build multiple communicating Go services.

Make the relationship between the two learning tracks explicit.

## 10. Learning methodology

Teach system design using the following progression:

Intuition → Visual explanation → Technical fundamentals → Architecture diagram → Trade-offs → Practical implementation → Failure experiments → Production considerations.

Always explain WHY a particular architecture or technology is suitable for a given situation.

Avoid teaching technology choices as universal answers.

For example, do not teach that microservices are always better than monoliths. Explain the trade-offs and circumstances in which each is appropriate.

## 11. Additional resources

Integrate and verify relevant resources:

- https://roadmap.sh/system-design
- https://martinfowler.com/
- https://12factor.net/
- https://github.com/donnemartin/system-design-primer
- https://github.com/karanpratapsingh/system-design
- https://aws.amazon.com/architecture/
- https://learn.microsoft.com/en-us/azure/architecture/
- https://kubernetes.io/docs/
- https://www.postgresql.org/docs/
- https://redis.io/docs/
- https://opentelemetry.io/docs/

Prefer official documentation and authoritative technical publications.

## 12. Updated dashboard

Update the main dashboard to show:

- Go learning progress.
- System design learning progress.
- Combined engineering skill progress.
- Current learning objectives.
- Completed projects.
- Skills requiring revision.
- Recommended next lessons.

Provide separate progress tracking for each learning track.

## 13. Architecture and quality

Use reusable interactive visualization components.

Keep learning content separate from presentation components.

Ensure simulations are technically meaningful, deterministic where appropriate, and explain their assumptions.

Do not use decorative diagrams as substitutes for actual interactive learning.

Preserve all existing Go course functionality.

## 14. Definition of done

The final platform should let me:

- Learn Go from beginner to advanced.
- Understand software architecture from first principles.
- Understand databases and distributed systems.
- Design scalable applications.
- Understand cloud infrastructure.
- Experiment with architecture failures.
- Solve practical system design problems.
- Implement architectures using Go.
- Build and deploy production-grade applications.

Extend the existing application. Do not replace it.

Inspect the current implementation first, identify the necessary changes, and implement the new learning track in working milestones.
