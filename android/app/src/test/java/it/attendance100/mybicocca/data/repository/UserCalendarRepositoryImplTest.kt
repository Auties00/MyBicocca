package it.attendance100.mybicocca.data.repository

import androidx.room.Room
import androidx.test.core.app.ApplicationProvider
import com.google.common.truth.Truth.assertThat
import it.attendance100.mybicocca.core.time.AppClock
import it.attendance100.mybicocca.data.calendar.Occurrences
import it.attendance100.mybicocca.data.calendar.StoredChanges
import it.attendance100.mybicocca.data.calendar.ics.IcsWriter
import it.attendance100.mybicocca.data.local.account.AccountEntity
import it.attendance100.mybicocca.data.local.account.MyBicoccaDatabase
import it.attendance100.mybicocca.data.local.calendar.user.RoomUserCalendarStorage
import it.attendance100.mybicocca.data.local.calendar.user.UserCalendarDao
import it.attendance100.mybicocca.domain.model.account.AccountId
import it.attendance100.mybicocca.domain.model.calendar.BundleImportMode
import it.attendance100.mybicocca.domain.model.calendar.BundlePreview
import it.attendance100.mybicocca.domain.model.calendar.BundlePurpose
import it.attendance100.mybicocca.domain.model.calendar.BundleRefusal
import it.attendance100.mybicocca.domain.model.calendar.CalendarColorKey
import it.attendance100.mybicocca.domain.model.calendar.CalendarEvent
import it.attendance100.mybicocca.domain.model.calendar.CalendarEventId
import it.attendance100.mybicocca.domain.model.calendar.CalendarFileTooLargeException
import it.attendance100.mybicocca.domain.model.calendar.CalendarId
import it.attendance100.mybicocca.domain.model.calendar.CalendarKind
import it.attendance100.mybicocca.domain.model.calendar.CatalogCalendar
import it.attendance100.mybicocca.domain.model.calendar.EventLocation
import it.attendance100.mybicocca.domain.model.calendar.EventSource
import it.attendance100.mybicocca.domain.model.calendar.EventStatus
import it.attendance100.mybicocca.domain.model.calendar.NewCalendar
import it.attendance100.mybicocca.domain.model.calendar.SeriesScope
import it.attendance100.mybicocca.domain.model.calendar.SystemCalendar
import it.attendance100.mybicocca.domain.model.calendar.UserCalendar
import it.attendance100.mybicocca.domain.model.calendar.UserEventSeries
import it.attendance100.mybicocca.domain.model.career.CareerId
import it.attendance100.mybicocca.testing.Fixtures
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.After
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.time.Clock
import java.time.Instant
import java.time.LocalDate
import java.time.LocalTime
import java.time.ZoneOffset

/**
 * [UserCalendarRepositoryImpl] over a real in-memory Room database: the single writer's timestamps
 * and sequences, the edit scopes of a repeating event, settings and folders, and import and export
 * through the shared calendar core.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class UserCalendarRepositoryImplTest {

    private lateinit var db: MyBicoccaDatabase
    private lateinit var dao: UserCalendarDao
    private lateinit var repository: UserCalendarRepositoryImpl
    private var ids = 0

    @Before
    fun setUp() = runBlocking {
        AppClock.clock = Clock.fixed(NOW, ZoneOffset.UTC)
        db = Room.inMemoryDatabaseBuilder(ApplicationProvider.getApplicationContext(), MyBicoccaDatabase::class.java)
            .allowMainThreadQueries()
            .build()
        dao = db.userCalendarDao()
        db.accountDao().upsertAccount(account(A))
        db.accountDao().upsertAccount(account(B))
        repository = UserCalendarRepositoryImpl(RoomUserCalendarStorage(dao)) { "id-${++ids}" }
    }

    @After
    fun tearDown() {
        db.close()
        AppClock.clock = Clock.systemDefaultZone()
    }

    @Test
    fun `new calendars are shown after the university ones in creation order`() = runTest {
        val study = repository.createCalendar(A, " Studio ", CalendarColorKey.BLUE)
        val gym = repository.createCalendar(A, "Palestra", colorKey = null)

        val catalog = repository.observeCatalog(A).first()

        assertThat(catalog.calendars.map { it.id }).containsExactlyElementsIn(SystemCalendar.entries.map { it.id } + listOf(study.id, gym.id))
            .inOrder()
        assertThat(study.name).isEqualTo("Studio")
        assertThat(study.kind).isEqualTo(CalendarKind.LOCAL)
        assertThat(catalog[study.id]!!.colorKey).isEqualTo(CalendarColorKey.BLUE)
        assertThat(catalog[gym.id]!!.settings.sortOrder).isEqualTo(1)
        assertThat(catalog.writable.map { it.id }).containsExactly(study.id, gym.id)
        assertThat(repository.observeCatalog(B).first().calendars).hasSize(SystemCalendar.entries.size)
    }

    @Test
    fun `updatedAt moves forward even when the clock stands still`() = runTest {
        val calendar = repository.createCalendar(A, "Studio", null)

        repository.updateCalendar(A, calendar.id, "Studio 1", null)
        repository.updateCalendar(A, calendar.id, "Studio 2", null)

        assertThat(dao.calendar(A.value, calendar.id.value)!!.updatedAt).isEqualTo(NOW.toEpochMilli() + 2)
    }

    @Test
    fun `the sequence goes up only when the timing changes, and the occurrence id stays`() = runTest {
        val calendar = repository.createCalendar(A, "Studio", null)
        val created = repository.upsertSeries(series(calendar.id))
        val firstId = occurrenceIds(created).single()

        val renamed = repository.upsertSeries(created.copy(title = "Ripasso"))
        val moved = repository.upsertSeries(renamed.copy(startTime = LocalTime.of(15, 0), endTime = LocalTime.of(16, 0)))
        val repeating = repository.upsertSeries(moved.copy(rrule = "FREQ=WEEKLY;BYDAY=TU;COUNT=3"))

        assertThat(created.uid).isEqualTo("${created.id}@mybicocca")
        assertThat(renamed.sequence).isEqualTo(0)
        assertThat(moved.sequence).isEqualTo(1)
        assertThat(repeating.sequence).isEqualTo(2)
        assertThat(repeating.lastDate).isEqualTo(LocalDate.of(2026, 12, 15))
        assertThat(repeating.createdAt).isEqualTo(created.createdAt)
        assertThat(repeating.updatedAt).isGreaterThan(moved.updatedAt)
        assertThat(occurrenceIds(repeating).first()).isEqualTo(firstId)
    }

    @Test
    fun `an edit of one occurrence skips the day and keeps the change apart`() = runTest {
        val calendar = repository.createCalendar(A, "Studio", null)
        val weekly = repository.upsertSeries(series(calendar.id, rrule = "FREQ=WEEKLY;BYDAY=TU"))
        val day = LocalDate.of(2026, 12, 8)

        val override = repository.upsertSeries(
            weekly.copy(startDate = day, endDate = day, startTime = LocalTime.of(14, 0), endTime = LocalTime.of(15, 0)),
            SeriesScope.Only(day),
        )
        val again = repository.upsertSeries(override.copy(id = weekly.id, title = "Spostato"), SeriesScope.Only(day))

        val master = repository.series(A, weekly.id)!!
        assertThat(override.seriesId).isEqualTo(weekly.id)
        assertThat(override.recurrenceDate).isEqualTo(day)
        assertThat(override.uid).isEqualTo(weekly.uid)
        assertThat(override.rrule).isNull()
        assertThat(again.id).isEqualTo(override.id)
        assertThat(again.title).isEqualTo("Spostato")
        assertThat(master.exDates).containsExactly(day)
        assertThat(master.rrule).isEqualTo("FREQ=WEEKLY;BYDAY=TU")

        val rows = repository.observeSeriesInRange(A, LocalDate.of(2026, 12, 1), LocalDate.of(2026, 12, 15)).first()
        val occurrences = Occurrences.of(rows, LocalDate.of(2026, 12, 1), LocalDate.of(2026, 12, 15))
        assertThat(occurrences.map { it.startDate to it.series.startTime }).containsExactly(
            LocalDate.of(2026, 12, 1) to LocalTime.of(10, 0),
            day to LocalTime.of(14, 0),
            LocalDate.of(2026, 12, 15) to LocalTime.of(10, 0),
        ).inOrder()
        assertThat(occurrences[1].eventId).isEqualTo(Occurrences.eventId(weekly.id, day))

        // Deleting the changed occurrence keeps its day skipped.
        repository.deleteSeries(A, override.id)
        val after = Occurrences.of(
            repository.observeSeriesInRange(A, LocalDate.of(2026, 12, 1), LocalDate.of(2026, 12, 15)).first(),
            LocalDate.of(2026, 12, 1),
            LocalDate.of(2026, 12, 15),
        )
        assertThat(after.map { it.startDate }).containsExactly(LocalDate.of(2026, 12, 1), LocalDate.of(2026, 12, 15))
    }

    @Test
    fun `editing a changed occurrence again bumps its sequence only when its timing changes`() = runTest {
        val calendar = repository.createCalendar(A, "Studio", null)
        val weekly = repository.upsertSeries(series(calendar.id, rrule = "FREQ=WEEKLY;BYDAY=TU"))
        val day = LocalDate.of(2026, 12, 8)

        // The editor hands over the series' fields, its rule included, with the occurrence's content.
        val override = repository.upsertSeries(weekly.copy(startDate = day, endDate = day, title = "Uno"), SeriesScope.Only(day))
        val renamed = repository.upsertSeries(weekly.copy(startDate = day, endDate = day, title = "Due"), SeriesScope.Only(day))
        val direct = repository.upsertSeries(renamed.copy(rrule = weekly.rrule, title = "Tre"))
        val moved = repository.upsertSeries(direct.copy(startTime = LocalTime.of(12, 0), endTime = LocalTime.of(13, 0)))

        // As on the web: the series skipping the day is a change, and the occurrence starts there.
        assertThat(override.sequence).isEqualTo(weekly.sequence + 1)
        assertThat(repository.series(A, weekly.id)!!.sequence).isEqualTo(weekly.sequence + 1)
        assertThat(renamed.sequence).isEqualTo(override.sequence)
        assertThat(direct.sequence).isEqualTo(override.sequence)
        assertThat(direct.rrule).isNull()
        assertThat(moved.sequence).isEqualTo(override.sequence + 1)
    }

    @Test
    fun `a deleted event is not brought back by a save`() = runTest {
        val calendar = repository.createCalendar(A, "Studio", null)
        val weekly = repository.upsertSeries(series(calendar.id, rrule = "FREQ=WEEKLY;BYDAY=TU"))
        repository.deleteSeries(A, weekly.id)
        val day = LocalDate.of(2026, 12, 8)

        val whole = runCatching { repository.upsertSeries(weekly.copy(title = "Ancora")) }
        val one = runCatching { repository.upsertSeries(weekly.copy(startDate = day, endDate = day), SeriesScope.Only(day)) }

        assertThat(whole.exceptionOrNull()).isInstanceOf(IllegalArgumentException::class.java)
        assertThat(one.exceptionOrNull()).isInstanceOf(IllegalArgumentException::class.java)
        assertThat(dao.events(A.value).map { it.id }).containsExactly(weekly.id)
        assertThat(repository.series(A, weekly.id)).isNull()
    }

    @Test
    fun `events of a read-only calendar cannot be deleted`() = runTest {
        val subscribed = UserCalendar(
            accountId = A,
            id = CalendarId("subscribed"),
            kind = CalendarKind("SUBSCRIBED"),
            name = "Feed",
            description = null,
            ownerId = null,
            origin = null,
            createdAt = NOW,
            updatedAt = NOW,
            deletedAt = null,
        )
        val event = series(subscribed.id)
        RoomUserCalendarStorage(dao).apply(A, StoredChanges(calendars = listOf(subscribed), events = listOf(event)))

        val outcome = runCatching { repository.deleteSeries(A, event.id) }

        assertThat(outcome.exceptionOrNull()).isInstanceOf(IllegalArgumentException::class.java)
        assertThat(repository.series(A, event.id)).isNotNull()
    }

    @Test
    fun `deleting one occurrence skips it and deleting the series takes its changed occurrences`() = runTest {
        val calendar = repository.createCalendar(A, "Studio", null)
        val weekly = repository.upsertSeries(series(calendar.id, rrule = "FREQ=WEEKLY;BYDAY=TU"))
        val moved = LocalDate.of(2026, 12, 15)
        val override = repository.upsertSeries(weekly.copy(title = "Altro", startDate = moved, endDate = moved), SeriesScope.Only(moved))

        repository.deleteSeries(A, weekly.id, SeriesScope.Only(LocalDate.of(2026, 12, 8)))
        assertThat(repository.series(A, weekly.id)!!.exDates).containsExactly(LocalDate.of(2026, 12, 8), moved).inOrder()

        repository.deleteSeries(A, weekly.id, SeriesScope.All)
        assertThat(repository.series(A, weekly.id)).isNull()
        assertThat(repository.series(A, override.id)).isNull()
        assertThat(dao.event(A.value, override.id)!!.deletedAt).isEqualTo(NOW.toEpochMilli())
    }

    @Test
    fun `a series takes its changed occurrences to another calendar, and drops them when it stops repeating`() = runTest {
        val study = repository.createCalendar(A, "Studio", null)
        val other = repository.createCalendar(A, "Altro", null)
        val weekly = repository.upsertSeries(series(study.id, rrule = "FREQ=WEEKLY;BYDAY=TU"))
        val day = LocalDate.of(2026, 12, 8)
        val override = repository.upsertSeries(weekly.copy(startDate = day, endDate = day, title = "Spostato"), SeriesScope.Only(day))

        repository.upsertSeries(repository.series(A, weekly.id)!!.copy(calendarId = other.id))
        assertThat(repository.series(A, override.id)!!.calendarId).isEqualTo(other.id)

        repository.upsertSeries(repository.series(A, weekly.id)!!.copy(rrule = null))
        assertThat(repository.series(A, override.id)).isNull()
    }

    @Test
    fun `a changed occurrence goes once its series no longer falls on its day`() = runTest {
        val study = repository.createCalendar(A, "Studio", null)
        val weekly = repository.upsertSeries(series(study.id, rrule = "FREQ=WEEKLY;BYDAY=TU"))
        val day = LocalDate.of(2026, 12, 15)
        val override = repository.upsertSeries(weekly.copy(startDate = day.plusDays(1), endDate = day.plusDays(1)), SeriesScope.Only(day))

        repository.upsertSeries(repository.series(A, weekly.id)!!.copy(title = "Ripasso", rrule = "FREQ=WEEKLY;BYDAY=TU;COUNT=3"))
        assertThat(repository.series(A, override.id)).isNotNull()

        repository.upsertSeries(repository.series(A, weekly.id)!!.copy(rrule = "FREQ=WEEKLY;BYDAY=TU;COUNT=2"))
        assertThat(repository.series(A, override.id)).isNull()
    }

    @Test
    fun `events cannot go into a university calendar or a deleted one`() = runTest {
        val lessons = runCatching { repository.upsertSeries(series(SystemCalendar.LESSONS.id)) }
        val deleted = repository.createCalendar(A, "Vecchio", null)
        repository.deleteCalendar(A, deleted.id)
        val intoDeleted = runCatching { repository.upsertSeries(series(deleted.id)) }

        assertThat(lessons.exceptionOrNull()).isInstanceOf(IllegalArgumentException::class.java)
        assertThat(intoDeleted.exceptionOrNull()).isInstanceOf(IllegalArgumentException::class.java)
    }

    @Test
    fun `university calendars can be hidden and filed but not deleted, and exams keep their colour`() = runTest {
        val folder = repository.createFolder(A, "Università")
        repository.setVisible(A, listOf(SystemCalendar.LIBRARY.id, SystemCalendar.APPOINTMENTS.id), visible = false)
        repository.setColor(A, SystemCalendar.LESSONS.id, CalendarColorKey.TEAL)
        repository.setColor(A, SystemCalendar.EXAMS.id, CalendarColorKey.PINK)
        repository.setFolder(A, SystemCalendar.LESSONS.id, folder.id)
        repository.deleteCalendar(A, SystemCalendar.LESSONS.id)

        val catalog = repository.observeCatalog(A).first()
        assertThat(catalog.hiddenIds).containsExactly(SystemCalendar.LIBRARY.id, SystemCalendar.APPOINTMENTS.id)
        assertThat(catalog[SystemCalendar.LESSONS.id]!!.colorKey).isEqualTo(CalendarColorKey.TEAL)
        assertThat(catalog[SystemCalendar.EXAMS.id]!!.settings.colorKey).isNull()
        assertThat(catalog.calendarsIn(folder.id).map { it.id }).containsExactly(SystemCalendar.LESSONS.id)
        assertThat(dao.settings(B.value)).isEmpty()
    }

    @Test
    fun `deleting a folder leaves its calendars unfiled`() = runTest {
        val folder = repository.createFolder(A, "Personale")
        val gym = repository.createCalendar(A, "Palestra", null, folderId = folder.id)
        assertThat(repository.observeCatalog(A).first().calendarsIn(folder.id).map { it.id }).containsExactly(gym.id)

        repository.deleteFolder(A, folder.id)

        val catalog = repository.observeCatalog(A).first()
        assertThat(catalog.folders).isEmpty()
        assertThat(catalog.unfiledUser.map { it.id }).containsExactly(gym.id)
    }

    @Test
    fun `deleting a calendar removes it and its events from view`() = runTest {
        val calendar = repository.createCalendar(A, "Studio", CalendarColorKey.BLUE)
        repository.upsertSeries(series(calendar.id))
        assertThat(repository.eventCount(A, calendar.id)).isEqualTo(1)

        repository.deleteCalendar(A, calendar.id)

        assertThat(repository.observeCatalog(A).first()[calendar.id]).isNull()
        assertThat(repository.observeSeriesInRange(A, LocalDate.of(2026, 12, 1), LocalDate.of(2026, 12, 31)).first()).isEmpty()
        assertThat(dao.settings(A.value).map { it.calendarId }).doesNotContain(calendar.id.value)
    }

    @Test
    fun `importing a file twice writes nothing the second time`() = runTest {
        val bytes = Fixtures.bytes("calendar/ics/google.ics")

        val first = repository.previewIcsImport(A, "google.ics", bytes, target = null, systemEvents = emptyList())
        val calendarId = repository.commitIcsImport(A, first, NewCalendar("Associazione", CalendarColorKey.GREEN))
        val second = repository.previewIcsImport(A, "google.ics", bytes, target = calendarId, systemEvents = emptyList())

        assertThat(first.inserts).hasSize(3)
        assertThat(second.inserts).isEmpty()
        assertThat(second.updates).isEmpty()
        assertThat(second.unchanged).isEqualTo(3)
        val calendar = repository.observeCatalog(A).first()[calendarId] as CatalogCalendar.User
        assertThat(calendar.calendar.kind).isEqualTo(CalendarKind.IMPORTED)
        assertThat(calendar.calendar.origin!!.icsName).isEqualTo("Associazione Studenti")
        assertThat(calendar.colorKey).isEqualTo(CalendarColorKey.GREEN)
        assertThat(repository.eventCount(A, calendarId)).isEqualTo(3)
    }

    @Test
    fun `events that repeat a university lesson are left out unless asked for`() = runTest {
        val dedupe = Json.parseToJsonElement(Fixtures.text("calendar/ics/university-duplicate.dedupe.json")).jsonObject
        val lessons = dedupe["systemEvents"]!!.jsonArray.map { it.jsonObject }.map { row ->
            fun text(name: String) = row[name]!!.jsonPrimitive.content
            lesson(text("id"), text("title"), LocalDate.parse(text("date")), LocalTime.parse(text("startTime")), LocalTime.parse(text("endTime")))
        }
        val expected = dedupe["duplicates"]!!.jsonArray.map { it.jsonObject["uid"]!!.jsonPrimitive.content }
        val bytes = Fixtures.bytes("calendar/ics/university-duplicate.ics")

        val plan = repository.previewIcsImport(A, "orari.ics", bytes, target = null, systemEvents = lessons)
        val calendarId = repository.commitIcsImport(A, plan, NewCalendar("Orari", colorKey = null))

        assertThat(plan.duplicates.map { it.event.uid }).containsExactlyElementsIn(expected)
        val stored = dao.eventsOf(A.value, calendarId.value).map { it.uid }
        assertThat(stored).containsNoneIn(expected)
        assertThat(stored).hasSize(plan.inserts.size)
    }

    @Test
    fun `an oversized file is refused before it is read`() = runTest {
        val outcome = runCatching {
            repository.previewIcsImport(A, "big.ics", ByteArray(2 * 1024 * 1024 + 1), target = null, systemEvents = emptyList())
        }

        assertThat(outcome.exceptionOrNull()).isInstanceOf(CalendarFileTooLargeException::class.java)
    }

    @Test
    fun `a backup restores into another account and a second restore writes nothing`() = runTest {
        val folder = repository.createFolder(A, "Personale")
        val study = repository.createCalendar(A, "Studio", CalendarColorKey.BLUE, folder.id)
        val weekly = repository.upsertSeries(series(study.id, rrule = "FREQ=WEEKLY;BYDAY=TU"))
        val day = LocalDate.of(2026, 12, 8)
        repository.upsertSeries(weekly.copy(startDate = day, endDate = day, title = "Spostato"), SeriesScope.Only(day))
        repository.setVisible(A, listOf(SystemCalendar.LIBRARY.id), visible = false)
        val gone = repository.createCalendar(A, "Vecchio", null)
        repository.deleteCalendar(A, gone.id)

        val backup = repository.exportBundle(A, BundlePurpose.BACKUP)
        val restored = repository.commitBundleImport(B, backup.fileName, backup.bytes, BundleImportMode.RESTORE)
        val again = repository.previewBundleImport(B, backup.fileName, backup.bytes, BundleImportMode.RESTORE)

        assertThat(backup.fileName).isEqualTo("mybicocca-backup-2026-12-04.mybicocca.json")
        assertThat((restored as BundlePreview.Ready).calendarNames).containsExactly("Studio")
        assertThat(restored.events).isEqualTo(2)
        assertThat((again as BundlePreview.Ready).events + again.calendars + again.folders + again.settings).isEqualTo(0)
        suspend fun snapshot(account: AccountId) = Triple(
            dao.calendars(account.value).map { it.copy(accountId = "") }.sortedBy { it.id },
            dao.events(account.value).map { it.copy(accountId = "") }.sortedBy { it.id },
            dao.settings(account.value).map { it.copy(accountId = "") }.sortedBy { it.calendarId },
        )
        assertThat(snapshot(B)).isEqualTo(snapshot(A))
        assertThat(repository.observeCatalog(B).first().hiddenIds).containsExactly(SystemCalendar.LIBRARY.id)
    }

    @Test
    fun `restoring a calendar's delete takes its events and settings with it`() = runTest {
        val study = repository.createCalendar(A, "Studio", CalendarColorKey.BLUE)
        repository.upsertSeries(series(study.id))
        val first = repository.exportBundle(A, BundlePurpose.BACKUP)
        repository.commitBundleImport(B, first.fileName, first.bytes, BundleImportMode.RESTORE)
        // Added on the other device only, so the second backup knows nothing of it.
        val local = repository.upsertSeries(series(study.id).copy(accountId = B))
        repository.deleteCalendar(A, study.id)
        val second = repository.exportBundle(A, BundlePurpose.BACKUP)

        repository.commitBundleImport(B, second.fileName, second.bytes, BundleImportMode.RESTORE)

        assertThat(repository.observeCatalog(B).first()[study.id]).isNull()
        assertThat(dao.events(B.value).map { it.id to (it.deletedAt != null) }).contains(local.id to true)
        assertThat(dao.events(B.value).all { it.deletedAt != null }).isTrue()
        assertThat(dao.settings(B.value).map { it.calendarId }).doesNotContain(study.id.value)
    }

    @Test
    fun `a shared file is always imported as a copy`() = runTest {
        val bytes = Fixtures.bytes("calendar/bundle/v1-share.mybicocca.json")

        val result = repository.commitBundleImport(A, "palestra.mybicocca.json", bytes, BundleImportMode.RESTORE)

        val ready = result as BundlePreview.Ready
        assertThat(ready.purpose).isEqualTo(BundlePurpose.SHARE)
        assertThat(ready.mode).isEqualTo(BundleImportMode.COPY)
        val calendar = dao.calendars(A.value).single()
        assertThat(calendar.id).isNotEqualTo(SHARED_CALENDAR)
        assertThat(calendar.originCopiedFrom).isEqualTo(SHARED_CALENDAR)
        assertThat(calendar.kind).isEqualTo("IMPORTED")
        assertThat(dao.folders(A.value).map { it.name }).containsExactly("Sport")
        assertThat(dao.events(A.value).map { it.calendarId }.toSet()).containsExactly(calendar.id)
    }

    @Test
    fun `a bundle from a newer app is refused`() = runTest {
        val bytes = Fixtures.bytes("calendar/bundle/v2-future.mybicocca.json")

        val preview = repository.previewBundleImport(A, "future.mybicocca.json", bytes, BundleImportMode.RESTORE)

        assertThat(preview).isEqualTo(BundlePreview.Refused(BundleRefusal.UNSUPPORTED_VERSION))
        assertThat(dao.calendars(A.value)).isEmpty()
    }

    @Test
    fun `a calendar exports as an iCalendar file with its name and colour`() = runTest {
        val calendar = repository.createCalendar(A, "Studio/Esami", CalendarColorKey.BLUE)
        val event = repository.upsertSeries(series(calendar.id))

        val file = repository.exportIcs(A, listOf(calendar.id))

        val text = file.bytes.toString(Charsets.UTF_8)
        assertThat(file.fileName).isEqualTo("Studio_Esami.ics")
        assertThat(file.mimeType).isEqualTo("text/calendar")
        assertThat(text).contains("X-WR-CALNAME:Studio/Esami\r\n")
        assertThat(text).contains("COLOR:blue\r\n")
        assertThat(text).contains("UID:${event.uid}\r\n")
    }

    @Test
    fun `one event exports with its changed occurrences and nothing else of its calendar`() = runTest {
        val calendar = repository.createCalendar(A, "Studio", CalendarColorKey.BLUE)
        val weekly = repository.upsertSeries(series(calendar.id, rrule = "FREQ=WEEKLY").copy(title = "Ripasso"))
        val other = repository.upsertSeries(series(calendar.id).copy(id = "other", title = "Altro"))
        val moved = repository.upsertSeries(
            weekly.copy(startDate = LocalDate.of(2026, 12, 9), endDate = LocalDate.of(2026, 12, 9), title = "Ripasso spostato"),
            SeriesScope.Only(LocalDate.of(2026, 12, 8)),
        )

        val file = repository.exportEvent(A, moved.id)

        val text = file.bytes.toString(Charsets.UTF_8)
        assertThat(file.fileName).isEqualTo("Ripasso.ics")
        assertThat(text).contains("X-WR-CALNAME:Studio\r\n")
        assertThat(text).contains("SUMMARY:Ripasso\r\n")
        assertThat(text).contains("SUMMARY:Ripasso spostato\r\n")
        assertThat(text).contains("RECURRENCE-ID;TZID=Europe/Rome:20261208T100000\r\n")
        assertThat(text).doesNotContain("UID:${other.uid}")
    }

    @Test
    fun `an event with a long title exports under a name any file system takes`() = runTest {
        val calendar = repository.createCalendar(A, "Studio", null)
        val event = repository.upsertSeries(series(calendar.id).copy(title = "è".repeat(200)))

        val file = repository.exportEvent(A, event.id)

        assertThat(file.fileName.toByteArray(Charsets.UTF_8).size).isAtMost(255)
        assertThat(file.fileName).endsWith("è.ics")
    }

    @Test
    fun `a snapshot keeps university ids and supersedes earlier exports`() = runTest {
        val cancelled = lesson("lesson_42", "BASI DI DATI", LocalDate.of(2026, 12, 9), LocalTime.of(10, 30), LocalTime.of(12, 30))
            .copy(status = EventStatus.CANCELLED)

        val file = repository.exportSnapshot("Lezioni", colorKey = null, events = listOf(cancelled), examStart = "")

        val text = file.bytes.toString(Charsets.UTF_8)
        assertThat(text).contains("UID:lesson_42@mybicocca\r\n")
        assertThat(text).contains("STATUS:CANCELLED\r\n")
        assertThat(text).contains("SEQUENCE:${IcsWriter.snapshotSequence(NOW)}\r\n")
        assertThat(text).contains("LOCATION:U24 · U24-C2\r\n")
        assertThat(text).contains("SUMMARY:Basi di Dati\r\n")
    }

    @Test
    fun `calendars sharing a uid export into one file under uids of their own`() = runTest {
        val first = repository.createCalendar(A, "Studio", null)
        val second = repository.createCalendar(A, "Studio (2)", null)
        repository.upsertSeries(series(first.id).copy(uid = "shared@example.com"))
        val weekly = repository.upsertSeries(series(second.id, rrule = "FREQ=WEEKLY").copy(uid = "shared@example.com"))
        val day = LocalDate.of(2026, 12, 8)
        repository.upsertSeries(weekly.copy(startDate = day, endDate = day, title = "Spostato"), SeriesScope.Only(day))

        val text = repository.exportIcs(A, listOf(first.id, second.id), "Tutto").bytes.toString(Charsets.UTF_8)

        val uids = Regex("UID:(.+)\r\n").findAll(text).map { it.groupValues[1] }.toList()
        assertThat(uids).containsExactly(
            "shared@example.com",
            "${second.id.value}.shared@example.com",
            "${second.id.value}.shared@example.com",
        )
    }

    private suspend fun occurrenceIds(series: UserEventSeries): List<CalendarEventId> {
        val start = LocalDate.of(2026, 12, 1)
        val end = LocalDate.of(2026, 12, 31)
        return Occurrences.of(repository.observeSeriesInRange(A, start, end).first().filter { it.id == series.id }, start, end)
            .map { it.eventId }
    }

    private fun series(calendarId: CalendarId, rrule: String? = null) = UserEventSeries(
        accountId = A,
        id = "event-${++ids}",
        calendarId = calendarId,
        uid = "",
        title = "Studio",
        startDate = LocalDate.of(2026, 12, 1),
        endDate = LocalDate.of(2026, 12, 1),
        allDay = false,
        startTime = LocalTime.of(10, 0),
        endTime = LocalTime.of(11, 0),
        rrule = rrule,
        createdAt = Instant.EPOCH,
        updatedAt = Instant.EPOCH,
    )

    private fun lesson(id: String, title: String, date: LocalDate, start: LocalTime, end: LocalTime) = CalendarEvent.Lesson(
        id = CalendarEventId(id),
        careerId = CareerId(1L),
        date = date,
        start = start,
        end = end,
        title = title,
        shortLabel = null,
        location = EventLocation(room = "U24-C2", building = "U24"),
        status = EventStatus.CONFIRMED,
        notes = null,
        activityCode = null,
        subjectCode = null,
        teachers = emptyList(),
        cfu = null,
    )

    private companion object {
        val NOW: Instant = Instant.parse("2026-12-04T10:00:00Z")
        val A = AccountId("account-a")
        val B = AccountId("account-b")
        const val SHARED_CALENDAR = "6e5d4c3b-2a1f-4e0d-9c8b-7a6f5e4d3c2b"

        fun account(id: AccountId) = AccountEntity(
            id = id.value,
            username = "${id.value}@example.test",
            displayName = id.value,
            recordUserId = "record-${id.value}",
            personId = 1L,
            fiscalCode = null,
            selectedCareerId = 1L,
            lmsUserId = 1,
            lmsUsername = id.value,
            lmsLocale = "it",
            lmsIsSiteAdmin = false,
            lmsMaxUploadBytes = 0L,
            lmsStorageQuotaBytes = 0L,
            createdAtEpochMillis = 0L,
            lastUsedAtEpochMillis = 0L,
            lastSyncedAtEpochMillis = 0L,
        )
    }
}
