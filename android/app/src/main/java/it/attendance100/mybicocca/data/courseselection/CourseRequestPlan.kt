package it.attendance100.mybicocca.data.courseselection

import it.attendance100.mybicocca.domain.model.career.Career
import it.attendance100.mybicocca.domain.model.courseselection.PlanCourse
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope

/**
 * The academic years a career's courses were most likely offered in, known before its plan is
 * read: every year the student has been enrolled so far, plus the current one. Their logistics
 * are asked for while the plan and the transcript load.
 */
internal fun speculativeYears(career: Career, currentYear: Int): List<Int> {
    val last = career.academicYearEnrollmentId.toInt().takeIf { it in 1..currentYear } ?: currentYear
    val first = last - maxOf(1, career.courseYear ?: 1) + 1
    return ((first..last) + currentYear).distinct().sortedDescending()
}

/**
 * Which logistics are read a whole programme-year at a time rather than a course at a time.
 * One answer lists every course of a programme for a year, where asking course by course takes
 * a request each, and Esse3 allows a credential only 60 a minute.
 *
 * @property programmes The programmes read whole: those at least two of the courses belong to.
 *   A programme with a single course (a language test, a course added from elsewhere) is not
 *   worth its whole listing.
 * @property currentYear The last academic year read whole: a later one has no offer yet, so the
 *   few courses asked for it are asked one by one.
 */
internal class BulkLogistics(val programmes: Set<String>, val currentYear: Int) {
    fun covers(programme: String?, academicYear: Int): Boolean =
        programme != null && programme in programmes && academicYear in 1..currentYear

    companion object {
        fun of(career: Career, courses: Collection<PlanCourse>, currentYear: Int): BulkLogistics = BulkLogistics(
            programmes = courses.distinctBy { it.activityCode }
                .mapNotNull { programmeOf(career, it) }
                .groupingBy { it }.eachCount()
                .filterValues { it >= MIN_COURSES }.keys,
            currentYear = currentYear,
        )

        /** The programme whose listing has the course: its own, or the career's when the plan names none. */
        fun programmeOf(career: Career, course: PlanCourse): String? =
            (course.programmeCode ?: career.easyStaffProgramCode.takeIf { !course.added })?.takeIf { it.isNotBlank() }

        private const val MIN_COURSES = 2
    }
}

/**
 * Every row of a listing Esse3 gives [pageSize] rows at a time, in order. The first page goes
 * alone, since most listings fit in it; the pages after a full one go together, twice as many
 * each time, until one comes back short.
 */
internal suspend fun <T> readAllPages(pageSize: Int, fetch: suspend (start: Int) -> List<T>): List<T> = coroutineScope {
    val rows = ArrayList(fetch(0))
    var full = rows.size >= pageSize
    var next = 1
    var width = 1
    while (full) {
        val pages = (next until next + width).map { page -> async { fetch(page * pageSize) } }.awaitAll()
        pages.forEach(rows::addAll)
        full = pages.all { it.size >= pageSize }
        next += width
        width = minOf(width * 2, MAX_PAGES_AT_ONCE)
    }
    rows
}

private const val MAX_PAGES_AT_ONCE = 4
