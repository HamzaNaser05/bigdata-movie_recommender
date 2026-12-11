.PHONY: up down spark-build import-movies batch spark-it lsh test

SPARK_JOB = cd spark && bash run-spark-job.sh
up:
	docker compose up -d

down:
	docker compose down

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

lsh:
	@echo "TODO: run LshJob + Benchmark"

test:
	sbt spark/test
	cd backend && npm test
