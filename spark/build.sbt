ThisBuild / scalaVersion := "2.13.18"
ThisBuild / organization := "movierec"

lazy val root = (project in file("."))
  .settings(name := "movie-recommender-spark")
