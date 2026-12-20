package it.attendance100.mybicocca.data.local.calendar

import androidx.room.Room
import androidx.test.core.app.ApplicationProvider
import app.cash.turbine.test
import com.google.common.truth.Truth.assertThat
import it.attendance100.mybicocca.data.local.account.MyBicoccaDatabase
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.test.runTest
import org.junit.After
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * [CalendarDao] against a real in-memory Room database: the account-wide range query over every
 * folder, the per-folder, per-source splice replace that leaves other sources, other folders and
 * rows out of range alone, and the wipes of a folder and of an account.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class CalendarDaoTest {

    private lateinit var db: MyBicoccaDatabase
    private lateinit var dao: CalendarDao

    @Before
    fun setUp() {
        db = Room.inMemoryDatabaseBuilder(ApplicationProvider.getApplicationContext(), MyBicoccaDatabase::class.java)
            .allowMainThreadQueries()
            .build()
        dao = db.calendarDao()
    }

    @After
    fun tearDown() {
        db.close()
    }

    @Test
    fun `observeInRange returns every folder's rows of the account within the inclusive range, in order`() = runTest {
        dao.upsertAll(
            listOf(
                event("a", scope = CAREER, date = "2026-06-09"),
                event("b", scope = CAREER, date = "2026-06-10", start = "14:00"),
                event("c", scope = FOLDER, date = "2026-06-10", start = "09:00"),
                event("d", scope = CAREER, date = "2026-06-15"),
                event("e", scope = CAREER, date = "2026-06-16"),
                event("other", scope = "career:9", date = "2026-06-12", account = "other"),
            ),
        )

        val inRange = dao.observeInRange("acc", "2026-06-10", "2026-06-15").first()

        assertThat(inRange.map { it.id }).containsExactly("c", "b", "d").inOrder()
    }

    @Test
    fun `observeInRange emits again after a write`() = runTest {
        dao.observeInRange("acc", "2026-06-01", "2026-06-30").test {
            assertThat(awaitItem()).isEmpty()
            dao.upsertAll(listOf(event("a", scope = CAREER, date = "2026-06-10")))
            assertThat(awaitItem().map { it.id }).containsExactly("a")
            cancelAndIgnoreRemainingEvents()
        }
    }

    @Test
    fun `replaceSource swaps one source of one folder in the range and nothing else`() = runTest {
        dao.upsertAll(
            listOf(
                event("old", scope = CAREER, date = "2026-06-10"),
                event("outside", scope = CAREER, date = "2026-07-01"),
                event("exam", scope = CAREER, source = "exam", date = "2026-06-11"),
                event("folder", scope = FOLDER, date = "2026-06-12"),
            ),
        )

        dao.replaceSource(CAREER, "lesson", "2026-06-01", "2026-06-30", listOf(event("new", scope = CAREER, date = "2026-06-20")))

        val all = dao.observeInRange("acc", "2026-01-01", "2026-12-31").first().map { it.id }
        assertThat(all).containsExactly("exam", "folder", "new", "outside")
    }

    @Test
    fun `replaceSourceAll replaces a folder's source whatever the date`() = runTest {
        dao.upsertAll(
            listOf(
                event("e1", scope = FOLDER, source = "exam", date = "2026-01-10"),
                event("e2", scope = FOLDER, source = "exam", date = "2027-01-10"),
                event("l", scope = FOLDER, date = "2026-06-10"),
            ),
        )

        dao.replaceSourceAll(FOLDER, "exam", listOf(event("e3", scope = FOLDER, source = "exam", date = "2026-09-01")))

        assertThat(dao.observeInRange("acc", "2026-01-01", "2027-12-31").first().map { it.id }).containsExactly("l", "e3")
    }

    @Test
    fun `the same lesson keeps a row in each folder`() = runTest {
        dao.upsertAll(listOf(event("lesson_1", scope = CAREER, date = "2026-06-10"), event("lesson_1", scope = FOLDER, date = "2026-06-10")))

        assertThat(dao.observeInRange("acc", "2026-06-10", "2026-06-10").first().map { it.scope }).containsExactly(CAREER, FOLDER)
    }

    @Test
    fun `deleteScope and deleteForAccount wipe a folder and an account`() = runTest {
        dao.upsertAll(
            listOf(
                event("a", scope = CAREER, date = "2026-06-10"),
                event("b", scope = FOLDER, date = "2026-06-10"),
                event("c", scope = "career:9", date = "2026-06-10", account = "other"),
            ),
        )

        dao.deleteScope(FOLDER)
        assertThat(dao.observeInRange("acc", "2026-06-10", "2026-06-10").first().map { it.id }).containsExactly("a")

        dao.deleteForAccount("acc")
        assertThat(dao.observeInRange("acc", "2026-06-10", "2026-06-10").first()).isEmpty()
        assertThat(dao.observeInRange("other", "2026-06-10", "2026-06-10").first().map { it.id }).containsExactly("c")
    }

    private fun event(
        id: String,
        scope: String,
        date: String,
        source: String = "lesson",
        start: String = "10:00",
        account: String = "acc",
    ) = CalendarEventEntity(
        id = id,
        accountId = account,
        scope = scope,
        source = source,
        discriminator = if (source == "exam") CalendarEventDiscriminator.EXAM else CalendarEventDiscriminator.LESSON,
        date = date,
        startTime = start,
        endTime = "12:00",
        title = id,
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

    private companion object {
        const val CAREER = "career:1"
        const val FOLDER = "folder:f1"
    }
}
