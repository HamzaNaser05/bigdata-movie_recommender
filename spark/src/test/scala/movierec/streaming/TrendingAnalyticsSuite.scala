
package movierec.streaming

import java.sql.Timestamp

import movierec.SparkTestSession
import org.scalatest.funsuite.AnyFunSuite

final case class TrendingTestStats(
                                    movieId: Int,
                                    windowStart: Timestamp,
                                    windowEnd: Timestamp,
                                    ratingCount: Long,
                                    averageRating: Double,
                                    approxDistinctUsers: Long
                                  )

class TrendingAnalyticsSuite
  extends AnyFunSuite with SparkTestSession {

  private val start1 =
    Timestamp.valueOf("2026-12-11 12:00:00")

  private val end1 =
    Timestamp.valueOf("2026-12-11 12:15:00")

  private val start2 =
    Timestamp.valueOf("2026-12-11 12:05:00")

  private val end2 =
    Timestamp.valueOf("2026-12-11 12:20:00")

  test("trending movies are ranked by rating count") {

    import spark.implicits._

    val stats = Seq(
      TrendingTestStats(101, start1, end1, 75L, 4.8, 70L),
      TrendingTestStats(102, start1, end1, 120L, 4.2, 110L),
      TrendingTestStats(103, start1, end1, 90L, 4.5, 85L)
    ).toDF()

    val result = TrendingAnalytics
      .topTrendingMovies(stats)
      .orderBy("rank")
      .collect()

    assert(result.map(_.getAs[Int]("movieId")).toSeq ==
      Seq(102, 103, 101))

    assert(result.map(_.getAs[Int]("rank")).toSeq ==
      Seq(1, 2, 3))
  }

  test("top trending movies returns only ten movies by default") {

    import spark.implicits._

    val stats = (1 to 15).map { id =>
      TrendingTestStats(
        id,
        start1,
        end1,
        id.toLong * 10L,
        4.5,
        id.toLong * 8L
      )
    }.toDF()

    val result = TrendingAnalytics
      .topTrendingMovies(stats)
      .orderBy("rank")
      .collect()

    assert(result.length == 10)

    assert(result.map(_.getAs[Int]("movieId")).toSeq ==
      (15 to 6 by -1).toSeq)
  }

  test("ranking uses average rating and movie ID to break ties") {

    import spark.implicits._

    val stats = Seq(
      TrendingTestStats(103, start1, end1, 100L, 4.5, 90L),
      TrendingTestStats(102, start1, end1, 100L, 4.8, 90L),
      TrendingTestStats(101, start1, end1, 100L, 4.8, 90L)
    ).toDF()

    val result = TrendingAnalytics
      .topTrendingMovies(stats)
      .orderBy("rank")
      .collect()

    assert(result.map(_.getAs[Int]("movieId")).toSeq ==
      Seq(101, 102, 103))
  }

  test("each time window has its own independent ranking") {

    import spark.implicits._

    val stats = Seq(
      TrendingTestStats(101, start1, end1, 120L, 4.5, 110L),
      TrendingTestStats(102, start1, end1, 90L, 4.2, 80L),
      TrendingTestStats(101, start2, end2, 80L, 4.5, 70L),
      TrendingTestStats(102, start2, end2, 150L, 4.7, 140L)
    ).toDF()

    val result = TrendingAnalytics
      .topTrendingMovies(stats, 1)
      .orderBy("windowStart")
      .collect()

    assert(result.length == 2)

    assert(result.map(_.getAs[Int]("movieId")).toSeq ==
      Seq(101, 102))

    assert(result.forall(_.getAs[Int]("rank") == 1))
  }

  test("custom topN is supported") {

    import spark.implicits._

    val stats = (1 to 5).map { id =>
      TrendingTestStats(
        id,
        start1,
        end1,
        id.toLong * 10L,
        4.0,
        id.toLong * 8L
      )
    }.toDF()

    val result = TrendingAnalytics
      .topTrendingMovies(stats, 3)
      .orderBy("rank")
      .collect()

    assert(result.length == 3)

    assert(result.map(_.getAs[Int]("movieId")).toSeq ==
      Seq(5, 4, 3))
  }

  test("trending alerts respect rating count and average rating boundaries") {

    import spark.implicits._

    val stats = Seq(
      TrendingTestStats(101, start1, end1, 51L, 4.0, 45L),
      TrendingTestStats(102, start1, end1, 50L, 4.9, 45L),
      TrendingTestStats(103, start1, end1, 100L, 3.9, 90L),
      TrendingTestStats(104, start1, end1, 120L, 4.5, 110L),
      TrendingTestStats(105, start1, end1, 20L, 5.0, 18L),
      TrendingTestStats(106, start1, end1, 51L, 3.99, 45L)
    ).toDF()

    val result = TrendingAnalytics
      .detectTrendingAlerts(stats)
      .collect()
      .map(_.getAs[Int]("movieId"))
      .toSet

    assert(result == Set(101, 104))
  }

  test("custom alert thresholds are supported") {

    import spark.implicits._

    val stats = Seq(
      TrendingTestStats(101, start1, end1, 100L, 4.5, 90L),
      TrendingTestStats(102, start1, end1, 101L, 4.5, 90L),
      TrendingTestStats(103, start1, end1, 150L, 4.4, 140L),
      TrendingTestStats(104, start1, end1, 150L, 4.9, 140L)
    ).toDF()

    val result = TrendingAnalytics
      .detectTrendingAlerts(stats, 100L, 4.5)
      .collect()
      .map(_.getAs[Int]("movieId"))
      .toSet

    assert(result == Set(102, 104))
  }

  test("alerts contain the required output columns") {

    import spark.implicits._

    val stats = Seq(
      TrendingTestStats(101, start1, end1, 120L, 4.5, 110L)
    ).toDF()

    val result =
      TrendingAnalytics.detectTrendingAlerts(stats)

    assert(result.columns.toSeq == Seq(
      "movieId",
      "windowStart",
      "windowEnd",
      "ratingCount",
      "averageRating"
    ))
  }

  test("empty input returns no trending movies or alerts") {

    import spark.implicits._

    val stats = Seq.empty[TrendingTestStats].toDF()

    assert(
      TrendingAnalytics.topTrendingMovies(stats).count() == 0L
    )

    assert(
      TrendingAnalytics.detectTrendingAlerts(stats).count() == 0L
    )
  }

  test("invalid trending parameters are rejected") {

    import spark.implicits._

    val stats = Seq.empty[TrendingTestStats].toDF()

    intercept[IllegalArgumentException] {
      TrendingAnalytics.topTrendingMovies(stats, 0)
    }

    intercept[IllegalArgumentException] {
      TrendingAnalytics.topTrendingMovies(stats, -1)
    }

    intercept[IllegalArgumentException] {
      TrendingAnalytics.detectTrendingAlerts(stats, -1L, 4.0)
    }

    intercept[IllegalArgumentException] {
      TrendingAnalytics.detectTrendingAlerts(stats, 50L, 5.1)
    }

    intercept[IllegalArgumentException] {
      TrendingAnalytics.detectTrendingAlerts(stats, 50L, 0.0)
    }
  }
}
