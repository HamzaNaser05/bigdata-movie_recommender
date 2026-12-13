package movierec.streaming

import org.apache.spark.sql.DataFrame
import org.apache.spark.sql.functions._

object WindowedRatings {

  val WindowDuration = "15 minutes"
  val SlideDuration  = "5 minutes"
  val WatermarkDelay = "10 minutes"

  def withEventTime(ratings: DataFrame): DataFrame =
    ratings.withColumn("eventTime", timestamp_seconds(col("timestamp")))

  def aggregate(ratings: DataFrame): DataFrame =
    ratings
      .withWatermark("eventTime", WatermarkDelay)
      .groupBy(
        window(col("eventTime"), WindowDuration, SlideDuration),
        col("movieId")
      )
      .agg(
        count(lit(1)).as("ratingCount"),
        avg(col("rating")).as("averageRating"),
        HyperLogLogAnalytics.approximateDistinctUsers()
      )
      .select(
        col("movieId"),
        col("window.start").as("windowStart"),
        col("window.end").as("windowEnd"),
        col("ratingCount"),
        col("averageRating"),
        col("approxDistinctUsers")
      )
}
