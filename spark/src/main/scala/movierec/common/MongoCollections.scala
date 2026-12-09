package movierec.common

import org.apache.spark.sql.{DataFrame, SaveMode, SparkSession}

/** Collection names defined in docs/data-contracts.md (created by infra/mongo/init_mongo_indexes.js). */
object MongoCollections {
  val MoviesMetadata = "movies_metadata"
  val GenreAnalytics = "genre_analytics"
  val YearAnalytics  = "year_analytics"
  val MovieTags      = "movie_tags"
}

/** Reads and idempotent writes through the MongoDB Spark Connector. */
object MongoIO {

  /**
   * Upserts every row by its business key.
   *
   * - operationType=replace + idFieldList: each row replaces the document that matches the key
   *   (the existing _id is kept), or is inserted when no document matches.
   * - SaveMode.Append is required: SaveMode.Overwrite would drop the collection together with
   *   its validator and indexes.
   */
  def upsertByBusinessKey(rows: DataFrame, collectionName: String, businessKeyFields: Seq[String]): Unit =
    rows.write
      .format("mongodb")
      .mode(SaveMode.Append)
      .option("collection", collectionName)
      .option("operationType", "replace")
      .option("idFieldList", businessKeyFields.mkString(","))
      .option("upsertDocument", "true")
      .save()

  def readCollection(spark: SparkSession, collectionName: String): DataFrame =
    spark.read
      .format("mongodb")
      .option("collection", collectionName)
      .load()

  /**
   * Runs an aggregation pipeline on the server and returns the result as a DataFrame.
   *
   * The connector normally splits a collection into several partitions and runs the pipeline
   * once per partition, so a $group would return one partial result per partition. The single
   * partition partitioner makes whole-collection aggregations ($group, $count) return one result.
   */
  def aggregate(spark: SparkSession, collectionName: String, pipelineJson: String): DataFrame =
    spark.read
      .format("mongodb")
      .option("collection", collectionName)
      .option("partitioner", "com.mongodb.spark.sql.connector.read.partitioner.SinglePartitionPartitioner")
      .option("aggregation.pipeline", pipelineJson)
      .load()
}
