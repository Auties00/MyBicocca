package it.attendance100.mybicocca.demo.repository

import android.content.Context
import androidx.work.WorkManager
import dagger.hilt.android.qualifiers.ApplicationContext
import it.attendance100.mybicocca.data.local.settings.UpdateStateStore
import it.attendance100.mybicocca.data.update.ApkDownloadWorker
import it.attendance100.mybicocca.di.ApplicationScope
import it.attendance100.mybicocca.domain.model.update.AppRelease
import it.attendance100.mybicocca.domain.model.update.DownloadState
import it.attendance100.mybicocca.domain.model.update.DownloadTarget
import it.attendance100.mybicocca.domain.model.update.PendingUpdateModal
import it.attendance100.mybicocca.domain.model.update.UpdateCheckResult
import it.attendance100.mybicocca.domain.model.update.UpdateModalKind
import it.attendance100.mybicocca.domain.model.update.UpdateStatus
import it.attendance100.mybicocca.domain.repository.UpdateRepository
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.emptyFlow
import kotlinx.coroutines.flow.flowOf
import kotlinx.coroutines.launch
import java.io.File
import javax.inject.Inject
import javax.inject.Singleton

/**
 * Every question about newer versions answered "up to date", so no update banner, modal or
 * notification ever shows, and no release listed, as the list is GitHub's. The settings still work.
 *
 * Answering is not enough to stop a download. A demo build shares its application id with debug,
 * so it can inherit a saved offer, or a download already queued, from the build it was installed
 * over. Scheduling a download therefore does nothing here, the queued one is cancelled at
 * startup, and saved offers are wiped at startup and at every check.
 */
@Singleton
class DemoUpdateRepository @Inject constructor(
    private val store: UpdateStateStore,
    @ApplicationContext context: Context,
    @ApplicationScope scope: CoroutineScope,
) : UpdateRepository {

    init {
        WorkManager.getInstance(context).cancelUniqueWork(ApkDownloadWorker.UNIQUE_WORK_NAME)
        scope.launch { forgetOffers() }
    }

    override fun observeStatus(): Flow<UpdateStatus> = flowOf(UpdateStatus.UpToDate)

    override fun observeNightlyStatus(): Flow<UpdateStatus> = flowOf(UpdateStatus.UpToDate)

    override val newUpdateEvents: Flow<AppRelease> = emptyFlow()

    override val newNightlyUpdateEvents: Flow<AppRelease> = emptyFlow()

    override suspend fun checkForUpdates(force: Boolean, announce: Boolean): UpdateCheckResult {
        forgetOffers()
        return UpdateCheckResult.UpToDate
    }

    override suspend fun getLatestStableRelease(): UpdateCheckResult = UpdateCheckResult.UpToDate

    override suspend fun availableRelease(): AppRelease? = null

    override suspend fun availableNightlyRelease(): AppRelease? = null

    override suspend fun pendingUpdateModal(): PendingUpdateModal? = null

    override fun startDownload(release: AppRelease): Boolean = false

    override suspend fun scheduleAutoDownload() = Unit

    override suspend fun setAutoDownloadOnMobileData(enabled: Boolean) = store.setAutoDownloadOnMobileData(enabled)

    // The real one follows the switch with a forced check against GitHub, which would save an offer.
    override suspend fun setNightlyEnabled(enabled: Boolean) {
        store.setNightlyEnabled(enabled)
        if (!enabled) store.clearNightlyState()
    }

    override suspend fun releases(): List<AppRelease> = emptyList()

    override val downloadState: StateFlow<DownloadState> = MutableStateFlow(DownloadState.Idle)
    override val downloadTarget: StateFlow<DownloadTarget?> = MutableStateFlow(null)
    override fun installApk(file: File) = Unit
    override suspend fun installDownloadedApk(): Boolean = false
    override fun resetDownload() = Unit
    override fun cancelDownload() = Unit
    override fun dismissDownloadError() = Unit
    override fun updatePageUrl(release: AppRelease): String = release.pageUrl
    override suspend fun setPendingUpdateModal(release: AppRelease, kind: UpdateModalKind) = Unit
    override suspend fun clearPendingUpdateModal() = store.clearPendingUpdateModal()

    override fun observeNightlyEnabled(): Flow<Boolean> = store.nightlyEnabled
    override fun observeStableAutoDownload(): Flow<Boolean> = store.stableAutoDownload
    override suspend fun setStableAutoDownload(enabled: Boolean) = store.setStableAutoDownload(enabled)
    override fun observeNightlyAutoDownload(): Flow<Boolean> = store.nightlyAutoDownload
    override suspend fun setNightlyAutoDownload(enabled: Boolean) = store.setNightlyAutoDownload(enabled)
    override fun observeAutoDownloadOnMobileData(): Flow<Boolean> = store.autoDownloadOnMobileData
    override fun observeCheckIntervalMinutes(): Flow<Int> = store.checkIntervalMinutes
    override suspend fun setCheckIntervalMinutes(minutes: Int) = store.setCheckIntervalMinutes(minutes)

    private suspend fun forgetOffers() {
        store.setUpToDate(System.currentTimeMillis())
        store.clearNightlyState()
        store.clearPendingDownloadRelease()
        store.clearPendingUpdateModal()
    }
}
