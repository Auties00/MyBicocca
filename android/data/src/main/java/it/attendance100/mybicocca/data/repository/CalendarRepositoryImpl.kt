package it.attendance100.mybicocca.data.repository

import android.content.Context
import dagger.hilt.android.qualifiers.ApplicationContext
import it.attendance100.mybicocca.core.notification.NotificationChannelId
import it.attendance100.mybicocca.core.state.Loadable
import it.attendance100.mybicocca.core.state.valueOrNull
import it.attendance100.mybicocca.core.time.AppClock
import it.attendance100.mybicocca.core.time.StalePolicy
import it.attendance100.mybicocca.data.auth.ElearningSessionRenewalException
import it.attendance100.mybicocca.data.auth.SessionManager
import it.attendance100.mybicocca.data.remote.elearning.exception.MoodleException
import it.attendance100.mybicocca.data.courseselection.CourseLessonSource
import it.attendance100.mybicocca.data.esse3public.PublicExamSource
import it.attendance100.mybicocca.data.local.calendar.CalendarDao
import it.attendance100.mybicocca.data.local.calendar.CalendarSyncStateDao
import it.attendance100.mybicocca.data.local.calendar.CalendarSyncStateEntity
import it.attendance100.mybicocca.data.local.elearning.deadline.DeadlineDao
import it.attendance100.mybicocca.data.local.settings.NotificationSettingsStore
import it.attendance100.mybicocca.data.mapper.calendar.toCalendarEvent
import it.attendance100.mybicocca.data.mapper.calendar.toDomain
import it.attendance100.mybicocca.data.mapper.calendar.toEntity
import it.attendance100.mybicocca.data.mapper.calendar.upcomingEvents
import it.attendance100.mybicocca.data.notification.AcademicPaymentNotifications
import it.attendance100.mybicocca.data.notification.AppNotifier
import it.attendance100.mybicocca.data.notification.DeadlineReminderScheduler
import it.attendance100.mybicocca.data.notification.LectureReminderScheduler
import it.attendance100.mybicocca.data.notification.isReminderWindowOpen
import it.attendance100.mybicocca.data.notification.reminderOffsetToken
import it.attendance100.mybicocca.di.ApplicationScope
import it.attendance100.mybicocca.domain.model.account.AccountId
import it.attendance100.mybicocca.domain.model.calendar.CalendarElearningException
import it.attendance100.mybicocca.domain.model.calendar.CalendarEvent
import it.attendance100.mybicocca.domain.model.calendar.CalendarScope
import it.attendance100.mybicocca.domain.model.calendar.DeadlineOwners
import it.attendance100.mybicocca.domain.model.calendar.EventSource
import it.attendance100.mybicocca.domain.model.calendar.ExternalCalendar
import it.attendance100.mybicocca.domain.model.calendar.isAllDay
import it.attendance100.mybicocca.domain.model.career.Career
import it.attendance100.mybicocca.domain.model.career.CareerId
import it.attendance100.mybicocca.domain.repository.AppointmentRepository
import it.attendance100.mybicocca.domain.repository.CalendarRepository
import it.attendance100.mybicocca.domain.repository.CourseSelectionRepository
import it.attendance100.mybicocca.domain.repository.ElearningCourseRepository
import it.attendance100.mybicocca.domain.repository.ExamRepository
import it.attendance100.mybicocca.domain.repository.ExternalCalendarRepository
import it.attendance100.mybicocca.domain.repository.LibraryNotLoggedInException
import it.attendance100.mybicocca.domain.repository.LibraryRepository
import it.attendance100.mybicocca.domain.repository.ProgrammeOfferRepository
import it.attendance100.mybicocca.domain.repository.TranscriptRepository
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.Deferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.firstOrNull
import kotlinx.coroutines.flow.flatMapLatest
import kotlinx.coroutines.flow.flowOf
import kotlinx.coroutines.flow.flowOn
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.launch
import java.io.IOException
import java.time.LocalDate
import java.time.YearMonth
import java.time.ZoneId
import java.util.concurrent.ConcurrentHashMap
import javax.inject.Inject
import javax.inject.Singleton
import it.attendance100.mybicocca.domain.repository.MensaNotLoggedInException
import it.attendance100.mybicocca.domain.repository.MensaRepository

/**
 * The calendar over every calendar group of an account. Lessons, bookings and public exam dates
 * are cached in calendar_events per scope: a career's lessons from its course selection and its
 * bookings from Esse3, an external calendar's lessons from its courses and its exam dates from
 * Esse3's public page. Deadlines, appointments, library seats and canteen orders are merged in at observe time
 * from the stores their features keep; a deadline goes to the career that has its course, by
 * identifier, else to the account. Each source refreshes through its own deduplicated job, so a
 * slow one never delays the others.
 *
 * Cross-feature invalidation rides the [CalendarSyncInvalidator] bus: a booking, a change of
 * followed courses or a saved external calendar re-syncs the affected source right away.
 */
@OptIn(ExperimentalCoroutinesApi::class)
@Singleton
class CalendarRepositoryImpl @Inject constructor(
    @ApplicationContext private val context: Context,
    private val sessionManager: SessionManager,
    private val lessonSource: CourseLessonSource,
    private val dao: CalendarDao,
    private val notifier: AppNotifier,
    private val notificationSettings: NotificationSettingsStore,
    private val lectureReminderScheduler: LectureReminderScheduler,
    private val syncStateDao: CalendarSyncStateDao,
    private val deadlineDao: DeadlineDao,
    private val transcriptRepository: TranscriptRepository,
    private val examRepository: ExamRepository,
    private val elearningCourseRepository: ElearningCourseRepository,
    private val appointmentRepository: AppointmentRepository,
    private val libraryRepository: LibraryRepository,
    private val mensaRepository: MensaRepository,
    private val externalCalendarRepository: ExternalCalendarRepository,
    private val courseSelectionRepository: CourseSelectionRepository,
    private val programmes: ProgrammeOfferRepository,
    private val publicExams: PublicExamSource,
    private val invalidator: CalendarSyncInvalidator,
    private val stalePolicy: StalePolicy,
    @ApplicationScope private val applicationScope: CoroutineScope,
) : CalendarRepository {

    private val deadlineReminderScheduler = DeadlineReminderScheduler(context)

    private val inFlight = ConcurrentHashMap<SourceKey, Deferred<Unit>>()

    init {
        applicationScope.launch {
            invalidator.invalidations.collect { invalidation ->
                runCatching { onInvalidated(invalidation.scope, invalidation.source) }
            }
        }
    }

    private suspend fun onInvalidated(scope: CalendarScope, source: EventSource) {
        val accountId = sessionManager.activeAccount.value?.id ?: return
        if (source == EventSource.LESSON) {
            resyncLessons(accountId, scope)
            return
        }
        syncStateDao.deleteStatesForSource(scope.key, source.code)
        if (source != EventSource.EXAM) return
        when (scope) {
            is CalendarScope.Career -> activeCareer(accountId, scope.careerId)?.let { refreshSource(examSourceJob(accountId, it.id, force = true)) }
            is CalendarScope.External -> externalCalendar(accountId, scope)?.let { refreshSource(externalCalendarExamJob(accountId, it, force = true)) }
            CalendarScope.Account -> Unit
        }
    }

    override fun observeMonth(accountId: AccountId, yearMonth: YearMonth): Flow<Loadable<List<CalendarEvent>>> =
        observeRange(accountId, yearMonth.atDay(1), yearMonth.atEndOfMonth())
            .map<List<CalendarEvent>, Loadable<List<CalendarEvent>>> { Loadable.Loaded(it) }

    override fun observeDay(accountId: AccountId, date: LocalDate): Flow<Loadable<List<CalendarEvent>>> =
        observeRange(accountId, date, date)
            .map<List<CalendarEvent>, Loadable<List<CalendarEvent>>> { Loadable.Loaded(it) }

    override fun observeUpcoming(accountId: AccountId, from: LocalDate, limit: Int): Flow<Loadable<List<CalendarEvent>>> =
        observeRange(accountId, from, from.plusYears(1))
            .map<List<CalendarEvent>, Loadable<List<CalendarEvent>>> { Loadable.Loaded(upcomingEvents(it, limit)) }

    override fun observeHasOtherDeadlines(accountId: AccountId): Flow<Boolean> =
        combine(deadlineDao.observeForAccount(accountId.value), observeDeadlineOwners(accountId)) { rows, owners ->
            rows.any { CalendarScope.Account in owners.scopesOf(it.courseId) }
        }.distinctUntilChanged()

    /**
     * Lessons are the layer every month is guaranteed to sync (even to an empty list), so a
     * lesson stamp of any folder doubles as "this month completed a first load".
     */
    override fun observeMonthHydrated(accountId: AccountId, yearMonth: YearMonth): Flow<Boolean> =
        syncStateDao.observeAnyState(accountId.value, EventSource.LESSON.code, yearMonth.toString()).distinctUntilChanged()

    override suspend fun isMonthFresh(accountId: AccountId, yearMonth: YearMonth, scopes: Collection<CalendarScope>): Boolean =
        scopes.all { scope ->
            when (scope) {
                is CalendarScope.Career ->
                    !isStale(scope, EventSource.LESSON, yearMonth.toString()) && !isStale(scope, EventSource.EXAM, GLOBAL_SCOPE)
                is CalendarScope.External -> {
                    val include = externalCalendar(accountId, scope)?.definition?.include
                    (include?.lessons != true || !isStale(scope, EventSource.LESSON, yearMonth.toString())) &&
                        (include?.exams != true || !isStale(scope, EventSource.EXAM, GLOBAL_SCOPE))
                }
                CalendarScope.Account -> true
            }
        }

    /**
     * Fans out one job per calendar group and source and awaits them all before reporting: lessons,
     * bookings, exam dates and deadlines propagate their first failure once every job has settled,
     * while appointment and library jobs are best-effort and never fail the refresh. A failure of
     * e-learning alone is reported apart, as a [CalendarElearningException].
     */
    override suspend fun refreshMonth(accountId: AccountId, yearMonth: YearMonth, scopes: Collection<CalendarScope>, force: Boolean) {
        val account = sessionManager.activeAccount.value?.takeIf { it.id == accountId } ?: return
        val externalCalendars = externalCalendarRepository.observeCalendars(accountId).first().associateBy { it.scope }
        coroutineScope {
            val required = mutableListOf<Deferred<Unit>>()
            val auxiliary = mutableListOf<Deferred<Result<Unit>>>()
            scopes.distinct().forEach { scope ->
                when (scope) {
                    is CalendarScope.Career -> {
                        val career = account.academic.careers.firstOrNull { it.id == scope.careerId } ?: return@forEach
                        required += async { refreshSource(lessonSourceJob(accountId, career, yearMonth, force)) }
                        required += async { refreshSource(examSourceJob(accountId, career.id, force)) }
                    }
                    is CalendarScope.External -> {
                        val calendar = externalCalendars[scope] ?: return@forEach
                        if (calendar.definition.include.lessons) {
                            required += async { refreshSource(externalCalendarLessonJob(accountId, calendar, yearMonth, force)) }
                        }
                        if (calendar.definition.include.exams) {
                            required += async { refreshSource(externalCalendarExamJob(accountId, calendar, force)) }
                        }
                    }
                    CalendarScope.Account -> {
                        auxiliary += async { runCatching { refreshSource(appointmentSourceJob(accountId, force)) } }
                        auxiliary += async { runCatching { refreshSource(librarySourceJob(accountId, force)) } }
                        auxiliary += async { runCatching { refreshSource(mensaSourceJob(accountId, force)) } }
                    }
                }
            }
            val elearning = if (scopes.any { it !is CalendarScope.External }) {
                async { runCatching { elearningCourseRepository.refreshEnrolledCourses(accountId, force) } }
            } else {
                null
            }
            val outcomes = required.map { runCatching { it.await() } }
            auxiliary.awaitAll()
            val elearningFailure = elearning?.await()?.exceptionOrNull()
            outcomes.firstOrNull { it.isFailure }?.exceptionOrNull()?.let { throw it }
            if (elearningFailure is CancellationException) throw elearningFailure
            if (elearningFailure != null) {
                throw CalendarElearningException(elearningFailure.isEndedElearningLogin(), elearningFailure)
            }
        }
    }

    override suspend fun prefetchAdjacent(accountId: AccountId, yearMonth: YearMonth, scopes: Collection<CalendarScope>) {
        listOf(yearMonth.minusMonths(1), yearMonth.plusMonths(1)).forEach { neighbor ->
            applicationScope.launch {
                runCatching { refreshMonth(accountId, neighbor, scopes, force = false) }
            }
        }
    }

    override suspend fun previewLessons(calendar: ExternalCalendar, from: LocalDate, to: LocalDate): List<CalendarEvent.Lesson> =
        generateSequence(YearMonth.from(from)) { it.plusMonths(1) }
            .takeWhile { it <= YearMonth.from(to) }
            .toList()
            .flatMap { month -> lessonSource.externalLessons(calendar, month) }
            .filter { it.date in from..to }

    /**
     * The merge point of the sources: cached rows of every folder combined with the live
     * deadline, appointment, library and canteen flows, sorted by day with all-day entries first, then by
     * time. Rows that fail to rehydrate are dropped silently. Hidden sources are kept: hiding only
     * filters the view.
     */
    private fun observeRange(accountId: AccountId, start: LocalDate, end: LocalDate): Flow<List<CalendarEvent>> =
        combine(
            dao.observeInRange(accountId.value, start.toString(), end.toString())
                .map { rows -> rows.mapNotNull { entity -> runCatching { entity.toDomain() }.getOrNull() } },
            observeDeadlineEvents(accountId, start, end),
            appointmentRepository.observeReservations().map { reservations ->
                reservations.map { it.toCalendarEvent(CalendarScope.Account) }.filter { it.date in start..end }
            },
            libraryRepository.observeReservations().map { reservations ->
                reservations.mapNotNull { it.toCalendarEvent(CalendarScope.Account) }.filter { it.date in start..end }
            },
            mensaRepository.observeTakeawayReservations().map { reservations ->
                reservations.mapNotNull { it.toCalendarEvent(CalendarScope.Account) }.filter { it.date in start..end }
            },
        ) { stored, deadlines, appointments, library, mensa ->
            (stored + deadlines + appointments + library + mensa)
                .sortedWith(compareBy({ it.date }, { !it.isAllDay }, { it.start }, { it.end }))
        }.flowOn(Dispatchers.Default)

    /** Deadlines are kept per account; each goes to the careers that have its course, else to the account. */
    private fun observeDeadlineEvents(accountId: AccountId, start: LocalDate, end: LocalDate): Flow<List<CalendarEvent>> =
        combine(deadlineDao.observeForAccount(accountId.value), observeDeadlineOwners(accountId)) { rows, owners ->
            val zone = ZoneId.systemDefault()
            rows.flatMap { row -> owners.scopesOf(row.courseId).mapNotNull { row.toCalendarEvent(it, zone) } }
                .filter { it.date in start..end }
        }

    /**
     * What tells a deadline's career: each Moodle course's id number, and each career's course
     * codes, from its transcript, its saved selection and the courses hosting the ones it follows.
     */
    private fun observeDeadlineOwners(accountId: AccountId): Flow<DeadlineOwners> =
        sessionManager.activeAccount
            .map { account -> account?.takeIf { it.id == accountId }?.academic?.careers.orEmpty().map { it.id } }
            .distinctUntilChanged()
            .flatMapLatest { careers ->
                val courses = elearningCourseRepository.observeEnrolledCourses(accountId).map { loadable ->
                    loadable.valueOrNull().orEmpty().associate { it.id.value to (it.idNumber?.takeIf(String::isNotBlank) ?: it.shortName) }
                }
                val codes = if (careers.isEmpty()) {
                    flowOf(emptyMap())
                } else {
                    combine(careers.map { careerCodes(accountId, it) }) { pairs -> pairs.toMap() }
                }
                combine(courses, codes) { byCourse, byCareer -> DeadlineOwners(byCourse, byCareer) }
            }
            .distinctUntilChanged()

    private fun careerCodes(accountId: AccountId, careerId: CareerId): Flow<Pair<CareerId, Set<String>>> =
        combine(
            transcriptRepository.observeRows(careerId),
            courseSelectionRepository.observeSelection(accountId, careerId),
            courseSelectionRepository.observeEditions(careerId),
        ) { rows, selection, editions ->
            val own = rows.valueOrNull().orEmpty().mapNotNull { it.activityCode } + selection?.activityCodes.orEmpty()
            val hosts = editions.values.flatMap { edition -> edition.partitions.mapNotNull { it.master?.activityCode } }
            careerId to (own + hosts).toSet()
        }

    /**
     * One deduplicated job per (folder, source, period): concurrent month refreshes share the
     * same whole-source sync instead of racing it.
     */
    private fun refreshSourceJob(key: SourceKey, block: suspend () -> Unit): Deferred<Unit> =
        inFlight.computeIfAbsent(key) {
            applicationScope.async(start = CoroutineStart.LAZY) { block() }
                .also { d -> d.invokeOnCompletion { inFlight.remove(key, d) } }
        }

    private suspend fun refreshSource(job: Deferred<Unit>) = job.await()

    private fun lessonSourceJob(accountId: AccountId, career: Career, yearMonth: YearMonth, force: Boolean): Deferred<Unit> {
        val scope = CalendarScope.Career(career.id)
        return refreshSourceJob(SourceKey(scope, EventSource.LESSON, yearMonth.toString())) {
            if (force || isStale(scope, EventSource.LESSON, yearMonth.toString())) {
                val hadBaseline = syncStateDao.getState(scope.key, EventSource.LESSON.code, yearMonth.toString()) != null
                val previous = lessonsIn(scope, yearMonth)
                val events = lessonSource.lessons(accountId, career, yearMonth, refetch = force)
                replaceMonth(accountId, scope, EventSource.LESSON, yearMonth, events)
                remindLessons(previous, events.filterIsInstance<CalendarEvent.Lesson>(), notifyChanges = hadBaseline)
            }
        }
    }

    private fun externalCalendarLessonJob(accountId: AccountId, calendar: ExternalCalendar, yearMonth: YearMonth, force: Boolean): Deferred<Unit> =
        refreshSourceJob(SourceKey(calendar.scope, EventSource.LESSON, yearMonth.toString())) {
            if (force || isStale(calendar.scope, EventSource.LESSON, yearMonth.toString())) {
                val events = lessonSource.externalLessons(calendar, yearMonth, refetch = force)
                replaceMonth(accountId, calendar.scope, EventSource.LESSON, yearMonth, events)
            }
        }

    /**
     * Rewrites the lessons of every month already synced, after the courses of a career or an
     * external calendar changed. The timetables still in memory are reused, so this is mostly local
     * work. A month that cannot be rewritten loses its stamp and syncs again when next shown.
     */
    private suspend fun resyncLessons(accountId: AccountId, scope: CalendarScope) {
        val months = syncStateDao.getScopesForSource(scope.key, EventSource.LESSON.code)
            .mapNotNull { runCatching { YearMonth.parse(it) }.getOrNull() }
        val read: (suspend (YearMonth) -> List<CalendarEvent>)? = when (scope) {
            is CalendarScope.Career -> activeCareer(accountId, scope.careerId)?.let { career ->
                { month -> lessonSource.lessons(accountId, career, month) }
            }
            is CalendarScope.External -> externalCalendar(accountId, scope)?.let { calendar ->
                { month -> lessonSource.externalLessons(calendar, month) }
            }
            CalendarScope.Account -> return
        }
        if (read == null) {
            syncStateDao.deleteStatesForSource(scope.key, EventSource.LESSON.code)
            return
        }
        months.forEach { month ->
            try {
                val previous = if (scope is CalendarScope.Career) lessonsIn(scope, month) else emptyList()
                val events = read(month)
                replaceMonth(accountId, scope, EventSource.LESSON, month, events)
                if (scope is CalendarScope.Career) remindLessons(previous, events.filterIsInstance<CalendarEvent.Lesson>(), notifyChanges = false)
            } catch (e: CancellationException) {
                throw e
            } catch (_: Exception) {
                syncStateDao.deleteState(scope.key, EventSource.LESSON.code, month.toString())
            }
        }
    }

    private fun examSourceJob(accountId: AccountId, careerId: CareerId, force: Boolean): Deferred<Unit> {
        val scope = CalendarScope.Career(careerId)
        return refreshSourceJob(SourceKey(scope, EventSource.EXAM, GLOBAL_SCOPE)) {
            if (force || isStale(scope, EventSource.EXAM, GLOBAL_SCOPE)) refreshExams(accountId, careerId)
        }
    }

    private fun externalCalendarExamJob(accountId: AccountId, calendar: ExternalCalendar, force: Boolean): Deferred<Unit> =
        refreshSourceJob(SourceKey(calendar.scope, EventSource.EXAM, GLOBAL_SCOPE)) {
            if (force || isStale(calendar.scope, EventSource.EXAM, GLOBAL_SCOPE)) refreshExternalCalendarExams(accountId, calendar)
        }

    private fun appointmentSourceJob(accountId: AccountId, force: Boolean): Deferred<Unit> =
        refreshSourceJob(SourceKey(CalendarScope.Account, EventSource.APPOINTMENT, GLOBAL_SCOPE)) {
            if (force || isStale(CalendarScope.Account, EventSource.APPOINTMENT, GLOBAL_SCOPE)) {
                appointmentRepository.refreshReservations()
                stampSync(accountId, CalendarScope.Account, EventSource.APPOINTMENT, GLOBAL_SCOPE)
            }
        }

    /**
     * Having no linked library account is a normal state, not a failure: the refresh is
     * skipped, the local store stays empty and the calendar simply shows no library events.
     */
    private fun librarySourceJob(accountId: AccountId, force: Boolean): Deferred<Unit> =
        refreshSourceJob(SourceKey(CalendarScope.Account, EventSource.LIBRARY, GLOBAL_SCOPE)) {
            if (force || isStale(CalendarScope.Account, EventSource.LIBRARY, GLOBAL_SCOPE)) {
                try {
                    libraryRepository.refreshReservations()
                    stampSync(accountId, CalendarScope.Account, EventSource.LIBRARY, GLOBAL_SCOPE)
                } catch (_: LibraryNotLoggedInException) {
                }
            }
        }

    /** Like the library: with no canteen account linked there is nothing to read, and nothing fails. */
    private fun mensaSourceJob(accountId: AccountId, force: Boolean): Deferred<Unit> =
        refreshSourceJob(SourceKey(CalendarScope.Account, EventSource.MENSA, GLOBAL_SCOPE)) {
            if (force || isStale(CalendarScope.Account, EventSource.MENSA, GLOBAL_SCOPE)) {
                try {
                    mensaRepository.getTakeawayReservations()
                    stampSync(accountId, CalendarScope.Account, EventSource.MENSA, GLOBAL_SCOPE)
                } catch (_: MensaNotLoggedInException) {
                }
            }
        }

    /**
     * Syncs a career's bookings from Esse3, which returns its whole booking history in one
     * response, so everything is replaced, not a month slice. A booked exam gets its activity code
     * from the transcript row it was booked on.
     */
    private suspend fun refreshExams(accountId: AccountId, careerId: CareerId) {
        val scope = CalendarScope.Career(careerId)
        val hadBaseline = syncStateDao.getState(scope.key, EventSource.EXAM.code, GLOBAL_SCOPE) != null
        val bookings = examRepository.getBookings(careerId)
        val activityCodes = transcriptActivityCodes(careerId)
        val events = bookings
            .mapNotNull { it.toCalendarEvent(scope, activityCodes) }
            .distinctBy { it.id }
        remindExams(careerId, events, hadBaseline)
        dao.replaceSourceAll(scope.key, EventSource.EXAM.code, events.mapNotNull { it.toEntity(accountId) })
        stampSync(accountId, scope, EventSource.EXAM, GLOBAL_SCOPE)
    }

    private suspend fun lessonsIn(scope: CalendarScope.Career, yearMonth: YearMonth): List<CalendarEvent.Lesson> =
        dao.getSourceInRange(scope.key, EventSource.LESSON.code, yearMonth.atDay(1).toString(), yearMonth.atEndOfMonth().toString())
            .mapNotNull { runCatching { it.toDomain() as? CalendarEvent.Lesson }.getOrNull() }

    /** Re-arms the lecture reminders for a month, and tells the student about timetable changes since the last sync. */
    private fun remindLessons(previous: List<CalendarEvent.Lesson>, current: List<CalendarEvent.Lesson>, notifyChanges: Boolean) {
        lectureReminderScheduler.cancel(previous)
        if (notificationSettings.areLectureRemindersEnabled()) lectureReminderScheduler.schedule(current)
        if (!notifyChanges) return
        val currentById = current.associateBy { it.id }
        val previousById = previous.associateBy { it.id }
        val changed = current.filter { event ->
            previousById[event.id]?.let { old ->
                old.date != event.date || old.start != event.start || old.end != event.end || old.title != event.title ||
                    old.location != event.location || old.status != event.status
            } ?: true
        } + previous.filter { it.id !in currentById }
        changed.forEach { notifier.post(AcademicPaymentNotifications.timetableChange(context, it)) }
    }

    /** Schedules the reminders of a career's booked exams, and posts the ones already due on later syncs. */
    private suspend fun remindExams(careerId: CareerId, events: List<CalendarEvent>, hadBaseline: Boolean) {
        val reminderOffsets = notificationSettings.reminderOffsetsMinutes(NotificationChannelId.EXAM_CALENDAR).firstOrNull().orEmpty()
        events.filterIsInstance<CalendarEvent.Exam>()
            .filterNot { notificationSettings.shouldIgnoreExamCourse(it.activityCode) }
            .forEach { event ->
                deadlineReminderScheduler.scheduleChecks(
                    NotificationChannelId.EXAM_CALENDAR,
                    "${careerId.value}:${event.id.value}",
                    event.date,
                    reminderOffsets,
                )
                if (hadBaseline) reminderOffsets.forEach { offset ->
                    if (isReminderWindowOpen(event.date, offset, AppClock.clock.instant()) &&
                        notificationSettings.claimReminder("exam-calendar:${event.id.value}:${reminderOffsetToken(offset)}")
                    ) {
                        notifier.post(AcademicPaymentNotifications.bookedExamReminder(context, event, offset))
                    }
                }
            }
    }

    /**
     * Syncs an external calendar's exam dates from the public exam page of each programme its
     * courses are offered under, keeping the calls of the calendar's courses by code: a call may
     * sit under another programme's ids. A programme whose ids the calendar does not know yet is
     * looked up in the public offer, and the calendar keeps what was found.
     */
    private suspend fun refreshExternalCalendarExams(accountId: AccountId, calendar: ExternalCalendar) {
        val definition = calendar.definition
        val today = LocalDate.now(AppClock.clock)
        var current = calendar
        if (calendar.programId == null || calendar.departmentCode == null) {
            val offered = programmes.programme(definition.academicYear, definition.programmeCode)
                ?: throw IOException("The programme ${definition.programmeCode} is not in the offer")
            current = calendar.copy(
                programId = offered.id,
                departmentCode = offered.departmentCode,
                programmeName = calendar.programmeName ?: offered.name,
            )
            externalCalendarRepository.saveCalendar(current, resync = false)
        }
        val names = definition.courses.associate { it.activityCode to it.name }
        val byProgramme = definition.courses.groupBy { it.programmeCode ?: definition.programmeCode }
        val rows = coroutineScope {
            byProgramme.keys.map { code ->
                async {
                    val (programId, department) = if (code == definition.programmeCode) {
                        current.programId to current.departmentCode
                    } else {
                        programmes.programme(definition.academicYear, code)?.let { it.id to it.departmentCode } ?: (null to null)
                    }
                    if (programId == null || department == null) return@async emptyList()
                    val facultyId = publicExams.departmentId(department, today) ?: return@async emptyList()
                    publicExams.listing(facultyId, programId, today).exams
                }
            }.awaitAll().flatten()
        }
        val events = rows.filter { it.code in names }
            .map { it.toCalendarEvent(calendar.scope, names[it.code]) }
            .distinctBy { it.id }
        dao.replaceSourceAll(calendar.scope.key, EventSource.EXAM.code, events.mapNotNull { it.toEntity(accountId) })
        stampSync(accountId, calendar.scope, EventSource.EXAM, GLOBAL_SCOPE)
    }

    /**
     * The activity code of each transcript row, by row id (`adsceId`): a booking names the row it
     * was made on, which is what lets an exam event link to its e-learning course. Best-effort:
     * an empty map just means no "open course" action.
     */
    private suspend fun transcriptActivityCodes(careerId: CareerId): Map<Long, String> =
        runCatching {
            transcriptRepository.observeRows(careerId).first().valueOrNull().orEmpty()
                .mapNotNull { row -> row.activityCode?.let { row.id to it } }
                .toMap()
        }.getOrDefault(emptyMap())

    /** Replaces a month of one source of a folder, then stamps it; an empty month still counts as synced. */
    private suspend fun replaceMonth(
        accountId: AccountId,
        scope: CalendarScope,
        source: EventSource,
        yearMonth: YearMonth,
        events: List<CalendarEvent>,
    ) {
        dao.replaceSource(
            scope = scope.key,
            source = source.code,
            startIso = yearMonth.atDay(1).toString(),
            endIso = yearMonth.atEndOfMonth().toString(),
            rows = events.mapNotNull { it.toEntity(accountId) },
        )
        stampSync(accountId, scope, source, yearMonth.toString())
    }

    private suspend fun stampSync(accountId: AccountId, scope: CalendarScope, source: EventSource, period: String) {
        syncStateDao.upsertState(
            CalendarSyncStateEntity(
                accountId = accountId.value,
                scope = scope.key,
                source = source.code,
                yearMonth = period,
                lastRefreshedAtMs = kotlin.time.Clock.System.now().toEpochMilliseconds(),
            ),
        )
    }

    /** True when the unit has never synced or its stamp is older than the source's TTL. */
    private suspend fun isStale(scope: CalendarScope, source: EventSource, period: String): Boolean {
        val state = syncStateDao.getState(scope.key, source.code, period) ?: return true
        return kotlin.time.Clock.System.now().toEpochMilliseconds() - state.lastRefreshedAtMs > stalePolicy.ttlFor(source.code)
    }

    private fun activeCareer(accountId: AccountId, careerId: CareerId): Career? {
        val account = sessionManager.activeAccount.value?.takeIf { it.id == accountId } ?: return null
        return account.academic.careers.firstOrNull { it.id == careerId }
    }

    private suspend fun externalCalendar(accountId: AccountId, scope: CalendarScope.External): ExternalCalendar? =
        externalCalendarRepository.observeCalendars(accountId).first().firstOrNull { it.scope == scope }

    /** Identity of one deduplicated sync unit; the period is a year-month or the whole-source marker. */
    private data class SourceKey(val scope: CalendarScope, val source: EventSource, val period: String)

    private companion object {
        /** Sync period of sources whose remote returns the whole data set in one call. */
        const val GLOBAL_SCOPE = "*"
    }
}

private fun Throwable.isEndedElearningLogin(): Boolean =
    this is ElearningSessionRenewalException.InvalidToken ||
        (this as? MoodleException)?.errorCode == MoodleException.INVALID_TOKEN
