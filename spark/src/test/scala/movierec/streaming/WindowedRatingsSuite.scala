package movierec.streaming

import movierec.SparkTestSession
import org.apache.spark.sql.DataFrame
import org.apache.spark.sql.functions.col
import org.scalatest.funsuite.AnyFunSuite

class WindowedRatingsSuite extends AnyFunSuite with SparkTestSession {

  // Fixed start time for the tests: 2026-12-10 21:00:00 UTC (a 5-minute boundary).
  private val T0 = 1796936400L

  // Builds a small table shaped like RatingsParser's output.
  private def ratings(rows: (Int, Int, Double, Long)*): DataFrame = {
    import spark.implicits._
    rows.toDF("userId", "movieId", "rating", "timestamp")
  }

  // Checks that the timestamp in seconds is converted to the same moment in eventTime.
  test("timestamp in seconds becomes the same instant as eventTime") {
    val result = WindowedRatings.withEventTime(ratings((1, 10, 4.0, T0)))

    val seconds = result.select(col("eventTime").cast("long")).collect().head.getLong(0)

    assert(seconds == T0)
  }

  // Checks that one rating lands in exactly 3 sliding windows (15 min long, every 5 min).
  test("one rating lands in three sliding windows") {
    val input  = ratings((1, 10, 4.0, T0 + 420))
    val result = WindowedRatings.aggregate(WindowedRatings.withEventTime(input))

    val starts = result
      .select(col("windowStart").cast("long"))
      .collect().map(_.getLong(0)).sorted.toSeq

    assert(starts == Seq(T0 - 300, T0, T0 + 300))
  }

  // Checks count, average, distinct users and the 6 output columns expected by StreamingMongoSink.
  test("count, average and distinct users per movie and window") {
    val input = ratings(
      (1, 10, 4.0, T0 + 60),
      (2, 10, 5.0, T0 + 120),
      (1, 10, 3.0, T0 + 180),
      (3, 20, 2.0, T0 + 240)
    )
    val result = WindowedRatings.aggregate(WindowedRatings.withEventTime(input))

    assert(result.columns.toSeq == Seq(
      "movieId", "windowStart", "windowEnd",
      "ratingCount", "averageRating", "approxDistinctUsers"
    ))

    val row = result
      .filter(col("movieId") === 10 && col("windowStart").cast("long") === T0)
      .collect().head

    assert(row.getAs[Long]("ratingCount") == 3L)
    assert(row.getAs[Double]("averageRating") == 4.0)
    assert(row.getAs[Long]("approxDistinctUsers") == 2L)
    assert(row.getAs[java.sql.Timestamp]("windowEnd").getTime / 1000 == T0 + 900)
  }
}
