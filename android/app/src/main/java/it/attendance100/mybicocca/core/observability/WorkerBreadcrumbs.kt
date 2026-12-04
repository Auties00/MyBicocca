package it.attendance100.mybicocca.core.observability

import androidx.work.ListenableWorker

/**
 * Leaves "[worker] success|retry|failure" in the crash-report log and returns this result, so a
 * background job's last runs show up next to a crash or a handled error. Only the result's kind
 * is written: its output data could hold anything.
 */
fun ListenableWorker.Result.breadcrumb(worker: String): ListenableWorker.Result = also {
    val kind = when (this) {
        is ListenableWorker.Result.Success -> "success"
        is ListenableWorker.Result.Retry -> "retry"
        else -> "failure"
    }
    Telemetry.breadcrumb("worker $worker $kind")
}
