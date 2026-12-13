
package movierec.lsh

import org.apache.spark.sql.SparkSession
import org.scalatest.funsuite.AnyFunSuite

class LshJobSpec extends AnyFunSuite {

  test("MinHash LSH finds valid similar movie pairs") {

    val spark = SparkSession.builder()
      .appName("LshJobTest")
      .master("local[2]")
      .config("spark.ui.enabled", "false")
      .config("spark.sql.shuffle.partitions", "4")
      .getOrCreate()

    spark.sparkContext.setLogLevel("WARN")

    try {
      import spark.implicits._

      val ratings = Seq(
        (101, 1, 5.0),
        (101, 2, 4.5),
        (102, 1, 5.0),
        (102, 2, 4.0),
        (103, 1, 4.5),
        (103, 2, 5.0),
        (103, 3, 4.0),
        (104, 4, 5.0),
        (104, 5, 4.5)
      ).toDF("movieId", "userId", "rating")

      val features = MovieFeatures.build(ratings)

      val exact = ExactJaccard.compute(features)
        .collect()
        .map { row =>
          (
            row.getAs[Int]("movieId"),
            row.getAs[Int]("similarMovieId")
          ) -> row.getAs[Double]("similarity")
        }.toMap

      Seq(3, 5, 10).foreach { tables =>

        println(s"Testing MinHash with $tables hash tables")

        val result = LshJob.compute(
          features,
          numHashTables = tables,
          seed = 42L
        )

        val rows = result.collect()

        val pairs = rows.map { row =>
          (
            row.getAs[Int]("movieId"),
            row.getAs[Int]("similarMovieId")
          ) -> row.getAs[Double]("similarity")
        }.toMap

        // Identical movies must be found.
        assert(pairs.contains((101, 102)))
        assert(pairs((101, 102)) == 1.0)

        // No duplicate movie pairs.
        assert(pairs.size == rows.length)

        pairs.foreach { case ((a, b), score) =>

          // No self-pairs or reversed pairs.
          assert(a < b)

          // Valid similarity range.
          assert(score > 0.0 && score <= 1.0)

          // Compare with exact Jaccard.
          assert(
            math.abs(score - exact((a, b))) < 0.000001
          )
        }

        result.show(false)

        println(s"Passed with $tables hash tables")
      }

      // Empty input must return empty output.
      assert(LshJob.compute(features.limit(0)).isEmpty)

      // Invalid hash table count must be rejected.
      intercept[IllegalArgumentException] {
        LshJob.compute(features, numHashTables = 0)
      }

    } finally {
      spark.stop()
    }
  }
}
