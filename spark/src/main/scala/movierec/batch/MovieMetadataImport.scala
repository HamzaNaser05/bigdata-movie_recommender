package movierec.batch

import movierec.common._
import movierec.transform.MovieMetadataTransformations
import org.apache.spark.sql.functions._
import org.apache.spark.storage.StorageLevel

/**
 * Imports raw/movies_enriched.jsonl into movierec.movies_metadata.
 *
 * Idempotent: documents are upserted by movieId (unique index uq_movie_id), so re-running
 * the job updates existing documents instead of creating duplicates.
 */
object MovieMetadataImport {

  def main(args: Array[String]): Unit = {
    val appConfig = AppConfig.fromEnvironment()
    val spark     = SparkSessionFactory.create("MovieMetadataImport", appConfig)

    try JobTimer.timed("MovieMetadataImport total") {
      val countsBeforeImport = MongoVerification.keyCounts(spark, MongoCollections.MoviesMetadata, "movieId")
      println(s"movies_metadata before import: $countsBeforeImport")

      val rawMovies        = RawDataReader.readMoviesEnriched(spark, appConfig)
      val malformedCount   = RawDataReader.malformedRows(rawMovies, "movieId").count()
      val normalizedMovies = MovieMetadataTransformations
        .normalizeMovies(RawDataReader.wellFormedRows(rawMovies, "movieId"))
        .persist(StorageLevel.MEMORY_AND_DISK)

      val rejectedMovies = MovieMetadataTransformations.rejectedMovies(normalizedMovies)
      val validMovies    = MovieMetadataTransformations.validMovies(normalizedMovies)
      val uniqueMovies   = validMovies.dropDuplicates("movieId")

      val normalizedCount = normalizedMovies.count()
      val rejectedCount   = rejectedMovies.count()
      val validCount      = validMovies.count()
      val uniqueCount     = uniqueMovies.count()

      println(f"source rows (well-formed): $normalizedCount%,d")
      println(f"malformed source rows:     $malformedCount%,d")
      println(f"rejected by contract rules: $rejectedCount%,d")
      println(f"duplicate movieIds dropped: ${validCount - uniqueCount}%,d")
      println(f"movies to upsert:          $uniqueCount%,d")
      if (rejectedCount > 0) rejectedMovies.show(20, truncate = false)

      printNormalizationReport(normalizedMovies)

      JobTimer.timed("upsert movies_metadata") {
        MongoIO.upsertByBusinessKey(uniqueMovies, MongoCollections.MoviesMetadata, Seq("movieId"))
      }

      val countsAfterImport = MongoVerification.keyCounts(spark, MongoCollections.MoviesMetadata, "movieId")
      println(s"movies_metadata after import:  $countsAfterImport")

      val sourceMovieIds = uniqueMovies.select("movieId")
      val storedMovieIds = MongoIO.readCollection(spark, MongoCollections.MoviesMetadata).select("movieId")
      val missingInMongo = sourceMovieIds.join(storedMovieIds, Seq("movieId"), "left_anti").count()
      println(f"source movieIds missing in MongoDB: $missingInMongo%,d")

      MongoVerification.printBsonTypeCounts(
        MongoCollections.MoviesMetadata,
        MongoVerification.bsonTypeCounts(spark, MongoCollections.MoviesMetadata, MovieMetadataTransformations.MovieMetadataColumns)
      )

      normalizedMovies.unpersist()

      require(!countsAfterImport.hasDuplicates, "duplicate movieId documents found in movies_metadata")
      require(missingInMongo == 0, s"$missingInMongo source movies were not stored")
      println("MovieMetadataImport: OK")
    } finally spark.stop()
  }

  /** How many values the contract rules normalized, computed in one distributed aggregation. */
  private def printNormalizationReport(normalizedMovies: org.apache.spark.sql.DataFrame): Unit = {
    def countWhere(condition: org.apache.spark.sql.Column) = sum(when(condition, 1).otherwise(0))

    normalizedMovies.agg(
      countWhere(col("title") === "").as("emptyTitles"),
      countWhere(size(col("genres")) === 0).as("emptyGenres"),
      countWhere(size(col("cast")) === 0).as("emptyCast"),
      countWhere(col("year").isNull).as("nullYear"),
      countWhere(col("tmdbId").isNull).as("nullTmdbId"),
      countWhere(col("overview").isNull).as("nullOverview"),
      countWhere(col("release_date").isNull).as("nullReleaseDate"),
      countWhere(col("vote_average").isNull).as("nullVoteAverage"),
      countWhere(col("poster_path").isNull).as("nullPosterPath"),
      countWhere(col("backdrop_path").isNull).as("nullBackdropPath")
    ).show(truncate = false)

    println("movies with an empty title (kept, flagged for review):")
    normalizedMovies.filter(col("title") === "").select("movieId", "title", "year", "tmdbId").show(truncate = false)
  }
}
