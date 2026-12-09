package movierec.common

import org.apache.spark.sql.SparkSession

/** Builds a SparkSession wired to MinIO (S3A) and MongoDB. */
object SparkSessionFactory {

  def create(appName: String, appConfig: AppConfig): SparkSession = {
    val minioUsesTls = appConfig.minioEndpoint.startsWith("https://")

    val spark = SparkSession.builder()
      .appName(appName)
      // All BSON Dates are stored in UTC (data contract, section 4)
      .config("spark.sql.session.timeZone", "UTC")
      // MinIO through the Hadoop S3A connector
      .config("spark.hadoop.fs.s3a.endpoint", appConfig.minioEndpoint)
      .config("spark.hadoop.fs.s3a.endpoint.region", "us-east-1")
      .config("spark.hadoop.fs.s3a.access.key", appConfig.minioAccessKey)
      .config("spark.hadoop.fs.s3a.secret.key", appConfig.minioSecretKey)
      .config("spark.hadoop.fs.s3a.path.style.access", "true")
      .config("spark.hadoop.fs.s3a.connection.ssl.enabled", minioUsesTls.toString)
      .config("spark.hadoop.fs.s3a.impl", "org.apache.hadoop.fs.s3a.S3AFileSystem")
      .config(
        "spark.hadoop.fs.s3a.aws.credentials.provider",
        "org.apache.hadoop.fs.s3a.SimpleAWSCredentialsProvider"
      )
      // MongoDB Spark Connector
      .config("spark.mongodb.read.connection.uri", appConfig.mongoUri)
      .config("spark.mongodb.read.database", appConfig.mongoDatabase)
      .config("spark.mongodb.write.connection.uri", appConfig.mongoUri)
      .config("spark.mongodb.write.database", appConfig.mongoDatabase)
      .getOrCreate()

    spark.sparkContext.setLogLevel(sys.env.getOrElse("SPARK_LOG_LEVEL", "WARN"))
    spark
  }
}
