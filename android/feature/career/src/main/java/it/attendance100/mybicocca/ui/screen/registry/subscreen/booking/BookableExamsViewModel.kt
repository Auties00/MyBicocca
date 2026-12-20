package it.attendance100.mybicocca.ui.screen.registry.subscreen.booking

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import dagger.hilt.android.lifecycle.HiltViewModel
import it.attendance100.mybicocca.core.state.Loadable
import it.attendance100.mybicocca.core.state.SyncStatus
import it.attendance100.mybicocca.domain.model.career.CareerId
import it.attendance100.mybicocca.domain.model.exam.ExamCall
import it.attendance100.mybicocca.domain.model.exam.ExamCallKey
import it.attendance100.mybicocca.core.time.AppClock
import it.attendance100.mybicocca.domain.model.career.CareerInView
import it.attendance100.mybicocca.domain.model.career.isOpen
import it.attendance100.mybicocca.domain.usecase.career.CareerInViewUseCase
import it.attendance100.mybicocca.ui.screen.registry.career.CareerScopedLoads
import it.attendance100.mybicocca.domain.usecase.exam.GetExamCallsUseCase
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import java.time.LocalDate
import javax.inject.Inject

/**
 * Drives the "Prenota un esame" modal: the bookable exam calls (Esami prenotabili), fetched
 * live from Esse3 for each open career, the one in view first. Never cached on disk, since call
 * availability is volatile. A closed career offers nothing: Esse3 still lists calls for it, but
 * they are never shown.
 * Loads independently of the booked list (`BookedExamsViewModel`); the screen subtracts the
 * booked keys to avoid offering an exam the user already booked.
 *
 * [examCalls] is the list as a [Loadable] snapshot and [syncStatus] tracks the fetch;
 * [pendingFocusCourseKey] carries a deep-link focus request into the list. [refresh]
 * re-fetches in place, while [pullToRefresh] first resets the list to [Loadable.NotYetLoaded]
 * so the UI falls back to its full loading state.
 */
@HiltViewModel
class BookableExamsViewModel @Inject constructor(
    private val getExamCalls: GetExamCallsUseCase,
    private val careerInView: CareerInViewUseCase,
) : ViewModel() {

    private val loads = CareerScopedLoads(viewModelScope, careerInView(), prefetchOthers = true) { career ->
        if (career.status.isOpen) getExamCalls(career.id) else emptyList()
    }

    val careers: StateFlow<CareerInView?> = loads.view

    val examCalls: StateFlow<Loadable<List<ExamCall>>> = loads.data

    /** Every open career's bookable calls loaded so far, for the merged deadline list. */
    val examCallsByCareer: StateFlow<Map<CareerId, Loadable<List<ExamCall>>>> = loads.entries

    val syncStatus: StateFlow<SyncStatus> = loads.status

    val statusByCareer: StateFlow<Map<CareerId, SyncStatus>> = loads.statusByCareer

    /** Calls whose enrolment closes within a week, in each other open career. */
    val todo: StateFlow<Map<CareerId, Int>> = loads.todo { calls ->
        val today = LocalDate.now(AppClock.clock)
        calls.count { call ->
            val closes = call.enrollmentWindow.closesAt ?: return@count false
            !closes.isBefore(today) && !closes.isAfter(today.plusDays(CLOSING_SOON_DAYS))
        }
    }

    private val _pendingFocusCourseKey = MutableStateFlow<String?>(null)

    /**
     * Deep-link from the libretto course sheet: the course key (an [ExamCall] activity code,
     * the grouping key produced by `groupByCourse`) the bookable list should scroll to on
     * open. This ViewModel is shell-scoped, so the signal set via [requestFocus] survives the
     * cross-tab navigation from Profile to the booked-exams sub-page where the sheet actually
     * lives; the list calls [consumeFocus] once it has handled the request.
     */
    val pendingFocusCourseKey: StateFlow<String?> = _pendingFocusCourseKey.asStateFlow()

    private val _pendingCallKey = MutableStateFlow<ExamCallKey?>(null)
    val pendingCallKey: StateFlow<ExamCallKey?> = _pendingCallKey.asStateFlow()

    fun requestFocus(courseKey: String) {
        _pendingFocusCourseKey.value = courseKey
    }

    fun consumeFocus() {
        _pendingFocusCourseKey.value = null
    }

    fun openBookableExamFromSearch(courseOfStudyId: Long, activityId: Long, callId: Int) {
        _pendingCallKey.value = ExamCallKey(courseOfStudyId, activityId, callId)
    }

    fun clearPendingCall() {
        _pendingCallKey.value = null
    }

    fun refresh() = loads.refresh()

    fun pullToRefresh() = loads.reload()

    private companion object {
        const val CLOSING_SOON_DAYS = 7L
    }
}
