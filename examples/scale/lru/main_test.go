package main

import "testing"

func TestLRU(t *testing.T) {
	c := NewLRU[int, int](3)
	for i := range 3 {
		c.Put(i, i*10)
	}
	c.Get(0)
	c.Put(3, 30) // evicts 1
	if _, ok := c.Get(1); ok {
		t.Fatal("1 should be evicted")
	}
	for _, k := range []int{0, 2, 3} {
		if v, ok := c.Get(k); !ok || v != k*10 {
			t.Fatalf("missing %d", k)
		}
	}
	c.Put(2, 99)
	if v, _ := c.Get(2); v != 99 {
		t.Fatal("update failed")
	}
	if c.order.Len() != 3 || len(c.items) != 3 {
		t.Fatal("size wrong")
	}
}
