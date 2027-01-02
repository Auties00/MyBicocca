package it.attendance100.mybicocca.ui.screen.registry.subscreen.appelli

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.CloudOff
import androidx.compose.material.icons.outlined.EditCalendar
import androidx.compose.material.icons.outlined.EventAvailable
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.ButtonGroupDefaults
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.hilt.lifecycle.viewmodel.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.LocalViewModelStoreOwner
import it.attendance100.mybicocca.domain.model.account.AccountService
import it.attendance100.mybicocca.ui.component.modal.sheetBodyWeight
import it.attendance100.mybicocca.ui.component.modal.fillSheetState
import it.attendance100.mybicocca.ui.component.modal.fillSheetPage
import it.attendance100.mybicocca.core.resources.R
import it.attendance100.mybicocca.core.os.rememberHapticManager
import it.attendance100.mybicocca.core.state.Loadable
import it.attendance100.mybicocca.core.state.SyncStatus
import it.attendance100.mybicocca.core.state.valueOrNull
import it.attendance100.mybicocca.core.time.AppClock
import it.attendance100.mybicocca.domain.model.exam.BookedExam
import it.attendance100.mybicocca.domain.model.career.CareerId
import it.attendance100.mybicocca.domain.model.career.CareerInView
import it.attendance100.mybicocca.domain.model.sync.SavedData
import it.attendance100.mybicocca.ui.component.button.RetryButton
import it.attendance100.mybicocca.ui.component.button.SheetHeaderActions
import it.attendance100.mybicocca.ui.component.button.SheetIconAction
import it.attendance100.mybicocca.ui.component.career.CareerPager
import it.attendance100.mybicocca.ui.component.career.CareerSwitch
import it.attendance100.mybicocca.ui.component.career.rememberCareerPagerState
import it.attendance100.mybicocca.ui.component.career.ClosedCareerMessage
import it.attendance100.mybicocca.ui.component.career.closedCareerSubtitle
import it.attendance100.mybicocca.ui.component.feedback.SavedDataNotice
import it.attendance100.mybicocca.ui.component.feedback.friendlyMessage
import it.attendance100.mybicocca.ui.component.feedback.rememberMinDurationLoading
import it.attendance100.mybicocca.ui.component.modal.SheetLoadingIndicator
import it.attendance100.mybicocca.ui.component.modal.SheetMessage
import it.attendance100.mybicocca.ui.component.modal.SheetOutcome
import it.attendance100.mybicocca.ui.component.modal.SheetHeaderSpec
import it.attendance100.mybicocca.ui.component.modal.SheetPager
import it.attendance100.mybicocca.ui.component.modal.SheetResultPage
import it.attendance100.mybicocca.ui.component.modal.LockSheetWhile
import it.attendance100.mybicocca.ui.component.modal.rememberLastNonNull
import it.attendance100.mybicocca.ui.component.modal.sheetScrollClip
import it.attendance100.mybicocca.ui.component.screen.LoadAfterSignIn
import it.attendance100.mybicocca.ui.navigation.DisposableEffectOnPop
import it.attendance100.mybicocca.ui.screen.registry.subscreen.appelli.component.BookedExamCard
import it.attendance100.mybicocca.ui.screen.registry.subscreen.appelli.ext.displayTitle
import it.attendance100.mybicocca.ui.screen.registry.subscreen.appelli.state.BookedEvent
import it.attendance100.mybicocca.ui.screen.registry.subscreen.appelli.state.BookedFilter
import it.attendance100.mybicocca.ui.screen.registry.subscreen.appelli.state.CancelActionState
import it.attendance100.mybicocca.ui.screen.registry.subscreen.appelli.state.DocDownloadState
import it.attendance100.mybicocca.ui.screen.registry.subscreen.appelli.state.groupByFilter
import it.attendance100.mybicocca.ui.screen.registry.subscreen.appelli.subscreen.bookedExamDetail.BookedExamDetailPage
import it.attendance100.mybicocca.ui.screen.registry.subscreen.booking.BookableExamsViewModel
import it.attendance100.mybicocca.ui.screen.registry.subscreen.booking.BookingSheetViewModel
import it.attendance100.mybicocca.ui.screen.registry.subscreen.booking.CallPage
import it.attendance100.mybicocca.ui.screen.registry.subscreen.booking.ConfirmPage
import it.attendance100.mybicocca.ui.screen.registry.subscreen.booking.ExamCalendarPage
import it.attendance100.mybicocca.ui.screen.registry.subscreen.booking.headerSubtitle
import it.attendance100.mybicocca.ui.screen.registry.subscreen.booking.rootSubtitle
import it.attendance100.mybicocca.ui.screen.registry.subscreen.booking.state.BookingActionState
import it.attendance100.mybicocca.ui.screen.registry.subscreen.booking.state.BookingSheetEvent
import it.attendance100.mybicocca.ui.screen.registry.subscreen.booking.state.BookingSheetStep
import it.attendance100.mybicocca.ui.screen.registry.subscreen.booking.state.courseGroupKey
import it.attendance100.mybicocca.ui.screen.registry.subscreen.booking.state.groupByCourse
import it.attendance100.mybicocca.ui.screen.registry.subscreen.booking.title
import it.attendance100.mybicocca.ui.screen.registry.subscreen.taxes.openPdfDocument
import it.attendance100.mybicocca.ui.theme.LocalDarkTheme
import it.attendance100.mybicocca.ui.theme.LocalIsOnline
import kotlinx.coroutines.flow.collectLatest
import java.time.LocalDate

/**
 * Appelli: the unified exams modal folding the student's prenotazioni and the Prenota esame
 * flow into one sheet. The root lists the active prenotazioni of the career in view (career switch
 * at its foot). The round Prenota button in the header, off for a closed career, pushes
 * the booking sub-flow (bookable calendar -> appello -> conferma) as deeper
 * pages of the same sheet; the booking detail, the cancel confirmation and the outcome
 * result page are further pages of the same [SheetPager], all beneath one pinned morphing
 * header. System back walks the pager up one level (predictively, header and body in
 * lockstep) before dismissing.
 *
 * ModalSceneStrategy owns the sheet container; this composable owns the multi-level page
 * state machine. Three shell-scoped ViewModels feed it: [viewModel] for the booked
 * list (cancel, slip download), [bookableViewModel] for the bookable calendar — hit only
 * once the user actually enters the booking flow — and [sheetViewModel] for the booking
 * action. Because the booked VM outlives the sheet, a re-open renders the cached snapshot
 * instantly while a refresh runs; the root covers first-load failure (retry page),
 * minimum-duration loading, and the empty state. The detail page re-derives its booking
 * from the live list by identity key, so a refresh updates it in place and an optimistic
 * cancel drops the pager back to the list rather than rendering a stale snapshot. A pending
 * deep-link focus (from a libretto course) opens straight into the booking calendar.
 *
 * While a booking call is in flight the sheet locks via [LockSheetWhile] — swipe,
 * scrim tap and back go inert so it can't be torn down mid-submit (the result page needs a
 * living sheet). A confirmed booking refreshes both lists and lands back on the root with a
 * success result page; a failed booking returns to the calendar with the error carried by
 * the result page.
 */
@Composable
fun AppelliPage(
    bookableViewModel: BookableExamsViewModel,
    viewModel: BookedExamsViewModel,
    sheetViewModel: BookingSheetViewModel = hiltViewModel(
        checkNotNull(
            LocalViewModelStoreOwner.current
        ) {
            "No ViewModelStoreOwner was provided via LocalViewModelStoreOwner"
        }, null
    ),
) {
    val strAppelliPdfOpenFailed = stringResource(R.string.appelli_pdf_open_failed)
    val strAppelliBookingCancelled = stringResource(R.string.appelli_booking_cancelled)
    val strAppelliBookingFailed = stringResource(R.string.appelli_booking_failed)
    val strAppelliBookingConfirmed = stringResource(R.string.appelli_booking_confirmed)
    val strAppelliCancellationFailed = stringResource(R.string.appelli_cancellation_failed)

    val bookingsData by viewModel.bookings.collectAsStateWithLifecycle()
    val bookingsByCareer by viewModel.bookingsByCareer.collectAsStateWithLifecycle()
    val statusByCareer by viewModel.statusByCareer.collectAsStateWithLifecycle()
    val cancelAction by viewModel.cancelAction.collectAsStateWithLifecycle()
    val docDownload by viewModel.docDownload.collectAsStateWithLifecycle()

    val callsData by bookableViewModel.examCalls.collectAsStateWithLifecycle()
    val callsSync by bookableViewModel.syncStatus.collectAsStateWithLifecycle()
    val callsByCareer by bookableViewModel.examCallsByCareer.collectAsStateWithLifecycle()
    val callsStatusByCareer by bookableViewModel.statusByCareer.collectAsStateWithLifecycle()
    val pendingFocus by bookableViewModel.pendingFocusCourseKey.collectAsStateWithLifecycle()
    val pendingBookingKey by viewModel.pendingBookingKey.collectAsStateWithLifecycle()
    val pendingCallKey by bookableViewModel.pendingCallKey.collectAsStateWithLifecycle()
    val view by viewModel.careers.collectAsStateWithLifecycle()
    val todo by bookableViewModel.todo.collectAsStateWithLifecycle()
    val closed = view?.isClosed == true

    val target by sheetViewModel.target.collectAsStateWithLifecycle()
    val step by sheetViewModel.step.collectAsStateWithLifecycle()
    val action by sheetViewModel.bookingAction.collectAsStateWithLifecycle()
    val submitting = action is BookingActionState.InProgress

    LaunchedEffect(viewModel) {
        if (viewModel.bookings.value is Loadable.Loaded) viewModel.refresh()
    }
    DisposableEffectOnPop {
        viewModel.clearPendingBooking()
        bookableViewModel.clearPendingCall()
    }

    val loaded = bookingsData is Loadable.Loaded
    val bookings = bookingsData.valueOrNull().orEmpty()
    val today = remember { LocalDate.now(AppClock.clock) }
    val active = remember(bookings, today) {
        bookings.groupByFilter(today)[BookedFilter.Active].orEmpty()
    }

    val callsLoaded = callsData is Loadable.Loaded
    val callGroups = (callsData as? Loadable.Loaded)?.let { snapshot ->
        remember(snapshot) { snapshot.value.groupByCourse() }
    }

    var detailKey by rememberSaveable { mutableStateOf<String?>(null) }
    var confirmingCancel by rememberSaveable { mutableStateOf(false) }
    var booking by rememberSaveable { mutableStateOf(false) }
    var outcome by remember { mutableStateOf<SheetOutcome?>(null) }
    var outcomeKind by remember { mutableStateOf(AppelliOutcomeKind.Booking) }
    val detailBooking = detailKey?.let { key -> bookings.firstOrNull { it.identityKey() == key } }

    LaunchedEffect(pendingFocus, closed) { if (pendingFocus != null && !closed) booking = true }
    LaunchedEffect(booking) { if (booking) bookableViewModel.refresh() }
    // An exam picked to book, maybe with a note.
    LoadAfterSignIn(AccountService.ESSE3, unsent = target != null) {
        viewModel.refresh()
        bookableViewModel.refresh()
    }

    LaunchedEffect(pendingBookingKey, bookingsData, bookingsByCareer, statusByCareer, view) {
        val targetKey = pendingBookingKey ?: return@LaunchedEffect
        val inCurrent = bookings.firstOrNull { it.key == targetKey }
        if (inCurrent != null) {
            booking = false
            confirmingCancel = false
            outcome = null
            sheetViewModel.close()
            detailKey = inCurrent.identityKey()
            viewModel.clearPendingBooking()
            return@LaunchedEffect
        }
        val otherEntry = bookingsByCareer.entries.firstOrNull { (_, loadable) ->
            loadable.valueOrNull()?.any { it.key == targetKey } == true
        }
        if (otherEntry != null) {
            if (view?.id != otherEntry.key) {
                viewModel.showCareer(otherEntry.key)
            }
            return@LaunchedEffect
        }
        val currentDone = bookingsData is Loadable.Loaded ||
            (view?.id?.let { statusByCareer[it] is SyncStatus.Failed } == true)
        val openDone = view?.openCareers.orEmpty().all { career ->
            bookingsByCareer[career.id] is Loadable.Loaded || statusByCareer[career.id] is SyncStatus.Failed
        }
        if (currentDone && openDone) {
            viewModel.clearPendingBooking()
        }
    }

    LaunchedEffect(pendingCallKey, callsData, callsByCareer, callsStatusByCareer, view, closed) {
        val targetKey = pendingCallKey ?: return@LaunchedEffect
        val activeView = view
        val inCurrent = callsData.valueOrNull()?.firstOrNull { it.key == targetKey }
        if (inCurrent != null && activeView != null && !closed) {
            detailKey = null
            confirmingCancel = false
            outcome = null
            booking = true
            bookableViewModel.requestFocus(inCurrent.courseGroupKey())
            sheetViewModel.openInCareer(inCurrent, activeView.id)
            bookableViewModel.clearPendingCall()
            return@LaunchedEffect
        }
        val otherEntry = callsByCareer.entries.firstOrNull { (_, loadable) ->
            loadable.valueOrNull()?.any { it.key == targetKey } == true
        }
        if (otherEntry != null) {
            if (activeView?.id != otherEntry.key) {
                viewModel.showCareer(otherEntry.key)
            } else if (closed) {
                bookableViewModel.clearPendingCall()
            }
            return@LaunchedEffect
        }
        val currentDone = callsData is Loadable.Loaded ||
            (activeView?.id?.let { callsStatusByCareer[it] is SyncStatus.Failed } == true)
        val openDone = activeView?.openCareers.orEmpty().all { career ->
            callsByCareer[career.id] is Loadable.Loaded || callsStatusByCareer[career.id] is SyncStatus.Failed
        }
        if (currentDone && openDone) {
            if (!closed) {
                detailKey = null
                confirmingCancel = false
                outcome = null
                booking = true
                callsData.valueOrNull()
                    ?.firstOrNull { it.key.activityId == targetKey.activityId }
                    ?.let { bookableViewModel.requestFocus(it.courseGroupKey()) }
            }
            bookableViewModel.clearPendingCall()
        }
    }

    // Opening a booking's detail lazily fetches its live numIscritti (see loadTotalBookings).
    val callTotals by viewModel.callTotals.collectAsStateWithLifecycle()
    LaunchedEffect(detailBooking?.key) { detailBooking?.let(viewModel::loadTotalBookings) }

    // The page under the result overlay: where dismissing the result lands.
    val flowPage = when {
        detailBooking != null && confirmingCancel -> AppelliPage.ConfirmCancel
        detailBooking != null -> AppelliPage.Detail
        target != null && step == BookingSheetStep.Confirm -> AppelliPage.BookingConfirm
        target != null -> AppelliPage.BookingCall
        booking -> AppelliPage.BookingCalendar
        else -> AppelliPage.Root
    }
    val page = if (outcome != null) AppelliPage.Result else flowPage

    LockSheetWhile(submitting)

    run {
        val context = LocalContext.current

        LaunchedEffect(viewModel) {
            viewModel.events.collectLatest { event ->
                when (event) {
                    BookedEvent.CancellationSucceeded -> {
                        outcomeKind = AppelliOutcomeKind.Cancellation
                        confirmingCancel = false
                        detailKey = null
                        outcome =
                            SheetOutcome.Success(strAppelliBookingCancelled)
                    }

                    is BookedEvent.CancellationFailed -> {
                        outcomeKind = AppelliOutcomeKind.Cancellation
                        outcome = SheetOutcome.Error(
                            strAppelliCancellationFailed,
                            event.cause
                        )
                    }

                    is BookedEvent.OpenPdf ->
                        runCatching { openPdfDocument(context, event.bytes, event.fileName) }
                            .onFailure {
                                outcomeKind = AppelliOutcomeKind.Document
                                outcome = SheetOutcome.Error(
                                    strAppelliPdfOpenFailed,
                                    it
                                )
                            }

                    is BookedEvent.ShowMessage -> {
                        outcomeKind = AppelliOutcomeKind.Document
                        outcome = SheetOutcome.Info(event.message.asString(context))
                    }
                }
            }
        }

        LaunchedEffect(sheetViewModel) {
            sheetViewModel.events.collectLatest { event ->
                when (event) {
                    BookingSheetEvent.BookedSuccessfully -> {
                        outcomeKind = AppelliOutcomeKind.Booking
                        sheetViewModel.close()
                        booking = false
                        viewModel.refresh()
                        bookableViewModel.refresh()
                        outcome =
                            SheetOutcome.Success(strAppelliBookingConfirmed)
                    }

                    is BookingSheetEvent.BookingFailed -> {
                        outcomeKind = AppelliOutcomeKind.Booking
                        sheetViewModel.close()
                        outcome = SheetOutcome.Error(
                            strAppelliBookingFailed,
                            event.cause
                        )
                    }
                }
            }
        }

        // While the detail or call slides out its state is already cleared; keep its page readable.
        val shownDetail = rememberLastNonNull(detailBooking)
        val shownTarget = rememberLastNonNull(target)

        SheetPager(
            page = page,
            depth = { it.depth },
            backTo = when (page) {
                AppelliPage.Result -> flowPage
                AppelliPage.ConfirmCancel -> AppelliPage.Detail
                AppelliPage.Detail -> AppelliPage.Root
                AppelliPage.BookingConfirm -> if (!submitting) AppelliPage.BookingCall else null
                AppelliPage.BookingCall -> AppelliPage.BookingCalendar
                AppelliPage.BookingCalendar -> AppelliPage.Root
                AppelliPage.Root -> null
            },
            onBack = {
                when (page) {
                    AppelliPage.Result -> outcome = null
                    AppelliPage.ConfirmCancel -> confirmingCancel = false
                    AppelliPage.Detail -> detailKey = null
                    AppelliPage.BookingConfirm -> if (!submitting) sheetViewModel.goBackToInfo()
                    AppelliPage.BookingCall -> sheetViewModel.close()
                    AppelliPage.BookingCalendar -> booking = false
                    AppelliPage.Root -> Unit
                }
            },
            key = { it.key },
            header = { shownPage ->
                SheetHeaderSpec(
                    title = when (shownPage) {
                        AppelliPage.Root -> stringResource(R.string.appelli_title)
                        AppelliPage.Detail -> shownDetail?.displayTitle() ?: stringResource(R.string.appelli_exam)
                        AppelliPage.ConfirmCancel -> stringResource(R.string.appelli_cancel_confirmation_title)
                        AppelliPage.BookingCalendar -> stringResource(R.string.appelli_book_exam)
                        AppelliPage.BookingCall -> shownTarget?.call?.title() ?: stringResource(R.string.appelli_exam)
                        AppelliPage.BookingConfirm -> stringResource(R.string.appelli_confirm_booking)
                        AppelliPage.Result -> stringResource(
                            when (outcomeKind) {
                                AppelliOutcomeKind.Booking -> R.string.appelli_result_booking_title
                                AppelliOutcomeKind.Cancellation -> R.string.appelli_result_cancellation_title
                                AppelliOutcomeKind.Document -> R.string.appelli_result_document_title
                            },
                        )
                    },
                    subtitle = when (shownPage) {
                        AppelliPage.Root -> when {
                            !loaded -> null
                            closed -> closedCareerSubtitle()
                            else -> activeSummary(active.size)
                        }
                        AppelliPage.Detail -> stringResource(R.string.appelli_booking_details)
                        AppelliPage.ConfirmCancel -> shownDetail?.displayTitle()
                        AppelliPage.BookingCalendar -> callGroups?.let { groups ->
                            val counts = rootSubtitle(groups)
                            view?.takeIf { it.several }?.let { "${it.name} · $counts" } ?: counts
                        }
                        AppelliPage.BookingCall -> shownTarget?.call?.headerSubtitle()
                        AppelliPage.BookingConfirm -> shownTarget?.call?.title()
                        AppelliPage.Result -> when (outcomeKind) {
                            AppelliOutcomeKind.Booking -> shownTarget?.call?.title()
                            AppelliOutcomeKind.Cancellation, AppelliOutcomeKind.Document -> shownDetail?.displayTitle()
                        } ?: stringResource(R.string.appelli_title)
                    },
                    showBack = when (shownPage) {
                        AppelliPage.Result -> false
                        AppelliPage.BookingConfirm -> !submitting
                        else -> true
                    },
                    trailing = if (shownPage == AppelliPage.Root && loaded && view?.several == true) {
                        {
                            SheetHeaderActions {
                                SheetIconAction(
                                    icon = Icons.Outlined.EditCalendar,
                                    label = stringResource(R.string.appelli_book),
                                    onClick = { booking = true },
                                    enabled = !closed,
                                    brand = true,
                                    modifier = Modifier.testTag(AppelliTestTags.PRENOTA_BUTTON),
                                )
                            }
                        }
                    } else {
                        null
                    },
                )
            },
        ) { current ->
            when (current) {
                AppelliPage.Root -> ActiveBody(
                    bookings = bookingsByCareer,
                    statuses = statusByCareer,
                    today = today,
                    onRetry = viewModel::refresh,
                    onOpenDetail = { detailKey = it.identityKey() },
                    onPrenota = { booking = true },
                    view = view,
                    todo = todo,
                    onShowCareer = viewModel::showCareer,
                )

                AppelliPage.Detail -> shownDetail?.let { booked ->
                    val downloading = (docDownload as? DocDownloadState.InProgress)
                        ?.takeIf { it.bookingKey == booked.identityKey() }
                        ?.document
                    BookedExamDetailPage(
                        booking = booked,
                        today = today,
                        // Fresh lazy fetch wins over the total persisted on the row.
                        totalBookings = callTotals[booked.key] ?: booked.totalBookings,
                        isCancelling = (cancelAction as? CancelActionState.InProgress)
                            ?.key == booked.identityKey(),
                        downloadingDocument = downloading,
                        onRequestCancel = { confirmingCancel = true },
                        onDownloadSlip = viewModel::downloadBookingSlip,
                    )
                }

                AppelliPage.ConfirmCancel -> shownDetail?.let { booked ->
                    CancelConfirmPage(
                        bookingTitle = booked.displayTitle(),
                        onKeep = { confirmingCancel = false },
                        onConfirm = {
                            confirmingCancel = false
                            viewModel.cancel(booked)
                        },
                    )
                }

                AppelliPage.BookingCalendar -> ExamCalendarPage(
                    loaded = callsLoaded,
                    groups = callGroups,
                    syncStatus = callsSync,
                    pendingFocus = pendingFocus,
                    onConsumeFocus = bookableViewModel::consumeFocus,
                    onRetry = bookableViewModel::refresh,
                    onOpenCall = sheetViewModel::open,
                )

                AppelliPage.BookingCall -> shownTarget?.let {
                    CallPage(
                        target = it,
                        onBook = sheetViewModel::goToConfirm
                    )
                }

                AppelliPage.BookingConfirm -> ConfirmPage(
                    submitting = submitting,
                    onConfirm = sheetViewModel::confirmBooking,
                )

                AppelliPage.Result -> outcome?.let { current ->
                    SheetResultPage(outcome = current, onDismiss = { outcome = null })
                }
            }
        }
    }
}

/** Pages of the appelli pager; [depth] orders the forward/backward page transition. */
private enum class AppelliPage(val depth: Int, val key: String) {
    Root(0, "root"),
    Detail(1, "detail"),
    ConfirmCancel(2, "confirm_cancel"),
    BookingCalendar(1, "booking_calendar"),
    Result(1, "result"),
    BookingCall(2, "booking_call"),
    BookingConfirm(3, "booking_confirm"),
}

/** The operation a result page reports on, naming its header. */
private enum class AppelliOutcomeKind { Booking, Cancellation, Document }

/**
 * Root page: one page per career, swiped through or picked in the career switch below, each
 * listing that career's active prenotazioni.
 */
@Composable
private fun ActiveBody(
    bookings: Map<CareerId, Loadable<List<BookedExam>>>,
    statuses: Map<CareerId, SyncStatus>,
    today: LocalDate,
    onRetry: () -> Unit,
    onOpenDetail: (BookedExam) -> Unit,
    onPrenota: () -> Unit,
    view: CareerInView?,
    todo: Map<CareerId, Int>,
    onShowCareer: (CareerId) -> Unit,
) {
    Column(
        modifier = Modifier
            .testTag(AppelliTestTags.ROOT)
            .fillSheetPage(),
    ) {
        SavedDataNotice(SavedData.EXAM_BOOKINGS)
        if (view == null) {
            ActiveList(
                loaded = false,
                active = emptyList(),
                syncStatus = SyncStatus.Idle,
                onRetry = onRetry,
                onOpenDetail = onOpenDetail,
                onPrenota = null,
                view = null,
            )
        } else {
            val pager = rememberCareerPagerState(view, onShowCareer)
            CareerPager(pager, modifier = Modifier.sheetBodyWeight(this).fillMaxWidth()) { page ->
                val loadable = bookings[page.id] ?: Loadable.NotYetLoaded
                val active = remember(loadable, today) {
                    loadable.valueOrNull().orEmpty().groupByFilter(today)[BookedFilter.Active].orEmpty()
                }
                ActiveList(
                    loaded = loadable is Loadable.Loaded,
                    active = active,
                    syncStatus = statuses[page.id] ?: SyncStatus.Idle,
                    onRetry = onRetry,
                    onOpenDetail = onOpenDetail,
                    onPrenota = if (!view.several && !page.isClosed) onPrenota else null,
                    view = page,
                )
            }
            if (view.several) {
                CareerSwitch(
                    state = pager,
                    todo = todo,
                    modifier = Modifier.padding(start = 16.dp, end = 16.dp, top = 12.dp, bottom = 24.dp),
                )
            }
        }
    }
}

/**
 * One career's active prenotazioni (for a closed career with none, its closed state). First-load
 * failures render an error page with retry; loading holds a minimum-duration indicator so quick
 * fetches don't flash it. When the account has a single career, [onPrenota] is non-null and the
 * sheet renders the pinned brand Prenota footer at the bottom.
 */
@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun ActiveList(
    loaded: Boolean,
    active: List<BookedExam>,
    syncStatus: SyncStatus,
    onRetry: () -> Unit,
    onOpenDetail: (BookedExam) -> Unit,
    onPrenota: (() -> Unit)?,
    view: CareerInView?,
) {
    val failure = syncStatus as? SyncStatus.Failed
    val showLoading = rememberMinDurationLoading(loading = !loaded)
    val settled = loaded && !showLoading
    val haptic = rememberHapticManager()
    val showFooter = onPrenota != null && settled && failure == null

    Column(Modifier.fillSheetPage()) {
        when {
            failure != null && !loaded -> SheetMessage(
                icon = Icons.Outlined.CloudOff,
                title = stringResource(R.string.appelli_load_failed),
                body = stringResource(failure.cause.friendlyMessage()),
                action = { RetryButton(onClick = { haptic.tap(); onRetry() }) },
                modifier = Modifier
                    .sheetBodyWeight(this).fillSheetState()
                    .fillMaxWidth()
                    .testTag(AppelliTestTags.STATE_ERROR),
            )

            !settled -> SheetLoadingIndicator(
                label = stringResource(R.string.appelli_loading_bookings),
                modifier = Modifier
                    .sheetBodyWeight(this).fillSheetState()
                    .fillMaxWidth()
                    .testTag(AppelliTestTags.STATE_LOADING),
            )

            active.isEmpty() && view?.isClosed == true -> ClosedCareerMessage(
                view = view,
                icon = Icons.Outlined.EventAvailable,
                body = stringResource(R.string.appelli_closed),
                modifier = Modifier
                    .sheetBodyWeight(this).fillSheetState()
                    .fillMaxWidth()
                    .testTag(AppelliTestTags.STATE_EMPTY),
            )

            active.isEmpty() -> SheetMessage(
                icon = Icons.Outlined.EventAvailable,
                title = stringResource(R.string.appelli_no_exams),
                body = stringResource(R.string.appelli_no_exams_body),
                modifier = Modifier
                    .sheetBodyWeight(this).fillSheetState()
                    .fillMaxWidth()
                    .testTag(AppelliTestTags.STATE_EMPTY),
            )

            else -> LazyColumn(
                modifier = Modifier
                    .testTag(AppelliTestTags.STATE_CONTENT)
                    .sheetBodyWeight(this)
                    .fillMaxWidth()
                    .padding(horizontal = 16.dp)
                    .sheetScrollClip(aboveFooter = showFooter || view?.several == true),
                contentPadding = PaddingValues(top = 4.dp, bottom = if (showFooter || view?.several == true) 8.dp else 24.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                items(items = active, key = { it.identityKey() }) { booking ->
                    BookedExamCard(
                        booking = booking,
                        onClick = { haptic.tap(); onOpenDetail(booking) },
                        modifier = Modifier
                            .testTag(AppelliTestTags.item(booking.identityKey()))
                            .animateItem(),
                    )
                }
            }
        }

        if (showFooter) {
            PrenotaFooterButton(
                onClick = { haptic.tap(); onPrenota() },
                modifier = Modifier
                    .testTag(AppelliTestTags.PRENOTA_BUTTON)
                    .padding(start = 24.dp, end = 24.dp, top = 12.dp, bottom = 24.dp),
            )
        }
    }
}

/** Footer CTA in the shared sheet idiom: brand fill, leading icon, shown for single-career accounts. */
@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun PrenotaFooterButton(onClick: () -> Unit, modifier: Modifier = Modifier) {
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
        Icon(
            Icons.Outlined.EditCalendar,
            contentDescription = null,
            modifier = Modifier.size(20.dp),
        )
        Spacer(Modifier.width(8.dp))
        Text(
            stringResource(R.string.appelli_book),
            style = MaterialTheme.typography.titleMedium,
            fontWeight = FontWeight.SemiBold,
        )
    }
}

/**
 * Cancel-booking confirmation in the sheet's own page language: body copy and the connected
 * action pair — the safe Annulla trails wide on the brand fill (the recommended way out),
 * while the destructive Conferma leads smaller on the neutral tonal. Confirming returns to
 * the detail page, whose Cancella button carries the in-flight spinner; success pops the
 * pager to the root list.
 */
@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun CancelConfirmPage(
    bookingTitle: String,
    onKeep: () -> Unit,
    onConfirm: () -> Unit,
) {
    val scheme = MaterialTheme.colorScheme
    val dark = LocalDarkTheme.current
    val brandBg = if (dark) scheme.primaryContainer else scheme.primary
    val brandFg = if (dark) scheme.onPrimaryContainer else scheme.onPrimary
    val haptic = rememberHapticManager()

    Column(Modifier.fillSheetPage()) {
        Column(
            modifier = Modifier
                .sheetBodyWeight(this)
                .fillMaxWidth()
                .verticalScroll(rememberScrollState()),
        ) {
            Text(
                text = stringResource(R.string.appelli_cancel_body, bookingTitle),
                style = MaterialTheme.typography.bodyMedium,
                color = scheme.onSurfaceVariant,
                modifier = Modifier.padding(horizontal = 24.dp),
            )
        }
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(start = 16.dp, end = 16.dp, top = 20.dp, bottom = 24.dp),
            horizontalArrangement = Arrangement.spacedBy(4.dp),
        ) {
            FilledTonalButton(
                onClick = { haptic.tap(); onConfirm() },
                enabled = LocalIsOnline.current,
                modifier = Modifier
                    .testTag(AppelliTestTags.CANCEL_CONFIRM)
                    .weight(1f)
                    .height(56.dp),
                shape = ButtonGroupDefaults.connectedLeadingButtonShape,
                colors = ButtonDefaults.filledTonalButtonColors(
                    containerColor = scheme.surfaceContainerHighest,
                    contentColor = scheme.onSurface,
                ),
            ) {
                Text(stringResource(R.string.common_confirm), fontWeight = FontWeight.SemiBold)
            }
            Button(
                onClick = { haptic.tap(); onKeep() },
                modifier = Modifier
                    .testTag(AppelliTestTags.CANCEL_KEEP)
                    .weight(1.4f)
                    .height(56.dp),
                shape = ButtonGroupDefaults.connectedTrailingButtonShape,
                colors = ButtonDefaults.buttonColors(
                    containerColor = brandBg,
                    contentColor = brandFg,
                ),
            ) {
                Text(stringResource(R.string.common_cancel), fontWeight = FontWeight.SemiBold)
            }
        }
    }
}

@Composable
private fun activeSummary(count: Int): String =
    if (count == 0) stringResource(R.string.appelli_no_exams)
    else pluralStringResource(R.plurals.appelli_active_summary, count, count)
