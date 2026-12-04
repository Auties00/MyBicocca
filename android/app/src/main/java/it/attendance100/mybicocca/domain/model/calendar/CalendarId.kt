package it.attendance100.mybicocca.domain.model.calendar

/**
 * Identity of a calendar the student can show, hide, colour and file into a folder.
 *
 * The five built-in feeds are the system calendars `system:<EventSource.code>`; every calendar
 * the student creates or imports has a lowercase client UUID.
 */
@JvmInline
value class CalendarId(val value: String) {

    val isSystem: Boolean get() = value.startsWith(SYSTEM_PREFIX)

    companion object {
        private const val SYSTEM_PREFIX = "system:"

        fun system(source: EventSource) = CalendarId(SYSTEM_PREFIX + source.code)
    }
}

/**
 * The read-only calendars the university feeds fill. They have no content row: only the student's
 * [CalendarSettings] for them are stored.
 *
 * @property recolorable Whether the student may pick a colour; exams stay red so they are never
 *   mistaken for anything else.
 * @property hashesCourses Whether events take their default colour from their course title rather
 *   than from one fixed swatch.
 */
enum class SystemCalendar(
    val source: EventSource,
    val recolorable: Boolean,
    val hashesCourses: Boolean = false,
) {
    LESSONS(EventSource.LESSON, recolorable = true, hashesCourses = true),
    EXAMS(EventSource.EXAM, recolorable = false),
    DEADLINES(EventSource.DEADLINE, recolorable = true),
    APPOINTMENTS(EventSource.APPOINTMENT, recolorable = true),
    LIBRARY(EventSource.LIBRARY, recolorable = true),
    ;

    val id: CalendarId get() = CalendarId.system(source)

    /** Position in the list until the student reorders it. */
    val defaultSortOrder: Int get() = ordinal

    companion object {
        fun of(id: CalendarId): SystemCalendar? = entries.firstOrNull { it.id == id }

        fun of(source: EventSource): SystemCalendar? = entries.firstOrNull { it.source == source }
    }
}
