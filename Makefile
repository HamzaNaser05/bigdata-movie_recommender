
.PHONY: up down app-up app-down app-logs spark-build import-movies batch spark-it lsh test

SPARK_JOB = cd spark && bash run-spark-job.sh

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

test:
	sbt spark/test
	cd backend && npm test
