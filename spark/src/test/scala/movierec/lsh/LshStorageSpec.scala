
package movierec.lsh

import org.apache.spark.sql.SparkSession
import org.apache.spark.sql.types._
import org.scalatest.funsuite.AnyFunSuite

import java.sql.Timestamp

class LshStorageSpec extends AnyFunSuite {

  test("LshStorage matches the MongoDB data contract") {

    val spark = SparkSession.builder()
      .appName("LshStorageTest")
      .master("local[2]")
      .config("spark.ui.enabled", "false")
      .config("spark.sql.shuffle.partitions", "4")
      .config("spark.sql.session.timeZone", "UTC")
      .getOrCreate()

    spark.sparkContext.setLogLevel("WARN")

    try {
      import spark.implicits._

      val generatedAt = new Timestamp(
        System.currentTimeMillis()
      )

      // Test movie recommendations.
      val recommendations = Seq(
        (101, 102, 0.95, 1),
        (101, 103, 0.80, 2)
      ).toDF(
        "movieId",
        "similarMovieId",
        "similarity",
        "rank"
      )

      val prepared =
        LshStorage.prepareRecommendations(
          recommendations,
          generatedAt
        )

      prepared.printSchema()
      prepared.show(false)

      assert(prepared.columns.toSeq == Seq(
        "movieId",
        "similarMovieId",
        "similarityScore",
        "rank",
        "generatedAt"
      ))

      assert(
        prepared.schema("movieId").dataType ==
          IntegerType
      )

      assert(
        prepared.schema("similarMovieId").dataType ==
          IntegerType
      )

      assert(
        prepared.schema("similarityScore").dataType ==
          DoubleType
      )

      assert(
        prepared.schema("rank").dataType ==
          IntegerType
      )

      assert(
        prepared.schema("generatedAt").dataType ==
          TimestampType
      )

      assert(prepared.count() == 2)

      val row = prepared
        .filter("movieId = 101 AND similarMovieId = 102")
        .first()

      assert(
        row.getAs[Double]("similarityScore") == 0.95
      )

      assert(
        row.getAs[Timestamp]("generatedAt") ==
          generatedAt
      )

      println("Recommendations schema: PASSED")

      // Test benchmark results.
      val experiments = Seq(
        Benchmark.ExperimentResult(
          runId = "lsh-test-001",
          algorithm = "MinHashLSH",
          datasetSize = 500L,
          parameters =
            Benchmark.ExperimentParameters(5),
          metrics =
            Benchmark.ExperimentMetrics(
              precision = 0.85,
              recall = 0.80,
              exactRuntimeMs = 5000L,
              approximateRuntimeMs = 900L
            ),
          createdAt = generatedAt
        )
      )

      val benchmarkRows =
        LshStorage.prepareBenchmarkResults(
          spark,
          experiments
        )

      benchmarkRows.printSchema()
      benchmarkRows.show(false)

      assert(benchmarkRows.columns.toSeq == Seq(
        "runId",
        "algorithm",
        "datasetSize",
        "parameters",
        "metrics",
        "createdAt"
      ))

      assert(
        benchmarkRows.schema("runId").dataType ==
          StringType
      )

      assert(
        benchmarkRows.schema("algorithm").dataType ==
          StringType
      )

      assert(
        benchmarkRows.schema("datasetSize").dataType ==
          LongType
      )

      assert(
        benchmarkRows.schema("createdAt").dataType ==
          TimestampType
      )

      val parametersSchema = benchmarkRows
        .schema("parameters")
        .dataType.asInstanceOf[StructType]

      assert(
        parametersSchema("numHashTables").dataType ==
          IntegerType
      )

      val metricsSchema = benchmarkRows
        .schema("metrics")
        .dataType.asInstanceOf[StructType]

      assert(
        metricsSchema("precision").dataType ==
          DoubleType
      )

      assert(
        metricsSchema("recall").dataType ==
          DoubleType
      )

      assert(
        metricsSchema("exactRuntimeMs").dataType ==
          LongType
      )

      assert(
        metricsSchema("approximateRuntimeMs").dataType ==
          LongType
      )

      assert(benchmarkRows.count() == 1)

      println("Benchmark schema: PASSED")
      println("LshStorage test passed successfully")

    } finally {
      spark.stop()
    }
  }
}
