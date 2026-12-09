package movierec.transform

import org.apache.spark.sql.DataFrame
import org.apache.spark.sql.expressions.Window
import org.apache.spark.sql.functions._

/**
 * Batch analytics defined in docs/data-contracts.md:
 * genre_analytics (3.6), year_analytics (3.7) and movie_tags (3.8).
 */
object BatchAnalyticsTransformations {

  val MaxTagsPerMovie = 5

  // ---------------------------------------------------------------------------
  // Silver-layer cleaning
  // ---------------------------------------------------------------------------

  /** MovieLens ratings must be between 0.5 and 5.0. */
  def cleanRatings(ratings: DataFrame): DataFrame =
    ratings
      .filter(col("userId").isNotNull && col("movieId").isNotNull && col("rating").isNotNull)
      .filter(col("rating").between(0.5, 5.0))

  /** Trim, lowercase and drop empty / null tags. */
  def cleanTags(tags: DataFrame): DataFrame =
    tags
      .withColumn("tag", lower(trim(col("tag"))))
      .filter(col("movieId").isNotNull && col("tag").isNotNull && col("tag") =!= "")

  // ---------------------------------------------------------------------------
  // Gold-layer aggregations
  // ---------------------------------------------------------------------------

  /**
   * Per-movie rating totals. Aggregating ratings once per movie keeps the later joins small
   * (one row per movie instead of one row per rating) while the average stays exact:
   * averageRating = sum of individual ratings / number of individual ratings.
   */
  def movieRatingTotals(ratings: DataFrame): DataFrame =
    ratings
      .groupBy("movieId")
      .agg(
        count(lit(1)).as("movieRatingCount"),
        sum("rating").as("movieRatingSum")
      )

  /** Shared aggregation for genre and year analytics. */
  private def aggregateMoviesByKey(moviesWithKey: DataFrame, ratingTotals: DataFrame, keyColumn: String): DataFrame =
    moviesWithKey
      .join(ratingTotals, Seq("movieId"), "left")
      .groupBy(keyColumn)
      .agg(
        countDistinct("movieId").as("movieCount"),
        coalesce(sum("movieRatingCount"), lit(0L)).as("ratingCount"),
        sum("movieRatingSum").as("ratingSum")
      )
      .withColumn(
        "averageRating",
        // null when the key has no ratings (contract); also avoids division by zero
        when(col("ratingCount") > 0, col("ratingSum") / col("ratingCount")).otherwise(lit(null).cast("double"))
      )
      .select(
        col(keyColumn),
        col("movieCount").cast("long"),
        col("ratingCount").cast("long"),
        col("averageRating").cast("double")
      )

  /**
   * One row per genre. Movies with several genres count once in each genre,
   * so genre totals are not additive. Movies without genres are not counted.
   */
  def genreAnalytics(movies: DataFrame, ratingTotals: DataFrame): DataFrame = {
    val moviesByGenre = movies
      .select(col("movieId"), explode(col("genres")).as("genre"))
      .filter(col("genre").isNotNull && trim(col("genre")) =!= "")
      .distinct()

    aggregateMoviesByKey(moviesByGenre, ratingTotals, "genre")
  }

  /** One row per release year; movies without a known year are excluded. */
  def yearAnalytics(movies: DataFrame, ratingTotals: DataFrame): DataFrame = {
    val moviesWithYear = movies
      .filter(col("year").isNotNull)
      .select(col("movieId"), col("year").cast("int").as("year"))

    aggregateMoviesByKey(moviesWithYear, ratingTotals, "year")
  }

  /**
   * Top five tags per movie: sorted by frequency descending, alphabetical tie-break.
   * Output: movieId Int, tags Array<Struct<tag: String, count: Long>> in rank order.
   */
  def topMovieTags(cleanedTags: DataFrame, maxTagsPerMovie: Int = MaxTagsPerMovie): DataFrame = {
    val tagRankWithinMovie = Window
      .partitionBy("movieId")
      .orderBy(col("count").desc, col("tag").asc)

    cleanedTags
      .groupBy("movieId", "tag")
      .agg(count(lit(1)).as("count"))
      .withColumn("tagRank", row_number().over(tagRankWithinMovie))
      .filter(col("tagRank") <= maxTagsPerMovie)
      .groupBy("movieId")
      // collect_list has no guaranteed order: sort the structs by their first field (tagRank)
      .agg(sort_array(collect_list(struct(col("tagRank"), col("tag"), col("count")))).as("rankedTags"))
      .select(
        col("movieId").cast("int").as("movieId"),
        transform(col("rankedTags"), rankedTag =>
          struct(rankedTag.getField("tag").as("tag"), rankedTag.getField("count").cast("long").as("count"))
        ).as("tags")
      )
  }

  /** Adds the BSON Date timestamp required by every analytics document. */
  def withUpdatedAt(analyticsRows: DataFrame): DataFrame =
    analyticsRows.withColumn("updatedAt", current_timestamp())
}
