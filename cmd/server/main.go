package main

import (
	"context"
	"log"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"tailguard-quant/internal/api"
	"tailguard-quant/internal/cache"
	"tailguard-quant/internal/coingecko"
	"tailguard-quant/internal/config"
	"tailguard-quant/internal/solana"
	"tailguard-quant/internal/store"
)

func main() {
	cfg := config.Load()
	log.Printf("starting TailGuard Quant API (mode=%s port=%s)", cfg.Mode(), cfg.Port)

	cacheStore := cache.NewStore(cfg.ValkeyAddr)
	repo := store.NewRepository(cfg.ClickHouseHTTPURL, cfg.ClickHouseDB, cfg.SeedPath)

	initCtx, cancelInit := context.WithTimeout(context.Background(), 15*time.Second)
	if err := repo.MigrateAndSeed(initCtx); err != nil {
		log.Printf("warn: migrate/seed partial: %v", err)
	}
	cancelInit()

	cgClient := coingecko.NewClient(cfg, cacheStore, nil)
	inspector := solana.NewInspector(cfg.SolanaRPCURL, cfg.JupiterAPIURL, cacheStore, nil)
	srv := api.NewServer(cfg, repo, cacheStore, cgClient, inspector)

	httpSrv := &http.Server{
		Addr:              ":" + cfg.Port,
		Handler:           srv.Handler(),
		ReadHeaderTimeout: 10 * time.Second,
		WriteTimeout:      45 * time.Second,
	}

	go func() {
		log.Printf("TailGuard Quant listening on :%s", cfg.Port)
		if err := httpSrv.ListenAndServe(); err != nil && err != http.ErrServerClosed {
			log.Fatalf("http server error: %v", err)
		}
	}()

	sigCh := make(chan os.Signal, 1)
	signal.Notify(sigCh, syscall.SIGINT, syscall.SIGTERM)
	<-sigCh

	shutCtx, cancelShut := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancelShut()
	_ = httpSrv.Shutdown(shutCtx)
	log.Printf("TailGuard Quant shut down cleanly")
}
