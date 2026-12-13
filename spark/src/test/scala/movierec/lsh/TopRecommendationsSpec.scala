
package movierec.lsh

import org.apache.spark.sql.SparkSession
import org.apache.spark.sql.functions._
import org.scalatest.funsuite.AnyFunSuite

class TopRecommendationsSpec extends AnyFunSuite {

  test("TopRecommendations returns ranked top five movies") {

    val spark = SparkSession.builder()
      .appName("TopRecommendationsTest")
      .master("local[2]")
      .config("spark.ui.enabled", "false")
      .config("spark.sql.shuffle.partitions", "4")
      .getOrCreate()

    spark.sparkContext.setLogLevel("WARN")

    try {
      import spark.implicits._

      val similarities = Seq(
        (101, 102, 0.95),
        (101, 103, 0.88),
        (101, 104, 0.79),
        (101, 105, 0.71),
        (101, 106, 0.65),
        (101, 107, 0.42),
        (101, 108, 0.20),
        (101, 109, 0.0),
        (101, 101, 1.0),
        (101, 102, 0.90),
        (101, 110, 0.65)
      ).toDF(
        "movieId",
        "similarMovieId",
        "similarity"
      )

      val result = TopRecommendations.compute(
        similarities
      ).cache()

      try {

        result.orderBy(
          col("movieId"),
          col("rank")
        ).show(50, false)

        val movie101 = result
          .filter(col("movieId") === 101)
          .orderBy("rank")
          .collect()

        // Return exactly five recommendations.
        assert(movie101.length == 5)

        // Correct ranking and deterministic ties.
        val recommendedIds = movie101.map(
          _.getAs[Int]("similarMovieId")
        )

        assert(recommendedIds.sameElements(
          Array(102, 103, 104, 105, 106)
        ))

        // Keep the highest duplicate score.
        assert(
          movie101.head.getAs[Double]("similarity") == 0.95
        )

        // Correct rank values.
        assert(
          movie101.map(_.getAs[Int]("rank"))
            .sameElements(Array(1, 2, 3, 4, 5))
        )

        // Reverse recommendations must exist.
        assert(
          result.filter(
            col("movieId") === 102 &&
              col("similarMovieId") === 101
          ).count() == 1
        )

        // No self-recommendations.
        assert(
          result.filter(
            col("movieId") === col("similarMovieId")
          ).count() == 0
        )

        // No zero similarity recommendations.
        assert(
          result.filter(
            col("similarity") <= 0.0
          ).count() == 0
        )

        // Maximum five recommendations per movie.
        assert(
          result.groupBy("movieId")
            .count()
            .filter(col("count") > 5)
            .count() == 0
        )

        // No duplicate recommendation pairs.
        assert(
          result.groupBy("movieId", "similarMovieId")
            .count()
            .filter(col("count") > 1)
            .count() == 0
        )

        // Reject invalid Top K values.
        intercept[IllegalArgumentException] {
          TopRecommendations.compute(
            similarities,
            topK = 0
          )
        }

        println("TopRecommendations test passed successfully")

      } finally {
        result.unpersist()
      }

    } finally {
      spark.stop()
    }
  }
}
