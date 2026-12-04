package it.attendance100.mybicocca.data.local.calendar.user

import android.database.sqlite.SQLiteConstraintException
import androidx.room.Room
import androidx.test.core.app.ApplicationProvider
import com.google.common.truth.Truth.assertThat
import it.attendance100.mybicocca.data.local.account.AccountDao
import it.attendance100.mybicocca.data.local.account.AccountEntity
import it.attendance100.mybicocca.data.local.account.MyBicoccaDatabase
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.test.runTest
import org.junit.After
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * [UserCalendarDao] on a real in-memory Room database: account scoping, cascades, the folder
 * delete, the uid uniqueness that makes imports idempotent, and the range query's pruning.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class UserCalendarDaoTest {

    private lateinit var db: MyBicoccaDatabase
    private lateinit var dao: UserCalendarDao
    private lateinit var accountDao: AccountDao

    @Before
    fun setUp() = runBlocking {
        db = Room.inMemoryDatabaseBuilder(ApplicationProvider.getApplicationContext(), MyBicoccaDatabase::class.java)
            .allowMainThreadQueries()
            .build()
        dao = db.userCalendarDao()
        accountDao = db.accountDao()
        accountDao.upsertAccount(account(A))
        accountDao.upsertAccount(account(B))
    }

    @After
    fun tearDown() {
        db.close()
    }

    @Test
    fun `two accounts keep rows with the same ids apart`() = runTest {
        for (owner in listOf(A, B)) {
            dao.applyChanges(
                accountId = owner,
                calendars = listOf(calendar(owner, "cal", name = "Studio $owner")),
                folders = listOf(folder(owner, "folder")),
                settings = listOf(settings(owner, "cal", folderId = "folder")),
                events = listOf(event(owner, "ev", "cal", title = "Evento $owner")),
                droppedSettings = emptyList(),
            )
        }

        assertThat(dao.calendars(A).single().name).isEqualTo("Studio $A")
        assertThat(dao.calendars(B).single().name).isEqualTo("Studio $B")
        assertThat(dao.events(A).single().title).isEqualTo("Evento $A")
        assertThat(dao.events(B).single().title).isEqualTo("Evento $B")

        dao.softDeleteCalendar(A, "cal", now = 5_000)

        assertThat(dao.calendar(B, "cal")!!.deletedAt).isNull()
        assertThat(dao.event(B, "ev")!!.deletedAt).isNull()
        assertThat(dao.settings(B)).hasSize(1)
    }

    @Test
    fun `deleting the account row cascades to every table`() = runTest {
        seed(A)
        seed(B)

        accountDao.delete(A)

        assertThat(dao.calendars(A)).isEmpty()
        assertThat(dao.settings(A)).isEmpty()
        assertThat(dao.folders(A)).isEmpty()
        assertThat(dao.events(A)).isEmpty()
        assertThat(dao.events(B)).hasSize(2)
    }

    @Test
    fun `deleteForAccount clears only that account`() = runTest {
        seed(A)
        seed(B)

        dao.deleteForAccount(A)

        assertThat(dao.calendars(A)).isEmpty()
        assertThat(dao.events(A)).isEmpty()
        assertThat(dao.settings(A)).isEmpty()
        assertThat(dao.folders(A)).isEmpty()
        assertThat(dao.calendars(B)).hasSize(1)
        assertThat(dao.settings(B)).hasSize(2)
    }

    @Test
    fun `deleting a folder ungroups its calendars and keeps them`() = runTest {
        dao.applyChanges(
            accountId = A,
            calendars = listOf(calendar(A, "cal")),
            folders = listOf(folder(A, "folder"), folder(A, "other")),
            settings = listOf(
                settings(A, "cal", folderId = "folder", updatedAt = 9_000),
                settings(A, "system:lesson", folderId = "folder"),
                settings(A, "system:exam", folderId = "other"),
            ),
            events = emptyList(),
            droppedSettings = emptyList(),
        )

        dao.deleteFolder(A, "folder", now = 5_000)

        val byId = dao.settings(A).associateBy { it.calendarId }
        assertThat(byId.getValue("cal").folderId).isNull()
        assertThat(byId.getValue("system:lesson").folderId).isNull()
        assertThat(byId.getValue("system:exam").folderId).isEqualTo("other")
        // updatedAt never goes back, even when the clock is behind the stored value.
        assertThat(byId.getValue("cal").updatedAt).isEqualTo(9_001)
        assertThat(byId.getValue("system:lesson").updatedAt).isEqualTo(5_000)
        assertThat(dao.calendar(A, "cal")!!.deletedAt).isNull()
        assertThat(dao.folders(A).single { it.id == "folder" }.deletedAt).isEqualTo(5_000)
        assertThat(dao.observeFolders(A).first().map { it.id }).containsExactly("other")
    }

    @Test
    fun `a series and its changed occurrences share a uid, but two series cannot`() = runTest {
        dao.applyChanges(A, listOf(calendar(A, "cal"), calendar(A, "cal2")), emptyList(), emptyList(), emptyList(), emptyList())
        dao.upsertEvents(
            listOf(
                event(A, "series", "cal", uid = "x@mybicocca", rrule = "FREQ=WEEKLY"),
                event(A, "moved", "cal", uid = "x@mybicocca", seriesId = "series", recurrenceDate = "2026-06-17"),
                event(A, "moved2", "cal", uid = "x@mybicocca", seriesId = "series", recurrenceDate = "2026-06-24"),
                event(A, "elsewhere", "cal2", uid = "x@mybicocca"),
            ),
        )

        val secondSeries = runCatching { dao.upsertEvents(listOf(event(A, "second", "cal", uid = "x@mybicocca"))) }
        val secondOverride = runCatching {
            dao.upsertEvents(listOf(event(A, "moved3", "cal", uid = "x@mybicocca", seriesId = "series", recurrenceDate = "2026-06-17")))
        }

        assertThat(secondSeries.exceptionOrNull()).isInstanceOf(SQLiteConstraintException::class.java)
        assertThat(secondOverride.exceptionOrNull()).isInstanceOf(SQLiteConstraintException::class.java)
        assertThat(dao.events(A).map { it.id }).containsExactly("series", "moved", "moved2", "elsewhere")

        // Writing a stored row again by id updates it in place.
        dao.upsertEvents(listOf(event(A, "series", "cal", uid = "x@mybicocca", title = "Nuovo", rrule = "FREQ=WEEKLY")))
        assertThat(dao.event(A, "series")!!.title).isEqualTo("Nuovo")
        assertThat(dao.overridesOf(A, "series").map { it.id }).containsExactly("moved", "moved2")
    }

    @Test
    fun `an event needs its calendar`() = runTest {
        val orphan = runCatching { dao.upsertEvents(listOf(event(A, "orphan", "missing"))) }

        assertThat(orphan.exceptionOrNull()).isInstanceOf(SQLiteConstraintException::class.java)
    }

    @Test
    fun `the range query prunes finished series and keeps open ones`() = runTest {
        dao.applyChanges(
            accountId = A,
            calendars = listOf(calendar(A, "cal"), calendar(A, "gone", deletedAt = 1_000)),
            folders = emptyList(),
            settings = emptyList(),
            events = listOf(
                event(A, "inside", "cal", start = "2026-06-10"),
                event(A, "spanning", "cal", start = "2026-05-30", end = "2026-06-02"),
                event(A, "before", "cal", start = "2026-05-20", end = "2026-05-31"),
                event(A, "after", "cal", start = "2026-07-01"),
                event(A, "finished", "cal", start = "2026-01-05", rrule = "FREQ=WEEKLY;COUNT=3", lastDate = "2026-01-19"),
                event(A, "running", "cal", start = "2026-01-05", rrule = "FREQ=WEEKLY;UNTIL=20260615", lastDate = "2026-06-15"),
                event(A, "forever", "cal", start = "2025-09-01", rrule = "FREQ=DAILY"),
                event(A, "future", "cal", start = "2026-07-01", rrule = "FREQ=DAILY"),
                event(A, "deleted", "cal", start = "2026-06-10", deletedAt = 2_000),
                event(A, "hidden", "gone", start = "2026-06-10"),
                // A changed occurrence of "running" moved to after the range.
                event(A, "moved", "cal", uid = "running@mybicocca", start = "2026-07-20", seriesId = "running", recurrenceDate = "2026-06-08"),
                // A changed occurrence of a finished series stays out.
                event(A, "old", "cal", uid = "finished@mybicocca", start = "2026-01-13", seriesId = "finished", recurrenceDate = "2026-01-12"),
            ),
            droppedSettings = emptyList(),
        )

        val rows = dao.observeSeriesInRange(A, "2026-06-01", "2026-06-30").first()

        assertThat(rows.map { it.id }).containsExactly("inside", "spanning", "running", "forever", "moved")
        assertThat(dao.observeSeriesInRange(B, "2026-06-01", "2026-06-30").first()).isEmpty()
    }

    @Test
    fun `soft deleting a calendar keeps its rows as tombstones and drops its settings`() = runTest {
        seed(A)

        dao.softDeleteCalendar(A, "cal", now = 5_000)

        assertThat(dao.calendar(A, "cal")!!.deletedAt).isEqualTo(5_000)
        assertThat(dao.events(A).map { it.deletedAt }).containsExactly(5_000L, 5_000L)
        assertThat(dao.settings(A).map { it.calendarId }).containsExactly("system:lesson")
        assertThat(dao.observeCalendars(A).first()).isEmpty()
    }

    @Test
    fun `purging drops only old tombstones`() = runTest {
        dao.applyChanges(
            accountId = A,
            calendars = listOf(calendar(A, "old", deletedAt = 1_000), calendar(A, "recent", deletedAt = 9_000), calendar(A, "live")),
            folders = listOf(folder(A, "old", deletedAt = 1_000), folder(A, "live")),
            settings = emptyList(),
            events = listOf(
                event(A, "in-old", "old", deletedAt = 1_000),
                event(A, "gone", "live", deletedAt = 2_000),
                event(A, "recent", "live", deletedAt = 8_000),
                event(A, "live", "live"),
            ),
            droppedSettings = emptyList(),
        )

        dao.purgeTombstones(before = 5_000)

        assertThat(dao.calendars(A).map { it.id }).containsExactly("recent", "live")
        assertThat(dao.folders(A).map { it.id }).containsExactly("live")
        assertThat(dao.events(A).map { it.id }).containsExactly("recent", "live")
    }

    private suspend fun seed(owner: String) {
        dao.applyChanges(
            accountId = owner,
            calendars = listOf(calendar(owner, "cal")),
            folders = listOf(folder(owner, "folder")),
            settings = listOf(settings(owner, "cal", folderId = "folder"), settings(owner, "system:lesson")),
            events = listOf(event(owner, "one", "cal"), event(owner, "two", "cal", uid = "two@mybicocca")),
            droppedSettings = emptyList(),
        )
    }

    private companion object {
        const val A = "account-a"
        const val B = "account-b"

        fun account(id: String) = AccountEntity(
            id = id,
            username = "$id@example.test",
            displayName = id,
            recordUserId = "record-$id",
            personId = 1L,
            fiscalCode = null,
            selectedCareerId = 1L,
            lmsUserId = 1,
            lmsUsername = id,
            lmsLocale = "it",
            lmsIsSiteAdmin = false,
            lmsMaxUploadBytes = 0L,
            lmsStorageQuotaBytes = 0L,
            createdAtEpochMillis = 0L,
            lastUsedAtEpochMillis = 0L,
            lastSyncedAtEpochMillis = 0L,
        )

        fun calendar(account: String, id: String, name: String = "Studio", deletedAt: Long? = null) = UserCalendarEntity(
            accountId = account,
            id = id,
            kind = "LOCAL",
            name = name,
            description = null,
            ownerId = null,
            originFileName = null,
            originIcsName = null,
            originProdId = null,
            originCopiedFrom = null,
            originImportedAt = null,
            createdAt = 0L,
            updatedAt = 0L,
            deletedAt = deletedAt,
        )

        fun folder(account: String, id: String, deletedAt: Long? = null) = CalendarFolderEntity(
            accountId = account,
            id = id,
            name = "Cartella",
            sortOrder = 0,
            collapsed = false,
            createdAt = 0L,
            updatedAt = 0L,
            deletedAt = deletedAt,
        )

        fun settings(account: String, calendarId: String, folderId: String? = null, updatedAt: Long = 0L) = CalendarSettingsEntity(
            accountId = account,
            calendarId = calendarId,
            colorKey = null,
            visible = true,
            folderId = folderId,
            sortOrder = 0,
            updatedAt = updatedAt,
        )

        fun event(
            account: String,
            id: String,
            calendarId: String,
            uid: String = "$id@mybicocca",
            title: String = "Evento",
            start: String = "2026-06-10",
            end: String = start,
            rrule: String? = null,
            lastDate: String? = null,
            seriesId: String? = null,
            recurrenceDate: String = "",
            deletedAt: Long? = null,
        ) = UserEventEntity(
            accountId = account,
            id = id,
            calendarId = calendarId,
            uid = uid,
            title = title,
            notes = null,
            location = null,
            url = null,
            courseActivityCode = null,
            courseName = null,
            startDate = start,
            endDate = end,
            allDay = false,
            startTime = "10:00",
            endTime = "11:00",
            timeZone = "Europe/Rome",
            rrule = rrule,
            exDates = "",
            lastDate = lastDate,
            seriesId = seriesId,
            recurrenceDate = recurrenceDate,
            status = "CONFIRMED",
            sequence = 0,
            createdAt = 0L,
            updatedAt = 0L,
            deletedAt = deletedAt,
        )
    }
}
