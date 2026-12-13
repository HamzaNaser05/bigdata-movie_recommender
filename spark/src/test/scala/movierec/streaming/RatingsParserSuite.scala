package movierec.streaming

import movierec.SparkTestSession
import org.apache.spark.sql.DataFrame
import org.apache.spark.sql.functions.col
import org.scalatest.funsuite.AnyFunSuite

class RatingsParserSuite extends AnyFunSuite with SparkTestSession {

  // Builds a table shaped like Kafka's: one binary "value" column per message.
  private def kafkaMessages(messages: String*): DataFrame = {
    import spark.implicits._
    messages.toDF("value").select(col("value").cast("binary").as("value"))
  }

  // Checks that a valid JSON message becomes 4 columns with the right names, types and values.
  test("valid JSON message becomes four typed columns") {
    val raw = kafkaMessages(
      """{"userId":12042,"movieId":133229,"rating":3.5,"timestamp":1796936947}"""
    )

    val parsed = RatingsParser.parseRatings(raw)

    assert(parsed.columns.toSeq == Seq("userId", "movieId", "rating", "timestamp"))

    val row = parsed.collect().head
    assert(row.getInt(0) == 12042)
    assert(row.getInt(1) == 133229)
    assert(row.getDouble(2) == 3.5)
    assert(row.getLong(3) == 1796936947L)
  }

  // Checks that bad messages (not JSON, missing field, out-of-range values) are dropped without failing.
  test("invalid messages are dropped and valid ones are kept") {
    val raw = kafkaMessages(
      """{"userId":1,"movieId":10,"rating":4.0,"timestamp":1796936947}""",
      """hello""",
      """{"userId":2,"movieId":20,"timestamp":1796936947}""",
      """{"userId":3,"movieId":30,"rating":9.0,"timestamp":1796936947}""",
      """{"userId":-4,"movieId":40,"rating":3.0,"timestamp":1796936947}""",
      """{"userId":5,"movieId":50,"rating":3.0,"timestamp":0}"""
    )

    val cleaned = RatingsParser.cleanRatings(RatingsParser.parseRatings(raw))

    assert(cleaned.collect().map(_.getInt(0)).toSeq == Seq(1))
  }
}
