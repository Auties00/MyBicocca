package it.attendance100.mybicocca.data.notification

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import dagger.hilt.android.AndroidEntryPoint
import it.attendance100.mybicocca.core.notification.NotificationChannelId
import it.attendance100.mybicocca.data.local.settings.NotificationSettingsStore
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.firstOrNull
import kotlinx.coroutines.launch
import javax.inject.Inject

/** Wakes the notification refresh at a selected exact reminder time. */
@AndroidEntryPoint
class DeadlineReminderReceiver : BroadcastReceiver() {
    @Inject lateinit var settings: NotificationSettingsStore
    @Inject lateinit var refreshScheduler: UniversityNotificationRefreshScheduler

    override fun onReceive(context: Context, intent: Intent) {
        val channel = intent.getStringExtra(DeadlineReminderScheduler.EXTRA_CHANNEL)
            ?.let { name -> NotificationChannelId.entries.firstOrNull { it.name == name } }
            ?: return
        val offset = intent.getIntExtra(DeadlineReminderScheduler.EXTRA_OFFSET_MINUTES, -1)
        if (offset < 0) return

        val pending = goAsync()
        CoroutineScope(Dispatchers.IO).launch {
            try {
                if (offset in settings.reminderOffsetsMinutes(channel).firstOrNull().orEmpty()) {
                    refreshScheduler.refreshNow()
                }
            } finally {
                pending.finish()
            }
        }
    }
}
