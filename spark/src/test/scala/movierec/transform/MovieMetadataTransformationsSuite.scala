package movierec.transform

import movierec.SparkTestSession
import movierec.common.RawSchemas
import org.apache.spark.sql.Row
import org.apache.spark.sql.types._
import org.scalatest.funsuite.AnyFunSuite

import java.sql.Timestamp
import java.time.Instant

class MovieMetadataTransformationsSuite extends AnyFunSuite with SparkTestSession {

  private val rawJsonLines = Seq(
    """{"movieId": 1, "title": "Toy Story", "genres": ["Animation", "Comedy"], "year": 1995, "tmdbId": 862, "overview": "Toys", "release_date": "1995-11-22", "vote_average": 7.99, "poster_path": "/p.jpg", "backdrop_path": "/b.jpg", "cast": ["Tom Hanks"]}""",
    """{"movieId": 2, "title": "", "genres": [], "year": null, "tmdbId": null, "overview": "  ", "release_date": "", "vote_average": null, "poster_path": null, "backdrop_path": "", "cast": null}""",
    """{"movieId": 3, "title": "Bad Date", "genres": null, "year": 2000, "tmdbId": 5, "overview": null, "release_date": "not-a-date", "vote_average": 11.5, "poster_path": null, "backdrop_path": null, "cast": []}"""
  )

  private def normalizedMovies = {
    import spark.implicits._
    val rawMovies = spark.read.schema(RawSchemas.MoviesEnriched).json(rawJsonLines.toDS())
      .drop(RawSchemas.CorruptRecordColumn)
    MovieMetadataTransformations.normalizeMovies(rawMovies)
  }

  test("output schema matches the movies_metadata BSON contract") {
    val fieldTypes = normalizedMovies.schema.fields.map(field => field.name -> field.dataType).toMap
    assert(normalizedMovies.columns.toSeq == MovieMetadataTransformations.MovieMetadataColumns)
    assert(fieldTypes("movieId") == IntegerType)
    assert(fieldTypes("year") == IntegerType)
    assert(fieldTypes("tmdbId") == IntegerType)
    assert(fieldTypes("vote_average") == DoubleType)
    assert(fieldTypes("release_date") == TimestampType)
    assert(fieldTypes("genres") == ArrayType(StringType, containsNull = true) ||
      fieldTypes("genres") == ArrayType(StringType, containsNull = false))
  }

  test("valid release_date becomes UTC midnight; blank and invalid dates become null") {
    val releaseDates = normalizedMovies.select("movieId", "release_date").collect()
      .map(row => row.getInt(0) -> Option(row.getTimestamp(1))).toMap
    assert(releaseDates(1).contains(Timestamp.from(Instant.parse("1995-11-22T00:00:00Z"))))
    assert(releaseDates(2).isEmpty)
    assert(releaseDates(3).isEmpty)
  }

  test("null arrays become empty arrays and blank strings become null") {
    val movieTwo = normalizedMovies.filter("movieId = 2").collect().head
    assert(movieTwo.getAs[scala.collection.Seq[String]]("cast").isEmpty)
    assert(movieTwo.getAs[scala.collection.Seq[String]]("genres").isEmpty)
    assert(movieTwo.isNullAt(movieTwo.fieldIndex("overview")))
    assert(movieTwo.isNullAt(movieTwo.fieldIndex("backdrop_path")))
    assert(movieTwo.getAs[String]("title") == "", "empty title is kept, not discarded")

    val movieThree = normalizedMovies.filter("movieId = 3").collect().head
    assert(movieThree.getAs[scala.collection.Seq[String]]("genres").isEmpty)
  }

  test("image paths stay relative TMDB paths") {
    val movieOne = normalizedMovies.filter("movieId = 1").collect().head
    assert(movieOne.getAs[String]("poster_path") == "/p.jpg")
    assert(movieOne.getAs[String]("backdrop_path") == "/b.jpg")
  }

  test("vote_average outside 0..10 is rejected; missing optional metadata is not") {
    val validMovieIds    = MovieMetadataTransformations.validMovies(normalizedMovies).select("movieId").collect().map(_.getInt(0)).toSet
    val rejectedMovieIds = MovieMetadataTransformations.rejectedMovies(normalizedMovies).select("movieId").collect().map(_.getInt(0)).toSet
    assert(validMovieIds == Set(1, 2))
    assert(rejectedMovieIds == Set(3))
  }

  test("blankToNull keeps non-blank values") {
    import org.apache.spark.sql.functions.col
    val values = spark.createDataFrame(
      spark.sparkContext.parallelize(Seq(Row("a"), Row(""), Row(" "), Row(null))),
      StructType(Seq(StructField("value", StringType)))
    ).select(MovieMetadataTransformations.blankToNull(col("value"))).collect().map(row => Option(row.getString(0)))
    assert(values.toSeq == Seq(Some("a"), None, None, None))
  }
}
