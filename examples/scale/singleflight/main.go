// Request coalescing (the idea behind golang.org/x/sync/singleflight):
// concurrent callers asking for the same key share ONE call to fn.
package main

import (
	"fmt"
	"sync"
	"sync/atomic"
	"time"
)

type call struct {
	wg  sync.WaitGroup
	val string
	err error
}

type Group struct {
	mu sync.Mutex
	m  map[string]*call
}

// Do runs fn once per key at a time; duplicates wait and get the same result.
func (g *Group) Do(key string, fn func() (string, error)) (v string, err error, shared bool) {
	g.mu.Lock()
	if g.m == nil {
		g.m = map[string]*call{}
	}
	if c, ok := g.m[key]; ok { // a call is already in flight: wait for it
		g.mu.Unlock()
		c.wg.Wait()
		return c.val, c.err, true
	}
	c := &call{}
	c.wg.Add(1)
	g.m[key] = c
	g.mu.Unlock()

	c.val, c.err = fn() // only the first caller hits the database

	g.mu.Lock()
	delete(g.m, key) // later callers start a fresh call
	g.mu.Unlock()
	c.wg.Done()
	return c.val, c.err, false
}

func main() {
	var g Group
	var dbQueries atomic.Int32
	loadFromDB := func() (string, error) {
		dbQueries.Add(1)
		time.Sleep(50 * time.Millisecond) // slow query
		return "profile:42", nil
	}
	var wg sync.WaitGroup
	for range 100 { // 100 requests for the same hot key after it expired
		wg.Go(func() { g.Do("user:42", loadFromDB) })
	}
	wg.Wait()
	fmt.Println("requests: 100, database queries:", dbQueries.Load())
}
