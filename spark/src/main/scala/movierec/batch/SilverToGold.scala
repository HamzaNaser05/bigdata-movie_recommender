package movierec.batch

import movierec.common.{AppConfig, JobTimer, SparkSessionFactory}
import movierec.transform.BatchAnalyticsTransformations
import org.apache.spark.sql.{DataFrame, SaveMode}
import org.apache.spark.storage.StorageLevel

/**
 * Silver -> Gold: computes the batch analytics stored in MongoDB.
 *
 * Gold tables (Parquet): genre_analytics, year_analytics, movie_tags.
 * Gold is derived data and is rewritten on every run.
 */
object SilverToGold {

  def main(args: Array[String]): Unit = {
    val appConfig = AppConfig.fromEnvironment()
    val spark     = SparkSessionFactory.create("SilverToGold", appConfig)

    try JobTimer.timed("SilverToGold total") {
      val silverMovies  = spark.read.parquet(appConfig.silverPath("movies"))
      val silverRatings = spark.read.parquet(appConfig.silverPath("ratings"))
      val silverTags    = spark.read.parquet(appConfig.silverPath("tags"))

      // Reused by genre and year analytics: one row per rated movie
      val ratingTotals = BatchAnalyticsTransformations
        .movieRatingTotals(silverRatings)
        .persist(StorageLevel.MEMORY_AND_DISK)

      writeGoldTable(BatchAnalyticsTransformations.genreAnalytics(silverMovies, ratingTotals), appConfig.goldPath("genre_analytics"), "genre_analytics")
      writeGoldTable(BatchAnalyticsTransformations.yearAnalytics(silverMovies, ratingTotals), appConfig.goldPath("year_analytics"), "year_analytics")
      writeGoldTable(BatchAnalyticsTransformations.topMovieTags(silverTags), appConfig.goldPath("movie_tags"), "movie_tags")

      ratingTotals.unpersist()

      Seq("genre_analytics", "year_analytics", "movie_tags").foreach { tableName =>
        val goldCount = spark.read.parquet(appConfig.goldPath(tableName)).count()
        println(f"gold/$tableName%-16s rows: $goldCount%,d")
      }
    } finally spark.stop()
  }

  private def writeGoldTable(goldRows: DataFrame, path: String, tableName: String): Unit =
    JobTimer.timed(s"write gold/$tableName") {
      goldRows.write.mode(SaveMode.Overwrite).parquet(path)
    }
}
