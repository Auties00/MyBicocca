package it.attendance100.mybicocca.ui.screen.registry.subscreen.questionnaires

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import dagger.hilt.android.lifecycle.HiltViewModel
import it.attendance100.mybicocca.core.state.Loadable
import it.attendance100.mybicocca.core.state.SyncStatus
import it.attendance100.mybicocca.domain.model.career.CareerId
import it.attendance100.mybicocca.domain.model.career.CareerInView
import it.attendance100.mybicocca.domain.model.questionnaire.ActivityQuestionnaires
import it.attendance100.mybicocca.domain.model.questionnaire.QuestionnaireActivity
import it.attendance100.mybicocca.domain.model.questionnaire.QuestionnaireActivityStatus
import it.attendance100.mybicocca.domain.usecase.career.CareerInViewUseCase
import it.attendance100.mybicocca.domain.usecase.questionnaire.GetActivityQuestionnairesUseCase
import it.attendance100.mybicocca.domain.usecase.questionnaire.GetQuestionnaireActivitiesUseCase
import it.attendance100.mybicocca.ui.screen.registry.career.CareerScopedLoads
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.drop
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.launch
import javax.inject.Inject

/**
 * Backs the "Questionari" sheet: the VAL_DID course-evaluation activities of the career in view
 * plus the per-unit questionnaires of the activity being inspected.
 *
 * Streams: [activities] carries the fetched list as a [Loadable] with [syncStatus] tracking its
 * refresh; [selectedActivity], [activityDetail] and [detailStatus] drive the units page for the
 * open activity. The list is kept per career and the other open careers load after the one in
 * view, so the career switch can count their questionnaires to fill in ([todo]). A career switch
 * clears the selection.
 *
 * Actions: [refresh] re-fetches the list; [openActivity] selects an activity and loads its
 * questionnaires; [retryDetail] re-fetches them; [dismissActivity] cancels and clears the
 * selection.
 */
@HiltViewModel
class QuestionnairesViewModel @Inject constructor(
    private val getQuestionnaireActivities: GetQuestionnaireActivitiesUseCase,
    private val getActivityQuestionnaires: GetActivityQuestionnairesUseCase,
    private val careerInView: CareerInViewUseCase,
) : ViewModel() {

    private val loads = CareerScopedLoads(viewModelScope, careerInView(), prefetchOthers = true) { career ->
        getQuestionnaireActivities(career.id)
    }

    val careers: StateFlow<CareerInView?> = loads.view

    val activities: StateFlow<Loadable<List<QuestionnaireActivity>>> = loads.data

    val syncStatus: StateFlow<SyncStatus> = loads.status

    val activitiesByCareer: StateFlow<Map<CareerId, Loadable<List<QuestionnaireActivity>>>> = loads.entries

    val statusByCareer: StateFlow<Map<CareerId, SyncStatus>> = loads.statusByCareer

    /** Questionnaires still to fill in, in each other open career. */
    val todo: StateFlow<Map<CareerId, Int>> = loads.todo { list ->
        list.count { it.status == QuestionnaireActivityStatus.ToCompile }
    }

    private val _selectedActivity = MutableStateFlow<QuestionnaireActivity?>(null)

    /** Activity tapped to inspect its questionnaires — drives the units page. */
    val selectedActivity: StateFlow<QuestionnaireActivity?> = _selectedActivity.asStateFlow()

    private val _activityDetail = MutableStateFlow<Loadable<ActivityQuestionnaires>>(Loadable.NotYetLoaded)
    val activityDetail: StateFlow<Loadable<ActivityQuestionnaires>> = _activityDetail.asStateFlow()

    private val _detailStatus = MutableStateFlow<SyncStatus>(SyncStatus.Idle)
    val detailStatus: StateFlow<SyncStatus> = _detailStatus.asStateFlow()

    private val _pendingActivityChoiceId = MutableStateFlow<Long?>(null)
    val pendingActivityChoiceId: StateFlow<Long?> = _pendingActivityChoiceId.asStateFlow()

    private var detailJob: Job? = null

    init {
        viewModelScope.launch {
            loads.view.map { it?.id }.distinctUntilChanged().drop(1).collect { dismissActivity() }
        }
    }

    fun refresh() = loads.refresh()

    fun showCareer(careerId: CareerId) {
        val view = careers.value ?: return
        careerInView.show(view.accountId, careerId)
    }

    fun openActivity(activity: QuestionnaireActivity) {
        _selectedActivity.value = activity
        fetchDetail(activity)
    }

    fun openActivityFromSearch(activityChoiceId: Long) {
        _pendingActivityChoiceId.value = activityChoiceId
    }

    fun clearPendingActivity() {
        _pendingActivityChoiceId.value = null
    }

    fun retryDetail() {
        val activity = _selectedActivity.value ?: return
        fetchDetail(activity)
    }

    fun dismissActivity() {
        detailJob?.cancel()
        _selectedActivity.value = null
        _activityDetail.value = Loadable.NotYetLoaded
        _detailStatus.value = SyncStatus.Idle
    }

    private fun fetchDetail(activity: QuestionnaireActivity) {
        val careerId = loads.careerId ?: return
        detailJob?.cancel()
        _activityDetail.value = Loadable.NotYetLoaded
        detailJob = viewModelScope.launch {
            _detailStatus.value = SyncStatus.Refreshing
            runCatching { getActivityQuestionnaires(careerId, activity.activityChoiceId) }.fold(
                onSuccess = { detail ->
                    _activityDetail.value = Loadable.Loaded(detail)
                    _detailStatus.value = SyncStatus.Idle
                },
                onFailure = { cause -> _detailStatus.value = SyncStatus.Failed(cause) },
            )
        }
    }
}
