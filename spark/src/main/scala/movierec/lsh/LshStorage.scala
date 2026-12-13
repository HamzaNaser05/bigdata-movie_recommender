
package movierec.lsh

import movierec.common.{AppConfig, MongoIO}

import com.mongodb.client.MongoClients
import com.mongodb.client.model.Filters

import org.apache.spark.sql.{DataFrame, SaveMode, SparkSession}
import org.apache.spark.sql.functions._
import org.apache.spark.storage.StorageLevel

import java.sql.Timestamp
import java.util.Date

object LshStorage {

  val MovieSimilarities = "movie_similarities"
  val BenchmarkResults = "benchmark_results"

  // Prepare movie recommendations for storage.
  def prepareRecommendations(
                              recommendations: DataFrame,
                              generatedAt: Timestamp
                            ): DataFrame = {

    recommendations.select(
      col("movieId").cast("int").as("movieId"),

      col("similarMovieId")
        .cast("int")
        .as("similarMovieId"),

      col("similarity")
        .cast("double")
        .as("similarityScore"),

      col("rank").cast("int").as("rank"),

      lit(generatedAt).as("generatedAt")
    )
  }

  // Store the complete recommendation set.
  def writeRecommendations(
                            recommendations: DataFrame,
                            appConfig: AppConfig
                          ): Unit = {

    val generatedAt = new Timestamp(
      System.currentTimeMillis()
    )

    val rows = prepareRecommendations(
      recommendations,
      generatedAt
    ).persist(StorageLevel.MEMORY_AND_DISK)

    try {

      val rowCount = rows.count()

      require(
        rowCount > 0,
        "Refusing to publish empty recommendations"
      )

      println(s"Recommendations to publish: $rowCount")

      rows.write
        .mode(SaveMode.Overwrite)
        .parquet(
          appConfig.goldPath(MovieSimilarities)
        )

      MongoIO.upsertByBusinessKey(
        rows,
        MovieSimilarities,
        Seq("movieId", "similarMovieId")
      )

      removeStaleRecommendations(
        appConfig,
        generatedAt
      )

      println(
        "Movie recommendations stored successfully"
      )

    } finally {
      rows.unpersist(blocking = true)
    }
  }

  // Remove outdated movie recommendations.
  private def removeStaleRecommendations(
                                          appConfig: AppConfig,
                                          generatedAt: Timestamp
                                        ): Unit = {

    val client = MongoClients.create(
      appConfig.mongoUri
    )

    try {

      val collection = client
        .getDatabase(appConfig.mongoDatabase)
        .getCollection(MovieSimilarities)

      val result = collection.deleteMany(
        Filters.lt(
          "generatedAt",
          new Date(generatedAt.getTime)
        )
      )

      println(
        s"Stale recommendations removed: ${result.getDeletedCount}"
      )

    } finally {
      client.close()
    }
  }

  // Convert benchmark results into a Spark DataFrame.
  def prepareBenchmarkResults(
                               spark: SparkSession,
                               results: Seq[Benchmark.ExperimentResult]
                             ): DataFrame = {

    import spark.implicits._

    results.toDF()
  }

  // Store benchmark results in MongoDB and MinIO.
  def writeBenchmarkResults(
                             spark: SparkSession,
                             results: Seq[Benchmark.ExperimentResult],
                             appConfig: AppConfig
                           ): Unit = {

    require(
      results.nonEmpty,
      "Benchmark results must not be empty"
    )

    val rows = prepareBenchmarkResults(
      spark,
      results
    )

    // Store the latest LSH benchmark snapshot.
    rows.write
      .mode(SaveMode.Overwrite)
      .parquet(
        appConfig.goldPath("lsh_benchmark_results")
      )

    // Preserve previous benchmark experiments.
    MongoIO.upsertByBusinessKey(
      rows,
      BenchmarkResults,
      Seq("runId")
    )

    println(
      s"Benchmark results stored: ${results.size}"
    )
  }
}
