package it.attendance100.mybicocca.ui.screen.registry.subscreen.booking

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import dagger.hilt.android.lifecycle.HiltViewModel
import it.attendance100.mybicocca.domain.model.exam.BookExamRequest
import it.attendance100.mybicocca.domain.model.exam.ExamCall
import it.attendance100.mybicocca.domain.model.career.CareerId
import it.attendance100.mybicocca.domain.model.career.CareerInView
import it.attendance100.mybicocca.domain.usecase.career.CareerInViewUseCase
import it.attendance100.mybicocca.domain.usecase.exam.BookExamUseCase
import it.attendance100.mybicocca.ui.screen.registry.subscreen.booking.state.BookingActionState
import it.attendance100.mybicocca.ui.screen.registry.subscreen.booking.state.BookingSheetEvent
import it.attendance100.mybicocca.ui.screen.registry.subscreen.booking.state.BookingSheetStep
import it.attendance100.mybicocca.ui.screen.registry.subscreen.booking.state.BookingTarget
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.receiveAsFlow
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch
import javax.inject.Inject

/**
 * Drives the per-appello booking flow inside the Appelli sheet: which call the flow is open
 * on ([target]), which page is showing ([step]) and the booking submission itself. There is
 * no detail fetch on open — the bookable-exams list response already carries every field the
 * sheet renders (notes, president, booking mode), while the per-appello detail endpoint costs
 * 1.7-4s cold server-side — so the sheet is fully synchronous until Conferma.
 *
 * [bookingAction] tracks the in-flight submission and [events] emits the one-shot outcome for
 * the host to surface. [open] and [close] bound the flow, [goToConfirm] and [goBackToInfo]
 * move between its pages, and [confirmBooking] submits with the user's optional note.
 */
@HiltViewModel
class BookingSheetViewModel @Inject constructor(
    private val bookExam: BookExamUseCase,
    careerInView: CareerInViewUseCase,
) : ViewModel() {

    private val careers: StateFlow<CareerInView?> = careerInView()
        .stateIn(viewModelScope, SharingStarted.Eagerly, null)

    private val _target = MutableStateFlow<BookingTarget?>(null)
    val target: StateFlow<BookingTarget?> = _target.asStateFlow()

    private val _step = MutableStateFlow(BookingSheetStep.Info)
    val step: StateFlow<BookingSheetStep> = _step.asStateFlow()

    private val _bookingAction = MutableStateFlow<BookingActionState>(BookingActionState.Idle)
    val bookingAction: StateFlow<BookingActionState> = _bookingAction.asStateFlow()

    private val _events = Channel<BookingSheetEvent>(Channel.BUFFERED)
    val events: Flow<BookingSheetEvent> = _events.receiveAsFlow()

    fun open(call: ExamCall) {
        val view = careers.value ?: return
        if (view.isClosed) return
        openInCareer(call, view.id)
    }

    fun openInCareer(call: ExamCall, careerId: CareerId) {
        _target.value = BookingTarget(
            call = call,
            activityChoiceId = call.activityChoiceId?.takeIf { it > 0 },
            careerId = careerId,
        )
        _step.value = BookingSheetStep.Info
        _bookingAction.value = BookingActionState.Idle
    }

    fun close() {
        _target.value = null
        _step.value = BookingSheetStep.Info
        _bookingAction.value = BookingActionState.Idle
    }

    fun goToConfirm() {
        if (_target.value?.canBook == true) _step.value = BookingSheetStep.Confirm
    }

    fun goBackToInfo() {
        _step.value = BookingSheetStep.Info
    }

    fun confirmBooking(note: String?) {
        val target = _target.value ?: return
        val careerId = target.careerId
        val adsceId = target.activityChoiceId ?: return
        if (_bookingAction.value is BookingActionState.InProgress) return
        viewModelScope.launch {
            _bookingAction.value = BookingActionState.InProgress
            runCatching {
                bookExam(
                    careerId,
                    target.call.key,
                    BookExamRequest(adsceId, note?.takeIf { it.isNotBlank() }),
                )
            }.onSuccess {
                _bookingAction.value = BookingActionState.Idle
                _events.trySend(BookingSheetEvent.BookedSuccessfully)
            }.onFailure { cause ->
                _bookingAction.value = BookingActionState.Idle
                _events.trySend(BookingSheetEvent.BookingFailed(cause))
            }
        }
    }
}
