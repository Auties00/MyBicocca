package it.attendance100.mybicocca.ui.screen.calendar.subscreen.calendarImport

import androidx.compose.runtime.Composable
import androidx.compose.ui.res.stringResource
import it.attendance100.mybicocca.core.resources.R
import it.attendance100.mybicocca.ui.component.scanner.QrScannerManualEntry
import it.attendance100.mybicocca.ui.component.scanner.QrScannerScreen

/** QR scanner specialized for scanning or pasting a shared calendar link. */
@Composable
fun CalendarQrScannerScreen(
    onResult: (String) -> Unit,
    onClose: () -> Unit,
) {
    QrScannerScreen(
        hint = stringResource(R.string.calendar_qr_hint),
        onResult = onResult,
        onClose = onClose,
        manualEntry = QrScannerManualEntry(
            title = stringResource(R.string.calendar_qr_manual_title),
            description = stringResource(R.string.calendar_qr_manual_description),
            fieldLabel = stringResource(R.string.onboarding_shared_calendars_link),
            confirmLabel = stringResource(R.string.onboarding_shared_calendars_open),
        ),
    )
}
