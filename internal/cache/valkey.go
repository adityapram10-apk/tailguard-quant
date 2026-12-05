package cache

import (
	"bufio"
	"context"
	"fmt"
	"io"
	"net"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"time"
)

type CacheStats struct {
	Backend  string  `json:"backend"`
	Hits     int64   `json:"hits"`
	Misses   int64   `json:"misses"`
	HitRatio float64 `json:"hit_ratio"`
}

type Store interface {
	Get(ctx context.Context, key string) ([]byte, bool)
	Set(ctx context.Context, key string, val []byte, ttl time.Duration) error
	Stats() CacheStats
}

type memEntry struct {
	val       []byte
	expiresAt time.Time
}

type hybridStore struct {
	valkeyAddr string
	mu         sync.RWMutex
	mem        map[string]memEntry
	hits       atomic.Int64
	misses     atomic.Int64
	valkeyUp   atomic.Bool
}

func NewStore(valkeyAddr string) Store {
	s := &hybridStore{
		valkeyAddr: strings.TrimSpace(valkeyAddr),
		mem:        make(map[string]memEntry),
	}
	if s.valkeyAddr != "" {
		if conn, err := net.DialTimeout("tcp", s.valkeyAddr, 300*time.Millisecond); err == nil {
			_ = conn.Close()
			s.valkeyUp.Store(true)
		}
	}
	return s
}

func (s *hybridStore) Get(ctx context.Context, key string) ([]byte, bool) {
	if s.valkeyAddr != "" {
		if val, ok, err := s.respGet(ctx, key); err == nil {
			s.valkeyUp.Store(true)
			if ok {
				s.hits.Add(1)
				return val, true
			}
			s.misses.Add(1)
			return nil, false
		} else {
			s.valkeyUp.Store(false)
		}
	}

	s.mu.RLock()
	entry, exists := s.mem[key]
	s.mu.RUnlock()
	if !exists || time.Now().After(entry.expiresAt) {
		if exists {
			s.mu.Lock()
			delete(s.mem, key)
			s.mu.Unlock()
		}
		s.misses.Add(1)
		return nil, false
	}
	cp := make([]byte, len(entry.val))
	copy(cp, entry.val)
	s.hits.Add(1)
	return cp, true
}

func (s *hybridStore) Set(ctx context.Context, key string, val []byte, ttl time.Duration) error {
	if ttl <= 0 {
		ttl = 60 * time.Second
	}
	if s.valkeyAddr != "" {
		if err := s.respSet(ctx, key, val, ttl); err == nil {
			s.valkeyUp.Store(true)
			return nil
		}
		s.valkeyUp.Store(false)
	}

	cp := make([]byte, len(val))
	copy(cp, val)
	s.mu.Lock()
	s.mem[key] = memEntry{val: cp, expiresAt: time.Now().Add(ttl)}
	s.mu.Unlock()
	return nil
}

func (s *hybridStore) Stats() CacheStats {
	hits := s.hits.Load()
	misses := s.misses.Load()
	total := hits + misses
	ratio := 0.0
	if total > 0 {
		ratio = float64(hits) / float64(total)
	}
	backend := "memory"
	if s.valkeyAddr != "" && s.valkeyUp.Load() {
		backend = "valkey"
	}
	return CacheStats{
		Backend:  backend,
		Hits:     hits,
		Misses:   misses,
		HitRatio: ratio,
	}
}

func (s *hybridStore) respGet(ctx context.Context, key string) ([]byte, bool, error) {
	d := net.Dialer{Timeout: 400 * time.Millisecond}
	conn, err := d.DialContext(ctx, "tcp", s.valkeyAddr)
	if err != nil {
		return nil, false, err
	}
	defer conn.Close()
	_ = conn.SetDeadline(time.Now().Add(500 * time.Millisecond))

	cmd := fmt.Sprintf("*2\r\n$3\r\nGET\r\n$%d\r\n%s\r\n", len(key), key)
	if _, err := conn.Write([]byte(cmd)); err != nil {
		return nil, false, err
	}
	r := bufio.NewReader(conn)
	line, err := r.ReadString('\n')
	if err != nil {
		return nil, false, err
	}
	line = strings.TrimSuffix(strings.TrimSuffix(line, "\n"), "\r")
	if line == "$-1" {
		return nil, false, nil
	}
	if !strings.HasPrefix(line, "$") {
		return nil, false, fmt.Errorf("unexpected RESP reply: %s", line)
	}
	n, err := strconv.Atoi(line[1:])
	if err != nil || n < 0 {
		return nil, false, fmt.Errorf("invalid RESP length: %s", line)
	}
	buf := make([]byte, n+2)
	if _, err := io.ReadFull(r, buf); err != nil {
		return nil, false, err
	}
	return buf[:n], true, nil
}

func (s *hybridStore) respSet(ctx context.Context, key string, val []byte, ttl time.Duration) error {
	d := net.Dialer{Timeout: 400 * time.Millisecond}
	conn, err := d.DialContext(ctx, "tcp", s.valkeyAddr)
	if err != nil {
		return err
	}
	defer conn.Close()
	_ = conn.SetDeadline(time.Now().Add(500 * time.Millisecond))

	ms := strconv.FormatInt(max(ttl.Milliseconds(), 1), 10)
	var b strings.Builder
	fmt.Fprintf(&b, "*5\r\n$3\r\nSET\r\n$%d\r\n%s\r\n$%d\r\n", len(key), key, len(val))
	b.Write(val)
	fmt.Fprintf(&b, "\r\n$2\r\nPX\r\n$%d\r\n%s\r\n", len(ms), ms)

	if _, err := conn.Write([]byte(b.String())); err != nil {
		return err
	}
	r := bufio.NewReader(conn)
	line, err := r.ReadString('\n')
	if err != nil {
		return err
	}
	if !strings.HasPrefix(line, "+OK") {
		return fmt.Errorf("unexpected SET reply: %s", strings.TrimSpace(line))
	}
	return nil
}
