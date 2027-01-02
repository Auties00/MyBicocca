package it.attendance100.mybicocca.ui.screen.registry.subscreen.library.ext

import android.content.Context
import it.attendance100.mybicocca.core.resources.R
import it.attendance100.mybicocca.domain.repository.LibraryEmailNotAllowedException
import it.attendance100.mybicocca.domain.repository.LibraryNoReservationsException
import it.attendance100.mybicocca.domain.repository.LibraryPhoneRequiredException
import it.attendance100.mybicocca.domain.repository.LibraryServiceException
import it.attendance100.mybicocca.ui.component.feedback.friendlyMessage
import it.attendance100.mybicocca.ui.component.modal.SheetOutcome

/**
 * Result-page copy for a failed Affluences sign-in link request or check. [fallbackTitle] names
 * the step that failed when the cause has no more specific title. When [afterFirstBooking] is true,
 * `not_found` means the student has not confirmed the first-booking email yet and should retry
 * after doing so.
 */
fun Throwable.libraryLinkOutcome(
    context: Context,
    fallbackTitle: String,
    afterFirstBooking: Boolean = false,
): SheetOutcome.Error =
    when (this) {
        is LibraryNoReservationsException -> if (afterFirstBooking) {
            SheetOutcome.Error(
                title = context.getString(R.string.library_error_confirm_booking_first_title),
                cause = this,
                body = context.getString(R.string.library_error_confirm_booking_first_body, email),
            )
        } else {
            SheetOutcome.Error(
                title = context.getString(R.string.library_error_no_reservations_title),
                cause = this,
                body = context.getString(R.string.library_error_no_reservations_body, email),
            )
        }

        is LibraryServiceException -> when {
            statusCode == 429 -> SheetOutcome.Error(
                title = context.getString(R.string.library_error_rate_limited_title),
                cause = this,
                body = context.getString(R.string.library_error_rate_limited_body),
            )

            statusCode >= 500 -> SheetOutcome.Error(
                title = context.getString(R.string.library_error_server_down_title),
                cause = this,
                body = context.getString(R.string.library_error_server_down_body),
            )

            else -> SheetOutcome.Error(
                title = fallbackTitle,
                cause = this,
                body = context.getString(R.string.library_error_refused_body, statusCode),
            )
        }

        else -> SheetOutcome.Error(
            title = fallbackTitle,
            cause = this,
            body = context.getString(friendlyMessage()),
        )
    }

/** Result-page copy for a failed seat booking request, including Carrel phone/domain restrictions. */
fun Throwable.libraryBookingOutcome(
    context: Context,
    fallbackTitle: String,
): SheetOutcome.Error =
    when (this) {
        is LibraryPhoneRequiredException -> SheetOutcome.Error(
            title = context.getString(R.string.library_error_phone_required_title),
            cause = this,
            body = context.getString(R.string.library_error_phone_required_body),
        )

        is LibraryEmailNotAllowedException -> SheetOutcome.Error(
            title = context.getString(R.string.library_error_email_not_allowed_title),
            cause = this,
            body = context.getString(R.string.library_error_email_not_allowed_body, email),
        )

        else -> SheetOutcome.Error(
            title = fallbackTitle,
            cause = this,
        )
    }

/** Retrying cannot help an address Affluences has no bookings for unless a first booking is pending confirmation. */
val Throwable.isRetriableLibraryLinkError: Boolean
    get() = this !is LibraryNoReservationsException
