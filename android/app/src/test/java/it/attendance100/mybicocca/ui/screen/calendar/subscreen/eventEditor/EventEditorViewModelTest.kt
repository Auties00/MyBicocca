package it.attendance100.mybicocca.ui.screen.calendar.subscreen.eventEditor

import androidx.room.Room
import androidx.test.core.app.ApplicationProvider
import com.google.common.truth.Truth.assertThat
import io.mockk.every
import io.mockk.mockk
import it.attendance100.mybicocca.core.state.Loadable
import it.attendance100.mybicocca.core.time.AppClock
import it.attendance100.mybicocca.data.calendar.Occurrences
import it.attendance100.mybicocca.data.local.account.AccountEntity
import it.attendance100.mybicocca.data.local.account.MyBicoccaDatabase
import it.attendance100.mybicocca.data.local.calendar.user.RoomUserCalendarStorage
import it.attendance100.mybicocca.data.repository.RepositoryTestFixtures
import it.attendance100.mybicocca.data.repository.UserCalendarRepositoryImpl
import it.attendance100.mybicocca.domain.model.calendar.CalendarColorKey
import it.attendance100.mybicocca.domain.model.calendar.CalendarEvent
import it.attendance100.mybicocca.domain.model.calendar.CalendarEventId
import it.attendance100.mybicocca.domain.model.calendar.CalendarId
import it.attendance100.mybicocca.domain.model.calendar.CourseLink
import it.attendance100.mybicocca.domain.model.calendar.EventStatus
import it.attendance100.mybicocca.domain.model.calendar.UserEventSeries
import it.attendance100.mybicocca.domain.model.courseselection.CourseSelection
import it.attendance100.mybicocca.domain.model.courseselection.SelectedCourse
import it.attendance100.mybicocca.domain.model.transcript.TranscriptRow
import it.attendance100.mybicocca.domain.usecase.account.ObserveActiveAccountUseCase
import it.attendance100.mybicocca.domain.usecase.calendar.DeleteUserEventUseCase
import it.attendance100.mybicocca.domain.usecase.calendar.ExportUserEventUseCase
import it.attendance100.mybicocca.domain.usecase.calendar.GetUserEventUseCase
import it.attendance100.mybicocca.domain.usecase.calendar.ObserveCalendarCatalogUseCase
import it.attendance100.mybicocca.domain.usecase.calendar.SaveUserCalendarUseCase
import it.attendance100.mybicocca.domain.usecase.calendar.SaveUserEventUseCase
import it.attendance100.mybicocca.domain.usecase.courseselection.ObserveCourseSelectionUseCase
import it.attendance100.mybicocca.domain.usecase.transcript.ObserveTranscriptRowsUseCase
import it.attendance100.mybicocca.testing.MainDispatcherRule
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.filterNotNull
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.flowOf
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import kotlinx.coroutines.test.runTest
import org.junit.After
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.time.Clock
import java.time.DayOfWeek
import java.time.Instant
import java.time.LocalDate
import java.time.LocalTime
import java.time.ZoneOffset

/**
 * [EventEditorViewModel] over the real repository and an in-memory Room database: the draft and
 * when leaving asks first, what each kind of save writes, and the deletes of the detail.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class EventEditorViewModelTest {

    @get:Rule
    val mainDispatcherRule = MainDispatcherRule()

    private val account = RepositoryTestFixtures.account()
    private val accountId = account.id
    private lateinit var db: MyBicoccaDatabase
    private lateinit var storage: RoomUserCalendarStorage
    private lateinit var repository: UserCalendarRepositoryImpl
    private val selection = MutableStateFlow<CourseSelection?>(null)
    private val transcript = MutableStateFlow<Loadable<List<TranscriptRow>>>(Loadable.Loaded(emptyList()))
    private var ids = 0

    @Before
    fun setUp() = runBlocking {
        AppClock.clock = Clock.fixed(NOW, ZoneOffset.UTC)
        db = Room.inMemoryDatabaseBuilder(ApplicationProvider.getApplicationContext(), MyBicoccaDatabase::class.java)
            .allowMainThreadQueries()
            .build()
        db.accountDao().upsertAccount(accountRow())
        storage = RoomUserCalendarStorage(db.userCalendarDao())
        repository = UserCalendarRepositoryImpl(storage) { "row-${++ids}" }
    }

    @After
    fun tearDown() {
        db.close()
        AppClock.clock = Clock.systemDefaultZone()
    }

    private fun viewModel(): EventEditorViewModel {
        val observeActiveAccount: ObserveActiveAccountUseCase = mockk()
        every { observeActiveAccount() } returns flowOf(account)
        val observeSelection: ObserveCourseSelectionUseCase = mockk()
        every { observeSelection(any(), any()) } returns selection
        val observeTranscript: ObserveTranscriptRowsUseCase = mockk()
        every { observeTranscript(any()) } returns transcript
        return EventEditorViewModel(
            observeActiveAccount = observeActiveAccount,
            observeCalendarCatalog = ObserveCalendarCatalogUseCase(repository),
            observeCourseSelection = observeSelection,
            observeTranscriptRows = observeTranscript,
            getUserEvent = GetUserEventUseCase(repository),
            saveUserEvent = SaveUserEventUseCase(repository),
            deleteUserEvent = DeleteUserEventUseCase(repository),
            saveUserCalendar = SaveUserCalendarUseCase(repository),
            exportUserEvent = ExportUserEventUseCase(repository),
        ).also { vm -> vm.newId = { "event-${++ids}" } }
    }

    private suspend fun EventEditorViewModel.opened(request: EventEditorRequest, session: String = "page-1"): EventEditorState {
        open(session, request)
        return editor.filterNotNull().first { it.session == session }
    }

    private suspend fun EventEditorViewModel.saved(): SavedEvent {
        val result = CompletableDeferred<SavedEvent>()
        save(PERSONAL) { result.complete(it) }
        return result.await()
    }

    private suspend fun storedEvents() = storage.everything(accountId).events

    @Test
    fun `a new event is dirty once it says something and leaving it unsaved writes nothing`() = runTest {
        val vm = viewModel()
        val state = vm.opened(EventEditorRequest.New(MONDAY, startMinute = 14 * 60))

        assertThat(state.dirty).isFalse()
        assertThat(state.canSave).isFalse()
        assertThat(state.form.startTime).isEqualTo(LocalTime.of(14, 0))
        assertThat(state.form.endTime).isEqualTo(LocalTime.of(15, 0))

        vm.setTitle("Ripasso")
        assertThat(vm.editor.value!!.dirty).isTrue()
        assertThat(vm.editor.value!!.canSave).isTrue()

        vm.setTitle("")
        assertThat(vm.editor.value!!.dirty).isFalse()

        // Discarding is leaving the page: the next editor starts over and nothing was stored.
        vm.setTitle("Ripasso")
        val next = vm.opened(EventEditorRequest.New(MONDAY), session = "page-2")
        assertThat(next.form.title).isEmpty()
        assertThat(storedEvents()).isEmpty()
    }

    @Test
    fun `turning all-day off brings back the times and an end before the start cannot be saved`() = runTest {
        val vm = viewModel()
        vm.opened(EventEditorRequest.New(MONDAY, startMinute = 10 * 60))
        vm.setTitle("Lezione extra")

        vm.setAllDay(true)
        vm.setAllDay(false)
        assertThat(vm.editor.value!!.form.startTime).isEqualTo(LocalTime.of(10, 0))

        vm.setEnd(MONDAY, LocalTime.of(9, 0))
        assertThat(vm.editor.value!!.problems.endBeforeStart).isTrue()
        assertThat(vm.editor.value!!.canSave).isFalse()

        // Moving the start keeps the length, which an end before the start makes nothing at all.
        vm.setStart(MONDAY, LocalTime.of(8, 0))
        assertThat(vm.editor.value!!.form.endTime).isEqualTo(LocalTime.of(8, 0))
        assertThat(vm.editor.value!!.canSave).isTrue()
    }

    @Test
    fun `the first event of a student with no calendar creates Personale and goes in it`() = runTest {
        val vm = viewModel()
        val state = vm.opened(EventEditorRequest.New(MONDAY, startMinute = 17 * 60))
        assertThat(state.form.calendarId).isNull()

        vm.setTitle(" Studio ")
        val saved = vm.saved()

        val calendars = storage.calendars(accountId)
        assertThat(calendars.map { it.name }).containsExactly(PERSONAL)
        val event = storedEvents().single()
        assertThat(event.calendarId).isEqualTo(calendars.single().id)
        assertThat(event.title).isEqualTo("Studio")
        assertThat(event.uid).isEqualTo(UserEventSeries.uidFor(event.id))
        assertThat(saved).isEqualTo(SavedEvent(MONDAY, Occurrences.eventId(event.id, MONDAY), created = true))
        assertThat(vm.editor.value!!.dirty).isFalse()
    }

    @Test
    fun `a one-off that starts repeating keeps its occurrence id`() = runTest {
        val calendar = repository.createCalendar(accountId, "Studio", CalendarColorKey.BLUE)
        val oneOff = repository.upsertSeries(series("solo", calendar.id, MONDAY))
        val vm = viewModel()
        vm.opened(EventEditorRequest.Edit(oneOff.id, MONDAY, only = false))

        vm.setRepeat(RepeatPreset.WEEKLY)
        vm.toggleWeekday(DayOfWeek.WEDNESDAY)
        val saved = vm.saved()

        val stored = storage.event(accountId, oneOff.id)!!
        assertThat(stored.rrule).isEqualTo("FREQ=WEEKLY;BYDAY=MO,WE")
        assertThat(stored.sequence).isEqualTo(1)
        assertThat(saved.occurrenceId).isEqualTo(Occurrences.eventId(oneOff.id, MONDAY))
        assertThat(saved.created).isFalse()
    }

    @Test
    fun `a weekly repeat always falls on its start's weekday`() = runTest {
        val calendar = repository.createCalendar(accountId, "Studio", CalendarColorKey.BLUE)
        val oneOff = repository.upsertSeries(series("solo", calendar.id, MONDAY))
        val vm = viewModel()
        vm.opened(EventEditorRequest.Edit(oneOff.id, MONDAY, only = false))

        vm.setRepeat(RepeatPreset.WEEKLY)
        vm.toggleWeekday(DayOfWeek.WEDNESDAY)
        vm.toggleWeekday(DayOfWeek.MONDAY)
        assertThat(vm.editor.value!!.form.weekdays).containsExactly(DayOfWeek.MONDAY, DayOfWeek.WEDNESDAY)

        // Moved to a Tuesday, the event repeats on Tuesdays too.
        vm.setStart(MONDAY.plusDays(1), LocalTime.of(17, 0))
        vm.saved()

        assertThat(storage.event(accountId, oneOff.id)!!.rrule).isEqualTo("FREQ=WEEKLY;BYDAY=MO,TU,WE")
    }

    @Test
    fun `solo questo skips the day in the series and keeps the change as its own occurrence`() = runTest {
        val calendar = repository.createCalendar(accountId, "Studio", CalendarColorKey.BLUE)
        val weekly = repository.upsertSeries(series("weekly", calendar.id, MONDAY, rrule = "FREQ=WEEKLY"))
        val nextMonday = MONDAY.plusWeeks(1)
        val vm = viewModel()
        val state = vm.opened(EventEditorRequest.Edit(weekly.id, nextMonday, only = true))
        assertThat(state.onlyOccurrence).isTrue()
        assertThat(state.form.startDate).isEqualTo(nextMonday)

        vm.setTitle("Studio spostato")
        vm.setStart(nextMonday, LocalTime.of(18, 0))
        val saved = vm.saved()

        val master = storage.event(accountId, weekly.id)!!
        assertThat(master.exDates).containsExactly(nextMonday)
        assertThat(master.title).isEqualTo("Studio")
        val override = storage.overridesOf(accountId, weekly.id).single()
        assertThat(override.recurrenceDate).isEqualTo(nextMonday)
        assertThat(override.title).isEqualTo("Studio spostato")
        assertThat(override.startTime).isEqualTo(LocalTime.of(18, 0))
        assertThat(override.rrule).isNull()
        assertThat(saved.occurrenceId).isEqualTo(Occurrences.eventId(weekly.id, nextMonday))

        // Opened again on that day, the changed occurrence is edited as it is.
        val again = vm.opened(EventEditorRequest.Edit(override.id, nextMonday, only = true), session = "page-2")
        assertThat(again.target).isEqualTo(EditTarget.Occurrence(master, nextMonday, override))
        assertThat(again.form.title).isEqualTo("Studio spostato")
    }

    @Test
    fun `the whole series edited from a later occurrence shows that occurrence again`() = runTest {
        val calendar = repository.createCalendar(accountId, "Studio", CalendarColorKey.BLUE)
        val weekly = repository.upsertSeries(series("weekly", calendar.id, MONDAY, rrule = "FREQ=WEEKLY"))
        val later = MONDAY.plusWeeks(2)
        val vm = viewModel()
        val state = vm.opened(EventEditorRequest.Edit(weekly.id, later, only = false))
        assertThat(state.form.startDate).isEqualTo(MONDAY)

        vm.setTitle("Studio di gruppo")
        val saved = vm.saved()

        assertThat(saved).isEqualTo(SavedEvent(later, Occurrences.eventId(weekly.id, later), created = false))
        assertThat(storage.event(accountId, weekly.id)!!.title).isEqualTo("Studio di gruppo")
    }

    @Test
    fun `a duplicate opens as a new event worth asking about and saves a copy with its own uid`() = runTest {
        val calendar = repository.createCalendar(accountId, "Studio", CalendarColorKey.BLUE)
        val weekly = repository.upsertSeries(series("weekly", calendar.id, MONDAY, rrule = "FREQ=WEEKLY"))
        val vm = viewModel()
        val copyDay = MONDAY.plusWeeks(1)
        val state = vm.opened(EventEditorRequest.Duplicate(weekly.id, copyDay))

        assertThat(state.isNew).isTrue()
        assertThat(state.dirty).isTrue()
        assertThat(state.form.startDate).isEqualTo(copyDay)
        assertThat(state.form.repeat).isEqualTo(RepeatPreset.WEEKLY)
        assertThat(state.form.calendarId).isEqualTo(calendar.id)

        val saved = vm.saved()

        val copy = storedEvents().single { it.id != weekly.id }
        assertThat(copy.uid).isNotEqualTo(weekly.uid)
        assertThat(copy.startDate).isEqualTo(copyDay)
        assertThat(saved.created).isTrue()
        assertThat(vm.editor.value!!.dirty).isFalse()
    }

    @Test
    fun `deleting one occurrence skips its day, deleting the series removes it`() = runTest {
        val calendar = repository.createCalendar(accountId, "Studio", CalendarColorKey.BLUE)
        val weekly = repository.upsertSeries(series("weekly", calendar.id, MONDAY, rrule = "FREQ=WEEKLY"))
        val vm = viewModel()
        val day = MONDAY.plusWeeks(1)

        val one = CompletableDeferred<Unit>()
        vm.delete(occurrence(weekly, day), onlyThis = true, onDeleted = { one.complete(Unit) })
        one.await()
        assertThat(storage.event(accountId, weekly.id)!!.exDates).containsExactly(day)
        assertThat(storage.event(accountId, weekly.id)!!.deletedAt).isNull()

        val all = CompletableDeferred<Unit>()
        vm.delete(occurrence(weekly, MONDAY), onlyThis = false, onDeleted = { all.complete(Unit) })
        all.await()
        assertThat(storage.event(accountId, weekly.id)!!.deletedAt).isNotNull()
    }

    @Test
    fun `an event deleted while its editor was open cannot be saved over`() = runTest {
        val calendar = repository.createCalendar(accountId, "Studio", CalendarColorKey.BLUE)
        val oneOff = repository.upsertSeries(series("solo", calendar.id, MONDAY))
        val vm = viewModel()
        vm.opened(EventEditorRequest.Edit(oneOff.id, MONDAY, only = false))
        repository.deleteSeries(accountId, oneOff.id)

        vm.setTitle("Troppo tardi")
        vm.save(PERSONAL) { error("A deleted event was saved") }
        val failed = vm.editor.first { it?.saveError != null }!!

        assertThat(failed.saving).isFalse()
        assertThat(failed.dirty).isTrue()
    }

    @Test
    fun `a changed occurrence imported without its series is edited on its own`() = runTest {
        val calendar = repository.createCalendar(accountId, "Inviti", CalendarColorKey.BLUE)
        val moved = repository.upsertSeries(
            series("moved", calendar.id, MONDAY).copy(uid = "meeting@example.com", recurrenceDate = MONDAY.minusDays(1)),
        )
        val vm = viewModel()
        val state = vm.opened(EventEditorRequest.Edit(moved.id, MONDAY, only = false))
        assertThat(state.onlyOccurrence).isTrue()
        assertThat(state.form.title).isEqualTo("Studio")

        vm.setTitle("Riunione")
        val saved = vm.saved()

        val stored = storage.event(accountId, moved.id)!!
        assertThat(stored.title).isEqualTo("Riunione")
        assertThat(stored.uid).isEqualTo("meeting@example.com")
        assertThat(stored.recurrenceDate).isEqualTo(MONDAY.minusDays(1))
        assertThat(saved.occurrenceId).isEqualTo(Occurrences.eventId(moved.id, MONDAY))
    }

    @Test
    fun `an event that is gone closes its editor`() = runTest {
        val vm = viewModel()
        vm.open("page-1", EventEditorRequest.Edit("missing", MONDAY, only = false))

        assertThat(vm.missing.first { it != null }).isEqualTo("page-1")
    }

    @Test
    fun `the courses offered are the selected ones, named from the transcript`() = runTest {
        selection.value = CourseSelection(listOf(SelectedCourse("E3101Q107"), SelectedCourse("E3101Q999")))
        transcript.value = Loadable.Loaded(
            listOf(
                transcriptRow("E3101Q107", "ALGORITMI E STRUTTURE DATI"),
                transcriptRow("E3101Q108", "ANALISI MATEMATICA"),
            ),
        )
        val vm = viewModel()
        backgroundScope.launch(UnconfinedTestDispatcher(testScheduler)) { vm.courses.collect {} }

        assertThat(vm.courses.value).containsExactly(CourseLink("E3101Q107", "ALGORITMI E STRUTTURE DATI"))
    }

    private fun series(id: String, calendarId: CalendarId, day: LocalDate, rrule: String? = null) = UserEventSeries(
        accountId = accountId,
        id = id,
        calendarId = calendarId,
        uid = "",
        title = "Studio",
        startDate = day,
        endDate = day,
        allDay = false,
        startTime = LocalTime.of(17, 0),
        endTime = LocalTime.of(19, 0),
        rrule = rrule,
        createdAt = NOW,
        updatedAt = NOW,
    )

    private fun occurrence(series: UserEventSeries, day: LocalDate): CalendarEvent.UserEvent {
        val id = Occurrences.eventId(series.id, day)
        return CalendarEvent.UserEvent(
            id = id,
            careerId = RepositoryTestFixtures.careerId,
            date = day,
            start = series.startTime!!,
            end = series.endTime!!,
            title = series.title,
            shortLabel = null,
            location = null,
            status = EventStatus.CONFIRMED,
            notes = null,
            activityCode = null,
            calendarId = series.calendarId,
            seriesId = series.id,
            rowId = series.id,
            occurrenceId = CalendarEventId(id.value),
            occurrenceDate = day,
            allDay = false,
            recurring = series.rrule != null,
            continuesBefore = false,
            continuesAfter = false,
            firstDate = day,
            lastDate = day,
            startTime = series.startTime,
            endTime = series.endTime,
            url = null,
            courseName = null,
        )
    }

    private fun transcriptRow(code: String, name: String) = mockk<TranscriptRow> {
        every { activityCode } returns code
        every { activityName } returns name
        every { inStudyPlan } returns true
        every { passed } returns false
    }

    private fun accountRow() = AccountEntity(
        id = accountId.value,
        username = account.username,
        displayName = account.displayName,
        recordUserId = "record",
        personId = 1L,
        fiscalCode = null,
        selectedCareerId = 1L,
        lmsUserId = 1,
        lmsUsername = "student",
        lmsLocale = "it",
        lmsIsSiteAdmin = false,
        lmsMaxUploadBytes = 0L,
        lmsStorageQuotaBytes = 0L,
        createdAtEpochMillis = 0L,
        lastUsedAtEpochMillis = 0L,
        lastSyncedAtEpochMillis = 0L,
    )

    private companion object {
        val NOW: Instant = Instant.parse("2026-12-04T10:00:00Z")
        val MONDAY: LocalDate = LocalDate.of(2026, 12, 7)
        const val PERSONAL = "Personale"
    }
}
