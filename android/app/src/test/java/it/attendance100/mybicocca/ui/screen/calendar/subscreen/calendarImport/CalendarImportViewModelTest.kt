package it.attendance100.mybicocca.ui.screen.calendar.subscreen.calendarImport

import androidx.room.Room
import androidx.test.core.app.ApplicationProvider
import com.google.common.truth.Truth.assertThat
import io.mockk.coEvery
import io.mockk.every
import io.mockk.mockk
import it.attendance100.mybicocca.core.state.Loadable
import it.attendance100.mybicocca.core.time.AppClock
import it.attendance100.mybicocca.data.local.account.AccountEntity
import it.attendance100.mybicocca.data.local.account.MyBicoccaDatabase
import it.attendance100.mybicocca.data.local.calendar.user.RoomUserCalendarStorage
import it.attendance100.mybicocca.data.repository.DeepLinkRepositoryImpl
import it.attendance100.mybicocca.data.repository.RepositoryTestFixtures
import it.attendance100.mybicocca.data.repository.UserCalendarRepositoryImpl
import it.attendance100.mybicocca.domain.model.account.AccountId
import it.attendance100.mybicocca.domain.model.calendar.BundleImportMode
import it.attendance100.mybicocca.domain.model.calendar.BundlePreview
import it.attendance100.mybicocca.domain.model.calendar.BundlePurpose
import it.attendance100.mybicocca.domain.model.calendar.CalendarEvent
import it.attendance100.mybicocca.domain.model.calendar.CalendarEventId
import it.attendance100.mybicocca.domain.model.calendar.CalendarFile
import it.attendance100.mybicocca.domain.model.calendar.CalendarFileTooLargeException
import it.attendance100.mybicocca.domain.model.calendar.CalendarKind
import it.attendance100.mybicocca.domain.model.calendar.EventStatus
import it.attendance100.mybicocca.domain.repository.CalendarFileRepository
import it.attendance100.mybicocca.domain.repository.CalendarRepository
import it.attendance100.mybicocca.domain.repository.UserCalendarRepository
import it.attendance100.mybicocca.domain.usecase.account.ObserveActiveAccountUseCase
import it.attendance100.mybicocca.domain.usecase.calendar.CommitCalendarImportUseCase
import it.attendance100.mybicocca.domain.usecase.calendar.ConsumeCalendarImportUseCase
import it.attendance100.mybicocca.domain.usecase.calendar.ObserveCalendarCatalogUseCase
import it.attendance100.mybicocca.domain.usecase.calendar.ObservePendingCalendarImportUseCase
import it.attendance100.mybicocca.domain.usecase.calendar.PreviewCalendarImportUseCase
import it.attendance100.mybicocca.testing.Fixtures
import it.attendance100.mybicocca.testing.MainDispatcherRule
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.flow.filterNotNull
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.flowOf
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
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
 * [CalendarImportViewModel] over the real repository, an in-memory Room database and the shared
 * calendar fixtures: what a file would import, where it goes, and what importing writes.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class CalendarImportViewModelTest {

    @get:Rule
    val mainDispatcherRule = MainDispatcherRule()

    private val account = RepositoryTestFixtures.account()
    private val accountId = account.id
    private lateinit var db: MyBicoccaDatabase
    private lateinit var storage: RoomUserCalendarStorage
    private lateinit var repository: UserCalendarRepositoryImpl
    private var ids = 0
    private var bundleCommitFails = false

    /** The lessons the university-duplicate fixture is checked against, by month. */
    private val lessons: List<CalendarEvent> = Json.parseToJsonElement(Fixtures.text("calendar/ics/university-duplicate.dedupe.json"))
        .jsonObject.getValue("systemEvents").jsonArray.map { element ->
            val event = element.jsonObject
            fun field(name: String) = event.getValue(name).jsonPrimitive.content
            CalendarEvent.Lesson(
                id = CalendarEventId(field("id")),
                careerId = RepositoryTestFixtures.careerId,
                date = LocalDate.parse(field("date")),
                start = LocalTime.parse(field("startTime")),
                end = LocalTime.parse(field("endTime")),
                title = field("title"),
                shortLabel = null,
                location = null,
                status = EventStatus.CONFIRMED,
                notes = null,
                activityCode = null,
                subjectCode = null,
                teachers = emptyList(),
                cfu = null,
            )
        }

    @Before
    fun setUp() = runBlocking {
        AppClock.clock = Clock.fixed(NOW, ZoneOffset.UTC)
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
        storage = RoomUserCalendarStorage(db.userCalendarDao())
        repository = UserCalendarRepositoryImpl(storage) { "id-${++ids}" }
    }

    @After
    fun tearDown() {
        db.close()
        AppClock.clock = Clock.systemDefaultZone()
    }

    private fun viewModel(): CalendarImportViewModel {
        val observeActiveAccount: ObserveActiveAccountUseCase = mockk()
        every { observeActiveAccount() } returns flowOf(account)
        val files = object : CalendarFileRepository {
            override suspend fun read(uri: String): CalendarFile {
                if (uri == TOO_LARGE) throw CalendarFileTooLargeException(CalendarFileRepository.MAX_BYTES)
                return CalendarFile(uri.substringAfterLast('/'), Fixtures.bytes(uri))
            }
        }
        val calendars: CalendarRepository = mockk()
        every { calendars.observeMonth(any(), any()) } answers {
            val month = secondArg<YearMonth>()
            flowOf(Loadable.Loaded(lessons.filter { YearMonth.from(it.date) == month }))
        }
        coEvery { calendars.refreshMonth(any(), any(), any()) } returns Unit
        val deepLinks = DeepLinkRepositoryImpl()
        return CalendarImportViewModel(
            observeActiveAccount = observeActiveAccount,
            observeCalendarCatalog = ObserveCalendarCatalogUseCase(repository),
            previewImport = PreviewCalendarImportUseCase(files, repository, calendars),
            commitImport = CommitCalendarImportUseCase(
                object : UserCalendarRepository by repository {
                    override suspend fun commitBundleImport(
                        accountId: AccountId,
                        fileName: String,
                        bytes: ByteArray,
                        mode: BundleImportMode,
                        applySystemSettings: Boolean,
                    ): BundlePreview {
                        if (bundleCommitFails) throw IOException("disk full")
                        return repository.commitBundleImport(accountId, fileName, bytes, mode, applySystemSettings)
                    }
                },
            ),
            observePendingCalendarImport = ObservePendingCalendarImportUseCase(deepLinks),
            consumeCalendarImport = ConsumeCalendarImportUseCase(deepLinks),
        )
    }

    /** Opens [uris] on page [session] and waits until every file has been worked out. */
    private suspend fun CalendarImportViewModel.opened(session: String, vararg uris: String): CalendarImportState {
        open(session, uris.toList())
        return state.filterNotNull().first { state ->
            state.session == session && !state.reading && state.files.size == uris.size &&
                state.files.all { it.problem != null || it.plan != null || it.bundle != null }
        }
    }

    private suspend fun CalendarImportViewModel.imported(): Int {
        val result = CompletableDeferred<Int>()
        commit { result.complete(it) }
        return result.await()
    }

    @Test
    fun `an ics goes into a calendar named after it and importing it again adds nothing`() = runTest {
        val vm = viewModel()
        val first = vm.opened("page-1", GOOGLE).files.single()

        assertThat(first.target).isNull()
        assertThat(first.defaultName).isNotEmpty()
        assertThat(first.plan!!.inserts).isNotEmpty()
        assertThat(vm.imported()).isEqualTo(first.importedEvents)

        val stored = storage.everything(accountId)
        val calendar = stored.calendars.single()
        assertThat(calendar.kind).isEqualTo(CalendarKind.IMPORTED)
        assertThat(calendar.name).isEqualTo(first.defaultName)
        assertThat(calendar.origin?.fileName).isEqualTo("google.ics")
        val events = stored.events.size

        // The same file again goes to the calendar made from it, with nothing new to write.
        val again = vm.opened("page-2", GOOGLE)
        val second = again.files.single()
        assertThat(second.target).isEqualTo(calendar.id)
        assertThat(second.plan!!.inserts).isEmpty()
        assertThat(second.plan!!.updates).isEmpty()
        assertThat(second.plan!!.unchanged).isEqualTo(first.plan!!.inserts.size)
        assertThat(second.writes).isFalse()
        assertThat(again.ready).isFalse()
        assertThat(storage.everything(accountId).events).hasSize(events)
    }

    @Test
    fun `events repeating a lesson are left out unless the student keeps them`() = runTest {
        val vm = viewModel()
        val file = vm.opened("page-1", UNIVERSITY).files.single()
        val expected = Json.parseToJsonElement(Fixtures.text("calendar/ics/university-duplicate.dedupe.json"))
            .jsonObject.getValue("duplicates").jsonArray.map { it.jsonObject.getValue("uid").jsonPrimitive.content }

        assertThat(file.plan!!.duplicates.map { it.event.uid }).containsExactlyElementsIn(expected)
        vm.imported()
        val uids = storage.everything(accountId).events.map { it.uid }
        assertThat(uids).containsNoneIn(expected)

        // Kept, they come in too.
        val again = vm.opened("page-2", UNIVERSITY).files.single()
        vm.setKeepDuplicates(again.key, true)
        assertThat(vm.state.value!!.ready).isTrue()
        vm.imported()
        assertThat(storage.everything(accountId).events.map { it.uid }).containsAtLeastElementsIn(expected)
    }

    @Test
    fun `a shared bundle comes in as a copy with ids of its own`() = runTest {
        val vm = viewModel()
        val file = vm.opened("page-1", SHARE).files.single()
        val bundle = file.bundle as BundlePreview.Ready

        assertThat(bundle.purpose).isEqualTo(BundlePurpose.SHARE)
        assertThat(file.mode).isEqualTo(BundleImportMode.COPY)
        assertThat(bundle.mode).isEqualTo(BundleImportMode.COPY)

        assertThat(vm.imported()).isEqualTo(bundle.events)
        val fileIds = Json.parseToJsonElement(Fixtures.text(SHARE)).jsonObject.getValue("calendars").jsonArray
            .map { it.jsonObject.getValue("id").jsonPrimitive.content }
        val stored = storage.everything(accountId).calendars
        assertThat(stored).hasSize(fileIds.size)
        assertThat(stored.map { it.id.value }).containsNoneIn(fileIds)
        assertThat(stored.map { it.origin?.copiedFrom }).containsExactlyElementsIn(fileIds)
    }

    @Test
    fun `files that cannot be imported say why and leave nothing to import`() = runTest {
        val vm = viewModel()
        val state = vm.opened("page-1", FUTURE_BUNDLE, NOT_JSON, TOO_LARGE)

        assertThat(state.files.map { it.problem }).containsExactly(
            ImportProblem.UNSUPPORTED_VERSION,
            ImportProblem.NOT_A_CALENDAR,
            ImportProblem.TOO_LARGE,
        ).inOrder()
        assertThat(state.ready).isFalse()
    }

    @Test
    fun `a new calendar takes the name typed for it`() = runTest {
        val vm = viewModel()
        val file = vm.opened("page-1", GOOGLE).files.single()
        vm.setNewName(file.key, "  Gruppo di studio ")
        vm.imported()

        assertThat(storage.everything(accountId).calendars.single().name).isEqualTo("Gruppo di studio")
    }

    @Test
    fun `trying again after a file fails imports only the files left`() = runTest {
        val vm = viewModel()
        val opened = vm.opened("page-1", GOOGLE, SHARE)
        val google = opened.files.first()
        val share = opened.files.last().bundle as BundlePreview.Ready

        bundleCommitFails = true
        vm.commit { error("The import should have failed") }
        val failed = vm.state.filterNotNull().first { !it.importing && it.failed }
        assertThat(failed.files.map { it.name }).containsExactly("v1-share.mybicocca.json")
        assertThat(failed.ready).isTrue()
        val afterFailure = storage.everything(accountId)
        assertThat(afterFailure.calendars).hasSize(1)

        bundleCommitFails = false
        assertThat(vm.imported()).isEqualTo(google.importedEvents + share.events)
        val stored = storage.everything(accountId)
        assertThat(stored.calendars.count { it.origin?.fileName == "google.ics" }).isEqualTo(1)
        assertThat(stored.events.count { it.calendarId == afterFailure.calendars.single().id }).isEqualTo(afterFailure.events.size)
    }

    private companion object {
        val NOW: Instant = Instant.parse("2026-12-04T10:00:00Z")
        const val GOOGLE = "calendar/ics/google.ics"
        const val UNIVERSITY = "calendar/ics/university-duplicate.ics"
        const val SHARE = "calendar/bundle/v1-share.mybicocca.json"
        const val FUTURE_BUNDLE = "calendar/bundle/v2-future.mybicocca.json"
        const val NOT_JSON = "calendar/bundle/not-json.mybicocca.json"
        const val TOO_LARGE = "calendar/too-large.ics"
    }
}
