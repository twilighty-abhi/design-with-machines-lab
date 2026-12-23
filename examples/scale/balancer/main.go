// Load-balancing pickers. Each backend tracks requests in flight; the
// balancer chooses where the next request goes.
package main

import (
	"fmt"
	"math/rand/v2"
	"sync/atomic"
)

type Backend struct {
	Name     string
	Healthy  atomic.Bool  // flipped by a health checker
	InFlight atomic.Int64 // incremented on send, decremented on response
}

type Picker interface{ Pick(bs []*Backend) *Backend }

func healthy(bs []*Backend) []*Backend {
	var out []*Backend
	for _, b := range bs {
		if b.Healthy.Load() {
			out = append(out, b)
		}
	}
	return out
}

// RoundRobin cycles through the healthy backends.
type RoundRobin struct{ n atomic.Uint64 }

func (r *RoundRobin) Pick(bs []*Backend) *Backend {
	hs := healthy(bs)
	if len(hs) == 0 {
		return nil
	}
	return hs[(r.n.Add(1)-1)%uint64(len(hs))]
}

// LeastConn scans every healthy backend for the fewest requests in flight.
type LeastConn struct{}

func (LeastConn) Pick(bs []*Backend) *Backend {
	var best *Backend
	for _, b := range healthy(bs) {
		if best == nil || b.InFlight.Load() < best.InFlight.Load() {
			best = b
		}
	}
	return best
}

// PowerOfTwo samples two random healthy backends and keeps the less loaded:
// nearly as good as LeastConn without scanning (or sharing) global state.
type PowerOfTwo struct{ R *rand.Rand }

func (p PowerOfTwo) Pick(bs []*Backend) *Backend {
	hs := healthy(bs)
	switch len(hs) {
	case 0:
		return nil
	case 1:
		return hs[0]
	}
	i := p.R.IntN(len(hs))
	j := p.R.IntN(len(hs) - 1)
	if j >= i {
		j++ // two distinct choices
	}
	if hs[j].InFlight.Load() < hs[i].InFlight.Load() {
		return hs[j]
	}
	return hs[i]
}

func main() {
	bs := []*Backend{{Name: "a"}, {Name: "b"}, {Name: "c"}}
	for _, b := range bs {
		b.Healthy.Store(true)
	}
	bs[0].InFlight.Store(7)
	bs[1].InFlight.Store(2)
	bs[2].Healthy.Store(false) // failed its health check

	var rr RoundRobin
	fmt.Print("round robin:")
	for range 4 {
		fmt.Print(" ", rr.Pick(bs).Name)
	}
	fmt.Println()
	fmt.Println("least conn:", LeastConn{}.Pick(bs).Name)
	p2 := PowerOfTwo{R: rand.New(rand.NewPCG(1, 2))}
	fmt.Println("power of two:", p2.Pick(bs).Name)
}
