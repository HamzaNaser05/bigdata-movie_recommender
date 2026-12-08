# Data Contracts — Movie Recommender

**Version:** 1.0 — Proposed  
**Database:** movierec  
**Database Design:** Osaid  
**Spark Integration:** Hamza

## 1. Data Sources

| File | Fields |
|---|---|
| ratings.csv | userId, movieId, rating, timestamp |
| movies_enriched.jsonl | movieId, title, genres, year, tmdbId, overview, release_date, vote_average, poster_path, backdrop_path, cast |
| tags.csv | userId, movieId, tag, timestamp |
| links.csv | movieId, imdbId, tmdbId |

Raw datasets remain in MinIO under `s3a://movierec/raw/`.

IMDb identifiers must remain strings to preserve leading zeros.

## 2. Kafka Events

**Topic:** movie-ratings

**Format:** JSON

Each Kafka message represents one movie rating.

```json
{
  "userId": 1,
  "movieId": 17,
  "rating": 4.0,
  "timestamp": 1796742000
}
```

| Field | Type |
|---|---|
| userId | Integer |
| movieId | Integer |
| rating | Double |
| timestamp | Long |

### Rules

- All fields are required.
- MovieLens ratings range from 0.5 to 5.0 in increments of 0.5.
- NiFi preserves original rating values.
- Timestamps use Unix seconds.
- Historical timestamps are rebased for live replay.
- Kafka messages contain one rating event, not movie metadata.

## 3. MongoDB Collections

MongoDB stores processed results and application-ready metadata.

Every collection has an automatically managed `_id` field.

Unless explicitly marked nullable or optional, fields in the following schemas are required under this proposed contract.

### 3.1 movies_metadata

**Purpose:** Store enriched movie information.

**Source:** movies_enriched.jsonl.

| Field | BSON Type |
|---|---|
| movieId | Int32 |
| title | String |
| genres | Array of Strings |
| year | Int32 / Null |
| tmdbId | Int32 / Null |
| overview | String / Null |
| release_date | Date / Null |
| vote_average | Double / Null |
| poster_path | String / Null |
| backdrop_path | String / Null |
| cast | Array of Strings |

Example:

```json
{
  "movieId": 1,
  "title": "Toy Story",
  "genres": [
    "Adventure",
    "Animation",
    "Children",
    "Comedy",
    "Fantasy"
  ],
  "year": 1995,
  "tmdbId": 862,
  "overview": "Movie description",
  "release_date": {
    "$date": "1995-11-22T00:00:00Z"
  },
  "vote_average": 7.99,
  "poster_path": "/uXDfjJbdP4ijW5hWSBrPrlKpxab.jpg",
  "backdrop_path": "/8AqWECiUHnz1Crj69uB9vhiK9Le.jpg",
  "cast": [
    "Tom Hanks",
    "Tim Allen",
    "Don Rickles",
    "Jim Varney",
    "Wallace Shawn",
    "John Ratzenberger",
    "Annie Potts",
    "John Morris",
    "Erik von Detten",
    "Laurie Metcalf"
  ]
}
```

**Unique business key:** movieId.

**Write strategy:** Upsert by movieId.

**Indexes:**

- movieId: Unique.
- title: Text.
- genres: Multikey.
- year: Single-field.
- cast: Optional multikey, if actor search is implemented.

**Validation rules:**

- movieId must be positive.
- vote_average ranges from 0 to 10.
- Missing TMDB metadata may be null.
- Missing cast values are normalized to an empty array.
- Convert release_date to BSON Date.
- Image paths remain relative TMDB paths.
- Movie metadata is referenced through movieId rather than duplicated in all result documents.

**Dataset Profiling and Missing Value Handling:**

- Total movie records: 87,585.
- Invalid JSON records: 0.
- Duplicate movie IDs: 0.
- All expected top-level fields are present.
- Empty genres arrays are allowed.
- Null cast values must be normalized to empty arrays.
- Empty overview values must be normalized to null.
- Empty release_date values must be normalized to null.
- Valid release_date strings must be converted to BSON Date.
- Missing year, tmdbId, vote_average, poster_path and backdrop_path values may remain null.
- One movie has an empty title and requires inspection before normalization.
- Movies must not be discarded solely because optional metadata is unavailable.
- Spark is responsible for normalizing metadata before writing it to MongoDB.
- The configured MongoDB database name is movierec.

### 3.2 windowed_stats

**Purpose:** Store real-time window-based movie statistics.

**Source:** Spark Structured Streaming.

| Field | BSON Type |
|---|---|
| movieId | Int32 |
| windowStart | Date |
| windowEnd | Date |
| ratingCount | Int64 |
| averageRating | Double |
| approxDistinctUsers | Int64 |
| updatedAt | Date |

Example:

```json
{
  "movieId": 1,
  "windowStart": {
    "$date": "2026-12-08T15:00:00Z"
  },
  "windowEnd": {
    "$date": "2026-12-08T15:15:00Z"
  },
  "ratingCount": 150,
  "averageRating": 4.3,
  "approxDistinctUsers": 142,
  "updatedAt": {
    "$date": "2026-12-08T15:15:05Z"
  }
}
```

**Streaming configuration:**

- Window duration: 15 minutes.
- Slide duration: 5 minutes.
- Watermark: 10 minutes.
- Processing-time trigger: 5 seconds initially.
- Output mode: Update.
- Sink strategy: foreachBatch.
- MongoDB write strategy: Idempotent upsert.
- Checkpointing: Enabled with persistent storage.

Window, slide, watermark and trigger settings should be configurable for testing and demonstrations.

**Unique business key:**

movieId + windowStart + windowEnd.

**Indexes:**

- movieId + windowStart + windowEnd: Compound unique.
- windowEnd + ratingCount descending: Compound.

**Validation rules:**

- ratingCount must be positive.
- averageRating ranges from 0.5 to 5.0.
- approxDistinctUsers must be non-negative.
- windowEnd must be later than windowStart.
- Approximate distinct counts are estimates and may differ from exact counts.

### 3.3 trending_alerts

**Purpose:** Store alerts for trending movies.

**Source:** Spark Structured Streaming.

| Field | BSON Type |
|---|---|
| movieId | Int32 |
| windowStart | Date |
| windowEnd | Date |
| ratingCount | Int64 |
| averageRating | Double |
| createdAt | Date |

Example:

```json
{
  "movieId": 1,
  "windowStart": {
    "$date": "2026-12-08T15:00:00Z"
  },
  "windowEnd": {
    "$date": "2026-12-08T15:15:00Z"
  },
  "ratingCount": 150,
  "averageRating": 4.3,
  "createdAt": {
    "$date": "2026-12-08T15:15:05Z"
  }
}
```

**Alert conditions:**

- ratingCount > 50.
- averageRating >= 4.0.

**Unique business key:**

movieId + windowStart + windowEnd.

**Write strategy:** Upsert qualified alerts while preserving createdAt. Each document represents an alert triggered for a movie within a window, not necessarily the movie's current trending status.

**Indexes:**

- movieId + windowStart + windowEnd: Compound unique.
- createdAt descending.

### 3.4 movie_similarities

**Purpose:** Store similar movie recommendations.

**Source:** Spark ML MinHash LSH.

| Field | BSON Type |
|---|---|
| movieId | Int32 |
| similarMovieId | Int32 |
| similarityScore | Double |
| rank | Int32 |
| generatedAt | Date |

Example:

```json
{
  "movieId": 1,
  "similarMovieId": 2,
  "similarityScore": 0.82,
  "rank": 1,
  "generatedAt": {
    "$date": "2026-12-08T15:00:00Z"
  }
}
```

**Rules:**

- Positive user preference: rating >= 4.0.
- similarityScore ranges from 0 to 1.
- movieId must not equal similarMovieId.
- rank ranges from 1 to 5.
- Store a maximum of five recommendations per movie.
- Remove stale recommendations safely when refreshing the recommendation set.

**Unique business key:**

movieId + similarMovieId.

**Indexes:**

- movieId + similarMovieId: Compound unique.
- movieId + rank: Compound.

### 3.5 benchmark_results

**Purpose:** Store exact versus approximate algorithm evaluation results.

| Field | BSON Type |
|---|---|
| runId | String |
| algorithm | String |
| datasetSize | Int64 |
| parameters | Object |
| metrics | Object |
| createdAt | Date |

HyperLogLog++ example:

```json
{
  "runId": "hll-test-001",
  "algorithm": "HyperLogLog++",
  "datasetSize": 10000,
  "parameters": {
    "rsd": 0.05
  },
  "metrics": {
    "exactCount": 8000,
    "approximateCount": 7950,
    "absoluteError": 50,
    "relativeError": 0.00625,
    "exactRuntimeMs": 1200,
    "approximateRuntimeMs": 400
  },
  "createdAt": {
    "$date": "2026-12-08T15:00:00Z"
  }
}
```

MinHash LSH example:

```json
{
  "runId": "lsh-test-001",
  "algorithm": "MinHashLSH",
  "datasetSize": 10000,
  "parameters": {
    "numHashTables": 5
  },
  "metrics": {
    "precision": 0.85,
    "recall": 0.80,
    "exactRuntimeMs": 5000,
    "approximateRuntimeMs": 900
  },
  "createdAt": {
    "$date": "2026-12-08T15:00:00Z"
  }
}
```

**Experiment parameters:**

- HyperLogLog++ RSD: 0.01 and 0.05.
- MinHash LSH numHashTables: 3, 5 and 10.
- Memory usage is optional and included only when reliably measured.
- Relative error is null when the exact result is zero.
- All example metrics are illustrative, not measured results.

**Unique business key:** runId.

**Indexes:**

- runId: Unique.
- algorithm + createdAt descending: Compound.

### 3.6 genre_analytics

**Purpose:** Store aggregated statistics by movie genre.

**Source:** Spark SQL.

| Field | BSON Type |
|---|---|
| genre | String |
| movieCount | Int64 |
| ratingCount | Int64 |
| averageRating | Double / Null |
| updatedAt | Date |

Example:

```json
{
  "genre": "Comedy",
  "movieCount": 2500,
  "ratingCount": 150000,
  "averageRating": 3.8,
  "updatedAt": {
    "$date": "2026-12-08T15:00:00Z"
  }
}
```

**Rules:**

- Count distinct movies within each genre.
- Average rating is calculated from individual MovieLens ratings.
- Movies may belong to multiple genres.
- Genre totals are not necessarily additive.
- averageRating is null when there are no ratings.

**Unique business key:** genre.

**Write strategy:** Upsert by genre.

**Index:** genre — Unique.

### 3.7 year_analytics

**Purpose:** Store aggregated statistics by movie release year.

**Source:** Spark SQL.

| Field | BSON Type |
|---|---|
| year | Int32 |
| movieCount | Int64 |
| ratingCount | Int64 |
| averageRating | Double / Null |
| updatedAt | Date |

Example:

```json
{
  "year": 1995,
  "movieCount": 300,
  "ratingCount": 50000,
  "averageRating": 3.9,
  "updatedAt": {
    "$date": "2026-12-08T15:00:00Z"
  }
}
```

**Rules:**

- Movies without a known release year are excluded.
- Count distinct movies per year.
- Average rating is calculated from individual MovieLens ratings.
- averageRating is null when there are no ratings.

**Unique business key:** year.

**Write strategy:** Upsert by year.

**Index:** year — Unique.

### 3.8 movie_tags

**Purpose:** Store the five most frequently used tags for each movie.

**Source:** Spark SQL processing of tags.csv.

| Field | BSON Type |
|---|---|
| movieId | Int32 |
| tags | Array of Objects |
| tags[].tag | String |
| tags[].count | Int64 |
| updatedAt | Date |

Example:

```json
{
  "movieId": 1,
  "tags": [
    {"tag": "animation", "count": 120},
    {"tag": "funny", "count": 85},
    {"tag": "family", "count": 60},
    {"tag": "disney", "count": 45},
    {"tag": "classic", "count": 30}
  ],
  "updatedAt": {
    "$date": "2026-12-08T15:00:00Z"
  }
}
```

**Processing rules:**

- Trim whitespace.
- Convert tags to lowercase.
- Exclude empty and null tags.
- Count tag occurrences per movie.
- Sort by frequency descending.
- Use alphabetical tag ordering as a tie-breaker.
- Keep a maximum of five tags.

**Unique business key:** movieId.

**Write strategy:** Upsert by movieId.

**Index:** movieId — Unique.

## 4. Common Data Rules

- All movie identifiers use BSON Int32.
- Counts use BSON Int64.
- Ratings and similarity scores use BSON Double.
- All MongoDB timestamps use BSON Date in UTC.
- Kafka timestamps use Unix seconds.
- Related movie documents use movieId as the logical reference.
- Missing metadata must be handled safely.
- Numeric BSON types must match Spark Connector output.
- All analytics examples are illustrative.
- Extended JSON date examples represent BSON Date values.

## 5. Rating Scale

- MovieLens: 0.5–5.0.
- TMDB vote_average: 0–10.
- NiFi preserves original ratings.
- Kafka preserves original ratings.
- Spark performs calculations on the original MovieLens scale.
- MongoDB stores MovieLens averages on the original scale.
- The application may multiply MovieLens averages by 2 for display on a 0–10 scale.
- Display normalization must not affect analytics, alert thresholds or recommendation thresholds.
- MovieLens and TMDB ratings remain separate metrics.

## 6. Write Strategy

- Spark writes processed results to MongoDB.
- Use stable business keys for upserts.
- Avoid destructive collection overwrite operations.
- Reprocessing a micro-batch must not create duplicate documents.
- Streaming jobs use persistent checkpoints.
- foreachBatch retries must be handled through idempotent writes.
- Unique indexes enforce document uniqueness.
- Raw datasets remain in MinIO.
- Redis is used by the Backend only.

## 7. Proposed API Endpoints

| Endpoint | Collections |
|---|---|
| GET /api/movies | movies_metadata |
| GET /api/movies/:id | movies_metadata, movie_tags |
| GET /api/movies/:id/similar | movie_similarities, movies_metadata |
| GET /api/trending | windowed_stats, movies_metadata |
| GET /api/alerts | trending_alerts, movies_metadata |
| GET /api/analytics/genres | genre_analytics |
| GET /api/analytics/years | year_analytics |
| GET /api/benchmarks | benchmark_results |

- Movie details expose poster_path, backdrop_path and cast.
- Trending movies return the top ten movies for the selected window.
- API timestamps use ISO 8601 UTC strings.
- MongoDB Change Streams support real-time notifications.
- Redis provides Backend cache-aside functionality.
- Final response envelopes and pagination must be coordinated with the Frontend.

These endpoints are proposed, not verified implementations.

## 8. Ownership

### Osaid — MongoDB Design

- Collection design.
- Schema validation.
- Indexes.
- Database initialization.
- Database testing.
- Database documentation.

### Hamza — Spark Integration

- MongoDB Spark Connector.
- DataFrame schemas.
- BSON type compatibility.
- Batch writing.
- Streaming writing.
- Idempotent upserts.
- Checkpointing.
- Integration testing.

### Shared Responsibilities

- Approve the Data Contract.
- Verify actual dataset field types and missing values.
- Verify the configured database name.
- Test Spark-generated documents against MongoDB validation.
- Verify indexes against application query patterns.
- Test duplicate prevention.
- Test Change Streams.
- Update this document whenever the agreed contract changes.