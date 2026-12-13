Movie Recommendation — MinHash LSH

1. Purpose
   This batch component recommends similar movies using the sets of users who rated each movie at least 4 out of 5. MinHash locality-sensitive hashing (LSH) identifies candidate movie pairs without comparing every possible pair directly. The component returns up to five similar movies per eligible movie. Exact Jaccard similarity is used as the reference for evaluating the approximate search.
2. Pipeline
```mermaid
flowchart LR
    A[MinIO Raw] --> B[Spark BronzeToSilver]
    B --> C[Silver ratings Parquet]
    C --> D[MovieFeatures]
    D --> E[MinHash LSH]
    E --> F[Top 5 recommendations]
    F --> G[MinIO Gold]
    F --> H[MongoDB]
    D --> I[Benchmark sample]
    I --> J[Exact Jaccard vs MinHash]
    J --> G
    J --> H
```
The recommendation job is separate from the streaming pipeline. It reads the cleaned Silver ratings and publishes results to the shared storage layer for downstream consumers.
3. Implementation
   Source directory: spark/src/main/scala/movierec/lsh/
   File	Responsibility
   MovieFeatures.scala	Filter valid ratings of at least 4, remove duplicate movie-user pairs, and build sparse binary user vectors.
   ExactJaccard.scala	Calculate exact Jaccard similarity for unique movie pairs in the benchmark sample.
   LshJob.scala	Use Spark ML MinHashLSH to find candidate pairs and run the full recommendation job.
   TopRecommendations.scala	Remove self-pairs and duplicate directed pairs, rank by similarity, and keep up to five recommendations per movie.
   Benchmark.scala	Evaluate exact and approximate top-five results on the same deterministic sample with 3, 5 and 10 hash tables.
   LshStorage.scala	Prepare output schemas, publish Parquet and MongoDB records, and remove stale recommendation records after a successful MongoDB write.


The Spark module includes the spark-mllib dependency. The root Makefile provides the lsh target for packaging and executing both jobs.
Similarity and ranking
For two movies with positive-rating user sets A and B:

J(A, B) = |A ∩ B| / |A ∪ B|

An empty union returns zero in the exact implementation. MinHash uses hash collisions to select candidate pairs; Spark computes Jaccard distance for those candidates. The similarity score is 1 - jaccardDistance. Therefore, the approximation affects which pairs are discovered, not the definition of the score for a discovered pair.

The full job uses five hash tables by default. Results are ranked by decreasing similarity, with the similar movie ID used as a deterministic tie-breaker. Self-recommendations and zero-similarity pairs are excluded. Movies without enough candidates may receive fewer than five results.
4. Storage and data contract
   MinIO
   Bucket: movierec
   Path	Description
   silver/ratings/	Cleaned ratings in Parquet format (input).
   gold/movie_similarities/	Full recommendation output.
   gold/lsh_benchmark_results/	Latest benchmark output.


MongoDB
Database: movierec
movie_similarities
Field	BSON type	Description
movieId	Int32	Source movie ID.
similarMovieId	Int32	Recommended movie ID.
similarityScore	Double	Positive Jaccard similarity, at most 1.
rank	Int32	Recommendation position from 1 to 5.
generatedAt	Date	Recommendation generation timestamp.


Recommendations are upserted using the pair (movieId, similarMovieId). Old recommendation records are removed after the new MongoDB write completes. Full refreshes should run one at a time; MinIO and MongoDB writes are not a single atomic transaction.
benchmark_results
Field	BSON type	Description
runId	String	Unique experiment identifier.
algorithm	String	MinHashLSH.
datasetSize	Int64	Number of movies in the sample.
parameters.numHashTables	Int32	Number of hash tables.
metrics.precision	Double	Precision@5.
metrics.recall	Double	Recall@5.
metrics.exactRuntimeMs	Int64	Exact reference runtime in milliseconds.
metrics.approximateRuntimeMs	Int64	LSH runtime in milliseconds.
createdAt	Date	Experiment timestamp.


Benchmark records are upserted by runId. MongoDB preserves distinct experiment records, while the Gold benchmark path represents the latest output.
5. Full-data execution results
   The following values were observed in the local MovieLens execution on 12–13 December 2026.
   Measure	Observed result
   Ratings processed	32,000,204
   Movies in Silver	87,585
   Eligible movies loaded	55,174
   Recommendations published	265,202
   Average recommendations per eligible movie	4.81 / 5
   Full job elapsed time (approx.)	30 minutes


The full recommendation job reported successful completion. The MongoDB document count matched the published recommendation count exactly.
6. Benchmark results
   A deterministic sample of 500 movies was selected. Of those, 490 had positive exact reference recommendations and were included in the quality evaluation.
- Precision@5: recovered reference recommendations divided by five recommendation slots, averaged across evaluated movies.
- Recall@5: recovered reference recommendations divided by the number of available exact top-five reference recommendations, averaged across evaluated movies.
- Runtime: elapsed time for computing and materializing the respective top-five results, excluding overall job startup and storage.
  Method	Runtime (s)	Precision@5	Recall@5	Observed speedup vs exact
  Exact Jaccard	64.703	Reference	Reference	1.00x
  MinHash LSH (3 tables)	3.675	18.29%	19.39%	17.61x
  MinHash LSH (5 tables)	2.275	25.88%	27.07%	28.44x
  MinHash LSH (10 tables)	2.362	36.73%	37.97%	27.39x


Five hash tables gave the shortest observed runtime; ten gave the highest observed precision and recall. Increasing the number of tables improved candidate coverage in this experiment, but absolute recall remained limited. These results come from one sampled experiment; caching, JVM warm-up, and execution order may affect the timings. They do not establish a full-dataset speedup or an optimal configuration for every workload.
7. Validation
   Live MongoDB checks
   Check	Observed result
   Recommendation document count	265,202
   Latest MinHash benchmark records retrieved	3
   Self-recommendations	0
   Movies with more than five results	0
   Duplicate directed movie pairs	0
   Scores or ranks outside tested ranges	0
   Sample movie ranking (movieId: 1)	Five descending similarity scores


Example of persisted recommendations for movie 1:
Rank	Similar movie ID	Similarity score
1	3114	0.306362
2	260	0.283210
3	364	0.264067
4	1210	0.260974
5	1196	0.256957


Both Gold output prefixes were observed in the MinIO console. Individual Parquet files and success markers have not yet been independently inspected in the supplied evidence.
Automated tests
Test directory: spark/src/test/scala/movierec/lsh/
Suite	Tests passed
MovieFeaturesSpec	1
ExactJaccardSpec	5
LshJobSpec	1
TopRecommendationsSpec	1
BenchmarkSpec	1
BenchmarkRunSpec	1
LshStorageSpec	1
Total	11 / 11


All seven suites completed together with zero failures or aborted suites. The final sbt invocation took 93 seconds. LshStorageSpec checks output schemas; live MongoDB checks separately validate persisted output. These are component tests, not the entire team's test suite.
8. Running the jobs
   Run from the repository root with MongoDB, MinIO, Spark, sbt, and the project's environment configuration ready. Silver ratings must already exist before executing the LSH jobs. Do not commit credentials or .env.

Package the Spark module:
sbt spark/package
If Silver data has not yet been prepared, coordinate with the team before running the batch job (it overwrites derived Silver output):
(cd spark && bash run-spark-job.sh movierec.batch.BronzeToSilver)
Run the sampled benchmark:
(cd spark && bash run-spark-job.sh movierec.lsh.Benchmark)
Run the full recommendation job:
(cd spark && bash run-spark-job.sh movierec.lsh.LshJob)
The full job was successfully executed on the local Windows machine with these requested resource settings:
(cd spark && SPARK_MASTER='local[2]' SPARK_DRIVER_MEMORY=3g SPARK_SHUFFLE_PARTITIONS=64 bash run-spark-job.sh movierec.lsh.LshJob)
On the tested Windows environment, S3A disk buffering triggered Hadoop NativeIO errors. The following session-local workaround allowed successful writes using in-memory upload buffering:
export SPARK_SUBMIT_OPTS="${SPARK_SUBMIT_OPTS:-} -Dspark.hadoop.fs.s3a.fast.upload.buffer=array -Dspark.hadoop.fs.s3a.multipart.size=16M -Dspark.hadoop.fs.s3a.fast.upload.active.blocks=1"
Apply it before running jobs if needed on the affected Windows machine. It is not a repair of the native Hadoop library, and in-memory buffering consumes JVM heap. Temporary-file cleanup warnings occurred after successful job completion.

Run all LSH tests sequentially:
sbt 'set spark / Test / parallelExecution := false' 'spark/testOnly movierec.lsh.*'
The repository also provides make lsh, which packages the module and runs the full recommendation job followed by the benchmark. No rerun is needed just to verify previously published results.
9. Status
   Implementation, local full-data execution, sampled benchmark, MongoDB validation, and all 11 component tests are complete. Remaining work: inspect Gold Parquet files and success markers, review and commit the branch, push to GitHub, and verify integration with the rest of the team.

Evidence: local Spark execution logs, MongoDB query outputs, MinIO console screenshots, and the sbt test log dated 12–13 December 2026.