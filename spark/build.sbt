ThisBuild / scalaVersion := "2.13.18"
ThisBuild / organization := "movierec"

// Versions are pinned to the Spark runtime used by the project
// (spark-4.2.0-bin-hadoop3 ships Scala 2.13.18 and Hadoop client 3.5.0).
val sparkVersion          = "4.2.0"
val mongoConnectorVersion = "11.2.0" // MongoDB Spark Connector 11.x targets Spark 4 / Scala 2.13
val mongoDriverVersion    = "5.1.4"  // version resolved by connector 11.2.0 ([5.1.1,5.1.99))
val hadoopAwsVersion      = "3.5.0"  // must match the Hadoop client bundled with Spark
val scalaTestVersion      = "3.2.19"

lazy val root = (project in file("."))
  .settings(
    name := "movie-recommender-spark",
    libraryDependencies ++= Seq(
      // Provided by spark-submit at runtime
      "org.apache.spark" %% "spark-sql" % sparkVersion % Provided,
      // Runtime connectors; pass the same coordinates to spark-submit --packages
      "org.mongodb.spark" %% "mongo-spark-connector" % mongoConnectorVersion,
      "org.apache.hadoop"  % "hadoop-aws"            % hadoopAwsVersion,
      // Already a runtime dependency of the connector (same version); declared so that
      // integration checks can use the driver directly (ping, cleanup of test documents)
      "org.mongodb" % "mongodb-driver-sync" % mongoDriverVersion,
      // Unit tests (no external services required)
      "org.scalatest" %% "scalatest" % scalaTestVersion % Test
    ),
    // Spark needs its own JVM with module access flags when running in tests
    Test / fork := true,
    Test / javaOptions ++= Seq(
      "--add-opens=java.base/java.lang=ALL-UNNAMED",
      "--add-opens=java.base/java.nio=ALL-UNNAMED",
      "--add-opens=java.base/sun.nio.ch=ALL-UNNAMED",
      "--add-opens=java.base/java.util=ALL-UNNAMED",
      "--add-opens=java.base/java.lang.invoke=ALL-UNNAMED"
    )
  )
