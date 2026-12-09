package movierec.batch

import movierec.common._
import movierec.transform.BatchAnalyticsTransformations
import org.apache.spark.sql.SparkSession
import org.apache.spark.sql.functions._

/**
 * Gold -> MongoDB: upserts the batch analytics into their collections.
 *
 * | gold table      | collection      | business key |
 * |-----------------|-----------------|--------------|
 * | genre_analytics | genre_analytics | genre        |
 * | year_analytics  | year_analytics  | year         |
 * | movie_tags      | movie_tags      | movieId      |
 *
 * Upserts are idempotent: re-running replaces the document for each key, keeping its _id.
 */
object Analytics {

  private final case class AnalyticsTarget(goldTable: String, collectionName: String, businessKey: String)

  private val analyticsTargets = Seq(
    AnalyticsTarget("genre_analytics", MongoCollections.GenreAnalytics, "genre"),
    AnalyticsTarget("year_analytics", MongoCollections.YearAnalytics, "year"),
    AnalyticsTarget("movie_tags", MongoCollections.MovieTags, "movieId")
  )

  def main(args: Array[String]): Unit = {
    val appConfig = AppConfig.fromEnvironment()
    val spark     = SparkSessionFactory.create("Analytics", appConfig)

    try JobTimer.timed("Analytics total") {
      analyticsTargets.foreach(target => publishGoldTable(spark, appConfig, target))
    } finally spark.stop()
  }

  private def publishGoldTable(spark: SparkSession, appConfig: AppConfig, target: AnalyticsTarget): Unit = {
    val goldRows       = spark.read.parquet(appConfig.goldPath(target.goldTable))
    val analyticsRows  = BatchAnalyticsTransformations.withUpdatedAt(goldRows)
    val countsBefore   = MongoVerification.keyCounts(spark, target.collectionName, target.businessKey)
    val goldRowCount   = goldRows.count()
    val rejectedRows   = analyticsRows.filter(not(isValidForCollection(target.collectionName)))
    val rejectedCount  = rejectedRows.count()

    if (rejectedCount > 0) {
      println(f"[${target.collectionName}] $rejectedCount%,d rows violate the collection validator:")
      rejectedRows.show(20, truncate = false)
    }

    JobTimer.timed(s"upsert ${target.collectionName}") {
      MongoIO.upsertByBusinessKey(
        analyticsRows.filter(isValidForCollection(target.collectionName)),
        target.collectionName,
        Seq(target.businessKey)
      )
    }

    val countsAfter = MongoVerification.keyCounts(spark, target.collectionName, target.businessKey)
    println(f"[${target.collectionName}] gold rows: $goldRowCount%,d | rejected: $rejectedCount%,d | " +
      s"before: $countsBefore | after: $countsAfter")
    require(!countsAfter.hasDuplicates, s"duplicate ${target.businessKey} documents in ${target.collectionName}")
  }

  /** Mirrors the $jsonSchema rules in infra/mongo/init_mongo_indexes.js so bad rows are reported, not failed. */
  private def isValidForCollection(collectionName: String) = {
    val averageRatingInRange = col("averageRating").isNull || col("averageRating").between(0.5, 5.0)
    val countsNonNegative    = col("movieCount") >= 0 && col("ratingCount") >= 0

    collectionName match {
      case MongoCollections.GenreAnalytics =>
        col("genre").isNotNull && length(col("genre")) >= 1 && countsNonNegative && averageRatingInRange
      case MongoCollections.YearAnalytics =>
        col("year").isNotNull && countsNonNegative && averageRatingInRange
      case MongoCollections.MovieTags =>
        col("movieId") >= 1 && size(col("tags")).between(0, BatchAnalyticsTransformations.MaxTagsPerMovie) &&
          forall(col("tags"), movieTag => length(movieTag.getField("tag")) >= 1 && movieTag.getField("count") >= 1)
    }
  }
}
