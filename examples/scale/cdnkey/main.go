// What a CDN edge does, in miniature: normalize the cache key, serve fresh
// copies from the edge, go to the origin on a miss or after the TTL expires.
package main

import (
	"fmt"
	"net/url"
	"slices"
	"strings"
	"time"
)

// CacheKey keeps only the query parameters that change the response, sorted,
// so ?utm_source=x&id=7 and ?id=7 share one cached copy.
func CacheKey(rawURL string, keep []string) (string, error) {
	u, err := url.Parse(rawURL)
	if err != nil {
		return "", err
	}
	q := u.Query()
	var parts []string
	for _, k := range keep {
		if v, ok := q[k]; ok {
			parts = append(parts, k+"="+strings.Join(v, ","))
		}
	}
	slices.Sort(parts)
	return strings.ToLower(u.Host) + u.Path + "?" + strings.Join(parts, "&"), nil
}

type cached struct {
	body    string
	expires time.Time
}

type Edge struct {
	TTL    time.Duration // from the origin's Cache-Control: max-age
	store  map[string]cached
	Origin func(key string) string
	Hits   int
	Misses int
}

func (e *Edge) Get(key string, now time.Time) string {
	if c, ok := e.store[key]; ok && now.Before(c.expires) {
		e.Hits++
		return c.body
	}
	e.Misses++ // missing or stale: fetch from origin and refill
	body := e.Origin(key)
	if e.store == nil {
		e.store = map[string]cached{}
	}
	e.store[key] = cached{body, now.Add(e.TTL)}
	return body
}

// Purge drops a key everywhere at once (instead of waiting for the TTL).
func (e *Edge) Purge(key string) { delete(e.store, key) }

func main() {
	keep := []string{"id"}
	k1, _ := CacheKey("https://Shop.example/p?utm_source=mail&id=7", keep)
	k2, _ := CacheKey("https://shop.example/p?id=7&utm_source=ads", keep)
	fmt.Println(k1, k1 == k2)

	e := &Edge{TTL: time.Minute, Origin: func(k string) string { return "page " + k }}
	t0 := time.Now()
	e.Get(k1, t0)                    // miss
	e.Get(k2, t0.Add(time.Second))   // hit
	e.Get(k1, t0.Add(2*time.Minute)) // expired: miss
	e.Purge(k1)
	e.Get(k1, t0.Add(121*time.Second)) // purged: miss
	fmt.Println("hits", e.Hits, "misses", e.Misses)
}
