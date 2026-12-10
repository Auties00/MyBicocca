package it.attendance100.mybicocca.data.notification

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import dagger.hilt.android.qualifiers.ApplicationContext
import it.attendance100.mybicocca.core.notification.NotificationChannelId
import java.time.LocalDate
import java.time.LocalTime
import java.time.Instant
import java.time.ZoneId
import java.time.ZonedDateTime
import javax.inject.Inject
import javax.inject.Singleton

/** Schedules a refresh at selected deadline reminder times when exact-alarm access is available. */
@Singleton
class DeadlineReminderScheduler @Inject constructor(
    @ApplicationContext private val context: Context,
) {
    // A missing or stubbed AlarmManager must not break repositories that construct the scheduler.
    private val alarms: AlarmManager? = runCatching {
        context.getSystemService(AlarmManager::class.java)
    }.getOrNull()

    fun scheduleChecks(
        channel: NotificationChannelId,
        entityKey: String,
        deadline: LocalDate,
        offsetsMinutes: Set<Int>,
    ) {
        val manager = alarms ?: return
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && !manager.canScheduleExactAlarms()) return
        val now = System.currentTimeMillis()
        offsetsMinutes.forEach { offset ->
            if (offset !in 0..MAX_OFFSET_MINUTES) return@forEach
            val reminderAt = reminderTime(deadline, offset).toInstant().toEpochMilli()
            if (reminderAt <= now) return@forEach
            runCatching {
                manager.setExactAndAllowWhileIdle(
                    AlarmManager.RTC_WAKEUP,
                    reminderAt,
                    pendingIntent(channel, entityKey, offset),
                )
            }
        }
    }

    private fun pendingIntent(channel: NotificationChannelId, entityKey: String, offset: Int) =
        PendingIntent.getBroadcast(
            context,
            "$entityKey:${channel.name}:$offset".hashCode(),
            Intent(context, DeadlineReminderReceiver::class.java)
                .setData(Uri.parse("mybicocca://deadline/${channel.name}/${Uri.encode(entityKey)}/$offset"))
                .putExtra(EXTRA_CHANNEL, channel.name)
                .putExtra(EXTRA_ENTITY_KEY, entityKey)
                .putExtra(EXTRA_OFFSET_MINUTES, offset),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )

    companion object {
        const val EXTRA_CHANNEL = "deadline_reminder_channel"
        const val EXTRA_ENTITY_KEY = "deadline_reminder_entity"
        const val EXTRA_OFFSET_MINUTES = "deadline_reminder_offset_minutes"
        const val MAX_OFFSET_MINUTES = 4 * 7 * 24 * 60
    }
}

/** Dates without a time are treated as deadlines at 09:00 in the device's current time zone. */
fun reminderTime(deadline: LocalDate, offsetMinutes: Int): ZonedDateTime =
    ZonedDateTime.of(deadline, LocalTime.of(9, 0), ZoneId.systemDefault()).minusMinutes(offsetMinutes.toLong())

fun reminderOffsetToken(offsetMinutes: Int): String =
    if (offsetMinutes % (24 * 60) == 0) (offsetMinutes / (24 * 60)).toString() else "${offsetMinutes}m"

fun isReminderWindowOpen(deadline: LocalDate, offsetMinutes: Int, now: Instant): Boolean {
    val deadlineAt = reminderTime(deadline, 0).toInstant()
    val reminderAt = reminderTime(deadline, offsetMinutes).toInstant()
    return !now.isBefore(reminderAt) && now.isBefore(deadlineAt)
}
