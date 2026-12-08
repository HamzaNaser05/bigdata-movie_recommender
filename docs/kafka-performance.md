
# Apache Kafka Performance Testing

## 1. Overview

This document describes the Apache Kafka configuration,
performance testing, partition distribution, consumer
performance, and consumer lag verification for the
Movie Recommender project.

The tests were performed independently of Apache NiFi
using synthetic messages and official Kafka CLI tools.

## 2. Kafka Configuration

| Configuration | Value |
|---|---|
| Kafka Version | 4.1.0 |
| Mode | KRaft |
| Brokers | 1 |
| Main Topic | movie-ratings |
| Test Topic | kafka-perf-test |
| Partitions | 3 |
| Replication Factor | 1 |
| Internal Address | kafka:9092 |
| External Address | localhost:9094 |
| Producer Acknowledgment | all |
| Message Size | 100 bytes |

## 3. Testing Objectives

- Verify Kafka availability.
- Verify topic and partition configuration.
- Measure producer throughput and latency.
- Verify message distribution across partitions.
- Measure consumer throughput.
- Verify committed offsets and consumer lag.
- Validate the target ingestion rate of 500–1500 events/sec.

## 4. Manual Producer Performance Results

| Records | Target Rate (events/s) | Actual Rate (events/s) | Avg Latency (ms) | Max Latency (ms) | P95 (ms) |
|---:|---:|---:|---:|---:|---:|
| 1000 | 100 | 99.3 | 29.35 | 984 | 230 |
| 5000 | 500 | 498.0 | 29.82 | 2221 | 109 |
| 10000 | 1000 | 998.2 | 14.38 | 1179 | 79 |
| 15000 | 1500 | 1496.0 | 6.60 | 1196 | 13 |

Total produced messages: 31,000.

## 5. Manual Partition Distribution

| Partition | Earliest Offset | Latest Offset | Records |
|---|---:|---:|---:|
| 0 | 0 | 8273 | 8273 |
| 1 | 0 | 12619 | 12619 |
| 2 | 0 | 10108 | 10108 |
| Total | 0 | 31000 | 31000 |

All three partitions received messages.

## 6. Manual Consumer Performance

| Metric | Result |
|---|---:|
| Messages Consumed | 31000 |
| Data Consumed | 2.9564 MB |
| Duration | 4.09 seconds |
| Consumer Throughput | 7579.4621 events/sec |
| Rebalance Time | 3796 ms |
| Fetch Time | 294 ms |
| Consumer Lag | 0 |

All produced messages were consumed successfully.

## 7. Automated Performance Testing

An automated Bash script was implemented at:

infra/kafka/performance_test.sh

The script performs:

1. Test topic creation.
2. Producer performance testing at four ingestion rates.
3. Partition offset inspection.
4. Consumer performance testing.
5. Consumer group and lag verification.

Run the script using:

    bash infra/kafka/performance_test.sh

Each execution creates a unique test topic and consumer
group to isolate results from previous executions.

## 8. Automated Producer Results

| Records | Target Rate (events/s) | Actual Rate (events/s) | Avg Latency (ms) | Max Latency (ms) | P95 (ms) |
|---:|---:|---:|---:|---:|---:|
| 1000 | 100 | 99.8 | 12.91 | 862 | 58 |
| 5000 | 500 | 498.5 | 11.53 | 1270 | 35 |
| 10000 | 1000 | 995.5 | 7.17 | 637 | 19 |
| 15000 | 1500 | 1494.5 | 12.17 | 1183 | 56 |

Total produced messages: 31,000.

## 9. Automated Partition Distribution

| Partition | Earliest Offset | Latest Offset | Records | Lag |
|---|---:|---:|---:|---:|
| 0 | 0 | 9465 | 9465 | 0 |
| 1 | 0 | 11673 | 11673 | 0 |
| 2 | 0 | 9862 | 9862 | 0 |
| Total | 0 | 31000 | 31000 | 0 |

## 10. Automated Consumer Performance

| Metric | Result |
|---|---:|
| Messages Consumed | 31000 |
| Data Consumed | 2.9564 MB |
| Duration | 1.622 seconds |
| Consumer Throughput | 19112.2072 events/sec |
| Rebalance Time | 1170 ms |
| Fetch Time | 452 ms |
| Consumer Lag | 0 |

## 11. Conclusion

Apache Kafka successfully handled the tested workloads
at rates close to the project's target ingestion rates.

A total of 62,000 synthetic messages were produced
and consumed across the manual and automated test runs.

All three partitions received messages, and consumer
lag was zero at the end of both test runs.

The automated testing script allows team members
to reproduce the performance experiments.

## 12. Limitations

- Tests used synthetic 100-byte messages.
- Kafka was deployed using a single broker.
- Replication factor was set to one.
- Experiments were short-duration tests.
- Consumer tests measured reading stored messages.
- Test topics remain stored after execution.
- NiFi and Spark were not included in these tests.
- Results do not represent end-to-end system performance.

## 13. Remaining Integration Tasks

- Verify real movie rating events from Apache NiFi.
- Validate the agreed JSON data contract.
- Verify Spark Structured Streaming connectivity.
- Perform end-to-end streaming tests.
