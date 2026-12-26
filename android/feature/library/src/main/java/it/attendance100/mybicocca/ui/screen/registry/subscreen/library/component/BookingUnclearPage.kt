package it.attendance100.mybicocca.ui.screen.registry.subscreen.library.component

import android.content.res.Configuration
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.EventSeat
import androidx.compose.material.icons.outlined.MailOutline
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.tooling.preview.Preview
import it.attendance100.mybicocca.core.resources.R
import it.attendance100.mybicocca.domain.model.library.LibrarySentBooking
import it.attendance100.mybicocca.ui.screen.registry.subscreen.library.LibraryPreview
import it.attendance100.mybicocca.ui.screen.registry.subscreen.library.LibraryPreviewDefaults
import it.attendance100.mybicocca.ui.screen.registry.subscreen.library.LibraryTestTags
import it.attendance100.mybicocca.ui.theme.PreviewBgDark
import java.time.LocalTime

/**
 * Final booking step when Affluences did not tell whether it kept the seat: sends the student to
 * "My bookings" for a linked account, or to the inbox otherwise, before booking again.
 */
@Composable
internal fun BookingUnclearPage(
    booking: LibrarySentBooking,
    onGoToBookings: () -> Unit,
    onLinkBookings: () -> Unit,
    onDone: () -> Unit,
    modifier: Modifier = Modifier,
) {
    BookingFollowUpPage(
        title = stringResource(R.string.library_booking_unclear_title),
        body = if (booking.linked) {
            stringResource(R.string.library_booking_unclear_linked_body)
        } else {
            stringResource(R.string.library_booking_unclear_body, booking.email)
        },
        bodyIcon = if (booking.linked) Icons.Outlined.EventSeat else Icons.Outlined.MailOutline,
        libraryName = booking.libraryName,
        zoneName = booking.zoneName,
        seatName = booking.seatName,
        date = booking.date,
        startTime = booking.startTime,
        durationMinutes = booking.durationMinutes,
        byEmail = !booking.linked,
        onPrimary = if (booking.linked) onGoToBookings else onLinkBookings,
        onDone = onDone,
        modifier = modifier.testTag(LibraryTestTags.BOOKING_UNCLEAR_PAGE),
        unclear = true,
    )
}

@Composable
private fun BookingUnclearPreview(dark: Boolean, linked: Boolean) {
    LibraryPreview(dark = dark) {
        BookingUnclearPage(
            booking = LibrarySentBooking(
                libraryName = LibraryPreviewDefaults.Libraries.first().name,
                zoneName = LibraryPreviewDefaults.Zones.first().name,
                seatName = LibraryPreviewDefaults.Seats.first().shortName,
                date = LibraryPreviewDefaults.Today,
                startTime = LocalTime.of(14, 0),
                durationMinutes = 120,
                email = LibraryPreviewDefaults.Email,
                linked = linked,
            ),
            onGoToBookings = {},
            onLinkBookings = {},
            onDone = {},
        )
    }
}

@Preview(name = "BookingUnclear Linked · Light", showBackground = true)
@Composable
private fun BookingUnclearLinkedLightPreview() = BookingUnclearPreview(dark = false, linked = true)

@Preview(
    name = "BookingUnclear Linked · Dark",
    showBackground = true,
    uiMode = Configuration.UI_MODE_NIGHT_YES,
    backgroundColor = PreviewBgDark,
)
@Composable
private fun BookingUnclearLinkedDarkPreview() = BookingUnclearPreview(dark = true, linked = true)

@Preview(name = "BookingUnclear Email · Light", showBackground = true)
@Composable
private fun BookingUnclearEmailLightPreview() = BookingUnclearPreview(dark = false, linked = false)

@Preview(
    name = "BookingUnclear Email · Dark",
    showBackground = true,
    uiMode = Configuration.UI_MODE_NIGHT_YES,
    backgroundColor = PreviewBgDark,
)
@Composable
private fun BookingUnclearEmailDarkPreview() = BookingUnclearPreview(dark = true, linked = false)
