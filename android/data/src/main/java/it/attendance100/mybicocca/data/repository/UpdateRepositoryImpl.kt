package it.attendance100.mybicocca.data.repository

import android.content.Context
import dagger.hilt.android.qualifiers.ApplicationContext
import it.attendance100.mybicocca.di.ApplicationScope
import kotlinx.coroutines.CoroutineScope
import it.attendance100.mybicocca.core.version.AppBuildInfo
import it.attendance100.mybicocca.core.version.SemVer
import it.attendance100.mybicocca.core.version.isNewerThanRunningBuild
import it.attendance100.mybicocca.core.version.isRunningBuild
import it.attendance100.mybicocca.data.local.settings.PersistedUpdateState
import it.attendance100.mybicocca.data.local.settings.UpdateStateStore
import it.attendance100.mybicocca.data.mapper.update.latestNightlyOrNull
import it.attendance100.mybicocca.data.mapper.update.toAppReleaseOrNull
import it.attendance100.mybicocca.data.mapper.update.toNightlyAppReleaseOrNull
import it.attendance100.mybicocca.core.notification.NotificationId
import it.attendance100.mybicocca.data.notification.AppNotifier
import it.attendance100.mybicocca.data.notification.UpdateNotifications
import it.attendance100.mybicocca.data.update.ApkDownloader
import androidx.work.WorkManager
import it.attendance100.mybicocca.data.update.ApkDownloadWorker
import it.attendance100.mybicocca.data.update.GithubReleaseApi
import it.attendance100.mybicocca.data.update.InstallSourceProvider
import it.attendance100.mybicocca.data.update.availableRelease
import it.attendance100.mybicocca.domain.model.update.AppRelease
import it.attendance100.mybicocca.domain.model.update.DistributionSource
import it.attendance100.mybicocca.domain.model.update.DownloadState
import it.attendance100.mybicocca.domain.model.update.DownloadTarget
import it.attendance100.mybicocca.domain.model.update.isActive
import it.attendance100.mybicocca.domain.model.update.PendingUpdateModal
import it.attendance100.mybicocca.domain.model.update.UpdateModalKind
import it.attendance100.mybicocca.domain.model.update.UpdateCheckResult
import it.attendance100.mybicocca.domain.model.update.UpdateStatus
import it.attendance100.mybicocca.domain.repository.UpdateRepository
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.receiveAsFlow
import kotlinx.coroutines.flow.StateFlow
import java.io.File
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.launch
import kotlinx.coroutines.async
import javax.inject.Inject
import javax.inject.Singleton

/**
 * Update repository over the GitHub Releases API and the persisted [UpdateStateStore].
 *
 * The persisted state is the single source of truth the Settings tile observes; every check
 * writes through to it, and is serialized by a mutex so a manual tap and a background check never
 * race the network or the store. `announce` is independent of `force`: a version is marked
 * "already notified" the first time any check discovers it, whether or not that check announced
 * it, so a suppressed discovery still blocks a later announcing check from re-raising the
 * snackbar for a version the user already saw directly.
 *
 * Version comparison is installed [AppBuildInfo.versionName] vs the release tag, via [SemVer];
 * an unparseable tag is treated as not-newer rather than a phantom update.
 */
@Singleton
class UpdateRepositoryImpl @Inject constructor(
    @ApplicationContext private val context: Context,
    @ApplicationScope private val scope: CoroutineScope,
    private val githubApi: GithubReleaseApi,
    private val store: UpdateStateStore,
    private val installSourceProvider: InstallSourceProvider,
    private val apkDownloader: ApkDownloader,
    private val notifier: AppNotifier,
) : UpdateRepository {

    override val downloadState: StateFlow<DownloadState> = apkDownloader.downloadState

    override val downloadTarget: StateFlow<DownloadTarget?> = apkDownloader.downloadTarget

    /**
     * Every download goes through [ApkDownloadWorker], so it runs inside a foreground service and
     * survives the app being backgrounded — which a download started on a plain coroutine does
     * not: the OS freezes and then kills it seconds later.
     *
     * The release is persisted and requested by name rather than resolved from a channel. A tap
     * means *this* release, and one of them can't be named any other way: restore-to-stable is a
     * downgrade fetched straight from GitHub, so it never lands in either channel's slot and a
     * channel-reading worker would silently download nothing.
     *
     * Marking it enqueued is synchronous so the button reacts on the tap rather than when
     * WorkManager gets round to it.
     */
    override fun startDownload(release: AppRelease): Boolean {
        // WorkManager's KEEP policy would drop a duplicate request silently, leaving the caller
        // believing its release is the one downloading. Refusing here says so out loud instead.
        if (downloadState.value.isActive) return false

        apkDownloader.markEnqueued(release)
        scope.launch {
            store.setPendingDownloadRelease(release)
            ApkDownloadWorker.enqueue(context, ApkDownloadWorker.SOURCE_EXPLICIT)
        }
        return true
    }

    override fun installApk(file: File) = apkDownloader.installApk(file)

    override suspend fun installDownloadedApk(): Boolean {
        val file = apkDownloader.downloadedApk() ?: return false
        apkDownloader.installApk(file)
        return true
    }

    override fun resetDownload() = apkDownloader.resetState()

    /**
     * The single definition of "stop this download", used by the notification's Cancel action and
     * by backing out of a channel change. Cancelling the worker is what stops the transfer — it
     * cancels the coroutine `download` runs in — and resetting is what stops the UI still
     * describing it.
     */
    override fun cancelDownload() {
        WorkManager.getInstance(context).cancelUniqueWork(ApkDownloadWorker.UNIQUE_WORK_NAME)
        apkDownloader.resetState()
        notifier.cancel(NotificationId.UpdateProgress)
    }

    override fun dismissDownloadError() = apkDownloader.dismissError()

    private val checkMutex = Mutex()
    private val nightlyMutex = Mutex()
    private val _events = Channel<AppRelease>(Channel.BUFFERED)
    private val _nightlyEvents = Channel<AppRelease>(Channel.BUFFERED)

    private val distributionSource: DistributionSource by lazy { installSourceProvider.resolve() }

    override val newUpdateEvents: Flow<AppRelease> = _events.receiveAsFlow()
    override val newNightlyUpdateEvents: Flow<AppRelease> = _nightlyEvents.receiveAsFlow()

    override fun observeNightlyEnabled(): Flow<Boolean> = store.nightlyEnabled

    override suspend fun setNightlyEnabled(enabled: Boolean) {
        store.setNightlyEnabled(enabled)
        if (!enabled) {
            store.clearNightlyState()
            // The channel is off; an outstanding offer from it is no longer anything the user can
            // act on, and the tray keeps it long after the state behind it is gone.
            notifier.cancel(NotificationId.NightlyUpdateAvailable)
        } else {
            // Forced check to populate the state; not announced, the user is already looking at
            // the toggle they just flipped.
            checkForNightlyUpdate(force = true, announce = false)
        }
    }

    override fun observeStableAutoDownload(): Flow<Boolean> = store.stableAutoDownload
    override suspend fun setStableAutoDownload(enabled: Boolean) = store.setStableAutoDownload(enabled)

    override fun observeNightlyAutoDownload(): Flow<Boolean> = store.nightlyAutoDownload
    override suspend fun setNightlyAutoDownload(enabled: Boolean) = store.setNightlyAutoDownload(enabled)

    override fun observeAutoDownloadOnMobileData(): Flow<Boolean> = store.autoDownloadOnMobileData

    override suspend fun setAutoDownloadOnMobileData(enabled: Boolean) {
        store.setAutoDownloadOnMobileData(enabled)
        // A download already waiting was queued under the old answer; re-asking replaces it.
        scheduleAutoDownload()
    }

    /**
     * Which channel, if any, should be downloaded now — at most one — and on which networks.
     *
     * Both channels can have an update waiting at once, but there is a single downloaded-APK slot
     * app-wide, so downloading both would leave only the second one recorded and the first's file
     * orphaned; the download worker is single-slot for the same reason.
     *
     * Stable wins, matching the precedence [availableRelease] already offers updates in. The loser
     * isn't starved: installing the winner clears its slot, and the next check offers the other
     * one.
     *
     * None when the winner is already downloaded. An update the user hasn't installed yet stays
     * "available" at every check, and running the download again each time would start a
     * foreground service and re-post "ready to install" every few hours, for as long as they
     * leave it.
     */
    override suspend fun scheduleAutoDownload() {
        val source = autoDownloadSource() ?: return
        ApkDownloadWorker.enqueue(
            context,
            source,
            allowMobileData = store.autoDownloadOnMobileData.first(),
        )
    }

    private suspend fun autoDownloadSource(): String? {
        val stable = store.state.first().availableRelease()
        if (stable != null && store.stableAutoDownload.first()) {
            return ApkDownloadWorker.SOURCE_STABLE.takeUnless { apkDownloader.hasDownloaded(stable) }
        }

        if (!store.nightlyEnabled.first()) return null

        val nightly = store.nightlyState.first().availableRelease()
        if (nightly != null && store.nightlyAutoDownload.first()) {
            return ApkDownloadWorker.SOURCE_NIGHTLY.takeUnless { apkDownloader.hasDownloaded(nightly) }
        }

        return null
    }


    override fun observeCheckIntervalMinutes(): Flow<Int> = store.checkIntervalMinutes
    override suspend fun setCheckIntervalMinutes(minutes: Int) = store.setCheckIntervalMinutes(minutes)

    override fun observeNightlyStatus(): Flow<UpdateStatus> =
        store.nightlyState
            .map { persisted ->
                when {
                    persisted.lastCheckedAtMs == null -> UpdateStatus.Unknown
                    else -> persisted.availableRelease()
                        ?.let { UpdateStatus.UpdateAvailable(it) }
                        ?: UpdateStatus.UpToDate
                }
            }
            .distinctUntilChanged()

    override fun observeStatus(): Flow<UpdateStatus> =
        store.state
            .map { persisted ->
                when {
                    persisted.lastCheckedAtMs == null -> UpdateStatus.Unknown
                    // Re-validate the persisted flag against the running build: once the user has
                    // installed the update, the release is no longer newer than us, so the tile
                    // clears immediately instead of waiting for the next daily check to rewrite it.
                    persisted.available && persisted.release != null &&
                            isNewerThanRunningBuild(persisted.release.versionName) ->
                        UpdateStatus.UpdateAvailable(persisted.release)

                    else -> UpdateStatus.UpToDate
                }
            }
            .distinctUntilChanged()

    override suspend fun checkForUpdates(force: Boolean, announce: Boolean): UpdateCheckResult = coroutineScope {
        // Trigger nightly check in parallel (it has its own internal error boundary)
        val nightlyJob = if (store.nightlyEnabled.first()) {
            async { checkForNightlyUpdate(force, announce) }
        } else null
        
        val stableResult = checkMutex.withLock {
            val current = store.state.first()
            val now = System.currentTimeMillis()

            if (!force && current.lastCheckedAtMs != null && now - current.lastCheckedAtMs < DAILY_TTL_MS) {
                return@withLock current.toCheckResult()
            }

            val latest = try {
                withContext(Dispatchers.IO) { githubApi.getLatestRelease()?.toAppReleaseOrNull() }
            } catch (cause: Throwable) {
                return@withLock UpdateCheckResult.Failed(cause)
            }

            if (latest == null) {
                store.setUpToDate(now)
                return@withLock UpdateCheckResult.UpToDate
            }

            if (!isNewerThanRunningBuild(latest.versionName)) {
                store.setUpToDate(now)
                // Whatever we last offered is gone — installed, or withdrawn upstream. A tray
                // notification outlives the state that produced it, so it has to be taken back
                // here rather than left pointing at nothing.
                notifier.cancel(NotificationId.UpdateAvailable)
                return@withLock UpdateCheckResult.UpToDate
            }

            store.setUpdateAvailable(latest, now)

            // First time this version surfaces, mark it notified regardless of whether it's announced.
            if (latest.versionName != current.lastNotifiedVersion) {
                store.setLastNotifiedVersion(latest.versionName)
                if (announce) {
                    _events.trySend(latest)
                    notifyAvailable(latest, autoDownloading = store.stableAutoDownload.first())
                }
            }

            UpdateCheckResult.UpdateAvailable(latest)
        }
        
        val nightlyResult = nightlyJob?.await()
        if (nightlyResult is UpdateCheckResult.UpdateAvailable) {
            return@coroutineScope nightlyResult
        }
        return@coroutineScope stableResult
    }

    /**
     * Posts "a new version is available" at the point of discovery, which is the only place that
     * reliably runs.
     *
     * The alternative — collecting [newUpdateEvents] — cannot work: it is a single-consumer
     * channel, so a second collector would *steal* events from the shell rather than duplicate
     * them, and any process-wide collector would have to be started from `Application.onCreate`
     * to exist at all on the run that matters, the periodic check with the app never opened.
     *
     * Not posted when the update is [autoDownloading]: the download starting on its own is the
     * announcement, and the progress notification is already on its way. Announcing first would
     * be two notifications for one event, the first of them immediately stale.
     *
     * Never posted for the build already running — the same reconciliation `availableRelease()`
     * applies to the stored flag. Both checks already rule it out by version before getting here;
     * this is the backstop for a build whose version can't be compared.
     */
    private fun notifyAvailable(release: AppRelease, autoDownloading: Boolean) {
        if (autoDownloading || release.isRunningBuild()) return
        notifier.post(UpdateNotifications.updateAvailable(context, release.versionName))
    }

    private fun notifyNightlyAvailable(release: AppRelease, autoDownloading: Boolean) {
        if (autoDownloading || release.isRunningBuild()) return
        notifier.post(UpdateNotifications.nightlyUpdateAvailable(context, release.versionName))
    }

    override suspend fun availableNightlyRelease(): AppRelease? =
        store.nightlyState.first().availableRelease()

    /**
     * Drops a remembered sheet whose release is the build now running, and forgets it for good.
     * The record is only cleared when a sheet is closed, and installing from one replaces the
     * process before that can happen — so without this, installing an update and reopening the app
     * puts the sheet back, offering what was just installed.
     */
    override suspend fun pendingUpdateModal(): PendingUpdateModal? {
        val pending = store.pendingUpdateModal.first() ?: return null
        if (!pending.release.isRunningBuild()) return pending

        store.clearPendingUpdateModal()
        return null
    }

    override suspend fun setPendingUpdateModal(release: AppRelease, kind: UpdateModalKind) =
        store.setPendingUpdateModal(release, kind)

    override suspend fun clearPendingUpdateModal() = store.clearPendingUpdateModal()

    override suspend fun availableRelease(): AppRelease? =
        store.state.first().availableRelease() ?: store.nightlyState.first().availableRelease()

    override suspend fun getLatestStableRelease(): UpdateCheckResult = withContext(Dispatchers.IO) {
        try {
            val latest = githubApi.getLatestRelease()?.toAppReleaseOrNull()
            if (latest != null) UpdateCheckResult.UpdateAvailable(latest) else UpdateCheckResult.UpToDate
        } catch (cause: Throwable) {
            UpdateCheckResult.Failed(cause)
        }
    }

    /**
     * The nightly counterpart of the stable check in [checkForUpdates], and shaped like it: every
     * nightly is its own pre-release with a version of its own (`0.0.6-nightly.12`), so "is there
     * a newer one" is a [SemVer] comparison against the running build rather than a guess from
     * what was last seen upstream.
     *
     * Throttled to one look per half-hour slot when not forced, and nothing is reported back for
     * a skipped or failed look: it's a beta channel, and the stable result is what the caller
     * falls back to.
     */
    private suspend fun checkForNightlyUpdate(force: Boolean, announce: Boolean): UpdateCheckResult? = nightlyMutex.withLock {
        val current = store.nightlyState.first()
        val now = System.currentTimeMillis()

        if (!force && current.lastCheckedAtMs != null) {
            val currentSlot = now / NIGHTLY_SLOT_MS
            val lastSlot = current.lastCheckedAtMs / NIGHTLY_SLOT_MS
            if (currentSlot == lastSlot) return@withLock null
        }

        val latest = try {
            withContext(Dispatchers.IO) {
                githubApi.getReleases().latestNightlyOrNull()?.toNightlyAppReleaseOrNull()
            }
        } catch (cause: Throwable) {
            // Nightly checks silently swallow errors since it's an internal beta feature
            return@withLock null
        }

        if (latest == null || !isNewerThanRunningBuild(latest.versionName)) {
            store.setNightlyUpToDate(now)
            // Whatever was last offered has been installed or overtaken; its notification goes
            // with it, as on the stable channel.
            notifier.cancel(NotificationId.NightlyUpdateAvailable)
            return@withLock UpdateCheckResult.UpToDate
        }

        store.setNightlyUpdateAvailable(latest, now)

        // First time this nightly surfaces, mark it notified regardless of whether it's announced.
        if (latest.versionName != current.lastNotifiedVersion) {
            store.setNightlyLastNotifiedVersion(latest.versionName)
            if (announce) {
                _nightlyEvents.trySend(latest)
                notifyNightlyAvailable(latest, autoDownloading = store.nightlyAutoDownload.first())
            }
        }

        UpdateCheckResult.UpdateAvailable(latest)
    }

    /**
     * Every stable release, plus the newest nightly for someone on the nightly channel, newest
     * first — the GitHub releases page, minus the nightlies nobody needs any more.
     *
     * The nightly comes from the same response rather than the stored offer, so it's listed
     * whether or not it's the build already running; the offer is cleared once it's installed.
     * Older nightlies are left out — CI keeps the last ten for rollback, but in this list they'd
     * only bury the releases — and so is a nightly a stable release has since overtaken.
     */
    override suspend fun releases(): List<AppRelease> = withContext(Dispatchers.IO) {
        val all = githubApi.getReleases()
        val stableReleases = all
            .filterNot { it.prerelease }
            .mapNotNull { it.toAppReleaseOrNull() }

        val nightly = if (store.nightlyEnabled.first()) {
            all.latestNightlyOrNull()?.toNightlyAppReleaseOrNull()?.takeIf { nightly ->
                stableReleases.all { SemVer.isNewer(nightly.versionName, it.versionName) }
            }
        } else {
            null
        }

        (listOfNotNull(nightly) + stableReleases).sortedByDescending { it.publishedAt }
    }

    override fun updatePageUrl(release: AppRelease): String = when (distributionSource) {
        DistributionSource.GITHUB -> release.pageUrl
        DistributionSource.PLAY_STORE ->
            "https://play.google.com/store/apps/details?id=${AppBuildInfo.applicationId}"
    }

    private fun PersistedUpdateState.toCheckResult(): UpdateCheckResult =
        if (available && release != null && isNewerThanRunningBuild(release.versionName))
            UpdateCheckResult.UpdateAvailable(release)
        else UpdateCheckResult.UpToDate

    private companion object {
        const val DAILY_TTL_MS = 24L * 60 * 60 * 1000
        const val NIGHTLY_SLOT_MS = 30L * 60 * 1000
    }
}
