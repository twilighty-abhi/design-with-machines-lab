package main

import (
	"errors"
	"sync"
	"sync/atomic"
	"testing"
	"time"
)

func TestCoalesces(t *testing.T) {
	var g Group
	var n atomic.Int32
	release := make(chan struct{})
	fn := func() (string, error) { n.Add(1); <-release; return "v", errors.New("e") }
	var wg sync.WaitGroup
	var sharedCount atomic.Int32
	for range 50 {
		wg.Go(func() {
			v, err, sh := g.Do("k", fn)
			if v != "v" || err == nil {
				t.Error("bad result")
			}
			if sh {
				sharedCount.Add(1)
			}
		})
	}
	time.Sleep(50 * time.Millisecond)
	close(release)
	wg.Wait()
	if n.Load() != 1 {
		t.Fatalf("fn ran %d times", n.Load())
	}
	if sharedCount.Load() != 49 {
		t.Fatalf("shared=%d", sharedCount.Load())
	}
	g.Do("k", func() (string, error) { n.Add(1); return "", nil })
	if n.Load() != 2 {
		t.Fatal("key not released")
	}
}
