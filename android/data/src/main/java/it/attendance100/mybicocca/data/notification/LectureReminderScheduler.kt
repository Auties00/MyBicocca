package it.attendance100.mybicocca.data.notification

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import dagger.hilt.android.qualifiers.ApplicationContext
import it.attendance100.mybicocca.domain.model.calendar.CalendarEvent
import it.attendance100.mybicocca.domain.model.calendar.EventStatus
import java.time.ZoneId
import java.time.ZonedDateTime
import javax.inject.Inject
import javax.inject.Singleton

/** Schedules exact 30-minute lecture reminders when Android's Alarms & reminders access is granted. */
@Singleton
class LectureReminderScheduler @Inject constructor(
    @ApplicationContext private val context: Context,
) {
    private val alarms = context.getSystemService(AlarmManager::class.java)

    fun hasExactAlarmAccess(): Boolean = Build.VERSION.SDK_INT < Build.VERSION_CODES.S || alarms.canScheduleExactAlarms()

    fun cancel(events: List<CalendarEvent.Lesson>) {
        events.forEach { alarms.cancel(pendingIntent(it.id.value, it.title)) }
    }

    fun schedule(events: List<CalendarEvent.Lesson>) {
        if (!hasExactAlarmAccess()) return
        val now = System.currentTimeMillis()
        events.asSequence()
            .filter { it.status == EventStatus.CONFIRMED }
            .map { lesson ->
                val trigger = ZonedDateTime.of(lesson.date, lesson.start, ZoneId.systemDefault())
                    .minusMinutes(30).toInstant().toEpochMilli()
                lesson to trigger
            }
            .filter { (_, trigger) -> trigger > now }
            .forEach { (lesson, trigger) ->
                alarms.setExactAndAllowWhileIdle(
                    AlarmManager.RTC_WAKEUP,
                    trigger,
                    pendingIntent(lesson.id.value, lesson.title),
                )
            }
    }

    private fun pendingIntent(eventId: String, title: String): PendingIntent =
        PendingIntent.getBroadcast(
            context,
            eventId.hashCode(),
            Intent(context, LectureReminderReceiver::class.java)
                .setData(Uri.parse("mybicocca://lecture/${Uri.encode(eventId)}"))
                .putExtra(EXTRA_EVENT_ID, eventId)
                .putExtra(EXTRA_TITLE, title),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )

    companion object {
        const val EXTRA_EVENT_ID = "lecture_event_id"
        const val EXTRA_TITLE = "lecture_title"
    }
}
