package main

import (
	"math/rand/v2"
	"testing"
	"time"
)

func TestNeverExceedsBurstPlusRate(t *testing.T) {
	start := time.Unix(0, 0)
	rate, burst := 5.0, 10.0
	tb := NewTokenBucket(rate, burst, start)
	r := rand.New(rand.NewPCG(1, 2))
	var allowed []time.Duration
	at := time.Duration(0)
	for range 20000 {
		at += time.Duration(r.ExpFloat64() * float64(20*time.Millisecond))
		if tb.AllowAt(start.Add(at)) {
			allowed = append(allowed, at)
		}
	}
	// any window [allowed[i], allowed[j]] contains <= burst + rate*len
	for i := range allowed {
		for j := i; j < len(allowed) && j < i+200; j++ {
			n := float64(j - i + 1)
			lim := burst + rate*(allowed[j]-allowed[i]).Seconds()
			if n > lim+1e-9 {
				t.Fatalf("window %d..%d has %v > %v", i, j, n, lim)
			}
		}
	}
	if len(allowed) == 0 {
		t.Fatal("nothing allowed")
	}
}
