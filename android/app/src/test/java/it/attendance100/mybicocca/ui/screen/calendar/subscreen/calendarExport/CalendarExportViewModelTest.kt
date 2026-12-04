package it.attendance100.mybicocca.ui.screen.calendar.subscreen.calendarExport

import androidx.room.Room
import androidx.test.core.app.ApplicationProvider
import com.google.common.truth.Truth.assertThat
import io.mockk.coEvery
import io.mockk.every
import io.mockk.mockk
import it.attendance100.mybicocca.core.state.Loadable
import it.attendance100.mybicocca.core.time.AppClock
import it.attendance100.mybicocca.data.calendar.StoredChanges
import it.attendance100.mybicocca.data.calendar.bundle.BundleDecodeResult
import it.attendance100.mybicocca.data.calendar.bundle.BundleEvent
import it.attendance100.mybicocca.data.calendar.bundle.CalendarBundleCodec
import it.attendance100.mybicocca.data.calendar.bundle.toDomain
import it.attendance100.mybicocca.data.calendar.ics.IcsWriter
import it.attendance100.mybicocca.data.local.account.AccountEntity
import it.attendance100.mybicocca.data.local.account.MyBicoccaDatabase
import it.attendance100.mybicocca.data.local.calendar.user.RoomUserCalendarStorage
import it.attendance100.mybicocca.data.repository.RepositoryTestFixtures
import it.attendance100.mybicocca.data.repository.UserCalendarRepositoryImpl
import it.attendance100.mybicocca.domain.model.calendar.CalendarColorKey
import it.attendance100.mybicocca.domain.model.calendar.CalendarEvent
import it.attendance100.mybicocca.domain.model.calendar.CalendarEventId
import it.attendance100.mybicocca.domain.model.calendar.CalendarId
import it.attendance100.mybicocca.domain.model.calendar.CalendarKind
import it.attendance100.mybicocca.domain.model.calendar.CalendarSettings
import it.attendance100.mybicocca.domain.model.calendar.EventStatus
import it.attendance100.mybicocca.domain.model.calendar.ExportedFile
import it.attendance100.mybicocca.domain.model.calendar.SystemCalendar
import it.attendance100.mybicocca.domain.model.calendar.UserCalendar
import it.attendance100.mybicocca.domain.repository.CalendarRepository
import it.attendance100.mybicocca.domain.usecase.account.ObserveActiveAccountUseCase
import it.attendance100.mybicocca.domain.usecase.calendar.DeleteUserCalendarUseCase
import it.attendance100.mybicocca.domain.usecase.calendar.ExportCalendarsUseCase
import it.attendance100.mybicocca.domain.usecase.calendar.ObserveCalendarCatalogUseCase
import it.attendance100.mybicocca.testing.Fixtures
import it.attendance100.mybicocca.testing.MainDispatcherRule
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.flow.filterNotNull
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.flowOf
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.Serializable
import org.junit.After
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.io.IOException
import java.time.Clock
import java.time.Instant
import java.time.LocalDate
import java.time.LocalTime
import java.time.YearMonth
import java.time.ZoneOffset

/**
 * [CalendarExportViewModel] over the real repository and an in-memory Room database: the files it
 * makes hold what the shared writer fixtures hold, and a snapshot of lessons says which months it
 * could not bring up to date.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class CalendarExportViewModelTest {

    @get:Rule
    val mainDispatcherRule = MainDispatcherRule()

    @Serializable
    private data class FixtureCalendar(val name: String, val colorKey: String?)

    @Serializable
    private data class ExportCase(val dtstamp: String, val calendar: FixtureCalendar, val events: List<BundleEvent>)

    private val account = RepositoryTestFixtures.account()
    private val accountId = account.id
    private val case = Fixtures.decode<ExportCase>("calendar/ics-export/personal.json")
    private val events = case.events.map { it.toDomain(accountId) }
    private val calendarId = events.first().calendarId
    private lateinit var db: MyBicoccaDatabase
    private lateinit var repository: UserCalendarRepositoryImpl
    private val failingMonths = mutableSetOf<YearMonth>()

    @Before
    fun setUp() = runBlocking {
        AppClock.clock = Clock.fixed(Instant.parse(case.dtstamp), ZoneOffset.UTC)
        db = Room.inMemoryDatabaseBuilder(ApplicationProvider.getApplicationContext(), MyBicoccaDatabase::class.java)
            .allowMainThreadQueries()
            .build()
        db.accountDao().upsertAccount(
            AccountEntity(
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
            ),
        )
        val storage = RoomUserCalendarStorage(db.userCalendarDao())
        val created = Instant.parse("2026-09-28T08:00:00Z")
        storage.apply(
            accountId,
            StoredChanges(
                calendars = listOf(
                    UserCalendar(accountId, calendarId, CalendarKind.LOCAL, case.calendar.name, null, null, null, created, created, null),
                ),
                settings = listOf(CalendarSettings(accountId, calendarId, CalendarColorKey.fromKey(case.calendar.colorKey))),
                events = events,
            ),
        )
        repository = UserCalendarRepositoryImpl(storage)
    }

    @After
    fun tearDown() {
        db.close()
        AppClock.clock = Clock.systemDefaultZone()
    }

    private fun viewModel(): CalendarExportViewModel {
        val observeActiveAccount: ObserveActiveAccountUseCase = mockk()
        every { observeActiveAccount() } returns flowOf(account)
        val calendars: CalendarRepository = mockk()
        every { calendars.observeMonth(any(), any()) } answers {
            val month = secondArg<YearMonth>()
            flowOf(Loadable.Loaded(listOf(lesson(month.atDay(7)), lesson(month.atDay(14)).copy(status = EventStatus.CANCELLED))))
        }
        coEvery { calendars.refreshMonth(any(), any(), any()) } answers {
            if (secondArg<YearMonth>() in failingMonths) throw IOException("EasyStaff is down")
        }
        return CalendarExportViewModel(
            observeActiveAccount = observeActiveAccount,
            observeCalendarCatalog = ObserveCalendarCatalogUseCase(repository),
            exportCalendars = ExportCalendarsUseCase(repository, calendars),
            deleteUserCalendar = DeleteUserCalendarUseCase(repository),
        )
    }

    private suspend fun CalendarExportViewModel.opened(ids: List<CalendarId>, backup: Boolean = false): CalendarExportState {
        open("page-1", ids, backup)
        catalog.filterNotNull().first()
        return state.filterNotNull().first { it.selected.isNotEmpty() || backup }
    }

    private suspend fun CalendarExportViewModel.files(): List<ExportedFile> {
        val result = CompletableDeferred<List<ExportedFile>>()
        export(NAMES) { result.complete(it) }
        return result.await()
    }

    @Test
    fun `a calendar exports as the writer fixture, its events in date order`() = runTest {
        val vm = viewModel()
        vm.opened(listOf(calendarId))
        val file = vm.files().single()

        assertThat(file.fileName).isEqualTo("Studio.ics")
        assertThat(file.mimeType).isEqualTo(ExportedFile.ICS_MIME_TYPE)
        val ordered = events.sortedWith(compareBy({ it.startDate }, { it.startTime }, { it.recurrenceDate != null }, { it.id }))
        val expected = IcsWriter.write(case.calendar.name, CalendarColorKey.TEAL, ordered, Instant.parse(case.dtstamp))
        assertThat(file.bytes.toString(Charsets.UTF_8)).isEqualTo(expected)
        // The same lines as the fixture, which lists the events in the order they were written.
        val fixture = Fixtures.bytes("calendar/ics-export/personal.ics").toString(Charsets.UTF_8)
        assertThat(expected.split("\r\n").sorted()).isEqualTo(fixture.split("\r\n").sorted())
    }

    @Test
    fun `a backup holds every calendar, its settings and its events`() = runTest {
        val vm = viewModel()
        vm.opened(emptyList(), backup = true)
        val file = vm.files().single()

        assertThat(file.fileName).isEqualTo("mybicocca-backup-2026-12-04.mybicocca.json")
        val decoded = CalendarBundleCodec.decode(file.bytes) as BundleDecodeResult.Decoded
        assertThat(decoded.bundle.purpose).isEqualTo("backup")
        assertThat(decoded.bundle.calendars.map { it.name }).containsExactly("Studio")
        assertThat(decoded.bundle.settings.single().colorKey).isEqualTo("teal")
        assertThat(decoded.bundle.events.map { it.toDomain(accountId) }).containsExactlyElementsIn(events)
    }

    @Test
    fun `lessons and exams export as a snapshot, and months that failed are said first`() = runTest {
        val vm = viewModel()
        val today = LocalDate.parse("2026-12-04")
        failingMonths += YearMonth.of(2027, 1)
        vm.opened(listOf(SystemCalendar.LESSONS.id))

        val partial = CompletableDeferred<List<ExportedFile>>()
        vm.export(NAMES) { partial.complete(it) }
        val shown = vm.state.filterNotNull().first { it.partial != null }
        assertThat(shown.failedMonths).containsExactly(YearMonth.of(2027, 1))
        assertThat(partial.isCompleted).isFalse()

        // Exporting again hands over what could be loaded.
        val file = vm.files().single()
        val text = file.bytes.toString(Charsets.UTF_8)
        assertThat(file.fileName).isEqualTo("Lezioni.ics")
        assertThat(text).contains("UID:lesson_${today.plusDays(3)}@mybicocca")
        assertThat(text).contains("SEQUENCE:${IcsWriter.snapshotSequence(Instant.parse(case.dtstamp))}")
        assertThat(text).contains("STATUS:CANCELLED")
        // From today to the end of February, the semester's exam session included.
        assertThat(text).contains("UID:lesson_2027-02-07@mybicocca")
        assertThat(text).doesNotContain("2027-03")
    }

    @Test
    fun `several calendars can go in a single file`() = runTest {
        val vm = viewModel()
        vm.opened(listOf(calendarId, SystemCalendar.LESSONS.id))
        vm.setSingle(true)
        val file = vm.files().single()
        val text = file.bytes.toString(Charsets.UTF_8)

        assertThat(file.fileName).isEqualTo("MyBicocca.ics")
        assertThat(text).contains("X-WR-CALNAME:MyBicocca")
        assertThat(text).contains(events.first().uid)
        assertThat(text).contains("@mybicocca\r\n")
        assertThat(text).doesNotContain("X-APPLE-CALENDAR-COLOR")
    }

    @Test
    fun `files of the same name are numbered`() = runTest {
        val vm = viewModel()
        vm.opened(listOf(calendarId, SystemCalendar.LESSONS.id))
        val files = CompletableDeferred<List<ExportedFile>>()
        vm.export(NAMES.copy(system = mapOf(SystemCalendar.LESSONS to "Studio"))) { files.complete(it) }

        assertThat(files.await().map { it.fileName }).containsExactly("Studio.ics", "Studio (2).ics")
    }

    private fun lesson(date: LocalDate) = CalendarEvent.Lesson(
        id = CalendarEventId("lesson_$date"),
        careerId = RepositoryTestFixtures.careerId,
        date = date,
        start = LocalTime.of(10, 30),
        end = LocalTime.of(12, 30),
        title = "BASI DI DATI",
        shortLabel = null,
        location = null,
        status = EventStatus.CONFIRMED,
        notes = null,
        activityCode = null,
        subjectCode = null,
        teachers = emptyList(),
        cfu = null,
    )

    private companion object {
        val NAMES = ExportNames(
            single = "MyBicocca",
            system = mapOf(SystemCalendar.LESSONS to "Lezioni", SystemCalendar.EXAMS to "Esami"),
            examNote = "Esse3 non indica la durata della prova.",
        )
    }
}
