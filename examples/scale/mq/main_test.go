package main

import (
	"fmt"
	"testing"
)

func TestOrderingAndDLQ(t *testing.T) {
	tp := NewTopic(4)
	for i := range 20 {
		tp.Produce(fmt.Sprint("k", i%3), fmt.Sprint(i))
	}
	tp.Produce("x", "BAD")
	last := map[string]int{}
	fails := 0
	h := func(m Message) error {
		if m.Value == "BAD" {
			fails++
			return errPoison
		}
		var v int
		fmt.Sscan(m.Value, &v)
		if p, ok := last[m.Key]; ok && v <= p {
			t.Fatalf("out of order for %s", m.Key)
		}
		last[m.Key] = v
		return nil
	}
	for p := range tp.Partitions {
		for tp.ConsumeOne(p, h, 3) {
		}
	}
	if tp.Lag() != 0 || len(tp.DLQ) != 1 || fails != 3 {
		t.Fatal(tp.Lag(), len(tp.DLQ), fails)
	}
}
