// Token bucket rate limiter: refills `rate` tokens per second, holds at most
// `burst`. Each request takes one token or is denied.
package main

import (
	"fmt"
	"sync"
	"time"
)

type TokenBucket struct {
	mu     sync.Mutex
	rate   float64 // tokens added per second
	burst  float64 // bucket capacity
	tokens float64
	last   time.Time
}

func NewTokenBucket(rate, burst float64, now time.Time) *TokenBucket {
	return &TokenBucket{rate: rate, burst: burst, tokens: burst, last: now}
}

// AllowAt reports whether a request arriving at `now` may proceed.
func (b *TokenBucket) AllowAt(now time.Time) bool {
	b.mu.Lock()
	defer b.mu.Unlock()
	// Refill lazily for the time elapsed since the last call.
	if elapsed := now.Sub(b.last).Seconds(); elapsed > 0 {
		b.tokens = min(b.burst, b.tokens+elapsed*b.rate)
		b.last = now
	}
	if b.tokens >= 1 {
		b.tokens--
		return true
	}
	return false
}

func main() {
	start := time.Now()
	tb := NewTokenBucket(2, 3, start) // 2 req/s, bursts of up to 3
	for i := range 6 {
		at := start.Add(time.Duration(i) * 100 * time.Millisecond)
		fmt.Printf("t=%3dms allowed=%v\n", at.Sub(start).Milliseconds(), tb.AllowAt(at))
	}
	// After 1s idle, 2 more tokens have been added.
	fmt.Println("t=1500ms allowed =", tb.AllowAt(start.Add(1500*time.Millisecond)))
}
