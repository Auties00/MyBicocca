package it.attendance100.mybicocca.ui.screen.registry.subscreen.examResults

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import dagger.hilt.android.lifecycle.HiltViewModel
import it.attendance100.mybicocca.core.state.Loadable
import it.attendance100.mybicocca.core.state.SyncStatus
import it.attendance100.mybicocca.core.time.AppClock
import it.attendance100.mybicocca.domain.model.career.CareerId
import it.attendance100.mybicocca.domain.model.career.CareerInView
import it.attendance100.mybicocca.domain.model.exam.ExamResult
import it.attendance100.mybicocca.domain.model.exam.requiresStudentDecision
import it.attendance100.mybicocca.domain.usecase.career.CareerInViewUseCase
import it.attendance100.mybicocca.domain.usecase.exam.AcceptExamResultUseCase
import it.attendance100.mybicocca.domain.usecase.exam.GetExamResultsUseCase
import it.attendance100.mybicocca.domain.usecase.exam.RejectExamResultUseCase
import it.attendance100.mybicocca.ui.screen.registry.career.CareerScopedLoads
import it.attendance100.mybicocca.ui.screen.registry.subscreen.examResults.state.ExamResultActionState
import it.attendance100.mybicocca.ui.screen.registry.subscreen.examResults.state.ExamResultEvent
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.receiveAsFlow
import kotlinx.coroutines.launch
import java.time.LocalDate
import javax.inject.Inject

/**
 * Drives the Esiti sheet: the published exam outcomes of the career in view, fetched live from
 * Esse3 and kept per career. The other open careers load after the one in view, so the career
 * switch can count their outcomes awaiting a decision ([todo]).
 *
 * Streams by role: [results] is the loadable outcome list; [syncStatus] tracks the in-flight
 * refresh separately so stale data keeps rendering; [actionState] scopes the accept/reject spinner
 * to the one outcome being acted on; [events] is the one-shot channel for accept/reject results.
 *
 * Actions: [refresh] refetches in place; [pullToRefresh] resets to the not-yet-loaded state first;
 * [accept] and [reject] record the student's decision with the career the outcome was listed
 * under, optimistically dropping it before reconciling with the server. Neither runs while a
 * closed career is in view.
 */
@HiltViewModel
class ExamResultsViewModel @Inject constructor(
    private val getExamResults: GetExamResultsUseCase,
    private val acceptExamResult: AcceptExamResultUseCase,
    private val rejectExamResult: RejectExamResultUseCase,
    private val careerInView: CareerInViewUseCase,
) : ViewModel() {

    private val loads = CareerScopedLoads(viewModelScope, careerInView(), prefetchOthers = true) { career ->
        getExamResults(career.id)
    }

    val careers: StateFlow<CareerInView?> = loads.view

    val results: StateFlow<Loadable<List<ExamResult>>> = loads.data

    /** Every career's outcomes loaded so far, for the merged deadline list. */
    val resultsByCareer: StateFlow<Map<CareerId, Loadable<List<ExamResult>>>> = loads.entries

    val syncStatus: StateFlow<SyncStatus> = loads.status

    val statusByCareer: StateFlow<Map<CareerId, SyncStatus>> = loads.statusByCareer

    /** Outcomes awaiting a decision in each other open career. */
    val todo: StateFlow<Map<CareerId, Int>> = loads.todo { list ->
        val today = LocalDate.now(AppClock.clock)
        list.count { it.requiresStudentDecision(today) }
    }

    private val _actionState = MutableStateFlow<ExamResultActionState>(ExamResultActionState.Idle)
    val actionState: StateFlow<ExamResultActionState> = _actionState.asStateFlow()

    private val _events = Channel<ExamResultEvent>(Channel.BUFFERED)
    val events: Flow<ExamResultEvent> = _events.receiveAsFlow()

    private val _pendingResultId = MutableStateFlow<Long?>(null)
    val pendingResultId: StateFlow<Long?> = _pendingResultId.asStateFlow()

    fun refresh() = loads.refresh()

    fun pullToRefresh() = loads.reload()

    fun showCareer(careerId: CareerId) {
        val view = careers.value ?: return
        careerInView.show(view.accountId, careerId)
    }

    fun openResultFromSearch(applicationListId: Long) {
        _pendingResultId.value = applicationListId
    }

    fun clearPendingResult() {
        _pendingResultId.value = null
    }

    fun accept(result: ExamResult) = acknowledge(result, accept = true)

    fun reject(result: ExamResult) = acknowledge(result, accept = false)

    private fun acknowledge(result: ExamResult, accept: Boolean) {
        val view = careers.value ?: return
        if (view.isClosed) return
        val careerId = view.id
        val applicationListId = result.applicationListId ?: return
        if (_actionState.value is ExamResultActionState.InProgress) return
        viewModelScope.launch {
            _actionState.value = ExamResultActionState.InProgress(applicationListId)
            runCatching {
                if (accept) acceptExamResult(careerId, applicationListId)
                else rejectExamResult(careerId, applicationListId)
            }.onSuccess {
                _actionState.value = ExamResultActionState.Idle
                _events.trySend(
                    if (accept) ExamResultEvent.AcceptSucceeded else ExamResultEvent.RejectSucceeded,
                )
                loads.update(careerId) { list -> list.filterNot { it.applicationListId == applicationListId } }
                loads.fetch(careerId)
            }.onFailure { cause ->
                _actionState.value = ExamResultActionState.Idle
                _events.trySend(ExamResultEvent.Failed(cause))
            }
        }
    }
}
