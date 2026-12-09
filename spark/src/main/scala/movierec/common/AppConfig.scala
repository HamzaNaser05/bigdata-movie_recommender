package movierec.common

/**
 * Connection settings for MongoDB and MinIO, read from environment variables.
 *
 * Defaults match the Docker Compose network (see .env.example).
 * For local development against the published ports, override:
 *   MONGO_URI=mongodb://localhost:27018/?directConnection=true
 *   MINIO_ENDPOINT=http://localhost:9000
 */
final case class AppConfig(
    mongoUri: String,
    mongoDatabase: String,
    minioEndpoint: String,
    minioAccessKey: String,
    minioSecretKey: String,
    minioBucket: String
) {
  def rawPath(fileName: String): String  = s"s3a://$minioBucket/raw/$fileName"
  def silverPath(tableName: String): String = s"s3a://$minioBucket/silver/$tableName"
  def goldPath(tableName: String): String   = s"s3a://$minioBucket/gold/$tableName"
}

object AppConfig {

  private def envOrDefault(name: String, defaultValue: String): String =
    sys.env.get(name).map(_.trim).filter(_.nonEmpty).getOrElse(defaultValue)

  private def requiredEnv(name: String): String =
    sys.env.get(name).map(_.trim).filter(_.nonEmpty).getOrElse(
      throw new IllegalStateException(s"Missing required environment variable: $name")
    )

  def fromEnvironment(): AppConfig = AppConfig(
    mongoUri       = envOrDefault("MONGO_URI", "mongodb://mongo:27017/?replicaSet=rs0"),
    mongoDatabase  = envOrDefault("MONGO_DATABASE", "movierec"),
    minioEndpoint  = envOrDefault("MINIO_ENDPOINT", "http://minio:9000"),
    minioAccessKey = requiredEnv("MINIO_ROOT_USER"),
    minioSecretKey = requiredEnv("MINIO_ROOT_PASSWORD"),
    minioBucket    = envOrDefault("MINIO_BUCKET", "movierec")
  )
}
