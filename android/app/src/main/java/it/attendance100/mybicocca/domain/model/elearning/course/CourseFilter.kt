package it.attendance100.mybicocca.domain.model.elearning.course

import it.attendance100.mybicocca.domain.model.career.CareerId

/**
 * The user-selected filter for the e-learning course list, persisted across sessions. Where each
 * course goes comes from [CourseIndex], which works offline.
 */
sealed interface CourseFilter {
    /** No filtering: every non-hidden enrolled course is listed. */
    data object All : CourseFilter

    /** Only courses the user starred as favourites. */
    data object Favourites : CourseFilter

    /**
     * The courses of one career's plan in one of its years of course. A [careerId] of null is a
     * filter saved before every career had chips of its own: it stands for the newest open career.
     */
    data class ByYear(val careerId: CareerId?, val year: Int) : CourseFilter

    /** The courses of an external calendar of another programme or of a friend's. */
    data class ByExternalCalendar(val calendarId: String) : CourseFilter

    /** The courses no career or external calendar claims. */
    data object Others : CourseFilter
}

/** One year of course of one career, with courses to show. */
data class CourseYearChip(val careerId: CareerId, val year: Int, val careerName: String) {
    val filter: CourseFilter.ByYear get() = CourseFilter.ByYear(careerId, year)
}

/** One external calendar with courses to show. */
data class CourseCalendarChip(val calendarId: String, val name: String) {
    val filter: CourseFilter.ByExternalCalendar get() = CourseFilter.ByExternalCalendar(calendarId)
}

/**
 * The e-learning filter chips beyond "Tutti" and "Preferiti", in the order they are shown.
 *
 * @property years Each career's years of course with courses: careers open first and newest first,
 *   then each career's latest year first.
 * @property others Whether some course belongs to no career and no external calendar.
 * @property newestOpenCareer What a filter saved as a bare year stands for.
 */
data class CourseFilterOptions(
    val years: List<CourseYearChip>,
    val externalCalendars: List<CourseCalendarChip> = emptyList(),
    val others: Boolean = false,
    val newestOpenCareer: CareerId? = null,
) {
    /**
     * [filter] if it still has a chip, else [CourseFilter.All]: a year or an external calendar can
     * lose its courses when one is hidden or the plan changes. A bare year means the newest open
     * career's.
     */
    fun resolve(filter: CourseFilter): CourseFilter = when (filter) {
        CourseFilter.All, CourseFilter.Favourites -> filter
        is CourseFilter.ByYear -> {
            val career = filter.careerId ?: newestOpenCareer
            years.firstOrNull { it.careerId == career && it.year == filter.year }?.filter ?: CourseFilter.All
        }
        is CourseFilter.ByExternalCalendar ->
            if (externalCalendars.any { it.calendarId == filter.calendarId }) filter else CourseFilter.All
        CourseFilter.Others -> if (others) filter else CourseFilter.All
    }

    companion object {
        val Empty = CourseFilterOptions(years = emptyList())
    }
}
