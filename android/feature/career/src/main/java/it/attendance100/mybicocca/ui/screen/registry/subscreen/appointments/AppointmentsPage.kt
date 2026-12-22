package it.attendance100.mybicocca.ui.screen.registry.subscreen.appointments

import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.EditCalendar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import it.attendance100.mybicocca.core.resources.R
import it.attendance100.mybicocca.core.state.Loadable
import it.attendance100.mybicocca.domain.model.appointment.AppointmentReservation
import it.attendance100.mybicocca.ui.component.button.SheetHeaderActions
import it.attendance100.mybicocca.ui.component.button.SheetIconAction
import it.attendance100.mybicocca.ui.component.modal.SheetConfirmPage
import it.attendance100.mybicocca.ui.component.modal.SheetOutcome
import it.attendance100.mybicocca.ui.component.modal.SheetHeaderSpec
import it.attendance100.mybicocca.ui.component.modal.SheetPager
import it.attendance100.mybicocca.ui.component.modal.SheetResultPage
import it.attendance100.mybicocca.ui.component.modal.LockSheetWhile
import it.attendance100.mybicocca.ui.component.modal.rememberLastNonNull
import it.attendance100.mybicocca.ui.navigation.DisposableEffectOnPop
import it.attendance100.mybicocca.ui.screen.registry.subscreen.appointments.component.DonePage
import it.attendance100.mybicocca.ui.screen.registry.subscreen.appointments.component.FormPage
import it.attendance100.mybicocca.ui.screen.registry.subscreen.appointments.component.ReservationDetailPage
import it.attendance100.mybicocca.ui.screen.registry.subscreen.appointments.component.ReservationsPage
import it.attendance100.mybicocca.ui.screen.registry.subscreen.appointments.component.SectionsPage
import it.attendance100.mybicocca.ui.screen.registry.subscreen.appointments.component.SlotsPage
import it.attendance100.mybicocca.ui.screen.registry.subscreen.appointments.component.TypesPage
import it.attendance100.mybicocca.ui.screen.registry.subscreen.appointments.ext.displayName
import it.attendance100.mybicocca.ui.screen.registry.subscreen.appointments.ext.toDirectorySections
import it.attendance100.mybicocca.ui.screen.registry.subscreen.appointments.state.AppointmentsEvent
import it.attendance100.mybicocca.ui.screen.registry.subscreen.appointments.state.AppointmentsPage
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.io.File
import java.time.format.DateTimeFormatter
import java.util.Locale

private val DetailDateFormat = DateTimeFormatter.ofPattern("EEE d MMM", Locale.ITALIAN)
private val TimeFormat = DateTimeFormatter.ofPattern("HH:mm")

/**
 * Body of the Appuntamenti modal: the whole student-services appointment experience as a
 * single sheet entry whose container is owned by the navigation-level ModalSceneStrategy.
 *
 * A [SheetPager] (pinned morphing header over the body) renders a ViewModel-driven page stack
 * (mirroring the maps Edifici sheet): the root lists this device's reservations, a row pushes
 * the reservation detail, and the round "Prenota" in its header walks the booking wizard
 * (sections -> types -> slots -> form -> done). Cancel confirmations and cancel/booking/download outcomes render as view-side
 * pages layered over the pager; system back dismisses those first, then walks the pager up one
 * level. While a booking is being submitted, back and sheet dismissal are blocked. A reservation
 * cancelled elsewhere pops its detail page once the live list drops it. Downloaded reservation
 * PDFs are written to the cache directory and handed to [onOpenPdf]; the sheet keeps its flow
 * under the viewer. When the sheet is closed (its entry leaves the back stack) the pager rewinds
 * to the root and the booking session is forgotten, so a re-open starts clean.
 */
@Composable
fun AppointmentsPage(
    viewModel: AppointmentsViewModel,
    onOpenPdf: (localPath: String, fileName: String) -> Unit,
) {
    DisposableEffectOnPop { viewModel.resetNavigation() }

    run {
        val context = androidx.compose.ui.platform.LocalContext.current
        var outcome by remember { mutableStateOf<SheetOutcome?>(null) }
        var outcomeKind by remember { mutableStateOf(AppointmentsOutcomeKind.Cancellation) }
        var pendingCancel by remember { mutableStateOf<AppointmentReservation?>(null) }

        val backStack by viewModel.backStack.collectAsStateWithLifecycle()
        val services by viewModel.services.collectAsStateWithLifecycle()
        val syncStatus by viewModel.syncStatus.collectAsStateWithLifecycle()
        val reservations by viewModel.reservations.collectAsStateWithLifecycle()
        val cancellingCode by viewModel.cancellingCode.collectAsStateWithLifecycle()
        val bookingService by viewModel.bookingService.collectAsStateWithLifecycle()
        val selectedDate by viewModel.selectedDate.collectAsStateWithLifecycle()
        val selectedSlot by viewModel.selectedSlot.collectAsStateWithLifecycle()
        val submitting by viewModel.submitting.collectAsStateWithLifecycle()
        val bookedReservation by viewModel.bookedReservation.collectAsStateWithLifecycle()
        val hasMultipleCareers by viewModel.hasMultipleCareers.collectAsStateWithLifecycle()
        val pendingReservationCode by viewModel.pendingReservationCode.collectAsStateWithLifecycle()

        val strAppointmentsBookingFailed = stringResource(R.string.appointments_booking_failed)
        val strAppointmentsCancelled = stringResource(R.string.appointments_cancelled)
        val strAppointmentsCancelFailed = stringResource(R.string.appointments_cancel_failed)
        val strAppointmentsPdfFailed = stringResource(R.string.appointments_pdf_failed)
        val current = backStack.last()
        val depth = backStack.lastIndex
        val reservationList = (reservations as? Loadable.Loaded)?.value.orEmpty()

        LaunchedEffect(Unit) {
            viewModel.events.collect { event ->
                when (event) {
                    AppointmentsEvent.ReservationCancelled -> {
                        outcomeKind = AppointmentsOutcomeKind.Cancellation
                        outcome = SheetOutcome.Success(strAppointmentsCancelled)
                    }

                    is AppointmentsEvent.CancelFailed -> {
                        outcomeKind = AppointmentsOutcomeKind.Cancellation
                        outcome = SheetOutcome.Error(
                            strAppointmentsCancelFailed,
                            event.cause
                        )
                    }

                    is AppointmentsEvent.PdfReady -> {
                        val path = withContext(Dispatchers.IO) {
                            val dir = File(context.cacheDir, "appointments").apply { mkdirs() }
                            File(dir, event.fileName).apply { writeBytes(event.bytes) }.absolutePath
                        }
                        onOpenPdf(path, event.fileName)
                    }

                    is AppointmentsEvent.PdfFailed -> {
                        outcomeKind = AppointmentsOutcomeKind.Document
                        outcome = SheetOutcome.Error(
                            strAppointmentsPdfFailed,
                            event.cause
                        )
                    }

                    is AppointmentsEvent.BookingFailed -> {
                        outcomeKind = AppointmentsOutcomeKind.Booking
                        outcome = SheetOutcome.Error(
                            strAppointmentsBookingFailed,
                            event.cause
                        )
                    }
                }
            }
        }

        val detailReservation: AppointmentReservation? = (current as? AppointmentsPage.ReservationDetail)
            ?.let { page -> reservationList.firstOrNull { it.code == page.code } }
        LaunchedEffect(current, reservations, reservationList) {
            if (reservations is Loadable.Loaded &&
                current is AppointmentsPage.ReservationDetail &&
                detailReservation == null
            ) {
                viewModel.back()
            }
        }
        LaunchedEffect(pendingReservationCode, reservations) {
            val code = pendingReservationCode ?: return@LaunchedEffect
            val loaded = reservations as? Loadable.Loaded ?: return@LaunchedEffect
            val match = loaded.value.firstOrNull { it.code == code }
            if (match != null) {
                outcome = null
                pendingCancel = null
                viewModel.openReservation(match)
            }
            viewModel.clearPendingReservation()
        }

        val display: AppointmentsDisplay = when {
            outcome != null -> AppointmentsDisplay.Outcome
            pendingCancel != null -> AppointmentsDisplay.ConfirmCancel
            else -> AppointmentsDisplay.Page(current)
        }

        // A booking in flight cannot be abandoned half-way: lock swipe/scrim/back dismissal.
        LockSheetWhile(submitting)

        // System back dismisses the overlays first, then walks the pager up one level; it is
        // blocked while a booking is being submitted.
        val backTo: AppointmentsDisplay? = when (display) {
            AppointmentsDisplay.Outcome ->
                if (pendingCancel != null) AppointmentsDisplay.ConfirmCancel else AppointmentsDisplay.Page(current)

            AppointmentsDisplay.ConfirmCancel -> AppointmentsDisplay.Page(current)
            is AppointmentsDisplay.Page ->
                if (depth > 0 && !submitting) AppointmentsDisplay.Page(backStack[depth - 1]) else null
        }

        // While the confirmation slides out its reservation is already cleared; keep its header readable.
        val shownCancel = rememberLastNonNull(pendingCancel)

        val sections = (services as? Loadable.Loaded)?.value?.toDirectorySections().orEmpty()
        val serviceName = bookingService?.displayName.orEmpty()
        val slotRecap = listOfNotNull(
            selectedDate?.format(DetailDateFormat)?.replaceFirstChar { it.titlecase(Locale.ITALIAN) },
            selectedSlot?.start?.format(TimeFormat)?.let { stringResource(R.string.registry_time_at, it) },
        ).joinToString(" · ").ifBlank { null }

        SheetPager(
            page = display,
            depth = { displayDepth(it) },
            backTo = backTo,
            onBack = {
                when {
                    outcome != null -> outcome = null
                    pendingCancel != null -> pendingCancel = null
                    else -> viewModel.back()
                }
            },
            modifier = Modifier.testTag(AppointmentsTestTags.ROOT),
            key = { displayKey(it) },
            header = { target ->
                SheetHeaderSpec(
                    title = when (target) {
                        AppointmentsDisplay.Outcome -> stringResource(
                            when (outcomeKind) {
                                AppointmentsOutcomeKind.Cancellation -> R.string.appointments_result_cancellation_title
                                AppointmentsOutcomeKind.Document -> R.string.appointments_result_document_title
                                AppointmentsOutcomeKind.Booking -> R.string.appointments_result_booking_title
                            },
                        )
                        AppointmentsDisplay.ConfirmCancel -> stringResource(R.string.appointments_cancel_title)
                        is AppointmentsDisplay.Page -> when (val page = target.page) {
                            AppointmentsPage.Reservations -> stringResource(R.string.appointments_title)
                            is AppointmentsPage.ReservationDetail ->
                                reservationList.firstOrNull { it.code == page.code }?.serviceName
                                    ?: stringResource(R.string.appointments_single)

                            AppointmentsPage.Sections -> stringResource(R.string.appointments_book)
                            is AppointmentsPage.Types -> page.sectionName
                            AppointmentsPage.Slots -> serviceName.ifBlank { stringResource(R.string.appointments_book) }
                            AppointmentsPage.Form -> serviceName.ifBlank { stringResource(R.string.appointments_confirm) }
                            AppointmentsPage.Done -> stringResource(R.string.appointments_confirmed)
                        }
                    },
                    subtitle = when (target) {
                        AppointmentsDisplay.Outcome -> when (outcomeKind) {
                            AppointmentsOutcomeKind.Cancellation -> shownCancel?.serviceName
                            AppointmentsOutcomeKind.Document -> detailReservation?.serviceName
                            AppointmentsOutcomeKind.Booking -> serviceName.ifBlank { null }
                        } ?: stringResource(R.string.appointments_title)
                        AppointmentsDisplay.ConfirmCancel -> shownCancel?.serviceName
                            ?: stringResource(R.string.appointments_single)
                        is AppointmentsDisplay.Page -> when (val page = target.page) {
                            AppointmentsPage.Reservations ->
                                if (reservations !is Loadable.Loaded) null
                                else if (reservationList.isEmpty()) stringResource(R.string.appointments_no_reservations)
                                else pluralStringResource(
                                    R.plurals.appointments_reservation_count,
                                    reservationList.size,
                                    reservationList.size
                                )
                            is AppointmentsPage.ReservationDetail -> stringResource(R.string.appointments_details)
                            AppointmentsPage.Sections -> stringResource(R.string.appointments_choose_service)
                            is AppointmentsPage.Types -> sections.firstOrNull { it.name == page.sectionName }?.caption
                                ?: stringResource(R.string.appointments_choose_service)
                            AppointmentsPage.Slots -> stringResource(R.string.appointments_choose_date_time)
                            AppointmentsPage.Form -> slotRecap ?: stringResource(R.string.appointments_details)
                            AppointmentsPage.Done -> serviceName.ifBlank { null }
                                ?: stringResource(R.string.appointments_single)
                        }
                    },
                    showBack = when (target) {
                        AppointmentsDisplay.Outcome -> false
                        AppointmentsDisplay.ConfirmCancel -> true
                        is AppointmentsDisplay.Page -> !submitting
                    },
                    trailing = if (target == AppointmentsDisplay.Page(AppointmentsPage.Reservations) && hasMultipleCareers) {
                        {
                            SheetHeaderActions {
                                SheetIconAction(
                                    icon = Icons.Outlined.EditCalendar,
                                    label = stringResource(R.string.appointments_book_button),
                                    onClick = viewModel::openSections,
                                    brand = true,
                                    modifier = Modifier.testTag(AppointmentsTestTags.PRENOTA_BUTTON),
                                )
                            }
                        }
                    } else {
                        null
                    },
                )
            },
        ) { shown ->
            when (shown) {
                AppointmentsDisplay.Outcome -> outcome?.let { current ->
                    SheetResultPage(outcome = current, onDismiss = { outcome = null })
                }

                AppointmentsDisplay.ConfirmCancel -> pendingCancel?.let { reservation ->
                    SheetConfirmPage(
                        body = stringResource(
                            R.string.appointments_cancel_body,
                            reservation.serviceName
                        ),
                        onConfirm = {
                            pendingCancel = null
                            viewModel.cancel(reservation)
                        },
                        onKeep = { pendingCancel = null },
                    )
                }

                is AppointmentsDisplay.Page -> when (val page = shown.page) {
                    AppointmentsPage.Reservations -> ReservationsPage(
                        reservations = reservations,
                        onOpenReservation = viewModel::openReservation,
                        onPrenota = if (!hasMultipleCareers) viewModel::openSections else null,
                    )

                    is AppointmentsPage.ReservationDetail -> {
                        val reservation = reservationList.firstOrNull { it.code == page.code }
                        if (reservation != null) {
                            ReservationDetailPage(
                                reservation = reservation,
                                isCancelling = cancellingCode == reservation.code,
                                onCancel = { pendingCancel = it },
                            )
                        }
                    }

                    AppointmentsPage.Sections -> SectionsPage(
                        services = services,
                        syncStatus = syncStatus,
                        onRetry = viewModel::refresh,
                        onOpenSection = { viewModel.openSection(it.name) },
                    )

                    is AppointmentsPage.Types -> TypesPage(
                        services = sections.firstOrNull { it.name == page.sectionName }?.services.orEmpty(),
                        onStartBooking = viewModel::startBooking,
                    )

                    AppointmentsPage.Slots -> SlotsPage(viewModel = viewModel)

                    AppointmentsPage.Form -> FormPage(viewModel = viewModel)

                    AppointmentsPage.Done -> DonePage(
                        serviceName = serviceName,
                        reservation = bookedReservation,
                        onDone = viewModel::finishBooking,
                    )
                }
            }
        }
    }
}

/**
 * What the sheet body currently shows. The ViewModel owns the page back stack; the
 * cancel-confirm and outcome pages are view-side overlays layered on top of it.
 */
private sealed interface AppointmentsDisplay {
    data class Page(val page: AppointmentsPage) : AppointmentsDisplay
    data object ConfirmCancel : AppointmentsDisplay
    data object Outcome : AppointmentsDisplay
}

/** The operation an outcome page reports on, naming its header. */
private enum class AppointmentsOutcomeKind { Cancellation, Document, Booking }

private fun displayDepth(display: AppointmentsDisplay): Int = when (display) {
    is AppointmentsDisplay.Page -> pageDepth(display.page)
    AppointmentsDisplay.ConfirmCancel -> 2
    AppointmentsDisplay.Outcome -> 6
}

private fun displayKey(display: AppointmentsDisplay): String = when (display) {
    is AppointmentsDisplay.Page -> display.page.key
    AppointmentsDisplay.ConfirmCancel -> "confirm_cancel"
    AppointmentsDisplay.Outcome -> "outcome"
}

private fun pageDepth(page: AppointmentsPage): Int = when (page) {
    AppointmentsPage.Reservations -> 0
    is AppointmentsPage.ReservationDetail -> 1
    AppointmentsPage.Sections -> 1
    is AppointmentsPage.Types -> 2
    AppointmentsPage.Slots -> 3
    AppointmentsPage.Form -> 4
    AppointmentsPage.Done -> 5
}
