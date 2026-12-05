package it.attendance100.mybicocca.ui.screen.registry.subscreen.studyPlan

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import dagger.hilt.android.lifecycle.HiltViewModel
import it.attendance100.mybicocca.core.state.Loadable
import it.attendance100.mybicocca.core.state.SyncStatus
import it.attendance100.mybicocca.core.state.map
import it.attendance100.mybicocca.domain.model.career.CareerId
import it.attendance100.mybicocca.domain.model.career.CareerInView
import it.attendance100.mybicocca.domain.model.studyplan.StudyPath
import it.attendance100.mybicocca.domain.model.studyplan.StudyPlan
import it.attendance100.mybicocca.domain.usecase.career.CareerInViewUseCase
import it.attendance100.mybicocca.domain.usecase.studyplan.GetStudyPathUseCase
import it.attendance100.mybicocca.domain.usecase.studyplan.GetStudyPlanUseCase
import it.attendance100.mybicocca.ui.screen.registry.career.CareerScopedLoads
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.stateIn
import javax.inject.Inject

/**
 * Backs the "Percorso e piano" sheet with the study plan and path of the career in view.
 *
 * Streams: [plan] carries the fetched plan (Loaded(null) means the career genuinely has no plan, a
 * valid empty state distinct from "not yet fetched"); [studyPath] carries the percorso facet, which
 * never blanks the course list when its lookup fails; [syncStatus] tracks the refresh; [editable]
 * gates the compiler entry, never open on a closed career. Plan and path are kept per career and
 * the other open careers load after the one in view, so their plans can filter the merged deadline
 * list ([plans]).
 */
@HiltViewModel
class StudyPlanViewModel @Inject constructor(
    private val getStudyPlan: GetStudyPlanUseCase,
    private val getStudyPath: GetStudyPathUseCase,
    private val careerInView: CareerInViewUseCase,
) : ViewModel() {

    /** Plan and path fan out together so the sheet paints once, complete. */
    private val loads = CareerScopedLoads(viewModelScope, careerInView(), prefetchOthers = true) { career ->
        coroutineScope {
            val path = async { runCatching { getStudyPath(career.id) }.getOrNull() }
            val plan = getStudyPlan(career.id)
            PlanAndPath(plan, path.await())
        }
    }

    val careers: StateFlow<CareerInView?> = loads.view

    /** Exposed for the no-plan entry: the edit flow needs a studentId (the career id). */
    val activeCareerId: StateFlow<CareerId?> = loads.view
        .map { it?.id }
        .stateIn(viewModelScope, SharingStarted.Eagerly, null)

    val plan: StateFlow<Loadable<StudyPlan?>> = loads.data
        .map { it.map { both -> both.plan } }
        .stateIn(viewModelScope, SharingStarted.Eagerly, Loadable.NotYetLoaded)

    val studyPath: StateFlow<Loadable<StudyPath?>> = loads.data
        .map { it.map { both -> both.path } }
        .stateIn(viewModelScope, SharingStarted.Eagerly, Loadable.NotYetLoaded)

    val syncStatus: StateFlow<SyncStatus> = loads.status

    /** True while the compilation window of the plan's choice regulation is open. */
    val editable: StateFlow<Boolean> = loads.data
        .map { (it as? Loadable.Loaded)?.value?.path?.editingOpen == true && careers.value?.isClosed == false }
        .stateIn(viewModelScope, SharingStarted.Eagerly, false)

    /** Every career's plan loaded so far. */
    val plans: StateFlow<Map<CareerId, StudyPlan?>> = loads.entries
        .map { entries -> entries.mapNotNull { (id, loadable) -> (loadable as? Loadable.Loaded)?.let { id to it.value.plan } }.toMap() }
        .stateIn(viewModelScope, SharingStarted.Eagerly, emptyMap())

    fun refresh() = loads.refresh()

    fun showCareer(careerId: CareerId) {
        val view = careers.value ?: return
        careerInView.show(view.accountId, careerId)
    }

    private data class PlanAndPath(val plan: StudyPlan?, val path: StudyPath?)
}
