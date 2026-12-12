.PHONY: up down app-up app-down app-logs seed spark-build import-movies batch spark-it lsh test reset-topic

# Optional per-developer overrides (not committed)
-include Makefile.local

ifeq ($(OS),Windows_NT)
  BASH_BIN ?= "C:/Program Files/Git/bin/bash.exe"
else
  BASH_BIN ?= bash
endif

SPARK_JOB = cd spark && $(BASH_BIN) run-spark-job.sh
up:
	docker compose up -d

down:
	docker compose --profile app down

# Full stack: infrastructure + backend + frontend (http://localhost:8080)
app-up:
	docker compose --profile app up -d --build

app-down:
	docker compose --profile app stop backend frontend

app-logs:
	docker compose --profile app logs -f backend frontend

# Fake streaming/LSH/benchmark data for development (seed: true)
seed:
	docker compose --profile app exec backend node scripts/seed-dev.js

spark-build:
	sbt spark/package

stop:
	docker compose stop

import-movies: spark-build
	$(SPARK_JOB) movierec.batch.MovieMetadataImport

batch: spark-build
	$(SPARK_JOB) movierec.batch.BronzeToSilver
	$(SPARK_JOB) movierec.batch.SilverToGold
	$(SPARK_JOB) movierec.batch.Analytics

spark-it: spark-build
	$(SPARK_JOB) movierec.integration.MongoConnectionTest
	$(SPARK_JOB) movierec.integration.MinioReadTest

lsh:
	@echo "TODO: run LshJob + Benchmark"

test:
	sbt spark/test
	cd backend && npm test

# Delete and recreate the movie-ratings Kafka topic (empty).
# Before: stop the NiFi processors. After: empty the NiFi queues,
# clear ListFile state, and delete the Spark streaming checkpoint.
reset-topic:
	docker compose exec -T kafka /opt/kafka/bin/kafka-topics.sh \
		--bootstrap-server kafka:9092 \
		--delete --if-exists --topic movie-ratings
	@echo "Waiting for Kafka to finish deleting the topic..."
	@until ! docker compose exec -T kafka /opt/kafka/bin/kafka-topics.sh \
		--bootstrap-server kafka:9092 --list | grep -qx movie-ratings; \
		do sleep 1; done
	docker compose up kafka-init