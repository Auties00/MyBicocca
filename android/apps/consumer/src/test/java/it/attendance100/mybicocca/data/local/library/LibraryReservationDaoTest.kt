package it.attendance100.mybicocca.data.local.library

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
 * Behaviour coverage for [LibraryReservationDao] against a real in-memory Room database
 * (Robolectric). The Affluences "my reservations" cache is keyed by account and server
 * reservation id. Exercises the upsert round-trip, the `ORDER BY start_epoch_seconds` listing,
 * `clear`, the accounts staying apart, and the `syncWithServer` transaction that mirrors unended bookings and keeps ended ones as history.
 *
 * library_reservation has no foreign keys, so rows insert directly with no parent.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class LibraryReservationDaoTest {

    private lateinit var db: MyBicoccaDatabase
    private lateinit var dao: LibraryReservationDao

    @Before
    fun setUp() {
        db = Room.inMemoryDatabaseBuilder(
            ApplicationProvider.getApplicationContext(),
            MyBicoccaDatabase::class.java,
        ).allowMainThreadQueries().build()
        dao = db.libraryReservationDao()
    }

    @After
    fun tearDown() {
        db.close()
    }

    @Test
    fun `upsertAll then observe returns the stored reservations`() = runTest {
        dao.upsertAll(listOf(reservation(1, start = 1_000L), reservation(2, start = 2_000L)))

        val stored = dao.observe(ACCOUNT).first()

        assertThat(stored.map { it.reservationId }).containsExactly(1, 2)
        assertThat(stored.first { it.reservationId == 1 }.seatName).isEqualTo("Posto 1")
    }

    @Test
    fun `upsert on existing id replaces the row in place`() = runTest {
        dao.upsertAll(listOf(reservation(1, seatName = "Posto A")))

        dao.upsertAll(listOf(reservation(1, seatName = "Posto B")))

        val stored = dao.observe(ACCOUNT).first()
        assertThat(stored).hasSize(1)
        assertThat(stored.single().seatName).isEqualTo("Posto B")
    }

    @Test
    fun `observe orders reservations by start time ascending`() = runTest {
        dao.upsertAll(
            listOf(
                reservation(3, start = 9_000L),
                reservation(1, start = 1_000L),
                reservation(2, start = 5_000L),
            ),
        )

        val ids = dao.observe(ACCOUNT).first().map { it.reservationId }

        assertThat(ids).containsExactly(1, 2, 3).inOrder()
    }

    @Test
    fun `clear removes every reservation of one account`() = runTest {
        dao.upsertAll(listOf(reservation(1), reservation(2), reservation(1, account = "other")))

        dao.clear(ACCOUNT)

        assertThat(dao.observe(ACCOUNT).first()).isEmpty()
        assertThat(dao.observe("other").first().map { it.reservationId }).containsExactly(1)
    }

    @Test
    fun `syncWithServer leaves the other accounts alone`() = runTest {
        dao.upsertAll(listOf(reservation(1, start = 20_000L), reservation(2, start = 20_000L, account = "other")))

        dao.syncWithServer(ACCOUNT, emptyList(), cancelledIds = listOf(2), nowEpochSeconds = 10_000L)

        assertThat(dao.observe(ACCOUNT).first()).isEmpty()
        assertThat(dao.observe("other").first().map { it.reservationId }).containsExactly(2)
    }

    @Test
    fun `rows without an account go to the one they are claimed for, once`() = runTest {
        dao.upsertAll(listOf(reservation(1, account = ""), reservation(2, account = "")))

        dao.claimUnowned(ACCOUNT)
        dao.claimUnowned("other")

        assertThat(dao.observe(ACCOUNT).first().map { it.reservationId }).containsExactly(1, 2)
        assertThat(dao.observe("other").first()).isEmpty()
    }

    @Test
    fun `syncWithServer mirrors unended bookings and keeps ended ones as history`() = runTest {
        val ended = reservation(1, start = 1_000L)
        val goneUpcoming = reservation(2, start = 20_000L)
        val endedButCancelled = reservation(3, start = 2_000L)
        dao.upsertAll(listOf(ended, goneUpcoming, endedButCancelled))

        dao.syncWithServer(
            accountId = ACCOUNT,
            reservations = listOf(reservation(4, start = 30_000L)),
            cancelledIds = listOf(3),
            nowEpochSeconds = 10_000L,
        )

        assertThat(dao.observe(ACCOUNT).first().map { it.reservationId }).containsExactly(1, 4)
    }

    @Test
    fun `syncWithServer with no cancelled bookings and an empty list keeps only history`() = runTest {
        dao.upsertAll(listOf(reservation(1, start = 1_000L), reservation(2, start = 20_000L)))

        dao.syncWithServer(ACCOUNT, emptyList(), cancelledIds = emptyList(), nowEpochSeconds = 10_000L)

        assertThat(dao.observe(ACCOUNT).first().map { it.reservationId }).containsExactly(1)
    }

    @Test
    fun `observe re-emits on insert and on clear`() = runTest {
        dao.observe(ACCOUNT).test {
            assertThat(awaitItem()).isEmpty()

            dao.upsertAll(listOf(reservation(1)))
            assertThat(awaitItem().map { it.reservationId }).containsExactly(1)

            dao.clear(ACCOUNT)
            assertThat(awaitItem()).isEmpty()
            cancelAndIgnoreRemainingEvents()
        }
    }

    private fun reservation(
        id: Int,
        start: Long = 1_000L,
        seatName: String = "Posto $id",
        account: String = ACCOUNT,
    ) = LibraryReservationEntity(
        accountId = account,
        reservationId = id,
        libraryName = "Biblioteca di Ateneo",
        librarySecondaryName = "Sede Centrale",
        seatName = seatName,
        startEpochSeconds = start,
        endEpochSeconds = start + 3_600L,
        note = null,
        reservationCode = "ABC-$id",
        cancellationToken = "tok-$id",
        state = "CONFIRMED",
    )

    private companion object {
        const val ACCOUNT = "acc"
    }
}
