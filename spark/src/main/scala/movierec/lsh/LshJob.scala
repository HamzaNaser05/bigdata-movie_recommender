
package movierec.lsh

import movierec.common.{AppConfig, SparkSessionFactory}

import org.apache.spark.ml.feature.MinHashLSH
import org.apache.spark.sql.DataFrame
import org.apache.spark.sql.functions._
import org.apache.spark.storage.StorageLevel

object LshJob {

  val DefaultHashTables: Int = 5
  val DefaultSeed: Long = 42L

  def compute(
               movieFeatures: DataFrame,
               numHashTables: Int = DefaultHashTables,
               seed: Long = DefaultSeed
             ): DataFrame = {

    require(
      numHashTables > 0,
      "Number of hash tables must be positive"
    )

    val input = movieFeatures
      .select("movieId", "features")

    if (input.isEmpty) {
      return input.select(
        col("movieId"),
        col("movieId").as("similarMovieId"),
        lit(0.0).as("similarity")
      )
    }

    val minHash = new MinHashLSH()
      .setInputCol("features")
      .setOutputCol("hashes")
      .setNumHashTables(numHashTables)
      .setSeed(seed)

    val model = minHash.fit(input)

    val hashedMovies = model.transform(input)

    val similarPairs = model.approxSimilarityJoin(
      hashedMovies,
      hashedMovies,
      1.0,
      "jaccardDistance"
    )

    similarPairs
      .filter(
        col("datasetA.movieId") <
          col("datasetB.movieId")
      )
      .select(
        col("datasetA.movieId").as("movieId"),
        col("datasetB.movieId").as("similarMovieId"),
        (lit(1.0) - col("jaccardDistance"))
          .as("similarity")
      )
      .dropDuplicates("movieId", "similarMovieId")
  }

  def main(args: Array[String]): Unit = {

    val appConfig = AppConfig.fromEnvironment()

    val spark = SparkSessionFactory.create(
      "MovieRecommender-LSH",
      appConfig
    )

    try {

      println("Loading silver ratings from MinIO...")

      val features = MovieFeatures
        .load(spark, appConfig)
        .persist(StorageLevel.MEMORY_AND_DISK)

      try {

        val movieCount = features.count()

        println(s"Movies loaded: $movieCount")

        require(
          movieCount >= 2,
          "At least two movies are required"
        )

        println("Running MinHash LSH...")

        val similarities = compute(
          features,
          numHashTables = DefaultHashTables,
          seed = DefaultSeed
        )

        println("Generating Top 5 recommendations...")

        val recommendations =
          TopRecommendations.compute(
            similarities,
            topK = 5
          )

        LshStorage.writeRecommendations(
          recommendations,
          appConfig
        )

        println("LSH job completed successfully")

      } finally {
        features.unpersist(blocking = true)
      }

    } finally {
      spark.stop()
    }
  }
}
