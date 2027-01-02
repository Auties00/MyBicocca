package it.attendance100.mybicocca.data.repository

import androidx.annotation.StringRes
import it.attendance100.mybicocca.core.resources.R
import it.attendance100.mybicocca.core.state.Loadable
import it.attendance100.mybicocca.core.text.UiText
import it.attendance100.mybicocca.core.time.AppClock
import it.attendance100.mybicocca.data.auth.SessionManager
import it.attendance100.mybicocca.data.courseselection.CourseTeachingSource
import it.attendance100.mybicocca.data.local.settings.DeviceIdentityStore
import it.attendance100.mybicocca.data.location.DeviceLocationProvider
import it.attendance100.mybicocca.data.mapper.attendance.toDomain
import it.attendance100.mybicocca.data.mapper.attendance.toOutcome
import it.attendance100.mybicocca.data.mapper.calendar.normalizeSubjectName
import it.attendance100.mybicocca.data.remote.easystaff.api.EasyStaffApi
import it.attendance100.mybicocca.data.remote.easystaff.dto.EasyStaffAttendanceHistoryRequest
import it.attendance100.mybicocca.data.remote.easystaff.dto.EasyStaffAttendanceRecord
import it.attendance100.mybicocca.data.easystaff.certifyAttendanceRequest
import it.attendance100.mybicocca.data.elearning.ElearningAttendanceMarkResult
import it.attendance100.mybicocca.data.elearning.ElearningAttendanceMarkableSession
import it.attendance100.mybicocca.data.elearning.ElearningAttendanceSubmittableSession
import it.attendance100.mybicocca.data.elearning.ElearningAttendanceViewResponse
import it.attendance100.mybicocca.data.network.isOutage
import it.attendance100.mybicocca.data.network.leavesOutcomeOpen
import it.attendance100.mybicocca.domain.model.attendance.AttendanceModuleRef
import it.attendance100.mybicocca.domain.model.attendance.ClassroomAttendance
import it.attendance100.mybicocca.domain.model.attendance.CourseAttendance
import it.attendance100.mybicocca.domain.model.attendance.OpenAttendanceSession
import it.attendance100.mybicocca.domain.model.attendance.PresenceMarkOutcome
import it.attendance100.mybicocca.domain.model.attendance.PresenceScan
import it.attendance100.mybicocca.domain.model.attendance.SessionAttendance
import it.attendance100.mybicocca.domain.model.career.Career
import it.attendance100.mybicocca.domain.model.career.CareerId
import it.attendance100.mybicocca.domain.model.career.isOpen
import it.attendance100.mybicocca.domain.model.elearning.course.EnrolledCourse
import it.attendance100.mybicocca.domain.model.courseselection.CourseTeaching
import it.attendance100.mybicocca.domain.model.studyplan.Semester
import it.attendance100.mybicocca.domain.model.studyplan.StudyPlan
import it.attendance100.mybicocca.domain.model.studyplan.StudyYear
import it.attendance100.mybicocca.domain.model.transcript.TranscriptRow
import it.attendance100.mybicocca.domain.model.transcript.TranscriptRowState
import it.attendance100.mybicocca.domain.repository.AttendanceRepository
import it.attendance100.mybicocca.domain.repository.ElearningCourseRepository
import it.attendance100.mybicocca.domain.repository.StudyPlanRepository
import it.attendance100.mybicocca.domain.repository.TranscriptRepository
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.flow.first
import kotlinx.serialization.SerializationException
import java.time.Duration
import java.time.Instant
import java.time.LocalDate
import java.util.concurrent.ConcurrentHashMap
import javax.inject.Inject
import javax.inject.Singleton

/**
 * Network-only attendance implementation fanning out to three backends: the Esse3 study plan,
 * transcript and course partitions (which courses are pending, when and by whom they are
 * taught), the EasyStaff EasyBadge attendance endpoints
 * (classroom certifications, plus the no-auth GPS-based certify write), and Moodle
 * mod_attendance (session registers and open sessions read from each module's view.php page,
 * take forms and the self-mark write through the tool_mobile_get_content bridge — the
 * mod_attendance_* web services aren't in the mobile service).
 */
@Singleton
class AttendanceRepositoryImpl @Inject constructor(
    private val sessionManager: SessionManager,
    private val easyStaffApi: EasyStaffApi,
    private val studyPlanRepository: StudyPlanRepository,
    private val teachingSource: CourseTeachingSource,
    private val transcriptRepository: TranscriptRepository,
    private val elearningCourseRepository: ElearningCourseRepository,
    private val deviceIdentityStore: DeviceIdentityStore,
    private val locationProvider: DeviceLocationProvider,
) : AttendanceRepository {

    /**
     * Attendance modules discovered on the last [getPendingCourses] pass of each career, reused to
     * resolve which course a scanned QR's session belongs to (the QR carries only sessid).
     */
    private val modulesByCareer = ConcurrentHashMap<CareerId, List<AttendanceModuleRef>>()

    private val cachedModules: List<AttendanceModuleRef>
        get() = modulesByCareer.values.flatten().distinctBy { it.courseModuleId }

    /** The sessions each module's page offered on its last read, by course module id. */
    private val lastReadSessions = ConcurrentHashMap<Int, ReadSessions>()

    private class ReadSessions(
        val readAt: Instant,
        val sessions: List<ElearningAttendanceSubmittableSession>,
    )

    /**
     * Builds the pending-course list by joining all sources concurrently. The plan is the
     * page's backbone: a failure there surfaces as a sync error, while the enrichment sources
     * (badge, elearning) degrade to "no data" instead. Only the current academic year's course
     * editions carry a live session register, so Moodle editions are filtered by the year
     * prefix of their idnumber.
     */
    override suspend fun getPendingCourses(careerId: CareerId): List<CourseAttendance> = coroutineScope {
        val planDeferred = async { studyPlanRepository.getStudyPlan(careerId) }
        val transcriptDeferred = async { loadTranscriptRows(careerId) }
        val badgeDeferred = async { loadBadgeRecords(careerId) }
        val enrolledDeferred = async { loadEnrolledCourses() }

        val plan = planDeferred.await()
        val transcriptRows = transcriptDeferred.await()

        val today = LocalDate.now(AppClock.clock)
        val academicYear = academicYearOf(today)
        val currentSemester = semesterOf(today)
        val currentYear = currentYearOfStudy(transcriptRows, academicYear, plan)

        val transcriptByCode = transcriptRows
            .mapNotNull { row -> row.activityCode?.let { it to row } }
            .toMap()
        val transcriptByName = transcriptRows.associateBy { normalizeSubjectName(it.activityName) }

        val pending = baseCourses(plan, careerId)
            .distinctBy { it.code ?: it.normalizedName }
            .filter { seed ->
                val row = seed.code?.let(transcriptByCode::get) ?: transcriptByName[seed.normalizedName]
                row?.state != TranscriptRowState.Passed
            }
        val teaching = loadTeaching(careerId, pending.mapNotNullTo(HashSet()) { it.code })
        val seeds = pending
            .map { seed -> seed.code?.let(teaching::get)?.let(seed::taught) ?: seed }
            .filter { isWithinCurrentPosition(it.year, it.semester, currentYear, currentSemester) }

        val badgeRecords = badgeDeferred.await()
        val enrolled = enrolledDeferred.await()
        val academicYearPrefix = "%02d%02d".format(academicYear % 100, (academicYear + 1) % 100)

        val courses = seeds
            .map { seed ->
                async {
                    val edition = loadEditionAttendance(enrolled, seed, academicYearPrefix)
                    CourseAttendance(
                        name = seed.name,
                        code = seed.code,
                        year = seed.year,
                        semester = seed.semester,
                        credits = seed.credits,
                        teacherName = seed.teacherName,
                        classroomAttendance = matchBadgeRecord(badgeRecords, seed),
                        sessionAttendance = edition.sessions,
                        attendanceModules = edition.modules,
                    )
                }
            }
            .awaitAll()
            .sortedWith(compareBy({ it.year.value }, { it.semester.ordinal }, { it.name }))

        modulesByCareer[careerId] = courses.flatMap { it.attendanceModules }.distinctBy { it.courseModuleId }
        courses
    }

    /**
     * One pending-course candidate before attendance enrichment. The plan names the course;
     * its partitions say the semester and the teacher.
     */
    private data class CourseSeed(
        val name: String,
        val code: String?,
        val normalizedName: String,
        val credits: Float,
        val year: StudyYear,
        val semester: Semester,
        val teacherName: String?,
    ) {
        /** A course taught in both semesters counts as of the first; other periods say nothing. */
        fun taught(teaching: CourseTeaching): CourseSeed = copy(
            semester = when (teaching.periodCodes.firstOrNull { it == FIRST_SEMESTER || it == SECOND_SEMESTER }) {
                FIRST_SEMESTER -> Semester.First
                SECOND_SEMESTER -> Semester.Second
                else -> Semester.Unknown
            },
            teacherName = teaching.lecturers.firstOrNull(),
        )
    }

    /**
     * Seeds the candidate list from the Esse3 personal plan; a career with no plan on Esse3 yet
     * lists the courses of its transcript instead.
     */
    private suspend fun baseCourses(plan: StudyPlan?, careerId: CareerId): List<CourseSeed> {
        fun seedOf(name: String, code: String?, credits: Float, year: StudyYear) = CourseSeed(
            name = name,
            code = code,
            normalizedName = normalizeSubjectName(name),
            credits = credits,
            year = year,
            semester = Semester.Unknown,
            teacherName = null,
        )

        val planCourses = plan?.courses.orEmpty()
        if (planCourses.isNotEmpty()) {
            return planCourses.map { seedOf(it.name, it.code, it.credits, it.year) }
        }
        val career = activeCareer(careerId) ?: return emptyList()
        return runCatching { teachingSource.planCourses(career) }.getOrDefault(emptyList()).map {
            seedOf(it.name, it.activityCode, 0f, if (it.courseYear > 0) StudyYear(it.courseYear) else StudyYear.Unknown)
        }
    }

    /** Best-effort: without it the courses show with no semester and no teacher. */
    private suspend fun loadTeaching(careerId: CareerId, activityCodes: Set<String>): Map<String, CourseTeaching> {
        val account = sessionManager.activeAccount.value ?: return emptyMap()
        val career = account.academic.careers.firstOrNull { it.id == careerId } ?: return emptyMap()
        return try {
            teachingSource.teaching(account.id, career, activityCodes)
        } catch (e: CancellationException) {
            throw e
        } catch (_: Exception) {
            emptyMap()
        }
    }

    /**
     * "Up to the current semester": everything from earlier years, plus the current year's
     * courses excluding second-semester ones while the first is ongoing. Unknowns lean towards
     * inclusion — hiding a real course is worse than showing one a semester early.
     */
    private fun isWithinCurrentPosition(
        year: StudyYear,
        semester: Semester,
        currentYear: StudyYear,
        currentSemester: Semester,
    ): Boolean {
        if (currentYear == StudyYear.Unknown || year == StudyYear.Unknown) return true
        if (year < currentYear) return true
        if (year > currentYear) return false
        return currentSemester == Semester.Second || semester != Semester.Second
    }

    /** Tolerates a failed refresh: Room may still hold rows from a previous sync. */
    private suspend fun loadTranscriptRows(careerId: CareerId): List<TranscriptRow> {
        runCatching { transcriptRepository.refresh(careerId) }
        return (transcriptRepository.observeRows(careerId).first() as? Loadable.Loaded)?.value.orEmpty()
    }

    private suspend fun loadBadgeRecords(careerId: CareerId): List<EasyStaffAttendanceRecord> {
        val studentNumber = activeCareer(careerId)?.studentNumber ?: return emptyList()
        return runCatching {
            easyStaffApi.attendance.getAttendanceHistory(EasyStaffAttendanceHistoryRequest(studentId = studentNumber))[studentNumber]
                .orEmpty()
                .values
                .flatten()
        }.getOrDefault(emptyList())
    }

    private suspend fun loadEnrolledCourses(): List<EnrolledCourse> {
        val account = sessionManager.activeAccount.value ?: return emptyList()
        runCatching { elearningCourseRepository.refreshEnrolledCourses(account.id, force = false) }
        return (elearningCourseRepository.observeEnrolledCourses(account.id).first() as? Loadable.Loaded)
            ?.value.orEmpty()
    }

    private fun matchBadgeRecord(
        records: List<EasyStaffAttendanceRecord>,
        seed: CourseSeed,
    ): ClassroomAttendance? = records
        .filter { record ->
            (seed.code != null && record.courseCode.equals(seed.code, ignoreCase = true)) ||
                normalizeSubjectName(record.courseName) == seed.normalizedName
        }
        .maxByOrNull { it.requirementProgressPercentage }
        ?.toDomain()

    private data class EditionAttendance(
        val modules: List<AttendanceModuleRef>,
        val sessions: List<SessionAttendance>,
    )

    /**
     * Resolves the Moodle edition of a seed course and reads its attendance registers. Moodle
     * course idnumbers follow "aa-courseYear-esse3Code" with an optional "-T turno" suffix
     * (e.g. "2526-3-E3101Q123", "2425-2-E3101Q103-T1"); the join matches the year prefix and
     * the Esse3 activity code, preferring the plain edition over per-turno splits.
     */
    private suspend fun loadEditionAttendance(
        enrolled: List<EnrolledCourse>,
        seed: CourseSeed,
        academicYearPrefix: String,
    ): EditionAttendance {
        val code = seed.code ?: return EditionAttendance(emptyList(), emptyList())
        val editions = enrolled.mapNotNull { course ->
            val idNumber = course.idNumber ?: return@mapNotNull null
            val match = COURSE_ID_NUMBER_REGEX.matchEntire(idNumber) ?: return@mapNotNull null
            val (yearPrefix, _, courseCode) = match.destructured
            if (yearPrefix != academicYearPrefix) return@mapNotNull null
            if (!courseCode.substringBefore('-').equals(code, ignoreCase = true)) return@mapNotNull null
            course
        }
        val edition = editions.minByOrNull { it.idNumber?.length ?: Int.MAX_VALUE }
            ?: return EditionAttendance(emptyList(), emptyList())
        return try {
            val (api, token) = sessionManager.elearning()
            val modules = api.attendance.getAttendanceModules(token, edition.id.value)
            val refs = modules.map { AttendanceModuleRef(edition.id.value, it.id, it.name) }
            val sessions = modules.map { module ->
                try {
                    readAttendanceView(module.id)
                        ?.summary
                        ?.toDomain(module.name)
                        ?: SessionAttendance.failed(module.name)
                } catch (e: CancellationException) {
                    throw e
                } catch (_: Throwable) {
                    SessionAttendance.failed(module.name)
                }
            }
            EditionAttendance(refs, sessions)
        } catch (e: CancellationException) {
            throw e
        } catch (_: Throwable) {
            EditionAttendance(emptyList(), emptyList())
        }
    }

    override suspend fun getOpenSessions(
        modules: List<AttendanceModuleRef>,
    ): List<OpenAttendanceSession> = modules.flatMap { module ->
        try {
            describeSessions(module, submittableSessions(module))
                .filter { it.refusal == null }
                .map { it.toDomain(module) }
        } catch (e: CancellationException) {
            throw e
        } catch (_: Throwable) {
            emptyList()
        }
    }

    /**
     * The sessions a module's page offers to submit right now: the ones [getPendingCourses] just
     * read, while they are fresh, or else the page read again. Every page load logs a course
     * event, which a session marking automatically on course access counts as presence (see
     * [it.attendance100.mybicocca.data.remote.elearning.api.ElearningAttendanceApi]), so pages
     * are not read more often than the user asks for.
     */
    private suspend fun submittableSessions(module: AttendanceModuleRef): List<ElearningAttendanceSubmittableSession> {
        lastReadSessions[module.courseModuleId]
            ?.takeIf { Duration.between(it.readAt, Instant.now(AppClock.clock)) < READ_REUSE_WINDOW }
            ?.let { return it.sessions }
        return readAttendanceView(module.courseModuleId)?.submittableSessions.orEmpty()
    }

    private suspend fun describeSessions(
        module: AttendanceModuleRef,
        sessions: List<ElearningAttendanceSubmittableSession>,
    ): List<ElearningAttendanceMarkableSession> {
        if (sessions.isEmpty()) return emptyList()
        val (api, token) = sessionManager.elearning()
        return api.attendance.getMarkableSessions(token, module.courseId, module.courseModuleId, sessions)
    }

    /**
     * Reads an attendance module's page, which (unlike the plugin's mobile view) never records a
     * status itself. Ensures a `MoodleSession` cookie via autologin on first access and renews it
     * once, passing the stale session so concurrent readers share a single autologin call. Null
     * when the page can't be read: Moodle sends the user elsewhere (e.g. a teacher's page or an
     * access restriction), or the session still looks expired after the renewal.
     */
    private suspend fun readAttendanceView(moduleId: Int): ElearningAttendanceViewResponse.Success? {
        val session = sessionManager.elearningWebSession()
        val response = session.api.attendance.getAttendanceSummary(session.wsToken, moduleId)
            .let { response ->
                if (response != ElearningAttendanceViewResponse.RequiresReauth) return@let response
                val renewed = sessionManager.reauthElearning(stale = session)
                renewed.api.attendance.getAttendanceSummary(renewed.wsToken, moduleId)
            }
        return (response as? ElearningAttendanceViewResponse.Success)?.also {
            lastReadSessions[moduleId] = ReadSessions(Instant.now(AppClock.clock), it.submittableSessions)
        }
    }

    override suspend fun markSession(
        session: OpenAttendanceSession,
        statusId: String?,
        password: String?,
    ): PresenceMarkOutcome {
        val (api, token) = runCatching { sessionManager.elearning() }.getOrElse { return PresenceMarkOutcome.Failed() }
        return runCatching {
            api.attendance.markSession(
                wsToken = token,
                courseId = session.module.courseId,
                moduleId = session.module.courseModuleId,
                session = ElearningAttendanceSubmittableSession(session.sessionId, session.time),
                statusId = statusId ?: DEFAULT_STATUS_ID,
                studentPass = password,
            ).toOutcome()
        }.getOrElse { it.toPresenceOutcome(R.string.attendance_msg_unconfirmed) }
    }

    /** Without an answer the presence may be on record, so "failed" would be wrong: [unconfirmed] says so. */
    private fun Throwable.toPresenceOutcome(@StringRes unconfirmed: Int): PresenceMarkOutcome =
        if (leavesOutcomeOpen() && (isOutage() || this is SerializationException)) {
            PresenceMarkOutcome.Failed(message = UiText.StringResource(unconfirmed))
        } else {
            PresenceMarkOutcome.Failed()
        }

    override suspend fun registerPresence(
        scan: PresenceScan,
        careerId: CareerId,
    ): PresenceMarkOutcome = when (scan) {
        is PresenceScan.SessionLink -> registerSessionLink(scan.sessionId, scan.password)
        is PresenceScan.LessonCode -> registerLessonCode(careerId, scan.code)
        is PresenceScan.Unrecognized ->
            PresenceMarkOutcome.Failed(message = UiText.StringResource(R.string.attendance_msg_code_unrecognized))
    }

    /**
     * A scanned attendance session carries only its id, so the marking first resolves which of
     * the student's attendance modules owns it: among the sessions the screen just read, else by
     * reading the modules' pages one at a time until the session's own. A session the take form
     * refuses reports why (wrong network, network already used, closed).
     */
    private suspend fun registerSessionLink(
        sessionId: String,
        password: String?,
    ): PresenceMarkOutcome {
        val modules = resolveModules()
        if (modules.isEmpty()) {
            return PresenceMarkOutcome.NotOpen(message = UiText.StringResource(R.string.attendance_msg_no_register_found))
        }
        val (module, candidate) = findSubmittableSession(modules, sessionId)
            ?: return PresenceMarkOutcome.NotOpen(message = UiText.StringResource(R.string.attendance_msg_session_not_in_courses))
        val described = runCatching { describeSessions(module, listOf(candidate)) }.getOrNull()?.firstOrNull()
            ?: return PresenceMarkOutcome.Failed()
        described.refusal?.let { refusal ->
            val result = if (refusal == REFUSAL_NO_STATUS) {
                ElearningAttendanceMarkResult.Failed(refusal)
            } else {
                ElearningAttendanceMarkResult.NotOpen(refusal)
            }
            return result.toOutcome()
        }
        // The form lists the statuses in the order the teacher set; the first is the one the
        // plugin's own web form puts first. Auto-assign sessions ignore it.
        return markSession(described.toDomain(module), described.statuses.firstOrNull()?.id, password)
    }

    private suspend fun findSubmittableSession(
        modules: List<AttendanceModuleRef>,
        sessionId: String,
    ): Pair<AttendanceModuleRef, ElearningAttendanceSubmittableSession>? {
        val now = Instant.now(AppClock.clock)
        for (module in modules) {
            val read = lastReadSessions[module.courseModuleId]
                ?.takeIf { Duration.between(it.readAt, now) < READ_REUSE_WINDOW }
                ?: continue
            read.sessions.firstOrNull { it.sessionId == sessionId }?.let { return module to it }
        }
        for (module in modules) {
            val read = runCatching { readAttendanceView(module.courseModuleId) }.getOrNull() ?: continue
            read.submittableSessions.firstOrNull { it.sessionId == sessionId }?.let { return module to it }
        }
        return null
    }

    /**
     * Certifies through the no-auth EasyBadge endpoint, identified by matricola plus a stable
     * device token and the last known GPS position (0/0 when unavailable).
     */
    private suspend fun registerLessonCode(
        careerId: CareerId,
        lessonCode: String,
    ): PresenceMarkOutcome {
        val studentNumber = activeCareer(careerId)?.studentNumber
            ?: return PresenceMarkOutcome.Failed(message = UiText.StringResource(R.string.attendance_msg_student_number_unavailable))
        val deviceId = deviceIdentityStore.deviceId()
        val location = locationProvider.lastKnownLatLong()
        return runCatching {
            easyStaffApi.attendance.certifyAttendance(
                certifyAttendanceRequest(
                    studentId = studentNumber,
                    lessonCode = lessonCode,
                    deviceToken = deviceId,
                    latitude = location?.first ?: 0.0,
                    longitude = location?.second ?: 0.0,
                ),
            ).toOutcome()
        }.getOrElse { it.toPresenceOutcome(R.string.attendance_msg_code_unconfirmed) }
    }

    private suspend fun resolveModules(): List<AttendanceModuleRef> {
        cachedModules.takeIf { it.isNotEmpty() }?.let { return it }
        val careers = sessionManager.activeAccount.value?.academic?.careers.orEmpty().filter { it.status.isOpen }
        careers.forEach { career -> runCatching { getPendingCourses(career.id) } }
        return cachedModules
    }

    /**
     * Esse3 stamps each libretto row with the academic year it is frequented in; the highest
     * course year among the current academic year's rows is the current year of study, with
     * the plan's deepest year as fallback.
     */
    private fun currentYearOfStudy(
        rows: List<TranscriptRow>,
        academicYear: Int,
        plan: StudyPlan?,
    ): StudyYear {
        val fromTranscript = rows
            .filter { it.academicYear == academicYear }
            .maxOfOrNull { it.courseYear }
        if (fromTranscript != null && fromTranscript > 0) return StudyYear(fromTranscript)
        val fromPlan = plan?.courses?.maxOfOrNull { it.year.value }
        return fromPlan?.takeIf { it > 0 }?.let(::StudyYear) ?: StudyYear.Unknown
    }

    private fun activeCareer(careerId: CareerId): Career? {
        val account = sessionManager.activeAccount.value ?: return null
        return account.academic.careers.firstOrNull { it.id == careerId }
    }

    private companion object {
        val COURSE_ID_NUMBER_REGEX = Regex("^(\\d{4})-(\\d+)-(.+)$")

        /**
         * mod_attendance overrides this to the highest status server-side for auto-assign
         * sessions, so any non-empty value works as a fallback.
         */
        const val DEFAULT_STATUS_ID = "1"

        /** Take-form refusal meaning the session offers no status, which is not a closed session. */
        const val REFUSAL_NO_STATUS = "attendance_no_status"

        /** How long a module page's sessions are reused instead of reading the page again. */
        val READ_REUSE_WINDOW: Duration = Duration.ofMinutes(2)

        const val FIRST_SEMESTER = "S1"
        const val SECOND_SEMESTER = "S2"

        fun academicYearOf(today: LocalDate): Int =
            if (today.monthValue >= 9) today.year else today.year - 1

        /** Bicocca's first semester runs September to January, the second February to July. */
        fun semesterOf(today: LocalDate): Semester =
            if (today.monthValue in 2..8) Semester.Second else Semester.First
    }
}
