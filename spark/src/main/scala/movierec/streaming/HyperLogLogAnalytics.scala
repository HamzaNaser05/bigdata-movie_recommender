package movierec.streaming

import org.apache.spark.sql.Column
import org.apache.spark.sql.functions._

object HyperLogLogAnalytics {

  val DefaultRsd: Double = 0.05

  def approximateDistinctUsers(
                                rsd: Double = DefaultRsd
                              ): Column = {

    require(
      rsd > 0.0 && rsd <= 0.39,
      "RSD must be greater than 0 and at most 0.39"
    )

    approx_count_distinct(col("userId"), rsd)
      .as("approxDistinctUsers")
  }

  def exactDistinctUsers: Column = {
    countDistinct(col("userId"))
      .as("exactDistinctUsers")
  }

}