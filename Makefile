.PHONY: up down app-up app-down app-logs spark-build import-movies batch spark-it lsh streaming reset-checkpoint test reset-topic hll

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

app-up:
	docker compose --profile app up -d --build

app-down:
	docker compose --profile app stop backend frontend

app-logs:
	docker compose --profile app logs -f backend frontend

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

lsh: spark-build
	$(SPARK_JOB) movierec.lsh.LshJob
	$(SPARK_JOB) movierec.lsh.Benchmark

# Kafka -> windowed stats -> Mongo. Runs until Ctrl+C.
# Needs `make up` first; feed ratings with the NiFi replay flow.
streaming: spark-build
	$(SPARK_JOB) movierec.streaming.StreamingJob

hll: spark-build
	$(SPARK_JOB) movierec.streaming.HllBenchmark localhost:9094

# Delete the streaming checkpoint so the next run starts from the
# beginning of the topic. Stop `make streaming` first.
reset-checkpoint:
	$(BASH_BIN) -c "rm -rf spark/checkpoints/streaming-job"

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
	@$(BASH_BIN) -c "export MSYS_NO_PATHCONV=1; until ! docker compose exec -T kafka /opt/kafka/bin/kafka-topics.sh --bootstrap-server kafka:9092 --list | grep -qx movie-ratings; do sleep 1; done"
	docker compose up kafka-init