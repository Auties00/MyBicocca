package it.attendance100.mybicocca.domain.model.library

import it.attendance100.mybicocca.domain.model.account.AccountId
import java.time.Instant
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.LocalTime

/**
 * A seat booking as it was sent to Affluences. It is stored before the request goes out, together
 * with the [answer] as soon as that is there, and forgotten once the student has seen what became of
 * it: if the app is closed in between, the Biblioteca can still tell.
 *
 * @property email The address a confirmation link would have gone to.
 * @property linked Whether the request was made for a linked account, whose bookings show up in
 * "My bookings" without a confirmation link.
 * @property answer What Affluences answered; null while it has not said whether it kept the seat.
 * @property confirmBy Until when the emailed link confirms the booking; null when there is none. With
 * no [answer] it is over, and nobody told whether the link was opened in time.
 * @property accountId The account it was made with, whichever is active when it is told; null when
 * that could not be read, and then it is not remembered either.
 * @property sentAt When it was made: it tells this booking from another of the same seat.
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
    val answer: LibraryBookingAnswer? = null,
    val confirmBy: Instant? = null,
    val accountId: AccountId? = null,
    val sentAt: Instant? = null,
) {
    /** When the booked time is over, on the libraries' wall clock ([LibraryZoneId]). */
    val end: LocalDateTime get() = date.atTime(startTime).plusMinutes(durationMinutes.toLong())

    /** Whether [other] is this very request, whatever is known of its answer. */
    fun isSameRequestAs(other: LibrarySentBooking): Boolean =
        copy(email = other.email, answer = other.answer, confirmBy = other.confirmBy) == other

    /**
     * Whether a student who was told this has nothing left to hear of [remembered]. An answer that
     * came after they were told that none had is still to be told.
     */
    fun tellsAllOf(remembered: LibrarySentBooking): Boolean = isSameRequestAs(remembered) &&
        (remembered.answer == null || remembered.answer == answer || (confirmBy != null && remembered.confirmBy == confirmBy))
}

/** A clear answer to a booking request that Affluences accepted. */
enum class LibraryBookingAnswer { Confirmed, AwaitingEmailConfirmation }
