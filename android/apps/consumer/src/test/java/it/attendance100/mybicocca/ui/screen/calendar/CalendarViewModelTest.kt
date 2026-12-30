package it.attendance100.mybicocca.ui.screen.calendar

import kotlinx.coroutines.flow.first
import androidx.lifecycle.SavedStateHandle
import app.cash.turbine.test
import com.google.common.truth.Truth.assertThat
import io.mockk.coEvery
import io.mockk.coVerify
import io.mockk.every
import io.mockk.mockk
import it.attendance100.mybicocca.core.observability.Attr
import it.attendance100.mybicocca.core.observability.ErrorInfo
import it.attendance100.mybicocca.core.observability.Journey
import it.attendance100.mybicocca.core.observability.Outcome
import it.attendance100.mybicocca.core.observability.Service
import it.attendance100.mybicocca.core.observability.Telemetry
import it.attendance100.mybicocca.core.time.AppClock
import it.attendance100.mybicocca.core.state.Loadable
import it.attendance100.mybicocca.core.state.SyncStatus
import it.attendance100.mybicocca.domain.model.account.AcademicIdentity
import it.attendance100.mybicocca.domain.model.account.Account
import it.attendance100.mybicocca.domain.model.account.AccountId
import it.attendance100.mybicocca.domain.model.account.LearningIdentity
import it.attendance100.mybicocca.domain.model.calendar.CalendarElearningException
import it.attendance100.mybicocca.domain.model.calendar.CalendarEvent
import it.attendance100.mybicocca.domain.model.calendar.CalendarEventId
import it.attendance100.mybicocca.domain.model.calendar.CalendarId
import it.attendance100.mybicocca.domain.model.calendar.CalendarScope
import it.attendance100.mybicocca.domain.model.calendar.CalendarTree
import it.attendance100.mybicocca.domain.model.calendar.CalendarSettings
import it.attendance100.mybicocca.domain.model.calendar.EventSource
import it.attendance100.mybicocca.domain.model.calendar.EventStatus
import it.attendance100.mybicocca.domain.model.career.Career
import it.attendance100.mybicocca.domain.model.career.CareerId
import it.attendance100.mybicocca.domain.model.career.CareerStatus
import it.attendance100.mybicocca.domain.usecase.account.ObserveActiveAccountUseCase
import it.attendance100.mybicocca.domain.usecase.calendar.IsCalendarMonthFreshUseCase
import it.attendance100.mybicocca.domain.usecase.calendar.ObserveCalendarTreeUseCase
import it.attendance100.mybicocca.domain.usecase.calendar.ObserveDayEventsUseCase
import it.attendance100.mybicocca.domain.usecase.calendar.ObserveMonthEventsUseCase
import it.attendance100.mybicocca.domain.usecase.calendar.ObserveMonthHydratedUseCase
import it.attendance100.mybicocca.domain.usecase.calendar.PrefetchAdjacentMonthsUseCase
import it.attendance100.mybicocca.domain.usecase.calendar.RefreshCalendarMonthUseCase
import it.attendance100.mybicocca.domain.usecase.calendar.UpdateCalendarSettingsUseCase
import it.attendance100.mybicocca.domain.model.courseselection.CalendarCourseSpaces
import it.attendance100.mybicocca.domain.usecase.courseselection.ObserveCalendarCourseSpacesUseCase
import it.attendance100.mybicocca.testing.MainDispatcherRule
import it.attendance100.mybicocca.testing.RecordingTelemetrySink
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
import org.junit.After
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
 * month-aligning selection actions. Also how the calendar, the initial tab, ends the app-start
 * and first-content journeys: from the cache, from the network, or with its refresh's failure.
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
        scope = CalendarScope.Career(careerId),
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
    private fun treeOf(settings: List<CalendarSettings> = emptyList()) =
        CalendarTree.build("Mario Rossi", account.academic.careers, emptyList(), settings, hasOtherDeadlines = false)
    private val tree by lazy { MutableStateFlow(treeOf()) }
    private val observeCalendarTree: ObserveCalendarTreeUseCase = mockk()
    private val updateCalendarSettings: UpdateCalendarSettingsUseCase = mockk(relaxed = true)

    init {
        every { observeCalendarTree() } answers { tree }
    }

    private fun viewModel(
        savedState: SavedStateHandle = SavedStateHandle(),
        hydrated: Boolean = true,
    ): CalendarViewModel {
        every { observeActiveAccount() } returns flowOf(account)
        every { observeMonthEvents(any(), any()) } returns flowOf(Loadable.Loaded(emptyList()))
        every { observeDayEvents(any(), any()) } returns flowOf(Loadable.Loaded(emptyList()))
        every { observeMonthHydrated(any(), any()) } returns flowOf(hydrated)
        every { observeCalendarCourseSpaces(any(), any()) } returns flowOf(CalendarCourseSpaces.Empty)
        coEvery { isMonthFresh(any(), any(), any()) } returns true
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
            observeCalendarTree = observeCalendarTree,
            updateCalendarSettings = updateCalendarSettings,
        )
    }

    @Test
    fun `events goes NotYetLoaded then Loaded without an empty flash`() = runTest {
        val today = LocalDate.now(AppClock.clock)
        val current = YearMonth.from(today)
        every { observeActiveAccount() } returns flowOf(account)
        every { observeMonthEvents(accountId, current) } returns
            flowOf(Loadable.Loaded(listOf(lesson("lesson_1", today))))
        every { observeMonthEvents(accountId, current.minusMonths(1)) } returns flowOf(Loadable.Loaded(emptyList()))
        every { observeMonthEvents(accountId, current.plusMonths(1)) } returns flowOf(Loadable.Loaded(emptyList()))
        every { observeDayEvents(any(), any()) } returns flowOf(Loadable.Loaded(emptyList()))
        every { observeMonthHydrated(any(), any()) } returns flowOf(true)
        every { observeCalendarCourseSpaces(any(), any()) } returns flowOf(CalendarCourseSpaces.Empty)
        coEvery { isMonthFresh(any(), any(), any()) } returns true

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
            observeCalendarTree = observeCalendarTree,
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
        val today = LocalDate.now(AppClock.clock)
        every { observeActiveAccount() } returns flowOf(account)
        every { observeMonthEvents(any(), any()) } returns flowOf(Loadable.Loaded(emptyList()))
        every { observeMonthHydrated(any(), any()) } returns flowOf(true)
        every { observeCalendarCourseSpaces(any(), any()) } returns flowOf(CalendarCourseSpaces.Empty)
        coEvery { isMonthFresh(any(), any(), any()) } returns true
        every { observeDayEvents(accountId, today) } returns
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
            observeCalendarTree = observeCalendarTree,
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

    @After
    fun resetTelemetry() {
        Telemetry.resetForTest()
    }

    /** Installs a recording sink and opens the journeys a cold start after a sign-in has open. */
    private fun awaitingFirstContent(): RecordingTelemetrySink {
        Telemetry.resetForTest()
        return RecordingTelemetrySink(ErrorInfo(Outcome.OFFLINE, Service.EASYSTAFF)).also {
            Telemetry.sink = it
            Telemetry.begin(Journey.APP_START)
            Telemetry.begin(Journey.FIRST_CONTENT)
        }
    }

    @Test
    fun `a month synced before ends app start and first content from the cache`() = runTest {
        val telemetry = awaitingFirstContent()

        viewModel(hydrated = true)

        val appStart = telemetry.journeys(Journey.APP_START.id).single()
        assertThat(appStart.attributes).containsEntry(Attr.SOURCE, "cache")
        assertThat(appStart.attributes).containsEntry(Attr.OUTCOME, "ok")
        assertThat(telemetry.journeys(Journey.FIRST_CONTENT.id).single().attributes)
            .containsEntry(Attr.OUTCOME, "ok")
        assertThat(Telemetry.isOpen(Journey.APP_START)).isFalse()
        assertThat(Telemetry.isOpen(Journey.FIRST_CONTENT)).isFalse()
    }

    @Test
    fun `a month never synced ends app start from the network once its refresh lands`() = runTest {
        val telemetry = awaitingFirstContent()

        viewModel(hydrated = false)

        coVerify { refreshMonth(accountId, YearMonth.from(LocalDate.now(AppClock.clock)), any(), false) }
        assertThat(telemetry.journeys(Journey.APP_START.id).single().attributes)
            .containsEntry(Attr.SOURCE, "network")
        assertThat(Telemetry.isOpen(Journey.FIRST_CONTENT)).isFalse()
    }

    @Test
    fun `a failed first refresh with nothing cached ends both journeys with its outcome`() = runTest {
        val telemetry = awaitingFirstContent()
        coEvery { refreshMonth(any(), any(), any(), any()) } throws IOException("offline")

        viewModel(hydrated = false)

        val appStart = telemetry.journeys(Journey.APP_START.id).single()
        assertThat(appStart.attributes).containsEntry(Attr.OUTCOME, "offline")
        assertThat(appStart.attributes).doesNotContainKey(Attr.SOURCE)
        assertThat(telemetry.journeys(Journey.FIRST_CONTENT.id).single().attributes)
            .containsEntry(Attr.OUTCOME, "offline")
    }

    @Test
    fun `later months leave the journeys alone once they ended`() = runTest {
        val telemetry = awaitingFirstContent()
        val vm = viewModel(hydrated = true)

        vm.shiftSelectedMonth(1)

        assertThat(telemetry.journeys(Journey.APP_START.id)).hasSize(1)
    }

    @Test
    fun `init runs a non-forced refresh and sets sync status Idle on success`() = runTest {
        val vm = viewModel()

        coVerify { refreshMonth(accountId, YearMonth.from(LocalDate.now(AppClock.clock)), any(), false) }
        assertThat(vm.syncStatus.value).isEqualTo(SyncStatus.Idle)
    }

    @Test
    fun `pullToRefresh forces a refresh and sets Refreshing then Idle on success`() = runTest {
        coEvery { isMonthFresh(any(), any(), any()) } returns true
        val vm = viewModel()

        vm.pullToRefresh()

        coVerify { refreshMonth(accountId, YearMonth.from(LocalDate.now(AppClock.clock)), any(), true) }
        assertThat(vm.syncStatus.value).isEqualTo(SyncStatus.Idle)
    }

    @Test
    fun `e-learning failing alone keeps the sync successful and is told once until it recovers`() = runTest {
        every { observeActiveAccount() } returns flowOf(account)
        every { observeMonthEvents(any(), any()) } returns flowOf(Loadable.Loaded(emptyList()))
        every { observeDayEvents(any(), any()) } returns flowOf(Loadable.Loaded(emptyList()))
        every { observeMonthHydrated(any(), any()) } returns flowOf(true)
        every { observeCalendarCourseSpaces(any(), any()) } returns flowOf(CalendarCourseSpaces.Empty)
        coEvery { isMonthFresh(any(), any(), any()) } returns false
        val refused = IOException("refused")
        coEvery { refreshMonth(any(), any(), any(), any()) } throws CalendarElearningException(signInNeeded = false, refused)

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
            observeCalendarTree = observeCalendarTree,
            updateCalendarSettings = updateCalendarSettings,
        )
        val told = CalendarOneShotEvent.ElearningRefreshFailed(refused)

        vm.oneShotEvents.test {
            assertThat(awaitItem()).isEqualTo(told)
            assertThat(vm.syncStatus.value).isEqualTo(SyncStatus.Idle)

            vm.shiftSelectedMonth(1)
            coVerify(timeout = 1_000) { refreshMonth(accountId, YearMonth.now(AppClock.clock).plusMonths(1), any(), any()) }
            expectNoEvents()

            vm.pullToRefresh()
            assertThat(awaitItem()).isEqualTo(told)

            // An ended login has a window of its own.
            coEvery { refreshMonth(any(), any(), any(), any()) } throws CalendarElearningException(signInNeeded = true, refused)
            vm.pullToRefresh()
            expectNoEvents()
            assertThat(vm.syncStatus.value).isEqualTo(SyncStatus.Idle)
            cancelAndIgnoreRemainingEvents()
        }
    }

    @Test
    fun `refresh failure sets Failed without nuking data and emits RefreshFailed exactly once`() = runTest {
        val today = LocalDate.now(AppClock.clock)
        val current = YearMonth.from(today)
        val boom = IOException("offline")
        every { observeActiveAccount() } returns flowOf(account)
        every { observeDayEvents(any(), any()) } returns flowOf(Loadable.Loaded(emptyList()))
        every { observeMonthHydrated(any(), any()) } returns flowOf(true)
        every { observeCalendarCourseSpaces(any(), any()) } returns flowOf(CalendarCourseSpaces.Empty)
        every { observeMonthEvents(accountId, current.minusMonths(1)) } returns flowOf(Loadable.Loaded(emptyList()))
        every { observeMonthEvents(accountId, current.plusMonths(1)) } returns flowOf(Loadable.Loaded(emptyList()))
        every { observeMonthEvents(accountId, current) } returns
            flowOf(Loadable.Loaded(listOf(lesson("lesson_keep", today))))
        coEvery { isMonthFresh(any(), any(), any()) } returns false
        coEvery { refreshMonth(any(), any(), any(), any()) } throws boom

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
            observeCalendarTree = observeCalendarTree,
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
        coEvery { isMonthFresh(any(), any(), any()) } returns true
        val vm = viewModel()

        assertThat(vm.syncStatus.value).isEqualTo(SyncStatus.Idle)
    }

    @Test
    fun `selectDay in a different month realigns the month`() = runTest {
        val vm = viewModel()
        val target = LocalDate.now(AppClock.clock).plusMonths(2).withDayOfMonth(15)

        vm.selectDay(target)

        assertThat(vm.selectedDay.value).isEqualTo(target)
        assertThat(vm.selectedMonth.value).isEqualTo(YearMonth.from(target))
    }

    @Test
    fun `selectDay within the current month keeps the month untouched`() = runTest {
        val vm = viewModel()
        val current = YearMonth.from(LocalDate.now(AppClock.clock))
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
    fun `no active account renders an empty Loaded list instead of staying NotYetLoaded`() = runTest {
        every { observeActiveAccount() } returns flowOf(null)
        every { observeMonthEvents(any(), any()) } returns flowOf(Loadable.Loaded(emptyList()))
        every { observeDayEvents(any(), any()) } returns flowOf(Loadable.Loaded(emptyList()))
        every { observeMonthHydrated(any(), any()) } returns flowOf(true)
        every { observeCalendarCourseSpaces(any(), any()) } returns flowOf(CalendarCourseSpaces.Empty)
        coEvery { isMonthFresh(any(), any(), any()) } returns true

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
            observeCalendarTree = observeCalendarTree,
            updateCalendarSettings = updateCalendarSettings,
        )

        vm.events.test {
            assertThat(awaitItem()).isEqualTo(Loadable.Loaded(emptyList<CalendarEvent>()))
            cancelAndIgnoreRemainingEvents()
        }
    }

    private fun exam(id: String, date: LocalDate): CalendarEvent.Exam = CalendarEvent.Exam(
        id = CalendarEventId(id),
        scope = CalendarScope.Career(careerId),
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

    /** The lessons hidden, everything else shown. */
    private fun hidingLessons(): CalendarTree =
        treeOf(listOf(CalendarSettings(accountId, CalendarId.of(CalendarScope.Career(careerId), EventSource.LESSON).value, visible = false)))

    @Test
    fun `a hidden source leaves the views, the heat and the day list while liveEvent still finds it`() = runTest {
        val today = LocalDate.now(AppClock.clock)
        val current = YearMonth.from(today)
        val lesson = lesson("lesson_hidden", today)
        val exam = exam("exam_shown", today)
        val vm = viewModel()
        every { observeMonthEvents(accountId, current) } returns flowOf(Loadable.Loaded(listOf(lesson, exam)))
        every { observeDayEvents(accountId, today) } returns flowOf(Loadable.Loaded(listOf(lesson, exam)))
        tree.value = hidingLessons()
        val collector = UnconfinedTestDispatcher(testScheduler)
        backgroundScope.launch(collector) { vm.eventsByDay.collect {} }
        backgroundScope.launch(collector) { vm.dayEvents.collect {} }
        backgroundScope.launch(collector) { vm.events.collect {} }
        backgroundScope.launch(collector) { vm.allEvents.collect {} }
        backgroundScope.launch(collector) { vm.allDayEvents.collect {} }
        backgroundScope.launch(collector) { vm.anyHidden.collect {} }

        // Grouped on Dispatchers.Default, so it may not be there yet.
        assertThat(vm.eventsByDay.first { today in it }[today]).containsExactly(exam)
        assertThat(vm.dayEvents.value).isEqualTo(Loadable.Loaded(listOf(exam)))
        assertThat(vm.events.value).isEqualTo(Loadable.Loaded(listOf(exam)))
        // Two hours of exam alone; with the hidden lesson the day would be busier.
        assertThat(busyLevelOf(vm.eventsByDay.value[today].orEmpty())).isEqualTo(BusyLevel.LIGHT)
        assertThat(vm.liveEvent(lesson.id)).isEqualTo(lesson)
        assertThat(vm.anyHidden.value).isTrue()

        tree.value = treeOf()

        // eventsByDay is computed on Dispatchers.Default, so wait for it instead of reading it at once.
        assertThat(vm.eventsByDay.first { it[today].orEmpty().size == 2 }[today]).containsExactly(lesson, exam).inOrder()
        assertThat(vm.anyHidden.first { !it }).isFalse()
    }

    @Test
    fun `events wait for the folders so a hidden source never shows on first paint`() = runTest {
        val today = LocalDate.now(AppClock.clock)
        val lesson = lesson("lesson_hidden", today)
        val pending = MutableStateFlow<CalendarTree?>(null)
        every { observeCalendarTree() } returns pending.filterNotNull()
        val vm = viewModel()
        every { observeMonthEvents(accountId, YearMonth.from(today)) } returns flowOf(Loadable.Loaded(listOf(lesson)))
        every { observeDayEvents(accountId, today) } returns flowOf(Loadable.Loaded(listOf(lesson)))
        val collector = UnconfinedTestDispatcher(testScheduler)
        backgroundScope.launch(collector) { vm.eventsByDay.collect {} }
        backgroundScope.launch(collector) { vm.dayEvents.collect {} }

        assertThat(vm.eventsByDay.value).isEmpty()
        assertThat(vm.dayEvents.value).isEqualTo(Loadable.NotYetLoaded)

        pending.value = hidingLessons()

        assertThat(vm.eventsByDay.value[today]).isNull()
        assertThat(vm.dayEvents.value).isEqualTo(Loadable.Loaded(emptyList<CalendarEvent>()))
    }

    @Test
    fun `showCalendar makes the source visible again`() = runTest {
        val vm = viewModel()
        val lessons = CalendarId.of(CalendarScope.Career(careerId), EventSource.LESSON)

        vm.showCalendar(lessons)

        coVerify { updateCalendarSettings.setVisible(accountId, listOf(lessons), true) }
    }
}
