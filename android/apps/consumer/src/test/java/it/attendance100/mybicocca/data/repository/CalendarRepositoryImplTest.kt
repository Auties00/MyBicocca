package it.attendance100.mybicocca.data.repository

import android.content.Context
import app.cash.turbine.test
import com.google.common.truth.Truth.assertThat
import io.mockk.coEvery
import io.mockk.coVerify
import io.mockk.every
import io.mockk.mockk
import io.mockk.slot
import it.attendance100.mybicocca.core.state.Loadable
import it.attendance100.mybicocca.core.time.StalePolicy
import it.attendance100.mybicocca.data.auth.SessionManager
import it.attendance100.mybicocca.data.courseselection.CourseLessonSource
import it.attendance100.mybicocca.data.esse3public.PublicExamListing
import it.attendance100.mybicocca.data.esse3public.PublicExamRow
import it.attendance100.mybicocca.data.esse3public.PublicExamSource
import it.attendance100.mybicocca.data.local.calendar.CalendarDao
import it.attendance100.mybicocca.data.local.calendar.CalendarEventDiscriminator
import it.attendance100.mybicocca.data.local.calendar.CalendarEventEntity
import it.attendance100.mybicocca.data.local.calendar.CalendarSyncStateDao
import it.attendance100.mybicocca.data.local.settings.NotificationSettingsStore
import it.attendance100.mybicocca.data.notification.AppNotifier
import it.attendance100.mybicocca.data.notification.LectureReminderScheduler
import it.attendance100.mybicocca.data.local.elearning.deadline.DeadlineDao
import it.attendance100.mybicocca.data.local.elearning.deadline.DeadlineEntity
import it.attendance100.mybicocca.domain.model.account.AcademicIdentity
import it.attendance100.mybicocca.domain.model.account.Account
import it.attendance100.mybicocca.domain.model.account.AccountId
import it.attendance100.mybicocca.domain.model.account.LearningIdentity
import it.attendance100.mybicocca.data.auth.ElearningSessionRenewalException
import it.attendance100.mybicocca.data.remote.elearning.exception.MoodleException
import it.attendance100.mybicocca.domain.model.calendar.CalendarElearningException
import it.attendance100.mybicocca.domain.model.calendar.CalendarScope
import it.attendance100.mybicocca.domain.model.calendar.EventSource
import it.attendance100.mybicocca.domain.model.calendar.ExternalCalendar
import it.attendance100.mybicocca.domain.model.calendar.ExternalCalendarCourse
import it.attendance100.mybicocca.domain.model.calendar.ExternalCalendarDefinition
import it.attendance100.mybicocca.domain.model.calendar.ExternalCalendarInclude
import it.attendance100.mybicocca.domain.model.calendar.ExternalCalendarKind
import it.attendance100.mybicocca.domain.model.career.Career
import it.attendance100.mybicocca.domain.model.career.CareerId
import it.attendance100.mybicocca.domain.model.career.CareerStatus
import it.attendance100.mybicocca.domain.model.courseselection.CourseSelection
import it.attendance100.mybicocca.domain.model.courseselection.SelectedCourse
import it.attendance100.mybicocca.domain.model.elearning.course.CourseId
import it.attendance100.mybicocca.domain.model.elearning.course.EnrolledCourse
import it.attendance100.mybicocca.domain.repository.AppointmentRepository
import it.attendance100.mybicocca.domain.repository.CourseSelectionRepository
import it.attendance100.mybicocca.domain.repository.ElearningCourseRepository
import it.attendance100.mybicocca.domain.repository.ExamRepository
import it.attendance100.mybicocca.domain.repository.ExternalCalendarRepository
import it.attendance100.mybicocca.domain.repository.LibraryRepository
import it.attendance100.mybicocca.domain.repository.ProgrammeOfferRepository
import it.attendance100.mybicocca.domain.repository.TranscriptRepository
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.flowOf
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import kotlinx.coroutines.test.runTest
import org.junit.Test
import java.io.IOException
import java.time.Instant
import java.time.LocalDate
import java.time.YearMonth
import java.time.ZoneId
import it.attendance100.mybicocca.domain.repository.MensaRepository

/**
 * [CalendarRepositoryImpl] over mocked stores: events of every folder merged and sorted,
 * deadlines given to the career that has their course, each folder refreshed with the sources it
 * shows, a folder's exam dates kept by course code, and failures sorted into required and
 * best-effort.
 */
@OptIn(ExperimentalCoroutinesApi::class)
class CalendarRepositoryImplTest {

    private val careerId = CareerId(7L)
    private val accountId = AccountId("acc-1")
    private val month = YearMonth.of(2026, 6)

    private val career = Career(
        id = careerId,
        enrollmentTraitId = 100L,
        programId = 200L,
        easyStaffProgramCode = "E3101Q",
        academicYearEnrollmentId = 2025L,
        studentNumber = "123456",
        description = "Informatica",
        academicYear = 2024,
        status = CareerStatus.ACTIVE,
    )

    private val account = Account(
        id = accountId,
        username = "mario.rossi@campus.unimib.it",
        displayName = "Mario Rossi",
        academic = AcademicIdentity("user-1", 999L, null, listOf(career)),
        learning = LearningIdentity(1, "mario.rossi@campus.unimib.it", "it", false, 0L, 0L),
        createdAt = Instant.EPOCH,
        lastUsedAt = Instant.EPOCH,
        lastSyncedAt = Instant.EPOCH,
    )

    private val externalCalendar = ExternalCalendar(
        accountId = accountId,
        id = "f1",
        kind = ExternalCalendarKind.PROGRAMME,
        definition = ExternalCalendarDefinition(
            name = "Fisica",
            academicYear = 2026,
            programmeCode = "E3001Q",
            include = ExternalCalendarInclude(lessons = true, exams = true),
            courses = listOf(ExternalCalendarCourse("E3001Q012", "Fisica I", 2026, 1)),
        ),
        programId = 10500L,
        departmentCode = "2951",
        programmeName = "Fisica",
        sortOrder = 0,
        createdAt = Instant.EPOCH,
        updatedAt = Instant.EPOCH,
    )

    private val sessionManager = mockk<SessionManager>(relaxed = true)
    private val lessonSource = mockk<CourseLessonSource>(relaxed = true)
    private val dao = mockk<CalendarDao>(relaxed = true)
    private val context = mockk<Context>(relaxed = true)
    private val notifier = mockk<AppNotifier>(relaxed = true)
    private val notificationSettings = mockk<NotificationSettingsStore>(relaxed = true)
    private val lectureReminderScheduler = mockk<LectureReminderScheduler>(relaxed = true)
    private val syncStateDao = mockk<CalendarSyncStateDao>(relaxed = true)
    private val deadlineDao = mockk<DeadlineDao>(relaxed = true)
    private val transcriptRepository = mockk<TranscriptRepository>(relaxed = true)
    private val examRepository = mockk<ExamRepository>(relaxed = true)
    private val elearningCourseRepository = mockk<ElearningCourseRepository>(relaxed = true)
    private val appointmentRepository = mockk<AppointmentRepository>(relaxed = true)
    private val libraryRepository = mockk<LibraryRepository>(relaxed = true)
    private val mensaRepository = mockk<MensaRepository>(relaxed = true)
    private val externalCalendarRepository = mockk<ExternalCalendarRepository>(relaxed = true)
    private val courseSelectionRepository = mockk<CourseSelectionRepository>(relaxed = true)
    private val programmes = mockk<ProgrammeOfferRepository>(relaxed = true)
    private val publicExams = mockk<PublicExamSource>(relaxed = true)
    private val invalidator = CalendarSyncInvalidator()
    private val stalePolicy = StalePolicy(defaultTtlMs = 60_000L)

    private fun newRepository(scope: CoroutineScope): CalendarRepositoryImpl {
        every { sessionManager.activeAccount } returns MutableStateFlow(account)
        every { notificationSettings.reminderDays(any()) } returns flowOf(setOf(7, 1, 0))
        every { notificationSettings.reminderOffsetsMinutes(any()) } returns flowOf(emptySet())
        coEvery { notificationSettings.claimReminder(any()) } returns true
        coEvery { syncStateDao.getState(any(), any(), any()) } returns null
        every { dao.observeInRange(any(), any(), any()) } returns flowOf(emptyList())
        every { deadlineDao.observeForAccount(any()) } returns flowOf(emptyList())
        every { appointmentRepository.observeReservations() } returns flowOf(emptyList())
        every { libraryRepository.observeReservations() } returns flowOf(emptyList())
        every { mensaRepository.observeTakeawayReservations() } returns flowOf(emptyList())
        every { externalCalendarRepository.observeCalendars(any()) } returns flowOf(listOf(externalCalendar))
        every { elearningCourseRepository.observeEnrolledCourses(any()) } returns flowOf(Loadable.Loaded(emptyList()))
        every { courseSelectionRepository.observeSelection(any(), any()) } returns flowOf(null)
        every { courseSelectionRepository.observeEditions(any()) } returns flowOf(emptyMap())
        coEvery { lessonSource.lessons(any(), any(), any(), any()) } returns emptyList()
        coEvery { lessonSource.externalLessons(any(), any(), any()) } returns emptyList()
        every { transcriptRepository.observeRows(any()) } returns flowOf(Loadable.Loaded(emptyList()))
        coEvery { examRepository.getBookings(any()) } returns emptyList()
        return CalendarRepositoryImpl(
            context = context,
            sessionManager = sessionManager,
            lessonSource = lessonSource,
            dao = dao,
            notifier = notifier,
            notificationSettings = notificationSettings,
            lectureReminderScheduler = lectureReminderScheduler,
            syncStateDao = syncStateDao,
            deadlineDao = deadlineDao,
            transcriptRepository = transcriptRepository,
            examRepository = examRepository,
            elearningCourseRepository = elearningCourseRepository,
            appointmentRepository = appointmentRepository,
            libraryRepository = libraryRepository,
            mensaRepository = mensaRepository,
            externalCalendarRepository = externalCalendarRepository,
            courseSelectionRepository = courseSelectionRepository,
            programmes = programmes,
            publicExams = publicExams,
            invalidator = invalidator,
            stalePolicy = stalePolicy,
            applicationScope = scope,
        )
    }

    private fun row(id: String, scope: String, date: String, start: String) = CalendarEventEntity(
        id = id,
        accountId = accountId.value,
        scope = scope,
        source = EventSource.LESSON.code,
        discriminator = CalendarEventDiscriminator.LESSON,
        date = date,
        startTime = start,
        endTime = "18:00",
        title = "Algoritmi",
        shortLabel = null,
        room = null,
        building = null,
        mapsUrl = null,
        status = "CONFIRMED",
        notes = null,
        activityCode = null,
        subjectCode = null,
        teachersCsv = null,
        cfu = null,
        examTypeLabel = null,
        bookingPosition = null,
        bookedAt = null,
        cancellableUntil = null,
    )

    private fun deadline(eventId: Int, courseId: Int) = DeadlineEntity(
        accountId = accountId.value,
        eventId = eventId,
        courseId = courseId,
        kind = DeadlineEntity.Kind.ASSIGNMENT,
        instanceId = eventId,
        title = "Consegna",
        dueAtMs = LocalDate.of(2026, 6, 12).atTime(12, 0).atZone(ZoneId.systemDefault()).toInstant().toEpochMilli(),
    )

    private fun course(id: Int, idNumber: String) = mockk<EnrolledCourse> {
        every { this@mockk.id } returns CourseId(id)
        every { this@mockk.idNumber } returns idNumber
        every { shortName } returns idNumber
    }

    @Test
    fun `every folder's rows come merged and sorted, unreadable ones dropped`() = runTest {
        val repository = newRepository(CoroutineScope(SupervisorJob() + UnconfinedTestDispatcher(testScheduler)))
        every { dao.observeInRange(any(), any(), any()) } returns flowOf(
            listOf(
                row("lesson_b", "career:7", "2026-06-20", "09:00"),
                row("lesson_a", "folder:f1", "2026-06-10", "14:00"),
                row("lesson_bad", "career:7", "not-a-date", "09:00"),
                row("lesson_gone", "nowhere", "2026-06-11", "09:00"),
            ),
        )

        repository.observeMonth(accountId, month).test {
            val events = (awaitItem() as Loadable.Loaded).value
            assertThat(events.map { it.id.value }).containsExactly("lesson_a", "lesson_b").inOrder()
            assertThat(events.first().scope).isEqualTo(CalendarScope.External("f1"))
            cancelAndIgnoreRemainingEvents()
        }
    }

    @Test
    fun `a deadline goes to the career with its course, else to the account`() = runTest {
        val repository = newRepository(CoroutineScope(SupervisorJob() + UnconfinedTestDispatcher(testScheduler)))
        every { deadlineDao.observeForAccount(any()) } returns flowOf(listOf(deadline(1, courseId = 10), deadline(2, courseId = 11)))
        every { elearningCourseRepository.observeEnrolledCourses(any()) } returns
            flowOf(Loadable.Loaded(listOf(course(10, "2526-2-E3101Q109"), course(11, "2526-1-ZZZ"))))
        every { courseSelectionRepository.observeSelection(accountId, careerId) } returns
            flowOf(CourseSelection(listOf(SelectedCourse("E3101Q109"))))

        repository.observeMonth(accountId, month).test {
            val events = (awaitItem() as Loadable.Loaded).value
            assertThat(events.associate { it.id.value to it.scope }).containsExactly(
                "deadline_1", CalendarScope.Career(careerId),
                "deadline_2", CalendarScope.Account,
            )
            cancelAndIgnoreRemainingEvents()
        }
        repository.observeHasOtherDeadlines(accountId).test {
            assertThat(awaitItem()).isTrue()
            cancelAndIgnoreRemainingEvents()
        }
    }

    @Test
    fun `refreshMonth reads only the sources of the folders asked for`() = runTest {
        val repository = newRepository(CoroutineScope(SupervisorJob() + UnconfinedTestDispatcher(testScheduler)))

        repository.refreshMonth(accountId, month, listOf(CalendarScope.Career(careerId)))

        coVerify { lessonSource.lessons(accountId, career, month, any()) }
        coVerify { examRepository.getBookings(careerId) }
        coVerify(exactly = 0) { lessonSource.externalLessons(any(), any(), any()) }
        coVerify(exactly = 0) { appointmentRepository.refreshReservations() }
    }

    @Test
    fun `an external calendar's exam dates are its courses' calls on the public page, whatever programme ids they carry`() = runTest {
        val repository = newRepository(CoroutineScope(SupervisorJob() + UnconfinedTestDispatcher(testScheduler)))
        coEvery { publicExams.departmentId("2951", any()) } returns 10034L
        coEvery { publicExams.listing(10034L, 10500L, any()) } returns PublicExamListing(
            programmes = emptyList(),
            exams = listOf(call("E3001Q012", cdsId = 10865, appId = 8), call("E3001Q099", cdsId = 10500, appId = 9)),
        )
        val rows = slot<List<CalendarEventEntity>>()
        coEvery { dao.replaceSourceAll("folder:f1", "exam", capture(rows)) } returns Unit

        repository.refreshMonth(accountId, month, listOf(externalCalendar.scope))

        assertThat(rows.captured.map { it.id }).containsExactly("pubexam_10865_50172_8_1")
        assertThat(rows.captured.single().title).isEqualTo("Fisica I")
        coVerify { lessonSource.externalLessons(externalCalendar, month, any()) }
    }

    @Test
    fun `a failing required source fails the refresh, a failing appointment one does not`() = runTest {
        val repository = newRepository(CoroutineScope(SupervisorJob() + UnconfinedTestDispatcher(testScheduler)))
        coEvery { appointmentRepository.refreshReservations() } throws IOException("down")

        repository.refreshMonth(accountId, month, listOf(CalendarScope.Account))

        coEvery { examRepository.getBookings(any()) } throws IOException("offline")
        val failure = runCatching { repository.refreshMonth(accountId, month, listOf(CalendarScope.Career(careerId))) }
        assertThat(failure.exceptionOrNull()).isInstanceOf(IOException::class.java)
    }

    @Test
    fun `e-learning failing alone is reported apart, after the rest synced`() = runTest {
        val repository = newRepository(CoroutineScope(SupervisorJob() + UnconfinedTestDispatcher(testScheduler)))
        val refused = IOException("refused")
        coEvery { elearningCourseRepository.refreshEnrolledCourses(any(), any()) } throws refused

        val failure = runCatching { repository.refreshMonth(accountId, month, listOf(CalendarScope.Career(careerId))) }.exceptionOrNull()

        assertThat(failure).isInstanceOf(CalendarElearningException::class.java)
        assertThat((failure as CalendarElearningException).signInNeeded).isFalse()
        assertThat(failure.cause).hasMessageThat().isEqualTo("refused")
        coVerify { lessonSource.lessons(accountId, career, month, any()) }
        coVerify { examRepository.getBookings(careerId) }
    }

    @Test
    fun `an ended e-learning login is told from other refusals`() = runTest {
        val repository = newRepository(CoroutineScope(SupervisorJob() + UnconfinedTestDispatcher(testScheduler)))
        mapOf(
            MoodleException(200, MoodleException.INVALID_TOKEN, "Invalid token") to true,
            ElearningSessionRenewalException.InvalidToken("No Moodle token in use") to true,
            MoodleException(200, MoodleException.ACCESS_EXCEPTION, "Access control exception") to false,
        ).forEach { (cause, ended) ->
            coEvery { elearningCourseRepository.refreshEnrolledCourses(any(), any()) } throws cause

            val failure = runCatching { repository.refreshMonth(accountId, month, listOf(CalendarScope.Career(careerId))) }.exceptionOrNull()

            assertThat((failure as CalendarElearningException).signInNeeded).isEqualTo(ended)
        }
    }

    @Test
    fun `a calendar source failing with e-learning is still a calendar failure`() = runTest {
        val repository = newRepository(CoroutineScope(SupervisorJob() + UnconfinedTestDispatcher(testScheduler)))
        coEvery { elearningCourseRepository.refreshEnrolledCourses(any(), any()) } throws IllegalStateException("refused")
        coEvery { examRepository.getBookings(any()) } throws IOException("offline")

        val failure = runCatching { repository.refreshMonth(accountId, month, listOf(CalendarScope.Career(careerId))) }.exceptionOrNull()

        assertThat(failure).isInstanceOf(IOException::class.java)
    }

    @Test
    fun `an invalidation drops the stamps of the folder's source`() = runTest {
        newRepository(CoroutineScope(SupervisorJob() + UnconfinedTestDispatcher(testScheduler)))

        invalidator.invalidate(careerId, EventSource.APPOINTMENT)

        coVerify { syncStateDao.deleteStatesForSource("career:7", "appointment") }
    }

    private fun call(code: String, cdsId: Long, appId: Long) = PublicExamRow(
        code = code,
        name = "FISICA I",
        enrolFrom = LocalDate.of(2026, 12, 20),
        enrolTo = LocalDate.of(2027, 1, 16),
        date = LocalDate.of(2027, 1, 19),
        time = java.time.LocalTime.of(9, 0),
        type = "Scritto",
        teachers = listOf("ROSSI ANNA"),
        enrolled = 0,
        adId = 50172,
        cdsId = cdsId,
        appId = appId,
        appLogId = 1,
    )
}
