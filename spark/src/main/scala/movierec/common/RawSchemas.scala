package movierec.common

import org.apache.spark.sql.types._

/** Explicit schemas for the immutable raw files in s3a://<bucket>/raw/. */
object RawSchemas {

  val CorruptRecordColumn = "_corrupt_record"

  val MoviesEnriched: StructType = StructType(Seq(
    StructField("movieId", IntegerType),
    StructField("title", StringType),
    StructField("genres", ArrayType(StringType)),
    StructField("year", IntegerType),
    StructField("tmdbId", IntegerType),
    StructField("overview", StringType),
    StructField("release_date", StringType),
    StructField("vote_average", DoubleType),
    StructField("poster_path", StringType),
    StructField("backdrop_path", StringType),
    StructField("cast", ArrayType(StringType)),
    StructField(CorruptRecordColumn, StringType)
  ))

  val Ratings: StructType = StructType(Seq(
    StructField("userId", IntegerType),
    StructField("movieId", IntegerType),
    StructField("rating", DoubleType),
    StructField("timestamp", LongType),
    StructField(CorruptRecordColumn, StringType)
  ))

  val Tags: StructType = StructType(Seq(
    StructField("userId", IntegerType),
    StructField("movieId", IntegerType),
    StructField("tag", StringType),
    StructField("timestamp", LongType),
    StructField(CorruptRecordColumn, StringType)
  ))

  // imdbId stays a string to keep leading zeros (data contract, section 1)
  val Links: StructType = StructType(Seq(
    StructField("movieId", IntegerType),
    StructField("imdbId", StringType),
    StructField("tmdbId", IntegerType),
    StructField(CorruptRecordColumn, StringType)
  ))
}
