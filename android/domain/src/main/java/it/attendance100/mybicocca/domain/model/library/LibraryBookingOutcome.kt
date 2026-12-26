package it.attendance100.mybicocca.domain.model.library

/**
 * Outcome of creating an Affluences seat reservation.
 *
 * Linked-account bookings confirm immediately ([Confirmed]); unlinked bookings create a pending
 * reservation that must be confirmed from the email Affluences sends within 2 hours
 * ([AwaitingEmailConfirmation]). A request that was sent but whose fate Affluences did not tell is
 * [Unclear]: it may have taken the seat, so it is neither a booking nor a failure to try again.
 */
sealed interface LibraryBookingOutcome {
    data class Confirmed(
        val reservationId: String?,
        val reservationToken: String? = null,
        val cancellationToken: String? = null,
    ) : LibraryBookingOutcome

    data class AwaitingEmailConfirmation(
        val reservationId: String?,
        val email: String,
        val cancellationToken: String? = null,
    ) : LibraryBookingOutcome

    /**
     * @property email The address a confirmation link would have gone to.
     * @property linked Whether the request was made for a linked account, whose bookings show up
     * in "My bookings" without a confirmation link.
     * @property cause What the answer was lost to; null when an answer came but said nothing.
     */
    data class Unclear(
        val email: String,
        val linked: Boolean,
        val cause: Throwable? = null,
    ) : LibraryBookingOutcome
}
