package it.attendance100.mybicocca.data.repository

import it.attendance100.mybicocca.core.time.AppClock
import it.attendance100.mybicocca.data.auth.SessionManager
import it.attendance100.mybicocca.data.courseselection.CourseCatalogSource
import it.attendance100.mybicocca.data.courseselection.CourseElearningSource
import it.attendance100.mybicocca.data.elearning.ElearningApi
import it.attendance100.mybicocca.data.local.settings.CourseSelectionStore
import it.attendance100.mybicocca.data.remote.esse3.api.Esse3Api
import it.attendance100.mybicocca.domain.model.account.AccountId
import it.attendance100.mybicocca.domain.model.account.VerifiedEsse3Session
import it.attendance100.mybicocca.domain.model.calendar.EventSource
import it.attendance100.mybicocca.domain.model.career.Career
import it.attendance100.mybicocca.domain.model.career.CareerId
import it.attendance100.mybicocca.domain.model.courseselection.CourseCatalog
import it.attendance100.mybicocca.domain.model.courseselection.CourseEdition
import it.attendance100.mybicocca.domain.model.courseselection.CourseEditionKey
import it.attendance100.mybicocca.domain.model.courseselection.CourseElearningSpaces
import it.attendance100.mybicocca.domain.model.courseselection.CourseSearchResult
import it.attendance100.mybicocca.domain.model.courseselection.CourseSelection
import it.attendance100.mybicocca.domain.model.courseselection.CourseSession
import it.attendance100.mybicocca.domain.model.courseselection.CourseStatus
import it.attendance100.mybicocca.domain.model.courseselection.ElearningSpace
import it.attendance100.mybicocca.domain.model.courseselection.OfferedCourse
import it.attendance100.mybicocca.domain.model.courseselection.PlanCourse
import it.attendance100.mybicocca.domain.model.courseselection.SelectableCourse
import it.attendance100.mybicocca.domain.model.courseselection.academicYearOf
import it.attendance100.mybicocca.domain.repository.CourseSelectionRepository
import it.attendance100.mybicocca.domain.repository.ElearningCourseRepository
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import java.time.LocalDate
import javax.inject.Inject
import javax.inject.Singleton

/**
 * Live course selection over Esse3 (plan, transcript, logistics), EasyStaff (which partitions
 * have lessons, read apart so it never holds Esse3 back) and Moodle (a course's spaces). An account still being signed in is read through
 * clients of its own, kept until [releaseStagedSession]; the active account goes through the
 * shared session.
 */
@Singleton
class CourseSelectionRepositoryImpl @Inject constructor(
    private val sessionManager: SessionManager,
    private val catalogSource: CourseCatalogSource,
    private val elearningSource: CourseElearningSource,
    private val store: CourseSelectionStore,
    private val elearningCourseRepository: ElearningCourseRepository,
    private val calendarInvalidator: CalendarSyncInvalidator,
) : CourseSelectionRepository {

    private val stagedMutex = Mutex()
    private var stagedEsse3: Pair<VerifiedEsse3Session, Esse3Api>? = null
    private var stagedElearning: ElearningApi? = null

    override suspend fun getCatalog(session: CourseSession, career: Career, force: Boolean): CourseCatalog {
        val esse3 = esse3(session)
        val catalog = catalogSource.catalog(esse3, career, LocalDate.now(AppClock.clock), force)
        // An account still signing in has saved nothing yet.
        val saved = (session as? CourseSession.Active)
            ?.let { sessionManager.activeAccount.value }
            ?.let { store.selection(it.id, career.id) }
        return catalogSource.withAdded(esse3, career, catalog, saved?.courses.orEmpty().mapNotNull { it.added }, force)
    }

    override suspend fun getCatalogOutline(session: CourseSession, career: Career, force: Boolean): CourseCatalog =
        catalogSource.outline(esse3(session), career, LocalDate.now(AppClock.clock), force)

    override suspend fun loadCatalogYear(
        session: CourseSession,
        career: Career,
        catalog: CourseCatalog,
        courseYear: Int,
        force: Boolean,
    ): CourseCatalog = catalogSource.loadYear(esse3(session), career, catalog, courseYear, force)

    override suspend fun loadSplits(
        session: CourseSession,
        career: Career,
        catalog: CourseCatalog,
        activityCodes: Set<String>,
    ): CourseCatalog = catalogSource.withPublishedLessons(career, catalog, activityCodes)

    override suspend fun searchCourses(session: CourseSession, academicYear: Int, query: String): CourseSearchResult =
        catalogSource.search(esse3(session), academicYear, query)

    override suspend fun addCourse(
        session: CourseSession,
        career: Career,
        catalog: CourseCatalog,
        course: OfferedCourse,
    ): CourseCatalog = catalogSource.withAdded(esse3(session), career, catalog, listOf(course.toAdded()))

    override fun observeSelection(accountId: AccountId, careerId: CareerId): Flow<CourseSelection?> =
        store.observeSelection(accountId, careerId)

    override suspend fun saveSelection(accountId: AccountId, careerId: CareerId, selection: CourseSelection) {
        store.saveSelection(accountId, careerId, selection)
        calendarInvalidator.invalidate(careerId, EventSource.LESSON)
    }

    override suspend fun getElearningSpaces(
        session: CourseSession,
        career: Career,
        selection: CourseSelection,
    ): List<CourseElearningSpaces> {
        if (selection.courses.isEmpty()) return emptyList()
        val esse3 = esse3(session)
        val today = LocalDate.now(AppClock.clock)
        val currentYear = academicYearOf(today)
        // Load editions only for the selected courses (already cached from per-year loading),
        // never forcing a full-career catalog fetch.
        val planned = catalogSource.planCourses(esse3, career).associateBy { it.activityCode }
        val planOutline = CourseCatalog(
            careerId = career.id,
            currentAcademicYear = currentYear,
            today = today,
            courses = planned.values.map { SelectableCourse(it) },
            outline = true,
        )
        val targetCourses = selection.courses.mapNotNull { selected ->
            planned[selected.activityCode] ?: selected.added?.let { added ->
                PlanCourse(
                    activityCode = added.activityCode,
                    name = added.name,
                    courseYear = planOutline.courseYearOf(added.offerYear),
                    offerYear = added.offerYear,
                    programmeCode = added.programmeCode,
                    status = CourseStatus.Planned,
                    programmeName = added.programmeName,
                    added = true,
                )
            }
        }
        val byCode = catalogSource.selectableSubset(esse3, career, targetCourses, currentYear)
            .associateBy { it.activityCode }
        val requests = selection.courses.mapNotNull { selected ->
            val course = byCode[selected.activityCode] ?: return@mapNotNull null
            // The edition the calendar shows: this year's when the course is taught this year.
            val edition = course.shownEdition(currentYear)
            CourseElearningSource.Request(
                course = course.course,
                edition = edition,
                academicYear = edition?.academicYear ?: currentYear,
                chosenStream = selected.split.stream,
            )
        }
        val (api, token, userId) = elearning(session)
        return elearningSource.spaces(api.moodle, token, userId, requests)
    }

    override suspend fun subscribe(session: CourseSession, space: ElearningSpace): Boolean {
        val (api, token, _) = elearning(session)
        val enrolled = elearningSource.enrol(api.moodle, token, space)
        if (enrolled && session is CourseSession.Active) {
            sessionManager.activeAccount.value?.let { account ->
                runCatching { elearningCourseRepository.refreshEnrolledCourses(account.id, force = true) }
            }
        }
        return enrolled
    }

    override fun observeEditions(careerId: CareerId): Flow<Map<CourseEditionKey, CourseEdition>> =
        store.observeEditions(careerId).map { editions -> editions.mapValues { it.value.edition } }

    override suspend fun releaseStagedSession() {
        stagedMutex.withLock {
            stagedEsse3?.second?.close()
            stagedEsse3 = null
            stagedElearning?.close()
            stagedElearning = null
        }
    }

    private suspend fun esse3(session: CourseSession): Esse3Api = when (session) {
        CourseSession.Active -> sessionManager.esse3()
        is CourseSession.Staged -> stagedMutex.withLock {
            stagedEsse3?.takeIf { it.first == session.esse3 }?.second
                ?: sessionManager.stagedEsse3(session.esse3).also { api ->
                    stagedEsse3?.second?.close()
                    stagedEsse3 = session.esse3 to api
                }
        }
    }

    private data class Moodle(val api: ElearningApi, val token: String, val userId: Int)

    private suspend fun elearning(session: CourseSession): Moodle = when (session) {
        CourseSession.Active -> {
            val account = sessionManager.activeAccount.value ?: error("No active account.")
            val active = sessionManager.elearning()
            Moodle(active.api, active.wsToken, account.learning.lmsUserId)
        }
        is CourseSession.Staged -> {
            val verified = session.elearning ?: error("E-learning is not signed in yet.")
            val api = stagedMutex.withLock {
                stagedElearning ?: sessionManager.stagedElearning().also { stagedElearning = it }
            }
            Moodle(api, verified.wsToken, verified.learning.lmsUserId)
        }
    }
}
