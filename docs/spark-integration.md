# Spark – MinIO – MongoDB Integration

**Developer:** Hamza
**Date:** December 9, 2026
**Scope:** MongoDB Spark Connector, MinIO (S3A) reads, movie metadata import, batch analytics persistence.

The MongoDB collections, validators and indexes (docs/mongodb-design.md, infra/mongo/init_mongo_indexes.js) are used as-is. No collection design or index was changed or recreated.

## 1. Versions

| Component | Version | Source |
|---|---|---|
| Spark | 4.2.0 | spark-4.2.0-bin-hadoop3 (local runtime) |
| Scala | 2.13.18 | spark/build.sbt, Spark's bundled scala-library |
| sbt | 1.10.7 | spark/project/build.properties |
| Java | 21 local, 17 in CI | `java -version`, .github/workflows/ci.yml |
| Hadoop client | 3.5.0 | jars bundled with Spark |
| MongoDB | 7.0 (replica set rs0) | docker-compose.yml |
| MongoDB Spark Connector | `org.mongodb.spark:mongo-spark-connector_2.13:11.2.0` | latest 11.x (Spark 4 / Scala 2.13 line) |
| MongoDB Java driver | 5.1.4 | resolved by the connector (`[5.1.1,5.1.99)`) |
| Hadoop AWS (S3A) | `org.apache.hadoop:hadoop-aws:3.5.0` | matches Spark's Hadoop client; brings AWS SDK v2 bundle 2.35.4 |
| ScalaTest (tests only) | 3.2.19 | |

Spark is a `Provided` dependency. The connector and hadoop-aws are passed to `spark-submit --packages` by `spark/run-spark-job.sh` (keep both lists in sync).

## 2. Configuration

All settings come from environment variables (`.env`):

| Variable | Docker network (default) | Local development (host) |
|---|---|---|
| `MONGO_URI` | `mongodb://mongo:27017/?replicaSet=rs0` | `mongodb://localhost:27018/?directConnection=true` |
| `MONGO_DATABASE` | `movierec` | `movierec` |
| `MINIO_ENDPOINT` | `http://minio:9000` | `http://localhost:9000` |
| `MINIO_ROOT_USER` / `MINIO_ROOT_PASSWORD` | required | required |
| `MINIO_BUCKET` | `movierec` | `movierec` |

`run-spark-job.sh` loads `../.env` and, when `SPARK_RUN_TARGET=local` (default), replaces the two hostnames with `MONGO_URI_LOCAL` / `MINIO_ENDPOINT_LOCAL` (defaults shown above). `directConnection=true` is required from the host because the replica-set member is advertised as `mongo:27017`, which only resolves inside Docker.

Other optional variables: `SPARK_MASTER` (default `local[*]`), `SPARK_DRIVER_MEMORY` (default `4g`), `SPARK_SHUFFLE_PARTITIONS` (default `16`), `SPARK_LOG_LEVEL` (default `WARN`).

## 3. Code Layout

```
spark/src/main/scala/movierec/
├── common/
│   ├── AppConfig.scala              environment-based settings, MinIO paths
│   ├── SparkSessionFactory.scala    S3A + MongoDB connector configuration, UTC session time zone
│   ├── RawSchemas.scala             explicit schemas of the raw files
│   ├── RawDataReader.scala          PERMISSIVE reads with _corrupt_record accounting
│   ├── MongoCollections.scala       collection names + MongoIO (upsert / read / aggregate)
│   ├── MongoVerification.scala      server-side counts, duplicate and $type checks
│   └── JobTimer.scala               step timings
├── transform/
│   ├── MovieMetadataTransformations.scala   movies_metadata normalization + validation
│   └── BatchAnalyticsTransformations.scala  genre / year / tag analytics
├── batch/
│   ├── MovieMetadataImport.scala    raw/movies_enriched.jsonl -> movies_metadata
│   ├── BronzeToSilver.scala         raw/*  -> silver/{movies,ratings,tags,links} (Parquet)
│   ├── SilverToGold.scala           silver -> gold/{genre_analytics,year_analytics,movie_tags}
│   └── Analytics.scala              gold   -> MongoDB collections
└── integration/
    ├── MongoConnectionTest.scala    connector smoke test against the live database
    └── MinioReadTest.scala          raw file counts / types through S3A
```

## 4. Data Flow

```
MinIO raw/ (immutable, uploaded manually)
  ├── movies_enriched.jsonl ──► MovieMetadataImport ─────────────────────► movies_metadata
  └── ratings.csv, tags.csv, links.csv, movies_enriched.jsonl
        └─► BronzeToSilver ─► silver/ ─► SilverToGold ─► gold/ ─► Analytics ─► genre_analytics
                                                                            ├─► year_analytics
                                                                            └─► movie_tags
```

## 5. Key Decisions

### Idempotent writes
All MongoDB writes go through `MongoIO.upsertByBusinessKey`:

```scala
rows.write.format("mongodb").mode(SaveMode.Append)
  .option("collection", collectionName)
  .option("operationType", "replace")
  .option("idFieldList", businessKeyFields.mkString(","))
  .option("upsertDocument", "true")
  .save()
```

| Collection | Business key |
|---|---|
| movies_metadata | movieId |
| genre_analytics | genre |
| year_analytics | year |
| movie_tags | movieId |

`SaveMode.Overwrite` is never used: the connector would drop the collection together with its validator and indexes. Existing documents keep their `_id` on re-runs.

### BSON types
| Spark type | BSON type | Used for |
|---|---|---|
| IntegerType | int (Int32) | movieId, year, tmdbId |
| LongType | long (Int64) | movieCount, ratingCount, tags[].count |
| DoubleType | double | vote_average, averageRating |
| TimestampType | date | release_date, updatedAt |
| ArrayType(StringType) | array of strings | genres, cast |
| ArrayType(Struct) | array of objects | movie_tags.tags |
| null | null | nullable fields are written explicitly (required by the validators) |

`release_date` is parsed with `try_to_timestamp(…, "yyyy-MM-dd")` in a session with `spark.sql.session.timeZone=UTC`, so it is stored as midnight UTC (e.g. `1995-11-22T00:00:00Z`). Unparseable dates become null instead of failing the job (Spark 4 runs in ANSI mode).

### movies_metadata normalization
- Null `cast` / `genres` → empty arrays; null array elements removed.
- Blank `overview`, `release_date`, `poster_path`, `backdrop_path` → null.
- Image paths remain relative TMDB paths.
- Rows are rejected only if they would fail the validator (movieId ≤ 0 or null, title null, vote_average outside 0–10). Movies are never dropped for missing optional metadata.
- `dropDuplicates("movieId")` before writing; the unique index `uq_movie_id` is the final guard.
- movieId 210479 has an empty title in the source. An empty string satisfies the validator, so the movie is kept and reported for review.

### Analytics
- Ratings are aggregated once per movie (count, sum) before joining with movies, so joins are per movie instead of per rating, while `averageRating = Σ ratings / count` stays exact.
- `averageRating` is null when a genre/year has no ratings (no division by zero).
- Tags: trimmed, lower-cased, blanks removed, ranked by count desc then tag asc with `row_number()`, top 5; the array order is made deterministic with `sort_array` on the rank.
- Before writing, rows are checked against the same rules as the `$jsonSchema` validator; violations are reported and skipped instead of aborting the job.

### Memory
No dataset is collected to the driver. Only small verification results (aggregation summaries, `show()` samples) are collected. Raw files are read in parallel splits from S3A; ratings (32M rows, 836 MiB) are processed as distributed aggregations.

## 6. How to Run

```bash
docker compose up -d mongo mongo-init minio minio-init
# raw files must already be in MinIO under movierec/raw/
make spark-it          # MongoConnectionTest + MinioReadTest
make import-movies     # movies_metadata
make batch             # BronzeToSilver + SilverToGold + Analytics
cd spark && sbt test   # unit tests (no services needed)
```

Single job: `cd spark && ./run-spark-job.sh movierec.batch.Analytics`

## 7. Integration Test Results

Environment: local `spark-submit` (`local[*]`, 8 cores, 4 GB driver), MongoDB and MinIO from docker-compose, December 9, 2026. All values below were taken from actual job logs.

### 7.1 MongoDB connection (`MongoConnectionTest`) — 6/6 PASS

| Check | Result | Evidence |
|---|---|---|
| Ping | PASS | `ok=1.0` |
| DataFrame write (upsert insert) | PASS | 1 document with test movieId |
| DataFrame read + BSON types | PASS | movieId int, title string, genres array, year int, tmdbId null, overview string, release_date date, vote_average double, poster_path string, backdrop_path null, cast array; release_date `1995-11-22T00:00:00Z` |
| Upsert idempotency | PASS | same key written twice → count 1, `_id` preserved, title updated |
| Unique index | PASS | plain insert of existing movieId rejected with E11000 (uq_movie_id) |
| Validator rejection | PASS | vote_average 11.0 rejected, code 121 "Document failed validation"; stored document unchanged |
| Cleanup | PASS | 0 test documents remaining |

### 7.2 MinIO reads (`MinioReadTest`)

| File | Rows | Malformed | Schema | Read + count |
|---|---:|---:|---|---:|
| movies_enriched.jsonl | 87,585 | 0 | movieId int, title string, genres array<string>, year int, tmdbId int, overview string, release_date string, vote_average double, poster_path string, backdrop_path string, cast array<string> | 3.7 s |
| links.csv | 87,585 | 0 | movieId int, imdbId string, tmdbId int | 0.7 s |
| tags.csv | 2,000,072 | 0 | userId int, movieId int, tag string, timestamp bigint | 2.2 s |
| ratings.csv | 32,000,204 | 0 | userId int, movieId int, rating double, timestamp bigint | 17.3 s |

Ratings: min 0.5, max 5.0, 0 out of range, 200,948 users, 84,432 movies. imdbId kept as string (46,596 values with a leading zero). 0 null/blank tags.

### 7.3 Movie metadata import (`MovieMetadataImport`)

| Metric | Value |
|---|---:|
| Source rows | 87,585 |
| Malformed rows | 0 |
| Rejected by contract rules | 0 |
| Duplicate movieIds dropped | 0 |
| Documents upserted | 87,585 |
| Documents in MongoDB after import | 87,585 (87,585 distinct movieId, max 1 per movieId) |
| Source movieIds missing in MongoDB | 0 |
| Upsert time | 7.5 s |
| Job time | 25 s |

Normalization counts: 1 empty title, 7,080 empty genres, 4,391 empty cast (1,356 null + 3,035 empty), 617 null year, 124 null tmdbId, 1,583 null overview, 1,389 null release_date (1,356 null + 33 blank), 1,356 null vote_average, 2,285 null poster_path, 10,450 null backdrop_path.

BSON types in MongoDB (`$type`, whole collection): movieId int 87,585; title string 87,585; genres array 87,585; cast array 87,585; year int 86,968 / null 617; tmdbId int 87,461 / null 124; overview string 86,002 / null 1,583; release_date date 86,196 / null 1,389; vote_average double 86,229 / null 1,356; poster_path string 85,300 / null 2,285; backdrop_path string 77,135 / null 10,450.

### 7.4 Batch analytics

| Job | Output | Rows | Time |
|---|---|---:|---:|
| BronzeToSilver | silver/movies, ratings, tags, links | 87,585 / 32,000,204 / 2,000,072 / 87,585 (0 dropped) | 58 s |
| SilverToGold | gold/genre_analytics, year_analytics, movie_tags | 19 / 142 / 51,323 | 30 s |
| Analytics | MongoDB upserts | 19 / 142 / 51,323 (0 rejected) | 20 s |

BSON types: genre/year analytics `movieCount` long, `ratingCount` long, `averageRating` double, `updatedAt` date, `year` int; movie_tags `movieId` int, `tags[].count` long, max 5 tags per movie. The year totals cover 86,968 movies (exactly the movies with a known year) and 31,965,038 ratings.

Independent cross-check (awk/Python on the same MovieLens 32M files, outside Spark):

| Value | Spark → MongoDB | Independent |
|---|---|---|
| Drama | 34,175 movies, 13,973,271 ratings, avg 3.6824540581800784 | identical |
| 1995 | 861 movies, 1,725,318 ratings, avg 3.4727682085273557 | identical |
| movieId 1 tags | pixar 131, animation 78, disney 57, funny 50, tom hanks 48 | identical |

### 7.5 Idempotency (full pipeline re-run)

All six jobs were re-run end to end against the populated database. Snapshot before vs after: identical document counts (movies_metadata 87,585, genre_analytics 19, year_analytics 142, movie_tags 51,323), identical `_id` of sampled documents (movieId 1, genre Drama, year 1995, movie_tags movieId 1), 24 indexes, all validators still `strict/error`.

### 7.6 Unit tests (`sbt test`) — 10/10 PASS
Normalization (schema/types, UTC dates, null/blank handling, relative image paths, rejection rules) and analytics (rating range, distinct movie counts, exact averages, null average without ratings, top-5 tag ordering with tie-break).

### 7.7 Errors observed
- Expected errors only: the validator (code 121) and unique index (E11000) rejections triggered on purpose by `MongoConnectionTest`.
- Connector warning `Converting duplicated key operationtype into CaseInsensitiveStringMap` (harmless; option names are case-insensitive).
- Issues found and fixed during development: (1) aggregation pipelines run once per connector partition, so whole-collection `$group` checks now use `SinglePartitionPartitioner`; (2) the smoke test built its date with the JVM time zone — the pipeline itself always used UTC.

## 8. Remaining Limitations
- Spark jobs were run with local `spark-submit` on the host. Running them inside the Compose network (`SPARK_RUN_TARGET=docker`) is supported by configuration but was not executed; `spark/Dockerfile` is still a placeholder and no Spark service was added.
- Upserts do not delete stale documents: a genre/year/movie that disappears from a future dataset keeps its old analytics document.
- MongoDB validator rules are mirrored in Spark for reporting; if the validators change, `MovieMetadataTransformations.isValidMovie` and `Analytics.isValidForCollection` must be updated.
- The empty title of movieId 210479 is kept as `""`; a decision on a replacement title is still open.
- `--packages` downloads the connector and the ~600 MB AWS SDK bundle on the first run; offline environments need a pre-populated Ivy cache.
- Streaming (windowed_stats, trending_alerts), LSH (movie_similarities) and benchmark_results are out of scope.
- Silver/gold Parquet are fully rewritten on each run (no partitioning or incremental processing).
