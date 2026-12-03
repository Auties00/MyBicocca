package it.attendance100.mybicocca.ui.screen.calendar.subscreen.manageCourses

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import dagger.hilt.android.lifecycle.HiltViewModel
import it.attendance100.mybicocca.domain.model.account.AccountId
import it.attendance100.mybicocca.domain.model.career.CareerId
import it.attendance100.mybicocca.domain.model.courseselection.CourseCatalog
import it.attendance100.mybicocca.domain.model.courseselection.CourseSelection
import it.attendance100.mybicocca.domain.model.courseselection.CourseSelectionDraft
import it.attendance100.mybicocca.domain.model.courseselection.CourseSession
import it.attendance100.mybicocca.domain.model.courseselection.SplitChoice
import it.attendance100.mybicocca.domain.usecase.account.ObserveActiveAccountUseCase
import it.attendance100.mybicocca.domain.usecase.courseselection.GetCourseCatalogUseCase
import it.attendance100.mybicocca.domain.usecase.courseselection.ObserveCourseSelectionUseCase
import it.attendance100.mybicocca.domain.usecase.courseselection.SaveCourseSelectionUseCase
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import javax.inject.Inject

/**
 * What "Gestisci corsi" shows.
 *
 * @property saved The selection the draft started from: the saved one, or the default one for an
 *   account that never saved. Saving is offered once the draft differs from it.
 * @property saveFailed The last save did not go through; cleared by the next edit or save.
 */
data class ManageCoursesUiState(
    val accountId: AccountId? = null,
    val careerId: CareerId? = null,
    val loading: Boolean = false,
    val error: Throwable? = null,
    val catalog: CourseCatalog? = null,
    val draft: CourseSelectionDraft = CourseSelectionDraft(),
    val saved: CourseSelection? = null,
    val saving: Boolean = false,
    val saveFailed: Boolean = false,
) {
    val selection: CourseSelection? get() = catalog?.let(draft::toSelection)

    val dirty: Boolean get() = selection != null && selection != saved
}

/**
 * Backs the calendar's "Gestisci corsi" sheet: the Courses screen of onboarding, reopened for the
 * active account's career. It loads nothing until the sheet opens. Then it shows the career's
 * courses with the saved selection checked, or the default selection for an account that never
 * saved one, and saves the edited one, which the calendar picks up at once.
 */
@HiltViewModel
class ManageCoursesViewModel @Inject constructor(
    private val observeActiveAccount: ObserveActiveAccountUseCase,
    private val getCourseCatalog: GetCourseCatalogUseCase,
    private val observeCourseSelection: ObserveCourseSelectionUseCase,
    private val saveCourseSelection: SaveCourseSelectionUseCase,
) : ViewModel() {

    private val _uiState = MutableStateFlow(ManageCoursesUiState())
    val uiState: StateFlow<ManageCoursesUiState> = _uiState.asStateFlow()

    private var loadJob: Job? = null

    /** Called as the sheet shows: starts over from what is saved for the active career. */
    fun open() = load(force = false)

    fun retry() = load(force = true)

    private fun load(force: Boolean) {
        loadJob?.cancel()
        loadJob = viewModelScope.launch {
            val account = observeActiveAccount().first()
            val career = account?.academic?.careers?.firstOrNull { it.id == account.academic.selectedCareerId }
            if (account == null || career == null) {
                _uiState.value = ManageCoursesUiState()
                return@launch
            }
            _uiState.value = ManageCoursesUiState(accountId = account.id, careerId = career.id, loading = true)
            try {
                val catalog = getCourseCatalog(CourseSession.Active, career, force)
                val saved = observeCourseSelection(account.id, career.id).first()
                val draft = saved?.let(CourseSelectionDraft::of) ?: CourseSelectionDraft.defaultOf(catalog)
                _uiState.update {
                    it.copy(
                        loading = false,
                        catalog = catalog,
                        draft = draft,
                        // Compared in the form the draft saves, so an untouched list is not dirty.
                        saved = saved?.let { draft.toSelection(catalog) },
                    )
                }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Throwable) {
                _uiState.update { it.copy(loading = false, error = e) }
            }
        }
    }

    fun toggleCourse(activityCode: String) {
        _uiState.update { it.copy(draft = it.draft.toggle(activityCode), saveFailed = false) }
    }

    fun setSplit(activityCode: String, split: SplitChoice) {
        _uiState.update { it.copy(draft = it.draft.withSplit(activityCode, split), saveFailed = false) }
    }

    /** Saves the edited selection and reports it through [onSaved], which closes the sheet. */
    fun save(onSaved: () -> Unit) {
        val state = _uiState.value
        val accountId = state.accountId ?: return
        val careerId = state.careerId ?: return
        val selection = state.selection ?: return
        if (state.saving) return
        _uiState.update { it.copy(saving = true, saveFailed = false) }
        viewModelScope.launch {
            try {
                saveCourseSelection(accountId, careerId, selection)
                _uiState.update { it.copy(saving = false, saved = selection) }
                onSaved()
            } catch (e: CancellationException) {
                throw e
            } catch (_: Throwable) {
                _uiState.update { it.copy(saving = false, saveFailed = true) }
            }
        }
    }
}
