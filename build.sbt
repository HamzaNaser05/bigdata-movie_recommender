ThisBuild / scalaVersion := "2.13.18"
ThisBuild / organization := "movierec"

// Versions are pinned to the Spark runtime used by the project
// (spark-4.2.0-bin-hadoop3 ships Scala 2.13.18 and Hadoop client 3.5.0).
val sparkVersion          = "4.2.0"
val mongoConnectorVersion = "11.2.0"
val mongoDriverVersion    = "5.1.4"
val hadoopAwsVersion      = "3.5.0"
val scalaTestVersion      = "3.2.19"

lazy val spark = (project in file("spark"))
  .settings(
    name := "movie-recommender-spark",
    libraryDependencies ++= Seq(
      "org.apache.spark"  %% "spark-sql"             % sparkVersion % Provided,
      "org.apache.spark"  %% "spark-sql-kafka-0-10"  % sparkVersion,
      "org.apache.spark"  %% "spark-mllib"           % sparkVersion % Provided,
      "org.mongodb.spark" %% "mongo-spark-connector" % mongoConnectorVersion,
      "org.apache.hadoop"  % "hadoop-aws"            % hadoopAwsVersion,
      "org.mongodb"        % "mongodb-driver-sync"   % mongoDriverVersion,
      "org.scalatest"     %% "scalatest"             % scalaTestVersion % Test
    ),
    Test / fork := true,
    Test / javaOptions ++= Seq(
      "--add-opens=java.base/java.lang=ALL-UNNAMED",
      "--add-opens=java.base/java.nio=ALL-UNNAMED",
      "--add-opens=java.base/sun.nio.ch=ALL-UNNAMED",
      "--add-opens=java.base/java.util=ALL-UNNAMED",
      "--add-opens=java.base/java.lang.invoke=ALL-UNNAMED"
    )
  )

lazy val root = (project in file("."))
  .aggregate(spark)
  .settings(
    name := "bigdata-movie-recommender",
    publish / skip := true
  )