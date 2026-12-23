// Consistent hashing with virtual nodes: each node is placed on a 32-bit ring
// many times; a key belongs to the first node point clockwise from its hash.
package main

import (
	"fmt"
	"hash/fnv"
	"slices"
	"strconv"
)

type Ring struct {
	vnodes int
	points []uint32          // sorted hashes of all virtual nodes
	owner  map[uint32]string // point -> node name
}

func NewRing(vnodes int) *Ring {
	return &Ring{vnodes: vnodes, owner: map[uint32]string{}}
}

// hash32 is FNV-1a plus the MurmurHash3 finalizer, which mixes the bits so
// similar names ("a#1", "a#2") land far apart on the ring.
func hash32(s string) uint32 {
	f := fnv.New32a()
	f.Write([]byte(s))
	h := f.Sum32()
	h ^= h >> 16
	h *= 0x85ebca6b
	h ^= h >> 13
	h *= 0xc2b2ae35
	h ^= h >> 16
	return h
}

func (r *Ring) Add(node string) {
	for i := range r.vnodes {
		p := hash32(node + "#" + strconv.Itoa(i))
		if _, taken := r.owner[p]; taken {
			continue // rare collision: keep the first owner
		}
		r.owner[p] = node
		r.points = append(r.points, p)
	}
	slices.Sort(r.points)
}

func (r *Ring) Remove(node string) {
	r.points = slices.DeleteFunc(r.points, func(p uint32) bool { return r.owner[p] == node })
	for p, n := range r.owner {
		if n == node {
			delete(r.owner, p)
		}
	}
}

// Owner returns the node responsible for key.
func (r *Ring) Owner(key string) string {
	if len(r.points) == 0 {
		return ""
	}
	h := hash32(key)
	i, _ := slices.BinarySearch(r.points, h) // first point >= h
	if i == len(r.points) {
		i = 0 // wrap around the ring
	}
	return r.owner[r.points[i]]
}

func main() {
	r := NewRing(100)
	for _, n := range []string{"cache-a", "cache-b", "cache-c"} {
		r.Add(n)
	}
	before := map[string]string{}
	for i := range 10000 {
		k := "user:" + strconv.Itoa(i)
		before[k] = r.Owner(k)
	}
	r.Add("cache-d")
	moved := 0
	for k, o := range before {
		if r.Owner(k) != o {
			moved++
		}
	}
	fmt.Printf("ring: %.1f%% of keys moved (ideal 1/4 = 25%%)\n", float64(moved)/100)

	// Naive hash(key) % N for comparison.
	movedMod := 0
	for k := range before {
		if hash32(k)%3 != hash32(k)%4 {
			movedMod++
		}
	}
	fmt.Printf("mod N: %.1f%% of keys moved\n", float64(movedMod)/100)
}
