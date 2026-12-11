# Data Contract: `movie-ratings` topic

What NiFi publishes to Kafka, and what the Spark Streaming job can rely on.

## Topic

- **Name:** `movie-ratings`
- **Partitions:** 3 (replication factor 1)
- **Bootstrap server:** `kafka:9092` inside Docker, `localhost:9094` from the host
- **Message key:** none

## Message

One rating per message, JSON:

```json
{"userId":12042,"movieId":133229,"rating":3.5,"timestamp":1796936947}
```

| Field | Type | Notes |
|---|---|---|
| `userId` | int | |
| `movieId` | int | MovieLens id |
| `rating` | double | 0.5 to 5.0 |
| `timestamp` | long | **seconds** since epoch (not milliseconds) |

Every message matches this schema. Invalid rows are filtered out in NiFi and never reach Kafka.

## Event time

- Use the `timestamp` field **inside the JSON** as event time.
- Do **not** use the Kafka `timestamp` column that Spark adds; that is the time the message arrived.
- The value is shifted to "now" at replay start, so it looks like live data.

## Replay numbers

- 2,000,000 ratings (the most recent ones in the dataset)
- 500 ratings per second, about 67 minutes in total
- `speedup = 16470`: one real second covers about 4.5 hours of original ratings

With this rate, a 15-minute window holds about 450,000 ratings, so a fixed threshold like "more than 50 ratings" will match many movies. Ranking the **top 10 per window** works better.

## Notes for Spark

- NiFi publishes with Kafka transactions, so read with:
  ```scala
  .option("kafka.isolation.level", "read_committed")
  ```
- Messages are spread over 3 partitions, so order is not guaranteed. The 10-minute watermark covers this.
- Before every new replay the topic is deleted and recreated. **Delete the Spark checkpoint** too, otherwise Spark looks for offsets that no longer exist.
