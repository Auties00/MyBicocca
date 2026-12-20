package it.attendance100.mybicocca.data.repository

import it.attendance100.mybicocca.core.notification.NotificationChannelId
import it.attendance100.mybicocca.core.time.AppClock
import it.attendance100.mybicocca.data.local.notification.NotificationHistoryDao
import it.attendance100.mybicocca.data.local.settings.NotificationSettingsStore
import it.attendance100.mybicocca.data.notification.UniversityNotificationRefreshScheduler
import it.attendance100.mybicocca.domain.model.search.SearchNotificationItem
import it.attendance100.mybicocca.domain.repository.NotificationSettingsRepository
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.map
import javax.inject.Inject
import javax.inject.Singleton

@Singleton
class NotificationSettingsRepositoryImpl @Inject constructor(
    private val store: NotificationSettingsStore,
    private val historyDao: NotificationHistoryDao,
    private val refreshScheduler: UniversityNotificationRefreshScheduler,
) : NotificationSettingsRepository {

    override fun observeChannels(): Flow<Map<NotificationChannelId, Boolean>> = store.channels

    override fun observeLectureRemindersEnabled(): Flow<Boolean> = store.lectureRemindersEnabled

    override fun observeRefreshIntervalHours(): Flow<Int> = store.refreshIntervalHours

    override fun observeIgnoredExamCourses(): Flow<Set<String>> = store.ignoredExamCourses

    override suspend fun setChannelEnabled(channel: NotificationChannelId, enabled: Boolean) {
        store.setChannelEnabled(channel, enabled)
    }

    override suspend fun setLectureRemindersEnabled(enabled: Boolean) {
        store.setLectureRemindersEnabled(enabled)
        // Schedules the reminders for upcoming lectures now rather than at the next periodic run.
        if (enabled) refreshScheduler.refreshNow()
    }

    override suspend fun setExamCourseIgnored(courseKey: String, ignored: Boolean) {
        store.setExamCourseIgnored(courseKey, ignored)
    }

    override fun observeNotificationHistory(): Flow<List<SearchNotificationItem>> =
        historyDao.observeAll().map { rows ->
            rows.map { row ->
                SearchNotificationItem(
                    historyId = row.historyId,
                    channelId = row.channelId,
                    title = row.title,
                    text = row.text,
                    bigText = row.bigText,
                    routeKey = row.routeKey,
                    createdAtMs = row.createdAtMs,
                    readAtMs = row.readAtMs,
                )
            }
        }

    override suspend fun markNotificationRead(historyId: Long) {
        historyDao.markRead(historyId, AppClock.clock.millis())
    }
}
