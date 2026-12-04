package it.attendance100.mybicocca.ui.screen.calendar

import androidx.lifecycle.SavedStateHandle
import app.cash.turbine.test
import com.google.common.truth.Truth.assertThat
import io.mockk.coEvery
import io.mockk.coVerify
import io.mockk.every
import io.mockk.mockk
import it.attendance100.mybicocca.core.state.Loadable
import it.attendance100.mybicocca.core.state.SyncStatus
import it.attendance100.mybicocca.domain.model.account.AcademicIdentity
import it.attendance100.mybicocca.domain.model.account.Account
import it.attendance100.mybicocca.domain.model.account.AccountId
import it.attendance100.mybicocca.domain.model.account.LearningIdentity
import it.attendance100.mybicocca.domain.model.calendar.CalendarCatalog
import it.attendance100.mybicocca.domain.model.calendar.CalendarEvent
import it.attendance100.mybicocca.domain.model.calendar.CalendarEventId
import it.attendance100.mybicocca.domain.model.calendar.CalendarId
import it.attendance100.mybicocca.domain.model.calendar.CalendarKind
import it.attendance100.mybicocca.domain.model.calendar.CalendarSettings
import it.attendance100.mybicocca.domain.model.calendar.EventSource
import it.attendance100.mybicocca.domain.model.calendar.EventStatus
import it.attendance100.mybicocca.domain.model.calendar.UserCalendar
import it.attendance100.mybicocca.domain.model.career.Career
import it.attendance100.mybicocca.domain.model.career.CareerId
import it.attendance100.mybicocca.domain.model.career.CareerStatus
import it.attendance100.mybicocca.domain.usecase.account.ObserveActiveAccountUseCase
import it.attendance100.mybicocca.domain.usecase.calendar.IsCalendarMonthFreshUseCase
import it.attendance100.mybicocca.domain.usecase.calendar.ObserveCalendarCatalogUseCase
import it.attendance100.mybicocca.domain.usecase.calendar.ObserveDayEventsUseCase
import it.attendance100.mybicocca.domain.usecase.calendar.ObserveMonthEventsUseCase
import it.attendance100.mybicocca.domain.usecase.calendar.ObserveMonthHydratedUseCase
import it.attendance100.mybicocca.domain.usecase.calendar.PrefetchAdjacentMonthsUseCase
import it.attendance100.mybicocca.domain.usecase.calendar.RefreshCalendarMonthUseCase
import it.attendance100.mybicocca.domain.usecase.calendar.UpdateCalendarSettingsUseCase
import it.attendance100.mybicocca.domain.model.courseselection.CalendarCourseSpaces
import it.attendance100.mybicocca.domain.usecase.courseselection.ObserveCalendarCourseSpacesUseCase
import it.attendance100.mybicocca.testing.MainDispatcherRule
import it.attendance100.mybicocca.ui.screen.calendar.state.BusyLevel
import it.attendance100.mybicocca.ui.screen.calendar.state.CalendarOneShotEvent
import it.attendance100.mybicocca.ui.screen.calendar.state.CalendarViewMode
import it.attendance100.mybicocca.ui.screen.calendar.state.busyLevelOf
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.filterNotNull
import kotlinx.coroutines.flow.flowOf
import kotlinx.coroutines.launch
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import kotlinx.coroutines.test.runTest
import org.junit.Rule
import org.junit.Test
import java.io.IOException
import java.time.DayOfWeek
import java.time.Instant
import java.time.LocalDate
import java.time.LocalTime
import java.time.YearMonth
import java.time.temporal.TemporalAdjusters

/**
 * State-machine coverage for the calendar tab ViewModel: the reference VM. Asserts the
 * NotYetLoaded -> Loaded data transition without an empty flash, the independent
 * Refreshing/Idle/Failed sync status, the fire-exactly-once RefreshFailed one-shot, and the
 * month-aligning selection actions.
 */
@OptIn(ExperimentalCoroutinesApi::class)
class CalendarViewModelTest {

    @get:Rule
    val mainDispatcherRule = MainDispatcherRule()

    private val careerId = CareerId(101L)
    private val accountId = AccountId("acc-1")
    private val month = YearMonth.of(2026, 6)

    private val account = Account(
        id = accountId,
        username = "mario.rossi@campus.unimib.it",
        displayName = "Mario Rossi",
        academic = AcademicIdentity(
            recordUserId = "u1",
            personId = 7L,
            fiscalCode = null,
            careers = listOf(
                Career(
                    id = careerId,
                    enrollmentTraitId = 1L,
                    programId = 2L,
                    easyStaffProgramCode = "E32",
                    academicYearEnrollmentId = 3L,
                    studentNumber = "900001",
                    description = "Informatica",
                    academicYear = 2024,
                    status = CareerStatus.ACTIVE,
                ),
            ),
            selectedCareerId = careerId,
        ),
        learning = LearningIdentity(
            lmsUserId = 11,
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

    private fun lesson(id: String, date: LocalDate): CalendarEvent.Lesson = CalendarEvent.Lesson(
        id = CalendarEventId(id),
        careerId = careerId,
        date = date,
        start = LocalTime.of(9, 0),
        end = LocalTime.of(11, 0),
        title = "Algoritmi",
        shortLabel = "ASD",
        location = null,
        status = EventStatus.CONFIRMED,
        notes = null,
        activityCode = "E3101Q123",
        subjectCode = "EC1",
        teachers = listOf("Prof Bianchi"),
        cfu = 6,
    )

    private val observeActiveAccount: ObserveActiveAccountUseCase = mockk()
    private val observeMonthEvents: ObserveMonthEventsUseCase = mockk()
    private val observeDayEvents: ObserveDayEventsUseCase = mockk()
    private val observeMonthHydrated: ObserveMonthHydratedUseCase = mockk()
    private val isMonthFresh: IsCalendarMonthFreshUseCase = mockk()
    private val refreshMonth: RefreshCalendarMonthUseCase = mockk(relaxed = true)
    private val prefetchAdjacent: PrefetchAdjacentMonthsUseCase = mockk(relaxed = true)
    private val observeCalendarCourseSpaces: ObserveCalendarCourseSpacesUseCase = mockk()
    private val catalog = MutableStateFlow(CalendarCatalog(emptyList(), emptyList()))
    private val observeCalendarCatalog: ObserveCalendarCatalogUseCase = mockk()
    private val updateCalendarSettings: UpdateCalendarSettingsUseCase = mockk(relaxed = true)

    init {
        every { observeCalendarCatalog(any()) } returns catalog
    }

    private fun viewModel(
        savedState: SavedStateHandle = SavedStateHandle(),
    ): CalendarViewModel {
        every { observeActiveAccount() } returns flowOf(account)
        every { observeMonthEvents(any(), any()) } returns flowOf(Loadable.Loaded(emptyList()))
        every { observeDayEvents(any(), any()) } returns flowOf(Loadable.Loaded(emptyList()))
        every { observeMonthHydrated(any(), any()) } returns flowOf(true)
        every { observeCalendarCourseSpaces(any(), any()) } returns flowOf(CalendarCourseSpaces.Empty)
        coEvery { isMonthFresh(any(), any()) } returns true
        return CalendarViewModel(
            savedState = savedState,
            observeActiveAccount = observeActiveAccount,
            observeMonthEvents = observeMonthEvents,
            observeDayEvents = observeDayEvents,
            observeMonthHydrated = observeMonthHydrated,
            isMonthFresh = isMonthFresh,
            refreshMonth = refreshMonth,
            prefetchAdjacent = prefetchAdjacent,
            observeCalendarCourseSpaces = observeCalendarCourseSpaces,
            observeCalendarCatalog = observeCalendarCatalog,
            updateCalendarSettings = updateCalendarSettings,
        )
    }

    @Test
    fun `events goes NotYetLoaded then Loaded without an empty flash`() = runTest {
        val today = LocalDate.now()
        val current = YearMonth.from(today)
        every { observeActiveAccount() } returns flowOf(account)
        every { observeMonthEvents(careerId, current) } returns
            flowOf(Loadable.Loaded(listOf(lesson("lesson_1", today))))
        every { observeMonthEvents(careerId, current.minusMonths(1)) } returns flowOf(Loadable.Loaded(emptyList()))
        every { observeMonthEvents(careerId, current.plusMonths(1)) } returns flowOf(Loadable.Loaded(emptyList()))
        every { observeDayEvents(any(), any()) } returns flowOf(Loadable.Loaded(emptyList()))
        every { observeMonthHydrated(any(), any()) } returns flowOf(true)
        every { observeCalendarCourseSpaces(any(), any()) } returns flowOf(CalendarCourseSpaces.Empty)
        coEvery { isMonthFresh(any(), any()) } returns true

        val vm = CalendarViewModel(
            savedState = SavedStateHandle(),
            observeActiveAccount = observeActiveAccount,
            observeMonthEvents = observeMonthEvents,
            observeDayEvents = observeDayEvents,
            observeMonthHydrated = observeMonthHydrated,
            isMonthFresh = isMonthFresh,
            refreshMonth = refreshMonth,
            prefetchAdjacent = prefetchAdjacent,
            observeCalendarCourseSpaces = observeCalendarCourseSpaces,
            observeCalendarCatalog = observeCalendarCatalog,
            updateCalendarSettings = updateCalendarSettings,
        )

        vm.events.test {
            var current = awaitItem()
            while (current is Loadable.NotYetLoaded) {
                current = awaitItem()
            }
            val loaded = current as Loadable.Loaded
            assertThat(loaded.value).hasSize(1)
            assertThat(loaded.value).isNotEmpty()
            cancelAndIgnoreRemainingEvents()
        }
    }

    @Test
    fun `dayEvents goes NotYetLoaded then Loaded`() = runTest {
        val today = LocalDate.now()
        every { observeActiveAccount() } returns flowOf(account)
        every { observeMonthEvents(any(), any()) } returns flowOf(Loadable.Loaded(emptyList()))
        every { observeMonthHydrated(any(), any()) } returns flowOf(true)
        every { observeCalendarCourseSpaces(any(), any()) } returns flowOf(CalendarCourseSpaces.Empty)
        coEvery { isMonthFresh(any(), any()) } returns true
        every { observeDayEvents(careerId, today) } returns
            flowOf(Loadable.Loaded(listOf(lesson("lesson_d", today))))

        val vm = CalendarViewModel(
            savedState = SavedStateHandle(),
            observeActiveAccount = observeActiveAccount,
            observeMonthEvents = observeMonthEvents,
            observeDayEvents = observeDayEvents,
            observeMonthHydrated = observeMonthHydrated,
            isMonthFresh = isMonthFresh,
            refreshMonth = refreshMonth,
            prefetchAdjacent = prefetchAdjacent,
            observeCalendarCourseSpaces = observeCalendarCourseSpaces,
            observeCalendarCatalog = observeCalendarCatalog,
            updateCalendarSettings = updateCalendarSettings,
        )

        vm.dayEvents.test {
            var current = awaitItem()
            while (current is Loadable.NotYetLoaded) {
                current = awaitItem()
            }
            val loaded = current as Loadable.Loaded
            assertThat(loaded.value).hasSize(1)
            assertThat(loaded.value).isNotEmpty()
            cancelAndIgnoreRemainingEvents()
        }
    }

    @Test
    fun `init runs a non-forced refresh and sets sync status Idle on success`() = runTest {
        val vm = viewModel()

        coVerify { refreshMonth(careerId, YearMonth.from(LocalDate.now()), false) }
        assertThat(vm.syncStatus.value).isEqualTo(SyncStatus.Idle)
    }

    @Test
    fun `pullToRefresh forces a refresh and sets Refreshing then Idle on success`() = runTest {
        coEvery { isMonthFresh(any(), any()) } returns true
        val vm = viewModel()

        vm.pullToRefresh()

        coVerify { refreshMonth(careerId, YearMonth.from(LocalDate.now()), true) }
        assertThat(vm.syncStatus.value).isEqualTo(SyncStatus.Idle)
    }

    @Test
    fun `refresh failure sets Failed without nuking data and emits RefreshFailed exactly once`() = runTest {
        val today = LocalDate.now()
        val current = YearMonth.from(today)
        val boom = IOException("offline")
        every { observeActiveAccount() } returns flowOf(account)
        every { observeDayEvents(any(), any()) } returns flowOf(Loadable.Loaded(emptyList()))
        every { observeMonthHydrated(any(), any()) } returns flowOf(true)
        every { observeCalendarCourseSpaces(any(), any()) } returns flowOf(CalendarCourseSpaces.Empty)
        every { observeMonthEvents(careerId, current.minusMonths(1)) } returns flowOf(Loadable.Loaded(emptyList()))
        every { observeMonthEvents(careerId, current.plusMonths(1)) } returns flowOf(Loadable.Loaded(emptyList()))
        every { observeMonthEvents(careerId, current) } returns
            flowOf(Loadable.Loaded(listOf(lesson("lesson_keep", today))))
        coEvery { isMonthFresh(any(), any()) } returns false
        coEvery { refreshMonth(any(), any(), any()) } throws boom

        val vm = CalendarViewModel(
            savedState = SavedStateHandle(),
            observeActiveAccount = observeActiveAccount,
            observeMonthEvents = observeMonthEvents,
            observeDayEvents = observeDayEvents,
            observeMonthHydrated = observeMonthHydrated,
            isMonthFresh = isMonthFresh,
            refreshMonth = refreshMonth,
            prefetchAdjacent = prefetchAdjacent,
            observeCalendarCourseSpaces = observeCalendarCourseSpaces,
            observeCalendarCatalog = observeCalendarCatalog,
            updateCalendarSettings = updateCalendarSettings,
        )

        vm.oneShotEvents.test {
            val event = awaitItem()
            assertThat(event).isInstanceOf(CalendarOneShotEvent.RefreshFailed::class.java)
            assertThat((event as CalendarOneShotEvent.RefreshFailed).cause).isEqualTo(boom)
            expectNoEvents()
            cancelAndIgnoreRemainingEvents()
        }

        val status = vm.syncStatus.value
        assertThat(status).isInstanceOf(SyncStatus.Failed::class.java)
        assertThat((status as SyncStatus.Failed).cause).isEqualTo(boom)

        vm.events.test {
            var item = awaitItem()
            while (item is Loadable.NotYetLoaded) {
                item = awaitItem()
            }
            val loaded = item as Loadable.Loaded
            assertThat(loaded.value).hasSize(1)
            cancelAndIgnoreRemainingEvents()
        }
    }

    @Test
    fun `fresh month skips the sync indicator on the non-forced init refresh`() = runTest {
        coEvery { isMonthFresh(any(), any()) } returns true
        val vm = viewModel()

        assertThat(vm.syncStatus.value).isEqualTo(SyncStatus.Idle)
    }

    @Test
    fun `selectDay in a different month realigns the month`() = runTest {
        val vm = viewModel()
        val target = LocalDate.now().plusMonths(2).withDayOfMonth(15)

        vm.selectDay(target)

        assertThat(vm.selectedDay.value).isEqualTo(target)
        assertThat(vm.selectedMonth.value).isEqualTo(YearMonth.from(target))
    }

    @Test
    fun `selectDay within the current month keeps the month untouched`() = runTest {
        val vm = viewModel()
        val current = YearMonth.from(LocalDate.now())
        val sameMonthDay = current.atDay(1)

        vm.selectDay(sameMonthDay)

        assertThat(vm.selectedDay.value).isEqualTo(sameMonthDay)
        assertThat(vm.selectedMonth.value).isEqualTo(current)
    }

    @Test
    fun `weekStart derives the Monday of the selected day's week`() = runTest {
        val vm = viewModel()
        val wednesday = LocalDate.of(2026, 6, 17)

        vm.selectDay(wednesday)

        val expectedMonday = wednesday.with(TemporalAdjusters.previousOrSame(DayOfWeek.MONDAY))
        assertThat(vm.weekStart.value).isEqualTo(expectedMonday)
    }

    @Test
    fun `shiftSelectedDay moves the day and snaps the month`() = runTest {
        val savedState = SavedStateHandle()
        val start = YearMonth.of(2026, 6).atEndOfMonth()
        savedState["calendar_selected_day"] = start.toString()
        savedState["calendar_year_month"] = YearMonth.of(2026, 6).toString()
        val vm = viewModel(savedState)

        vm.shiftSelectedDay(1)

        val expected = start.plusDays(1)
        assertThat(vm.selectedDay.value).isEqualTo(expected)
        assertThat(vm.selectedMonth.value).isEqualTo(YearMonth.from(expected))
    }

    @Test
    fun `shiftSelectedMonth moves the visible month`() = runTest {
        val savedState = SavedStateHandle()
        savedState["calendar_year_month"] = month.toString()
        val vm = viewModel(savedState)

        vm.shiftSelectedMonth(2)

        assertThat(vm.selectedMonth.value).isEqualTo(month.plusMonths(2))
    }

    @Test
    fun `selectViewMode updates the persisted view mode`() = runTest {
        val vm = viewModel()

        vm.selectViewMode(CalendarViewMode.WEEK)

        assertThat(vm.viewMode.value).isEqualTo(CalendarViewMode.WEEK)
    }

    @Test
    fun `openEventDetail and closeEventDetail drive the selected event id`() = runTest {
        val vm = viewModel()

        vm.openEventDetail(CalendarEventId("lesson_42"))
        assertThat(vm.selectedEventId.value).isEqualTo(CalendarEventId("lesson_42"))

        vm.closeEventDetail()
        assertThat(vm.selectedEventId.value).isNull()
    }

    @Test
    fun `no active career renders an empty Loaded list instead of staying NotYetLoaded`() = runTest {
        every { observeActiveAccount() } returns flowOf(null)
        every { observeMonthEvents(any(), any()) } returns flowOf(Loadable.Loaded(emptyList()))
        every { observeDayEvents(any(), any()) } returns flowOf(Loadable.Loaded(emptyList()))
        every { observeMonthHydrated(any(), any()) } returns flowOf(true)
        every { observeCalendarCourseSpaces(any(), any()) } returns flowOf(CalendarCourseSpaces.Empty)
        coEvery { isMonthFresh(any(), any()) } returns true

        val vm = CalendarViewModel(
            savedState = SavedStateHandle(),
            observeActiveAccount = observeActiveAccount,
            observeMonthEvents = observeMonthEvents,
            observeDayEvents = observeDayEvents,
            observeMonthHydrated = observeMonthHydrated,
            isMonthFresh = isMonthFresh,
            refreshMonth = refreshMonth,
            prefetchAdjacent = prefetchAdjacent,
            observeCalendarCourseSpaces = observeCalendarCourseSpaces,
            observeCalendarCatalog = observeCalendarCatalog,
            updateCalendarSettings = updateCalendarSettings,
        )

        vm.events.test {
            assertThat(awaitItem()).isEqualTo(Loadable.Loaded(emptyList<CalendarEvent>()))
            cancelAndIgnoreRemainingEvents()
        }
    }

    private val studyCalendar = CalendarId("4f1c2a9e-5d1b-4c8e-9a51-2b7d0c3e6f10")

    private fun exam(id: String, date: LocalDate): CalendarEvent.Exam = CalendarEvent.Exam(
        id = CalendarEventId(id),
        careerId = careerId,
        date = date,
        start = LocalTime.of(14, 0),
        end = LocalTime.of(16, 0),
        title = "Statistica",
        shortLabel = "Stat",
        location = null,
        status = EventStatus.CONFIRMED,
        notes = null,
        activityCode = null,
        examTypeLabel = null,
        bookingPosition = null,
        bookedAt = null,
        cancellableUntil = null,
    )

    private fun study(date: LocalDate): CalendarEvent.UserEvent = CalendarEvent.UserEvent(
        id = CalendarEventId("user_s1_${date.toString().replace("-", "")}"),
        careerId = careerId,
        date = date,
        start = LocalTime.of(17, 0),
        end = LocalTime.of(20, 0),
        title = "Studio Algoritmi",
        shortLabel = "SA",
        location = null,
        status = EventStatus.CONFIRMED,
        notes = null,
        activityCode = null,
        calendarId = studyCalendar,
        seriesId = "s1",
        rowId = "s1",
        occurrenceId = CalendarEventId("user_s1_${date.toString().replace("-", "")}"),
        occurrenceDate = date,
        allDay = false,
        recurring = true,
        continuesBefore = false,
        continuesAfter = false,
        firstDate = date,
        lastDate = date,
        startTime = LocalTime.of(17, 0),
        endTime = LocalTime.of(20, 0),
        url = null,
        courseName = null,
    )

    /** The lessons and the study calendar hidden, everything else shown. */
    private fun hidingLessonsAndStudy(): CalendarCatalog = CalendarCatalog.resolve(
        accountId = accountId,
        calendars = listOf(
            UserCalendar(
                accountId = accountId,
                id = studyCalendar,
                kind = CalendarKind.LOCAL,
                name = "Studio",
                description = null,
                ownerId = null,
                origin = null,
                createdAt = Instant.EPOCH,
                updatedAt = Instant.EPOCH,
                deletedAt = null,
            ),
        ),
        settings = listOf(
            CalendarSettings(accountId, CalendarId.system(EventSource.LESSON), visible = false),
            CalendarSettings(accountId, studyCalendar, visible = false),
        ),
        folders = emptyList(),
    )

    @Test
    fun `a hidden calendar leaves the views, the heat and the day list while liveEvent still finds it`() = runTest {
        val today = LocalDate.now()
        val current = YearMonth.from(today)
        val lesson = lesson("lesson_hidden", today)
        val session = study(today)
        val exam = exam("exam_shown", today)
        val vm = viewModel()
        every { observeMonthEvents(careerId, current) } returns flowOf(Loadable.Loaded(listOf(lesson, exam, session)))
        every { observeDayEvents(careerId, today) } returns flowOf(Loadable.Loaded(listOf(lesson, exam, session)))
        catalog.value = hidingLessonsAndStudy()
        val collector = UnconfinedTestDispatcher(testScheduler)
        backgroundScope.launch(collector) { vm.eventsByDay.collect {} }
        backgroundScope.launch(collector) { vm.dayEvents.collect {} }
        backgroundScope.launch(collector) { vm.events.collect {} }
        backgroundScope.launch(collector) { vm.allEvents.collect {} }
        backgroundScope.launch(collector) { vm.allDayEvents.collect {} }
        backgroundScope.launch(collector) { vm.anyHidden.collect {} }

        assertThat(vm.eventsByDay.value[today]).containsExactly(exam)
        assertThat(vm.dayEvents.value).isEqualTo(Loadable.Loaded(listOf(exam)))
        assertThat(vm.events.value).isEqualTo(Loadable.Loaded(listOf(exam)))
        // Two hours of exam alone; with the hidden lesson and study session the day would be full.
        assertThat(busyLevelOf(vm.eventsByDay.value[today].orEmpty())).isEqualTo(BusyLevel.LIGHT)
        assertThat(busyLevelOf(listOf(lesson, exam, session))).isEqualTo(BusyLevel.FULL)
        assertThat(vm.liveEvent(lesson.id)).isEqualTo(lesson)
        assertThat(vm.liveEvent(session.id)).isEqualTo(session)
        assertThat(vm.anyHidden.value).isTrue()

        catalog.value = CalendarCatalog(emptyList(), emptyList())

        assertThat(vm.eventsByDay.value[today]).containsExactly(lesson, exam, session).inOrder()
        assertThat(vm.anyHidden.value).isFalse()
    }

    @Test
    fun `events wait for the catalog so a hidden calendar never shows on first paint`() = runTest {
        val today = LocalDate.now()
        val lesson = lesson("lesson_hidden", today)
        val pending = MutableStateFlow<CalendarCatalog?>(null)
        every { observeCalendarCatalog(any()) } returns pending.filterNotNull()
        val vm = viewModel()
        every { observeMonthEvents(careerId, YearMonth.from(today)) } returns flowOf(Loadable.Loaded(listOf(lesson)))
        every { observeDayEvents(careerId, today) } returns flowOf(Loadable.Loaded(listOf(lesson)))
        val collector = UnconfinedTestDispatcher(testScheduler)
        backgroundScope.launch(collector) { vm.eventsByDay.collect {} }
        backgroundScope.launch(collector) { vm.dayEvents.collect {} }

        assertThat(vm.eventsByDay.value).isEmpty()
        assertThat(vm.dayEvents.value).isEqualTo(Loadable.NotYetLoaded)

        pending.value = hidingLessonsAndStudy()

        assertThat(vm.eventsByDay.value[today]).isNull()
        assertThat(vm.dayEvents.value).isEqualTo(Loadable.Loaded(emptyList<CalendarEvent>()))
    }

    @Test
    fun `showCalendar makes the calendar visible again`() = runTest {
        val vm = viewModel()
        val lessons = CalendarId.system(EventSource.LESSON)

        vm.showCalendar(lessons)

        coVerify { updateCalendarSettings.setVisible(accountId, listOf(lessons), true) }
    }
}
