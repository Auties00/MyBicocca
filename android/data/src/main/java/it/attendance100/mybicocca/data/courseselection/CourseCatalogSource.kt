package it.attendance100.mybicocca.data.courseselection

import android.util.Log
import it.attendance100.mybicocca.core.time.AppClock
import it.attendance100.mybicocca.data.auth.Esse3RateLimits
import it.attendance100.mybicocca.data.local.settings.CourseSelectionStore
import it.attendance100.mybicocca.data.local.settings.CourseSelectionStore.StoredEdition
import it.attendance100.mybicocca.data.mapper.courseselection.LogisticsRow
import it.attendance100.mybicocca.data.mapper.courseselection.joinPlanCourses
import it.attendance100.mybicocca.data.mapper.courseselection.toLogisticsRow
import it.attendance100.mybicocca.data.mapper.courseselection.toOfferedCourses
import it.attendance100.mybicocca.data.mapper.courseselection.toPartition
import it.attendance100.mybicocca.data.remote.easystaff.api.EasyStaffApi
import it.attendance100.mybicocca.data.remote.easystaff.dto.EasyStaffScheduleCell
import it.attendance100.mybicocca.data.remote.easystaff.dto.EasyStaffScheduleSpan
import it.attendance100.mybicocca.data.remote.easystaff.dto.EasyStaffStudyProgram
import it.attendance100.mybicocca.data.remote.esse3.api.Esse3Api
import it.attendance100.mybicocca.data.remote.esse3.dto.Esse3State3
import it.attendance100.mybicocca.data.remote.esse3.dto.Esse3StudyPlanStateFilter
import it.attendance100.mybicocca.data.remote.runtime.ApiException
import it.attendance100.mybicocca.domain.model.career.Career
import it.attendance100.mybicocca.domain.model.career.CareerId
import it.attendance100.mybicocca.domain.model.career.CareerStatus
import it.attendance100.mybicocca.domain.model.courseselection.LessonKeys
import it.attendance100.mybicocca.domain.model.courseselection.AddedCourse
import it.attendance100.mybicocca.domain.model.courseselection.CourseCatalog
import it.attendance100.mybicocca.domain.model.courseselection.CourseEdition
import it.attendance100.mybicocca.domain.model.courseselection.CourseEditionKey
import it.attendance100.mybicocca.domain.model.courseselection.CoursePartition
import it.attendance100.mybicocca.domain.model.courseselection.CourseSearch
import it.attendance100.mybicocca.domain.model.courseselection.CourseSearchResult
import it.attendance100.mybicocca.domain.model.courseselection.PlanCourse
import it.attendance100.mybicocca.domain.model.courseselection.SelectableCourse
import it.attendance100.mybicocca.domain.model.courseselection.academicYearOf
import it.attendance100.mybicocca.domain.model.courseselection.publishedLessons
import it.attendance100.mybicocca.di.ApplicationScope
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.Deferred
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.supervisorScope
import kotlinx.coroutines.sync.Semaphore
import kotlinx.coroutines.sync.withPermit
import java.time.LocalDate
import javax.inject.Inject
import javax.inject.Singleton

/**
 * Reads what the course selection is built from: the approved plan joined to the transcript, the
 * logistic partitions of a course's edition and the EasyStaff timetable of a programme, a week
 * at a time.
 *
 * Esse3 allows a credential 60 computed answers a minute, and a career has dozens of courses,
 * so the reads are planned to stay well under that: one listing of the student's partitions
 * instead of one per transcript row, and the logistics of a whole programme-year at once instead
 * of course by course. The calls share a small number of slots and the credential's
 * [Esse3RateLimits] budget, waiting for the next minute rather than running into a 429.
 *
 * Everything is cached in memory, and the partitions of each edition also on the device.
 * EasyStaff is never waited for by the Esse3 reads: which partitions have lessons is worked out
 * apart, by [withPublishedLessons].
 */
@Singleton
class CourseCatalogSource @Inject constructor(
    private val easyStaffApi: EasyStaffApi,
    private val store: CourseSelectionStore,
    private val rateLimits: Esse3RateLimits,
    @ApplicationScope private val scope: CoroutineScope,
) {
    private val esse3Calls = Semaphore(ESSE3_CONCURRENCY)
    private val weekCalls = Semaphore(WEEK_CONCURRENCY)

    private val plans = TimedCache<CareerId, List<PlanCourse>>(PLAN_TTL_MS)
    private val ownPartitionLists = TimedCache<CareerId, Map<Long, List<OwnPartition>>>(PLAN_TTL_MS)
    private val catalogs = TimedCache<CareerId, CourseCatalog>(CATALOG_TTL_MS)
    private val logistics = TimedCache<Pair<String, Int>, List<LogisticsRow>>(LOGISTICS_TTL_MS)
    private val programmeLogistics = TimedCache<Pair<String, Int>, Map<String, List<LogisticsRow>>>(LOGISTICS_TTL_MS)
    private val units = TimedCache<Long, List<CoursePartition>>(LOGISTICS_TTL_MS)
    private val yearLabels = TimedCache<Int, Map<String, List<String>>>(LOGISTICS_TTL_MS)
    private val weeks = TimedCache<Triple<Int, String, LocalDate>, List<EasyStaffScheduleCell>>(WEEK_TTL_MS)
    private val subjectLists = TimedCache<Pair<Int, String>, Set<String>>(SUBJECT_LIST_TTL_MS)
    private val searches = TimedCache<Pair<Int, String>, CourseSearchResult>(LOGISTICS_TTL_MS)
    private val studyPrograms = TimedCache<Int, List<EasyStaffStudyProgram>>(YEAR_LABELS_TTL_MS)

    /** The courses of [career]: its approved plan joined to its transcript by identifier. */
    suspend fun planCourses(esse3: Esse3Api, career: Career, force: Boolean = false): List<PlanCourse> =
        plans.get(career.id, force) {
            coroutineScope {
                val rows = async {
                    if (career.enrollmentTraitId <= 0L) emptyList()
                    else esse3Call(esse3) { esse3.transcript.getRecordBookRows(career.enrollmentTraitId) }
                }
                val approved = esse3Call(esse3) {
                    esse3.plans.getStudentPlanHeaders(studentId = career.id.value, planState = Esse3StudyPlanStateFilter.A)
                }.filter { it.state is Esse3State3.Approved }
                val activities = approved.mapNotNull { it.planId }.map { planId ->
                    async { esse3Call(esse3) { esse3.plans.getStudentPlan(career.id.value, planId.toLong()) }.activity }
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
        extraUnits: Map<String, Set<Long>> = emptyMap(),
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
        val bulk = BulkLogistics.of(career, missing.map { it.first }, academicYearOf(LocalDate.now(AppClock.clock)))
        val loaded = coroutineScope {
            // One read for every edition, and none when no course has a transcript row. Its
            // failure is each edition's to handle, so it is carried as a result.
            val own = async(start = CoroutineStart.LAZY) {
                runCatching {
                    ownPartitions(esse3, career, force && !ownPartitionLists.loadedWithin(career.id, PLAN_REUSE_MS))
                }
            }
            missing.map { (course, year) ->
                async {
                    val key = CourseEditionKey(course.activityCode, year)
                    try {
                        key to loadEdition(esse3, career, course, year, bulk, own, extraUnits[course.activityCode].orEmpty())
                    } catch (e: CancellationException) {
                        throw e
                    } catch (e: Exception) {
                        key to (saved[key] ?: throw e)
                    }
                }
            }.awaitAll().toMap().also { own.cancel() }
        }
        store.putEditions(career.id, loaded.filterValues { it.fetchedAtMs >= now })
        return result + loaded
    }

    private suspend fun loadEdition(
        esse3: Esse3Api,
        career: Career,
        course: PlanCourse,
        year: Int,
        bulk: BulkLogistics,
        ownByRow: Deferred<Result<Map<Long, List<OwnPartition>>>>,
        extraUnits: Set<Long>,
    ): StoredEdition {
        val own = course.transcriptRowId?.let { rowId -> ownByRow.await().getOrThrow()[rowId] }.orEmpty()
            .filter { it.academicYear == year }
        val partitions = partitions(esse3, career, course, year, own.mapNotNullTo(HashSet()) { it.activityLogId } + extraUnits, bulk)
        return StoredEdition(
            edition = CourseEdition(academicYear = year, partitions = partitions),
            ownPartitionCodes = own.map { it.code }.filter { it.isNotEmpty() }.distinct(),
            fetchedAtMs = System.currentTimeMillis(),
        )
    }

    /** The partition Esse3 puts the student in, per academic year; it names one only for unsplit courses. */
    private class OwnPartition(val academicYear: Int, val activityLogId: Long?, val code: String)

    /**
     * The partitions Esse3 puts the student in, by transcript row (`adsceId`): one listing for
     * the whole transcript, where asking row by row takes a request per course and year.
     */
    private suspend fun ownPartitions(esse3: Esse3Api, career: Career, force: Boolean = false): Map<Long, List<OwnPartition>> {
        if (career.enrollmentTraitId <= 0L) return emptyMap()
        return ownPartitionLists.get(career.id, force) {
            readAllPages(ESSE3_PAGE_SIZE) { start ->
                esse3Call(esse3) {
                    esse3.transcript.getRecordBookPartitions(career.enrollmentTraitId, start = start, limit = ESSE3_PAGE_SIZE)
                }
            }.mapNotNull { partition ->
                val key = partition.partitionKey ?: return@mapNotNull null
                partition.activityChoiceId to OwnPartition(
                    academicYear = key.academicYearOfferId ?: return@mapNotNull null,
                    activityLogId = key.activityLogId,
                    code = key.domicilePartialCode,
                )
            }.groupBy({ it.first }, { it.second })
        }
    }

    /**
     * The logistic partitions of [course] offered in [academicYear]: those of the units Esse3
     * lists for the course, plus those of [ownUnitIds], the units the student's own partitions
     * point at. A shared course is listed only under the course that owns it, so its units are
     * reached this way, and their dates and programme come from the owner's listing.
     */
    private suspend fun partitions(
        esse3: Esse3Api,
        career: Career,
        course: PlanCourse,
        academicYear: Int,
        ownUnitIds: Set<Long>,
        bulk: BulkLogistics,
    ): List<CoursePartition> = coroutineScope {
        val listed = logisticsRows(esse3, course.activityCode, BulkLogistics.programmeOf(career, course), academicYear, bulk)
            .associateBy { it.activityLogId }
        (listed.keys + ownUnitIds).sorted().map { unitId ->
            async {
                val partitions = unitPartitions(esse3, unitId)
                val row = listed[unitId] ?: partitions.firstNotNullOfOrNull { it.master }?.let { master ->
                    logisticsRows(esse3, master.activityCode, master.programmeCode, academicYear, bulk)
                        .firstOrNull { it.activityLogId == unitId }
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

    /**
     * The logistics rows of a course for a year: from its programme's whole listing when [bulk]
     * reads that, or when it is in memory already. A course the listing has rows for is taken as
     * complete. One it has none for is taught by another programme or has no lessons, and is
     * asked by its own code, as are courses of programmes not read whole.
     */
    private suspend fun logisticsRows(
        esse3: Esse3Api,
        activityCode: String,
        programme: String?,
        academicYear: Int,
        bulk: BulkLogistics,
    ): List<LogisticsRow> {
        if (programme != null) {
            val listing = if (bulk.covers(programme, academicYear)) programmeRows(esse3, programme, academicYear)
            else programmeLogistics.peek(programme to academicYear)
            listing?.get(activityCode)?.takeIf { it.isNotEmpty() }?.let { return it }
        }
        return logistics.get(activityCode to academicYear) {
            esse3Call(esse3) {
                esse3.logistics.getLogistics(
                    academicYearOfferId = academicYear,
                    activityCode = activityCode,
                    limit = ESSE3_PAGE_SIZE,
                )
            }.mapNotNull { it.toLogisticsRow() }
        }
    }

    /** Every logistics row of [programme] for [academicYear], by course. */
    private suspend fun programmeRows(esse3: Esse3Api, programme: String, academicYear: Int): Map<String, List<LogisticsRow>> =
        programmeLogistics.get(programme to academicYear) {
            readAllPages(ESSE3_PAGE_SIZE) { start ->
                esse3Call(esse3) {
                    esse3.logistics.getLogistics(
                        academicYearOfferId = academicYear,
                        courseOfStudyCode = programme,
                        start = start,
                        limit = ESSE3_PAGE_SIZE,
                    )
                }
            }.mapNotNull { it.toLogisticsRow() }
                .filter { it.activityCode != null }
                .groupBy { it.activityCode!! }
        }

    /** Every logistics row of [programme] for [academicYear], by course: the courses it teaches that year. */
    internal suspend fun programmeListing(esse3: Esse3Api, programme: String, academicYear: Int): Map<String, List<LogisticsRow>> =
        programmeRows(esse3, programme, academicYear)

    /**
     * A career standing for a programme with no student behind it, for a folder of the programme's
     * courses: no transcript or plan of its own, the programme's timetable as its own. Editions read
     * for it are kept under an id of its own, negative so it never meets a real career's.
     */
    fun programmeCareer(programmeCode: String, programId: Long): Career = Career(
        id = CareerId(-1L - (programmeCode.hashCode().toLong() and 0x7fffffffL)),
        enrollmentTraitId = 0L,
        programId = programId,
        easyStaffProgramCode = programmeCode,
        academicYearEnrollmentId = 0L,
        studentNumber = "",
        description = programmeCode,
        academicYear = 0,
        status = CareerStatus.ACTIVE,
    )

    /**
     * The year of course of each of [courses] that [programme]'s EasyStaff timetable lists for
     * [academicYear], by the course's own codes: a subject code naming one of its partitions, or
     * equal to its own code or a unit's. Courses the timetable does not list are left out; it drops
     * the subjects whose teaching period has ended.
     */
    suspend fun courseYears(academicYear: Int, programme: String, courses: List<SelectableCourse>): Map<String, Int> {
        val years = studyPrograms.get(academicYear) { easyStaffApi.core.getStudyPrograms(academicYear.toString()) }
            .firstOrNull { it.code == programme }?.years.orEmpty()
        val listed = years.mapNotNull { year ->
            year.code.substringAfterLast('|').toIntOrNull()?.let { number -> number to year.subjects.map { it.code } }
        }
        return courses.mapNotNull { course ->
            val keys = LessonKeys(course.activityCode, course.shownEdition(academicYear)?.partitions.orEmpty())
            listed.firstOrNull { (_, codes) -> codes.any { keys.matches(it, it) } }?.let { course.activityCode to it.first }
        }.toMap()
    }

    private suspend fun unitPartitions(esse3: Esse3Api, activityLogId: Long): List<CoursePartition> =
        units.get(activityLogId) {
            esse3Call(esse3) { esse3.logistics.getTeachingUnitLogWithDetails(activityLogId = activityLogId) }
                .mapNotNull { it.toPartition(activityLogId) }
        }

    /**
     * Starts the reads that need only the career, without waiting for them: the logistics of its
     * programme for the years the student has been enrolled, the student's own partitions, and
     * this year's subject list of the programme.
     * They run while the plan and the transcript load, and the editions find them in memory.
     * Nothing is asked when the device already holds editions of the career that are still fresh.
     */
    private fun prefetch(esse3: Esse3Api, career: Career, currentYear: Int, force: Boolean, allYears: Boolean = true) {
        scope.launch {
            val now = System.currentTimeMillis()
            val known = !force && runCatching { store.editions(career.id) }.getOrDefault(emptyMap())
                .values.any { now - it.fetchedAtMs <= EDITION_TTL_MS }
            if (known) return@launch
            supervisorScope {
                career.easyStaffProgramCode?.takeIf { it.isNotBlank() }?.let { programme ->
                    if (allYears) {
                        speculativeYears(career, currentYear).forEach { year ->
                            launch { runCatching { programmeRows(esse3, programme, year) } }
                        }
                    }
                    // The timetable most split courses will be checked against, slow enough to start now.
                    launch { runCatching { subjectCodes(currentYear, programme) } }
                }
                launch { runCatching { ownPartitions(esse3, career, force) } }
            }
        }
    }

    /**
     * The lesson cells of [programme] in the week starting on [monday], asked within
     * [academicYear]. Cells without a subject code are events such as open days, not lessons.
     * Empty when EasyStaff has no timetable of the programme for that year. The programme's year
     * labels come from the catalog of study programmes; its list of subjects is not used as an
     * index, since it drops the subjects whose teaching period has ended.
     */
    suspend fun weekCells(
        academicYear: Int,
        programme: String,
        monday: LocalDate,
        force: Boolean = false,
    ): List<EasyStaffScheduleCell> =
        weeks.get(Triple(academicYear, programme, monday), force) {
            val years = programmeYears(academicYear, programme)
            if (years.isEmpty()) emptyList()
            else weekCalls.withPermit {
                easyStaffApi.schedule.getScheduleByProgram(
                    academicYear = academicYear.toString(),
                    program = programme,
                    years = years,
                    week = monday,
                    span = EasyStaffScheduleSpan.Week,
                )
            }.filter { !it.subjectCode.isNullOrEmpty() }
        }

    /**
     * The subject codes [programme]'s timetable lists for the whole [academicYear], from its
     * recurring weekly slots: enough to tell which partitions have lessons, at about a tenth of
     * the grid's size. A slot has no `CodiceGenerale`.
     */
    suspend fun subjectCodes(academicYear: Int, programme: String): Set<String> =
        subjectLists.get(academicYear to programme) {
            val years = programmeYears(academicYear, programme)
            if (years.isEmpty()) emptySet()
            // The slots are those of the whole year, whichever week is asked.
            else easyStaffApi.schedule.getScheduleSlotsByProgram(
                academicYear = academicYear.toString(),
                program = programme,
                years = years,
                week = LocalDate.of(academicYear, 10, 1),
            ).mapNotNullTo(LinkedHashSet()) { slot -> slot.subjectCode?.takeIf { it.isNotEmpty() } }
        }

    /**
     * The year labels of [programme], which the timetable request must list in full; none when
     * EasyStaff has no timetable of it for [academicYear]. They come with the catalog of every
     * programme, a large download, so the ones asked for are kept on the device for a day. "No
     * timetable" is trusted for less, since one may be published in the meantime.
     */
    private suspend fun programmeYears(academicYear: Int, programme: String): List<String> {
        yearLabels.peek(academicYear)?.let { return it[programme].orEmpty() }
        val kept = runCatching {
            store.programmeYears(academicYear, programme, NO_TIMETABLE_TTL_MS)
                ?: store.programmeYears(academicYear, programme, YEAR_LABELS_TTL_MS)?.takeIf { it.isNotEmpty() }
        }.getOrNull()
        if (kept != null) return kept
        val labels = yearLabels.get(academicYear) {
            easyStaffApi.core.getStudyPrograms(academicYear.toString())
                .associate { program -> program.code to program.years.map { it.code } }
        }[programme].orEmpty()
        runCatching { store.putProgrammeYears(academicYear, programme, labels) }
        return labels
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
     * The plan of [career] alone, with no edition: what lets the Courses step know its years
     * immediately while each year loads on demand. Starts only non-competing prefetches
     * (EasyStaff subject codes and the student's own partitions) so the active year gets full
     * Esse3 concurrency.
     */
    suspend fun outline(esse3: Esse3Api, career: Career, today: LocalDate, force: Boolean = false): CourseCatalog {
        if (catalogs.peek(career.id) == null || force) {
            prefetch(esse3, career, academicYearOf(today), force, allYears = false)
        }
        return CourseCatalog(
            careerId = career.id,
            currentAcademicYear = academicYearOf(today),
            today = today,
            courses = planCourses(esse3, career, force).map { SelectableCourse(it) },
            outline = true,
        )
    }

    /**
     * Loads editions for only the courses in [courseYear] of [catalog], returning [catalog] with
     * those courses populated and other years untouched. Uses the cached full catalog immediately
     * when one is already in memory and [force] is false.
     */
    suspend fun loadYear(
        esse3: Esse3Api,
        career: Career,
        catalog: CourseCatalog,
        courseYear: Int,
        force: Boolean = false,
    ): CourseCatalog {
        if (!force) {
            catalogs.peek(career.id)?.let { cached ->
                val byCode = cached.courses.associateBy { it.activityCode }
                val target = catalog.courses.filter { it.course.courseYear == courseYear }
                if (target.all { it.activityCode in byCode }) {
                    return catalog.copy(
                        courses = catalog.courses.map { course ->
                            if (course.course.courseYear == courseYear) byCode[course.activityCode] ?: course else course
                        },
                    )
                }
            }
        }
        val target = catalog.courses.filter { it.course.courseYear == courseYear }
        if (target.isEmpty()) return catalog
        val loaded = selectable(esse3, career, target.map { it.course }, catalog.currentAcademicYear, force)
            .associateBy { it.activityCode }
        return catalog.copy(
            courses = catalog.courses.map { loaded[it.activityCode] ?: it },
        )
    }

    /**
     * Loads editions for only [courses] of [career], reusing cached editions on disk/in memory.
     * Used by E-Learning lookup so checking one year's picked courses never waits on the rest.
     */
    suspend fun selectableSubset(
        esse3: Esse3Api,
        career: Career,
        courses: List<PlanCourse>,
        currentYear: Int,
        force: Boolean = false,
    ): List<SelectableCourse> = selectable(esse3, career, courses, currentYear, force)

    /**
     * The courses of [career] with the editions the Courses step works on: the year each was
     * offered in and the current one. Read from Esse3 alone; [withPublishedLessons] then says
     * which partitions of an edition have lessons.
     */
    suspend fun catalog(esse3: Esse3Api, career: Career, today: LocalDate, force: Boolean = false): CourseCatalog =
        catalogs.get(career.id, force) {
            val currentYear = academicYearOf(today)
            prefetch(esse3, career, currentYear, force)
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
        return courses.map { course ->
            val own = setOf(course.offerYear, currentYear).mapNotNull { year ->
                editions[CourseEditionKey(course.activityCode, year)]?.let { year to it }
            }.toMap()
            SelectableCourse(
                course = course,
                editions = own.mapValues { it.value.edition },
                ownPartitionCodes = own.mapValues { it.value.ownPartitionCodes },
            )
        }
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
            val rows = esse3Call(esse3) {
                esse3.logistics.getLogistics(
                    academicYearOfferId = academicYear,
                    activityDescription = pattern,
                    limit = ESSE3_PAGE_SIZE,
                    order = "+adDes",
                )
            }
            CourseSearchResult(
                courses = CourseSearch.ranked(rows.mapNotNull { it.toLogisticsRow() }.toOfferedCourses(academicYear), text),
                truncated = rows.size >= ESSE3_PAGE_SIZE,
            )
        }
    }

    /**
     * [catalog] with, on the edition shown of each of [activityCodes] that may be split, which
     * partitions have lessons on EasyStaff. Other courses are marked too when the timetables they
     * need are in memory already. A timetable that cannot be read leaves its courses unmarked,
     * and the step then offers every partition.
     *
     * A lesson counts when its subject code names a partition. The subject list has no
     * `CodiceGenerale`, so a course whose lessons match only by that counts as having none
     * published, and all its partitions stay on offer.
     */
    suspend fun withPublishedLessons(career: Career, catalog: CourseCatalog, activityCodes: Set<String>): CourseCatalog =
        coroutineScope {
            val currentYear = catalog.currentAcademicYear
            val split = catalog.courses.mapNotNull { course ->
                course.shownEdition(currentYear)?.takeIf { it.published == null && it.mayBeSplit }?.let { course to it }
            }
            fun timetablesOf(course: SelectableCourse, edition: CourseEdition) =
                programmesOf(career, course.course, edition.partitions).map { edition.academicYear to it }

            val read = split.filter { (course, _) -> course.activityCode in activityCodes }
                .flatMap { (course, edition) -> timetablesOf(course, edition) }
                .distinct()
                .associateWith { (year, programme) ->
                    async {
                        try {
                            subjectCodes(year, programme)
                        } catch (e: CancellationException) {
                            throw e
                        } catch (e: Exception) {
                            Log.w(TAG, "Timetable of $programme for $year could not be read", e)
                            null
                        }
                    }
                }.mapValues { it.value.await() }
            val published = split.mapNotNull { (course, edition) ->
                val timetables = timetablesOf(course, edition).map { read[it] ?: subjectLists.peek(it) }
                if (timetables.any { it == null }) return@mapNotNull null
                course.activityCode to publishedLessons(
                    activityCode = course.activityCode,
                    partitions = edition.partitions,
                    cells = timetables.asSequence().flatMap { it.orEmpty() }.map { it to null },
                )
            }.toMap()
            catalog.copy(
                courses = catalog.courses.map { course ->
                    val shown = course.shownEdition(currentYear)
                    val marks = published[course.activityCode]
                    if (shown == null || marks == null) course
                    else course.copy(editions = course.editions + (shown.academicYear to shown.copy(published = marks)))
                },
            )
        }

    /**
     * Runs one Esse3 call in one of the few slots the reads share, once the credential's budget
     * has a turn left. A 429 still met is waited out and the call tried again.
     */
    private suspend fun <T> esse3Call(esse3: Esse3Api, block: suspend () -> T): T = esse3Calls.withPermit {
        val budget = rateLimits.of(esse3)
        var attempt = 0
        var result: Result<T>? = null
        while (result == null) {
            // The slot is held while waiting, so a throttled burst slows down as a whole.
            budget.awaitTurn()
            try {
                result = Result.success(block())
            } catch (e: ApiException) {
                if (e.statusCode != HTTP_TOO_MANY_REQUESTS || attempt >= MAX_RETRIES) throw e
                if (!budget.exhausted()) delay((RETRY_DELAY_MS shl attempt).coerceAtMost(MAX_RETRY_DELAY_MS))
                attempt++
            } finally {
                budget.finished()
            }
        }
        result.getOrThrow()
    }

    private companion object {
        const val TAG = "CourseCatalog"

        /** Esse3 calls in flight at once, whatever they are for. */
        const val ESSE3_CONCURRENCY = 5
        const val HTTP_TOO_MANY_REQUESTS = 429
        const val MAX_RETRIES = 6
        const val RETRY_DELAY_MS = 2_000L
        const val MAX_RETRY_DELAY_MS = 20_000L

        /** The most Esse3 gives in one page; it refuses a larger limit. */
        const val ESSE3_PAGE_SIZE = 100

        const val PLAN_TTL_MS = 30L * 60_000L
        const val PLAN_REUSE_MS = 60_000L
        const val CATALOG_TTL_MS = 10L * 60_000L
        const val LOGISTICS_TTL_MS = 6L * 60L * 60_000L

        /** EasyStaff timetable weeks in flight at once: a month is five or six per programme. */
        const val WEEK_CONCURRENCY = 6

        /**
         * A week serves the months it touches and the rewrite after a change of selection: it is
         * read again when the student refreshes, otherwise kept for a while.
         */
        const val WEEK_TTL_MS = 30L * 60_000L

        /** Which subjects a timetable lists changes when a semester is published, not by the hour. */
        const val SUBJECT_LIST_TTL_MS = 6L * 60L * 60_000L
        const val YEAR_LABELS_TTL_MS = 24L * 60L * 60_000L
        const val NO_TIMETABLE_TTL_MS = 6L * 60L * 60_000L

        /** Partitions of an edition change rarely once published. */
        const val EDITION_TTL_MS = 24L * 60L * 60_000L
    }
}
