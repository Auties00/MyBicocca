package it.attendance100.mybicocca.data.local.library

import androidx.room.ColumnInfo
import androidx.room.Entity

/**
 * Offline cache row for one entry of the Affluences "my reservations" list. The server is the
 * source of truth — the table exists only so bookings still show offline. Each account keeps the
 * bookings of its own linked e-mail, until it unlinks it.
 *
 * @property accountId The account the booking belongs to; empty in rows saved before it was kept.
 * @property startEpochSeconds Reservation start, as epoch seconds of the UTC instant.
 * @property endEpochSeconds Reservation end, as epoch seconds of the UTC instant.
 * @property reservationCode Short human-readable code shown to the user; null when absent.
 * @property cancellationToken Token authorizing cancellation calls; null when the server omits it.
 * @property state Name of the domain reservation-state enum entry.
 */
@Entity(tableName = "library_reservation", primaryKeys = ["account_id", "reservation_id"])
data class LibraryReservationEntity(
    @ColumnInfo("account_id", defaultValue = "") val accountId: String,
    @ColumnInfo("reservation_id") val reservationId: Int,
    @ColumnInfo("library_name") val libraryName: String,
    @ColumnInfo("library_secondary_name") val librarySecondaryName: String?,
    @ColumnInfo("seat_name") val seatName: String,
    @ColumnInfo("start_epoch_seconds") val startEpochSeconds: Long,
    @ColumnInfo("end_epoch_seconds") val endEpochSeconds: Long,
    val note: String?,
    @ColumnInfo("reservation_code") val reservationCode: String?,
    @ColumnInfo("cancellation_token") val cancellationToken: String?,
    val state: String,
)
