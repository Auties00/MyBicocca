package it.attendance100.mybicocca.ui.screen.registry.subscreen.appelli

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import dagger.hilt.android.lifecycle.HiltViewModel
import it.attendance100.mybicocca.core.resources.R
import it.attendance100.mybicocca.core.state.Loadable
import it.attendance100.mybicocca.core.state.SyncStatus
import it.attendance100.mybicocca.core.text.UiText
import it.attendance100.mybicocca.domain.model.career.CareerId
import it.attendance100.mybicocca.domain.model.exam.BookedExam
import it.attendance100.mybicocca.domain.model.exam.ExamCallKey
import it.attendance100.mybicocca.domain.model.career.CareerInView
import it.attendance100.mybicocca.domain.usecase.career.CareerInViewUseCase
import it.attendance100.mybicocca.ui.screen.registry.career.CareerScopedLoads
import it.attendance100.mybicocca.domain.usecase.exam.CancelBookingUseCase
import it.attendance100.mybicocca.domain.usecase.exam.GetBookingSlipUseCase
import it.attendance100.mybicocca.domain.usecase.exam.GetBookingsUseCase
import it.attendance100.mybicocca.domain.usecase.exam.GetExamCallTotalBookingsUseCase
import it.attendance100.mybicocca.domain.usecase.exam.GetPresenceCertificateUseCase
import it.attendance100.mybicocca.ui.screen.registry.subscreen.appelli.state.BookedEvent
import it.attendance100.mybicocca.ui.screen.registry.subscreen.appelli.state.CancelActionState
import it.attendance100.mybicocca.ui.screen.registry.subscreen.appelli.state.DocDownloadState
import it.attendance100.mybicocca.ui.screen.registry.subscreen.appelli.state.ExamDocument
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.receiveAsFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import javax.inject.Inject

/**
 * Drives the booked-exams (prenotazioni) side of the Appelli sheet. Bookings come live from
 * Esse3 on every fetch — no local cache — and load independently of the bookable calls (see
 * BookableExamsViewModel), so the list shows as soon as bookings arrive without waiting on
 * the catalogue. They are kept per career; the career in view loads first, the other open
 * careers after it, for the merged deadline list.
 *
 * Streams by role: [bookings] is the loadable booking list; [syncStatus] tracks the
 * in-flight refresh separately so stale data keeps rendering; [cancelAction] and
 * [docDownload] scope the per-booking spinners; [events] is the one-shot channel for
 * cancellation outcomes, PDFs to open, and user-facing messages.
 *
 * Actions: [refresh] refetches for the career in view (refreshes are mutex-guarded, so
 * overlapping requests collapse into one); [cancel] cancels a booking, optimistically
 * dropping the row before reconciling with the server; [downloadBookingSlip] and
 * [downloadPresenceCertificate] fetch the corresponding PDF.
 */
@HiltViewModel
class BookedExamsViewModel @Inject constructor(
    private val getBookings: GetBookingsUseCase,
    private val cancelBooking: CancelBookingUseCase,
    private val getBookingSlip: GetBookingSlipUseCase,
    private val getPresenceCertificate: GetPresenceCertificateUseCase,
    private val getCallTotalBookings: GetExamCallTotalBookingsUseCase,
    private val careerInView: CareerInViewUseCase,
) : ViewModel() {

    private val loads = CareerScopedLoads(viewModelScope, careerInView(), prefetchOthers = true) { career ->
        getBookings(career.id)
    }

    val careers: StateFlow<CareerInView?> = loads.view

    private val activeCareerId: CareerId? get() = loads.careerId

    val bookings: StateFlow<Loadable<List<BookedExam>>> = loads.data

    /** Every career's bookings loaded so far, for the merged deadline list. */
    val bookingsByCareer: StateFlow<Map<CareerId, Loadable<List<BookedExam>>>> = loads.entries

    val syncStatus: StateFlow<SyncStatus> = loads.status

    val statusByCareer: StateFlow<Map<CareerId, SyncStatus>> = loads.statusByCareer

    private val _cancelAction = MutableStateFlow<CancelActionState>(CancelActionState.Idle)
    val cancelAction: StateFlow<CancelActionState> = _cancelAction.asStateFlow()

    private val _docDownload = MutableStateFlow<DocDownloadState>(DocDownloadState.Idle)
    val docDownload: StateFlow<DocDownloadState> = _docDownload.asStateFlow()

    private val _events = Channel<BookedEvent>(Channel.BUFFERED)
    val events: Flow<BookedEvent> = _events.receiveAsFlow()

    /** Freshly fetched numIscritti per call, keyed by call identity; see [loadTotalBookings]. */
    private val _callTotals = MutableStateFlow<Map<ExamCallKey, Int>>(emptyMap())
    val callTotals: StateFlow<Map<ExamCallKey, Int>> = _callTotals.asStateFlow()

    private val _pendingBookingKey = MutableStateFlow<ExamCallKey?>(null)
    val pendingBookingKey: StateFlow<ExamCallKey?> = _pendingBookingKey.asStateFlow()

    private val totalsInFlight = mutableSetOf<ExamCallKey>()

    fun showCareer(careerId: CareerId) {
        val view = careers.value ?: return
        careerInView.show(view.accountId, careerId)
    }

    fun openBookedExamFromSearch(courseOfStudyId: Long, activityId: Long, callId: Int) {
        _pendingBookingKey.value = ExamCallKey(courseOfStudyId, activityId, callId)
    }

    fun clearPendingBooking() {
        _pendingBookingKey.value = null
    }

    /**
     * Fetches the call's total bookings from the per-appello detail endpoint — too slow
     * for list reads (0.3–5 s per call) but fine as one lazy call when a booking's detail page opens.
     * Always refetches (the count is volatile while enrollment is open), with
     * an in-flight guard per call; failures stay silent and the page keeps showing the
     * booking's last persisted total, or the bare position.
     *
     * [totalsInFlight] needs no synchronization: this entry point is UI-only and
     * viewModelScope resumes on Main.immediate, so every access is main-thread-confined.
     */
    fun loadTotalBookings(booking: BookedExam) {
        val careerId = activeCareerId ?: return
        val key = booking.key
        if (!totalsInFlight.add(key)) return
        viewModelScope.launch {
            try {
                val total = getCallTotalBookings(careerId, key)
                total?.let { fetched -> _callTotals.update { it + (key to fetched) } }
            } catch (e: CancellationException) {
                throw e
            } catch (_: Exception) {
                // Silent by design; see KDoc.
            } finally {
                totalsInFlight.remove(key)
            }
        }
    }

    fun refresh() = loads.refresh()

    fun cancel(booking: BookedExam) {
        val careerId = activeCareerId ?: return
        val studentId = booking.studentId ?: return
        if (_cancelAction.value is CancelActionState.InProgress) return
        viewModelScope.launch {
            _cancelAction.value = CancelActionState.InProgress(booking.identityKey())
            runCatching { cancelBooking(careerId, booking.key, studentId) }
                .onSuccess {
                    _cancelAction.value = CancelActionState.Idle
                    _events.trySend(BookedEvent.CancellationSucceeded)
                    loads.update(careerId) { list -> list.filterNot { it.identityKey() == booking.identityKey() } }
                    // awaitTurn: a refresh already in flight predates the cancellation, so its
                    // response still contains the dropped row; queueing (rather than tryLock's
                    // silent skip) guarantees the reconcile lands last with post-cancel data.
                    loads.fetch(careerId, awaitTurn = true)
                }
                .onFailure { cause ->
                    _cancelAction.value = CancelActionState.Idle
                    _events.trySend(BookedEvent.CancellationFailed(cause))
                }
        }
    }

    fun downloadBookingSlip(booking: BookedExam) = downloadDocument(booking, ExamDocument.BookingSlip)

    fun downloadPresenceCertificate(booking: BookedExam) =
        downloadDocument(booking, ExamDocument.PresenceCertificate)

    private fun downloadDocument(booking: BookedExam, document: ExamDocument) {
        val careerId = activeCareerId ?: return
        val studentId = booking.studentId ?: return
        if (_docDownload.value is DocDownloadState.InProgress) return
        viewModelScope.launch {
            _docDownload.value = DocDownloadState.InProgress(booking.identityKey(), document)
            runCatching {
                when (document) {
                    ExamDocument.BookingSlip -> getBookingSlip(careerId, booking.key, studentId)
                    ExamDocument.PresenceCertificate -> getPresenceCertificate(careerId, booking.key, studentId)
                }
            }.onSuccess { bytes ->
                _events.trySend(BookedEvent.OpenPdf(bytes, document.fileName(booking)))
            }.onFailure { _ ->
                _events.trySend(BookedEvent.ShowMessage(document.errorMessage()))
            }
            _docDownload.value = DocDownloadState.Idle
        }
    }

}

/**
 * Stable identity for a booking across refreshes — used for list keys and for matching
 * the in-flight cancellation. applicationListId/studentId disambiguate two bookings
 * that share an exam-call key (rare, but possible across careers).
 */
fun BookedExam.identityKey(): String =
    "${key.courseOfStudyId}/${key.activityId}/${key.callId}/${applicationListId ?: studentId ?: 0}"

private fun ExamDocument.fileName(booking: BookedExam): String {
    val suffix = "${booking.key.activityId}_${booking.key.callId}"
    return when (this) {
        ExamDocument.BookingSlip -> "statino_prenotazione_$suffix.pdf"
        ExamDocument.PresenceCertificate -> "attestato_presenza_$suffix.pdf"
    }
}

/**
 * User-facing failure copy per document. Esse3 answers 422 for the presence certificate
 * until the outcome is published, so it gets a clear "not yet available" message rather
 * than the raw server error.
 */
private fun ExamDocument.errorMessage(): UiText = when (this) {
    ExamDocument.BookingSlip -> UiText.StringResource(R.string.appelli_booking_slip_error)
    ExamDocument.PresenceCertificate -> UiText.StringResource(R.string.appelli_presence_certificate_error)
}
