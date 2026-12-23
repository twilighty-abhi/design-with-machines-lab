package main

import (
	"testing"
	"time"
)

func TestEdge(t *testing.T) {
	a, _ := CacheKey("https://x.test/a?b=2&a=1&utm=3", []string{"a", "b"})
	b, _ := CacheKey("https://X.test/a?a=1&b=2", []string{"a", "b"})
	if a != b || a != "x.test/a?a=1&b=2" {
		t.Fatal(a, b)
	}
	calls := 0
	e := &Edge{TTL: time.Second, Origin: func(string) string { calls++; return "x" }}
	t0 := time.Unix(0, 0)
	e.Get("k", t0)
	e.Get("k", t0.Add(999*time.Millisecond))
	e.Get("k", t0.Add(time.Second))
	if calls != 2 || e.Hits != 1 || e.Misses != 2 {
		t.Fatal(calls, e.Hits, e.Misses)
	}
}
