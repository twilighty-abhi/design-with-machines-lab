package main

import (
	"math/rand/v2"
	"testing"
)

func TestPickers(t *testing.T) {
	bs := []*Backend{{Name: "a"}, {Name: "b"}, {Name: "c"}}
	for i, b := range bs {
		b.Healthy.Store(true)
		b.InFlight.Store(int64(10 - i*3))
	}
	if (LeastConn{}).Pick(bs).Name != "c" {
		t.Fatal("leastconn")
	}
	p := PowerOfTwo{R: rand.New(rand.NewPCG(3, 4))}
	for range 100 {
		if p.Pick(bs).Name == "a" {
			t.Fatal("p2c must never pick the most loaded of 3")
		}
	}
	bs[2].Healthy.Store(false)
	var rr RoundRobin
	seen := map[string]int{}
	for range 10 {
		seen[rr.Pick(bs).Name]++
	}
	if seen["c"] != 0 || seen["a"] != 5 || seen["b"] != 5 {
		t.Fatal(seen)
	}
	for _, b := range bs {
		b.Healthy.Store(false)
	}
	if rr.Pick(bs) != nil || p.Pick(bs) != nil || (LeastConn{}).Pick(bs) != nil {
		t.Fatal("want nil")
	}
}
