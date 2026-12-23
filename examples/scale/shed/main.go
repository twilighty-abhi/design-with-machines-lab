// Load shedding middleware: at most maxInFlight requests run at once and at
// most maxQueue wait for a slot. Everything beyond that is rejected at once
// with 503, instead of queueing until the client times out.
package main

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"sync"
	"time"
)

func Shed(next http.Handler, maxInFlight, maxQueue int, maxWait time.Duration) http.Handler {
	slots := make(chan struct{}, maxInFlight)            // running requests
	waiting := make(chan struct{}, maxInFlight+maxQueue) // running + queued
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		select {
		case waiting <- struct{}{}: // admitted to the bounded queue
			defer func() { <-waiting }()
		default: // queue full: shed load now, cheaply
			http.Error(w, "overloaded", http.StatusServiceUnavailable)
			return
		}
		timer := time.NewTimer(maxWait)
		defer timer.Stop()
		select {
		case slots <- struct{}{}:
			defer func() { <-slots }()
			next.ServeHTTP(w, r)
		case <-timer.C: // waited too long: the client has likely given up
			http.Error(w, "queue timeout", http.StatusServiceUnavailable)
		case <-r.Context().Done(): // client went away: skip the work
		}
	})
}

func main() {
	slow := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		time.Sleep(100 * time.Millisecond)
		fmt.Fprintln(w, "ok")
	})
	h := Shed(slow, 2, 2, time.Second)

	var mu sync.Mutex
	codes := map[int]int{}
	var wg sync.WaitGroup
	for range 10 { // 10 simultaneous requests; capacity is 2 running + 2 queued
		wg.Go(func() {
			rec := httptest.NewRecorder()
			h.ServeHTTP(rec, httptest.NewRequest("GET", "/", nil))
			mu.Lock()
			codes[rec.Code]++
			mu.Unlock()
		})
	}
	wg.Wait()
	fmt.Println("200:", codes[200], "503:", codes[503])
}
