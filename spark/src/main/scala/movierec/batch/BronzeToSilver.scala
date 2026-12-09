package movierec.batch

import movierec.common.{AppConfig, JobTimer, RawDataReader, SparkSessionFactory}
import movierec.transform.{BatchAnalyticsTransformations, MovieMetadataTransformations}
import org.apache.spark.sql.{DataFrame, SaveMode}

/**
 * Bronze (s3a://<bucket>/raw, immutable) -> Silver (s3a://<bucket>/silver, cleaned Parquet).
 *
 * Silver tables: movies, ratings, tags, links. Raw files are never modified.
 * Silver is derived data and is rewritten on every run.
 */
object BronzeToSilver {

  def main(args: Array[String]): Unit = {
    val appConfig = AppConfig.fromEnvironment()
    val spark     = SparkSessionFactory.create("BronzeToSilver", appConfig)

    try JobTimer.timed("BronzeToSilver total") {
      val rawMovies  = RawDataReader.readMoviesEnriched(spark, appConfig)
      val rawRatings = RawDataReader.readRatings(spark, appConfig)
      val rawTags    = RawDataReader.readTags(spark, appConfig)
      val rawLinks   = RawDataReader.readLinks(spark, appConfig)

      val silverMovies = MovieMetadataTransformations.validMovies(
        MovieMetadataTransformations.normalizeMovies(RawDataReader.wellFormedRows(rawMovies, "movieId"))
      ).dropDuplicates("movieId")
      val silverRatings = BatchAnalyticsTransformations.cleanRatings(RawDataReader.wellFormedRows(rawRatings, "movieId"))
      val silverTags    = BatchAnalyticsTransformations.cleanTags(RawDataReader.wellFormedRows(rawTags, "movieId"))
      val silverLinks   = RawDataReader.wellFormedRows(rawLinks, "movieId").dropDuplicates("movieId")

      writeSilverTable(silverMovies, appConfig.silverPath("movies"), "movies")
      writeSilverTable(silverRatings, appConfig.silverPath("ratings"), "ratings")
      writeSilverTable(silverTags, appConfig.silverPath("tags"), "tags")
      writeSilverTable(silverLinks, appConfig.silverPath("links"), "links")

      // Record counts: read back from Parquet (cheap metadata-backed counts)
      Seq(
        ("movies", rawMovies, "movieId"), ("ratings", rawRatings, "movieId"),
        ("tags", rawTags, "movieId"), ("links", rawLinks, "movieId")
      ).foreach { case (tableName, rawRows, _) =>
        val rawCount    = rawRows.count()
        val silverCount = spark.read.parquet(appConfig.silverPath(tableName)).count()
        println(f"silver/$tableName%-8s raw rows: $rawCount%,12d | silver rows: $silverCount%,12d | dropped: ${rawCount - silverCount}%,d")
      }
    } finally spark.stop()
  }

  private def writeSilverTable(silverRows: DataFrame, path: String, tableName: String): Unit =
    JobTimer.timed(s"write silver/$tableName") {
      silverRows.write.mode(SaveMode.Overwrite).parquet(path)
    }
}
