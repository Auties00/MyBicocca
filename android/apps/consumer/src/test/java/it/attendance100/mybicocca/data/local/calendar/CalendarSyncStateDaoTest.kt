package it.attendance100.mybicocca.data.local.calendar

import androidx.room.Room
import androidx.test.core.app.ApplicationProvider
import app.cash.turbine.test
import com.google.common.truth.Truth.assertThat
import it.attendance100.mybicocca.data.local.account.MyBicoccaDatabase
import kotlinx.coroutines.test.runTest
import org.junit.After
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** [CalendarSyncStateDao] against a real in-memory Room database: stamps per folder, source and period. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class CalendarSyncStateDaoTest {

    private lateinit var db: MyBicoccaDatabase
    private lateinit var dao: CalendarSyncStateDao

    @Before
    fun setUp() {
        db = Room.inMemoryDatabaseBuilder(ApplicationProvider.getApplicationContext(), MyBicoccaDatabase::class.java)
            .allowMainThreadQueries()
            .build()
        dao = db.calendarSyncStateDao()
    }

    @After
    fun tearDown() {
        db.close()
    }

    @Test
    fun `a stamp round-trips by folder, source and period`() = runTest {
        assertThat(dao.getState("career:1", "lesson", "2026-06")).isNull()
        dao.upsertState(state("career:1", "lesson", "2026-06", 10))
        dao.upsertState(state("career:1", "lesson", "2026-06", 20))
        dao.upsertState(state("folder:f1", "lesson", "2026-06", 30))

        assertThat(dao.getState("career:1", "lesson", "2026-06")?.lastRefreshedAtMs).isEqualTo(20)
        assertThat(dao.getState("folder:f1", "lesson", "2026-06")?.lastRefreshedAtMs).isEqualTo(30)
        assertThat(dao.getState("career:1", "exam", "2026-06")).isNull()
        assertThat(dao.getScopesForSource("career:1", "lesson")).containsExactly("2026-06")
    }

    @Test
    fun `a month counts as loaded once any folder of the account loaded it`() = runTest {
        dao.observeAnyState("acc", "lesson", "2026-06").test {
            assertThat(awaitItem()).isFalse()
            dao.upsertState(state("folder:f1", "lesson", "2026-06", 1))
            assertThat(awaitItem()).isTrue()
            cancelAndIgnoreRemainingEvents()
        }
    }

    @Test
    fun `stamps go by source, by folder and by account`() = runTest {
        dao.upsertState(state("career:1", "lesson", "2026-06", 1))
        dao.upsertState(state("career:1", "exam", "*", 1))
        dao.upsertState(state("folder:f1", "exam", "*", 1))
        dao.upsertState(state("career:9", "exam", "*", 1, account = "other"))

        dao.deleteStatesForSource("career:1", "exam")
        assertThat(dao.getState("career:1", "exam", "*")).isNull()
        assertThat(dao.getState("career:1", "lesson", "2026-06")).isNotNull()

        dao.deleteScope("folder:f1")
        assertThat(dao.getState("folder:f1", "exam", "*")).isNull()

        dao.deleteForAccount("acc")
        assertThat(dao.getState("career:1", "lesson", "2026-06")).isNull()
        assertThat(dao.getState("career:9", "exam", "*")).isNotNull()
    }

    private fun state(scope: String, source: String, period: String, at: Long, account: String = "acc") =
        CalendarSyncStateEntity(accountId = account, scope = scope, source = source, yearMonth = period, lastRefreshedAtMs = at)
}
