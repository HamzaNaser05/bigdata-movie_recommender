#!/usr/bin/env bash
# Runs one Spark job from this project with spark-submit.
#
# Usage:  ./run-spark-job.sh <fully.qualified.MainClass> [job args...]
#   e.g.  ./run-spark-job.sh movierec.integration.MongoConnectionTest
#
# Settings come from ../.env. SPARK_RUN_TARGET selects the network:
#   local  (default) - spark-submit on the host, services reached via published ports
#   docker           - spark-submit inside the Compose network (uses MONGO_URI / MINIO_ENDPOINT as-is)
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ENV_FILE="${SCRIPT_DIR}/../.env"

if [[ $# -lt 1 ]]; then
  echo "Usage: $0 <main class> [args...]" >&2
  exit 1
fi
MAIN_CLASS="$1"; shift

if [[ -f "${ENV_FILE}" ]]; then
  set -a; source "${ENV_FILE}"; set +a
fi

if [[ "${SPARK_RUN_TARGET:-local}" == "local" ]]; then
  export MONGO_URI="${MONGO_URI_LOCAL:-mongodb://localhost:27018/?directConnection=true}"
  export MINIO_ENDPOINT="${MINIO_ENDPOINT_LOCAL:-http://localhost:9000}"
  export KAFKA_BOOTSTRAP_SERVERS="${KAFKA_BOOTSTRAP_SERVERS_LOCAL:-localhost:9094}"
fi

# Keep in sync with spark/build.sbt
SPARK_PACKAGES="org.apache.spark:spark-sql-kafka-0-10_2.13:4.2.0,org.mongodb.spark:mongo-spark-connector_2.13:11.2.0,org.apache.hadoop:hadoop-aws:3.5.0"
JOB_JAR="${SCRIPT_DIR}/target/scala-2.13/movie-recommender-spark_2.13-0.1.0-SNAPSHOT.jar"

if [[ ! -f "${JOB_JAR}" ]]; then
  echo "Job jar not found. Build it first: (cd spark && sbt package)" >&2
  exit 1
fi

case "$(uname -s)" in
  MINGW*|MSYS*|CYGWIN*)
    SPARK_SUBMIT="spark-submit.cmd"
    JOB_JAR="$(cygpath -w "${JOB_JAR}")"
    export MSYS2_ARG_CONV_EXCL='*'
    ;;
  *)
    SPARK_SUBMIT="spark-submit"
    ;;
esac

SUBMIT_ARGS=(
  --master "${SPARK_MASTER:-local[*]}"
  --driver-memory "${SPARK_DRIVER_MEMORY:-4g}"
  --conf "spark.sql.shuffle.partitions=${SPARK_SHUFFLE_PARTITIONS:-16}"
  --packages "${SPARK_PACKAGES}"
  --class "${MAIN_CLASS}"
  "${JOB_JAR}"
)

exec "${SPARK_SUBMIT}" "${SUBMIT_ARGS[@]}" "$@"
