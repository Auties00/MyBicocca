package it.attendance100.mybicocca.data.calendar.bundle

import kotlinx.serialization.Serializable

/**
 * A `.mybicocca.json` file: the student's calendars, folders, settings and events, lossless, for a
 * backup or for sharing with a friend. The field names are the ones a sync payload will use.
 *
 * Never carries account, career or device ids. Dates are ISO dates, times "HH:mm" in Europe/Rome,
 * instants ISO with milliseconds, colours their stable key names.
 *
 * @property purpose "backup" files restore over the same records; "share" files, and any other
 *   value, are imported as copies.
 */
@Serializable
data class CalendarBundle(
    val format: String = FORMAT,
    val version: Int = VERSION,
    val purpose: String,
    val exportedAt: String? = null,
    val generator: BundleGenerator? = null,
    val timeZone: String = "Europe/Rome",
    val folders: List<BundleFolder> = emptyList(),
    val calendars: List<BundleCalendar> = emptyList(),
    val settings: List<BundleSettings> = emptyList(),
    val events: List<BundleEvent> = emptyList(),
) {
    companion object {
        const val FORMAT = "mybicocca.calendars"
        const val VERSION = 1
        const val PURPOSE_BACKUP = "backup"
        const val PURPOSE_SHARE = "share"
    }
}

@Serializable
data class BundleGenerator(val platform: String? = null, val appVersion: String? = null)

@Serializable
data class BundleFolder(
    val id: String,
    val name: String,
    val sortOrder: Int = 0,
    val collapsed: Boolean = false,
    val createdAt: String,
    val updatedAt: String,
    val deletedAt: String? = null,
)

/** @property kind An open set; a kind this build does not know is kept. */
@Serializable
data class BundleCalendar(
    val id: String,
    val kind: String = "LOCAL",
    val name: String,
    val description: String? = null,
    val ownerId: String? = null,
    val origin: BundleOrigin? = null,
    val createdAt: String,
    val updatedAt: String,
    val deletedAt: String? = null,
)

@Serializable
data class BundleOrigin(
    val fileName: String? = null,
    val icsName: String? = null,
    val prodId: String? = null,
    val copiedFrom: String? = null,
    val importedAt: String? = null,
)

/** @property calendarId A user calendar's id, or `system:<source>` for a university one. */
@Serializable
data class BundleSettings(
    val calendarId: String,
    val colorKey: String? = null,
    val visible: Boolean = true,
    val folderId: String? = null,
    val sortOrder: Int = 0,
    val updatedAt: String,
)

@Serializable
data class BundleEvent(
    val id: String,
    val calendarId: String,
    val uid: String? = null,
    val title: String,
    val notes: String? = null,
    val location: String? = null,
    val url: String? = null,
    val course: BundleCourse? = null,
    val startDate: String,
    val endDate: String,
    val allDay: Boolean = false,
    val startTime: String? = null,
    val endTime: String? = null,
    val timeZone: String = "Europe/Rome",
    val rrule: String? = null,
    val exDates: List<String> = emptyList(),
    val seriesId: String? = null,
    val recurrenceDate: String? = null,
    val status: String = "CONFIRMED",
    val sequence: Int = 0,
    val createdAt: String,
    val updatedAt: String,
    val deletedAt: String? = null,
)

@Serializable
data class BundleCourse(val activityCode: String, val name: String)
