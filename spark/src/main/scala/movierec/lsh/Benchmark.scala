
package movierec.lsh

import movierec.common.{AppConfig, SparkSessionFactory}

import org.apache.spark.sql.DataFrame
import org.apache.spark.sql.functions._
import org.apache.spark.storage.StorageLevel

import java.sql.Timestamp
import java.util.UUID

object Benchmark {

  val HashTableOptions: Seq[Int] = Seq(3, 5, 10)
  val DefaultTopK: Int = 5
  val DefaultSampleSize: Int = 500

  final case class QualityMetrics(
                                   evaluatedMovies: Long,
                                   precisionAtK: Double,
                                   recallAtK: Double
                                 )

  final case class ExperimentParameters(
                                         numHashTables: Int
                                       )

  final case class ExperimentMetrics(
                                      precision: Double,
                                      recall: Double,
                                      exactRuntimeMs: Long,
                                      approximateRuntimeMs: Long
                                    )

  final case class ExperimentResult(
                                     runId: String,
                                     algorithm: String,
                                     datasetSize: Long,
                                     parameters: ExperimentParameters,
                                     metrics: ExperimentMetrics,
                                     createdAt: Timestamp
                                   )

  // Evaluate recommendation quality.
  def evaluate(
                exactTop: DataFrame,
                approximateTop: DataFrame,
                topK: Int = DefaultTopK
              ): QualityMetrics = {

    require(topK > 0, "Top K must be positive")

    val exact = exactTop
      .filter(col("rank").between(1, topK))
      .select("movieId", "similarMovieId")
      .distinct()

    val approximate = approximateTop
      .filter(col("rank").between(1, topK))
      .select("movieId", "similarMovieId")
      .distinct()

    val expectedCounts = exact
      .groupBy("movieId")
      .agg(count(lit(1)).as("expectedCount"))

    val hitCounts = exact
      .join(
        approximate,
        Seq("movieId", "similarMovieId"),
        "inner"
      )
      .groupBy("movieId")
      .agg(count(lit(1)).as("hitCount"))

    val perMovie = expectedCounts
      .join(hitCounts, Seq("movieId"), "left")
      .withColumn(
        "hitCount",
        coalesce(col("hitCount"), lit(0L))
      )
      .withColumn(
        "precision",
        col("hitCount").cast("double") / lit(topK)
      )
      .withColumn(
        "recall",
        col("hitCount").cast("double") /
          col("expectedCount").cast("double")
      )

    val summary = perMovie
      .agg(
        count(lit(1)).as("evaluatedMovies"),
        coalesce(
          avg("precision"),
          lit(0.0)
        ).as("precisionAtK"),
        coalesce(
          avg("recall"),
          lit(0.0)
        ).as("recallAtK")
      )
      .first()

    QualityMetrics(
      evaluatedMovies =
        summary.getAs[Long]("evaluatedMovies"),
      precisionAtK =
        summary.getAs[Double]("precisionAtK"),
      recallAtK =
        summary.getAs[Double]("recallAtK")
    )
  }

  // Measure execution time.
  private def timedTop(
                        calculation: => DataFrame
                      ): (DataFrame, Long) = {

    val start = System.nanoTime()

    val result = calculation.persist(
      StorageLevel.MEMORY_AND_DISK
    )

    try {

      result.count()

      val elapsedMs =
        (System.nanoTime() - start) / 1000000L

      (result, elapsedMs)

    } catch {
      case scala.util.control.NonFatal(error) =>
        result.unpersist()
        throw error
    }
  }

  // Run Exact Jaccard and MinHash experiments.
  def run(
           movieFeatures: DataFrame,
           sampleSize: Int = DefaultSampleSize,
           topK: Int = DefaultTopK,
           seed: Long = 42L
         ): Seq[ExperimentResult] = {

    require(
      sampleSize >= 2,
      "Sample size must be at least two"
    )

    require(
      topK > 0,
      "Top K must be positive"
    )

    val sample = movieFeatures
      .orderBy(
        xxhash64(col("movieId"), lit(seed)),
        col("movieId")
      )
      .limit(sampleSize)
      .persist(StorageLevel.MEMORY_AND_DISK)

    try {

      val datasetSize = sample.count()

      require(
        datasetSize >= 2,
        "At least two movies are required"
      )

      println(
        s"Benchmark sample size: $datasetSize movies"
      )

      val (exactTop, exactRuntimeMs) = timedTop {

        TopRecommendations.compute(
          ExactJaccard.compute(sample),
          topK
        )
      }

      try {

        println(
          s"Exact runtime: $exactRuntimeMs ms"
        )

        HashTableOptions.map { tables =>

          val (
            approximateTop,
            approximateRuntimeMs
          ) = timedTop {

            TopRecommendations.compute(
              LshJob.compute(
                sample,
                numHashTables = tables,
                seed = seed
              ),
              topK
            )
          }

          try {

            val quality = evaluate(
              exactTop,
              approximateTop,
              topK
            )

            println(s"Hash tables: $tables")

            println(
              s"Evaluated movies: ${quality.evaluatedMovies}"
            )

            println(
              s"Precision: ${quality.precisionAtK}"
            )

            println(
              s"Recall: ${quality.recallAtK}"
            )

            println(
              s"Runtime: $approximateRuntimeMs ms"
            )

            ExperimentResult(
              runId = s"lsh-${UUID.randomUUID()}",
              algorithm = "MinHashLSH",
              datasetSize = datasetSize,

              parameters = ExperimentParameters(
                numHashTables = tables
              ),

              metrics = ExperimentMetrics(
                precision = quality.precisionAtK,
                recall = quality.recallAtK,
                exactRuntimeMs = exactRuntimeMs,
                approximateRuntimeMs =
                  approximateRuntimeMs
              ),

              createdAt = new Timestamp(
                System.currentTimeMillis()
              )
            )

          } finally {
            approximateTop.unpersist(
              blocking = true
            )
          }
        }

      } finally {
        exactTop.unpersist(blocking = true)
      }

    } finally {
      sample.unpersist(blocking = true)
    }
  }

  // Run the benchmark on real MovieLens data.
  def main(args: Array[String]): Unit = {

    val appConfig = AppConfig.fromEnvironment()

    val spark = SparkSessionFactory.create(
      "MovieRecommender-Benchmark",
      appConfig
    )

    try {

      println("Loading movie features for benchmark...")

      val features = MovieFeatures.load(
        spark,
        appConfig
      )

      val results = run(
        features,
        sampleSize = DefaultSampleSize,
        topK = DefaultTopK,
        seed = 42L
      )

      LshStorage.writeBenchmarkResults(
        spark,
        results,
        appConfig
      )

      println("Benchmark job completed successfully")

    } finally {
      spark.stop()
    }
  }
}
