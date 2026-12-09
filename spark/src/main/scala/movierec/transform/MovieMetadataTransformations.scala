package movierec.transform

import org.apache.spark.sql.functions._
import org.apache.spark.sql.{Column, DataFrame}

/**
 * Normalizes movies_enriched.jsonl rows into the movies_metadata contract
 * (docs/data-contracts.md, section 3.1).
 */
object MovieMetadataTransformations {

  /** Field order of a movies_metadata document. */
  val MovieMetadataColumns: Seq[String] = Seq(
    "movieId", "title", "genres", "year", "tmdbId", "overview", "release_date",
    "vote_average", "poster_path", "backdrop_path", "cast"
  )

  private val emptyStringArray: Column = typedLit(Seq.empty[String])

  /** Blank or whitespace-only strings become null. */
  def blankToNull(column: Column): Column =
    when(trim(column) === "", lit(null).cast("string")).otherwise(column)

  /** Null arrays become empty arrays; null elements are removed. */
  def nullSafeStringArray(column: Column): Column =
    array_compact(coalesce(column, emptyStringArray))

  /**
   * Applies the contract rules:
   *  - movieId, year, tmdbId stay Int32; vote_average stays Double.
   *  - genres and cast are string arrays, never null.
   *  - blank overview / poster_path / backdrop_path / release_date become null.
   *  - release_date "yyyy-MM-dd" becomes a UTC timestamp (written as BSON Date);
   *    unparseable dates become null instead of failing the job.
   *  - image paths remain relative TMDB paths (no URL prefix is added).
   *  - title is kept as-is (one source movie has an empty title; it is not discarded).
   */
  def normalizeMovies(rawMovies: DataFrame): DataFrame = {
    val releaseDateText = blankToNull(col("release_date"))

    rawMovies.select(
      col("movieId").cast("int").as("movieId"),
      col("title"),
      nullSafeStringArray(col("genres")).as("genres"),
      col("year").cast("int").as("year"),
      col("tmdbId").cast("int").as("tmdbId"),
      blankToNull(col("overview")).as("overview"),
      try_to_timestamp(releaseDateText, lit("yyyy-MM-dd")).as("release_date"),
      col("vote_average").cast("double").as("vote_average"),
      blankToNull(col("poster_path")).as("poster_path"),
      blankToNull(col("backdrop_path")).as("backdrop_path"),
      nullSafeStringArray(col("cast")).as("cast")
    )
  }

  /** Rows that satisfy the movies_metadata validator; the rest are rejected. */
  val isValidMovie: Column =
    col("movieId").isNotNull && col("movieId") > 0 &&
      col("title").isNotNull &&
      (col("vote_average").isNull || col("vote_average").between(0.0, 10.0))

  def validMovies(normalizedMovies: DataFrame): DataFrame =
    normalizedMovies.filter(isValidMovie)

  def rejectedMovies(normalizedMovies: DataFrame): DataFrame =
    normalizedMovies.filter(not(isValidMovie))
}
