package cache

import (
	"context"
	"testing"
	"time"
)

func TestMemoryFallbackCache_TTLExpiryAndHitRatio(t *testing.T) {
	store := NewStore("") // empty addr -> deterministic in-memory store
	ctx := context.Background()

	if _, ok := store.Get(ctx, "missing"); ok {
		t.Fatalf("expected cache miss on unknown key")
	}

	if err := store.Set(ctx, "pool:sol", []byte(`{"price":185.2}`), 40*time.Millisecond); err != nil {
		t.Fatalf("Set failed: %v", err)
	}

	got, ok := store.Get(ctx, "pool:sol")
	if !ok || string(got) != `{"price":185.2}` {
		t.Fatalf("expected cache hit with payload, got ok=%v val=%q", ok, string(got))
	}

	time.Sleep(60 * time.Millisecond)
	if _, ok := store.Get(ctx, "pool:sol"); ok {
		t.Fatalf("expected cache miss after TTL expiry")
	}

	stats := store.Stats()
	if stats.Hits != 1 || stats.Misses != 2 {
		t.Fatalf("expected 1 hit and 2 misses, got %+v", stats)
	}
	if stats.Backend != "memory" {
		t.Fatalf("expected backend=memory, got %q", stats.Backend)
	}
}
