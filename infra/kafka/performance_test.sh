
#!/usr/bin/env bash

set -euo pipefail

export MSYS_NO_PATHCONV=1

BROKER="kafka:9092"
TOPIC="kafka-perf-test-$(date +%s)-$$"
GROUP="saleh-perf-consumer-$(date +%s)-$$"
KAFKA_BIN="/opt/kafka/bin"

echo "=== Creating Test Topic ==="

docker exec kafka "$KAFKA_BIN/kafka-topics.sh" \
  --bootstrap-server "$BROKER" \
  --create \
  --topic "$TOPIC" \
  --partitions 3 \
  --replication-factor 1

echo "=== Producer Performance Tests ==="

for RATE in 100 500 1000 1500
do
    RECORDS=$((RATE * 10))

    echo ""
    echo "Testing $RATE events/sec"

    docker exec kafka "$KAFKA_BIN/kafka-producer-perf-test.sh" \
      --topic "$TOPIC" \
      --num-records "$RECORDS" \
      --record-size 100 \
      --throughput "$RATE" \
      --producer-props bootstrap.servers="$BROKER" acks=all
done

echo "=== Partition Distribution ==="

docker exec kafka "$KAFKA_BIN/kafka-get-offsets.sh" \
  --bootstrap-server "$BROKER" \
  --topic "$TOPIC" \
  --time earliest

docker exec kafka "$KAFKA_BIN/kafka-get-offsets.sh" \
  --bootstrap-server "$BROKER" \
  --topic "$TOPIC" \
  --time latest

echo "=== Consumer Performance Test ==="

docker exec kafka "$KAFKA_BIN/kafka-consumer-perf-test.sh" \
  --bootstrap-server "$BROKER" \
  --topic "$TOPIC" \
  --messages 31000 \
  --group "$GROUP" \
  --timeout 30000

echo "=== Consumer Group and Lag ==="

docker exec kafka "$KAFKA_BIN/kafka-consumer-groups.sh" \
  --bootstrap-server "$BROKER" \
  --describe \
  --group "$GROUP"

echo "=== Performance Tests Finished ==="
