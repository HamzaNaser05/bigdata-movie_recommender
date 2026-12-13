
package movierec.lsh

import org.apache.spark.ml.linalg.{Vector, SparseVector}
import org.apache.spark.sql.SparkSession
import org.scalatest.funsuite.AnyFunSuite

class MovieFeaturesSpec extends AnyFunSuite {

  test("MovieFeatures filters ratings and builds sparse vectors") {

    val spark = SparkSession.builder()
      .appName("MovieFeaturesTest")
      .master("local[2]")
      .config("spark.ui.enabled", "false")
      .getOrCreate()

    try {
      import spark.implicits._

      val ratings = Seq(
        (101, 1, 5.0),
        (101, 2, 4.5),
        (101, 3, 2.0),
        (101, 1, 5.0),
        (102, 1, 4.0),
        (102, 2, 5.0),
        (102, 4, 4.5),
        (103, 3, 2.5)
      ).toDF("movieId", "userId", "rating")

      val result = MovieFeatures.build(ratings)

      result.show(false)

      val rows = result.collect()
        .map(row => row.getAs[Int]("movieId") -> row)
        .toMap

      assert(rows.size == 2)

      assert(rows(101).getAs[Int]("userCount") == 2)
      assert(rows(102).getAs[Int]("userCount") == 3)

      val vector101 = rows(101).getAs[Vector]("features")
      val vector102 = rows(102).getAs[Vector]("features")

      assert(vector101.isInstanceOf[SparseVector])
      assert(vector102.isInstanceOf[SparseVector])

      assert(vector101.toArray.sameElements(
        Array(1.0, 1.0, 0.0, 0.0)
      ))

      assert(vector102.toArray.sameElements(
        Array(1.0, 1.0, 0.0, 1.0)
      ))

      assert(!rows.contains(103))

      println("MovieFeatures test passed successfully")

    } finally {
      spark.stop()
    }
  }
}
