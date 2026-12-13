
package movierec.lsh

import org.apache.spark.sql.DataFrame
import org.apache.spark.sql.functions._

object ExactJaccard {

  // Calculate exact Jaccard similarity between two sets.
  def similarity(
                  setA: Set[Int],
                  setB: Set[Int]
                ): Double = {

    val intersection = setA.intersect(setB).size
    val union = setA.union(setB).size

    if (union == 0) {
      0.0
    } else {
      intersection.toDouble / union.toDouble
    }
  }

  // Calculate exact similarity between unique movie pairs.
  // Intended for controlled benchmark datasets.
  def compute(movieFeatures: DataFrame): DataFrame = {

    val left = movieFeatures
      .select("movieId", "userIds")
      .alias("a")

    val right = movieFeatures
      .select("movieId", "userIds")
      .alias("b")

    left.crossJoin(right)
      .filter(col("a.movieId") < col("b.movieId"))
      .select(
        col("a.movieId").as("movieId"),
        col("b.movieId").as("similarMovieId"),

        size(
          array_intersect(
            col("a.userIds"),
            col("b.userIds")
          )
        ).as("intersection"),

        size(
          array_union(
            col("a.userIds"),
            col("b.userIds")
          )
        ).as("union")
      )
      .withColumn(
        "similarity",
        when(col("union") > 0,
          col("intersection").cast("double") /
            col("union").cast("double")
        ).otherwise(lit(0.0))
      )
      .select(
        "movieId",
        "similarMovieId",
        "similarity"
      )
  }
}
