package it.attendance100.mybicocca.domain.model.library

/**
 * Outcome of creating an Affluences seat reservation.
 *
 * Linked-account bookings confirm immediately ([Confirmed]); unlinked bookings create a pending
 * reservation that must be confirmed from the email Affluences sends within 2 hours
 * ([AwaitingEmailConfirmation]). A request that was sent but whose fate Affluences did not tell is
 * [Unclear]: it may have taken the seat, so it is neither a booking nor a failure to try again.
 *
 * @property booking What was sent, with the answer it got.
 */
sealed interface LibraryBookingOutcome {
    val booking: LibrarySentBooking

    data class Confirmed(
        override val booking: LibrarySentBooking,
        val reservationId: String?,
        val reservationToken: String? = null,
        val cancellationToken: String? = null,
    ) : LibraryBookingOutcome

    data class AwaitingEmailConfirmation(
        override val booking: LibrarySentBooking,
        val reservationId: String?,
        val cancellationToken: String? = null,
    ) : LibraryBookingOutcome

    /**
     * @property cause What the answer was lost to; null when an answer came but said nothing.
     */
    data class Unclear(
        override val booking: LibrarySentBooking,
        val cause: Throwable? = null,
    ) : LibraryBookingOutcome
}
