package it.attendance100.mybicocca.domain.model.courseselection

import it.attendance100.mybicocca.domain.model.elearning.course.EnrolledCourse
import java.time.LocalDate

/**
 * One e-learning course a calendar event can open.
 *
 * @property host The course hosting a shared course, whose space holds the material.
 */
data class CalendarCourseSpace(
    val course: EnrolledCourse,
    val role: MoodleSpaceRole,
    val unitCode: String?,
    val variant: String?,
    val studentsOwn: Boolean,
    val host: Boolean,
)

/**
 * Resolves the e-learning courses behind calendar events, among the ones the student is enrolled
 * in, without the network: by exact short name for the event's course and academic year.
 *
 * @param enrolled The student's Moodle courses.
 * @param selection The saved selection: the stream chosen for a course marks its stream space.
 * @param editions The course editions known so far: they name a course's own units and its host.
 */
class CalendarCourseSpaces(
    private val enrolled: List<EnrolledCourse>,
    private val selection: CourseSelection?,
    private val editions: Map<CourseEditionKey, CourseEdition>,
) {
    /**
     * The spaces of [activityCode] for an event on [date], best first: the host's, the student's
     * own stream, the base, the modules, then any other. The edition is the one of the event's
     * academic year; an exam of a course followed in an earlier year falls back to the latest
     * earlier edition the student is enrolled in. Once the student's stream is known, the spaces
     * of other streams are left out.
     */
    fun spacesFor(activityCode: String, date: LocalDate): List<CalendarCourseSpace> {
        val year = academicYearOf(date)
        for (candidate in year downTo year - EDITIONS_BACK) {
            val spaces = spacesIn(activityCode, candidate)
            if (spaces.isNotEmpty()) return spaces
        }
        return emptyList()
    }

    private fun spacesIn(activityCode: String, academicYear: Int): List<CalendarCourseSpace> {
        val edition = editions[CourseEditionKey(activityCode, academicYear)]
        val stream = selection?.find(activityCode)?.split?.stream
        fun family(code: String, host: Boolean) = MoodleSpaces.family(
            candidates = enrolled,
            shortName = { it.idNumber?.takeIf(String::isNotBlank) ?: it.shortName },
            academicYear = academicYear,
            activityCode = code,
            courseYear = null,
            ownUnitCodes = edition?.unitCodesOf(code).orEmpty(),
            chosenStream = stream,
        ).map { space ->
            CalendarCourseSpace(
                course = space.item,
                role = space.role,
                unitCode = space.unitCode,
                variant = space.variant,
                studentsOwn = space.studentsOwn,
                host = host,
            )
        }

        val all = (edition?.hostActivityCodes(activityCode).orEmpty().flatMap { family(it, host = true) } +
            family(activityCode, host = false)).distinctBy { it.course.id }
        val known = all.any { it.studentsOwn }
        return all
            .filter { !known || it.role != MoodleSpaceRole.Variant || it.studentsOwn }
            .sortedWith(
                compareBy<CalendarCourseSpace> { it.course.hidden }
                    .thenBy { it.rank() }
                    .thenBy { it.course.shortName },
            )
    }

    private fun CalendarCourseSpace.rank(): Int = when {
        host && role != MoodleSpaceRole.Variant -> 0
        studentsOwn -> 1
        role == MoodleSpaceRole.Base -> 2
        role == MoodleSpaceRole.Module -> 3
        else -> 4
    }

    companion object {
        val Empty = CalendarCourseSpaces(emptyList(), null, emptyMap())

        /** How many earlier editions an event falls back through: a degree's length, with slack. */
        private const val EDITIONS_BACK = 6
    }
}
