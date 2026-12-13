package movierec.streaming

import movierec.common.{AppConfig, SparkSessionFactory}
import org.apache.spark.sql.{DataFrame, SparkSession}
import org.apache.spark.sql.streaming.{OutputMode, Trigger}

object StreamingJob {

  def main(args: Array[String]): Unit = {
    val appConfig = AppConfig.fromEnvironment()
    val spark = SparkSessionFactory.create("StreamingJob", appConfig)

    val brokers = sys.env.getOrElse("KAFKA_BOOTSTRAP_SERVERS", "localhost:9094")
    val topic   = sys.env.getOrElse("KAFKA_TOPIC", "movie-ratings")

    val rawKafka = readKafka(spark, brokers, topic)
    val ratings  = RatingsParser.cleanRatings(RatingsParser.parseRatings(rawKafka))
    val withTime = WindowedRatings.withEventTime(ratings)
    val stats    = WindowedRatings.aggregate(withTime)
    val checkpointDir   = sys.env.getOrElse("STREAMING_CHECKPOINT_DIR", "checkpoints/streaming-job")
    val triggerInterval = sys.env.getOrElse("STREAMING_TRIGGER_INTERVAL", "10 seconds")

    val writeToMongo: (DataFrame, Long) => Unit =
      (batchDF, batchId) => StreamingMongoSink.writeBatch(batchDF, batchId, appConfig)

    val query = stats.writeStream
      .queryName("windowed-ratings")
      .outputMode(OutputMode.Update())
      .trigger(Trigger.ProcessingTime(triggerInterval))
      .option("checkpointLocation", checkpointDir)
      .foreachBatch(writeToMongo)
      .start()

    query.awaitTermination()
  }

  def readKafka(spark: SparkSession, brokers: String, topic: String): DataFrame =
    spark.readStream
      .format("kafka")
      .option("kafka.bootstrap.servers", brokers)
      .option("subscribe", topic)
      .option("startingOffsets", "earliest")
      .option("kafka.isolation.level", "read_committed")
      .load()
}
