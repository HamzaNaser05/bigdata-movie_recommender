# MongoDB Design and Implementation

**Project:** Real-Time Movie Ratings and LSH Recommender  
**Developer:** Osaid  
**Date:** December 8, 2026

## 1. Overview

MongoDB serves as the storage layer for processed analytics, movie metadata, recommendations, trending statistics, alerts, and benchmark results.

Raw datasets remain in MinIO. Spark processes the data using Scala and writes application-ready results to MongoDB.

## 2. Configuration

| Configuration | Value |
|---|---|
| MongoDB Version | 7.0.48 |
| Docker Image | mongo:7.0 |
| Database | movierec |
| Replica Set | rs0 |
| Deployment | Single-node Replica Set |
| Internal Host | mongo:27017 |
| External Host | localhost:27018 |
| Persistent Volume | mongo-data |

Internal connection URI:

`mongodb://mongo:27017/?replicaSet=rs0`

MongoDB Compass connection URI:

`mongodb://localhost:27018/?directConnection=true`

The current configuration is intended for local development and is not a secured production deployment.

## 3. Dataset Profiling

The movies_enriched.jsonl dataset was inspected before defining collection validation rules.

| Metric | Result |
|---|---:|
| Total movie records | 87,585 |
| Invalid JSON records | 0 |
| Duplicate movie IDs | 0 |
| Missing expected top-level fields | 0 |
| Empty titles | 1 |
| Null release years | 617 |
| Null TMDB IDs | 124 |
| Null poster paths | 2,285 |
| Null backdrop paths | 10,450 |
| Null cast arrays | 1,356 |
| Empty cast arrays | 3,035 |
| Empty genre arrays | 7,080 |

Missing optional metadata must not cause valid movies to be discarded.

Spark must normalize nullable arrays and convert release dates before writing movie metadata.

## 4. Collections

| Collection | Purpose | Total Indexes |
|---|---|---:|
| movies_metadata | Enriched movie information | 6 |
| windowed_stats | Real-time window statistics | 3 |
| trending_alerts | Trending movie alerts | 3 |
| movie_similarities | MinHash LSH recommendations | 3 |
| benchmark_results | Algorithm evaluation results | 3 |
| genre_analytics | Genre-based analytics | 2 |
| year_analytics | Release-year analytics | 2 |
| movie_tags | Top five tags per movie | 2 |
| **Total** | | **24** |

The detailed document schemas are defined in docs/data-contracts.md.

## 5. Indexing Strategy

The database contains:

- 8 automatically created _id indexes.
- 16 custom indexes.
- 24 indexes in total.

Custom indexes include unique, compound, text, and array-field indexes.

### movies_metadata

- movieId: Unique.
- title: Text.
- genres: Array-field index.
- year: Single-field.
- cast: Array-field index.

### windowed_stats

- movieId + windowStart + windowEnd: Compound unique.
- windowEnd + ratingCount: Compound descending.

### trending_alerts

- movieId + windowStart + windowEnd: Compound unique.
- createdAt: Descending.

### movie_similarities

- movieId + similarMovieId: Compound unique.
- movieId + rank: Compound.

### benchmark_results

- runId: Unique.
- algorithm + createdAt: Compound.

### genre_analytics

- genre: Unique.

### year_analytics

- year: Unique.

### movie_tags

- movieId: Unique.

## 6. Schema Validation

MongoDB schema validation uses:

- $jsonSchema.
- Required fields.
- BSON type restrictions.
- Numeric range restrictions.
- Array validation.
- Cross-field validation where applicable.
- Strict validation level.
- Error validation action.

The database rejects documents that violate the configured validation rules.

## 7. Initialization

Initialization script:

`infra/mongo/init_mongo_indexes.js`

The script creates missing collections, updates existing validators using collMod, and creates the required indexes.

### Start MongoDB

```bash
docker compose up -d mongo mongo-init
```

### Copy initialization script

```bash
MSYS_NO_PATHCONV=1 docker compose cp infra/mongo/init_mongo_indexes.js mongo:/tmp/init_mongo_indexes.js
```

### Execute initialization script

```bash
MSYS_NO_PATHCONV=1 docker compose exec mongo mongosh --quiet --file /tmp/init_mongo_indexes.js
```

The initialization script was successfully rerun without losing test documents or creating duplicate indexes.

## 8. Test Results

| Test | Result | Evidence |
|---|---|---|
| MongoDB connection | PASS | Ping returned ok: 1 |
| Replica Set | PASS | rs0 primary available |
| Change Streams | PASS | Database changes observed during infrastructure testing |
| Collection creation | PASS | Eight collections created |
| Index creation | PASS | 24 indexes confirmed |
| Valid document insertion | PASS | Test movie inserted |
| Invalid document rejection | PASS | Document failed validation |
| Duplicate prevention | PASS | E11000 duplicate key error |
| Indexed query | PASS | IXSCAN using uq_movie_id |
| Non-indexed query | PASS | COLLSCAN using natural hint |
| Upsert insertion | PASS | upsertedCount: 1 |
| Upsert update | PASS | matchedCount: 1, modifiedCount: 1 |
| Initialization rerun | PASS | Collections and indexes preserved |
| Test data preservation | PASS | Both test documents survived initialization rerun |
| Test data cleanup | PASS | Both test documents removed successfully |

## 9. Index Execution Test

Query:

```javascript
db.movies_metadata.find({ movieId: 1 })
    .explain("executionStats")
```

Comparison:

| Metric | Without Index | With Index |
|---|---|---|
| Execution stage | COLLSCAN | FETCH + IXSCAN |
| Index used | None | uq_movie_id |
| Documents examined | 1 | 1 |
| Keys examined | 0 | 1 |
| Documents returned | 1 | 1 |
| Execution time | 0 ms | 0 ms |

Only one test document existed during this experiment. Therefore, the test confirms index usage but does not demonstrate a measurable performance improvement.

A full-scale comparison should be performed after importing all movie records.

## 10. Upsert Test

The compound business key used for windowed statistics is:

`movieId + windowStart + windowEnd`

| Field | Initial Value | Updated Value |
|---|---:|---:|
| ratingCount | 50 | 100 |
| averageRating | 4.1 | 4.3 |
| approxDistinctUsers | 45 | 92 |
| Number of documents | 1 | 1 |

The MongoDB document retained the same _id after the update, confirming that the existing result was updated instead of duplicated.

These are manually generated test values, not actual Spark analytics.

## 11. Current Status

- Database design completed.
- Eight collections created.
- Schema validation configured.
- 24 indexes created.
- Basic database operations tested.
- Upsert behavior verified.
- Initialization rerun verified.
- Temporary test documents removed.

## 12. Remaining Integration Work

- Verify Spark MongoDB Connector compatibility.
- Import normalized movie metadata using Scala and Spark.
- Verify Spark-generated BSON types.
- Test batch and streaming writes.
- Verify all collection-specific validation rules.
- Test idempotent streaming writes.
- Evaluate index performance using the full dataset.
- Integrate MongoDB with the Backend.
- Perform end-to-end system testing.

MongoDB database design and basic independent testing are complete. Full application integration remains pending.

## 13. Automatic Docker Initialization

The MongoDB initialization script is now mounted into the existing mongo-init service as a read-only file.

The service performs the following operations:

1. Connects to MongoDB.
2. Initializes the Replica Set if necessary.
3. Waits until MongoDB becomes a writable primary.
4. Executes the collection, schema validation and index initialization script.
5. Exits successfully.

### Usage

```bash
docker compose up -d mongo mongo-init
```

To rerun initialization explicitly:

```bash
docker compose up -d --force-recreate mongo-init
```

To verify initialization:

```bash
docker compose logs mongo-init
docker compose ps -a mongo mongo-init
```

### Verified Results

- Docker Compose configuration: PASS.
- MongoDB container health: Healthy.
- Automatic script execution: PASS.
- Collections: 8.
- Custom indexes: 16.
- Automatic indexes: 8.
- Total indexes: 24.
- Initialization exit code: 0.
- Existing collections and indexes preserved.

Manual script copying is no longer required during normal initialization.

Automatic initialization was successfully tested against the existing MongoDB volume. A clean-environment test remains recommended.