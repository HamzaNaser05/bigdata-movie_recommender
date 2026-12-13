
package movierec.lsh

import org.apache.spark.sql.SparkSession
import org.scalatest.funsuite.AnyFunSuite

class BenchmarkRunSpec extends AnyFunSuite {

  test("Benchmark runs all MinHash experiments correctly") {

    val spark = SparkSession.builder()
      .appName("BenchmarkRunTest")
      .master("local[2]")
      .config("spark.ui.enabled", "false")
      .config("spark.sql.shuffle.partitions", "4")
      .getOrCreate()

    spark.sparkContext.setLogLevel("WARN")

    try {
      import spark.implicits._

      // Six movies with identical positive user sets.
      val similarRatings = for {
        movieId <- 101 to 106
        userId <- 1 to 4
      } yield (movieId, userId, 5.0)

      // One unrelated movie.
      val unrelatedRatings = Seq(
        (107, 5, 5.0),
        (107, 6, 4.5)
      )

      val ratings = (
        similarRatings ++ unrelatedRatings
        ).toDF(
        "movieId",
        "userId",
        "rating"
      )

      val features = MovieFeatures.build(ratings)

      val results = Benchmark.run(
        features,
        sampleSize = 10,
        topK = 5,
        seed = 42L
      )

      // Three experiments must be returned.
      assert(results.size == 3)

      assert(
        results.map(_.parameters.numHashTables).toSet
          == Set(3, 5, 10)
      )

      // Each experiment must have a unique ID.
      assert(
        results.map(_.runId).distinct.size == 3
      )

      results.foreach { result =>

        assert(result.algorithm == "MinHashLSH")
        assert(result.datasetSize == 7L)

        assert(result.metrics.exactRuntimeMs >= 0L)
        assert(result.metrics.approximateRuntimeMs >= 0L)

        assert(
          math.abs(result.metrics.precision - 1.0)
            < 0.000001
        )

        assert(
          math.abs(result.metrics.recall - 1.0)
            < 0.000001
        )

        assert(result.createdAt != null)
      }

      println("\n========== BENCHMARK RESULTS ==========")

      results.foreach { result =>
        println(
          s"Hash Tables: ${result.parameters.numHashTables}"
        )

        println(
          s"Dataset Size: ${result.datasetSize}"
        )

        println(
          s"Exact Runtime: ${result.metrics.exactRuntimeMs} ms"
        )

        println(
          s"MinHash Runtime: ${result.metrics.approximateRuntimeMs} ms"
        )

        println(
          s"Precision: ${result.metrics.precision}"
        )

        println(
          s"Recall: ${result.metrics.recall}"
        )

        println("---------------------------------------")
      }

      println("BenchmarkRun test passed successfully")

    } finally {
      spark.stop()
    }
  }
}
