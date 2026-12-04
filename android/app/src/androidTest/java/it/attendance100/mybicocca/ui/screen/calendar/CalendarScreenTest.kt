package it.attendance100.mybicocca.ui.screen.calendar

import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.verticalScroll
import androidx.compose.ui.Modifier
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.lifecycle.SavedStateHandle
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import com.google.common.truth.Truth.assertThat
import io.mockk.coEvery
import io.mockk.every
import io.mockk.mockk
import io.mockk.verify
import it.attendance100.mybicocca.R
import it.attendance100.mybicocca.core.state.Loadable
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
import it.attendance100.mybicocca.domain.model.calendar.UserCalendar
import it.attendance100.mybicocca.domain.model.calendar.EventLocation
import it.attendance100.mybicocca.domain.model.calendar.EventStatus
import it.attendance100.mybicocca.domain.model.career.Career
import it.attendance100.mybicocca.domain.model.career.CareerId
import it.attendance100.mybicocca.domain.model.career.CareerStatus
import it.attendance100.mybicocca.domain.model.elearning.course.CourseId
import it.attendance100.mybicocca.domain.model.elearning.course.EnrolledCourse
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
import it.attendance100.mybicocca.testing.setBicoccaContent
import it.attendance100.mybicocca.ui.component.modal.SheetHeaderSpec
import it.attendance100.mybicocca.ui.component.modal.SheetPage
import it.attendance100.mybicocca.ui.screen.calendar.state.CalendarViewMode
import it.attendance100.mybicocca.ui.screen.calendar.subscreen.eventDetail.EventDetailContent
import it.attendance100.mybicocca.ui.screen.calendar.subscreen.eventDetail.EventDetailPage
import it.attendance100.mybicocca.ui.screen.calendar.subscreen.eventDetail.eventDetailHeader
import it.attendance100.mybicocca.ui.screen.calendar.theme.ProvideEventPalette
import kotlinx.coroutines.flow.flowOf
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import java.io.IOException
import java.time.Instant
import java.time.LocalDate
import java.time.LocalTime
import java.time.YearMonth

/**
 * Compose-level coverage for the calendar tab. The screen is driven by a real
 * [CalendarViewModel] over MockK-faked use cases (the same construction as
 * [CalendarViewModelTest]), so each data/sync state can be staged and the resulting state
 * marker asserted; the event detail body is exercised directly as the stateless composable
 * [EventDetailContent] it is, without the shell's modal sheet so the action click lands
 * synchronously. Tests anchor on [CalendarTestTags] and render under [setBicoccaContent], which
 * installs the app-wide CompositionLocals the screen reads (haptics, snackbar, device type)
 * over the production theme.
 *
 * The pull-to-refresh spinner pinned during the initial fetch is owned by `PullToRefreshBox`
 * and carries no tag seam, so the initial-loading case is asserted through its observable
 * surface — the content branch renders the empty calendar while no error replaces it.
 */
@RunWith(AndroidJUnit4::class)
class CalendarScreenTest {

    @get:Rule
    val compose = createComposeRule()

    private val careerId = CareerId(101L)

    private val account = Account(
        id = AccountId("acc-1"),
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

    private val observeActiveAccount: ObserveActiveAccountUseCase = mockk()
    private val observeMonthEvents: ObserveMonthEventsUseCase = mockk()
    private val observeDayEvents: ObserveDayEventsUseCase = mockk()
    private val observeMonthHydrated: ObserveMonthHydratedUseCase = mockk()
    private val isMonthFresh: IsCalendarMonthFreshUseCase = mockk()
    private val refreshMonth: RefreshCalendarMonthUseCase = mockk(relaxed = true)
    private val prefetchAdjacent: PrefetchAdjacentMonthsUseCase = mockk(relaxed = true)
    private val observeCalendarCourseSpaces: ObserveCalendarCourseSpacesUseCase = mockk()
    private val observeCalendarCatalog: ObserveCalendarCatalogUseCase = mockk()
    private val updateCalendarSettings: UpdateCalendarSettingsUseCase = mockk(relaxed = true)

    init {
        every { observeCalendarCatalog(any()) } returns flowOf(CalendarCatalog(emptyList(), emptyList()))
    }

    private fun viewModel(): CalendarViewModel {
        every { observeActiveAccount() } returns flowOf(account)
        every { observeMonthEvents(any(), any()) } returns flowOf(Loadable.Loaded(emptyList()))
        every { observeDayEvents(any(), any()) } returns flowOf(Loadable.Loaded(emptyList()))
        every { observeMonthHydrated(any(), any()) } returns flowOf(true)
        every { observeCalendarCourseSpaces(any(), any()) } returns flowOf(CalendarCourseSpaces.Empty)
        coEvery { isMonthFresh(any(), any()) } returns true
        return CalendarViewModel(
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
    }

    private fun setScreen(vm: CalendarViewModel) {
        compose.setBicoccaContent {
            CalendarScreen(
                isActive = false,
                bottomNavBarPadding = PaddingValues(),
                viewModel = vm,
            )
        }
    }

    private fun lesson(
        id: String,
        date: LocalDate = LocalDate.now(),
        status: EventStatus = EventStatus.CONFIRMED,
        teachers: List<String> = listOf("Prof Bianchi"),
        location: EventLocation? = EventLocation(room = "U6-15", building = "U6"),
    ): CalendarEvent.Lesson = CalendarEvent.Lesson(
        id = CalendarEventId(id),
        careerId = careerId,
        date = date,
        start = LocalTime.of(9, 0),
        end = LocalTime.of(11, 0),
        title = "Algoritmi e Strutture Dati",
        shortLabel = "ASD",
        location = location,
        status = status,
        notes = null,
        activityCode = "E3101Q123",
        subjectCode = "EC1",
        teachers = teachers,
        cfu = 6,
    )

    private fun course(id: Int): EnrolledCourse = mockk(relaxed = true) {
        every { this@mockk.id } returns CourseId(id)
    }

    @Test
    fun loaded_calendar_shows_the_content_branch_and_no_error() {
        setScreen(viewModel())
        compose.waitForIdle()

        compose.onNodeWithTag(CalendarTestTags.ROOT).assertIsDisplayed()
        compose.onNodeWithTag(CalendarTestTags.STATE_CONTENT).assertIsDisplayed()
        assertThat(
            compose.onAllNodesWithTag(CalendarTestTags.STATE_ERROR).fetchSemanticsNodes(),
        ).isEmpty()
    }

    @Test
    fun initial_fetch_keeps_the_content_branch_with_no_error_while_the_month_is_not_yet_hydrated() {
        every { observeActiveAccount() } returns flowOf(account)
        every { observeMonthEvents(any(), any()) } returns flowOf(Loadable.Loaded(emptyList()))
        every { observeDayEvents(any(), any()) } returns flowOf(Loadable.Loaded(emptyList()))
        every { observeMonthHydrated(any(), any()) } returns flowOf(false)
        every { observeCalendarCourseSpaces(any(), any()) } returns flowOf(CalendarCourseSpaces.Empty)
        coEvery { isMonthFresh(any(), any()) } returns false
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

        setScreen(vm)
        compose.waitForIdle()

        assertThat(vm.initialLoading.value).isTrue()
        compose.onNodeWithTag(CalendarTestTags.STATE_CONTENT).assertIsDisplayed()
        assertThat(
            compose.onAllNodesWithTag(CalendarTestTags.STATE_ERROR).fetchSemanticsNodes(),
        ).isEmpty()
    }

    @Test
    fun a_failed_sync_of_a_month_never_loaded_replaces_the_calendar_with_the_error_state() {
        val vm = failingViewModel(hydrated = false)

        setScreen(vm)
        compose.waitForIdle()

        compose.onNodeWithTag(CalendarTestTags.STATE_ERROR).assertIsDisplayed()
        assertThat(
            compose.onAllNodesWithTag(CalendarTestTags.STATE_CONTENT).fetchSemanticsNodes(),
        ).isEmpty()
    }

    /** A month that synced before keeps its cached events; the failure goes to a snackbar. */
    @Test
    fun a_failed_sync_of_a_loaded_month_keeps_the_calendar() {
        val vm = failingViewModel(hydrated = true)

        setScreen(vm)
        compose.waitForIdle()

        compose.onNodeWithTag(CalendarTestTags.STATE_CONTENT).assertIsDisplayed()
        assertThat(
            compose.onAllNodesWithTag(CalendarTestTags.STATE_ERROR).fetchSemanticsNodes(),
        ).isEmpty()
    }

    private fun failingViewModel(hydrated: Boolean): CalendarViewModel {
        every { observeActiveAccount() } returns flowOf(account)
        every { observeMonthEvents(any(), any()) } returns flowOf(Loadable.Loaded(emptyList()))
        every { observeDayEvents(any(), any()) } returns flowOf(Loadable.Loaded(emptyList()))
        every { observeMonthHydrated(any(), any()) } returns flowOf(hydrated)
        every { observeCalendarCourseSpaces(any(), any()) } returns flowOf(CalendarCourseSpaces.Empty)
        coEvery { isMonthFresh(any(), any()) } returns false
        coEvery { refreshMonth(any(), any(), any()) } throws IOException("offline")
        return CalendarViewModel(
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
    }

    @Test
    fun tapping_the_week_segment_switches_the_view_mode() {
        val vm = viewModel()
        setScreen(vm)
        compose.waitForIdle()

        compose.onNodeWithTag(CalendarTestTags.segment(CalendarViewMode.WEEK)).performClick()
        compose.waitForIdle()

        assertThat(vm.viewMode.value).isEqualTo(CalendarViewMode.WEEK)
        compose.onNodeWithTag(CalendarTestTags.STATE_CONTENT).assertIsDisplayed()
    }

    @Test
    fun event_detail_page_renders_the_event_title_and_kind_label() {
        val event = lesson("lesson_1")
        var header: SheetHeaderSpec? = null
        compose.setBicoccaContent {
            val spec = eventDetailHeader(event).also { header = it }
            SheetPage(header = spec) {
                EventDetailPage(
                    event = event,
                    elearningCourses = emptyList(),
                    onOpenCourse = mockk(relaxed = true),
                    onOpenAssignment = mockk(relaxed = true),
                    onOpenReservation = mockk(relaxed = true),
                )
            }
        }
        compose.waitForIdle()

        val spec = checkNotNull(header)
        assertThat(spec.title).isEqualTo(event.title)
        compose.onNodeWithText(spec.title).assertIsDisplayed()
        compose.onNodeWithText(checkNotNull(spec.subtitle).toString()).assertIsDisplayed()
        compose.onNodeWithTag(CalendarTestTags.EVENT_CONTENT).assertIsDisplayed()
    }

    @Test
    fun tapping_the_lesson_primary_action_opens_the_matching_elearning_course() {
        val onOpenCourse: (CourseId) -> Unit = mockk(relaxed = true)
        compose.setBicoccaContent {
            Column(modifier = Modifier.fillMaxSize().verticalScroll(rememberScrollState())) {
                EventDetailContent(
                    event = lesson("lesson_2"),
                    elearningCourses = listOf(course(42)),
                    onOpenCourse = onOpenCourse,
                    onPickCourseSpace = mockk(relaxed = true),
                    onOpenAssignment = mockk(relaxed = true),
                    onOpenReservation = mockk(relaxed = true),
                )
            }
        }

        compose.waitUntil(timeoutMillis = 5000) {
            compose.onAllNodesWithTag(CalendarTestTags.EVENT_PRIMARY_ACTION)
                .fetchSemanticsNodes().isNotEmpty()
        }

        compose.onNodeWithTag(CalendarTestTags.EVENT_PRIMARY_ACTION).performScrollTo().performClick()
        compose.waitForIdle()

        verify { onOpenCourse(CourseId(42)) }
    }

    @Test
    fun tapping_the_lesson_primary_action_with_several_spaces_opens_the_space_picker() {
        val onOpenCourse: (CourseId) -> Unit = mockk(relaxed = true)
        val onPickCourseSpace: (CalendarEvent) -> Unit = mockk(relaxed = true)
        compose.setBicoccaContent {
            Column(modifier = Modifier.fillMaxSize().verticalScroll(rememberScrollState())) {
                EventDetailContent(
                    event = lesson("lesson_3"),
                    elearningCourses = listOf(course(42), course(43)),
                    onOpenCourse = onOpenCourse,
                    onPickCourseSpace = onPickCourseSpace,
                    onOpenAssignment = mockk(relaxed = true),
                    onOpenReservation = mockk(relaxed = true),
                )
            }
        }

        compose.waitUntil(timeoutMillis = 5000) {
            compose.onAllNodesWithTag(CalendarTestTags.EVENT_PRIMARY_ACTION)
                .fetchSemanticsNodes().isNotEmpty()
        }

        compose.onNodeWithTag(CalendarTestTags.EVENT_PRIMARY_ACTION).performScrollTo().performClick()
        compose.waitForIdle()

        verify { onPickCourseSpace(match { it.activityCode == "E3101Q123" }) }
        verify(exactly = 0) { onOpenCourse(any()) }
    }

    private fun studySession(id: String, allDay: Boolean): CalendarEvent.UserEvent = CalendarEvent.UserEvent(
        id = CalendarEventId(id),
        careerId = CareerId(101L),
        date = LocalDate.now(),
        start = if (allDay) LocalTime.MIN else LocalTime.of(17, 0),
        end = if (allDay) LocalTime.MAX else LocalTime.of(19, 0),
        title = "Consegna tesina",
        shortLabel = "CT",
        location = null,
        status = EventStatus.CONFIRMED,
        notes = "Capitolo 3",
        activityCode = null,
        calendarId = studyCalendar,
        seriesId = "s1",
        rowId = "s1",
        occurrenceId = CalendarEventId(id),
        occurrenceDate = LocalDate.now(),
        allDay = allDay,
        recurring = false,
        continuesBefore = false,
        continuesAfter = false,
        firstDate = LocalDate.now(),
        lastDate = LocalDate.now(),
        startTime = if (allDay) null else LocalTime.of(17, 0),
        endTime = if (allDay) null else LocalTime.of(19, 0),
        url = null,
        courseName = null,
    )

    private val studyCalendar = CalendarId("4f1c2a9e-5d1b-4c8e-9a51-2b7d0c3e6f10")

    private fun catalogHidingStudy(): CalendarCatalog = CalendarCatalog.resolve(
        accountId = AccountId("acc-1"),
        calendars = listOf(
            UserCalendar(
                accountId = AccountId("acc-1"),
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
        settings = listOf(CalendarSettings(AccountId("acc-1"), studyCalendar, visible = false)),
        folders = emptyList(),
    )

    @Test
    fun an_event_of_a_hidden_calendar_offers_to_show_it_again() {
        val onShowCalendar: (CalendarEvent) -> Unit = mockk(relaxed = true)
        val event = studySession("user_s1_20260618", allDay = false)
        compose.setBicoccaContent {
            ProvideEventPalette(catalog = catalogHidingStudy()) {
                Column(modifier = Modifier.fillMaxSize().verticalScroll(rememberScrollState())) {
                    EventDetailContent(
                        event = event,
                        elearningCourses = emptyList(),
                        onOpenCourse = mockk(relaxed = true),
                        onPickCourseSpace = mockk(relaxed = true),
                        onOpenAssignment = mockk(relaxed = true),
                        onOpenReservation = mockk(relaxed = true),
                        onShowCalendar = onShowCalendar,
                    )
                }
            }
        }
        compose.waitForIdle()

        compose.onNodeWithTag(CalendarTestTags.EVENT_HIDDEN_CALENDAR).assertIsDisplayed()
        compose.onNodeWithText("Studio").assertIsDisplayed()
        compose.onNodeWithText("Capitolo 3").assertIsDisplayed()
        compose.onNodeWithText(InstrumentationRegistry.getInstrumentation().targetContext.getString(R.string.event_detail_show_calendar))
            .performClick()

        verify { onShowCalendar(event) }
    }

    @Test
    fun all_day_events_sit_in_the_strip_above_the_timeline() {
        val today = LocalDate.now()
        val vm = viewModel()
        every { observeMonthEvents(any(), YearMonth.from(today)) } returns flowOf(
            Loadable.Loaded(listOf(studySession("user_s1_${today.toString().replace("-", "")}", allDay = true))),
        )
        setScreen(vm)
        compose.waitForIdle()

        // Every day page of the pager keeps the strip; only today's holds the event.
        assertThat(compose.onAllNodesWithTag(CalendarTestTags.ALL_DAY_STRIP).fetchSemanticsNodes()).isNotEmpty()
        compose.onNodeWithText("Consegna tesina").assertIsDisplayed()
    }
}
