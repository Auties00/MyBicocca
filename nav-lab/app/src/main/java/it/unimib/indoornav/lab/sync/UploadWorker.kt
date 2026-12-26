package it.unimib.indoornav.lab.sync

import android.content.Context
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import it.unimib.indoornav.lab.LabApp

/** Sends recordings once the phone is on Wi-Fi that isn't metered. */
class UploadWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {
    override suspend fun doWork(): Result =
        if ((applicationContext as LabApp).recordingUploads.sendWaiting()) Result.success() else Result.retry()

    companion object {
        /** While one is [running] the next waits for it; else it starts at once instead of after a pause. */
        fun schedule(context: Context, running: Boolean) {
            val wifi = Constraints.Builder().setRequiredNetworkType(NetworkType.UNMETERED).build()
            WorkManager.getInstance(context).enqueueUniqueWork(
                "recordings",
                if (running) ExistingWorkPolicy.APPEND_OR_REPLACE else ExistingWorkPolicy.REPLACE,
                OneTimeWorkRequestBuilder<UploadWorker>().setConstraints(wifi).build(),
            )
        }
    }
}
