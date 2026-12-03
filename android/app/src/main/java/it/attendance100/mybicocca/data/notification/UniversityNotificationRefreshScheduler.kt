package it.attendance100.mybicocca.data.notification

import android.content.Context
import androidx.work.Constraints
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager
import dagger.hilt.android.qualifiers.ApplicationContext
import it.attendance100.mybicocca.data.local.settings.NotificationSettingsStore
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.flow.collect
import kotlinx.coroutines.launch
import java.util.concurrent.TimeUnit
import javax.inject.Inject
import javax.inject.Singleton

/** Follows the user's refresh interval and keeps a connected-network refresh scheduled. */
@Singleton
class UniversityNotificationRefreshScheduler @Inject constructor(
    @ApplicationContext private val context: Context,
    private val settings: NotificationSettingsStore,
    @it.attendance100.mybicocca.di.ApplicationScope private val scope: CoroutineScope,
) {
    fun start() {
        scope.launch {
            settings.refreshIntervalHours.collect(::schedule)
        }
    }

    fun refreshNow() {
        WorkManager.getInstance(context).enqueueUniqueWork(
            IMMEDIATE_WORK_NAME,
            ExistingWorkPolicy.APPEND_OR_REPLACE,
            OneTimeWorkRequestBuilder<UniversityNotificationRefreshWorker>()
                .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
                .build(),
        )
    }

    private fun schedule(hours: Int) {
        val request = PeriodicWorkRequestBuilder<UniversityNotificationRefreshWorker>(hours.toLong(), TimeUnit.HOURS)
            .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
            .build()
        WorkManager.getInstance(context).enqueueUniquePeriodicWork(
            WORK_NAME,
            ExistingPeriodicWorkPolicy.UPDATE,
            request,
        )
    }

    private companion object {
        const val WORK_NAME = "university_notification_refresh"
        const val IMMEDIATE_WORK_NAME = "university_notification_refresh_immediate"
    }
}
