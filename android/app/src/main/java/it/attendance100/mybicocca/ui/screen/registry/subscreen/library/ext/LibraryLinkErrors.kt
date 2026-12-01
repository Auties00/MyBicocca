package it.attendance100.mybicocca.ui.screen.registry.subscreen.library.ext

import android.content.Context
import it.attendance100.mybicocca.R
import it.attendance100.mybicocca.domain.repository.LibraryNoReservationsException
import it.attendance100.mybicocca.domain.repository.LibraryServiceException
import it.attendance100.mybicocca.ui.component.feedback.friendlyMessage
import it.attendance100.mybicocca.ui.component.modal.SheetOutcome

/**
 * Result-page copy for a failed Affluences sign-in link request or check. [fallbackTitle] names
 * the step that failed when the cause has no more specific title.
 */
fun Throwable.libraryLinkOutcome(context: Context, fallbackTitle: String): SheetOutcome.Error =
    when (this) {
        is LibraryNoReservationsException -> SheetOutcome.Error(
            title = context.getString(R.string.library_error_no_reservations_title),
            cause = this,
            body = context.getString(R.string.library_error_no_reservations_body, email),
        )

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

/** Retrying cannot help an address Affluences has no bookings for. */
val Throwable.isRetriableLibraryLinkError: Boolean
    get() = this !is LibraryNoReservationsException
