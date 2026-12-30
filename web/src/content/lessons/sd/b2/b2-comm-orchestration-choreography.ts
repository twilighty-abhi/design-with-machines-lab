import type { Lesson } from '../../../../types/content.ts'
import { fence, md } from './md.ts'

export const lesson: Lesson = {
  id: 'b2-comm-orchestration-choreography',
  moduleId: 'b2-m5-communication',
  title: 'Orchestration and choreography',
  minutes: 12,
  glossary: ['sd-orchestration', 'sd-choreography', 'sd-saga', 'sd-compensating-transaction'],
  objectives: [
    'Explain orchestration (a central coordinator) and choreography (services reacting to events)',
    'Compare them on visibility, coupling, change cost and failure handling',
    'Model an orchestrator as a persisted state machine that tolerates duplicate and late replies',
    'Choose a coordination style for a given multi-step workflow',
  ],
  skills: ['architecture', 'distributed'],
  intro: md(
    "A business process often spans several services: place an order → reserve stock → charge the card → ship. Someone has to decide what happens next, and what to undo when a step fails. There are two ways to arrange that.",
    "In **orchestration**, one component (the **orchestrator**, sometimes called a process manager or workflow engine) owns the process. It sends commands to participants (`ReserveStock`, `ChargePayment`), waits for their replies and decides the next step, including compensations.",
    "In **choreography**, there is no conductor. Each service listens for events it cares about and publishes its own: inventory hears `OrderPlaced` and emits `StockReserved`; payments hears `StockReserved` and emits `PaymentCaptured` or `PaymentFailed`; inventory hears `PaymentFailed` and releases the stock. The process is the sum of the reactions.",
    "Both are ways to implement a **saga**: a sequence of local transactions with compensating actions instead of one distributed transaction (see the [Saga pattern](https://microservices.io/patterns/data/saga.html) on microservices.io, which describes both styles). This lesson is about the coordination choice; the saga mechanics are covered in the distributed systems level.",
  ),
  analogy: md(
    "An orchestra has a conductor: every musician watches one person who knows the whole score and cues each entry. If the oboe misses a cue, the conductor sees it at once. A dance troupe in **choreography** has no one directing during the performance: each dancer knows which movement to make when they see another dancer's move. It is graceful and needs no central person, but if something goes wrong, nobody on stage has the whole picture.",
  ),
  visual: {
    spec: {
      kind: 'arch',
      props: {
        title: 'Choreography: each service reacts to events and emits its own',
        design: {
          nodes: [
            { id: 'client', kind: 'client', label: 'Shopper', x: 80, y: 300 },
            { id: 'orders', kind: 'microservice', label: 'orders', x: 260, y: 300, replicas: 2 },
            { id: 'kafka', kind: 'kafka', label: 'Kafka: order events', x: 520, y: 300, replicas: 3 },
            { id: 'inventory', kind: 'microservice', label: 'inventory', x: 790, y: 150, replicas: 2, config: { on: 'OrderPlaced, PaymentFailed', emits: 'StockReserved, StockReleased' } },
            { id: 'payments', kind: 'microservice', label: 'payments', x: 790, y: 450, replicas: 2, config: { on: 'StockReserved', emits: 'PaymentCaptured, PaymentFailed' } },
          ],
          edges: [
            { id: 'c-o', from: 'client', to: 'orders', protocol: 'https' },
            { id: 'o-k', from: 'orders', to: 'kafka', protocol: 'kafka', async: true, label: 'OrderPlaced' },
            { id: 'k-i', from: 'kafka', to: 'inventory', protocol: 'kafka', async: true },
            { id: 'i-k', from: 'inventory', to: 'kafka', protocol: 'kafka', async: true, label: 'StockReserved / StockReleased' },
            { id: 'k-p', from: 'kafka', to: 'payments', protocol: 'kafka', async: true },
            { id: 'p-k', from: 'payments', to: 'kafka', protocol: 'kafka', async: true, label: 'PaymentFailed' },
            { id: 'k-o', from: 'kafka', to: 'orders', protocol: 'kafka', async: true },
          ],
          flows: [
            {
              id: 'fail', name: 'Payment declined: compensation by reaction', steps: [
                { edge: 'c-o', note: 'POST /orders' },
                { edge: 'o-k', note: 'OrderPlaced' },
                { edge: 'c-o', reverse: true, note: '202 Accepted, status pending' },
                { edge: 'k-i', note: 'inventory reacts' },
                { edge: 'i-k', note: 'StockReserved' },
                { edge: 'k-p', note: 'payments reacts' },
                { edge: 'p-k', note: 'PaymentFailed' },
                { edge: 'k-i', note: 'inventory reacts again: release' },
                { edge: 'i-k', note: 'StockReleased' },
                { edge: 'k-o', note: 'orders marks the order cancelled' },
              ],
            },
          ],
        },
      },
    },
    caption: md(
      "No service knows the whole process. Play the flow and notice that the compensation logic lives in **inventory** (it must know that `PaymentFailed` means \"release my reservation\"). Adding a fraud check between stock and payment means changing which event payments listens to, and possibly inventory too.",
    ),
  },
  internals: md(
    "### Orchestration",
    "The orchestrator holds the process definition and its state per instance (\"order o-7 is waiting for payment\"). It sends **commands** to participants and receives **replies** (synchronously over gRPC/HTTP, or asynchronously via command and reply queues). Participants know nothing about the overall process; they just do their job.",
    "- **Visibility**: the process is written down in one place. You can ask the orchestrator \"where is order o-7?\" and get an answer.\n- **Failure handling**: timeouts, retries and compensation are centralized and consistent.\n- **Coupling**: the orchestrator depends on every participant's API. It can become a \"god service\" that accumulates business logic which belongs in the participants.\n- **State**: the orchestrator must persist its state (it will be restarted mid-process) and tolerate duplicate and late replies. Workflow engines (Temporal, AWS Step Functions, Camunda and others) exist largely to provide that durable state for you.",
    "### Choreography",
    "Each service subscribes to events and publishes its own. There is no central state; each service knows its local part.",
    "- **Coupling**: services depend on event types, not on each other's APIs. Adding a consumer that only observes (analytics, notifications) needs no change anywhere else.\n- **Visibility**: the end-to-end process exists only implicitly. Answering \"why is this order stuck?\" means correlating events across services (correlation ids and tracing are mandatory, not optional).\n- **Change cost**: changing the *order* of steps, or inserting one, touches several services and their event subscriptions. Fowler's article [What do you mean by \"Event-Driven\"?](https://martinfowler.com/articles/201701-event-driven.html) notes this risk: it is easy to lose sight of the larger flow.\n- **Cycles**: event chains can loop (A reacts to B which reacts to A) and are hard to spot in code review.",
    "### Mixing them",
    "Real systems often combine both: orchestrate the core, business-critical process inside one bounded context (where one team owns it and needs visibility), and use choreography between contexts and for side effects (emails, analytics, search indexing) that do not affect the process outcome.",
  ),
  deepDive: md(
    "### The orchestrator is a state machine",
    "Whatever tool you use, an orchestrator is a state machine per process instance: `(state, reply) → (new state, next command)`. Persist the state and the outgoing command together (an outbox again), and make the transition function reject replies that don't fit the current state, because replies **will** arrive twice or late.",
    fence(`Started         --StockReserved-->  AwaitingPayment  (send ChargePayment)
Started         --StockFailed---->  Cancelled
AwaitingPayment --PaymentOK------>  Completed        (send ShipOrder)
AwaitingPayment --PaymentFailed-->  Compensating     (send ReleaseStock)
Compensating    --StockReleased-->  Cancelled`, 'text'),
    "Timeouts are transitions too: if no payment reply arrives within N minutes, the orchestrator must decide (retry the command, which is safe only if the participant is idempotent, or compensate). Choreography has the same need, but no single place to put the timer.",
  ),
  architecture: {
    spec: {
      kind: 'arch',
      props: {
        title: 'Orchestration: a coordinator with durable state sends commands',
        design: {
          nodes: [
            { id: 'client', kind: 'client', label: 'Shopper', x: 80, y: 300 },
            { id: 'orders', kind: 'go-service', label: 'order orchestrator', x: 330, y: 300, replicas: 2, config: { owns: 'the checkout process', state: 'per-order state machine' } },
            { id: 'sagadb', kind: 'postgres', label: 'saga state + outbox', x: 330, y: 500, replicas: 2 },
            { id: 'inventory', kind: 'microservice', label: 'inventory', x: 680, y: 110, replicas: 2 },
            { id: 'payments', kind: 'microservice', label: 'payments', x: 680, y: 300, replicas: 2 },
            { id: 'shipping', kind: 'microservice', label: 'shipping', x: 680, y: 490, replicas: 2 },
            { id: 'mon', kind: 'monitoring', label: 'Monitoring: stuck sagas', x: 120, y: 500 },
          ],
          edges: [
            { id: 'c-o', from: 'client', to: 'orders', protocol: 'https' },
            { id: 'o-db', from: 'orders', to: 'sagadb', protocol: 'sql', label: 'save state' },
            { id: 'o-i', from: 'orders', to: 'inventory', protocol: 'grpc', label: 'ReserveStock / ReleaseStock' },
            { id: 'o-p', from: 'orders', to: 'payments', protocol: 'grpc', label: 'ChargePayment' },
            { id: 'o-s', from: 'orders', to: 'shipping', protocol: 'grpc', label: 'ShipOrder' },
            { id: 'o-m', from: 'orders', to: 'mon', protocol: 'otlp', async: true },
          ],
          flows: [
            {
              id: 'fail', name: 'Payment declined: the orchestrator compensates', steps: [
                { edge: 'c-o', note: 'POST /orders' },
                { edge: 'o-db', note: 'state = Started' },
                { edge: 'o-db', reverse: true },
                { edge: 'o-i', note: 'ReserveStock' },
                { edge: 'o-i', reverse: true, note: 'StockReserved' },
                { edge: 'o-db', note: 'state = AwaitingPayment' },
                { edge: 'o-db', reverse: true },
                { edge: 'o-p', note: 'ChargePayment' },
                { edge: 'o-p', reverse: true, note: 'PaymentFailed' },
                { edge: 'o-db', note: 'state = Compensating' },
                { edge: 'o-db', reverse: true },
                { edge: 'o-i', note: 'ReleaseStock' },
                { edge: 'o-i', reverse: true, note: 'StockReleased' },
                { edge: 'c-o', reverse: true, note: 'order cancelled: payment declined' },
              ],
            },
          ],
        },
      },
    },
    caption: md(
      "The same failure as the choreography diagram, but every decision is made in one place and every state change is persisted. Participants only answer commands. The cost is visible too: the orchestrator calls three services and must know all their APIs. Here the calls are synchronous gRPC for readability; many orchestrators use command and reply queues instead so a participant outage does not block them.",
    ),
  },
  tradeoffs: md(
    "- **Orchestration** fits processes with many steps, ordering constraints, timeouts and compensations, where the business needs to see and query process state, and where one team owns the flow. Cost: a central component to build and run (or a workflow engine to adopt), and coupling of the orchestrator to every participant.\n- **Choreography** fits short flows with few steps, and fan-out where many independent consumers react to one fact. Services stay autonomous and new consumers are cheap. Cost: the flow is implicit, debugging needs good tracing, and reordering or inserting steps touches several services.\n- **A useful rule of thumb**: if you find yourself drawing the choreography on a whiteboard to explain it, and the drawing is a sequence with branches and compensations, it is probably a process that wants an owner.",
    "Neither is better in general. Many teams start with choreography because it needs no new component, then introduce an orchestrator when the number of steps and failure cases grows.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"errors"
	"fmt"
)

// Three participants. Payment is declined for this order.
func reserveStock(order string) error { return nil }
func releaseStock(order string)       {}
func chargeCard(order string) error   { return errors.New("card declined") }

// ===== Orchestration: one coordinator owns the workflow =====

func orchestrate(order string) {
	log := func(s string) { fmt.Println("  orchestrator:", s) }
	log("ReserveStock")
	if err := reserveStock(order); err != nil {
		log("cancel: " + err.Error())
		return
	}
	log("ChargeCard")
	if err := chargeCard(order); err != nil {
		log("payment failed (" + err.Error() + "), compensate: ReleaseStock")
		releaseStock(order)
		log("order cancelled")
		return
	}
	log("ShipOrder")
}

// ===== Choreography: services react to each other's events =====

type Event struct{ Type, Order string }

type Bus struct {
	subs    map[string][]func(Event)
	pending []Event
}

func (b *Bus) On(t string, f func(Event)) { b.subs[t] = append(b.subs[t], f) }
func (b *Bus) Emit(e Event)               { b.pending = append(b.pending, e) }

// Run delivers events in FIFO order until none are left.
func (b *Bus) Run() {
	for len(b.pending) > 0 {
		e := b.pending[0]
		b.pending = b.pending[1:]
		fmt.Println("  event:", e.Type)
		for _, f := range b.subs[e.Type] {
			f(e)
		}
	}
}

func choreograph(order string) {
	bus := &Bus{subs: map[string][]func(Event){}}
	// inventory service
	bus.On("OrderPlaced", func(e Event) {
		if reserveStock(e.Order) == nil {
			bus.Emit(Event{"StockReserved", e.Order})
		}
	})
	bus.On("PaymentFailed", func(e Event) {
		releaseStock(e.Order)
		bus.Emit(Event{"StockReleased", e.Order})
	})
	// payment service
	bus.On("StockReserved", func(e Event) {
		if chargeCard(e.Order) != nil {
			bus.Emit(Event{"PaymentFailed", e.Order})
			return
		}
		bus.Emit(Event{"PaymentCaptured", e.Order})
	})
	// order service
	bus.On("StockReleased", func(e Event) { fmt.Println("  orders: order cancelled") })

	bus.Emit(Event{"OrderPlaced", order})
	bus.Run()
}

func main() {
	fmt.Println("orchestration:")
	orchestrate("o-7")
	fmt.Println("choreography:")
	choreograph("o-7")
}`,
    expectedOutput: `orchestration:
  orchestrator: ReserveStock
  orchestrator: ChargeCard
  orchestrator: payment failed (card declined), compensate: ReleaseStock
  orchestrator: order cancelled
choreography:
  event: OrderPlaced
  event: StockReserved
  event: PaymentFailed
  event: StockReleased
  orders: order cancelled`,
  },
  walkthrough: [
    { lines: [8, 11], text: "Stand-ins for three participants. In a real system each is a call to another service; here payment always declines so both styles must compensate." },
    { lines: [13, 30], text: "**Orchestration**: the whole process, including the compensation, reads top to bottom in one function. A real orchestrator would persist its state between steps so a crash mid-process can resume." },
    { lines: [32, 54], text: "A tiny in-memory event bus: handlers subscribe by event type, `Emit` queues, and `Run` delivers in FIFO order. It stands in for a broker." },
    { lines: [56, 81], text: "**Choreography**: each block is a different service's subscription. Inventory reacts to `OrderPlaced` and to `PaymentFailed` (its own compensation); payments reacts to `StockReserved`. No function describes the whole process." },
    { lines: [83, 88], text: "Both runs reach the same outcome. The orchestrator's log tells the story in its own words; in the choreography you reconstruct it from the event trail, which is why correlation ids matter." },
  ],
  failureExperiment: {
    spec: { kind: 'dist', props: { experiment: 'saga' } },
    instructions: md(
      "**Experiment 1 (simulation).** In the saga experiment, fail the payment step and watch the compensations run. Then crash the coordinator between two steps: what state must have been persisted for it to resume correctly, and which participant calls must be idempotent because they may be repeated?",
      "**Experiment 2 (Go, real execution).** In `choreograph`, add a fraud check between stock and payment: a new subscriber on `StockReserved` that emits `FraudCleared`, and change payments to listen for `FraudCleared` instead. Count how many services' subscriptions you had to touch. Now make the same change in `orchestrate`: one new step in one function. Finally, delete the `PaymentFailed` subscription in inventory and run again: the order is never cancelled and nothing reports an error. In choreography, a missing reaction looks exactly like a slow one, so you need a timeout or a monitor that finds stuck orders.",
    ),
  },
  production: md(
    "- **Persist orchestrator state with the outgoing command** (outbox), so a crash never loses or duplicates a step silently. Workflow engines do this for you; hand-rolled orchestrators must.\n- **Make every participant idempotent**: orchestrators retry commands after timeouts, and brokers redeliver events in choreography.\n- **Timeouts and stuck-process detection**: alert on sagas that have been in one state too long. In choreography, run a monitor that correlates events per order and flags incomplete flows.\n- **Correlation ids and tracing** on every command, reply and event; for choreography this is the only way to see the process.\n- **Version the process**: in-flight instances started on the old definition must finish correctly after a deploy that changes the flow.",
  ),
  mistakes: [
    {
      title: 'An orchestrator that does the participants\' work',
      explanation: "Orchestrators should decide **what happens next**, not compute prices, validate stock rules or format emails. When business logic migrates into the coordinator, participants become anemic CRUD services and the orchestrator becomes a monolith with network calls.",
    },
    {
      title: 'Choreography for a long, branching process',
      explanation: "Ten services passing events with conditional branches and compensations is a process nobody can see. Symptoms: onboarding requires a whiteboard session, incidents need log archaeology across teams, and a simple reordering takes a cross-team project. Give such a process an owner.",
    },
    {
      title: 'Orchestrator state only in memory',
      wrong: `var inFlight = map[string]State{} // lost on restart`,
      right: `// state and next command saved in one transaction
tx.SaveSagaState(orderID, AwaitingPayment)
tx.InsertOutbox(Command{Type: "ChargePayment", OrderID: orderID})`,
      explanation: "Deploys and crashes restart the orchestrator mid-process. With in-memory state, every in-flight order is stranded with stock reserved and no one to release it.",
    },
  ],
  bestPractices: [
    "Choose per process: orchestrate long, ordered, compensating flows; choreograph fan-out and side effects.",
    "Keep business rules in participants; the orchestrator only sequences.",
    "Model orchestrators as persisted state machines that reject unexpected, duplicate or late replies.",
    "Make every participant idempotent and every step time-bounded.",
    "Carry correlation ids everywhere and monitor for stuck process instances.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'An orchestrator runs steps in order and compensates completed steps when one fails. What does this print?',
      code: `package main

import "fmt"

type Step struct {
	Name, Undo string
	Fail       bool
}

func run(steps []Step) {
	var done []Step
	for _, s := range steps {
		if s.Fail {
			fmt.Println("failed:", s.Name)
			for i := len(done) - 1; i >= 0; i-- {
				fmt.Println("undo:", done[i].Undo)
			}
			return
		}
		fmt.Println("ok:", s.Name)
		done = append(done, s)
	}
	fmt.Println("all steps done")
}

func main() {
	run([]Step{
		{Name: "reserve", Undo: "release"},
		{Name: "charge", Undo: "refund"},
		{Name: "ship", Fail: true},
	})
}`,
      answer: `ok: reserve
ok: charge
failed: ship
undo: refund
undo: release`,
      explanation: "Completed steps are compensated in **reverse** order: the last thing done is undone first, so the refund happens before the stock is released. The failing step itself made no change, so it has nothing to undo.",
    },
    {
      kind: 'mcq',
      prompt: 'Which is the strongest reason to prefer orchestration?',
      options: [
        'Several unrelated teams want to react to "user signed up"',
        'A 7-step process with timeouts and compensations where support staff must see each order\'s current step',
        'You want to avoid running any new component',
        'You want participants to know about each other\'s APIs',
      ],
      answer: 1,
      explanation: "A long process with timeouts and compensations, and a need to query its state, benefits from one owner with persisted state. Independent reactions to one fact are the classic choreography case.",
    },
    {
      kind: 'mcq',
      prompt: 'In a choreographed checkout, the payment service is changed to stop emitting `PaymentFailed` (a bug). What is the most likely symptom?',
      options: [
        'The broker rejects the deployment',
        'Inventory returns an error to the shopper immediately',
        'Declined orders silently stay reserved and pending; nothing fails loudly',
        'The orchestrator retries the payment',
      ],
      answer: 2,
      explanation: "Nobody is waiting for that event with a timer, so the missing reaction is invisible: stock stays reserved and the order is stuck. Choreography needs monitors that detect incomplete flows.",
    },
  ],
  exercises: [
    {
      id: 'b2-orchestrator-state-machine',
      title: 'An orchestrator as a state machine',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "Implement `Next(state, reply)`, the transition function of a checkout orchestrator. It returns the new state and the next command to send (`\"\"` if none):",
        fence(`Started         + StockReserved -> AwaitingPayment, "ChargePayment"
Started         + StockFailed   -> Cancelled,       ""
AwaitingPayment + PaymentOK     -> Completed,       "ShipOrder"
AwaitingPayment + PaymentFailed -> Compensating,    "ReleaseStock"
Compensating    + StockReleased -> Cancelled,       ""`, 'text'),
        "Any other combination (a duplicate reply after completion, a reply to a command never sent) must leave the state **unchanged**, send no command and return an error wrapping `ErrUnexpected`. Real orchestrators get such replies all the time.",
      ),
      starter: `package main

import (
	"errors"
	"fmt"
)

type State string

const (
	Started         State = "Started"         // ReserveStock has been sent
	AwaitingPayment State = "AwaitingPayment" // ChargePayment has been sent
	Compensating    State = "Compensating"    // ReleaseStock has been sent
	Completed       State = "Completed"
	Cancelled       State = "Cancelled"
)

var ErrUnexpected = errors.New("unexpected reply")

// Next is the orchestrator's transition function. Given the saga's current
// state and a participant's reply, it returns the new state and the next
// command to send ("" if none).
//
//	Started         + StockReserved -> AwaitingPayment, "ChargePayment"
//	Started         + StockFailed   -> Cancelled,       ""
//	AwaitingPayment + PaymentOK     -> Completed,       "ShipOrder"
//	AwaitingPayment + PaymentFailed -> Compensating,    "ReleaseStock"
//	Compensating    + StockReleased -> Cancelled,       ""
//
// Any other combination returns the unchanged state, "" and an error
// wrapping ErrUnexpected (e.g. a late duplicate reply).
func Next(s State, reply string) (State, string, error) {
	// TODO
	return s, "", nil
}

func main() {
	s := Started
	for _, r := range []string{"StockReserved", "PaymentFailed", "StockReleased"} {
		next, cmd, err := Next(s, r)
		fmt.Println(s, "+", r, "->", next, cmd, err)
		s = next
	}
}`,
      solution: `package main

import (
	"errors"
	"fmt"
)

type State string

const (
	Started         State = "Started"         // ReserveStock has been sent
	AwaitingPayment State = "AwaitingPayment" // ChargePayment has been sent
	Compensating    State = "Compensating"    // ReleaseStock has been sent
	Completed       State = "Completed"
	Cancelled       State = "Cancelled"
)

var ErrUnexpected = errors.New("unexpected reply")

// Next is the orchestrator's transition function. Given the saga's current
// state and a participant's reply, it returns the new state and the next
// command to send ("" if none).
//
//	Started         + StockReserved -> AwaitingPayment, "ChargePayment"
//	Started         + StockFailed   -> Cancelled,       ""
//	AwaitingPayment + PaymentOK     -> Completed,       "ShipOrder"
//	AwaitingPayment + PaymentFailed -> Compensating,    "ReleaseStock"
//	Compensating    + StockReleased -> Cancelled,       ""
//
// Any other combination returns the unchanged state, "" and an error
// wrapping ErrUnexpected (e.g. a late duplicate reply).
func Next(s State, reply string) (State, string, error) {
	switch {
	case s == Started && reply == "StockReserved":
		return AwaitingPayment, "ChargePayment", nil
	case s == Started && reply == "StockFailed":
		return Cancelled, "", nil
	case s == AwaitingPayment && reply == "PaymentOK":
		return Completed, "ShipOrder", nil
	case s == AwaitingPayment && reply == "PaymentFailed":
		return Compensating, "ReleaseStock", nil
	case s == Compensating && reply == "StockReleased":
		return Cancelled, "", nil
	}
	return s, "", fmt.Errorf("%w %q in state %s", ErrUnexpected, reply, s)
}

func main() {
	s := Started
	for _, r := range []string{"StockReserved", "PaymentFailed", "StockReleased"} {
		next, cmd, err := Next(s, r)
		fmt.Println(s, "+", r, "->", next, cmd, err)
		s = next
	}
}`,
      hints: [
        "A tagless `switch { case s == Started && reply == \"StockReserved\": ... }` maps the table directly.",
        "After the switch, the fall-through case is the error: `return s, \"\", fmt.Errorf(\"%w ...\", ErrUnexpected, ...)`.",
      ],
      check: { type: 'test', testCode: `package main

import (
	"errors"
	"testing"
)

func TestTransitions(t *testing.T) {
	cases := []struct {
		s       State
		reply   string
		want    State
		wantCmd string
	}{
		{Started, "StockReserved", AwaitingPayment, "ChargePayment"},
		{Started, "StockFailed", Cancelled, ""},
		{AwaitingPayment, "PaymentOK", Completed, "ShipOrder"},
		{AwaitingPayment, "PaymentFailed", Compensating, "ReleaseStock"},
		{Compensating, "StockReleased", Cancelled, ""},
	}
	for _, c := range cases {
		got, cmd, err := Next(c.s, c.reply)
		if err != nil || got != c.want || cmd != c.wantCmd {
			t.Errorf("Next(%s, %s) = %s, %q, %v; want %s, %q, nil", c.s, c.reply, got, cmd, err, c.want, c.wantCmd)
		}
	}
}

func TestUnexpectedRepliesKeepState(t *testing.T) {
	cases := []struct {
		s     State
		reply string
	}{
		{Completed, "PaymentOK"},     // duplicate after completion
		{Started, "PaymentOK"},       // reply to a command never sent
		{Cancelled, "StockReleased"}, // duplicate compensation reply
		{AwaitingPayment, "StockFailed"},
		{Compensating, "PaymentOK"},
	}
	for _, c := range cases {
		got, cmd, err := Next(c.s, c.reply)
		if !errors.Is(err, ErrUnexpected) {
			t.Errorf("Next(%s, %s) err = %v, want ErrUnexpected", c.s, c.reply, err)
		}
		if got != c.s || cmd != "" {
			t.Errorf("Next(%s, %s) = %s, %q; want state unchanged and no command", c.s, c.reply, got, cmd)
		}
	}
}

func TestFullCompensationPath(t *testing.T) {
	s := Started
	var cmds []string
	for _, r := range []string{"StockReserved", "PaymentFailed", "StockReleased"} {
		next, cmd, err := Next(s, r)
		if err != nil {
			t.Fatalf("Next(%s, %s): %v", s, r, err)
		}
		if cmd != "" {
			cmds = append(cmds, cmd)
		}
		s = next
	}
	if s != Cancelled || len(cmds) != 2 || cmds[0] != "ChargePayment" || cmds[1] != "ReleaseStock" {
		t.Fatalf("ended in %s with commands %v; want Cancelled [ChargePayment ReleaseStock]", s, cmds)
	}
}` },
      expectedOutputDescription: 'All five transitions work, and unexpected replies leave the state unchanged with ErrUnexpected.',
    },
  ],
  realWorld: md(
    "- Chris Richardson's [Saga pattern](https://microservices.io/patterns/data/saga.html) page describes choreography-based and orchestration-based sagas side by side, with the benefits and drawbacks of each.\n- The Azure Architecture Center's [Choreography pattern](https://learn.microsoft.com/en-us/azure/architecture/patterns/choreography) and [Saga pattern](https://learn.microsoft.com/en-us/azure/architecture/patterns/saga) pages list when each style is a poor fit, including the observation that choreography becomes hard to manage as the number of participants grows.\n- Durable workflow engines (for example [Temporal](https://temporal.io/), AWS Step Functions and Camunda) are orchestration as a product: they persist each workflow's state and history so a process can survive crashes and run for days.",
  ),
  goConnection: {
    lessons: ['l2-type-switches', 'l2-errors-is-as', 'l3-table-tests', 'l5-message-queues', 'l7-communication-choosing', 'l7-microservices-boundaries'],
    note: md(
      "An orchestrator in Go is a **pure transition function** plus persistence: `Next(state, reply) (State, Command, error)` is trivially table-tested, as in the exercise, and the I/O (loading state, sending commands through an outbox) wraps around it. Named string types with constants (`type State string`) keep states readable in logs. Choreography handlers are `func(Event)` subscriptions, which are easy to test in memory with a FIFO bus like the one in the example before you wire a real broker client.",
    ),
  },
  summary: [
    'Orchestration: a coordinator owns the process, sends commands and decides compensations.',
    'Choreography: services react to events; the process is implicit in their subscriptions.',
    'Orchestration buys visibility and central failure handling at the cost of coupling to every participant.',
    'Choreography buys autonomy and cheap new consumers at the cost of an invisible flow and costly reordering.',
    'Orchestrators are persisted state machines that must tolerate duplicate and late replies.',
  ],
  furtherReading: [
    { title: 'Pattern: Saga (microservices.io)', url: 'https://microservices.io/patterns/data/saga.html', kind: 'blog' },
    { title: 'Choreography pattern (Azure Architecture Center)', url: 'https://learn.microsoft.com/en-us/azure/architecture/patterns/choreography', kind: 'official' },
    { title: 'Saga distributed transactions pattern (Azure Architecture Center)', url: 'https://learn.microsoft.com/en-us/azure/architecture/patterns/saga', kind: 'official' },
    { title: 'What do you mean by "Event-Driven"? (Martin Fowler)', url: 'https://martinfowler.com/articles/201701-event-driven.html', kind: 'blog' },
  ],
  thinking: {
    model: 'Every multi-step process has a shape; the question is whether that shape is written down in one place you can read (orchestration) or emerges from who listens to what (choreography). Pick by asking where you want to go when the process breaks at step four.',
    questions: [
      'How many steps and branches does the process have, and how often will its order change?',
      'When step four fails, who decides which earlier steps to undo, and where is that rule written?',
      'Can a support engineer answer "where is order 42 stuck?" from one place?',
      'Where is the process state stored, and does it survive a coordinator restart mid-flow?',
      'What happens when a reply arrives twice, or after the coordinator has already timed the step out?',
    ],
    approach: [
      'Write the process as a list of steps, each with its compensating action and its timeout.',
      'Count steps, branches and expected change rate; short, stable, linear flows lean to choreography, long or branching ones to orchestration.',
      'If orchestrating, model the coordinator as states plus transitions, persist each transition with the step id, and ignore replies that do not match the current state.',
      'If choreographing, list every event and its subscribers in one shared document, and add a correlation id so the flow can be traced end to end.',
      'Keep business logic inside the participants; the coordinator only decides what happens next.',
    ],
    rulesOfThumb: [
      'Three or fewer steps with no branching: choreography is usually fine.',
      'If a product manager asks to reorder steps more than once a quarter, a central orchestrator pays for itself.',
      'Mix freely: orchestrate the core flow inside one team and announce its outcome with events for everyone else.',
      'An orchestrator that calls databases of other services has become a monolith in disguise.',
    ],
    misconceptions: [
      { myth: 'Choreography is more decoupled, so it is always the better choice.', reality: 'Services still depend on each other\'s events; the coupling is just harder to see, which makes changing the flow riskier.' },
      { myth: 'An orchestrator is a single point of failure.', reality: 'A coordinator that persists its state can run as several replicas and resume any process after a crash.' },
    ],
    models: ['follow-one-request', 'name-the-tradeoff', 'what-if-it-fails'],
  },
}
