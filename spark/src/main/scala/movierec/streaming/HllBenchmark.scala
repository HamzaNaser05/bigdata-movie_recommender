
package movierec.streaming

import java.sql.Timestamp
import java.util.UUID

import movierec.common.{AppConfig, SparkSessionFactory, MongoIO}
import org.apache.spark.sql.{Column, DataFrame, SparkSession}
import org.apache.spark.sql.functions._
import org.apache.spark.storage.StorageLevel

object HllBenchmark {

  private val DatasetSizes = Seq(
    100000L,
    1000000L,
    10000000L
  )

  private val RsdValues = Seq(0.05, 0.01)

  private val Repetitions = 3

  private val BenchmarkCollection = "benchmark_results"

  final case class BenchmarkResult(
                                    datasetSize: Long,
                                    method: String,
                                    rsd: Option[Double],
                                    exactCount: Long,
                                    estimatedCount: Long,
                                    relativeError: Double,
                                    averageTimeMs: Double
                                  )

  final case class BenchmarkParameters(
                                        source: String,
                                        rsd: Option[Double],
                                        repetitions: Int,
                                        warmupRuns: Int
                                      )

  final case class BenchmarkMetrics(
                                     exactCount: Long,
                                     estimatedCount: Long,
                                     relativeError: Double,
                                     relativeErrorPercent: Double,
                                     averageTimeMs: Double
                                   )

  final case class BenchmarkDocument(
                                      runId: String,
                                      algorithm: String,
                                      datasetSize: Long,
                                      parameters: BenchmarkParameters,
                                      metrics: BenchmarkMetrics,
                                      createdAt: Timestamp
                                    )

  def main(args: Array[String]): Unit = {

    val appConfig = AppConfig.fromEnvironment()

    val spark = SparkSessionFactory.create(
      "HllBenchmark",
      appConfig
    )

    try {

      println("=== HyperLogLog++ Benchmark ===")

      val results = DatasetSizes.flatMap { size =>
        benchmarkDataset(spark, size)
      }

      printResults(results)

      saveResults(spark, results)

      println("\nHllBenchmark: OK")

    } finally {
      spark.stop()
    }
  }

  private def benchmarkDataset(
                                spark: SparkSession,
                                datasetSize: Long
                              ): Seq[BenchmarkResult] = {

    val distinctUsers = datasetSize / 2

    val ratings = spark.range(datasetSize)
      .select(
        (col("id") % lit(distinctUsers))
          .cast("int")
          .as("userId")
      )
      .persist(StorageLevel.MEMORY_AND_DISK)

    try {

      ratings.count()

      println(s"\nDataset size: $datasetSize")
      println(s"Expected distinct users: $distinctUsers")

      val (exactCount, exactTime) = measure(
        ratings,
        HyperLogLogAnalytics.exactDistinctUsers
      )

      require(
        exactCount == distinctUsers,
        "Exact count does not match expected cardinality"
      )

      val exactResult = BenchmarkResult(
        datasetSize = datasetSize,
        method = "Exact Count",
        rsd = None,
        exactCount = exactCount,
        estimatedCount = exactCount,
        relativeError = 0.0,
        averageTimeMs = exactTime
      )

      val approximateResults = RsdValues.map { rsd =>

        val (estimatedCount, averageTime) = measure(
          ratings,
          HyperLogLogAnalytics.approximateDistinctUsers(rsd)
        )

        val relativeError =
          if (exactCount == 0L) 0.0
          else {
            math.abs(estimatedCount - exactCount)
              .toDouble / exactCount
          }

        BenchmarkResult(
          datasetSize = datasetSize,
          method = "HyperLogLog++",
          rsd = Some(rsd),
          exactCount = exactCount,
          estimatedCount = estimatedCount,
          relativeError = relativeError,
          averageTimeMs = averageTime
        )
      }

      Seq(exactResult) ++ approximateResults

    } finally {
      ratings.unpersist()
    }
  }

  private def measure(
                       data: DataFrame,
                       aggregation: Column
                     ): (Long, Double) = {

    // Warm-up run.
    data.agg(aggregation).first()

    val measurements = (1 to Repetitions).map { _ =>

      val start = System.nanoTime()

      val count = data
        .agg(aggregation)
        .first()
        .getLong(0)

      val elapsedMs =
        (System.nanoTime() - start) / 1000000.0

      (count, elapsedMs)
    }

    val result = measurements.head._1

    val averageTime =
      measurements.map(_._2).sum / Repetitions

    (result, averageTime)
  }

  private def saveResults(
                           spark: SparkSession,
                           results: Seq[BenchmarkResult]
                         ): Unit = {

    import spark.implicits._

    val executionId = UUID.randomUUID().toString

    val createdAt =
      Timestamp.from(java.time.Instant.now())

    val documents = results.map { result =>

      val methodId = result.rsd match {
        case Some(rsd) => s"hll-$rsd"
        case None      => "exact"
      }

      BenchmarkDocument(

        runId =
          s"hll-$executionId-${result.datasetSize}-$methodId",

        algorithm = result.method,

        datasetSize = result.datasetSize,

        parameters = BenchmarkParameters(
          source = "synthetic",
          rsd = result.rsd,
          repetitions = Repetitions,
          warmupRuns = 1
        ),

        metrics = BenchmarkMetrics(
          exactCount = result.exactCount,
          estimatedCount = result.estimatedCount,
          relativeError = result.relativeError,
          relativeErrorPercent =
            result.relativeError * 100,
          averageTimeMs = result.averageTimeMs
        ),

        createdAt = createdAt
      )
    }

    val rows = documents.toDF()

    MongoIO.upsertByBusinessKey(
      rows,
      BenchmarkCollection,
      Seq("runId")
    )

    println("\n=== MongoDB Storage ===")
    println(s"Execution ID: $executionId")
    println(s"Collection: $BenchmarkCollection")
    println(s"Documents saved: ${documents.size}")
    println("MongoDB benchmark storage: OK")
  }

  private def printResults(
                            results: Seq[BenchmarkResult]
                          ): Unit = {

    println("\n=== Benchmark Results ===")

    println(
      f"${"Rows"}%12s " +
        f"${"Method"}%-16s " +
        f"${"RSD"}%6s " +
        f"${"Exact"}%12s " +
        f"${"Estimate"}%12s " +
        f"${"Error (%)"}%12s " +
        f"${"Time (ms)"}%12s"
    )

    results.foreach { result =>

      val rsdText = result.rsd
        .map(value => f"$value%.2f")
        .getOrElse("N/A")

      println(
        f"${result.datasetSize}%12d " +
          f"${result.method}%-16s " +
          f"$rsdText%6s " +
          f"${result.exactCount}%12d " +
          f"${result.estimatedCount}%12d " +
          f"${result.relativeError * 100}%12.4f " +
          f"${result.averageTimeMs}%12.2f"
      )
    }
  }
}
