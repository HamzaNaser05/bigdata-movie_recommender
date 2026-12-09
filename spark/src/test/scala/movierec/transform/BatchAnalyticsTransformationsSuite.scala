package movierec.transform

import movierec.SparkTestSession
import org.apache.spark.sql.types.{IntegerType, LongType}
import org.scalatest.funsuite.AnyFunSuite

// Test fixtures live outside the suite class so Spark can generate encoders for them
final case class TestMovie(movieId: Int, genres: Seq[String], year: Option[Int])
final case class TestRating(userId: Int, movieId: Int, rating: Double, timestamp: Long)
final case class TestTag(userId: Int, movieId: Int, tag: String, timestamp: Long)

class BatchAnalyticsTransformationsSuite extends AnyFunSuite with SparkTestSession {

  private def movies = {
    import spark.implicits._
    Seq(
      TestMovie(1, Seq("Comedy", "Drama"), Some(1995)),
      TestMovie(2, Seq("Comedy"), Some(1995)),
      TestMovie(3, Seq("Horror"), None),       // no year -> excluded from year analytics
      TestMovie(4, Seq.empty, Some(2000))      // no genres, no ratings
    ).toDF()
  }

  private def ratings = {
    import spark.implicits._
    Seq(
      TestRating(10, 1, 4.0, 1L), TestRating(11, 1, 5.0, 2L),
      TestRating(10, 2, 2.0, 3L),
      TestRating(12, 3, 3.0, 4L),
      TestRating(13, 2, 9.0, 5L) // out of range -> removed by cleanRatings
    ).toDF()
  }

  private def ratingTotals = BatchAnalyticsTransformations.movieRatingTotals(BatchAnalyticsTransformations.cleanRatings(ratings))

  test("cleanRatings keeps only ratings between 0.5 and 5.0") {
    assert(BatchAnalyticsTransformations.cleanRatings(ratings).count() == 4)
  }

  test("genre analytics: distinct movies, individual-rating average, non-additive totals") {
    val genreRows = BatchAnalyticsTransformations.genreAnalytics(movies, ratingTotals)
      .collect().map(row => row.getAs[String]("genre") -> row).toMap

    assert(genreRows.keySet == Set("Comedy", "Drama", "Horror"))
    assert(genreRows("Comedy").getAs[Long]("movieCount") == 2L)
    assert(genreRows("Comedy").getAs[Long]("ratingCount") == 3L)
    assert(math.abs(genreRows("Comedy").getAs[Double]("averageRating") - (4.0 + 5.0 + 2.0) / 3) < 1e-9)
    assert(genreRows("Drama").getAs[Long]("ratingCount") == 2L)
  }

  test("year analytics: excludes unknown years and gives null average without ratings") {
    val yearAnalytics = BatchAnalyticsTransformations.yearAnalytics(movies, ratingTotals)
    assert(yearAnalytics.schema("year").dataType == IntegerType)
    assert(yearAnalytics.schema("movieCount").dataType == LongType)
    assert(yearAnalytics.schema("ratingCount").dataType == LongType)

    val yearRows = yearAnalytics.collect().map(row => row.getAs[Int]("year") -> row).toMap
    assert(yearRows.keySet == Set(1995, 2000))
    assert(yearRows(1995).getAs[Long]("movieCount") == 2L)
    assert(yearRows(2000).getAs[Long]("ratingCount") == 0L)
    assert(yearRows(2000).isNullAt(yearRows(2000).fieldIndex("averageRating")))
  }

  test("top movie tags: normalized, max five, frequency desc then alphabetical") {
    import spark.implicits._
    val rawTags = Seq(
      TestTag(1, 1, " Funny ", 1L), TestTag(2, 1, "funny", 1L), TestTag(3, 1, "FUNNY", 1L),
      TestTag(1, 1, "pixar", 1L), TestTag(2, 1, "Pixar", 1L),
      TestTag(1, 1, "zebra", 1L), TestTag(2, 1, "zebra", 1L),
      TestTag(1, 1, "alpha", 1L), TestTag(1, 1, "beta", 1L), TestTag(1, 1, "gamma", 1L),
      TestTag(1, 1, "   ", 1L), TestTag(1, 1, null, 1L),
      TestTag(1, 2, "solo", 1L)
    ).toDF()

    val topTags = BatchAnalyticsTransformations.topMovieTags(BatchAnalyticsTransformations.cleanTags(rawTags))
      .collect().map(row => row.getAs[Int]("movieId") -> row.getAs[scala.collection.Seq[org.apache.spark.sql.Row]]("tags")).toMap

    val movieOneTags = topTags(1).map(tagRow => tagRow.getAs[String]("tag") -> tagRow.getAs[Long]("count"))
    assert(movieOneTags == Seq("funny" -> 3L, "pixar" -> 2L, "zebra" -> 2L, "alpha" -> 1L, "beta" -> 1L))
    assert(topTags(2).map(_.getAs[String]("tag")) == Seq("solo"))
  }
}
