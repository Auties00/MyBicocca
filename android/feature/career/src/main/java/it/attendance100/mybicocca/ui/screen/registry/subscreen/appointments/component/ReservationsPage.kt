package it.attendance100.mybicocca.ui.screen.registry.subscreen.appointments.component

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.EventNote
import androidx.compose.material.icons.outlined.EditCalendar
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import it.attendance100.mybicocca.ui.component.modal.sheetBodyWeight
import it.attendance100.mybicocca.ui.component.modal.fillSheetPage
import it.attendance100.mybicocca.core.resources.R
import it.attendance100.mybicocca.core.os.rememberHapticManager
import it.attendance100.mybicocca.core.state.Loadable
import it.attendance100.mybicocca.domain.model.appointment.AppointmentReservation
import it.attendance100.mybicocca.ui.component.feedback.EmptyState
import it.attendance100.mybicocca.ui.component.modal.sheetScrollClip
import it.attendance100.mybicocca.ui.screen.registry.subscreen.appointments.AppointmentsTestTags
import it.attendance100.mybicocca.ui.theme.LocalDarkTheme

/**
 * Root page of the Appuntamenti sheet: this device's bookings, one [ReservationCard] each in a
 * scrollable column. For single-career accounts, [onPrenota] is non-null and renders the pinned
 * brand-filled "Prenota" footer; for multi-career accounts, "Prenota" lives in the sheet header
 * to match the other Segreterie modals.
 */
@Composable
internal fun ReservationsPage(
    reservations: Loadable<List<AppointmentReservation>>,
    onOpenReservation: (AppointmentReservation) -> Unit,
    onPrenota: (() -> Unit)? = null,
    modifier: Modifier = Modifier,
) {
    val list = (reservations as? Loadable.Loaded)?.value.orEmpty()
    val haptic = rememberHapticManager()

    Column(
        modifier = modifier
            .fillSheetPage()
            .testTag(AppointmentsTestTags.RESERVATIONS_PAGE),
    ) {
        if (list.isEmpty()) {
            Box(
                modifier = Modifier
                    .sheetBodyWeight(this)
                    .fillMaxWidth()
                    .padding(bottom = if (onPrenota != null) 4.dp else 16.dp)
                    .testTag(AppointmentsTestTags.RESERVATIONS_EMPTY),
            ) {
                EmptyState(
                    icon = Icons.AutoMirrored.Outlined.EventNote,
                    title = stringResource(R.string.appointments_no_appointments),
                    body = stringResource(R.string.appointments_no_appointments_body),
                )
            }
        } else {
            Column(
                modifier = Modifier
                    .sheetBodyWeight(this)
                    .fillMaxWidth()
                    .padding(horizontal = 24.dp)
                    .sheetScrollClip(aboveFooter = onPrenota != null)
                    .verticalScroll(rememberScrollState())
                    .padding(bottom = if (onPrenota != null) 8.dp else 24.dp)
                    .testTag(AppointmentsTestTags.RESERVATIONS_LIST),
                verticalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                list.forEach { reservation ->
                    ReservationCard(
                        reservation = reservation,
                        onClick = { haptic.tap(); onOpenReservation(reservation) },
                    )
                }
            }
        }

        if (onPrenota != null) {
            PrenotaButton(
                onClick = { haptic.tap(); onPrenota() },
                modifier = Modifier
                    .padding(start = 24.dp, end = 24.dp, top = 12.dp, bottom = 24.dp)
                    .testTag(AppointmentsTestTags.PRENOTA_BUTTON),
            )
        }
    }
}

@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun PrenotaButton(onClick: () -> Unit, modifier: Modifier = Modifier) {
    val scheme = MaterialTheme.colorScheme
    val dark = LocalDarkTheme.current
    Button(
        onClick = onClick,
        shapes = ButtonDefaults.shapes(),
        modifier = modifier
            .fillMaxWidth()
            .heightIn(min = ButtonDefaults.MediumContainerHeight),
        contentPadding = ButtonDefaults.MediumContentPadding,
        colors = ButtonDefaults.buttonColors(
            containerColor = if (dark) scheme.primaryContainer else scheme.primary,
            contentColor = if (dark) scheme.onPrimaryContainer else scheme.onPrimary,
        ),
    ) {
        Icon(Icons.Outlined.EditCalendar, contentDescription = null, modifier = Modifier.size(20.dp))
        Spacer(Modifier.width(8.dp))
        Text(
            stringResource(R.string.appointments_book_button),
            style = MaterialTheme.typography.titleMedium,
            fontWeight = FontWeight.SemiBold,
        )
    }
}
