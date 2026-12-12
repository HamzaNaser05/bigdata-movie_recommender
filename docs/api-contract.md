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

`backdropUrl` is the landscape image for row cards (`null` for about 10,000 movies).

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
| `cast` | string | Exact cast name, e.g. `Tom Hanks` (use `GET /cast` to find names) |
| `year` | int | Release year |
| `sort` | `relevance` \| `popular` \| `title` \| `year` \| `rating` | Default `relevance` with `q`, otherwise `movieId` order |
| `page`, `limit` | int | See pagination |

Filters combine (AND). Returns a page of short movie objects.
Collections: `movies_metadata`, `movie_tags` (for `tag`).

### `GET /home`

Everything the viewer home screen needs in one call (cached 60 s):

```json
{
  "data": {
    "hero": [ { ...short movie, "overview": "...", "heroImageUrl": "https://image.tmdb.org/t/p/original/..." } ],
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
  then one row per genre. Up to 20 movies each, only movies with a backdrop. Empty rows are left out.

### `GET /tags?q=&limit=10`

Tag suggestions: tags starting with `q` first, then tags containing it, most-used first.
Without `q`, the most-used tags. Media-format and explicit tags are hidden.

```json
{ "data": [ { "tag": "sci-fi", "movies": 303 } ] }
```

### `GET /cast?q=&limit=10`

Cast names starting with `q` (at least 2 characters), most movies first. Matches the text as
typed and in Title Case, so `tom h` finds `Tom Hanks`.

```json
{ "data": [ { "name": "Tom Hanks", "movies": 88 } ] }
```

### `GET /movies/:id`

Full movie object. 404 if unknown. Collections: `movies_metadata`, `movie_tags`.

### `GET /movies/:id/similar`

```json
{
  "data": [
    { "rank": 1, "similarityScore": 0.82, "movie": { "movieId": 3114, "title": "Toy Story 2", ... } }
  ],
  "meta": { "generatedAt": "2026-12-08T15:00:00.000Z" }
}
```

Up to 5 items, ordered by `rank`. Empty array (not 404) when LSH has nothing for this movie;
404 only when the movie itself is unknown. Collections: `movie_similarities`, `movies_metadata`.

### `GET /analytics/genres`

| Param | Notes |
|---|---|
| `sort` | `ratingCount` (default) \| `averageRating` \| `movieCount` \| `genre` |

```json
{ "data": [ { "genre": "Drama", "movieCount": 34175, "ratingCount": 14000000, "averageRating": 3.68, "updatedAt": "..." } ] }
```

Genre totals are not additive (a movie can have several genres).

### `GET /analytics/years`

| Param | Notes |
|---|---|
| `from`, `to` | Optional inclusive year range |

Same shape as genres with `year` instead of `genre`, sorted by year ascending.

### `GET /benchmarks`

| Param | Notes |
|---|---|
| `algorithm` | Exact match: `HyperLogLog++`, `Exact Count`, `MinHashLSH`, ... |
| `limit` | Default 100, max 500 |

Returns benchmark documents newest first, passed through as stored:

```json
{ "runId": "...", "algorithm": "HyperLogLog++", "datasetSize": 1000000,
  "parameters": { ... }, "metrics": { ... }, "createdAt": "..." }
```

`parameters` and `metrics` differ per algorithm. Today the HLL job (`HllBenchmark.scala`) writes:

- `parameters`: `source`, `rsd` (`null` for `Exact Count`), `repetitions`, `warmupRuns`
- `metrics`: `exactCount`, `estimatedCount`, `relativeError`, `relativeErrorPercent`, `averageTimeMs`
- One document per method and dataset size; documents from the same run share `createdAt`.

This differs from the example in `data-contracts.md` §3.5. The team should agree on one shape
before the LSH benchmark is written.

### `GET /trending?limit=10`

Top movies (max 50) of the newest window in `windowed_stats`, sorted like `TrendingAnalytics.scala`:
`ratingCount` desc, `averageRating` desc, `movieId` asc. Cached 5 s.

```json
{
  "data": [ { "rank": 1, "ratingCount": 150, "averageRating": 4.3, "approxDistinctUsers": 142, "movie": { ... } } ],
  "meta": { "windowStart": "...", "windowEnd": "...", "updatedAt": "..." }
}
```

Before any streaming data: `data: []` and all `meta` fields `null`.

### `GET /alerts?since=<ISO>&limit=50`

Newest first from `trending_alerts` (max 200), with the short movie object attached (`movie`
is `null` if the movie is unknown). `since` keeps only alerts created after that time. Cached 5 s.

```json
{ "data": [ { "movieId": 1, "windowStart": "...", "windowEnd": "...", "ratingCount": 150,
              "averageRating": 4.3, "createdAt": "...", "movie": { ... } } ] }
```

## 4. Planned (Phase 4)

### WebSocket `ws://localhost:4000/ws`

| Message `type` | Payload | Sent when |
|---|---|---|
| `trending:update` | same as `GET /trending` | At most every 2–3 s, only if `windowed_stats` changed |
| `alert:new` | one alert | A new document is inserted into `trending_alerts` |

## 5. Running the backend

```bash
cd backend
npm install
npm start            # http://localhost:4000/api
npm test
npm run seed         # fill empty streaming/LSH/benchmark collections with fake data
npm run seed:clear   # remove only the fake data
```

Environment (defaults work for host development against `docker compose up`):

| Variable | Default |
|---|---|
| `PORT` | `4000` |
| `MONGO_URI` | `mongodb://localhost:27018/?directConnection=true` |
| `MONGO_DATABASE` | `movierec` |
| `REDIS_URL` | `redis://localhost:6379` (empty string disables caching) |
| `CORS_ORIGIN` | `http://localhost:5173` |
