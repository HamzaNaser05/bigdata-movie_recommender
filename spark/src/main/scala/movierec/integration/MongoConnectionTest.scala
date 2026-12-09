package movierec.integration

import com.mongodb.client.MongoClients
import movierec.common.{AppConfig, JobTimer, MongoCollections, MongoIO, SparkSessionFactory}
import org.bson.Document
import org.apache.spark.sql.SparkSession

import java.sql.Timestamp
import java.time.Instant
import scala.collection.mutable.ListBuffer
import scala.util.{Failure, Success, Try}

/** One movies_metadata document with contract BSON types (Option = nullable field). */
final case class TestMovieDocument(
    movieId: Int,
    title: String,
    genres: Seq[String],
    year: Option[Int],
    tmdbId: Option[Int],
    overview: Option[String],
    release_date: Option[Timestamp],
    vote_average: Option[Double],
    poster_path: Option[String],
    backdrop_path: Option[String],
    cast: Seq[String]
)

/**
 * Phase 2 smoke test: connection, DataFrame write/read, BSON types against the
 * movies_metadata validator, upsert idempotency and validator rejection.
 *
 * Uses a reserved test movieId and deletes it afterwards.
 */
object MongoConnectionTest {

  private val TestMovieId = 2147480001 // reserved, far above MovieLens ids

  private val checkResults = ListBuffer.empty[(String, Boolean, String)]

  private def check(checkName: String)(body: => String): Unit = {
    val outcome = Try(body)
    outcome match {
      case Success(details) => checkResults += ((checkName, true, details))
      case Failure(error)   => checkResults += ((checkName, false, error.getMessage.take(300)))
    }
    val (_, passed, details) = checkResults.last
    println(s"[${if (passed) "PASS" else "FAIL"}] $checkName -> $details")
  }

  def main(args: Array[String]): Unit = {
    val appConfig   = AppConfig.fromEnvironment()
    val spark       = SparkSessionFactory.create("MongoConnectionTest", appConfig)
    val mongoClient = MongoClients.create(appConfig.mongoUri)
    val moviesCollection =
      mongoClient.getDatabase(appConfig.mongoDatabase).getCollection(MongoCollections.MoviesMetadata)
    val testMovieFilter = new Document("movieId", TestMovieId)

    try {
      JobTimer.timed("MongoConnectionTest total") {
        runChecks(spark, mongoClient.getDatabase(appConfig.mongoDatabase), moviesCollection, testMovieFilter)
      }
    } finally {
      moviesCollection.deleteMany(testMovieFilter)
      println(s"[CLEANUP] remaining test documents: ${moviesCollection.countDocuments(testMovieFilter)}")
      mongoClient.close()
      spark.stop()
    }

    val failedChecks = checkResults.count(!_._2)
    println(s"\nMongoConnectionTest: ${checkResults.size - failedChecks} passed, $failedChecks failed")
    if (failedChecks > 0) sys.exit(1)
  }

  private def runChecks(
      spark: SparkSession,
      database: com.mongodb.client.MongoDatabase,
      moviesCollection: com.mongodb.client.MongoCollection[Document],
      testMovieFilter: Document
  ): Unit = {
    import spark.implicits._

    val validTestMovie = TestMovieDocument(
      movieId = TestMovieId,
      title = "Spark Connector Test Movie",
      genres = Seq("Drama", "Comedy"),
      year = Some(1995),
      tmdbId = None,
      overview = Some("Integration test document"),
      // Built from a UTC instant: Timestamp.valueOf would use the JVM's local time zone
      release_date = Some(Timestamp.from(Instant.parse("1995-11-22T00:00:00Z"))),
      vote_average = Some(7.5),
      poster_path = Some("/test-poster.jpg"),
      backdrop_path = None,
      cast = Seq.empty
    )

    check("MongoDB ping") {
      val pingReply = database.runCommand(new Document("ping", 1))
      s"ok=${pingReply.get("ok")}"
    }

    check("DataFrame write (upsert insert)") {
      MongoIO.upsertByBusinessKey(Seq(validTestMovie).toDF(), MongoCollections.MoviesMetadata, Seq("movieId"))
      val storedCount = moviesCollection.countDocuments(testMovieFilter)
      require(storedCount == 1, s"expected 1 document, found $storedCount")
      s"documents with test movieId = $storedCount"
    }

    check("DataFrame read + BSON types") {
      val bsonTypesPipeline =
        s"""[{"$$match": {"movieId": $TestMovieId}},
           | {"$$project": {"_id": 0,
           |   "movieId": {"$$type": "$$movieId"}, "title": {"$$type": "$$title"},
           |   "genres": {"$$type": "$$genres"}, "year": {"$$type": "$$year"},
           |   "tmdbId": {"$$type": "$$tmdbId"}, "overview": {"$$type": "$$overview"},
           |   "release_date": {"$$type": "$$release_date"}, "vote_average": {"$$type": "$$vote_average"},
           |   "poster_path": {"$$type": "$$poster_path"}, "backdrop_path": {"$$type": "$$backdrop_path"},
           |   "cast": {"$$type": "$$cast"}}}]""".stripMargin
      val actualTypes = MongoIO.aggregate(spark, MongoCollections.MoviesMetadata, bsonTypesPipeline)
        .collect().head.getValuesMap[String](
          Seq("movieId", "title", "genres", "year", "tmdbId", "overview", "release_date",
            "vote_average", "poster_path", "backdrop_path", "cast"))
      val expectedTypes = Map(
        "movieId" -> "int", "title" -> "string", "genres" -> "array", "year" -> "int",
        "tmdbId" -> "null", "overview" -> "string", "release_date" -> "date",
        "vote_average" -> "double", "poster_path" -> "string", "backdrop_path" -> "null",
        "cast" -> "array")
      require(actualTypes == expectedTypes, s"type mismatch: $actualTypes")

      val storedReleaseDate = moviesCollection.find(testMovieFilter).first().getDate("release_date").toInstant
      require(storedReleaseDate.toString == "1995-11-22T00:00:00Z", s"release_date stored as $storedReleaseDate")
      s"$actualTypes, release_date=$storedReleaseDate"
    }

    check("Upsert idempotency (same key twice)") {
      val originalId = moviesCollection.find(testMovieFilter).first().getObjectId("_id")
      val updatedTestMovie = validTestMovie.copy(title = "Spark Connector Test Movie (updated)")
      MongoIO.upsertByBusinessKey(Seq(updatedTestMovie).toDF(), MongoCollections.MoviesMetadata, Seq("movieId"))
      MongoIO.upsertByBusinessKey(Seq(updatedTestMovie).toDF(), MongoCollections.MoviesMetadata, Seq("movieId"))
      val storedDocument = moviesCollection.find(testMovieFilter).first()
      val storedCount    = moviesCollection.countDocuments(testMovieFilter)
      require(storedCount == 1, s"expected 1 document, found $storedCount")
      require(storedDocument.getObjectId("_id") == originalId, "_id changed")
      require(storedDocument.getString("title") == updatedTestMovie.title, "title not updated")
      s"count=$storedCount, _id preserved=$originalId, title updated"
    }

    check("Unique index rejects plain insert of an existing movieId") {
      val duplicateInsertAttempt = Try(
        Seq(validTestMovie).toDF().write
          .format("mongodb")
          .mode(org.apache.spark.sql.SaveMode.Append)
          .option("collection", MongoCollections.MoviesMetadata)
          .option("operationType", "insert")
          .save()
      )
      require(duplicateInsertAttempt.isFailure, "duplicate movieId was inserted")
      val causeMessages = Iterator.iterate(duplicateInsertAttempt.failed.get)(_.getCause)
        .takeWhile(_ != null).map(error => String.valueOf(error.getMessage)).mkString("\n")
      require(causeMessages.contains("E11000"), s"unexpected failure: ${causeMessages.take(300)}")
      val storedCount = moviesCollection.countDocuments(testMovieFilter)
      require(storedCount == 1, s"expected 1 document, found $storedCount")
      s"rejected with E11000 duplicate key (uq_movie_id), documents with test movieId = $storedCount"
    }

    check("Validator rejects invalid document (vote_average = 11.0)") {
      val invalidTestMovie = validTestMovie.copy(vote_average = Some(11.0))
      val writeAttempt = Try(
        MongoIO.upsertByBusinessKey(Seq(invalidTestMovie).toDF(), MongoCollections.MoviesMetadata, Seq("movieId")))
      require(writeAttempt.isFailure, "invalid document was accepted")
      val storedVoteAverage = moviesCollection.find(testMovieFilter).first().getDouble("vote_average")
      require(storedVoteAverage == 7.5, s"stored vote_average changed to $storedVoteAverage")
      // Spark wraps executor failures, so the MongoBulkWriteException arrives as text in the cause chain
      val causeMessages = Iterator.iterate(writeAttempt.failed.get)(_.getCause)
        .takeWhile(_ != null).map(error => String.valueOf(error.getMessage)).mkString("\n")
      val rejectedByValidator =
        causeMessages.contains("code=121") && causeMessages.contains("Document failed validation")
      require(rejectedByValidator, s"unexpected failure: ${causeMessages.take(300)}")
      "rejected by MongoDB validator: code=121 'Document failed validation' (vote_average maximum 10)"
    }
  }
}
