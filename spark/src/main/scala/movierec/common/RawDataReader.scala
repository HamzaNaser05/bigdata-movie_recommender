package movierec.common

import org.apache.spark.sql.functions.col
import org.apache.spark.sql.{DataFrame, SparkSession}

/**
 * Reads the raw MovieLens / TMDB files from MinIO with explicit schemas.
 *
 * Malformed lines are kept in PERMISSIVE mode with the raw text in `_corrupt_record`,
 * so they can be counted and excluded instead of failing the whole job.
 * Nothing is collected to the driver: all reads are distributed.
 */
object RawDataReader {

  val MoviesEnrichedFile = "movies_enriched.jsonl"
  val RatingsFile        = "ratings.csv"
  val TagsFile           = "tags.csv"
  val LinksFile          = "links.csv"

  def readMoviesEnriched(spark: SparkSession, appConfig: AppConfig): DataFrame =
    spark.read
      .schema(RawSchemas.MoviesEnriched)
      .option("mode", "PERMISSIVE")
      .option("columnNameOfCorruptRecord", RawSchemas.CorruptRecordColumn)
      .json(appConfig.rawPath(MoviesEnrichedFile))

  def readRatings(spark: SparkSession, appConfig: AppConfig): DataFrame =
    readCsv(spark, appConfig.rawPath(RatingsFile), RawSchemas.Ratings)

  def readTags(spark: SparkSession, appConfig: AppConfig): DataFrame =
    readCsv(spark, appConfig.rawPath(TagsFile), RawSchemas.Tags)

  def readLinks(spark: SparkSession, appConfig: AppConfig): DataFrame =
    readCsv(spark, appConfig.rawPath(LinksFile), RawSchemas.Links)

  private def readCsv(spark: SparkSession, path: String, schema: org.apache.spark.sql.types.StructType): DataFrame =
    spark.read
      .schema(schema)
      .option("header", "true")
      .option("mode", "PERMISSIVE")
      .option("columnNameOfCorruptRecord", RawSchemas.CorruptRecordColumn)
      // tags contain quoted values with commas
      .option("quote", "\"")
      .option("escape", "\"")
      .csv(path)

  /** Rows that could not be parsed, or whose key column is missing. */
  def malformedRows(rawRows: DataFrame, keyColumn: String): DataFrame =
    rawRows.filter(col(RawSchemas.CorruptRecordColumn).isNotNull || col(keyColumn).isNull)

  /** Parsed rows without the bookkeeping column. */
  def wellFormedRows(rawRows: DataFrame, keyColumn: String): DataFrame =
    rawRows
      .filter(col(RawSchemas.CorruptRecordColumn).isNull && col(keyColumn).isNotNull)
      .drop(RawSchemas.CorruptRecordColumn)
}
