package main

import (
	"net/http"
	"net/http/httptest"
	"sync"
	"sync/atomic"
	"testing"
	"time"
)

func TestShed(t *testing.T) {
	var running, peak atomic.Int32
	release := make(chan struct{})
	h := Shed(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		n := running.Add(1)
		for {
			p := peak.Load()
			if n <= p || peak.CompareAndSwap(p, n) {
				break
			}
		}
		<-release
		running.Add(-1)
	}), 3, 2, 5*time.Second)
	var ok, shed atomic.Int32
	var wg sync.WaitGroup
	for range 12 {
		wg.Go(func() {
			rec := httptest.NewRecorder()
			h.ServeHTTP(rec, httptest.NewRequest("GET", "/", nil))
			if rec.Code == 200 {
				ok.Add(1)
			} else {
				shed.Add(1)
			}
		})
	}
	time.Sleep(200 * time.Millisecond)
	close(release)
	wg.Wait()
	if ok.Load() != 5 || shed.Load() != 7 || peak.Load() > 3 {
		t.Fatal(ok.Load(), shed.Load(), peak.Load())
	}
}
