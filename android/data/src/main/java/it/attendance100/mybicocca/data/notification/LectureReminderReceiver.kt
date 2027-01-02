package it.attendance100.mybicocca.data.notification

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import dagger.hilt.android.AndroidEntryPoint
import it.attendance100.mybicocca.data.local.settings.NotificationSettingsStore
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import javax.inject.Inject

@AndroidEntryPoint
class LectureReminderReceiver : BroadcastReceiver() {
    @Inject lateinit var settings: NotificationSettingsStore
    @Inject lateinit var notifier: AppNotifier

    override fun onReceive(context: Context, intent: Intent) {
        val eventId = intent.getStringExtra(LectureReminderScheduler.EXTRA_EVENT_ID) ?: return
        val title = intent.getStringExtra(LectureReminderScheduler.EXTRA_TITLE).orEmpty()
        val pending = goAsync()
        CoroutineScope(Dispatchers.IO).launch {
            try {
                if (settings.lectureRemindersEnabled.first()) {
                    notifier.post(AcademicPaymentNotifications.lectureReminder(context, eventId, title))
                }
            } finally {
                pending.finish()
            }
        }
    }
}
