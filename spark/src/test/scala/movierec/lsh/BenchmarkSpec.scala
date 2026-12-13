
package movierec.lsh

import org.apache.spark.sql.SparkSession
import org.scalatest.funsuite.AnyFunSuite

class BenchmarkSpec extends AnyFunSuite {

  test("Benchmark calculates precision and recall correctly") {

    val spark = SparkSession.builder()
      .appName("BenchmarkTest")
      .master("local[2]")
      .config("spark.ui.enabled", "false")
      .config("spark.sql.shuffle.partitions", "4")
      .getOrCreate()

    spark.sparkContext.setLogLevel("WARN")

    try {
      import spark.implicits._

      val exactTop = Seq(
        (101, 102, 1),
        (101, 103, 2),
        (101, 104, 3),
        (101, 105, 4),
        (101, 106, 5)
      ).toDF(
        "movieId",
        "similarMovieId",
        "rank"
      )

      val approximateTop = Seq(
        (101, 102, 1),
        (101, 103, 2),
        (101, 104, 3),
        (101, 105, 4),
        (101, 110, 5)
      ).toDF(
        "movieId",
        "similarMovieId",
        "rank"
      )

      val result = Benchmark.evaluate(
        exactTop,
        approximateTop
      )

      println(s"Evaluated Movies: ${result.evaluatedMovies}")
      println(s"Precision@5: ${result.precisionAtK}")
      println(s"Recall@5: ${result.recallAtK}")

      assert(result.evaluatedMovies == 1)

      assert(
        math.abs(result.precisionAtK - 0.8) < 0.000001
      )

      assert(
        math.abs(result.recallAtK - 0.8) < 0.000001
      )

      // Perfect recommendations.
      val perfect = Benchmark.evaluate(
        exactTop,
        exactTop
      )

      assert(perfect.precisionAtK == 1.0)
      assert(perfect.recallAtK == 1.0)

      // No approximate recommendations.
      val missing = Benchmark.evaluate(
        exactTop,
        approximateTop.limit(0)
      )

      assert(missing.precisionAtK == 0.0)
      assert(missing.recallAtK == 0.0)
      assert(missing.evaluatedMovies == 1)

      // Fewer than five reference recommendations.
      val shortExact = exactTop.filter("rank <= 2")

      val partial = Benchmark.evaluate(
        shortExact,
        shortExact
      )

      assert(
        math.abs(partial.precisionAtK - 0.4) < 0.000001
      )

      assert(partial.recallAtK == 1.0)

      // Empty reference dataset.
      val empty = Benchmark.evaluate(
        exactTop.limit(0),
        approximateTop
      )

      assert(empty.evaluatedMovies == 0)
      assert(empty.precisionAtK == 0.0)
      assert(empty.recallAtK == 0.0)

      intercept[IllegalArgumentException] {
        Benchmark.evaluate(
          exactTop,
          approximateTop,
          topK = 0
        )
      }

      println("Benchmark tests passed successfully")

    } finally {
      spark.stop()
    }
  }
}
