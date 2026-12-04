package it.attendance100.mybicocca.data.repository

import app.cash.turbine.test
import com.google.common.truth.Truth.assertThat
import io.mockk.coEvery
import io.mockk.coVerify
import io.mockk.every
import io.mockk.mockk
import it.attendance100.mybicocca.core.state.Loadable
import it.attendance100.mybicocca.core.time.StalePolicy
import it.attendance100.mybicocca.data.auth.SessionManager
import it.attendance100.mybicocca.data.courseselection.CourseLessonSource
import it.attendance100.mybicocca.data.local.calendar.CalendarDao
import it.attendance100.mybicocca.data.local.calendar.CalendarEventDiscriminator
import it.attendance100.mybicocca.data.local.calendar.CalendarEventEntity
import it.attendance100.mybicocca.data.local.calendar.CalendarSyncStateDao
import it.attendance100.mybicocca.data.local.elearning.deadline.DeadlineDao
import it.attendance100.mybicocca.data.local.elearning.deadline.DeadlineEntity
import it.attendance100.mybicocca.domain.model.account.AcademicIdentity
import it.attendance100.mybicocca.domain.model.account.Account
import it.attendance100.mybicocca.domain.model.account.AccountId
import it.attendance100.mybicocca.domain.model.account.LearningIdentity
import it.attendance100.mybicocca.domain.model.appointment.AppointmentReservation
import it.attendance100.mybicocca.domain.model.calendar.CalendarEvent
import it.attendance100.mybicocca.domain.model.calendar.CalendarEventId
import it.attendance100.mybicocca.domain.model.calendar.CalendarId
import it.attendance100.mybicocca.domain.model.calendar.UserEventSeries
import it.attendance100.mybicocca.domain.model.calendar.EventSource
import it.attendance100.mybicocca.domain.model.calendar.EventStatus
import it.attendance100.mybicocca.domain.model.career.Career
import it.attendance100.mybicocca.domain.model.career.CareerId
import it.attendance100.mybicocca.domain.model.career.CareerStatus
import it.attendance100.mybicocca.domain.repository.AppointmentRepository
import it.attendance100.mybicocca.domain.repository.ElearningCourseRepository
import it.attendance100.mybicocca.domain.repository.ExamRepository
import it.attendance100.mybicocca.domain.repository.LibraryNotLoggedInException
import it.attendance100.mybicocca.domain.repository.LibraryRepository
import it.attendance100.mybicocca.domain.repository.TranscriptRepository
import it.attendance100.mybicocca.domain.repository.UserCalendarRepository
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
import java.time.LocalTime
import java.time.YearMonth

/**
 * Behaviour coverage for the unified calendar repository. The five sources are mocked at their
 * boundaries (session, EasyStaff, the two DAOs, the collaborating feature repos) so the tests
 * can assert the aggregation contract independently of any real network or Room:
 *
 * - `observeRange` merges the materialized rows with the live deadline / appointment / library
 *   streams and yields one chronologically sorted list.
 * - `refreshMonth` awaits every per-source job, propagates the first required-source failure
 *   (lessons / exams / deadlines), and swallows the best-effort appointment and library
 *   failures — including the normal "no linked library account" signal.
 * - A bus invalidation drops the affected source's sync stamps.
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
        academic = AcademicIdentity(
            recordUserId = "user-1",
            personId = 999L,
            fiscalCode = null,
            careers = listOf(career),
            selectedCareerId = careerId,
        ),
        learning = LearningIdentity(
            lmsUserId = 1,
            lmsUsername = "mario.rossi@campus.unimib.it",
            locale = "it",
            isSiteAdmin = false,
            maxUploadFileSizeBytes = 0L,
            storageQuotaBytes = 0L,
        ),
        createdAt = Instant.EPOCH,
        lastUsedAt = Instant.EPOCH,
        lastSyncedAt = Instant.EPOCH,
    )

    private val sessionManager = mockk<SessionManager>(relaxed = true)
    private val lessonSource = mockk<CourseLessonSource>(relaxed = true)
    private val dao = mockk<CalendarDao>(relaxed = true)
    private val syncStateDao = mockk<CalendarSyncStateDao>(relaxed = true)
    private val deadlineDao = mockk<DeadlineDao>(relaxed = true)
    private val transcriptRepository = mockk<TranscriptRepository>(relaxed = true)
    private val examRepository = mockk<ExamRepository>(relaxed = true)
    private val elearningCourseRepository = mockk<ElearningCourseRepository>(relaxed = true)
    private val appointmentRepository = mockk<AppointmentRepository>(relaxed = true)
    private val libraryRepository = mockk<LibraryRepository>(relaxed = true)
    private val userCalendarRepository = mockk<UserCalendarRepository>(relaxed = true)
    private val invalidator = CalendarSyncInvalidator()
    private val stalePolicy = StalePolicy(defaultTtlMs = 60_000L)

    /**
     * Wires every collaborator to its inert default and returns the repository under test on the
     * supplied scope. With `getState` null every source reads stale, so refreshes run their full
     * path; with no lessons for the selected courses the lesson job just clears the slice; and
     * the merge-at-observe streams start empty.
     */
    private fun newRepository(scope: CoroutineScope): CalendarRepositoryImpl {
        every { sessionManager.activeAccount } returns MutableStateFlow(account)
        coEvery { syncStateDao.getState(any(), any(), any()) } returns null
        every { dao.observeInRange(any(), any(), any()) } returns flowOf(emptyList())
        every { deadlineDao.observeForAccount(any()) } returns flowOf(emptyList())
        every { appointmentRepository.observeReservations() } returns flowOf(emptyList())
        every { libraryRepository.observeReservations() } returns flowOf(emptyList())
        every { userCalendarRepository.observeSeriesInRange(any(), any(), any()) } returns flowOf(emptyList())
        coEvery { lessonSource.lessons(any(), any(), any(), any()) } returns emptyList()
        every { transcriptRepository.observeRows(any()) } returns flowOf(Loadable.Loaded(emptyList()))
        coEvery { examRepository.getBookings(any()) } returns emptyList()
        return CalendarRepositoryImpl(
            sessionManager = sessionManager,
            lessonSource = lessonSource,
            dao = dao,
            syncStateDao = syncStateDao,
            deadlineDao = deadlineDao,
            transcriptRepository = transcriptRepository,
            examRepository = examRepository,
            elearningCourseRepository = elearningCourseRepository,
            appointmentRepository = appointmentRepository,
            libraryRepository = libraryRepository,
            userCalendarRepository = userCalendarRepository,
            invalidator = invalidator,
            stalePolicy = stalePolicy,
            applicationScope = scope,
        )
    }

    private fun lessonRow(
        id: String,
        date: String,
        startTime: String,
    ): CalendarEventEntity = CalendarEventEntity(
        id = id,
        careerId = careerId.value,
        source = EventSource.LESSON.code,
        discriminator = CalendarEventDiscriminator.LESSON,
        date = date,
        startTime = startTime,
        endTime = "11:00",
        title = "Algoritmi",
        shortLabel = "ALG",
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

    private fun appointmentReservation(start: String): AppointmentReservation {
        val startAt = java.time.LocalDateTime.parse("2026-06-15T$start")
        return AppointmentReservation(
            code = "APT-$start",
            email = "mario.rossi@campus.unimib.it",
            entryId = 1,
            serviceId = 10,
            serviceName = "Sportello",
            serviceGroup = "Carriere Studenti",
            areaName = null,
            areaAddress = null,
            start = startAt,
            end = startAt.plusMinutes(30),
            qrCodeDataUrl = null,
            webConferenceUrl = null,
        )
    }

    @Test
    fun `observeRange merges the stored and live sources sorted by date then start time`() = runTest {
        val scope = CoroutineScope(SupervisorJob() + UnconfinedTestDispatcher(testScheduler))
        val repository = newRepository(scope)
        every { dao.observeInRange(any(), any(), any()) } returns flowOf(
            listOf(
                lessonRow(id = "lesson_b", date = "2026-06-20", startTime = "09:00"),
                lessonRow(id = "lesson_a", date = "2026-06-10", startTime = "14:00"),
            ),
        )
        every { appointmentRepository.observeReservations() } returns flowOf(
            listOf(appointmentReservation(start = "08:00")),
        )

        repository.observeMonth(careerId, month).test {
            val loaded = awaitItem()
            assertThat(loaded).isInstanceOf(Loadable.Loaded::class.java)
            val events = (loaded as Loadable.Loaded).value
            assertThat(events.map { it.id.value }).containsExactly(
                "lesson_a",
                "appointment_APT-08:00",
                "lesson_b",
            ).inOrder()
            cancelAndIgnoreRemainingEvents()
        }
    }

    private fun series(
        id: String,
        start: String,
        end: String = start,
        from: LocalTime? = null,
        to: LocalTime? = null,
        rrule: String? = null,
    ) = UserEventSeries(
        accountId = accountId,
        id = id,
        calendarId = CalendarId("cal-1"),
        uid = UserEventSeries.uidFor(id),
        title = "Studio",
        startDate = LocalDate.parse(start),
        endDate = LocalDate.parse(end),
        allDay = from == null,
        startTime = from,
        endTime = to,
        rrule = rrule,
        createdAt = Instant.EPOCH,
        updatedAt = Instant.EPOCH,
    )

    @Test
    fun `observeRange merges the student's events one entry per day, all-day ones first`() = runTest {
        val scope = CoroutineScope(SupervisorJob() + UnconfinedTestDispatcher(testScheduler))
        val repository = newRepository(scope)
        every { dao.observeInRange(any(), any(), any()) } returns flowOf(
            listOf(lessonRow(id = "lesson_a", date = "2026-06-10", startTime = "09:00")),
        )
        every { userCalendarRepository.observeSeriesInRange(accountId, month.atDay(1), month.atEndOfMonth()) } returns flowOf(
            listOf(
                series("essay", start = "2026-06-10"),
                series("trip", start = "2026-06-29", end = "2026-07-02", from = LocalTime.of(18, 0), to = LocalTime.of(9, 0)),
                series("gym", start = "2026-06-24", from = LocalTime.of(19, 0), to = LocalTime.of(20, 0), rrule = "FREQ=WEEKLY"),
            ),
        )

        repository.observeMonth(careerId, month).test {
            val events = (awaitItem() as Loadable.Loaded).value
            assertThat(events.map { it.id.value }).containsExactly(
                "user_essay_20260610",
                "lesson_a",
                "user_gym_20260624",
                "user_trip_20260629",
                "user_trip_20260629_20260630",
            ).inOrder()
            val user = events.filterIsInstance<CalendarEvent.UserEvent>()
            assertThat(user.map { it.calendarId }.toSet()).containsExactly(CalendarId("cal-1"))
            assertThat(user.map { it.careerId }.toSet()).containsExactly(careerId)
            val tripFirst = user.first { it.id.value == "user_trip_20260629" }
            assertThat(tripFirst.end).isEqualTo(LocalTime.MAX)
            assertThat(tripFirst.continuesAfter).isTrue()
            val tripMiddle = user.first { it.id.value == "user_trip_20260629_20260630" }
            assertThat(tripMiddle.allDay).isTrue()
            assertThat(tripMiddle.occurrenceId).isEqualTo(CalendarEventId("user_trip_20260629"))
            assertThat(user.first { it.seriesId == "gym" }.recurring).isTrue()
            cancelAndIgnoreRemainingEvents()
        }
    }

    @Test
    fun `observeRange leaves the student's events out when the career is not the active account's`() = runTest {
        val scope = CoroutineScope(SupervisorJob() + UnconfinedTestDispatcher(testScheduler))
        val repository = newRepository(scope)
        every { userCalendarRepository.observeSeriesInRange(any(), any(), any()) } returns flowOf(
            listOf(series("essay", start = "2026-06-10")),
        )

        repository.observeMonth(CareerId(999L), month).test {
            assertThat((awaitItem() as Loadable.Loaded).value).isEmpty()
            cancelAndIgnoreRemainingEvents()
        }
    }

    @Test
    fun `observeRange drops materialized rows that fail to rehydrate`() = runTest {
        val scope = CoroutineScope(SupervisorJob() + UnconfinedTestDispatcher(testScheduler))
        val repository = newRepository(scope)
        every { dao.observeInRange(any(), any(), any()) } returns flowOf(
            listOf(
                lessonRow(id = "lesson_good", date = "2026-06-10", startTime = "09:00"),
                lessonRow(id = "lesson_bad", date = "not-a-date", startTime = "09:00"),
            ),
        )

        repository.observeMonth(careerId, month).test {
            val events = (awaitItem() as Loadable.Loaded).value
            assertThat(events.map { it.id.value }).containsExactly("lesson_good")
            cancelAndIgnoreRemainingEvents()
        }
    }

    @Test
    fun `observeUpcoming caps the merged result to the requested limit`() = runTest {
        val scope = CoroutineScope(SupervisorJob() + UnconfinedTestDispatcher(testScheduler))
        val repository = newRepository(scope)
        every { dao.observeInRange(any(), any(), any()) } returns flowOf(
            listOf(
                lessonRow(id = "lesson_1", date = "2026-06-10", startTime = "09:00"),
                lessonRow(id = "lesson_2", date = "2026-06-11", startTime = "09:00"),
                lessonRow(id = "lesson_3", date = "2026-06-12", startTime = "09:00"),
            ),
        )

        repository.observeUpcoming(careerId, java.time.LocalDate.of(2026, 6, 1), limit = 2).test {
            val events = (awaitItem() as Loadable.Loaded).value
            assertThat(events.map { it.id.value }).containsExactly("lesson_1", "lesson_2").inOrder()
            cancelAndIgnoreRemainingEvents()
        }
    }

    @Test
    fun `observeUpcoming keeps the student's events apart, each series once`() = runTest {
        val scope = CoroutineScope(SupervisorJob() + UnconfinedTestDispatcher(testScheduler))
        val repository = newRepository(scope)
        every { dao.observeInRange(any(), any(), any()) } returns flowOf(
            listOf(
                lessonRow(id = "lesson_1", date = "2026-06-10", startTime = "09:00"),
                lessonRow(id = "lesson_2", date = "2026-06-11", startTime = "09:00"),
            ),
        )
        every { userCalendarRepository.observeSeriesInRange(any(), any(), any()) } returns flowOf(
            listOf(series("daily", start = "2026-06-01", from = LocalTime.of(8, 0), to = LocalTime.of(8, 30), rrule = "FREQ=DAILY")),
        )

        repository.observeUpcoming(careerId, java.time.LocalDate.of(2026, 6, 1), limit = 2).test {
            val events = (awaitItem() as Loadable.Loaded).value
            assertThat(events.map { it.id.value }).containsExactly("lesson_1", "lesson_2", "user_daily_20260601").inOrder()
            cancelAndIgnoreRemainingEvents()
        }
    }

    @Test
    fun `observeDeadlineEvents falls back to empty when the career is not on the active account`() = runTest {
        val scope = CoroutineScope(SupervisorJob() + UnconfinedTestDispatcher(testScheduler))
        every { deadlineDao.observeForAccount(any()) } returns flowOf(
            listOf(
                DeadlineEntity(
                    accountId = accountId.value,
                    eventId = 1,
                    courseId = 5,
                    kind = DeadlineEntity.Kind.ASSIGNMENT,
                    instanceId = 9,
                    title = "Compito",
                    dueAtMs = java.time.LocalDateTime.of(2026, 6, 15, 10, 0)
                        .atZone(java.time.ZoneId.systemDefault()).toInstant().toEpochMilli(),
                ),
            ),
        )
        val repository = newRepository(scope)

        repository.observeMonth(CareerId(999L), month).test {
            val events = (awaitItem() as Loadable.Loaded).value
            assertThat(events).isEmpty()
            cancelAndIgnoreRemainingEvents()
        }
    }

    @Test
    fun `refreshMonth returns early when the career is not on the active account`() = runTest {
        val scope = CoroutineScope(SupervisorJob() + UnconfinedTestDispatcher(testScheduler))
        val repository = newRepository(scope)

        repository.refreshMonth(CareerId(404L), month, force = true)

        coVerify(exactly = 0) { examRepository.getBookings(any()) }
    }

    @Test
    fun `refreshMonth propagates a required exam-source failure`() = runTest {
        val scope = CoroutineScope(SupervisorJob() + UnconfinedTestDispatcher(testScheduler))
        val repository = newRepository(scope)
        coEvery { examRepository.getBookings(careerId) } throws IOException("offline")

        val thrown = runCatching {
            repository.refreshMonth(careerId, month, force = true)
        }.exceptionOrNull()

        assertThat(thrown).isInstanceOf(IOException::class.java)
        assertThat(thrown).hasMessageThat().contains("offline")
    }

    @Test
    fun `refreshMonth swallows an appointment auxiliary failure`() = runTest {
        val scope = CoroutineScope(SupervisorJob() + UnconfinedTestDispatcher(testScheduler))
        coEvery { appointmentRepository.refreshReservations() } throws IOException("appt down")
        val repository = newRepository(scope)

        repository.refreshMonth(careerId, month, force = true)

        coVerify { appointmentRepository.refreshReservations() }
    }

    @Test
    fun `refreshMonth swallows a generic library auxiliary failure`() = runTest {
        val scope = CoroutineScope(SupervisorJob() + UnconfinedTestDispatcher(testScheduler))
        coEvery { libraryRepository.refreshReservations() } throws IOException("library down")
        val repository = newRepository(scope)

        repository.refreshMonth(careerId, month, force = true)

        coVerify { libraryRepository.refreshReservations() }
    }

    @Test
    fun `refreshMonth swallows a LibraryNotLoggedInException`() = runTest {
        val scope = CoroutineScope(SupervisorJob() + UnconfinedTestDispatcher(testScheduler))
        coEvery { libraryRepository.refreshReservations() } throws LibraryNotLoggedInException()
        val repository = newRepository(scope)

        repository.refreshMonth(careerId, month, force = true)

        coVerify { libraryRepository.refreshReservations() }
    }

    @Test
    fun `refreshMonth stamps the library sync only after a successful refresh`() = runTest {
        val scope = CoroutineScope(SupervisorJob() + UnconfinedTestDispatcher(testScheduler))
        coEvery { libraryRepository.refreshReservations() } throws LibraryNotLoggedInException()
        val repository = newRepository(scope)

        repository.refreshMonth(careerId, month, force = true)

        coVerify(exactly = 0) {
            syncStateDao.upsertState(match { it.source == EventSource.LIBRARY.code })
        }
    }

    @Test
    fun `bus invalidation drops the affected source sync stamps`() = runTest {
        val scope = CoroutineScope(SupervisorJob() + UnconfinedTestDispatcher(testScheduler))
        newRepository(scope)

        invalidator.invalidate(careerId, EventSource.APPOINTMENT)

        coVerify {
            syncStateDao.deleteStatesForSource(careerId.value, EventSource.APPOINTMENT.code)
        }
    }

    @Test
    fun `refreshMonth writes the lessons of the selected courses and stamps the month`() = runTest {
        val scope = CoroutineScope(SupervisorJob() + UnconfinedTestDispatcher(testScheduler))
        val repository = newRepository(scope)
        coEvery { lessonSource.lessons(accountId, career, month, refetch = true) } returns listOf(lesson("EC1"))

        repository.refreshMonth(careerId, month, force = true)

        coVerify {
            dao.replaceSource(
                careerId = careerId.value,
                source = EventSource.LESSON.code,
                startIso = "2026-06-01",
                endIso = "2026-06-30",
                rows = match { rows -> rows.map { it.id } == listOf(CalendarEventId.of(EventSource.LESSON, "EC1").value) && rows.single().activityCode == "E3101Q130" },
            )
        }
        coVerify { syncStateDao.upsertState(match { it.source == EventSource.LESSON.code && it.yearMonth == "2026-06" }) }
    }

    @Test
    fun `refreshMonth propagates a lesson-source failure and leaves the month unstamped`() = runTest {
        val scope = CoroutineScope(SupervisorJob() + UnconfinedTestDispatcher(testScheduler))
        val repository = newRepository(scope)
        coEvery { lessonSource.lessons(any(), any(), any(), any()) } throws IOException("esse3 down")

        val thrown = runCatching { repository.refreshMonth(careerId, month, force = true) }.exceptionOrNull()

        assertThat(thrown).hasMessageThat().contains("esse3 down")
        coVerify(exactly = 0) { syncStateDao.upsertState(match { it.source == EventSource.LESSON.code }) }
    }

    @Test
    fun `a changed course selection rewrites every month already synced without refetching`() = runTest {
        val scope = CoroutineScope(SupervisorJob() + UnconfinedTestDispatcher(testScheduler))
        newRepository(scope)
        coEvery { syncStateDao.getScopesForSource(careerId.value, EventSource.LESSON.code) } returns
            listOf("2026-05", "2026-06")
        coEvery { lessonSource.lessons(accountId, career, YearMonth.of(2026, 5), refetch = false) } throws IOException("offline")

        invalidator.invalidate(careerId, EventSource.LESSON)

        coVerify { lessonSource.lessons(accountId, career, YearMonth.of(2026, 6), refetch = false) }
        coVerify { dao.replaceSource(careerId.value, EventSource.LESSON.code, "2026-06-01", "2026-06-30", any()) }
        // The month that could not be rewritten syncs again when next shown.
        coVerify { syncStateDao.deleteState(careerId.value, EventSource.LESSON.code, "2026-05") }
        coVerify(exactly = 0) { syncStateDao.deleteStatesForSource(careerId.value, EventSource.LESSON.code) }
    }

    private fun lesson(nativeId: String) = CalendarEvent.Lesson(
        id = CalendarEventId.of(EventSource.LESSON, nativeId),
        careerId = careerId,
        date = java.time.LocalDate.of(2026, 6, 15),
        start = java.time.LocalTime.of(9, 0),
        end = java.time.LocalTime.of(11, 0),
        title = "Fisica",
        shortLabel = "Fis",
        location = null,
        status = EventStatus.CONFIRMED,
        notes = null,
        activityCode = "E3101Q130",
        subjectCode = nativeId,
        teachers = emptyList(),
        cfu = null,
    )
}
