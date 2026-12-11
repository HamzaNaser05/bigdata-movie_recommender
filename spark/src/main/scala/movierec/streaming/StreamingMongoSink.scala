
package movierec.streaming

import java.sql.Timestamp
import java.util.{Date, ArrayList}

import com.mongodb.client.{MongoClients, MongoCollection}
import com.mongodb.client.model._
import com.mongodb.client.model.Updates._
import com.mongodb.client.model.Sorts._

import movierec.common.AppConfig

import org.bson.Document
import org.bson.conversions.Bson

import org.apache.spark.sql.{DataFrame, Row}
import org.apache.spark.sql.functions._
import org.apache.spark.storage.StorageLevel

object StreamingMongoSink {

  private val WindowedStatsCollection = "windowed_stats"

  private val TrendingAlertsCollection = "trending_alerts"

  private val BulkSize = 1000

  private val RequiredColumns = Seq(
    "movieId",
    "windowStart",
    "windowEnd",
    "ratingCount",
    "averageRating",
    "approxDistinctUsers"
  )

  def writeBatch(
                  batchDF: DataFrame,
                  batchId: Long,
                  appConfig: AppConfig
                ): Unit = {

    val stats = batchDF
      .select(RequiredColumns.map(col): _*)
      .persist(StorageLevel.MEMORY_AND_DISK)

    try {

      val rowCount = stats.count()

      if (rowCount == 0L) {
        println(s"[MongoSink] Batch $batchId is empty")
        return
      }

      val client = MongoClients.create(appConfig.mongoUri)

      try {

        val database =
          client.getDatabase(appConfig.mongoDatabase)

        val statsCollection =
          database.getCollection(WindowedStatsCollection)

        val alertsCollection =
          database.getCollection(TrendingAlertsCollection)

        val now = new Date()

        println(s"\n=== Streaming Batch $batchId ===")
        println(s"Updated statistics: $rowCount")

        // Step 1: Upsert window statistics.
        val statsWritten = writeInChunks(
          stats,
          statsCollection,
          row => createStatsUpdate(row, now)
        )

        println(s"Window statistics processed: $statsWritten")

        // Step 2: Detect and upsert trending alerts.
        val alerts =
          TrendingAnalytics.detectTrendingAlerts(stats)

        val alertsWritten = writeInChunks(
          alerts,
          alertsCollection,
          row => createAlertUpdate(row, now)
        )

        println(s"Trending alerts processed: $alertsWritten")

        // Step 3: Read complete rankings for affected windows.
        printTopTrendingMovies(
          stats,
          statsCollection
        )

        println(s"[MongoSink] Batch $batchId: OK")

      } finally {
        client.close()
      }

    } finally {
      stats.unpersist()
    }
  }

  private def windowKey(row: Row): Bson = {

    Filters.and(
      Filters.eq(
        "movieId",
        Int.box(row.getAs[Int]("movieId"))
      ),
      Filters.eq(
        "windowStart",
        toDate(row.getAs[Timestamp]("windowStart"))
      ),
      Filters.eq(
        "windowEnd",
        toDate(row.getAs[Timestamp]("windowEnd"))
      )
    )
  }

  private def createStatsUpdate(
                                 row: Row,
                                 now: Date
                               ): WriteModel[Document] = {

    val filter = windowKey(row)

    val update = combine(
      set(
        "movieId",
        Int.box(row.getAs[Int]("movieId"))
      ),
      set(
        "windowStart",
        toDate(row.getAs[Timestamp]("windowStart"))
      ),
      set(
        "windowEnd",
        toDate(row.getAs[Timestamp]("windowEnd"))
      ),
      set(
        "ratingCount",
        Long.box(row.getAs[Long]("ratingCount"))
      ),
      set(
        "averageRating",
        Double.box(row.getAs[Double]("averageRating"))
      ),
      set(
        "approxDistinctUsers",
        Long.box(row.getAs[Long]("approxDistinctUsers"))
      ),
      set("updatedAt", now)
    )

    new UpdateOneModel[Document](
      filter,
      update,
      new UpdateOptions().upsert(true)
    )
  }

  private def createAlertUpdate(
                                 row: Row,
                                 now: Date
                               ): WriteModel[Document] = {

    val filter = windowKey(row)

    val update = combine(
      set(
        "movieId",
        Int.box(row.getAs[Int]("movieId"))
      ),
      set(
        "windowStart",
        toDate(row.getAs[Timestamp]("windowStart"))
      ),
      set(
        "windowEnd",
        toDate(row.getAs[Timestamp]("windowEnd"))
      ),
      set(
        "ratingCount",
        Long.box(row.getAs[Long]("ratingCount"))
      ),
      set(
        "averageRating",
        Double.box(row.getAs[Double]("averageRating"))
      ),

      // Preserve the original alert creation time.
      setOnInsert("createdAt", now)
    )

    new UpdateOneModel[Document](
      filter,
      update,
      new UpdateOptions().upsert(true)
    )
  }

  private def writeInChunks(
                             data: DataFrame,
                             collection: MongoCollection[Document],
                             createUpdate: Row => WriteModel[Document]
                           ): Long = {

    val iterator = data.toLocalIterator()

    val operations =
      new ArrayList[WriteModel[Document]]()

    var processed = 0L

    def flush(): Unit = {

      if (!operations.isEmpty) {

        collection.bulkWrite(
          operations,
          new BulkWriteOptions().ordered(true)
        )

        processed += operations.size().toLong

        operations.clear()
      }
    }

    while (iterator.hasNext) {

      operations.add(
        createUpdate(iterator.next())
      )

      if (operations.size() >= BulkSize) {
        flush()
      }
    }

    flush()

    processed
  }

  private def printTopTrendingMovies(
                                      stats: DataFrame,
                                      collection: MongoCollection[Document]
                                    ): Unit = {

    val windows = stats
      .select("windowStart", "windowEnd")
      .distinct()
      .toLocalIterator()

    while (windows.hasNext) {

      val window = windows.next()

      val start =
        toDate(window.getAs[Timestamp]("windowStart"))

      val end =
        toDate(window.getAs[Timestamp]("windowEnd"))

      val filter = Filters.and(
        Filters.eq("windowStart", start),
        Filters.eq("windowEnd", end)
      )

      val sorting = orderBy(
        descending("ratingCount"),
        descending("averageRating"),
        ascending("movieId")
      )

      val cursor = collection
        .find(filter)
        .sort(sorting)
        .limit(TrendingAnalytics.DefaultTopN)
        .iterator()

      println(
        s"\n=== Top Trending Movies: " +
          s"${start.toInstant} -> ${end.toInstant} ==="
      )

      try {

        var rank = 1

        while (cursor.hasNext) {

          val movie = cursor.next()

          val movieId =
            movie.getInteger("movieId")

          val ratingCount =
            movie.getLong("ratingCount")

          val averageRating =
            movie.getDouble("averageRating").doubleValue()

          val distinctUsers =
            movie.getLong("approxDistinctUsers")

          println(
            s"Rank=$rank | " +
              s"Movie=$movieId | " +
              s"Ratings=$ratingCount | " +
              f"Average=$averageRating%.2f | " +
              s"UniqueUsers=$distinctUsers"
          )

          rank += 1
        }

      } finally {
        cursor.close()
      }
    }
  }

  private def toDate(timestamp: Timestamp): Date = {
    new Date(timestamp.getTime)
  }
}
