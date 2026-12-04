.PHONY: up down batch lsh test

up:
	docker compose up -d

down:
	docker compose down

batch:
	@echo "TODO: run BronzeToSilver + SilverToGold + Analytics"

lsh:
	@echo "TODO: run LshJob + Benchmark"

test:
	cd spark && sbt test
	cd backend && npm test
