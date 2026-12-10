package it.attendance100.mybicocca.ui.screen.registry.subscreen.enrollments

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import dagger.hilt.android.lifecycle.HiltViewModel
import it.attendance100.mybicocca.core.state.Loadable
import it.attendance100.mybicocca.core.state.SyncStatus
import it.attendance100.mybicocca.domain.model.career.CareerId
import it.attendance100.mybicocca.domain.model.career.CareerInView
import it.attendance100.mybicocca.domain.model.enrollment.EnrollmentHistory
import it.attendance100.mybicocca.domain.usecase.career.CareerInViewUseCase
import it.attendance100.mybicocca.domain.usecase.enrollment.GetEnrollmentHistoryUseCase
import it.attendance100.mybicocca.domain.usecase.enrollment.GetRenewalWebUrlUseCase
import it.attendance100.mybicocca.ui.screen.registry.career.CareerScopedLoads
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.receiveAsFlow
import kotlinx.coroutines.launch
import javax.inject.Inject

/**
 * Backs the "Iscrizioni" sheet with the annual-enrollment history of the career in view, kept per
 * career.
 *
 * Streams: [history] carries the fetched data as a [Loadable]; [syncStatus] tracks the in-flight
 * refresh separately so stale data can stay on screen while it runs; [events] carries one-shot
 * effects (opening the renewal web flow) that never replay across rotation.
 *
 * Actions: [refresh] re-fetches the history; [renew] resolves the Esse3 renewal URL and emits it
 * as an event, never for a closed career.
 */
@HiltViewModel
class EnrollmentsViewModel @Inject constructor(
    private val careerInView: CareerInViewUseCase,
    private val getEnrollmentHistory: GetEnrollmentHistoryUseCase,
    private val getRenewalWebUrl: GetRenewalWebUrlUseCase,
) : ViewModel() {

    private val loads = CareerScopedLoads(viewModelScope, careerInView()) { career ->
        getEnrollmentHistory(career.id)
    }

    val careers: StateFlow<CareerInView?> = loads.view

    val history: StateFlow<Loadable<EnrollmentHistory>> = loads.data

    val syncStatus: StateFlow<SyncStatus> = loads.status

    val historyByCareer: StateFlow<Map<CareerId, Loadable<EnrollmentHistory>>> = loads.entries

    val statusByCareer: StateFlow<Map<CareerId, SyncStatus>> = loads.statusByCareer

    private val _events = Channel<EnrollmentEvent>(Channel.BUFFERED)
    val events: Flow<EnrollmentEvent> = _events.receiveAsFlow()

    fun refresh() = loads.refresh()

    fun showCareer(careerId: CareerId) {
        val view = careers.value ?: return
        careerInView.show(view.accountId, careerId)
    }

    /**
     * No student REST submission endpoint exists for annual re-enrollment, so renewal
     * opens the official Esse3 web flow. Fired as a one-shot event so it never replays
     * on rotation.
     */
    fun renew() {
        val view = careers.value ?: return
        if (view.isClosed) return
        viewModelScope.launch {
            _events.send(EnrollmentEvent.OpenRenewalWeb(getRenewalWebUrl(view.id)))
        }
    }
}

/** One-shot effects of the enrollments sheet, consumed once and never replayed. */
sealed interface EnrollmentEvent {
    /** The Esse3 renewal web flow to open in an external browser. */
    data class OpenRenewalWeb(val url: String) : EnrollmentEvent
}
