
package movierec.streaming

import java.sql.Timestamp
import java.time.Instant
import java.util.UUID

import movierec.common.{AppConfig, SparkSessionFactory, MongoIO}
import org.apache.spark.sql.{Column, DataFrame, SparkSession}
import org.apache.spark.sql.functions._
import org.apache.spark.storage.StorageLevel

object HllBenchmark {

  private val Topic = "movie-ratings"
  private val Repetitions = 3
  private val RsdValues = Seq(0.05, 0.01)

  private val RatingSchema =
    "userId INT, movieId INT, rating DOUBLE, timestamp LONG"

  final case class Parameters(
                               source: String,
                               topic: String,
                               startingOffsets: String,
                               endingOffsets: String,
                               rsd: Option[Double],
                               repetitions: Int,
                               warmupRuns: Int
                             )

  final case class Metrics(
                            exactCount: Long,
                            estimatedCount: Long,
                            relativeError: Double,
                            relativeErrorPercent: Double,
                            averageTimeMs: Double
                          )

  final case class Result(
                           runId: String,
                           algorithm: String,
                           datasetSize: Long,
                           parameters: Parameters,
                           metrics: Metrics,
                           createdAt: Timestamp
                         )

  def main(args: Array[String]): Unit = {
    val config = AppConfig.fromEnvironment()
    val spark = SparkSessionFactory.create("HllBenchmark", config)

    val brokers = args.headOption.getOrElse(
      sys.env.getOrElse("KAFKA_BOOTSTRAP_SERVERS_LOCAL", "localhost:9094")
    )

    val start = args.lift(1).getOrElse("earliest")
    val end = args.lift(2).getOrElse("latest")

    try {
      val ratings = readKafka(spark, brokers, start, end)
        .persist(StorageLevel.MEMORY_AND_DISK)

      try {
        val datasetSize = ratings.count()
        require(datasetSize > 0L, "No valid ratings found in Kafka")

        val invalid = ratings.filter(
          col("userId").isNull || col("userId") <= 0 ||
            col("movieId").isNull || col("movieId") <= 0 ||
            col("rating").isNull ||
            !col("rating").between(0.5, 5.0) ||
            col("timestamp").isNull || col("timestamp") <= 0
        ).count()

        require(invalid == 0L, s"Invalid Kafka ratings: $invalid")

        println(s"Kafka topic: $Topic")
        println(s"Dataset size: $datasetSize")

        val (exact, exactTime) =
          measure(ratings, HyperLogLogAnalytics.exactDistinctUsers)

        val executionId = UUID.randomUUID().toString
        val createdAt = Timestamp.from(Instant.now())

        def result(
                    method: String,
                    rsd: Option[Double],
                    estimate: Long,
                    time: Double
                  ): Result = {
          val error = math.abs(estimate - exact).toDouble / exact
          val methodId = rsd.map(r => s"hll-$r").getOrElse("exact")

          Result(
            s"hll-$executionId-$methodId",
            method,
            datasetSize,
            Parameters("kafka", Topic, start, end, rsd, Repetitions, 1),
            Metrics(exact, estimate, error, error * 100, time),
            createdAt
          )
        }

        val exactResult =
          result("Exact Count", None, exact, exactTime)

        val approximateResults = RsdValues.map { rsd =>
          val (estimate, time) = measure(
            ratings,
            HyperLogLogAnalytics.approximateDistinctUsers(rsd)
          )
          result("HyperLogLog++", Some(rsd), estimate, time)
        }

        val results = Seq(exactResult) ++ approximateResults

        import spark.implicits._

        results.toDF()
          .select(
            col("algorithm"),
            col("datasetSize"),
            col("parameters.rsd").as("rsd"),
            col("metrics.exactCount").as("exact"),
            col("metrics.estimatedCount").as("estimate"),
            col("metrics.relativeErrorPercent").as("errorPercent"),
            col("metrics.averageTimeMs").as("timeMs")
          ).show(false)

        MongoIO.upsertByBusinessKey(
          results.toDF(), "benchmark_results", Seq("runId")
        )

        println(s"Documents saved: ${results.size}")
        println("HllBenchmark: OK")

      } finally {
        ratings.unpersist()
      }
    } finally {
      spark.stop()
    }
  }

  private def readKafka(
                         spark: SparkSession,
                         brokers: String,
                         start: String,
                         end: String
                       ): DataFrame = {
    spark.read
      .format("kafka")
      .option("kafka.bootstrap.servers", brokers)
      .option("subscribe", Topic)
      .option("startingOffsets", start)
      .option("endingOffsets", end)
      .option("failOnDataLoss", "true")
      .load()
      .select(
        from_json(
          col("value").cast("string"),
          RatingSchema,
          Map("mode" -> "FAILFAST")
        ).as("ratingEvent")
      )
      .select("ratingEvent.*")
  }

  private def measure(
                       data: DataFrame,
                       aggregation: Column
                     ): (Long, Double) = {
    data.agg(aggregation).first()

    val runs = (1 to Repetitions).map { _ =>
      val start = System.nanoTime()
      val count = data.agg(aggregation).first().getLong(0)
      val time = (System.nanoTime() - start) / 1000000.0
      (count, time)
    }

    (runs.head._1, runs.map(_._2).sum / Repetitions)
  }
}
