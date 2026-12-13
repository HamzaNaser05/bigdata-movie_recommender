
package movierec.lsh

import org.apache.spark.sql.DataFrame
import org.apache.spark.sql.expressions.Window
import org.apache.spark.sql.functions._

object TopRecommendations {

  val DefaultTopK: Int = 5

  def compute(
               similarities: DataFrame,
               topK: Int = DefaultTopK
             ): DataFrame = {

    require(topK > 0, "Top K must be positive")

    val validPairs = similarities
      .filter(
        col("movieId") =!= col("similarMovieId") &&
          col("similarity") > 0.0 &&
          col("similarity") <= 1.0
      )
      .select(
        "movieId",
        "similarMovieId",
        "similarity"
      )

    // Similarity works in both directions.
    val reversedPairs = validPairs.select(
      col("similarMovieId").as("movieId"),
      col("movieId").as("similarMovieId"),
      col("similarity")
    )

    val allPairs = validPairs
      .unionByName(reversedPairs)
      .groupBy("movieId", "similarMovieId")
      .agg(max("similarity").as("similarity"))

    // Rank recommendations independently for each movie.
    val rankingWindow = Window
      .partitionBy("movieId")
      .orderBy(
        col("similarity").desc,
        col("similarMovieId").asc
      )

    allPairs
      .withColumn(
        "rank",
        row_number().over(rankingWindow)
      )
      .filter(col("rank") <= topK)
      .select(
        "movieId",
        "similarMovieId",
        "similarity",
        "rank"
      )
  }
}
