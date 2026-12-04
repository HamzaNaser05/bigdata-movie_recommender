# Movie Recommender

Real-time + batch movie analytics and recommendations on MovieLens 32M.

## Architecture
![architecture](docs/architecture.png)

NiFi → Kafka → Spark (streaming + batch, medallion on MinIO) → MongoDB → Express (Redis cache, WebSocket) → React.

## Run
```bash
cp .env.example .env        # then set TMDB_API_KEY
# download MovieLens 32M into data/raw/ (see data/README.md)
make up
make batch
make lsh
```
