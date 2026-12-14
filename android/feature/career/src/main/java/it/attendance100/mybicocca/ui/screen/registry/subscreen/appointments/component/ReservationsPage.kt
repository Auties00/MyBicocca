package it.attendance100.mybicocca.ui.screen.registry.subscreen.appointments.component

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.EventNote
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import it.attendance100.mybicocca.core.resources.R
import it.attendance100.mybicocca.core.os.rememberHapticManager
import it.attendance100.mybicocca.core.state.Loadable
import it.attendance100.mybicocca.domain.model.appointment.AppointmentReservation
import it.attendance100.mybicocca.ui.component.feedback.EmptyState
import it.attendance100.mybicocca.ui.screen.registry.subscreen.appointments.AppointmentsTestTags

/**
 * Root page of the Appuntamenti sheet: this device's bookings, one [ReservationCard] each in a
 * scrollable column; "Prenota" is the round action in the sheet header. With no bookings, the
 * shared empty state renders height-bounded so it cannot stretch the sheet to full height (same
 * treatment as the ISEE sheet).
 */
@Composable
internal fun ReservationsPage(
    reservations: Loadable<List<AppointmentReservation>>,
    onOpenReservation: (AppointmentReservation) -> Unit,
    modifier: Modifier = Modifier,
) {
    val list = (reservations as? Loadable.Loaded)?.value.orEmpty()
    val haptic = rememberHapticManager()

    Column(
        modifier = modifier
            .fillMaxSize()
            .testTag(AppointmentsTestTags.RESERVATIONS_PAGE),
    ) {
        if (list.isEmpty()) {
            Box(
                modifier = Modifier
                    .fillMaxSize()
                    .padding(bottom = 16.dp)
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
                    .fillMaxSize()
                    .verticalScroll(rememberScrollState())
                    .padding(start = 24.dp, end = 24.dp, bottom = 24.dp)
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
    }
}
