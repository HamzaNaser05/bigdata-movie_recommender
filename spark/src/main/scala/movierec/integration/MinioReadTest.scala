package movierec.integration

import movierec.common.{AppConfig, JobTimer, RawDataReader, SparkSessionFactory}
import org.apache.spark.sql.functions._
import org.apache.spark.sql.{DataFrame, SparkSession}

/**
 * Phase 3 check: reads every raw file from MinIO through S3A with its explicit schema,
 * reports record counts, malformed rows and resulting data types.
 * All counts are distributed aggregations; no dataset is collected to the driver.
 */
object MinioReadTest {

  def main(args: Array[String]): Unit = {
    val appConfig = AppConfig.fromEnvironment()
    val spark     = SparkSessionFactory.create("MinioReadTest", appConfig)

    try {
      JobTimer.timed("MinioReadTest total") {
        reportRawFile("movies_enriched.jsonl", RawDataReader.readMoviesEnriched(spark, appConfig), "movieId")
        reportRawFile("links.csv", RawDataReader.readLinks(spark, appConfig), "movieId")
        reportRawFile("tags.csv", RawDataReader.readTags(spark, appConfig), "movieId")
        reportRawFile("ratings.csv", RawDataReader.readRatings(spark, appConfig), "movieId")
        reportValueChecks(spark, appConfig)
      }
    } finally spark.stop()
  }

  private def reportRawFile(fileName: String, rawRows: DataFrame, keyColumn: String): Unit =
    JobTimer.timed(s"read + count $fileName") {
      val wellFormedRows = RawDataReader.wellFormedRows(rawRows, keyColumn)
      val totalCount     = rawRows.count()
      val malformedCount = RawDataReader.malformedRows(rawRows, keyColumn).count()
      println(s"\n=== $fileName ===")
      println(f"total rows: $totalCount%,d | malformed rows: $malformedCount%,d | well-formed rows: ${totalCount - malformedCount}%,d")
      println(s"schema: ${wellFormedRows.schema.fields.map(field => s"${field.name}:${field.dataType.simpleString}").mkString(", ")}")
    }

  private def reportValueChecks(spark: SparkSession, appConfig: AppConfig): Unit = {
    val ratings = RawDataReader.wellFormedRows(RawDataReader.readRatings(spark, appConfig), "movieId")
    JobTimer.timed("ratings value ranges") {
      ratings.agg(
        min("rating").as("minRating"),
        max("rating").as("maxRating"),
        sum(when(col("rating") < 0.5 || col("rating") > 5.0, 1).otherwise(0)).as("outOfRangeRatings"),
        countDistinct("userId").as("distinctUsers"),
        countDistinct("movieId").as("distinctMovies"),
        min("timestamp").as("minTimestamp"),
        max("timestamp").as("maxTimestamp")
      ).show(truncate = false)
    }

    val links = RawDataReader.wellFormedRows(RawDataReader.readLinks(spark, appConfig), "movieId")
    JobTimer.timed("links imdbId leading zeros") {
      val imdbIdsWithLeadingZero = links.filter(col("imdbId").startsWith("0")).count()
      println(f"imdbId values with leading zero preserved as string: $imdbIdsWithLeadingZero%,d")
      links.show(3, truncate = false)
    }

    val tags = RawDataReader.wellFormedRows(RawDataReader.readTags(spark, appConfig), "movieId")
    JobTimer.timed("tags null/blank values") {
      val blankTagCount = tags.filter(col("tag").isNull || trim(col("tag")) === "").count()
      println(f"null or blank tags: $blankTagCount%,d")
    }
  }
}
