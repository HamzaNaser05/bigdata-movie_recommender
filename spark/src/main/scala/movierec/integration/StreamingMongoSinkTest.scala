
package movierec.integration

import java.sql.Timestamp
import java.time.Instant

import com.mongodb.client.MongoClients
import com.mongodb.client.model.Filters

import movierec.common.{AppConfig, SparkSessionFactory}
import movierec.streaming.StreamingMongoSink

import org.apache.spark.sql.DataFrame

import scala.jdk.CollectionConverters._

final case class SinkTestStats(
                                movieId: Int,
                                windowStart: Timestamp,
                                windowEnd: Timestamp,
                                ratingCount: Long,
                                averageRating: Double,
                                approxDistinctUsers: Long
                              )

object StreamingMongoSinkTest {

  def main(args: Array[String]): Unit = {

    val appConfig = AppConfig.fromEnvironment()

    val spark = SparkSessionFactory.create(
      "StreamingMongoSinkTest",
      appConfig
    )

    val client = MongoClients.create(appConfig.mongoUri)

    val database =
      client.getDatabase(appConfig.mongoDatabase)

    val statsCollection =
      database.getCollection("windowed_stats")

    val alertsCollection =
      database.getCollection("trending_alerts")

    import spark.implicits._

    // Dedicated test window.
    val start = Timestamp.from(
      Instant.parse("2099-01-01T12:00:00Z")
    )

    val end = Timestamp.from(
      Instant.parse("2099-01-01T12:15:00Z")
    )

    val movie1 = 2000000001
    val movie2 = 2000000002
    val movie3 = 2000000003

    val testFilter = Filters.and(
      Filters.in(
        "movieId",
        Seq(movie1, movie2, movie3)
          .map(Int.box).asJava
      ),
      Filters.eq(
        "windowStart",
        new java.util.Date(start.getTime)
      ),
      Filters.eq(
        "windowEnd",
        new java.util.Date(end.getTime)
      )
    )

    def movieFilter(movieId: Int) =
      Filters.and(
        testFilter,
        Filters.eq("movieId", Int.box(movieId))
      )

    def check(name: String)(condition: => Boolean): Unit = {

      require(
        condition,
        s"[FAIL] $name"
      )

      println(s"[PASS] $name")
    }

    def writeBatch(
                    data: DataFrame,
                    batchId: Long
                  ): Unit = {

      StreamingMongoSink.writeBatch(
        data,
        batchId,
        appConfig
      )
    }

    var cleanupAllowed = false

    try {

      println("\n=== Streaming MongoDB Sink Test ===")

      // Never overwrite existing test-key documents.
      require(
        statsCollection.countDocuments(testFilter) == 0L &&
          alertsCollection.countDocuments(testFilter) == 0L,
        "Test documents already exist. Inspect them before running."
      )

      cleanupAllowed = true

      // ==========================================
      // Batch 1: Initial movie statistics.
      // ==========================================

      val batch1 = Seq(
        SinkTestStats(
          movie1, start, end,
          150L, 4.5, 140L
        ),
        SinkTestStats(
          movie2, start, end,
          80L, 3.8, 75L
        ),
        SinkTestStats(
          movie3, start, end,
          50L, 4.9, 45L
        )
      ).toDF()

      writeBatch(batch1, 1L)

      check("Insert statistics") {
        statsCollection.countDocuments(testFilter) == 3L
      }

      check("Insert qualifying alerts only") {

        alertsCollection.countDocuments(testFilter) == 1L &&
          alertsCollection.countDocuments(
            movieFilter(movie1)
          ) == 1L
      }

      val originalAlert = alertsCollection
        .find(movieFilter(movie1))
        .first()

      val originalCreatedAt =
        originalAlert.getDate("createdAt")

      // ==========================================
      // Batch 2: Update one movie only.
      // ==========================================

      val batch2 = Seq(
        SinkTestStats(
          movie2, start, end,
          100L, 4.2, 90L
        )
      ).toDF()

      writeBatch(batch2, 2L)

      val updatedMovie = statsCollection
        .find(movieFilter(movie2))
        .first()

      check("Update cumulative statistics") {

        updatedMovie.getLong("ratingCount") == 100L &&
          math.abs(
            updatedMovie.getDouble("averageRating") - 4.2
          ) < 1e-9 &&
          updatedMovie.getLong("approxDistinctUsers") == 90L
      }

      // ==========================================
      // Replay the same batch.
      // ==========================================

      writeBatch(batch2, 2L)

      check("Duplicate prevention on batch replay") {

        statsCollection.countDocuments(testFilter) == 3L &&
          alertsCollection.countDocuments(testFilter) == 2L
      }

      // ==========================================
      // Batch 3: Update an existing alert.
      // ==========================================

      val batch3 = Seq(
        SinkTestStats(
          movie1, start, end,
          160L, 4.6, 150L
        )
      ).toDF()

      writeBatch(batch3, 3L)

      val updatedAlert = alertsCollection
        .find(movieFilter(movie1))
        .first()

      check("Preserve original alert createdAt") {

        updatedAlert.getDate("createdAt") ==
          originalCreatedAt &&
          updatedAlert.getLong("ratingCount") == 160L
      }

      // ==========================================
      // Verify complete window ranking.
      // ==========================================

      val ranking = statsCollection
        .find(testFilter)
        .sort(
          com.mongodb.client.model.Sorts.orderBy(
            com.mongodb.client.model.Sorts
              .descending("ratingCount"),
            com.mongodb.client.model.Sorts
              .descending("averageRating"),
            com.mongodb.client.model.Sorts
              .ascending("movieId")
          )
        )
        .limit(10)
        .into(
          new java.util.ArrayList[org.bson.Document]()
        )
        .asScala
        .map(_.getInteger("movieId").intValue())
        .toSeq

      check("Complete window ranking") {
        ranking == Seq(movie1, movie2, movie3)
      }

      // ==========================================
      // Verify BSON field types.
      // ==========================================

      val statsDoc = statsCollection
        .find(movieFilter(movie1))
        .first()

      check("MongoDB schema compatibility") {

        statsDoc.get("movieId")
          .isInstanceOf[java.lang.Integer] &&
        statsDoc.get("ratingCount")
          .isInstanceOf[java.lang.Long] &&
        statsDoc.get("approxDistinctUsers")
          .isInstanceOf[java.lang.Long] &&
        statsDoc.get("averageRating")
          .isInstanceOf[java.lang.Double] &&
        statsDoc.get("windowStart")
          .isInstanceOf[java.util.Date] &&
        statsDoc.get("windowEnd")
          .isInstanceOf[java.util.Date] &&
        statsDoc.get("updatedAt")
          .isInstanceOf[java.util.Date] &&
        updatedAlert.get("createdAt")
          .isInstanceOf[java.util.Date]
      }

      // ==========================================
      // Empty micro-batch.
      // ==========================================

      val emptyBatch =
        Seq.empty[SinkTestStats].toDF()

      writeBatch(emptyBatch, 4L)

      check("Empty micro-batch") {

        statsCollection.countDocuments(testFilter) == 3L &&
          alertsCollection.countDocuments(testFilter) == 2L
      }

      // ==========================================
      // Batch 5: Movie average falls below 4.
      // ==========================================

      val batch5 = Seq(
        SinkTestStats(
          movie1, start, end,
          200L, 3.9, 185L
        )
      ).toDF()

      writeBatch(batch5, 5L)

      val historicalAlert = alertsCollection
        .find(movieFilter(movie1))
        .first()

      val latestStats = statsCollection
        .find(movieFilter(movie1))
        .first()

      check("Historical alert preservation") {

        historicalAlert != null &&
          historicalAlert.getDate("createdAt") ==
            originalCreatedAt &&
          historicalAlert.getLong("ratingCount") == 160L &&
          math.abs(
            latestStats.getDouble("averageRating") - 3.9
          ) < 1e-9
      }

      // ==========================================
      // Delete only synthetic test documents.
      // ==========================================

      statsCollection.deleteMany(testFilter)
      alertsCollection.deleteMany(testFilter)

      check("Test data cleanup") {

        statsCollection.countDocuments(testFilter) == 0L &&
          alertsCollection.countDocuments(testFilter) == 0L
      }

      println("\n=== Integration Test Summary ===")
      println("Total checks: 10")
      println("Passed: 10")
      println("Failed: 0")
      println("StreamingMongoSinkTest: OK")

    } finally {

      try {

        if (cleanupAllowed) {
          statsCollection.deleteMany(testFilter)
          alertsCollection.deleteMany(testFilter)
        }

      } finally {

        try {
          client.close()
        } finally {
          spark.stop()
        }
      }
    }
  }
}
