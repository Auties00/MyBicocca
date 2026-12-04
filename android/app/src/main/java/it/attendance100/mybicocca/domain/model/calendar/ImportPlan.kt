package it.attendance100.mybicocca.domain.model.calendar

import java.time.LocalDate

/**
 * What importing one calendar file would do, worked out before anything is written so the student
 * can review it.
 *
 * @property calendarId The calendar the events go into: an existing user calendar, or the id the
 *   new calendar will get.
 * @property inserts Events new to the calendar.
 * @property updates Events the calendar already has, replaced by a newer copy from the file.
 * @property duplicates Events that look like a lesson or exam the calendar already shows; left out
 *   unless the student asks for them.
 * @property unchanged Events the calendar already has exactly as in the file.
 * @property stale Events the calendar has a newer copy of.
 */
data class ImportPlan(
    val source: ImportSource,
    val calendarId: CalendarId,
    val inserts: List<UserEventSeries>,
    val updates: List<UserEventSeries>,
    val duplicates: List<ImportDuplicate>,
    val unchanged: Int,
    val stale: Int,
    val skipped: ImportSkips,
    val warnings: List<ImportWarning>,
) {
    private val written: List<UserEventSeries> get() = inserts + updates

    val recurringCount: Int get() = written.count { it.isRecurring }

    val allDayCount: Int get() = written.count { it.allDay }

    /** Series whose repeat rule was turned into single events. */
    val expandedCount: Int get() = warnings.count { it.code == ImportWarningCode.EXPANDED_RULE }

    val firstDate: LocalDate? get() = written.minOfOrNull { it.startDate }

    val lastDate: LocalDate? get() = written.maxOfOrNull { it.lastDate ?: it.endDate }
}

/**
 * The file an [ImportPlan] reads.
 *
 * @property calendarName The calendar's name inside the file; null when it has none, so the file
 *   name is offered instead.
 * @property colorKey The file's calendar colour, matched to the nearest app colour.
 */
data class ImportSource(
    val fileName: String,
    val calendarName: String?,
    val prodId: String?,
    val colorKey: CalendarColorKey?,
    val truncated: Boolean = false,
)

/** An imported event that matches a university event by day, time and title. */
data class ImportDuplicate(val event: UserEventSeries, val matches: CalendarEventId)

/**
 * What an import left out, by reason.
 *
 * @property unsupportedComponents To-dos, journal entries and free/busy blocks.
 * @property alarms Reminders, which the app does not keep.
 * @property systemEvents Events the app itself exported from a university calendar.
 * @property cancelled Cancelled events the calendar did not have.
 */
data class ImportSkips(
    val malformed: Int = 0,
    val unsupportedComponents: Int = 0,
    val alarms: Int = 0,
    val systemEvents: Int = 0,
    val cancelled: Int = 0,
)

data class ImportWarning(val code: ImportWarningCode, val uid: String)

/** Why an event was read differently from how its file states it. */
enum class ImportWarningCode(val code: String) {
    /** A time with no zone, read as Italian time. */
    FLOATING_TIME("floating-time"),

    /** A zone the app does not know, read as Italian time. */
    UNKNOWN_TIME_ZONE("unknown-time-zone"),

    /** A repeat rule the app cannot keep, turned into single events. */
    EXPANDED_RULE("expanded-rule"),

    /** A repeat rule that could not be read; only the first occurrence was kept. */
    INVALID_RULE("invalid-rule"),

    /** The file has more events than an import reads; the rest were left out. */
    TOO_MANY_EVENTS("too-many-events"),
}
