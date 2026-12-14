package it.attendance100.mybicocca.core.notification

import androidx.annotation.StringRes
import it.attendance100.mybicocca.core.resources.R

/**
 * Importance as this app declares it, kept free of `android.app.NotificationManager` constants so
 * a channel definition can be asserted on in a plain unit test. Mapped to the platform's
 * `IMPORTANCE_*` on API 26+, and to `NotificationCompat.PRIORITY_*` on API 25, where channels
 * don't exist and importance has to live on the builder instead.
 */
enum class NotificationImportance { MIN, LOW, DEFAULT, HIGH }

/** Channel groups, so system settings stays legible once there are a dozen channels rather than two. */
enum class NotificationChannelGroupId(
    val id: String,
    @StringRes val nameRes: Int,
) {
    UPDATES("updates", R.string.notification_group_updates),
    MEDIA("media", R.string.notification_group_media),
    MENSA("mensa", R.string.notification_group_mensa),
    ACADEMIC("academic", R.string.notification_group_academic),
    CALENDAR("calendar", R.string.notification_group_calendar),
    PAYMENTS("payments", R.string.notification_group_payments),
    SERVICES("services", R.string.notification_group_services),
}

/**
 * Every channel this app owns, and the single source of truth for its settings.
 * Nothing creates a channel outside this enum, and the poster refuses to post to a channel that isn't here.
 *
 * **Id versioning.** A channel's importance, sound and vibration belong to the user once it has been created —
 * the system ignores any later change from code. So changing one means retiring
 * the id and creating a new one: bump the `_v1` suffix and add the old id to [RETIRED_CHANNEL_IDS]
 * so it stops cluttering settings. The suffix exists from the first release precisely because
 * adding it later would mean every existing install keeps an unversioned id forever.
 */
enum class NotificationChannelId(
    val id: String,
    val group: NotificationChannelGroupId,
    val importance: NotificationImportance,
    @StringRes val nameRes: Int,
    @StringRes val descriptionRes: Int,
) {
    /** Ongoing download progress. Silent by design: it updates many times and never needs a buzz. */
    UPDATE_PROGRESS(
        id = "update_progress_v1",
        group = NotificationChannelGroupId.UPDATES,
        importance = NotificationImportance.LOW,
        nameRes = R.string.notification_channel_update_progress_name,
        descriptionRes = R.string.notification_channel_update_progress_desc,
    ),

    /** "Update available" and "Ready to install" — the two that are worth one alert each. */
    UPDATE_ACTIONABLE(
        id = "update_actionable_v1",
        group = NotificationChannelGroupId.UPDATES,
        importance = NotificationImportance.DEFAULT,
        nameRes = R.string.notification_channel_update_actionable_name,
        descriptionRes = R.string.notification_channel_update_actionable_desc,
    ),

    /**
     * The course video player's transport controls. media3 builds and posts that notification
     * itself; only the channel is ours, so it is named, grouped and listed like the rest.
     */
    MEDIA_PLAYBACK(
        id = "media_playback_v1",
        group = NotificationChannelGroupId.MEDIA,
        importance = NotificationImportance.LOW,
        nameRes = R.string.notification_channel_media_playback_name,
        descriptionRes = R.string.notification_channel_media_playback_desc,
    ),

    /** A favourite dish is on a menu today or in the next days: at most one post a day. */
    MENSA_FAVOURITES(
        id = "mensa_favourites_v1",
        group = NotificationChannelGroupId.MENSA,
        importance = NotificationImportance.DEFAULT,
        nameRes = R.string.notification_channel_mensa_favourites_name,
        descriptionRes = R.string.notification_channel_mensa_favourites_desc,
    ),

    EXAM_RESULTS(
        id = "exam_results_v1",
        group = NotificationChannelGroupId.ACADEMIC,
        importance = NotificationImportance.DEFAULT,
        nameRes = R.string.notification_channel_exam_results_name,
        descriptionRes = R.string.notification_channel_exam_results_desc,
    ),

    EXAM_REGISTRATION(
        id = "exam_registration_v1",
        group = NotificationChannelGroupId.ACADEMIC,
        importance = NotificationImportance.DEFAULT,
        nameRes = R.string.notification_channel_exam_registration_name,
        descriptionRes = R.string.notification_channel_exam_registration_desc,
    ),

    LECTURE_REMINDERS(
        id = "lecture_reminders_v1",
        group = NotificationChannelGroupId.CALENDAR,
        importance = NotificationImportance.DEFAULT,
        nameRes = R.string.notification_channel_lecture_reminders_name,
        descriptionRes = R.string.notification_channel_lecture_reminders_desc,
    ),

    TIMETABLE_CHANGES(
        id = "timetable_changes_v1",
        group = NotificationChannelGroupId.CALENDAR,
        importance = NotificationImportance.DEFAULT,
        nameRes = R.string.notification_channel_timetable_changes_name,
        descriptionRes = R.string.notification_channel_timetable_changes_desc,
    ),

    EXAM_CALENDAR(
        id = "exam_calendar_v1",
        group = NotificationChannelGroupId.CALENDAR,
        importance = NotificationImportance.DEFAULT,
        nameRes = R.string.notification_channel_exam_calendar_name,
        descriptionRes = R.string.notification_channel_exam_calendar_desc,
    ),

    PAYMENT_DEADLINES(
        id = "payment_deadlines_v1",
        group = NotificationChannelGroupId.PAYMENTS,
        importance = NotificationImportance.DEFAULT,
        nameRes = R.string.notification_channel_payment_deadlines_name,
        descriptionRes = R.string.notification_channel_payment_deadlines_desc,
    ),

    /**
     * The one-time Wireless Debugging pairing code, typed straight into the notification while
     * Settings stays in front. High importance so the reply action is hard to miss.
     */
    COFFEECAPP_PAIRING(
        id = "coffeecapp_pairing_v1",
        group = NotificationChannelGroupId.SERVICES,
        importance = NotificationImportance.HIGH,
        nameRes = R.string.notification_channel_coffeecapp_pairing_name,
        descriptionRes = R.string.notification_channel_coffeecapp_pairing_desc,
    ),
}

/**
 * Ids this app used to create and no longer does. Registration deletes them, so a retired channel
 * doesn't sit in system settings forever on an upgraded install.
 *
 * Only ever list an id this app created: deleting a channel a library owns breaks that library's
 * notification. [MEDIA3_DEFAULT_CHANNEL_ID] is the one exception, and only because
 * [NotificationChannelId.MEDIA_PLAYBACK] replaced it: media3 no longer posts there.
 */
val RETIRED_CHANNEL_IDS = listOf(MEDIA3_DEFAULT_CHANNEL_ID)

/** `DefaultMediaNotificationProvider.DEFAULT_CHANNEL_ID`, spelled out to keep this file free of media3. */
private const val MEDIA3_DEFAULT_CHANNEL_ID = "default_channel_id"
