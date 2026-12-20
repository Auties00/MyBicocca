package it.attendance100.mybicocca.ui.screen.onboarding

import it.attendance100.mybicocca.domain.model.courseselection.ElearningEnrolment
import it.attendance100.mybicocca.domain.model.courseselection.ElearningSpace
import it.attendance100.mybicocca.domain.model.courseselection.MoodleSpaceRole

/** Where a space stands on the Elearning courses step, the subscription in flight included. */
enum class ElearningSpaceStatus {
    Enrolled,
    Subscribing,

    /** The last attempt to subscribe did not go through; the space is still open. */
    Failed,
    Open,
    Closed,
}

/**
 * One space as the step lists it.
 *
 * @property toFollow The space the student should look at first: their own stream, or the course
 *   hosting a shared one.
 */
data class ElearningSpaceItem(
    val space: ElearningSpace,
    val status: ElearningSpaceStatus,
) {
    val toFollow: Boolean get() = space.belongsToStudent && (space.host || space.studentsOwn)
}

/**
 * The spaces of one picked course: [own] are the ones of the student's split, [others] the
 * streams and groups that cannot be told to be theirs.
 */
data class ElearningCourseGroup(
    val activityCode: String,
    val name: String,
    val own: List<ElearningSpaceItem>,
    val others: List<ElearningSpaceItem>,
    val courseYear: Int = 0,
    val academicYear: Int = 0,
)

/** One year of picked courses on the E-Learning courses step, shown as its own sub-page. */
data class ElearningCourseYear(
    val courseYear: Int,
    val academicYear: Int,
    val groups: List<ElearningCourseGroup>,
    val ownTotal: Int,
    val ownEnrolled: Int,
    val ownOpen: Int,
) {
    /** The open spaces of the student's own split in this year. */
    val subscribable: List<ElearningSpace>
        get() = groups.flatMap { it.own }.map { it.space }.filter { it.canSubscribeAsOwn }
}

/**
 * What the step lists and how far the student is. The counts are of the student's own spaces,
 * each counted once even when two picked courses share it.
 *
 * @property ownOpen The own spaces "subscribe to all" would subscribe to.
 */
data class ElearningCoursesOverview(
    val groups: List<ElearningCourseGroup>,
    val ownTotal: Int,
    val ownEnrolled: Int,
    val ownOpen: Int,
    val years: List<ElearningCourseYear> = emptyList(),
)

/** Null until the spaces are known. */
fun ElearningCoursesStepState.overview(): ElearningCoursesOverview? {
    val courses = courses ?: return null
    val groups = courses.map { course ->
        val (own, others) = course.spaces
            .map { ElearningSpaceItem(it, statusOf(it)) }
            .partition { it.space.belongsToStudent }
        ElearningCourseGroup(
            activityCode = course.activityCode,
            name = course.name,
            own = own.sortedWith(OWN_ORDER),
            others = others,
            courseYear = course.courseYear,
            academicYear = course.academicYear,
        )
    }
    val years = groups.groupBy { it.courseYear }
        .toSortedMap()
        .map { (courseYear, yearGroups) ->
            val yearOwn = yearGroups.flatMap { it.own }.distinctBy { it.space.courseId }
            val academicYear = yearGroups
                .map { it.academicYear }
                .filter { it > 0 }
                .groupingBy { it }
                .eachCount()
                .entries
                .sortedWith(compareByDescending<Map.Entry<Int, Int>> { it.value }.thenBy { it.key })
                .firstOrNull()?.key ?: 0
            ElearningCourseYear(
                courseYear = courseYear,
                academicYear = academicYear,
                groups = yearGroups,
                ownTotal = yearOwn.size,
                ownEnrolled = yearOwn.count { it.status == ElearningSpaceStatus.Enrolled },
                ownOpen = yearOwn.count { it.space.enrolment == ElearningEnrolment.Open },
            )
        }
    val own = groups.flatMap { it.own }.distinctBy { it.space.courseId }
    return ElearningCoursesOverview(
        groups = groups,
        ownTotal = own.size,
        ownEnrolled = own.count { it.status == ElearningSpaceStatus.Enrolled },
        ownOpen = own.count { it.space.enrolment == ElearningEnrolment.Open },
        years = years,
    )
}

private fun ElearningCoursesStepState.statusOf(space: ElearningSpace): ElearningSpaceStatus = when {
    space.enrolment == ElearningEnrolment.Enrolled -> ElearningSpaceStatus.Enrolled
    space.courseId in subscribing -> ElearningSpaceStatus.Subscribing
    space.enrolment == ElearningEnrolment.Closed -> ElearningSpaceStatus.Closed
    space.courseId in failed -> ElearningSpaceStatus.Failed
    else -> ElearningSpaceStatus.Open
}

/** The host of a shared course first, where the material is; then the course, its modules, the stream. */
private val OWN_ORDER = compareBy<ElearningSpaceItem>(
    { !it.space.host },
    {
        when (it.space.role) {
            MoodleSpaceRole.Base -> 0
            MoodleSpaceRole.Module -> 1
            MoodleSpaceRole.Variant -> 2
        }
    },
)
