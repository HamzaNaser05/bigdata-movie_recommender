
package movierec.lsh

import movierec.common.AppConfig
import org.apache.spark.ml.linalg.Vectors
import org.apache.spark.sql.{DataFrame, SparkSession}
import org.apache.spark.sql.functions._

object MovieFeatures {

  val MinRating: Double = 4.0

  def load(
            spark: SparkSession,
            appConfig: AppConfig
          ): DataFrame = {

    val ratings = spark.read.parquet(
      appConfig.silverPath("ratings")
    )

    build(ratings)
  }

  def build(ratings: DataFrame): DataFrame = {

    val likedRatings = ratings
      .filter(
        col("rating") >= MinRating &&
          col("rating") <= 5.0 &&
          col("userId").isNotNull &&
          col("userId") > 0 &&
          col("movieId").isNotNull
      )
      .select("movieId", "userId")
      .dropDuplicates("movieId", "userId")

    val vectorSize = math.max(
      1,
      likedRatings
        .agg(coalesce(max("userId"), lit(0)))
        .first()
        .getInt(0)
    )

    val movieUsers = likedRatings
      .groupBy("movieId")
      .agg(
        sort_array(collect_set("userId")).as("userIds")
      )
      .withColumn("userCount", size(col("userIds")))

    val toSparseVector = udf((users: Seq[Int]) => {
      val indices = users.map(_ - 1).toArray
      val values = Array.fill(indices.length)(1.0)

      Vectors.sparse(vectorSize, indices, values)
    })

    movieUsers.withColumn(
      "features",
      toSparseVector(col("userIds"))
    )
  }
}
