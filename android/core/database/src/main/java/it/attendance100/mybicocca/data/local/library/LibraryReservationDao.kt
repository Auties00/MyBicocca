package it.attendance100.mybicocca.data.local.library

import androidx.room.Dao
import androidx.room.Query
import androidx.room.Transaction
import androidx.room.Upsert
import kotlinx.coroutines.flow.Flow

@Dao
interface LibraryReservationDao {

    @Query("SELECT * FROM library_reservation WHERE account_id = :accountId ORDER BY start_epoch_seconds")
    fun observe(accountId: String): Flow<List<LibraryReservationEntity>>

    /** Gives the rows saved before they carried their account to [accountId], the one they were shown for. */
    @Query("UPDATE OR REPLACE library_reservation SET account_id = :accountId WHERE account_id = ''")
    suspend fun claimUnowned(accountId: String)

    @Upsert
    suspend fun upsertAll(reservations: List<LibraryReservationEntity>)

    @Query("DELETE FROM library_reservation WHERE account_id = :accountId")
    suspend fun clear(accountId: String)

    @Query(
        "DELETE FROM library_reservation " +
            "WHERE account_id = :accountId " +
            "AND (end_epoch_seconds > :nowEpochSeconds OR reservation_id IN (:cancelledIds))",
    )
    suspend fun deleteUnendedOrCancelled(accountId: String, nowEpochSeconds: Long, cancelledIds: List<Int>)

    /**
     * Applies the server list of [accountId] in one transaction. The server is the source of truth for bookings
     * that have not ended; ended ones stay as history even once it stops listing them.
     */
    @Transaction
    suspend fun syncWithServer(
        accountId: String,
        reservations: List<LibraryReservationEntity>,
        cancelledIds: List<Int>,
        nowEpochSeconds: Long,
    ) {
        deleteUnendedOrCancelled(accountId, nowEpochSeconds, cancelledIds)
        upsertAll(reservations)
    }
}
