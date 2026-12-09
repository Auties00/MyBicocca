package it.attendance100.mybicocca.domain.model.elearning.course

import it.attendance100.mybicocca.domain.model.calendar.ExternalCalendar
import it.attendance100.mybicocca.domain.model.career.Career
import it.attendance100.mybicocca.domain.model.career.CareerCourse
import it.attendance100.mybicocca.domain.model.career.CareerId
import it.attendance100.mybicocca.domain.model.career.inDisplayOrder
import it.attendance100.mybicocca.domain.model.career.isOpen
import it.attendance100.mybicocca.domain.model.career.shortNames
import it.attendance100.mybicocca.domain.model.courseselection.AddedCourse

/** Where the e-learning tab files one Moodle course. */
sealed interface CoursePlace {
    /**
     * A course of a career's plan, in the plan's year of course. [activityCode] is the plan's
     * course; [host] tells a space of the course hosting it, which holds the material.
     */
    data class Plan(val careerId: CareerId, val year: Int, val activityCode: String, val host: Boolean) : CoursePlace

    /** A course of an external calendar of another programme or of a friend's. */
    data class ExternalCalendar(val calendarId: String, val activityCode: String) : CoursePlace

    /** No career or external calendar claims it. */
    data object Other : CoursePlace
}

/**
 * Places Moodle courses under the student's careers and external calendars by identifier alone,
 * offline.
 *
 * A Moodle course's id number reads `<YY><YY+1>-<annoCorso>-<adCod>[-...]`; the `adCod` (the whole
 * segment, so `E3101Q14` never matches `E3101Q142`) is looked up, in order:
 * - among the careers' plan courses, which give the year of course;
 * - among the courses hosting a shared plan course in the id number's academic year: Matematica II
 *   (E3101Q142, 2nd year of Informatica) has its material in the space of Matematica's
 *   ESM02Q005 for 2025/26, `2526-1-ESM02Q005`, which goes under the 2nd year of Informatica;
 * - among the courses of the student's external calendars.
 * The year in the id number is never used as the year of course: it is the hosting programme's for
 * a shared course. A course none of these claim goes under "Altri corsi".
 *
 * @param careers The account's careers.
 * @param courses The plan courses of the careers, as last synced.
 * @param added The courses of other programmes added to each career's selection: they go in the
 *   year of course whose courses were offered in the year they were added for.
 * @param externalCalendars The external calendars the student added beside the account's.
 */
class CourseIndex(
    careers: List<Career>,
    courses: List<CareerCourse>,
    added: Map<CareerId, List<AddedCourse>> = emptyMap(),
    externalCalendars: List<ExternalCalendar> = emptyList(),
) {
    private val ordered = careers.inDisplayOrder()
    private val rank: Map<CareerId, Int> = ordered.withIndex().associate { (index, career) -> career.id to index }
    private val names = ordered.shortNames()
    private val externalCalendars = externalCalendars.sortedBy { it.sortOrder }

    private val planCourses: List<CareerCourse> = courses.filter { it.careerId in rank && it.courseYear > 0 } +
        added.flatMap { (careerId, list) -> list.mapNotNull { addedCourse(careerId, it, courses) } }

    private val byCode: Map<String, List<CareerCourse>> = planCourses.groupBy { it.activityCode }

    /** Per (host code, academic year), the plan courses it hosts. */
    private val byHost: Map<Pair<String, Int>, List<CareerCourse>> = planCourses
        .flatMap { course -> course.hosts.flatMap { (year, hosts) -> hosts.map { (it to year) to course } } }
        .groupBy({ it.first }, { it.second })

    /** Where [course] goes. */
    fun placeOf(course: EnrolledCourse): CoursePlace {
        val id = MoodleId.parse(course.idNumber?.takeIf { it.isNotBlank() } ?: course.shortName) ?: return CoursePlace.Other
        byCode[id.activityCode]?.let { own ->
            val plan = own.sortedWith(compareBy({ it.offerYear != id.academicYear }, { rank.getValue(it.careerId) })).first()
            return CoursePlace.Plan(plan.careerId, plan.courseYear, plan.activityCode, host = false)
        }
        byHost[id.activityCode to id.academicYear]?.let { hosted ->
            val plan = hosted.minWith(compareBy({ rank.getValue(it.careerId) }, { it.courseYear }))
            return CoursePlace.Plan(plan.careerId, plan.courseYear, plan.activityCode, host = true)
        }
        externalCalendars.firstOrNull { cal -> cal.definition.courses.any { it.activityCode == id.activityCode } }?.let {
            return CoursePlace.ExternalCalendar(it.id, id.activityCode)
        }
        return CoursePlace.Other
    }

    /** Whether [course] is listed under [filter], one [CourseFilterOptions.resolve] gave. */
    fun matches(course: EnrolledCourse, filter: CourseFilter): Boolean = !course.hidden && when (filter) {
        CourseFilter.All -> true
        CourseFilter.Favourites -> course.isFavourite
        is CourseFilter.ByYear -> (placeOf(course) as? CoursePlace.Plan)
            ?.let { it.careerId == filter.careerId && it.year == filter.year } == true
        is CourseFilter.ByExternalCalendar -> (placeOf(course) as? CoursePlace.ExternalCalendar)?.calendarId == filter.calendarId
        CourseFilter.Others -> placeOf(course) == CoursePlace.Other
    }

    /** The chips [courses] call for: those of the years, external calendars and "Altri corsi" with a course shown. */
    fun filterOptions(courses: List<EnrolledCourse>): CourseFilterOptions {
        val places = courses.filter { !it.hidden }.map(::placeOf)
        val plans = places.filterIsInstance<CoursePlace.Plan>()
        val years = plans.map { it.careerId to it.year }.distinct()
            .sortedWith(compareBy({ rank.getValue(it.first) }, { -it.second }))
            .map { (careerId, year) -> CourseYearChip(careerId, year, names.getValue(careerId)) }
        val calendarIds = places.filterIsInstance<CoursePlace.ExternalCalendar>().mapTo(HashSet()) { it.calendarId }
        return CourseFilterOptions(
            years = years,
            externalCalendars = externalCalendars.filter { it.id in calendarIds }.map { CourseCalendarChip(it.id, it.name) },
            others = CoursePlace.Other in places,
            newestOpenCareer = ordered.firstOrNull { it.status.isOpen }?.id,
        )
    }

    /** The position of [place] in the unfiltered list: the order of the chips. */
    fun orderOf(place: CoursePlace): Int = when (place) {
        is CoursePlace.Plan -> rank.getValue(place.careerId) * YEAR_SLOTS + (YEAR_SLOTS - 1 - place.year.coerceIn(0, YEAR_SLOTS - 1))
        is CoursePlace.ExternalCalendar -> EXTERNAL_CALENDARS_FROM + externalCalendars.indexOfFirst { it.id == place.calendarId }
        CoursePlace.Other -> OTHERS_AT
    }

    private fun addedCourse(careerId: CareerId, added: AddedCourse, courses: List<CareerCourse>): CareerCourse? {
        if (careerId !in rank) return null
        val year = courses.filter { it.careerId == careerId && it.courseYear > 0 }
            .groupBy { it.courseYear }
            .entries
            .firstOrNull { (_, own) -> own.dominantOfferYear() == added.offerYear }
            ?.key ?: return null
        return CareerCourse(careerId, added.activityCode, added.name, year, added.offerYear)
    }

    private fun List<CareerCourse>.dominantOfferYear(): Int =
        groupingBy { it.offerYear }.eachCount().entries
            .sortedWith(compareByDescending<Map.Entry<Int, Int>> { it.value }.thenBy { it.key })
            .first().key

    companion object {
        val Empty = CourseIndex(emptyList(), emptyList())

        private const val YEAR_SLOTS = 100
        private const val EXTERNAL_CALENDARS_FROM = 1_000_000
        private const val OTHERS_AT = 2_000_000
    }
}

/**
 * The parts of a Moodle id number the index reads: `2526-1-ESM02Q005-T1` is the 2025/26 space of
 * course ESM02Q005. Null for an id number of another shape, like a programme's notice board.
 */
internal data class MoodleId(val academicYear: Int, val activityCode: String) {
    companion object {
        private val PATTERN = Regex("^(\\d{2})(\\d{2})-\\d+-([^-]+)(?:-.*)?$")

        fun parse(idNumber: String): MoodleId? {
            val match = PATTERN.matchEntire(idNumber.trim()) ?: return null
            return MoodleId(2000 + match.groupValues[1].toInt(), match.groupValues[3])
        }
    }
}
