package it.attendance100.mybicocca.ui.screen.registry.subscreen.attendance

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import dagger.hilt.android.lifecycle.HiltViewModel
import it.attendance100.mybicocca.core.resources.R
import it.attendance100.mybicocca.core.state.Loadable
import it.attendance100.mybicocca.core.state.SyncStatus
import it.attendance100.mybicocca.core.text.UiText
import it.attendance100.mybicocca.domain.model.attendance.CourseAttendance
import it.attendance100.mybicocca.domain.model.attendance.PresenceMarkOutcome
import it.attendance100.mybicocca.domain.model.career.CareerId
import it.attendance100.mybicocca.domain.model.career.CareerInView
import it.attendance100.mybicocca.domain.usecase.career.CareerInViewUseCase
import it.attendance100.mybicocca.domain.usecase.attendance.ConsumePresenceScanUseCase
import it.attendance100.mybicocca.domain.usecase.attendance.GetPendingAttendanceCoursesUseCase
import it.attendance100.mybicocca.domain.usecase.attendance.MarkPresenceUseCase
import it.attendance100.mybicocca.domain.usecase.attendance.ObservePendingPresenceScanUseCase
import it.attendance100.mybicocca.domain.usecase.attendance.ParsePresenceScanUseCase
import it.attendance100.mybicocca.ui.screen.registry.career.CareerScopedLoads
import it.attendance100.mybicocca.ui.screen.registry.subscreen.attendance.state.AttendanceEvent
import it.attendance100.mybicocca.ui.screen.registry.subscreen.attendance.state.MarkUiState
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.filterNotNull
import kotlinx.coroutines.flow.receiveAsFlow
import kotlinx.coroutines.launch
import javax.inject.Inject

/**
 * Owns the Presenze sheet: the pending-attendance course list of the career in view and the
 * presence-marking flow, which is off while a closed career is in view.
 *
 * Streams by role: [courses] is the data to render, [syncStatus] the independent refresh
 * state, [markState] the lifecycle of a presence submission, and [events] one-shot requests
 * to the UI. The course list is kept per career, fetched when the career in view changes. A presence QR scanned
 * outside the app is observed from the pending-scan store and consumed on arrival: the
 * ViewModel emits [AttendanceEvent.OpenRilevaSheet] and submits the payload immediately, so
 * the UI lands directly on the in-flight progress page.
 *
 * Public actions: [refresh] re-fetches the course list, [submitScan] registers a scanned QR
 * payload or typed lesson code, and [resetMarkState] rearms the marking flow.
 */
@HiltViewModel
class AttendanceViewModel @Inject constructor(
    private val getPendingCourses: GetPendingAttendanceCoursesUseCase,
    private val markPresence: MarkPresenceUseCase,
    private val parseScan: ParsePresenceScanUseCase,
    observePendingPresenceScan: ObservePendingPresenceScanUseCase,
    consumePresenceScan: ConsumePresenceScanUseCase,
    private val careerInView: CareerInViewUseCase,
) : ViewModel() {

    private val loads = CareerScopedLoads(viewModelScope, careerInView()) { career -> getPendingCourses(career.id) }

    val careers: StateFlow<CareerInView?> = loads.view

    val courses: StateFlow<Loadable<List<CourseAttendance>>> = loads.data

    val syncStatus: StateFlow<SyncStatus> = loads.status

    val coursesByCareer: StateFlow<Map<CareerId, Loadable<List<CourseAttendance>>>> = loads.entries

    val statusByCareer: StateFlow<Map<CareerId, SyncStatus>> = loads.statusByCareer

    private val _markState = MutableStateFlow<MarkUiState>(MarkUiState.Idle)
    val markState: StateFlow<MarkUiState> = _markState.asStateFlow()

    private val _events = Channel<AttendanceEvent>(Channel.BUFFERED)
    val events = _events.receiveAsFlow()

    init {
        viewModelScope.launch {
            observePendingPresenceScan().filterNotNull().collect { raw ->
                consumePresenceScan()
                _events.send(AttendanceEvent.OpenRilevaSheet)
                submitScan(raw)
            }
        }
    }

    fun refresh() = loads.refresh()

    fun showCareer(careerId: CareerId) {
        val view = careers.value ?: return
        careerInView.show(view.accountId, careerId)
    }

    /**
     * The career a presence is registered with: the one in view when open, else the newest open
     * one (a scan opened from outside the app lands here whatever the sheet showed last).
     */
    private fun markingCareer(): CareerId? {
        val view = careers.value ?: return null
        return if (view.isClosed) view.newestOpen?.id else view.id
    }

    /**
     * Handles both an in-app QR scan and a typed lesson code: the parser resolves which
     * provider can register it. A recorded outcome triggers a course-list refresh.
     */
    fun submitScan(raw: String) {
        val careerId = markingCareer()
        if (careerId == null) {
            _markState.value =
                MarkUiState.Done(PresenceMarkOutcome.Failed(message = UiText.StringResource(R.string.registry_no_active_career)))
            return
        }
        viewModelScope.launch {
            _markState.value = MarkUiState.Submitting
            val outcome = markPresence(parseScan(raw), careerId)
            _markState.value = MarkUiState.Done(outcome)
            if (outcome is PresenceMarkOutcome.Recorded) refresh()
        }
    }

    fun resetMarkState() {
        _markState.value = MarkUiState.Idle
    }

    /** Deep-link from global search: opens the "Rileva presenza" QR/code flow directly. */
    fun openRilevaFromSearch() {
        resetMarkState()
        _events.trySend(AttendanceEvent.OpenRilevaSheet)
    }
}
