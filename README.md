# Movie Recommender: Real-Time Movie Analytics and Recommendations

A big data pipeline built on the **MovieLens 32M** dataset (about 32 million ratings and 87,585 movies). It combines:

- **Batch processing:** cleans the full dataset into a data lake, computes analytics, and builds "similar movies" recommendations with MinHash LSH.
- **Stream processing:** replays real ratings as a live stream and computes windowed statistics, unique-user counts (HyperLogLog++) and trending movies in real time.
- **Web application:** a viewer interface and an admin dashboard that update live.

> Course project for **Big Data Engineering**, Fall 2026-2027, taught by Dr. Hamed Abdulhaq.
> Team: Hamza Nasser, Yahya Hattab, Osaid Motawi, Saleh Owais.

---

## Contents

1. [Architecture](#1-architecture)
2. [Prerequisites](#2-prerequisites)
3. [Step 1: Configure the environment](#3-step-1-configure-the-environment)
4. [Step 2: Get the data](#4-step-2-get-the-data)
5. [Step 3: Start the infrastructure](#5-step-3-start-the-infrastructure)
6. [Step 4: Upload the raw data to MinIO](#6-step-4-upload-the-raw-data-to-minio)
7. [Step 5: Run the batch jobs](#7-step-5-run-the-batch-jobs)
8. [Step 6: Start the web application](#8-step-6-start-the-web-application)
9. [Step 7: Run the live stream](#9-step-7-run-the-live-stream)
10. [Step 8: Open the dashboard](#10-step-8-open-the-dashboard)
11. [Restarting a replay](#11-restarting-a-replay)
12. [Tests and benchmarks](#12-tests-and-benchmarks)
13. [Service URLs and ports](#13-service-urls-and-ports)
14. [Make commands](#14-make-commands)
15. [Project structure](#15-project-structure)
16. [Troubleshooting](#16-troubleshooting)
17. [Documentation](#17-documentation)

---

## 1. Architecture

![architecture](docs/Architecture.png)

```
                       ┌──────────────────────── Batch ────────────────────────┐
 MovieLens CSV ─┐      │                                                        │
 TMDB metadata ─┴─► MinIO raw/ ─► Spark ─► silver/ ─► Spark ─► gold/ ─► MongoDB │
                       │                      └──► MinHash LSH ──────────► MongoDB
                       └────────────────────────────────────────────────────────┘

                       ┌──────────────────────── Stream ───────────────────────┐
 replay file ─► NiFi ─► Kafka (movie-ratings) ─► Spark Structured Streaming ─► MongoDB
                       │   15-min sliding windows · HyperLogLog++ · trending   │
                       └────────────────────────────────────────────────────────┘

 MongoDB ─► Express backend (REST + WebSocket, Redis cache) ─► React dashboard
```

| Layer | Technology | What it does here |
|---|---|---|
| Ingestion | Apache NiFi 2.13 | Replays historical ratings to Kafka at a controlled speed |
| Messaging | Apache Kafka 4.1 (KRaft) | Topic `movie-ratings` with 3 partitions |
| Processing | Apache Spark 4.2 (Scala 2.13) | Batch jobs, Structured Streaming, MinHash LSH |
| Data lake | MinIO (S3A) | `raw/`, `silver/`, `gold/` layers (medallion architecture) |
| Serving DB | MongoDB 7.0 (replica set) | Analytics, recommendations, windowed stats, trending alerts |
| Cache | Redis 7.4 | Cache-aside for frequent API requests |
| Backend | Node.js 22 / Express 5 | REST API, WebSocket (MongoDB Change Streams), Kafka monitor |
| Frontend | React 19 + Vite | Viewer pages and admin dashboard |

---

## 2. Prerequisites

| Tool | Version | Needed for |
|---|---|---|
| Docker + Docker Compose | recent | All services (Kafka, MongoDB, MinIO, Redis, NiFi, backend, frontend) |
| Java | 17 or 21 | Spark and sbt |
| sbt | 1.10.x | Building the Spark jobs |
| Apache Spark | 4.2.0 (`spark-submit` on your `PATH`) | Running the Spark jobs on your machine |
| Python | 3.10+ with `pandas`, `numpy`, `requests` | Data preparation scripts |
| GNU Make + Bash | any | The `make` commands (on Windows, use Git Bash) |
| Node.js | 22 (optional) | Only to run the backend or frontend outside Docker |

You also need a free **TMDB API key** (https://www.themoviedb.org/settings/api) for posters, overviews and cast.

> **Memory:** the full stack (with NiFi and Spark) works best with **16 GB RAM**. Spark uses 4 GB for the driver by default.

---

## 3. Step 1: Configure the environment

```bash
git clone https://github.com/HamzaNaser05/bigdata-movie_recommender.git
cd bigdata-movie_recommender
cp .env.example .env
```

Open `.env` and set at least:

| Variable | Value |
|---|---|
| `TMDB_API_KEY` | Your TMDB API key |
| `MINIO_ROOT_PASSWORD` | Any password (at least 8 characters) |
| `NIFI_PASSWORD` | NiFi login password (at least 12 characters) |
| `NIFI_SENSITIVE_PROPS_KEY` | Any string (at least 12 characters) |

The other defaults work as they are. Spark runs on your machine and reaches the containers through their published ports. `spark/run-spark-job.sh` switches the addresses to `localhost` automatically.

Install the Python packages:

```bash
python -m venv .venv
source .venv/bin/activate        # Windows (Git Bash): source .venv/Scripts/activate
pip install pandas numpy requests
```

---

## 4. Step 2: Get the data

All data lives in `data/`, which git ignores. At the end of this step you will have:

```
data/
├── raw/          ratings.csv, movies.csv, tags.csv, links.csv   (MovieLens)
├── tmdb/         movies_tmdb.jsonl                              (TMDB metadata)
├── processed/    movies_enriched.jsonl                          (MovieLens + TMDB)
└── replay/       ratings_replay.csv                             (input for NiFi)
```

### 2.1 Download MovieLens 32M

Download `ml-32m.zip` from https://grouplens.org/datasets/movielens/32m/ and extract **`ratings.csv`, `movies.csv`, `tags.csv` and `links.csv`** into `data/raw/`.

### 2.2 Fetch movie details from TMDB

```bash
python scripts/fetch_tmdb.py
```

This downloads the overview, release date, rating, poster, backdrop and cast for every movie in `links.csv` into `data/tmdb/movies_tmdb.jsonl`. It takes a while. You can stop it (Ctrl+C) and run it again: movies that are already saved are skipped.

### 2.3 Merge MovieLens with TMDB

```bash
python scripts/merge_movies.py
```

Output: `data/processed/movies_enriched.jsonl`, with one enriched movie per line.

### 2.4 Build the replay file for the stream

```bash
python scripts/prepare_replay.py
```

This takes the **2,000,000 most recent ratings**, sorts them by time, and writes `data/replay/ratings_replay.csv`. At the end it prints two values. **Write them down**, because NiFi needs them in Step 7:

```
first_ts = 1631284865
speedup  = 16470
```

Options: `--rows` (how many ratings, default 2,000,000) and `--rate` (NiFi send rate, default 500 ratings/second).

---

## 5. Step 3: Start the infrastructure

```bash
make up
```

This starts **Kafka, MongoDB, MinIO, Redis and NiFi**. One-time init containers also run automatically:

| Init container | What it does |
|---|---|
| `kafka-init` | Creates the `movie-ratings` topic (3 partitions) |
| `mongo-init` | Starts the replica set `rs0` and creates the collections, validators and indexes (`infra/mongo/init_mongo_indexes.js`) |
| `minio-init` | Creates the `movierec` bucket |

Check that everything is up (`*-init` containers should show `Exited (0)`):

```bash
docker compose ps -a
```

> NiFi takes 1–2 minutes to start the first time.

---

## 6. Step 4: Upload the raw data to MinIO

The Spark jobs read their input from the **`raw/`** folder of the `movierec` bucket. Upload these four files:

| Local file | MinIO path |
|---|---|
| `data/raw/ratings.csv` | `movierec/raw/ratings.csv` |
| `data/raw/tags.csv` | `movierec/raw/tags.csv` |
| `data/raw/links.csv` | `movierec/raw/links.csv` |
| `data/processed/movies_enriched.jsonl` | `movierec/raw/movies_enriched.jsonl` |

**Option A: one command** (uses the MinIO client container):

```bash
docker compose run --rm -v "$PWD/data:/data:ro" --entrypoint /bin/sh minio-init -c 'mc alias set local http://minio:9000 "$MINIO_ROOT_USER" "$MINIO_ROOT_PASSWORD" && mc cp /data/raw/ratings.csv /data/raw/tags.csv /data/raw/links.csv /data/processed/movies_enriched.jsonl local/movierec/raw/ && mc ls local/movierec/raw/'
```

**Option B: web console.** Open http://localhost:9001, log in with `MINIO_ROOT_USER` / `MINIO_ROOT_PASSWORD`, open the `movierec` bucket, create a folder `raw`, and upload the four files.

> The files in `raw/` are never changed by the pipeline. Spark only reads them.

---

## 7. Step 5: Run the batch jobs

Each `make` command first builds the Spark jar (`sbt spark/package`) and then runs the job with `spark-submit`.

```bash
make spark-it         # optional: check that Spark can reach MongoDB and MinIO
make import-movies    # movies_enriched.jsonl          → MongoDB movies_metadata
make batch            # raw → silver → gold → MongoDB analytics
make lsh              # MinHash LSH recommendations + benchmark
```

What each job does:

| Command | Job | Input → Output |
|---|---|---|
| `make import-movies` | `MovieMetadataImport` | `raw/movies_enriched.jsonl` → `movies_metadata` |
| `make batch` | `BronzeToSilver` | `raw/*.csv` → `silver/{movies,ratings,tags,links}` (Parquet) |
| | `SilverToGold` | `silver/` → `gold/{genre_analytics,year_analytics,movie_tags}` |
| | `Analytics` | `gold/` → MongoDB `genre_analytics`, `year_analytics`, `movie_tags` |
| `make lsh` | `LshJob` | `silver/ratings` → `gold/movie_similarities` + MongoDB `movie_similarities` (top 5 similar movies per movie) |
| | `Benchmark` | Exact Jaccard vs. LSH with 3, 5 and 10 hash tables → `gold/lsh_benchmark_results` + MongoDB `benchmark_results` |

> Run them **in this order**: `make lsh` needs the Silver ratings that `make batch` creates.
> All MongoDB writes are upserts, so every job can be run again safely.
> On the full dataset, `make lsh` takes about **30 minutes**.

---

## 8. Step 6: Start the web application

```bash
make app-up
```

This builds and starts the **backend** (Express, port 4000) and the **frontend** (React served by Nginx, port 8080). Nginx forwards `/api` and `/ws` to the backend.

Follow the logs with `make app-logs`. Check the backend with:

```bash
curl http://localhost:4000/api/health
```

---

## 9. Step 7: Run the live stream

The stream needs two parts running together: the **Spark streaming job** (consumer) and the **NiFi replay flow** (producer).

### 7.1 Start the Spark streaming job

In a separate terminal:

```bash
make streaming
```

It reads `movie-ratings` from Kafka and, **every 10 seconds**:

- groups ratings per movie in **15-minute windows that slide every 5 minutes** (10-minute watermark for late events),
- computes the rating count, the average rating and the **approximate number of unique users (HyperLogLog++)**,
- writes the results to MongoDB **`windowed_stats`**, and the trending alerts to **`trending_alerts`**.

It keeps running until you press **Ctrl+C**. Its progress is saved in `spark/checkpoints/streaming-job`.

### 7.2 Import and start the NiFi flow

1. Open **https://localhost:8444/nifi** and accept the self-signed certificate warning.
2. Log in with `NIFI_USERNAME` / `NIFI_PASSWORD` from `.env`.
3. Drag a **Process Group** onto the canvas, click the upload icon, and choose **`infra/nifi/ratings-replay.json`**.
4. Open the group's **Parameter Context** and check the values:

   | Parameter | Value |
   |---|---|
   | `replay_dir` | `/data/replay` (the `data/` folder is mounted into NiFi) |
   | `first_ts` | the value printed by `prepare_replay.py` |
   | `speedup` | the value printed by `prepare_replay.py` |
   | `kafka_bootstrap` | `kafka:9092` |
   | `kafka_topic` | `movie-ratings` |

5. Right-click the group → **Enable all controller services**.
6. Right-click the group → **Start**.

**How the replay works:**

```
ListFile → FetchFile → UpdateAttribute → ValidateRecord → UpdateRecord → SplitRecord → ControlRate → PublishKafka
```

- `ValidateRecord` removes invalid rows, so only valid ratings reach Kafka.
- `UpdateRecord` shifts every timestamp so the old ratings look like they are happening **now**:

  ```
  new_timestamp = (timestamp − first_ts) / speedup + replay_start
  ```

  With `speedup = 16470`, one real second covers about **4.5 hours** of original ratings.
- `ControlRate` sends **500 ratings per second**, so the full replay of 2,000,000 ratings takes about **67 minutes**.
- Each rating is published as one JSON message:

  ```json
  {"userId":12042,"movieId":133229,"rating":3.5,"timestamp":1796936947}
  ```

Details: [docs/kafka-ratings-contract.md](docs/kafka-ratings-contract.md).

---

## 10. Step 8: Open the dashboard

Open **http://localhost:8080** and choose a profile:

| Profile | Pages |
|---|---|
| **Viewer** | Home, Browse movies, Search, Movie page with "similar movies" (LSH) |
| **Admin** | Dashboard · **Live** (real-time windowed stats and Top 10 trending) · **Kafka** (live Kafka messages, partitions and offsets) · Analytics (genres, years, tags) · Benchmarks (LSH and HLL++) · Catalog |

While the stream is running, the **Live** page updates by itself. MongoDB Change Streams push the new results through WebSocket to the browser, with automatic reconnection and a polling fallback.

The full flow, from data to dashboard:

```
ratings.csv ─► prepare_replay.py ─► NiFi (restamp + 500/s) ─► Kafka ─► Spark Streaming
           ─► MongoDB windowed_stats / trending_alerts ─► Change Stream ─► WebSocket ─► Live page
```

---

## 11. Restarting a replay

To run the stream again from the beginning:

1. In NiFi, **stop** the process group.
2. Stop `make streaming` (Ctrl+C).
3. Delete and recreate the Kafka topic:
   ```bash
   make reset-topic
   ```
4. In NiFi, **empty all queues** (right-click the group → *Empty all queues*) and **clear the ListFile state** (right-click ListFile → *View state* → *Clear state*).
5. Delete the Spark checkpoint:
   ```bash
   make reset-checkpoint
   ```
6. Start `make streaming` again, then start the NiFi group.

> Skipping step 5 makes Spark look for Kafka offsets that no longer exist.

---

## 12. Tests and benchmarks

```bash
make test       # Spark unit tests (sbt) + backend tests (node --test)
make hll        # HyperLogLog++ vs. exact distinct count on the real Kafka data
```

`make hll` reads the ratings already in Kafka, so run it after (or during) a replay. Its results appear on the admin **Benchmarks** page.

Kafka performance test (producer and consumer throughput, partitions, lag):

```bash
bash infra/kafka/performance_test.sh
```

Results: [docs/kafka-performance.md](docs/kafka-performance.md). The CI pipeline (`.github/workflows/ci.yml`) runs the Spark tests on every push.

---

## 13. Service URLs and ports

| Service | URL / address (from your machine) | Login |
|---|---|---|
| **Dashboard (frontend)** | http://localhost:8080 | – |
| Backend API | http://localhost:4000/api | – |
| NiFi | https://localhost:8444/nifi | `NIFI_USERNAME` / `NIFI_PASSWORD` |
| MinIO console | http://localhost:9001 | `MINIO_ROOT_USER` / `MINIO_ROOT_PASSWORD` |
| MinIO S3 API | http://localhost:9000 | same |
| Kafka | `localhost:9094` (inside Docker: `kafka:9092`) | – |
| MongoDB | `mongodb://localhost:27018/?directConnection=true` | – |
| Redis | `localhost:6379` | – |

All ports except Kafka are bound to `127.0.0.1` only.

---

## 14. Make commands

| Command | Description |
|---|---|
| `make up` | Start Kafka, MongoDB, MinIO, Redis and NiFi |
| `make app-up` | Build and start the backend and frontend |
| `make app-logs` | Follow the backend and frontend logs |
| `make app-down` | Stop the backend and frontend |
| `make stop` | Stop all containers (data is kept) |
| `make down` | Stop and remove all containers (volumes are kept) |
| `make spark-build` | Build the Spark jar |
| `make spark-it` | Check Spark's connection to MongoDB and MinIO |
| `make import-movies` | Import enriched movies into MongoDB |
| `make batch` | Run the batch pipeline: raw → silver → gold → MongoDB |
| `make lsh` | Build recommendations and run the LSH benchmark |
| `make streaming` | Run the Spark streaming job (until Ctrl+C) |
| `make hll` | Run the HyperLogLog++ benchmark on Kafka data |
| `make reset-topic` | Delete and recreate the `movie-ratings` topic |
| `make reset-checkpoint` | Delete the Spark streaming checkpoint |
| `make test` | Run the Spark and backend tests |

To remove **everything**, including all stored data: `docker compose --profile app down -v`.

---

## 15. Project structure

```
bigdata-movie_recommender/
├── docker-compose.yml        all services
├── Makefile                  run commands
├── build.sbt                 Spark build (sbt)
├── .env.example              configuration template
├── data/                     datasets (git-ignored, see Step 2)
├── scripts/
│   ├── fetch_tmdb.py         download TMDB metadata
│   ├── merge_movies.py       MovieLens + TMDB → movies_enriched.jsonl
│   └── prepare_replay.py     build the NiFi replay file
├── infra/
│   ├── nifi/                 NiFi replay flow (ratings-replay.json)
│   ├── kafka/                topic creation, performance test
│   ├── mongo/                collections, validators and indexes
│   └── minio/                bucket creation
├── spark/
│   ├── run-spark-job.sh      spark-submit wrapper
│   └── src/main/scala/movierec/
│       ├── common/           config, Spark session, schemas, MongoDB helpers
│       ├── transform/        data cleaning and analytics transformations
│       ├── batch/            BronzeToSilver, SilverToGold, Analytics, MovieMetadataImport
│       ├── lsh/              MinHash LSH recommendations and benchmark
│       ├── streaming/        Kafka streaming, windows, HyperLogLog++, trending, MongoDB sink
│       └── integration/      connection tests
├── backend/                  Express API, Redis cache, WebSocket, Kafka monitor
├── frontend/                 React 19 + Vite dashboard
└── docs/                     design documents and results
```

---

## 16. Troubleshooting

| Problem | Fix |
|---|---|
| `spark-submit: command not found` | Install Spark 4.2.0 and add its `bin/` folder to your `PATH`. |
| `Job jar not found` | Run `make spark-build` (or any `make` Spark command, which builds it). |
| Spark cannot connect to MongoDB from your machine | Use `mongodb://localhost:27018/?directConnection=true`. This is the default for local runs. |
| Spark fails with `Path does not exist: s3a://movierec/raw/...` | The raw files are not uploaded. Repeat Step 4. |
| `make lsh` fails because `silver/ratings` is missing | Run `make batch` first. |
| Streaming job fails with missing offsets after a topic reset | Run `make reset-checkpoint`, then start again. |
| Live page shows no data | Check that `make streaming` is running and the NiFi group is started. Watch messages on the admin **Kafka** page. |
| NiFi shows "invalid" processors | Enable the controller services (right-click the group → *Enable all controller services*). |
| Windows: Hadoop `NativeIO` errors when writing to MinIO | Before the Spark command, run `export SPARK_SUBMIT_OPTS="-Dspark.hadoop.fs.s3a.fast.upload.buffer=array"`. |
| Windows: `make` commands fail | Run them from **Git Bash**. |

---

## 17. Documentation

| Document | Topic |
|---|---|
| [docs/spark-integration.md](docs/spark-integration.md) | Spark ↔ MinIO ↔ MongoDB integration and batch jobs |
| [docs/kafka-ratings-contract.md](docs/kafka-ratings-contract.md) | Kafka message format and replay settings |
| [docs/kafka-performance.md](docs/kafka-performance.md) | Kafka performance test results |
| [docs/mongodb-design.md](docs/mongodb-design.md) | MongoDB collections, validators and indexes |
| [docs/data-contracts.md](docs/data-contracts.md) | Data contracts between components |
| [docs/lsh-recommendation.md](docs/lsh-recommendation.md) | MinHash LSH recommender and benchmark |
| [docs/api-contract.md](docs/api-contract.md) | Backend REST API |
