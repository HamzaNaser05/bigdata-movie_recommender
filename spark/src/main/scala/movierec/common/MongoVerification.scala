package movierec.common

import org.apache.spark.sql.SparkSession

/** Server-side checks on a collection, run through the connector's aggregation pipeline. */
object MongoVerification {

  final case class KeyCounts(documentCount: Long, distinctKeyCount: Long, maxDocumentsPerKey: Long) {
    def hasDuplicates: Boolean = maxDocumentsPerKey > 1
  }

  /** Document count, distinct business keys and the largest number of documents sharing a key. */
  def keyCounts(spark: SparkSession, collectionName: String, businessKeyField: String): KeyCounts = {
    val pipeline =
      s"""[{"$$group": {"_id": "$$$businessKeyField", "documentsPerKey": {"$$sum": 1}}},
         | {"$$group": {"_id": null,
         |   "documentCount": {"$$sum": "$$documentsPerKey"},
         |   "distinctKeyCount": {"$$sum": 1},
         |   "maxDocumentsPerKey": {"$$max": "$$documentsPerKey"}}}]""".stripMargin
    val summaryRows = MongoIO.aggregate(spark, collectionName, pipeline).collect()
    if (summaryRows.isEmpty) KeyCounts(0, 0, 0)
    else {
      val summary = summaryRows.head
      KeyCounts(
        documentCount      = summary.getAs[Number]("documentCount").longValue(),
        distinctKeyCount   = summary.getAs[Number]("distinctKeyCount").longValue(),
        maxDocumentsPerKey = summary.getAs[Number]("maxDocumentsPerKey").longValue()
      )
    }
  }

  /**
   * Counts documents per BSON type for each field ({"$type": ...} on the server),
   * e.g. "year" -> Map("int" -> 86968, "null" -> 617).
   */
  def bsonTypeCounts(spark: SparkSession, collectionName: String, fieldNames: Seq[String]): Map[String, Map[String, Long]] =
    fieldNames.map { fieldName =>
      val pipeline =
        s"""[{"$$group": {"_id": {"$$type": "$$$fieldName"}, "documents": {"$$sum": 1}}},
           | {"$$project": {"_id": 0, "bsonType": "$$_id", "documents": 1}}]""".stripMargin
      val typeCounts = MongoIO.aggregate(spark, collectionName, pipeline)
        .collect()
        .map(row => row.getAs[String]("bsonType") -> row.getAs[Number]("documents").longValue())
        .toMap
      fieldName -> typeCounts
    }.toMap

  def printBsonTypeCounts(collectionName: String, typeCountsByField: Map[String, Map[String, Long]]): Unit = {
    println(s"BSON types in $collectionName:")
    typeCountsByField.toSeq.sortBy(_._1).foreach { case (fieldName, typeCounts) =>
      val formattedCounts = typeCounts.toSeq.sortBy(_._1).map { case (bsonType, documents) => f"$bsonType=$documents%,d" }
      println(f"  $fieldName%-15s ${formattedCounts.mkString(", ")}")
    }
  }
}
