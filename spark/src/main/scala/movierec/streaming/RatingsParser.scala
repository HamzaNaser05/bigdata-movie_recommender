package movierec.streaming

import org.apache.spark.sql.DataFrame
import org.apache.spark.sql.functions._
import org.apache.spark.sql.types._

object RatingsParser {

  val RatingSchema: StructType = StructType(Seq(
    StructField("userId",    IntegerType),
    StructField("movieId",   IntegerType),
    StructField("rating",    DoubleType),
    StructField("timestamp", LongType)
  ))

  def parseRatings(rawKafka: DataFrame): DataFrame =
    rawKafka
      .select(from_json(col("value").cast("string"), RatingSchema).as("data"))
      .select("data.*")

  def cleanRatings(ratings: DataFrame): DataFrame =
    ratings.filter(
      col("userId").isNotNull    && col("userId") > 0 &&
      col("movieId").isNotNull   && col("movieId") > 0 &&
      col("rating").isNotNull    && col("rating").between(0.5, 5.0) &&
      col("timestamp").isNotNull && col("timestamp") > 0
    )
}
