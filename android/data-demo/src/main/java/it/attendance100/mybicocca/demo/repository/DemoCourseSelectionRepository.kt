package it.attendance100.mybicocca.demo.repository

import it.attendance100.mybicocca.demo.DemoActivity
import it.attendance100.mybicocca.demo.DemoCareer
import it.attendance100.mybicocca.demo.DemoClosedCareer
import it.attendance100.mybicocca.demo.DemoStudent
import it.attendance100.mybicocca.demo.DemoClock
import it.attendance100.mybicocca.demo.DemoCourses
import it.attendance100.mybicocca.domain.model.account.AccountId
import it.attendance100.mybicocca.domain.model.career.Career
import it.attendance100.mybicocca.domain.model.career.CareerId
import it.attendance100.mybicocca.domain.model.courseselection.AddedCourse
import it.attendance100.mybicocca.domain.model.courseselection.CourseCatalog
import it.attendance100.mybicocca.domain.model.courseselection.CourseEdition
import it.attendance100.mybicocca.domain.model.courseselection.CourseEditionKey
import it.attendance100.mybicocca.domain.model.courseselection.CourseElearningSpaces
import it.attendance100.mybicocca.domain.model.courseselection.CoursePartition
import it.attendance100.mybicocca.domain.model.courseselection.CourseSearch
import it.attendance100.mybicocca.domain.model.courseselection.CourseSearchResult
import it.attendance100.mybicocca.domain.model.courseselection.CourseSelection
import it.attendance100.mybicocca.domain.model.courseselection.CourseSession
import it.attendance100.mybicocca.domain.model.courseselection.CourseStatus
import it.attendance100.mybicocca.domain.model.courseselection.ElearningEnrolment
import it.attendance100.mybicocca.domain.model.courseselection.ElearningSpace
import it.attendance100.mybicocca.domain.model.courseselection.MoodleSpaceRole
import it.attendance100.mybicocca.domain.model.courseselection.OfferedCourse
import it.attendance100.mybicocca.domain.model.courseselection.PlanCourse
import it.attendance100.mybicocca.domain.model.courseselection.SelectableCourse
import it.attendance100.mybicocca.domain.model.courseselection.academicYearOf
import it.attendance100.mybicocca.domain.model.courseselection.defaultSelection
import it.attendance100.mybicocca.domain.model.courseselection.moodleYearTag
import it.attendance100.mybicocca.domain.repository.CourseSelectionRepository
import kotlinx.coroutines.delay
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
 * just marks it enrolled. A handful of courses of other programmes can be searched and added:
 * they are listed and saved, and have no lessons in the demo timetable.
 */
@Singleton
class DemoCourseSelectionRepository @Inject constructor() : CourseSelectionRepository {

    private val today: LocalDate = DemoClock.now.toLocalDate()
    private val currentYear: Int = academicYearOf(today)
    private val saved = MutableStateFlow<CourseSelection?>(null)
    private val subscribed = MutableStateFlow<Set<Int>>(emptySet())
    private val offeredPeriods = HashMap<String, List<String>>()

    private val catalog: CourseCatalog = CourseCatalog(
        careerId = CareerId(0L),
        currentAcademicYear = currentYear,
        today = today,
        courses = DemoCareer.activities.map { course(it, FIRST_YEAR, PROGRAMME) },
    )

    /** The closed Matematica career's plan: its courses ended with the career, so none has lessons now. */
    private val closedCatalog: CourseCatalog = CourseCatalog(
        careerId = DemoStudent.closedCareerId,
        currentAcademicYear = currentYear,
        today = today,
        courses = DemoClosedCareer.activities.map { course(it, DemoCareer.offerYear(DemoStudent.closedCareerId, 1), CLOSED_PROGRAMME) },
    )

    /** Each other career's own selection; the demo career's is [saved]. */
    private val otherSelections = MutableStateFlow<Map<CareerId, CourseSelection>>(emptyMap())

    private fun catalogOf(careerId: CareerId): CourseCatalog =
        if (careerId == DemoStudent.closedCareerId) closedCatalog.copy(careerId = careerId) else catalog.copy(careerId = careerId)

    /** The selection the demo calendar shows: the saved one, or the default until one is saved. */
    val selection: Flow<CourseSelection> = saved.map { it ?: catalog.defaultSelection() }

    /** The selection for any demo career, falling back to its catalog's default selection. */
    fun selectionOf(careerId: CareerId): Flow<CourseSelection> =
        if (careerId == DemoStudent.careerId) selection
        else otherSelections.map { it[careerId] ?: catalogOf(careerId).defaultSelection() }

    override suspend fun getCatalog(session: CourseSession, career: Career, force: Boolean): CourseCatalog =
        if (career.id == DemoStudent.closedCareerId) catalogOf(career.id)
        else saved.value?.courses.orEmpty().mapNotNull { it.added }
            .fold(catalogOf(career.id)) { listed, course -> listed.adding(course, editionsOf(course)) }

    override suspend fun getCatalogOutline(session: CourseSession, career: Career, force: Boolean): CourseCatalog =
        catalogOf(career.id).let { full -> full.copy(courses = full.courses.map { SelectableCourse(it.course) }, outline = true) }

    /** The fixture has no timetable to read: every partition stays on offer. */
    override suspend fun loadSplits(
        session: CourseSession,
        career: Career,
        catalog: CourseCatalog,
        activityCodes: Set<String>,
    ): CourseCatalog = catalog

    override suspend fun searchCourses(session: CourseSession, academicYear: Int, query: String): CourseSearchResult {
        val words = CourseSearch.words(query)
        if (CourseSearch.pattern(query) == null) return CourseSearchResult(emptyList())
        delay(SEARCH_DELAY_MS)
        val found = OFFERED.filter { offered -> words.all { it in offered.name } }
            .map { it.copy(academicYear = academicYear) }
        return CourseSearchResult(CourseSearch.ranked(found, query))
    }

    override suspend fun addCourse(
        session: CourseSession,
        career: Career,
        catalog: CourseCatalog,
        course: OfferedCourse,
    ): CourseCatalog {
        offeredPeriods[course.activityCode] = course.periodCodes
        return catalog.adding(course.toAdded(), editionsOf(course.toAdded()))
    }

    /** The one edition of an added course: unsplit, or in two streams when the fixture says so. */
    private fun editionsOf(course: AddedCourse): Map<Int, CourseEdition> {
        val period = offeredPeriods[course.activityCode]?.firstOrNull()
            ?: OFFERED.firstOrNull { it.activityCode == course.activityCode }?.periodCodes?.firstOrNull()
            ?: "S1"
        val secondSemester = period == "S2"
        val year = course.offerYear
        fun partition(code: String, description: String, index: Int) = CoursePartition(
            code = code,
            description = description,
            periodCode = period,
            areaId = course.activityCode.hashCode().toLong() * 10 + index,
            programmeCode = course.programmeCode,
            start = if (secondSemester) LocalDate.of(year + 1, 3, 2) else LocalDate.of(year, 10, 1),
            end = if (secondSemester) LocalDate.of(year + 1, 6, 26) else LocalDate.of(year + 1, 1, 23),
        )
        val partitions = if (course.activityCode in OFFERED_IN_STREAMS) {
            listOf(partition("T1", "T1 FRONTALE TURNO 1", 0), partition("T2", "T2 FRONTALE TURNO 2", 1))
        } else {
            listOf(partition("N0", "Nessun partizionamento", 0))
        }
        return mapOf(year to CourseEdition(year, partitions))
    }

    override fun observeSelection(accountId: AccountId, careerId: CareerId): Flow<CourseSelection?> =
        if (careerId == DemoStudent.careerId) saved else otherSelections.map { it[careerId] }

    override suspend fun saveSelection(accountId: AccountId, careerId: CareerId, selection: CourseSelection) {
        if (careerId == DemoStudent.careerId) saved.value = selection
        else otherSelections.value += careerId to selection
    }

    override suspend fun getElearningSpaces(
        session: CourseSession,
        career: Career,
        selection: CourseSelection,
    ): List<CourseElearningSpaces> = selection.courses.mapNotNull { selected ->
        val course = catalog.find(selected.activityCode)
            ?: selected.added?.let { catalog.adding(it, editionsOf(it)).find(it.activityCode) }
            ?: return@mapNotNull null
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

    private fun course(activity: DemoActivity, firstYear: Int, programme: String): SelectableCourse {
        val offerYear = firstYear + activity.year - 1
        val partitions = partitions(activity, offerYear)
        return SelectableCourse(
            course = PlanCourse(
                activityCode = activity.code,
                name = activity.name,
                courseYear = activity.year,
                offerYear = offerYear,
                programmeCode = programme,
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
        private const val CLOSED_PROGRAMME = "E3501Q"

        /** The academic year the demo student enrolled in. */
        private const val FIRST_YEAR = 2024

        /** Fisica, taught in two lecture streams. */
        private const val STREAMS = "E3101Q113"

        /** The stage and the final exam. */
        private val NO_LESSONS = setOf("E3101Q190", "E3101Q199")

        /** Courses with an e-learning space the demo student has not joined yet, by Moodle course id. */
        private val OPEN_SPACES = mapOf("E3101Q119" to 5110, "E3101Q116" to 5202, "E4104B012" to 5301)

        /** How long a demo search takes, so the search shows its loading state. */
        private const val SEARCH_DELAY_MS = 500L

        /** The offered courses taught in two lecture streams. */
        private val OFFERED_IN_STREAMS = setOf("E3305M014", "E3501Q004")

        private fun offered(code: String, name: String, programme: String, programmeName: String, vararg periods: String) =
            OfferedCourse(code, name, 0, programme, programmeName, periods.toList())

        /** What other programmes offer, the same every year: names upper case, as Esse3 spells them. */
        private val OFFERED = listOf(
            offered("E4104B012", "BASI DI DATI", "E4104B", "STATISTICA E GESTIONE DELLE INFORMAZIONI", "S1"),
            offered("E4103B012", "BASI DI DATI", "E4103B", "SCIENZE STATISTICHE ED ECONOMICHE", "S1"),
            offered("E3305M014", "PROGRAMMAZIONE E BASI DI DATI PER L'ANALISI DEI DATI", "E3305M", "ECONOMIA, ANALISI DEI DATI E MANAGEMENT", "S2"),
            offered("E3501Q004", "ANALISI MATEMATICA I", "E3501Q", "MATEMATICA", "A1"),
            offered("E3501Q012", "ALGEBRA LINEARE E GEOMETRIA", "E3501Q", "MATEMATICA", "S1"),
            offered("E3001Q031", "FISICA DELLA MATERIA", "E3001Q", "FISICA", "S2"),
            offered("E3001Q008", "LABORATORIO DI FISICA COMPUTAZIONALE", "E3001Q", "FISICA", "S1", "S2"),
            offered("E2401P023", "PSICOLOGIA COGNITIVA", "E2401P", "SCIENZE E TECNICHE PSICOLOGICHE", "S1"),
            offered("E2004P011", "TEORIE E TECNICHE DELLA COMUNICAZIONE", "E2004P", "SCIENZE DELLA COMUNICAZIONE", "S2"),
            offered("E1801M047", "ECONOMIA AZIENDALE", "E1801M", "ECONOMIA E COMMERCIO", "S1"),
            offered("E4101B009", "STATISTICA I", "E4101B", "SCIENZE STATISTICHE ED ECONOMICHE", "S1"),
            offered("E4101B020", "CALCOLO DELLE PROBABILITA'", "E4101B", "SCIENZE STATISTICHE ED ECONOMICHE", "S2"),
            offered("E3201Q076", "GENETICA", "E3201Q", "SCIENZE BIOLOGICHE", "S1"),
            offered("E0201Q048", "CHIMICA ORGANICA", "E0201Q", "BIOTECNOLOGIE", "A1"),
            offered("F9101Q016", "MACHINE LEARNING", "F9101Q", "DATA SCIENCE", "S1"),
            offered("F9101Q022", "DATA MANAGEMENT", "F9101Q", "DATA SCIENCE", "S1"),
        )
    }
}
