package it.attendance100.mybicocca.data.local.settings

import androidx.datastore.core.DataStore
import androidx.datastore.preferences.core.Preferences
import androidx.datastore.preferences.core.booleanPreferencesKey
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.intPreferencesKey
import androidx.datastore.preferences.core.stringSetPreferencesKey
import it.attendance100.mybicocca.core.notification.NotificationChannelGroupId
import it.attendance100.mybicocca.core.notification.NotificationChannelId
import it.attendance100.mybicocca.di.ApplicationScope
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.launch
import java.util.concurrent.atomic.AtomicReference
import javax.inject.Inject
import javax.inject.Singleton

/** Persists notification preferences in the shared `mybicocca_settings` DataStore. */
@Singleton
class NotificationSettingsStore @Inject constructor(
    private val dataStore: DataStore<Preferences>,
    @ApplicationScope scope: CoroutineScope,
) {

    private val channelCache = AtomicReference(defaultChannels())
    private val ignoredExamCourseCache = AtomicReference<Set<String>>(emptySet())
    private val lectureRemindersCache = AtomicReference(false)

    init {
        scope.launch {
            dataStore.data.collect { prefs ->
                channelCache.set(channelValues(prefs))
                ignoredExamCourseCache.set(prefs[IGNORED_EXAM_COURSES_KEY].orEmpty())
                lectureRemindersCache.set(prefs[LECTURE_REMINDERS_ENABLED_KEY] ?: false)
            }
        }
    }

    /** In-app notification types mirror the app-owned Android channels. */
    val channels: Flow<Map<NotificationChannelId, Boolean>> = dataStore.data.map(::channelValues)

    /** Synchronous snapshot for [it.attendance100.mybicocca.data.notification.AppNotifier]. */
    fun channelEnabled(channel: NotificationChannelId): Boolean =
        channelCache.get()[channel] ?: true

    suspend fun setChannelEnabled(channel: NotificationChannelId, enabled: Boolean) {
        dataStore.edit { prefs -> prefs[channelKey(channel)] = enabled }
        channelCache.updateAndGet { current -> current + (channel to enabled) }
    }

    val refreshIntervalHours: Flow<Int> = dataStore.data.map { prefs ->
        prefs[REFRESH_INTERVAL_HOURS_KEY] ?: DEFAULT_REFRESH_INTERVAL_HOURS
    }

    fun reminderDays(channel: NotificationChannelId): Flow<Set<Int>> = dataStore.data.map { prefs ->
        prefs[reminderDaysKey(channel)]?.mapNotNull(String::toIntOrNull)?.toSet() ?: defaultReminderDays(channel)
    }

    /** Reminder offsets are stored in minutes so minute, hour, day and week presets share one scale. */
    fun reminderOffsetsMinutes(channel: NotificationChannelId): Flow<Set<Int>> = dataStore.data.map { prefs ->
        prefs[reminderOffsetsMinutesKey(channel)]?.mapNotNull(String::toIntOrNull)?.toSet()
            ?: prefs[reminderDaysKey(channel)]?.mapNotNull(String::toIntOrNull)?.mapTo(mutableSetOf()) { it * MINUTES_PER_DAY }
            ?: defaultReminderDays(channel).mapTo(mutableSetOf()) { it * MINUTES_PER_DAY }
    }

    fun customReminderOffsetsMinutes(channel: NotificationChannelId): Flow<Set<Int>> = dataStore.data.map { prefs ->
        prefs[customReminderOffsetsMinutesKey(channel)].orEmpty().mapNotNull(String::toIntOrNull).toSet()
    }

    suspend fun setRefreshIntervalHours(hours: Int) {
        require(hours in REFRESH_INTERVAL_OPTIONS)
        dataStore.edit { prefs -> prefs[REFRESH_INTERVAL_HOURS_KEY] = hours }
    }

    suspend fun setReminderDays(channel: NotificationChannelId, days: Set<Int>) {
        require(days.all { it in reminderDayOptions(channel) })
        dataStore.edit { prefs ->
            prefs[reminderDaysKey(channel)] = days.map(Int::toString).toSet()
            prefs[reminderOffsetsMinutesKey(channel)] = days.map { it * MINUTES_PER_DAY }.map(Int::toString).toSet()
        }
    }

    suspend fun setReminderOffsetsMinutes(channel: NotificationChannelId, offsets: Set<Int>) {
        val valid = builtInReminderOffsetsMinutes(channel) + customReminderOffsetsMinutes(channel).first()
        require(offsets.all { it in valid })
        dataStore.edit { prefs -> prefs[reminderOffsetsMinutesKey(channel)] = offsets.map(Int::toString).toSet() }
    }

    suspend fun addCustomReminderOffset(channel: NotificationChannelId, minutes: Int) {
        require(minutes in 1..MAX_REMINDER_OFFSET_MINUTES)
        dataStore.edit { prefs ->
            val builtIn = builtInReminderOffsetsMinutes(channel)
            val custom = prefs[customReminderOffsetsMinutesKey(channel)].orEmpty().mapNotNull(String::toIntOrNull).toSet()
            require(minutes !in builtIn && minutes !in custom) { "Reminder already exists" }
            prefs[customReminderOffsetsMinutesKey(channel)] = (custom + minutes).map(Int::toString).toSet()
            val selected = readReminderOffsets(prefs, channel)
            prefs[reminderOffsetsMinutesKey(channel)] = (selected + minutes).map(Int::toString).toSet()
        }
    }

    suspend fun removeCustomReminderOffset(channel: NotificationChannelId, minutes: Int) {
        dataStore.edit { prefs ->
            prefs[customReminderOffsetsMinutesKey(channel)] = prefs[customReminderOffsetsMinutesKey(channel)].orEmpty() - minutes.toString()
            val selected = readReminderOffsets(prefs, channel)
            prefs[reminderOffsetsMinutesKey(channel)] = (selected - minutes).map(Int::toString).toSet()
        }
    }

    val ignoredExamCourses: Flow<Set<String>> = dataStore.data.map { it[IGNORED_EXAM_COURSES_KEY].orEmpty() }

    fun shouldIgnoreExamCourse(courseCode: String?): Boolean =
        courseCode != null && courseCode in ignoredExamCourseCache.get()

    suspend fun setExamCourseIgnored(courseCode: String, ignored: Boolean) {
        dataStore.edit { prefs ->
            val current = prefs[IGNORED_EXAM_COURSES_KEY].orEmpty()
            prefs[IGNORED_EXAM_COURSES_KEY] = if (ignored) current + courseCode else current - courseCode
        }
        ignoredExamCourseCache.updateAndGet { current ->
            if (ignored) current + courseCode else current - courseCode
        }
    }

    val lectureRemindersEnabled = dataStore.data.map { it[LECTURE_REMINDERS_ENABLED_KEY] ?: false }
    fun areLectureRemindersEnabled(): Boolean = lectureRemindersCache.get()
    suspend fun setLectureRemindersEnabled(enabled: Boolean) {
        dataStore.edit { it[LECTURE_REMINDERS_ENABLED_KEY] = enabled }
        lectureRemindersCache.set(enabled)
    }

    suspend fun claimReminder(key: String): Boolean {
        var claimed = false
        dataStore.edit { prefs ->
            val sent = prefs[PAYMENT_REMINDERS_SENT_KEY].orEmpty()
            if (key !in sent) {
                prefs[PAYMENT_REMINDERS_SENT_KEY] = sent + key
                claimed = true
            }
        }
        return claimed
    }

    /**
     * Whether the `POST_NOTIFICATIONS` prompt has already been shown once. Android only surfaces
     * its dialog for the first two requests and silently ignores the rest, so re-asking on every
     * launch would spend that budget for nothing and leave the user with no prompt on the one
     * occasion they'd have said yes. Asked once; after that it's a settings trip.
     */
    val permissionAsked: Flow<Boolean> = dataStore.data.map { prefs ->
        prefs[PERMISSION_ASKED_KEY] ?: false
    }

    suspend fun setPermissionAsked() {
        dataStore.edit { prefs -> prefs[PERMISSION_ASKED_KEY] = true }
    }

    companion object {
        private val PERMISSION_ASKED_KEY = booleanPreferencesKey("notification_permission_asked")
        private val REFRESH_INTERVAL_HOURS_KEY = intPreferencesKey("notification_refresh_interval_hours")
        private val IGNORED_EXAM_COURSES_KEY = stringSetPreferencesKey("notification_ignored_exam_courses")
        private val LECTURE_REMINDERS_ENABLED_KEY = booleanPreferencesKey("notification_lecture_reminders_enabled")
        private val PAYMENT_REMINDERS_SENT_KEY = stringSetPreferencesKey("notification_payment_reminders_sent")
        private val CUSTOM_REMINDER_PREFIX = "notification_custom_reminders_minutes_"
        private val REMINDER_OFFSETS_PREFIX = "notification_reminder_offsets_minutes_"
        private val CHANNEL_KEY_PREFIX = "notification_channel_"
        const val DEFAULT_REFRESH_INTERVAL_HOURS = 6
        const val MINUTES_PER_HOUR = 60
        const val MINUTES_PER_DAY = 24 * MINUTES_PER_HOUR
        const val MINUTES_PER_WEEK = 7 * MINUTES_PER_DAY
        const val MAX_REMINDER_OFFSET_MINUTES = 4 * MINUTES_PER_WEEK
        val REFRESH_INTERVAL_OPTIONS = setOf(3, 6, 12, 24)

        private fun channelKey(channel: NotificationChannelId) =
            booleanPreferencesKey("$CHANNEL_KEY_PREFIX${channel.id}")

        private fun reminderDaysKey(channel: NotificationChannelId) =
            stringSetPreferencesKey("notification_reminder_days_${channel.id}")

        private fun customReminderOffsetsMinutesKey(channel: NotificationChannelId) =
            stringSetPreferencesKey("$CUSTOM_REMINDER_PREFIX${channel.id}")

        private fun reminderOffsetsMinutesKey(channel: NotificationChannelId) =
            stringSetPreferencesKey("$REMINDER_OFFSETS_PREFIX${channel.id}")

        private fun readReminderOffsets(prefs: Preferences, channel: NotificationChannelId): Set<Int> =
            prefs[reminderOffsetsMinutesKey(channel)]?.mapNotNull(String::toIntOrNull)?.toSet()
                ?: prefs[reminderDaysKey(channel)]?.mapNotNull(String::toIntOrNull)?.mapTo(mutableSetOf()) { it * MINUTES_PER_DAY }
                ?: defaultReminderDays(channel).mapTo(mutableSetOf()) { it * MINUTES_PER_DAY }

        fun builtInReminderOffsetsMinutes(channel: NotificationChannelId): Set<Int> =
            reminderDayOptions(channel).mapTo(mutableSetOf()) { it * MINUTES_PER_DAY }

        fun reminderDayOptions(channel: NotificationChannelId): Set<Int> = when (channel) {
            NotificationChannelId.EXAM_REGISTRATION, NotificationChannelId.EXAM_RESULTS -> setOf(7, 1, 0)
            NotificationChannelId.EXAM_CALENDAR -> setOf(14, 7, 1, 0)
            NotificationChannelId.PAYMENT_DEADLINES -> setOf(14, 7, 3, 1, 0)
            else -> emptySet()
        }

        fun defaultReminderDays(channel: NotificationChannelId): Set<Int> = when (channel) {
            NotificationChannelId.EXAM_REGISTRATION, NotificationChannelId.EXAM_RESULTS -> setOf(1, 0)
            NotificationChannelId.EXAM_CALENDAR -> setOf(7, 1, 0)
            NotificationChannelId.PAYMENT_DEADLINES -> setOf(7, 0)
            else -> emptySet()
        }

        private fun channelValues(prefs: Preferences): Map<NotificationChannelId, Boolean> =
            inAppChannels.associateWith { channel ->
                prefs[channelKey(channel)] ?: prefs[legacyGroupKey(channel.group)] ?: true
            }

        private fun defaultChannels(): Map<NotificationChannelId, Boolean> =
            inAppChannels.associateWith { channel -> true }

        private fun legacyGroupKey(group: NotificationChannelGroupId) =
            booleanPreferencesKey("notification_category_${group.id}")

        private val inAppChannels = NotificationChannelId.entries
            .filter { it.group != NotificationChannelGroupId.MEDIA }
    }
}
