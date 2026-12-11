package movierec.streaming

import movierec.SparkTestSession
import org.apache.spark.sql.types.LongType
import org.scalatest.funsuite.AnyFunSuite

final case class HllTestRating(
                                userId: Int,
                                movieId: Int,
                                rating: Double,
                                timestamp: Long
                              )

class HyperLogLogAnalyticsSuite
  extends AnyFunSuite with SparkTestSession {

  test("repeated users are counted only once") {
    import spark.implicits._

    val ratings = Seq(
      HllTestRating(101, 1, 4.5, 1L),
      HllTestRating(102, 1, 4.0, 2L),
      HllTestRating(101, 1, 5.0, 3L),
      HllTestRating(103, 1, 3.5, 4L),
      HllTestRating(102, 1, 4.5, 5L)
    ).toDF()

    val result = ratings.agg(
      HyperLogLogAnalytics.approximateDistinctUsers(),
      HyperLogLogAnalytics.exactDistinctUsers
    ).first()

    assert(result.getAs[Long]("exactDistinctUsers") == 3L)
    assert(result.getAs[Long]("approxDistinctUsers") == 3L)
  }

  test("distinct users are calculated separately for each movie") {
    import spark.implicits._

    val ratings = Seq(
      HllTestRating(101, 1, 4.0, 1L),
      HllTestRating(102, 1, 5.0, 2L),
      HllTestRating(101, 1, 3.0, 3L),
      HllTestRating(101, 2, 4.5, 4L),
      HllTestRating(103, 2, 5.0, 5L),
      HllTestRating(104, 2, 4.0, 6L)
    ).toDF()

    val results = ratings
      .groupBy("movieId")
      .agg(HyperLogLogAnalytics.approximateDistinctUsers())
      .collect()
      .map(row =>
        row.getAs[Int]("movieId") ->
          row.getAs[Long]("approxDistinctUsers")
      )
      .toMap

    assert(results(1) == 2L)
    assert(results(2) == 3L)
  }

  test("HLL with RSD 0.05 estimates large cardinality") {

    val ratings = spark.range(20000)
      .selectExpr("CAST(id % 10000 AS INT) AS userId")

    val result = ratings.agg(
      HyperLogLogAnalytics.approximateDistinctUsers(0.05),
      HyperLogLogAnalytics.exactDistinctUsers
    ).first()

    val exact = result.getAs[Long]("exactDistinctUsers")
    val approx = result.getAs[Long]("approxDistinctUsers")

    val relativeError =
      math.abs(approx - exact).toDouble / exact

    println(s"RSD=0.05 | Exact=$exact | Approx=$approx | Error=${relativeError * 100}%")

    assert(exact == 10000L)
    assert(relativeError <= 0.15)
  }

  test("HLL with RSD 0.01 estimates large cardinality") {

    val ratings = spark.range(20000)
      .selectExpr("CAST(id % 10000 AS INT) AS userId")

    val result = ratings.agg(
      HyperLogLogAnalytics.approximateDistinctUsers(0.01),
      HyperLogLogAnalytics.exactDistinctUsers
    ).first()

    val exact = result.getAs[Long]("exactDistinctUsers")
    val approx = result.getAs[Long]("approxDistinctUsers")

    val relativeError =
      math.abs(approx - exact).toDouble / exact

    println(s"RSD=0.01 | Exact=$exact | Approx=$approx | Error=${relativeError * 100}%")

    assert(exact == 10000L)
    assert(relativeError <= 0.03)
  }

  test("empty data returns zero distinct users") {
    import spark.implicits._

    val ratings = Seq.empty[HllTestRating].toDF()

    val result = ratings.agg(
      HyperLogLogAnalytics.approximateDistinctUsers(),
      HyperLogLogAnalytics.exactDistinctUsers
    ).first()

    assert(result.getAs[Long]("approxDistinctUsers") == 0L)
    assert(result.getAs[Long]("exactDistinctUsers") == 0L)
  }

  test("approximate distinct users has LongType") {
    import spark.implicits._

    val ratings = Seq(
      HllTestRating(101, 1, 4.5, 1L)
    ).toDF()

    val result = ratings.agg(
      HyperLogLogAnalytics.approximateDistinctUsers()
    )

    assert(
      result.schema("approxDistinctUsers").dataType == LongType
    )
  }

  test("invalid RSD values are rejected") {

    intercept[IllegalArgumentException] {
      HyperLogLogAnalytics.approximateDistinctUsers(0.0)
    }

    intercept[IllegalArgumentException] {
      HyperLogLogAnalytics.approximateDistinctUsers(-0.05)
    }

    intercept[IllegalArgumentException] {
      HyperLogLogAnalytics.approximateDistinctUsers(0.5)
    }
  }
}