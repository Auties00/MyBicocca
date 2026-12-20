package it.attendance100.mybicocca.ui.screen.settings.subscreen.notifications

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import dagger.hilt.android.lifecycle.HiltViewModel
import it.attendance100.mybicocca.data.auth.SessionManager
import it.attendance100.mybicocca.data.local.exam.ExamCacheDao
import it.attendance100.mybicocca.data.mapper.exam.toDomain
import it.attendance100.mybicocca.core.notification.NotificationChannelGroupId
import it.attendance100.mybicocca.core.notification.NotificationChannelId
import it.attendance100.mybicocca.data.local.notification.NotificationHistoryDao
import it.attendance100.mybicocca.data.local.notification.NotificationHistoryEntity
import it.attendance100.mybicocca.data.local.settings.NotificationSettingsStore
import it.attendance100.mybicocca.data.notification.NotificationHistoryRoutes
import it.attendance100.mybicocca.data.notification.UniversityNotificationRefreshScheduler
import it.attendance100.mybicocca.domain.usecase.notification.SubmitNotificationRouteUseCase
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.flatMapLatest
import kotlinx.coroutines.flow.flowOf
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.launch
import javax.inject.Inject
import it.attendance100.mybicocca.domain.model.career.newestOpenOrFirst

@HiltViewModel
@OptIn(ExperimentalCoroutinesApi::class)
class NotificationsViewModel @Inject constructor(
    private val settings: NotificationSettingsStore,
    private val history: NotificationHistoryDao,
    private val examCache: ExamCacheDao,
    private val sessionManager: SessionManager,
    private val submitNotificationRoute: SubmitNotificationRouteUseCase,
    private val refreshScheduler: UniversityNotificationRefreshScheduler,
) : ViewModel() {
    val channels = settings.channels
    val refreshIntervalHours = settings.refreshIntervalHours
    val ignoredExamCourses = settings.ignoredExamCourses
    val lectureRemindersEnabled = settings.lectureRemindersEnabled
    val examCourses: Flow<List<ExamCourseNotificationChoice>> = sessionManager.activeAccount.flatMapLatest { account ->
        val career = account?.academic?.careers?.newestOpenOrFirst()
        if (career == null) flowOf(emptyList())
        else examCache.observeCalls(career.id.value).map { rows ->
            rows.map { it.toDomain() }
                .filter { !it.activityCode.isNullOrBlank() }
                .distinctBy { it.activityCode }
                .map { ExamCourseNotificationChoice(it.activityCode!!, it.activityDescription.orEmpty()) }
                .sortedBy { it.name.lowercase() }
        }
    }
    val entries: Flow<List<NotificationHistoryEntity>> = history.observeAll()

    fun setChannelEnabled(channel: NotificationChannelId, enabled: Boolean) {
        viewModelScope.launch { settings.setChannelEnabled(channel, enabled) }
    }

    fun setRefreshIntervalHours(hours: Int) {
        viewModelScope.launch { settings.setRefreshIntervalHours(hours) }
    }

    fun setExamCourseIgnored(code: String, ignored: Boolean) {
        viewModelScope.launch { settings.setExamCourseIgnored(code, ignored) }
    }

    fun setLectureRemindersEnabled(enabled: Boolean) {
        viewModelScope.launch {
            settings.setLectureRemindersEnabled(enabled)
            if (enabled) refreshScheduler.refreshNow()
        }
    }

    fun reminderDays(channel: NotificationChannelId) = settings.reminderDays(channel)

    fun reminderOffsetsMinutes(channel: NotificationChannelId) = settings.reminderOffsetsMinutes(channel)

    fun customReminderOffsetsMinutes(channel: NotificationChannelId) = settings.customReminderOffsetsMinutes(channel)

    fun setReminderDays(channel: NotificationChannelId, days: Set<Int>) {
        viewModelScope.launch { settings.setReminderDays(channel, days) }
    }

    fun setReminderOffsetsMinutes(channel: NotificationChannelId, offsets: Set<Int>) {
        viewModelScope.launch {
            settings.setReminderOffsetsMinutes(channel, offsets)
            refreshScheduler.refreshNow()
        }
    }

    fun addCustomReminderOffset(channel: NotificationChannelId, minutes: Int) {
        viewModelScope.launch {
            settings.addCustomReminderOffset(channel, minutes)
            refreshScheduler.refreshNow()
        }
    }

    fun removeCustomReminderOffset(channel: NotificationChannelId, minutes: Int) {
        viewModelScope.launch {
            settings.removeCustomReminderOffset(channel, minutes)
            refreshScheduler.refreshNow()
        }
    }

    fun activate(entry: NotificationHistoryEntity) {
        viewModelScope.launch {
            history.markRead(entry.historyId, System.currentTimeMillis())
            NotificationHistoryRoutes.routeFor(entry.routeKey)?.let { route ->
                submitNotificationRoute(route)
            }
        }
    }

    fun clearHistory() {
        viewModelScope.launch { history.deleteAll() }
    }
}

data class ExamCourseNotificationChoice(val code: String, val name: String)
