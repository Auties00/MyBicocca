package it.attendance100.mybicocca.domain.repository

import it.attendance100.mybicocca.core.notification.NotificationChannelId
import it.attendance100.mybicocca.domain.model.search.SearchNotificationItem
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.flowOf

/**
 * Domain contract over the device-local notification preferences DataStore & history table,
 * allowing both Settings and Global Search to observe live state and toggle channels/reminders
 * in-place without coupling feature modules to `:data`.
 */
interface NotificationSettingsRepository {
    fun observeChannels(): Flow<Map<NotificationChannelId, Boolean>>
    fun observeLectureRemindersEnabled(): Flow<Boolean>
    fun observeRefreshIntervalHours(): Flow<Int>
    fun observeIgnoredExamCourses(): Flow<Set<String>>

    suspend fun setChannelEnabled(channel: NotificationChannelId, enabled: Boolean)
    suspend fun setLectureRemindersEnabled(enabled: Boolean)

    suspend fun setExamCourseIgnored(courseKey: String, ignored: Boolean) {}

    fun observeNotificationHistory(): Flow<List<SearchNotificationItem>> = flowOf(emptyList())
    suspend fun markNotificationRead(historyId: Long) {}
}
