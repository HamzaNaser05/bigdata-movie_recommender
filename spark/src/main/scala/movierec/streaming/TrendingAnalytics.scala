
package movierec.streaming

import org.apache.spark.sql.DataFrame
import org.apache.spark.sql.expressions.Window
import org.apache.spark.sql.functions._

object TrendingAnalytics {

  val DefaultTopN: Int = 10

  val DefaultMinRatingCount: Long = 50L

  val DefaultMinAverageRating: Double = 4.0

  def topTrendingMovies(
                         windowedStats: DataFrame,
                         topN: Int = DefaultTopN
                       ): DataFrame = {

    require(
      topN > 0,
      "topN must be greater than zero"
    )

    val rankingWindow = Window
      .partitionBy("windowStart", "windowEnd")
      .orderBy(
        col("ratingCount").desc,
        col("averageRating").desc,
        col("movieId").asc
      )

    windowedStats
      .withColumn(
        "rank",
        row_number().over(rankingWindow)
      )
      .filter(col("rank") <= topN)
  }

  def detectTrendingAlerts(
                            windowedStats: DataFrame,
                            minRatingCount: Long = DefaultMinRatingCount,
                            minAverageRating: Double = DefaultMinAverageRating
                          ): DataFrame = {

    require(
      minRatingCount >= 0L,
      "Minimum rating count cannot be negative"
    )

    require(
      minAverageRating >= 0.5 &&
        minAverageRating <= 5.0,
      "Minimum average rating must be between 0.5 and 5.0"
    )

    windowedStats
      .filter(
        col("ratingCount") > minRatingCount &&
          col("averageRating") >= minAverageRating
      )
      .select(
        col("movieId"),
        col("windowStart"),
        col("windowEnd"),
        col("ratingCount"),
        col("averageRating")
      )
  }
}
