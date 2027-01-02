package it.attendance100.mybicocca.domain.model.calendar

/**
 * One source of one folder, `<scope key>/<source code>`: what the student shows, hides and
 * colours in Calendari. A career's lessons are `career:123/lesson`, the account's library seats
 * `account/library`, a folder's exam dates `folder:<uuid>/exam`.
 */
@JvmInline
value class CalendarId(val value: String) {

    val scope: CalendarScope? get() = CalendarScope.parse(value.substringBeforeLast('/'))

    val source: EventSource? get() = EventSource.entries.firstOrNull { it.code == value.substringAfterLast('/') }

    companion object {
        fun of(scope: CalendarScope, source: EventSource) = CalendarId("${scope.key}/${source.code}")
    }
}

/**
 * What each source allows.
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
    MENSA(EventSource.MENSA, recolorable = true),
    ;

    companion object {
        fun of(source: EventSource): SystemCalendar = entries.first { it.source == source }
    }
}
