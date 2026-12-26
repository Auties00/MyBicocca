package it.attendance100.mybicocca.domain.model.library

import java.time.LocalDate
import java.time.LocalDateTime
import java.time.LocalTime

/**
 * A seat booking as it was sent to Affluences. It is stored before the request goes out and
 * forgotten once the answer tells what became of it, so a booking cut short by the app being closed
 * can still be told as unclear.
 *
 * @property email The address a confirmation link would have gone to.
 * @property linked Whether the request was made for a linked account, whose bookings show up in
 * "My bookings" without a confirmation link.
 */
data class LibrarySentBooking(
    val libraryName: String,
    val zoneName: String,
    val seatName: String,
    val date: LocalDate,
    val startTime: LocalTime,
    val durationMinutes: Int,
    val email: String,
    val linked: Boolean,
) {
    /** When the booked time is over, on the libraries' wall clock ([LibraryZoneId]). */
    val end: LocalDateTime get() = date.atTime(startTime).plusMinutes(durationMinutes.toLong())
}
