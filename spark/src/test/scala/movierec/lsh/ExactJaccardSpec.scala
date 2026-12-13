
package movierec.lsh

import org.apache.spark.sql.SparkSession
import org.scalatest.funsuite.AnyFunSuite

class ExactJaccardSpec extends AnyFunSuite {

  test("Jaccard similarity for identical sets") {
    val a = Set(1, 2, 3)
    val b = Set(1, 2, 3)

    assert(ExactJaccard.similarity(a, b) == 1.0)
  }

  test("Jaccard similarity for disjoint sets") {
    val a = Set(1, 2)
    val b = Set(3, 4)

    assert(ExactJaccard.similarity(a, b) == 0.0)
  }

  test("Jaccard similarity for overlapping sets") {
    val a = Set(1, 2)
    val b = Set(1, 2, 4)

    val result = ExactJaccard.similarity(a, b)

    assert(math.abs(result - 2.0 / 3.0) < 0.000001)
  }

  test("Jaccard similarity for empty sets") {
    assert(
      ExactJaccard.similarity(
        Set.empty[Int],
        Set.empty[Int]
      ) == 0.0
    )
  }

  test("ExactJaccard computes unique movie pairs") {

    val spark = SparkSession.builder()
      .appName("ExactJaccardTest")
      .master("local[2]")
      .config("spark.ui.enabled", "false")
      .config("spark.sql.shuffle.partitions", "4")
      .getOrCreate()

    spark.sparkContext.setLogLevel("WARN")

    try {
      import spark.implicits._

      val movies = Seq(
        (101, Seq(1, 2)),
        (102, Seq(1, 2, 4)),
        (103, Seq(5, 6))
      ).toDF("movieId", "userIds")

      val result = ExactJaccard.compute(movies)

      result.show(false)

      val pairs = result.collect().map { row =>
        (
          row.getAs[Int]("movieId"),
          row.getAs[Int]("similarMovieId")
        ) -> row.getAs[Double]("similarity")
      }.toMap

      assert(pairs.size == 3)

      assert(
        math.abs(pairs((101, 102)) - 2.0 / 3.0)
          < 0.000001
      )

      assert(pairs((101, 103)) == 0.0)
      assert(pairs((102, 103)) == 0.0)

      assert(!pairs.contains((101, 101)))
      assert(!pairs.contains((102, 101)))

    } finally {
      spark.stop()
    }
  }
}
