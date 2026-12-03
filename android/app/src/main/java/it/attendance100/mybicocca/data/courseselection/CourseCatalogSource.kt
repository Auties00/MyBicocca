package it.attendance100.mybicocca.data.courseselection

import android.util.Log
import it.attendance100.mybicocca.data.local.settings.CourseSelectionStore
import it.attendance100.mybicocca.data.local.settings.CourseSelectionStore.StoredEdition
import it.attendance100.mybicocca.data.mapper.courseselection.LogisticsRow
import it.attendance100.mybicocca.data.mapper.courseselection.joinPlanCourses
import it.attendance100.mybicocca.data.mapper.courseselection.toLogisticsRow
import it.attendance100.mybicocca.data.mapper.courseselection.toOfferedCourses
import it.attendance100.mybicocca.data.mapper.courseselection.toPartition
import it.attendance100.mybicocca.data.remote.easystaff.api.EasyStaffApi
import it.attendance100.mybicocca.data.remote.easystaff.dto.EasyStaffScheduleCell
import it.attendance100.mybicocca.data.remote.esse3.api.Esse3Api
import it.attendance100.mybicocca.data.remote.esse3.dto.Esse3State3
import it.attendance100.mybicocca.data.remote.runtime.ApiException
import it.attendance100.mybicocca.domain.model.career.Career
import it.attendance100.mybicocca.domain.model.career.CareerId
import it.attendance100.mybicocca.domain.model.courseselection.AddedCourse
import it.attendance100.mybicocca.domain.model.courseselection.CourseCatalog
import it.attendance100.mybicocca.domain.model.courseselection.CourseEdition
import it.attendance100.mybicocca.domain.model.courseselection.CourseEditionKey
import it.attendance100.mybicocca.domain.model.courseselection.CoursePartition
import it.attendance100.mybicocca.domain.model.courseselection.CourseSearch
import it.attendance100.mybicocca.domain.model.courseselection.CourseSearchResult
import it.attendance100.mybicocca.domain.model.courseselection.PartitionCode
import it.attendance100.mybicocca.domain.model.courseselection.PlanCourse
import it.attendance100.mybicocca.domain.model.courseselection.SelectableCourse
import it.attendance100.mybicocca.domain.model.courseselection.academicYearOf
import it.attendance100.mybicocca.domain.model.courseselection.publishedLessons
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.sync.Semaphore
import kotlinx.coroutines.sync.withPermit
import java.time.LocalDate
import javax.inject.Inject
import javax.inject.Singleton

/**
 * Reads what the course selection is built from: the approved plan joined to the transcript, the
 * logistic partitions of a course's edition and the EasyStaff timetable of a programme for a
 * whole academic year.
 *
 * Everything is cached in memory, and the partitions of each edition also on the device, since
 * finding them takes several Esse3 calls per course. Esse3 answers 429 to bursts, so its calls
 * run a few at a time and are tried again on a 429.
 */
@Singleton
class CourseCatalogSource @Inject constructor(
    private val easyStaffApi: EasyStaffApi,
    private val store: CourseSelectionStore,
) {
    private val esse3Calls = Semaphore(ESSE3_CONCURRENCY)

    private val plans = TimedCache<CareerId, List<PlanCourse>>(PLAN_TTL_MS)
    private val catalogs = TimedCache<CareerId, CourseCatalog>(CATALOG_TTL_MS)
    private val logistics = TimedCache<Pair<String, Int>, List<LogisticsRow>>(LOGISTICS_TTL_MS)
    private val units = TimedCache<Long, List<CoursePartition>>(LOGISTICS_TTL_MS)
    private val yearLabels = TimedCache<Int, Map<String, List<String>>>(LOGISTICS_TTL_MS)
    private val grids = TimedCache<Pair<Int, String>, List<EasyStaffScheduleCell>>(GRID_TTL_MS)
    private val searches = TimedCache<Pair<Int, String>, CourseSearchResult>(LOGISTICS_TTL_MS)

    /** The courses of [career]: its approved plan joined to its transcript by identifier. */
    suspend fun planCourses(esse3: Esse3Api, career: Career, force: Boolean = false): List<PlanCourse> =
        plans.get(career.id, force) {
            coroutineScope {
                val rows = async {
                    if (career.enrollmentTraitId <= 0L) emptyList()
                    else esse3Call { esse3.transcript.getRecordBookRows(career.enrollmentTraitId) }
                }
                val approved = esse3Call { esse3.plans.getStudentPlanHeaders(studentId = career.id.value) }
                    .filter { it.state is Esse3State3.Approved }
                val activities = approved.mapNotNull { it.planId }.map { planId ->
                    async { esse3Call { esse3.plans.getStudentPlan(career.id.value, planId.toLong()) }.activity }
                }.awaitAll().flatten()
                joinPlanCourses(activities, rows.await())
            }
        }

    /**
     * The editions asked for, each a course and an academic year. An edition read within
     * [EDITION_TTL_MS] comes from the device; the others are read from Esse3 together and saved.
     * An edition Esse3 fails to give falls back to its last saved copy, and fails the call when
     * there is none.
     */
    suspend fun editions(
        esse3: Esse3Api,
        career: Career,
        requests: Collection<Pair<PlanCourse, Int>>,
        force: Boolean = false,
    ): Map<CourseEditionKey, StoredEdition> {
        if (requests.isEmpty()) return emptyMap()
        val saved = store.editions(career.id)
        val now = System.currentTimeMillis()
        val result = HashMap<CourseEditionKey, StoredEdition>()
        val missing = requests.distinctBy { (course, year) -> CourseEditionKey(course.activityCode, year) }
            .filter { (course, year) ->
                val key = CourseEditionKey(course.activityCode, year)
                val cached = saved[key]?.takeIf { !force && now - it.fetchedAtMs <= EDITION_TTL_MS }
                if (cached != null) result[key] = cached
                cached == null
            }
        if (missing.isEmpty()) return result
        val loaded = coroutineScope {
            missing.map { (course, year) ->
                async {
                    val key = CourseEditionKey(course.activityCode, year)
                    try {
                        key to loadEdition(esse3, career, course, year)
                    } catch (e: CancellationException) {
                        throw e
                    } catch (e: Exception) {
                        key to (saved[key] ?: throw e)
                    }
                }
            }.awaitAll().toMap()
        }
        store.putEditions(career.id, loaded.filterValues { it.fetchedAtMs >= now })
        return result + loaded
    }

    private suspend fun loadEdition(esse3: Esse3Api, career: Career, course: PlanCourse, year: Int): StoredEdition {
        val own = ownPartitions(esse3, career, course).filter { it.academicYear == year }
        val partitions = partitions(esse3, course.activityCode, year, own.mapNotNullTo(HashSet()) { it.activityLogId })
        return StoredEdition(
            edition = CourseEdition(academicYear = year, partitions = partitions),
            ownPartitionCodes = own.map { it.code }.filter { it.isNotEmpty() }.distinct(),
            fetchedAtMs = System.currentTimeMillis(),
        )
    }

    /** The partition Esse3 puts the student in, per academic year; it names one only for unsplit courses. */
    private class OwnPartition(val academicYear: Int, val activityLogId: Long?, val code: String)

    private suspend fun ownPartitions(esse3: Esse3Api, career: Career, course: PlanCourse): List<OwnPartition> {
        val rowId = course.transcriptRowId ?: return emptyList()
        if (career.enrollmentTraitId <= 0L) return emptyList()
        return esse3Call { esse3.transcript.getRecordBookRowPartitions(career.enrollmentTraitId, rowId) }
            .mapNotNull { partition ->
                val key = partition.partitionKey ?: return@mapNotNull null
                OwnPartition(
                    academicYear = key.academicYearOfferId ?: return@mapNotNull null,
                    activityLogId = key.activityLogId,
                    code = key.domicilePartialCode,
                )
            }
    }

    /**
     * The logistic partitions of [activityCode] offered in [academicYear]: those of the units Esse3
     * lists for the course, plus those of [ownUnitIds], the units the student's own partitions
     * point at. A shared course is listed only under the course that owns it, so its units are
     * reached this way, and their dates and programme come from the owner's listing.
     */
    private suspend fun partitions(
        esse3: Esse3Api,
        activityCode: String,
        academicYear: Int,
        ownUnitIds: Set<Long>,
    ): List<CoursePartition> = coroutineScope {
        val listed = logisticsRows(esse3, activityCode, academicYear).associateBy { it.activityLogId }
        (listed.keys + ownUnitIds).sorted().map { unitId ->
            async {
                val partitions = unitPartitions(esse3, unitId)
                val row = listed[unitId] ?: partitions.firstNotNullOfOrNull { it.master }?.let { master ->
                    logisticsRows(esse3, master.activityCode, academicYear).firstOrNull { it.activityLogId == unitId }
                }
                partitions.map { partition ->
                    partition.copy(
                        start = row?.start,
                        end = row?.end,
                        programmeCode = row?.programmeCode ?: partition.master?.programmeCode,
                    )
                }
            }
        }.awaitAll().flatten()
    }

    private suspend fun logisticsRows(esse3: Esse3Api, activityCode: String, academicYear: Int): List<LogisticsRow> =
        logistics.get(activityCode to academicYear) {
            esse3Call {
                esse3.logistics.getLogistics(
                    academicYearOfferId = academicYear,
                    activityCode = activityCode,
                    limit = LOGISTICS_PAGE_SIZE,
                )
            }.mapNotNull { it.toLogisticsRow() }
        }

    private suspend fun unitPartitions(esse3: Esse3Api, activityLogId: Long): List<CoursePartition> =
        units.get(activityLogId) {
            esse3Call { esse3.logistics.getTeachingUnitLogWithDetails(activityLogId = activityLogId) }
                .mapNotNull { it.toPartition(activityLogId) }
        }

    /**
     * Every lesson cell of [programme] for the whole [academicYear]: one answer serves every
     * month. Cells without a subject code are events such as open days, not lessons. Empty when
     * EasyStaff has no timetable of the programme for that year. The programme's year labels come
     * from the catalog of study programmes; its list of subjects is not used as an index, since
     * it drops the subjects whose teaching period has ended.
     */
    suspend fun programmeCells(academicYear: Int, programme: String, force: Boolean = false): List<EasyStaffScheduleCell> =
        grids.get(academicYear to programme, force) {
            val years = programmeYears(academicYear)[programme].orEmpty()
            if (years.isEmpty()) emptyList()
            // Asked from the start of October, the programme search answers with the whole academic year.
            else easyStaffApi.schedule.getScheduleByProgram(
                academicYear = academicYear.toString(),
                program = programme,
                years = years,
                week = LocalDate.of(academicYear, 10, 1),
            ).filter { !it.subjectCode.isNullOrEmpty() }
        }

    /** The year labels of each programme, which the timetable request must list in full. */
    private suspend fun programmeYears(academicYear: Int): Map<String, List<String>> =
        yearLabels.get(academicYear) {
            easyStaffApi.core.getStudyPrograms(academicYear.toString())
                .associate { program -> program.code to program.years.map { it.code } }
        }

    /**
     * The programmes whose timetables list a course's lessons: the career's, the course's, its
     * partitions'. A course added from another programme is not in the career's timetable.
     */
    fun programmesOf(career: Career, course: PlanCourse, partitions: List<CoursePartition>): Set<String> =
        buildSet {
            if (!course.added) career.easyStaffProgramCode?.let(::add)
            course.programmeCode?.let(::add)
            partitions.mapNotNullTo(this) { it.programmeCode }
        }.filterTo(LinkedHashSet()) { it.isNotBlank() }

    /**
     * The plan of [career] alone, with no edition: what the Courses step lists while the editions,
     * which take several Esse3 calls per course, are still being read.
     */
    suspend fun outline(esse3: Esse3Api, career: Career, today: LocalDate, force: Boolean = false): CourseCatalog =
        CourseCatalog(
            careerId = career.id,
            currentAcademicYear = academicYearOf(today),
            today = today,
            courses = planCourses(esse3, career, force).map { SelectableCourse(it) },
            outline = true,
        )

    /**
     * The courses of [career] with the editions the Courses step works on: the year each was
     * offered in and the current one. An edition with something to choose also says which of its
     * partitions have lessons on EasyStaff, so the step offers only those.
     */
    suspend fun catalog(esse3: Esse3Api, career: Career, today: LocalDate, force: Boolean = false): CourseCatalog =
        catalogs.get(career.id, force) {
            val currentYear = academicYearOf(today)
            // A plan the outline has just read is not read again.
            val courses = planCourses(esse3, career, force && !plans.loadedWithin(career.id, PLAN_REUSE_MS))
            CourseCatalog(
                careerId = career.id,
                currentAcademicYear = currentYear,
                today = today,
                courses = selectable(esse3, career, courses, currentYear, force),
            )
        }

    /**
     * [catalog] with the courses of [added] it does not list yet, each in the year group of its
     * offering year with its editions loaded like a plan course's.
     */
    suspend fun withAdded(
        esse3: Esse3Api,
        career: Career,
        catalog: CourseCatalog,
        added: Collection<AddedCourse>,
        force: Boolean = false,
    ): CourseCatalog {
        val missing = added.distinctBy { it.activityCode }.filter { catalog.find(it.activityCode) == null }
        if (missing.isEmpty()) return catalog
        val listed = missing.fold(catalog) { all, course -> all.adding(course) }
        val courses = missing.mapNotNull { listed.find(it.activityCode)?.course }
        return catalog.copy(
            courses = catalog.courses + selectable(esse3, career, courses, catalog.currentAcademicYear, force),
        )
    }

    private suspend fun selectable(
        esse3: Esse3Api,
        career: Career,
        courses: List<PlanCourse>,
        currentYear: Int,
        force: Boolean,
    ): List<SelectableCourse> {
        val requests = courses.flatMap { course ->
            setOf(course.offerYear, currentYear).filter { it > 0 }.map { course to it }
        }
        val editions = editions(esse3, career, requests, force)
        val selectable = courses.map { course ->
            val own = setOf(course.offerYear, currentYear).mapNotNull { year ->
                editions[CourseEditionKey(course.activityCode, year)]?.let { year to it }
            }.toMap()
            SelectableCourse(
                course = course,
                editions = own.mapValues { it.value.edition },
                ownPartitionCodes = own.mapValues { it.value.ownPartitionCodes },
            )
        }
        return withPublishedLessons(career, selectable, currentYear)
    }

    /**
     * The courses any programme offers in [academicYear] whose name contains the words of [text],
     * from one page of the logistics listing; none when the text is too short to search. The
     * listing has a row per partition, so a page holds fewer courses than rows, and a full page
     * means there are more to find with a longer text.
     */
    suspend fun search(esse3: Esse3Api, academicYear: Int, text: String): CourseSearchResult {
        val pattern = CourseSearch.pattern(text) ?: return CourseSearchResult(emptyList())
        return searches.get(academicYear to pattern) {
            val rows = esse3Call {
                esse3.logistics.getLogistics(
                    academicYearOfferId = academicYear,
                    activityDescription = pattern,
                    limit = LOGISTICS_PAGE_SIZE,
                    order = "+adDes",
                )
            }
            CourseSearchResult(
                courses = CourseSearch.ranked(rows.mapNotNull { it.toLogisticsRow() }.toOfferedCourses(academicYear), text),
                truncated = rows.size >= LOGISTICS_PAGE_SIZE,
            )
        }
    }

    /**
     * Marks, on the edition shown of each course that may be split, which partitions have lessons
     * on EasyStaff. A timetable that cannot be read leaves the edition unmarked, and the step then
     * offers every partition.
     */
    private suspend fun withPublishedLessons(
        career: Career,
        courses: List<SelectableCourse>,
        currentYear: Int,
    ): List<SelectableCourse> = coroutineScope {
        val split = courses.mapNotNull { course ->
            course.shownEdition(currentYear)?.takeIf { it.mayBeSplit() }?.let { course to it }
        }
        val cells = split.flatMap { (course, edition) ->
            programmesOf(career, course.course, edition.partitions).map { edition.academicYear to it }
        }.distinct().associateWith { (year, programme) ->
            async {
                try {
                    programmeCells(year, programme)
                } catch (e: CancellationException) {
                    throw e
                } catch (e: Exception) {
                    Log.w(TAG, "Timetable of $programme for $year could not be read", e)
                    null
                }
            }
        }.mapValues { it.value.await() }
        val published = split.associate { (course, edition) ->
            val timetables = programmesOf(career, course.course, edition.partitions)
                .map { cells[edition.academicYear to it] }
            course.activityCode to if (timetables.any { it == null }) null else publishedLessons(
                activityCode = course.activityCode,
                partitions = edition.partitions,
                cells = timetables.asSequence().flatMap { it.orEmpty() }.map { it.subjectCode.orEmpty() to it.generalCode },
            )
        }
        courses.map { course ->
            val shown = course.shownEdition(currentYear)
            val marks = published[course.activityCode]
            if (shown == null || marks == null) course
            else course.copy(editions = course.editions + (shown.academicYear to shown.copy(published = marks)))
        }
    }

    /** Whether the partitions could offer a choice, before knowing which of them have lessons. */
    private fun CourseEdition.mayBeSplit(): Boolean {
        val codes = partitions.map { it.parsed }.distinctBy { it.code }
        return codes.count { it is PartitionCode.Stream } >= 2 ||
            codes.filterIsInstance<PartitionCode.Group>().groupBy { it.kind }.any { it.value.size >= 2 }
    }

    private suspend fun <T> esse3Call(block: suspend () -> T): T = esse3Calls.withPermit {
        var attempt = 0
        var result: Result<T>? = null
        while (result == null) {
            try {
                result = Result.success(block())
            } catch (e: ApiException) {
                if (e.statusCode != HTTP_TOO_MANY_REQUESTS || attempt >= MAX_RETRIES) throw e
                // The permit is held while waiting, so a throttled burst slows down as a whole.
                delay((RETRY_DELAY_MS shl attempt).coerceAtMost(MAX_RETRY_DELAY_MS))
                attempt++
            }
        }
        result.getOrThrow()
    }

    private companion object {
        const val TAG = "CourseCatalog"

        /** Esse3 answers 429 to bursts; a handful of calls at a time stays under its limit. */
        const val ESSE3_CONCURRENCY = 4
        const val HTTP_TOO_MANY_REQUESTS = 429
        const val MAX_RETRIES = 6
        const val RETRY_DELAY_MS = 2_000L
        const val MAX_RETRY_DELAY_MS = 20_000L

        /** The most Esse3 gives in one page; it refuses a larger limit. */
        const val LOGISTICS_PAGE_SIZE = 100

        const val PLAN_TTL_MS = 30L * 60_000L
        const val PLAN_REUSE_MS = 60_000L
        const val CATALOG_TTL_MS = 10L * 60_000L
        const val LOGISTICS_TTL_MS = 6L * 60L * 60_000L

        /** Matches the calendar's lesson TTL: a month refreshed within it reuses the year's answer. */
        const val GRID_TTL_MS = 10L * 60_000L

        /** Partitions of an edition change rarely once published. */
        const val EDITION_TTL_MS = 24L * 60L * 60_000L
    }
}
