package movierec.common

/** Measures and prints the wall-clock duration of a job step. */
object JobTimer {

  def timed[T](stepName: String)(step: => T): T = {
    val startNanos = System.nanoTime()
    val result     = step
    val elapsedMs  = (System.nanoTime() - startNanos) / 1000000
    println(f"[TIMER] $stepName%-45s $elapsedMs%,10d ms")
    result
  }
}
