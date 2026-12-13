
# API Contract — Movie Recommender Backend

**Version:** 0.2 — REST for both personas (viewer discovery + admin analytics)  
**Owner:** Hamza (backend + frontend)  
**Base URL:** `http://localhost:4000/api`

This is what the frontend can rely on. MongoDB field names (see `data-contracts.md`) are
**not** exposed directly: the API uses camelCase and builds full image URLs, so the database
can change without breaking the frontend.

## 1. Conventions

### Success

```json
{ "data": <object or array>, "meta": { ... } }
```

`meta` is only present when there is something to say (pagination, generation time).

### Error

```json
{ "error": { "code": "NOT_FOUND", "message": "Movie 999999 not found" } }
```

| HTTP | `code` | When |
|---|---|---|
| 400 | `BAD_REQUEST` | Invalid query or path parameter |
| 404 | `NOT_FOUND` | Unknown movie or route |
| 503 | `UNAVAILABLE` | MongoDB is down |
| 500 | `INTERNAL` | Anything else |

### Pagination

List endpoints take `?page=1&limit=20` (`limit` max 100) and return:

```json
"meta": { "page": 1, "limit": 20, "total": 87585, "totalPages": 4380 }
```

### Types

- Timestamps are ISO 8601 UTC strings: `"2026-12-09T21:59:04.475Z"`.
- Counts are plain JSON numbers.
- `averageRating` is on the MovieLens scale (0.5–5.0). `voteAverage` is TMDB (0–10).
  They are different metrics; the frontend may show MovieLens ×2 for display only.
- Image fields are full URLs or `null` (about 2,300 movies have no poster).

### Cache header

Every cached response carries `X-Cache: HIT` or `X-Cache: MISS` (Redis cache-aside).
If Redis is down the API still works and answers `X-Cache: BYPASS`.

## 2. Movie object

Short form (lists, similar movies):

```json
{
  "movieId": 1,
  "title": "Toy Story",
  "year": 1995,
  "genres": ["Adventure", "Animation", "Children", "Comedy", "Fantasy"],
  "voteAverage": 7.99,
  "posterUrl": "https://image.tmdb.org/t/p/w342/uXDfjJbdP4ijW5hWSBrPrlKpxab.jpg",
  "backdropUrl": "https://image.tmdb.org/t/p/w780/8AqWECiUHnz1Crj69uB9vhiK9Le.jpg"
}
```

`backdropUrl` is the landscape image for viewer row cards.
`posterUrl` is the portrait image used in the admin catalog and movie cards.

Full form (`GET /movies/:id`) adds (and uses a larger `backdropUrl`):

```json
{
  "tmdbId": 862,
  "overview": "Led by Woody, ...",
  "releaseDate": "1995-11-22T00:00:00.000Z",
  "backdropUrl": "https://image.tmdb.org/t/p/w1280/8AqWECiUHnz1Crj69uB9vhiK9Le.jpg",
  "heroImageUrl": "https://image.tmdb.org/t/p/original/8AqWECiUHnz1Crj69uB9vhiK9Le.jpg",
  "posterUrlLarge": "https://image.tmdb.org/t/p/w780/uXDfjJbdP4ijW5hWSBrPrlKpxab.jpg",
  "cast": ["Tom Hanks", "Tim Allen"],
  "tags": [{ "tag": "animation", "count": 120 }]
}
```

`tags` is `[]` when the movie has no tags.

### Popularity

MongoDB has no per-movie rating counts yet, so "popular" means **most tagged by users**:
the sum of a movie's top-5 tag counts in `movie_tags`. The backend loads this ranking into
memory at startup and refreshes it every 30 minutes (`CATALOG_REFRESH_MINUTES`). Movies
without tags rank last. A per-movie rating statistics collection from Spark would be a better signal.

## 3. Endpoints (implemented)

### `GET /health`

```json
{ "status": "ok", "mongo": "up", "redis": "up" }
```

`status` is `degraded` (HTTP 200) when only Redis is down, and `down` (HTTP 503) when MongoDB is down.

### `GET /movies`

| Param | Type | Notes |
|---|---|---|
| `q` | string | Title search (MongoDB text index, whole words) |
| `genre` | string | Exact genre, e.g. `Comedy` |
| `tag` | string | Movies whose top-5 user tags include it, e.g. `pixar` (case-insensitive) |
| `cast` | string | Exact cast name, e.g. `Tom Hanks` (use `GET /discover/cast` to find names) |
| `year` | int | Release year |
| `sort` | `relevance` / `popular` / `title` / `year` / `rating` | Default `relevance` with `q`, otherwise `movieId` order |
| `page`, `limit` | int | See pagination |

Filters combine (AND). Returns a page of short movie objects.
Collections: `movies_metadata`, `movie_tags` (for `tag`).

### `GET /discover/home`

Everything the viewer home screen needs in one call (cached 60 s):

```json
{
  "data": {
    "hero": [
      { ...short movie, "overview": "...", "heroImageUrl": "https://image.tmdb.org/t/p/original/..." }
    ],
    "rows": [
      { "id": "trending", "title": "Trending now", "subtitle": "...", "movies": [ { ...short movie, "rank": 1 } ] },
      { "id": "popular", "title": "Popular on MovieRec", "movies": [ ... ] },
      { "id": "genre:Comedy", "title": "Comedy", "genre": "Comedy", "movies": [ ... ] }
    ]
  }
}
```

- `hero`: 5 popular movies with a backdrop and an overview, rotating daily.
- Rows: `trending` (only when streaming data exists), `popular`, `recent`, `acclaimed`,
  then one row per genre. Up to 20 movies each, only movies with a backdrop for catalog rows.
  Empty rows are left out.

### `GET /discover/tags?q=&limit=10`

Tag suggestions: tags starting with `q` first, then tags containing it, most-used first.
Without `q`, the most-used tags. Media-format and explicit tags are hidden.

```json
{ "data": [ { "tag": "sci-fi", "movies": 303 } ] }
```

### `GET /discover/cast?q=&limit=10`

Cast names starting with `q` (at least 2 characters), most movies first. Matches the text as
typed and in Title Case, so `tom h` finds `Tom Hanks`.

```json
{ "data": [ { "name": "Tom Hanks", "movies": 88 } ] }
```

### `GET /movies/:id`

Full movie object. 404 if unknown.
Collections: `movies_metadata`, `movie_tags`.

### `GET /movies/:id/similar`

```json
{
  "data": [
    {
      "rank": 1,
      "similarityScore": 0.3063620624465184,
      "movie": {
        "movieId": 3114,
        "title": "Toy Story 2",
        ...
      }
    }
  ],
  "meta": {
    "generatedAt": "2026-12-13T09:14:19.096Z"
  }
}
```

Up to 5 items, ordered by `rank`. Empty array (not 404) when LSH has nothing for this movie;
404 only when the movie itself is unknown.

Collections: `movie_similarities`, `movies_metadata`.

Recommendations are generated by MinHash LSH using the MovieLens ratings dataset.
Movies are compared based on users who rated them at least 4.0 out of 5.0.

`similarityScore` represents Jaccard similarity on a scale from 0 to 1.

- Viewer interface: displays recommended movies without similarity percentages.
- Admin interface: displays recommendation rank and similarity percentage.
- Both interfaces use the same recommendation endpoint and movie IDs.

### `GET /analytics/genres`

| Param | Notes |
|---|---|
| `sort` | `ratingCount` (default) / `averageRating` / `movieCount` / `genre` |

```json
{
  "data": [
    {
      "genre": "Drama",
      "movieCount": 34175,
      "ratingCount": 13973271,
      "averageRating": 3.6824540581800784,
      "updatedAt": "2026-12-10T15:35:21.911Z"
    }
  ]
}
```

Genre totals are not additive (a movie can have several genres).

Results are generated by Spark SQL and stored in `genre_analytics`.

### `GET /analytics/years`

| Param | Notes |
|---|---|
| `from`, `to` | Optional inclusive year range |

Same shape as genres with `year` instead of `genre`, sorted by year ascending.

Results are generated by Spark SQL and stored in `year_analytics`.

### `GET /benchmarks`

| Param | Notes |
|---|---|
| `algorithm` | Exact match: `HyperLogLog++`, `Exact Count`, `MinHashLSH` |
| `limit` | Default 100, max 500 |

Returns benchmark documents newest first from `benchmark_results`.

Only benchmark results based on actual dataset records are exposed by the production API.

#### HyperLogLog++ and Exact Count

```json
{
  "runId": "...",
  "algorithm": "HyperLogLog++",
  "datasetSize": 100000,
  "parameters": {
    "source": "kafka-sample",
    "rsd": 0.05,
    "repetitions": 3,
    "warmupRuns": 1
  },
  "metrics": {
    "exactCount": 3238,
    "estimatedCount": 3016,
    "relativeError": 0.06856084002470661,
    "relativeErrorPercent": 6.856084002470661,
    "averageTimeMs": 341.99076633333334
  },
  "createdAt": "2026-12-11T16:40:20.295Z"
}
```

The HLL benchmark (`HllBenchmark.scala`) stores:

- `parameters`: `source`, `rsd` (`null` for `Exact Count`), `repetitions`, `warmupRuns`.
- Direct Kafka runs may also include `topic`, `startingOffsets`, and `endingOffsets`.
- `metrics`: `exactCount`, `estimatedCount`, `relativeError`, `relativeErrorPercent`, `averageTimeMs`.
- One document per method and dataset size.
- Documents from the same HLL execution share `createdAt`.

Data sources:

- `kafka-sample`: actual MovieLens ratings exported from Kafka.
- `kafka`: MovieLens ratings read directly from Kafka.

#### MinHash LSH

```json
{
  "runId": "...",
  "algorithm": "MinHashLSH",
  "datasetSize": 500,
  "parameters": {
    "numHashTables": 10
  },
  "metrics": {
    "precision": 0.3673469387755097,
    "recall": 0.3796938775510201,
    "exactRuntimeMs": 121406,
    "approximateRuntimeMs": 4343
  },
  "createdAt": "2026-12-13T09:39:29.977Z"
}
```

The MinHash benchmark compares approximate recommendations against Exact Jaccard similarity.

- `parameters`: `numHashTables`.
- `metrics`: `precision`, `recall`, `exactRuntimeMs`, `approximateRuntimeMs`.
- Hash table configurations: 3, 5, and 10.
- Input data: MovieLens ratings from the MinIO Silver layer.
- The admin dashboard displays the latest result for each hash table configuration at the latest dataset size.
- Each configuration has its own `runId` and `createdAt`.

Benchmark results are displayed in the admin dashboard.

### `GET /trending?limit=10`

Top movies (max 50) of the newest window in `windowed_stats`, sorted like `TrendingAnalytics.scala`:
`ratingCount` desc, `averageRating` desc, `movieId` asc. Cached 5 s.

```json
{
  "data": [
    {
      "rank": 1,
      "ratingCount": 150,
      "averageRating": 4.3,
      "approxDistinctUsers": 142,
      "movie": { ... }
    }
  ],
  "meta": {
    "windowStart": "...",
    "windowEnd": "...",
    "updatedAt": "..."
  }
}
```

Streaming results are generated by Spark Structured Streaming.

- Window duration: 15 minutes.
- Sliding interval: 5 minutes.
- Approximate distinct users: HyperLogLog++.

Before any streaming data:

```json
{
  "data": [],
  "meta": {
    "windowStart": null,
    "windowEnd": null,
    "updatedAt": null
  }
}
```

The admin interface displays a waiting message until streaming results are available.

### `GET /alerts?since=<ISO>&limit=50`

Newest first from `trending_alerts` (max 200), with the short movie object attached (`movie`
is `null` if the movie is unknown). `since` keeps only alerts created after that time.
Cached 5 s.

```json
{
  "data": [
    {
      "movieId": 1,
      "windowStart": "...",
      "windowEnd": "...",
      "ratingCount": 150,
      "averageRating": 4.3,
      "createdAt": "...",
      "movie": { ... }
    }
  ]
}
```

An alert is generated when:

- `ratingCount` is greater than 50.
- `averageRating` is greater than or equal to 4.0.

Before any alerts are available:

```json
{ "data": [] }
```

## 4. Planned (Phase 4)

### WebSocket `ws://localhost:4000/ws`

| Message `type` | Payload | Sent when |
|---|---|---|
| `trending:update` | Same as `GET /trending` | At most every 2–3 s, only if `windowed_stats` changed |
| `alert:new` | One alert | A new document is inserted into `trending_alerts` |

## 5. Running the backend

### Docker Compose

From the project root:

```bash
docker compose up -d mongo mongo-init redis
docker compose --profile app up -d --build backend frontend
```

Backend API:

```text
http://localhost:4000/api
```

Frontend:

```text
http://localhost:8080
```

Health check:

```bash
curl http://localhost:4000/api/health
```

### Local development

```bash
cd backend
npm ci
npm start
```

### Backend tests

```bash
cd backend
npm ci
npm test
npm run lint
```

Environment (defaults work for host development against Docker Compose):

| Variable | Default |
|---|---|
| `PORT` | `4000` |
| `MONGO_URI` | `mongodb://localhost:27018/?directConnection=true` |
| `MONGO_DATABASE` | `movierec` |
| `REDIS_URL` | `redis://localhost:6379` (empty string disables caching) |
| `CORS_ORIGIN` | `http://localhost:5173` |

## 6. Data sources

The application reads its operational data from MongoDB.

| Collection | Data producer |
|---|---|
| `movies_metadata` | Spark Movie Metadata Import |
| `genre_analytics` | Spark SQL |
| `year_analytics` | Spark SQL |
| `movie_tags` | Spark SQL |
| `movie_similarities` | MinHash LSH |
| `benchmark_results` | HyperLogLog++, Exact Count, MinHash LSH |
| `windowed_stats` | Spark Structured Streaming |
| `trending_alerts` | Spark Structured Streaming |

Redis is used as a cache-aside layer. MongoDB remains the source of truth.

The application does not require generated placeholder records. Empty collections are handled
with empty API responses and appropriate frontend messages.

Streaming endpoints are ready to consume results when the complete streaming pipeline is running.
