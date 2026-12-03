package it.attendance100.mybicocca.demo.repository

import it.attendance100.mybicocca.demo.DemoActivity
import it.attendance100.mybicocca.demo.DemoCareer
import it.attendance100.mybicocca.demo.DemoClock
import it.attendance100.mybicocca.demo.DemoCourses
import it.attendance100.mybicocca.domain.model.account.AccountId
import it.attendance100.mybicocca.domain.model.career.Career
import it.attendance100.mybicocca.domain.model.career.CareerId
import it.attendance100.mybicocca.domain.model.courseselection.CourseCatalog
import it.attendance100.mybicocca.domain.model.courseselection.CourseEdition
import it.attendance100.mybicocca.domain.model.courseselection.CourseEditionKey
import it.attendance100.mybicocca.domain.model.courseselection.CourseElearningSpaces
import it.attendance100.mybicocca.domain.model.courseselection.CoursePartition
import it.attendance100.mybicocca.domain.model.courseselection.CourseSelection
import it.attendance100.mybicocca.domain.model.courseselection.CourseSession
import it.attendance100.mybicocca.domain.model.courseselection.CourseStatus
import it.attendance100.mybicocca.domain.model.courseselection.ElearningEnrolment
import it.attendance100.mybicocca.domain.model.courseselection.ElearningSpace
import it.attendance100.mybicocca.domain.model.courseselection.MoodleSpaceRole
import it.attendance100.mybicocca.domain.model.courseselection.PlanCourse
import it.attendance100.mybicocca.domain.model.courseselection.SelectableCourse
import it.attendance100.mybicocca.domain.model.courseselection.academicYearOf
import it.attendance100.mybicocca.domain.model.courseselection.defaultSelection
import it.attendance100.mybicocca.domain.model.courseselection.moodleYearTag
import it.attendance100.mybicocca.domain.repository.CourseSelectionRepository
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.flowOf
import kotlinx.coroutines.flow.map
import java.time.LocalDate
import javax.inject.Inject
import javax.inject.Singleton

/**
 * The demo student's courses, built from [DemoCareer]: the first year passed, the second being
 * attended, the third still to come. Fisica has two lecture streams and Sistemi Operativi two lab
 * groups, so the split picker has something to show; the stage and the final exam have no lessons.
 * The selection lives in memory and starts as the default one; subscribing to an e-learning space
 * just marks it enrolled.
 */
@Singleton
class DemoCourseSelectionRepository @Inject constructor() : CourseSelectionRepository {

    private val today: LocalDate = DemoClock.now.toLocalDate()
    private val currentYear: Int = academicYearOf(today)
    private val saved = MutableStateFlow<CourseSelection?>(null)
    private val subscribed = MutableStateFlow<Set<Int>>(emptySet())

    private val catalog: CourseCatalog = CourseCatalog(
        careerId = CareerId(0L),
        currentAcademicYear = currentYear,
        today = today,
        courses = DemoCareer.activities.map(::course),
    )

    /** The selection the demo calendar shows: the saved one, or the default until one is saved. */
    val selection: Flow<CourseSelection> = saved.map { it ?: catalog.defaultSelection() }

    override suspend fun getCatalog(session: CourseSession, career: Career, force: Boolean): CourseCatalog =
        catalog.copy(careerId = career.id)

    override fun observeSelection(accountId: AccountId, careerId: CareerId): Flow<CourseSelection?> = saved

    override suspend fun saveSelection(accountId: AccountId, careerId: CareerId, selection: CourseSelection) {
        saved.value = selection
    }

    override suspend fun getElearningSpaces(
        session: CourseSession,
        career: Career,
        selection: CourseSelection,
    ): List<CourseElearningSpaces> = selection.courses.mapNotNull { selected ->
        val course = catalog.find(selected.activityCode) ?: return@mapNotNull null
        CourseElearningSpaces(
            activityCode = course.activityCode,
            name = course.course.name,
            spaces = listOfNotNull(space(course)),
        )
    }

    override suspend fun subscribe(session: CourseSession, space: ElearningSpace): Boolean {
        subscribed.value += space.courseId
        return true
    }

    override fun observeEditions(careerId: CareerId): Flow<Map<CourseEditionKey, CourseEdition>> = flowOf(
        catalog.courses.flatMap { course ->
            course.editions.map { (year, edition) -> CourseEditionKey(course.activityCode, year) to edition }
        }.toMap(),
    )

    override suspend fun releaseStagedSession() = Unit

    /** The Moodle space of a demo course: the ones on the demo e-learning are followed, one is still to join. */
    private fun space(course: SelectableCourse): ElearningSpace? {
        val enrolled = DemoCourses.all.firstOrNull { it.code == course.activityCode }
        val courseId = enrolled?.moodleCourseId ?: OPEN_SPACES[course.activityCode] ?: return null
        val edition = course.shownEdition(currentYear)?.academicYear ?: currentYear
        return ElearningSpace(
            courseId = courseId,
            shortName = "${moodleYearTag(edition)}-${course.course.courseYear}-${course.activityCode}",
            name = course.course.name,
            role = MoodleSpaceRole.Base,
            enrolment = if (enrolled != null || courseId in subscribed.value) ElearningEnrolment.Enrolled else ElearningEnrolment.Open,
            enrolInstanceId = courseId.takeIf { enrolled == null && it !in subscribed.value },
            url = "https://elearning.unimib.it/course/view.php?id=$courseId",
        )
    }

    private fun course(activity: DemoActivity): SelectableCourse {
        val offerYear = FIRST_YEAR + activity.year - 1
        val partitions = partitions(activity, offerYear)
        return SelectableCourse(
            course = PlanCourse(
                activityCode = activity.code,
                name = activity.name,
                courseYear = activity.year,
                offerYear = offerYear,
                programmeCode = PROGRAMME,
                status = when {
                    activity.passed -> CourseStatus.Passed
                    activity.attending -> CourseStatus.Attended
                    offerYear > currentYear -> CourseStatus.NotStarted
                    else -> CourseStatus.Planned
                },
                grade = activity.grade,
                cumLaude = activity.cumLaude,
                transcriptRowId = activity.id.takeIf { offerYear <= currentYear },
            ),
            editions = mapOf(offerYear to CourseEdition(offerYear, partitions)),
            ownPartitionCodes = partitions.singleOrNull()?.let { mapOf(offerYear to listOf(it.code)) }.orEmpty(),
        )
    }

    private fun partitions(activity: DemoActivity, offerYear: Int): List<CoursePartition> {
        if (activity.code in NO_LESSONS) return emptyList()
        val areaId = activity.id * 10
        // The courses being attended are second-semester ones; the others are spread over both.
        val secondSemester = activity.attending || activity.id % 2 == 0L
        val period = if (secondSemester) "S2" else "S1"
        val start = if (secondSemester) LocalDate.of(offerYear + 1, 3, 2) else LocalDate.of(offerYear, 10, 1)
        val end = if (secondSemester) LocalDate.of(offerYear + 1, 6, 26) else LocalDate.of(offerYear + 1, 1, 23)
        fun partition(code: String, description: String, index: Int) = CoursePartition(
            code = code,
            description = description,
            periodCode = period,
            activityLogId = activity.id,
            areaId = areaId + index,
            programmeCode = PROGRAMME,
            start = start,
            end = end,
        )
        return when (activity.code) {
            STREAMS -> listOf(
                partition("T1", "T1 FRONTALE TURNO 1", 0),
                partition("T2", "T2 FRONTALE TURNO 2", 1),
            )
            DemoCourses.operatingSystems.code -> listOf(
                partition("TU", "TU FRONTALE TURNO UNICO", 0),
                partition(LAB_GROUP_A, "TUGLA LAB TURNO UNICO GRUPPO A", 1),
                partition("TUGLB", "TUGLB LAB TURNO UNICO GRUPPO B", 2),
            )
            else -> listOf(partition("N0", "Nessun partizionamento", 0))
        }
    }

    companion object {
        /** The lab group the demo timetable's lab slot belongs to. */
        const val LAB_GROUP_A = "TUGLA"

        private const val PROGRAMME = "E3101Q"

        /** The academic year the demo student enrolled in. */
        private const val FIRST_YEAR = 2024

        /** Fisica, taught in two lecture streams. */
        private const val STREAMS = "E3101Q113"

        /** The stage and the final exam. */
        private val NO_LESSONS = setOf("E3101Q190", "E3101Q199")

        /** Courses with an e-learning space the demo student has not joined yet, by Moodle course id. */
        private val OPEN_SPACES = mapOf("E3101Q119" to 5110, "E3101Q116" to 5202)
    }
}
