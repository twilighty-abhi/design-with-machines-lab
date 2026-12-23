// A partitioned queue with at-least-once delivery: messages with the same key
// land on the same partition (so they stay ordered); a consumer commits its
// offset only after processing; failures are retried, then dead-lettered.
package main

import (
	"errors"
	"fmt"
	"hash/fnv"
)

type Message struct {
	Key, Value string
	Attempts   int
}

type Topic struct {
	Partitions [][]Message
	Committed  []int // per-partition offset of the next message to process
	DLQ        []Message
}

func NewTopic(n int) *Topic {
	return &Topic{Partitions: make([][]Message, n), Committed: make([]int, n)}
}

// Partition picks hash(key) mod N: same key -> same partition -> same order.
func (t *Topic) Partition(key string) int {
	h := fnv.New32a()
	h.Write([]byte(key))
	return int(h.Sum32() % uint32(len(t.Partitions)))
}

func (t *Topic) Produce(key, value string) {
	p := t.Partition(key)
	t.Partitions[p] = append(t.Partitions[p], Message{Key: key, Value: value})
}

// Lag is how far the consumer group is behind the end of the log.
func (t *Topic) Lag() (lag int) {
	for p, log := range t.Partitions {
		lag += len(log) - t.Committed[p]
	}
	return lag
}

// ConsumeOne processes the next message of partition p. The offset only
// advances after success (or after dead-lettering), so a crash before the
// commit means the message is delivered again: at-least-once.
func (t *Topic) ConsumeOne(p int, handle func(Message) error, maxAttempts int) bool {
	off := t.Committed[p]
	if off >= len(t.Partitions[p]) {
		return false // nothing to do
	}
	m := &t.Partitions[p][off]
	m.Attempts++
	if err := handle(*m); err != nil {
		if m.Attempts < maxAttempts {
			return true // not committed: will be redelivered
		}
		t.DLQ = append(t.DLQ, *m) // give up: park it for a human
	}
	t.Committed[p]++ // commit
	return true
}

var errPoison = errors.New("cannot parse")

func main() {
	t := NewTopic(3)
	for i := range 4 {
		t.Produce("order-1", fmt.Sprint("step ", i))
	}
	t.Produce("order-2", "BAD")
	fmt.Println("lag before:", t.Lag())

	handle := func(m Message) error {
		if m.Value == "BAD" {
			return errPoison
		}
		fmt.Println("processed", m.Key, m.Value, "attempt", m.Attempts)
		return nil
	}
	for p := range t.Partitions {
		for t.ConsumeOne(p, handle, 3) {
		}
	}
	fmt.Println("lag after:", t.Lag(), "| dead letters:", len(t.DLQ))
}
