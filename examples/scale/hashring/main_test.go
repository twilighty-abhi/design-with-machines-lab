package main

import (
	"strconv"
	"testing"
)

func TestMovesAboutOneOverN(t *testing.T) {
	r := NewRing(150)
	for i := range 4 {
		r.Add("n" + strconv.Itoa(i))
	}
	const K = 20000
	before := make([]string, K)
	for i := range K {
		before[i] = r.Owner("k" + strconv.Itoa(i))
	}
	r.Add("n4")
	moved := 0
	for i := range K {
		o := r.Owner("k" + strconv.Itoa(i))
		if o != before[i] {
			moved++
			if o != "n4" {
				t.Fatalf("key moved to old node %s", o)
			}
		}
	}
	frac := float64(moved) / K
	if frac < 0.12 || frac > 0.28 {
		t.Fatalf("moved %.3f, want ~0.2", frac)
	}
	r.Remove("n4")
	for i := range K {
		if r.Owner("k"+strconv.Itoa(i)) != before[i] {
			t.Fatal("remove did not restore ownership")
		}
	}
}
