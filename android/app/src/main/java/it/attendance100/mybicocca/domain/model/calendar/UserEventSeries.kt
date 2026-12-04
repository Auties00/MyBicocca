package it.attendance100.mybicocca.domain.model.calendar

import it.attendance100.mybicocca.domain.model.account.AccountId
import java.time.Instant
import java.time.LocalDate
import java.time.LocalTime

/**
 * A personal event as the student edits it: a one-off, a repeating series, or one changed
 * occurrence of a series. The calendar shows it through its occurrences.
 *
 * Times are Europe/Rome wall-clock times.
 *
 * @property uid The iCalendar UID: `<id>@mybicocca` for events made in the app, the file's own
 *   UID for imported ones. A changed occurrence shares its series' uid.
 * @property course The course the event is about; the name is a snapshot, because activity codes
 *   differ between careers.
 * @property endDate The last day, inclusive. Later than [startDate] for multi-day events.
 * @property startTime Null for all-day events.
 * @property endTime Null for all-day events. Equal to [startTime] on the same day for a point in
 *   time, such as a deadline.
 * @property timeZone Always Europe/Rome for now.
 * @property rrule The repeat rule in the supported subset (see `RecurrenceRule`); null for a one-off.
 * @property exDates Days of the series that do not happen. The days a changed occurrence replaces
 *   are skipped whether or not they are listed here.
 * @property lastDate The end date of the series' last occurrence; null when it repeats forever or
 *   does not repeat.
 * @property seriesId For a changed occurrence, the id of the series it belongs to.
 * @property recurrenceDate For a changed occurrence, the day of the series it replaces.
 * @property sequence Bumped whenever the timing or the repeat rule changes, so calendar apps that
 *   import the event again take the newer copy.
 * @property deletedAt Set when deleted; the row is kept as a tombstone so backups carry the delete.
 */
data class UserEventSeries(
    val accountId: AccountId,
    val id: String,
    val calendarId: CalendarId,
    val uid: String,
    val title: String,
    val notes: String? = null,
    val location: String? = null,
    val url: String? = null,
    val course: CourseLink? = null,
    val startDate: LocalDate,
    val endDate: LocalDate,
    val allDay: Boolean,
    val startTime: LocalTime?,
    val endTime: LocalTime?,
    val timeZone: String = DEFAULT_TIME_ZONE,
    val rrule: String? = null,
    val exDates: List<LocalDate> = emptyList(),
    val lastDate: LocalDate? = null,
    val seriesId: String? = null,
    val recurrenceDate: LocalDate? = null,
    val status: UserEventStatus = UserEventStatus.CONFIRMED,
    val sequence: Int = 0,
    val createdAt: Instant,
    val updatedAt: Instant,
    val deletedAt: Instant? = null,
) {
    val isRecurring: Boolean get() = rrule != null

    val isOverride: Boolean get() = recurrenceDate != null

    companion object {
        const val DEFAULT_TIME_ZONE = "Europe/Rome"

        /** The UID of an event made in the app. */
        fun uidFor(id: String) = "$id@mybicocca"
    }
}

/** The course an event is linked to, by activity code, with the name it had when linked. */
data class CourseLink(val activityCode: String, val name: String)

/**
 * The status of a personal event, one of the three an iCalendar event may have; a file's is read
 * through [of].
 */
@JvmInline
value class UserEventStatus(val value: String) {
    companion object {
        val CONFIRMED = UserEventStatus("CONFIRMED")
        val CANCELLED = UserEventStatus("CANCELLED")
        val TENTATIVE = UserEventStatus("TENTATIVE")

        private val KNOWN = setOf(CONFIRMED, CANCELLED, TENTATIVE)

        /** [value] in any case, or CONFIRMED when it is missing or not a status. */
        fun of(value: String?): UserEventStatus =
            value?.trim()?.uppercase()?.let(::UserEventStatus)?.takeIf { it in KNOWN } ?: CONFIRMED
    }
}
