package it.attendance100.mybicocca.domain.model.library

/**
 * Outcome of creating an Affluences seat reservation.
 *
 * Linked-account bookings confirm immediately ([Confirmed]); unlinked bookings create a pending
 * reservation that must be confirmed from the email Affluences sends within 2 hours
 * ([AwaitingEmailConfirmation]).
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
}
