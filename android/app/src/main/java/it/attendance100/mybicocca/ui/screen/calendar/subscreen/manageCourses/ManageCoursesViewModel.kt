package it.attendance100.mybicocca.ui.screen.calendar.subscreen.manageCourses

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import dagger.hilt.android.lifecycle.HiltViewModel
import it.attendance100.mybicocca.domain.model.account.AccountId
import it.attendance100.mybicocca.domain.model.career.Career
import it.attendance100.mybicocca.domain.model.career.CareerId
import it.attendance100.mybicocca.domain.model.courseselection.CourseCatalog
import it.attendance100.mybicocca.domain.model.courseselection.CourseSearchResult
import it.attendance100.mybicocca.domain.model.courseselection.CourseSelection
import it.attendance100.mybicocca.domain.model.courseselection.CourseSelectionDraft
import it.attendance100.mybicocca.domain.model.courseselection.CourseSession
import it.attendance100.mybicocca.domain.model.courseselection.OfferedCourse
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
 * @property careerName The programme of the career whose courses are listed, as Esse3 spells it.
 * @property saved The selection the draft started from: the saved one, or null for an account
 *   that never saved. Saving is offered once the draft differs from it.
 * @property opened The selection the list showed as it opened. Leaving asks first only once the
 *   draft differs from it, so the default selection of an account that never saved can be saved
 *   but is not something to lose.
 * @property saveError Why the last save did not go through; cleared by the next edit or save.
 */
data class ManageCoursesUiState(
    val accountId: AccountId? = null,
    val careerId: CareerId? = null,
    val careerName: String? = null,
    val loading: Boolean = false,
    val error: Throwable? = null,
    val catalog: CourseCatalog? = null,
    val draft: CourseSelectionDraft = CourseSelectionDraft(),
    val saved: CourseSelection? = null,
    val opened: CourseSelection? = null,
    val saving: Boolean = false,
    val saveError: Throwable? = null,
) {
    /** The courses can be picked: they are read with their editions, not just listed from the plan. */
    val ready: Boolean get() = catalog?.outline == false

    val selection: CourseSelection? get() = catalog?.takeIf { ready }?.let(draft::toSelection)

    val dirty: Boolean get() = selection != null && selection != saved

    val edited: Boolean get() = selection != null && selection != opened

    val canSave: Boolean get() = dirty && !saving

    /** How many of the listed courses are checked: the lessons the calendar will show. */
    val selectedCount: Int get() = catalog?.let { catalog -> draft.checked.count { catalog.find(it) != null } } ?: 0
}

/**
 * Backs the calendar's "Gestisci corsi" sheet: the Courses screen of onboarding, reopened for the
 * active account's career. It loads nothing until the sheet opens. Then it lists the career's
 * courses as soon as the plan is read and, once their editions are, checks the saved selection, or
 * the default one for an account that never saved. Courses of other programmes can be searched
 * and added. Saving stores the edited selection, which the calendar picks up at once.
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
    private var career: Career? = null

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
            this@ManageCoursesViewModel.career = career
            _uiState.value = ManageCoursesUiState(
                accountId = account.id,
                careerId = career.id,
                careerName = career.description,
                loading = true,
            )
            try {
                // The plan alone is quick to read: its courses are listed while their editions load.
                val outline = try {
                    getCourseCatalog.outline(CourseSession.Active, career, force)
                } catch (e: CancellationException) {
                    throw e
                } catch (_: Throwable) {
                    null
                }
                val saved = observeCourseSelection(account.id, career.id).first()
                if (outline != null) {
                    _uiState.update { it.copy(catalog = outline, draft = saved?.let(CourseSelectionDraft::of) ?: it.draft) }
                }
                val catalog = getCourseCatalog(CourseSession.Active, career, force)
                val draft = saved?.let(CourseSelectionDraft::of) ?: CourseSelectionDraft.defaultOf(catalog)
                // Compared in the form the draft saves, so an untouched list is not dirty.
                val opened = draft.toSelection(catalog)
                _uiState.update {
                    it.copy(
                        loading = false,
                        catalog = catalog,
                        draft = draft,
                        saved = opened.takeIf { saved != null },
                        opened = opened,
                    )
                }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Throwable) {
                // An outline is not worth keeping once what completes it failed.
                _uiState.update { state ->
                    state.copy(loading = false, error = e, catalog = state.catalog?.takeIf { !it.outline })
                }
            }
        }
    }

    /** The courses other programmes offer in [academicYear] by name, without the ones listed already. */
    suspend fun searchCourses(academicYear: Int, query: String): CourseSearchResult {
        val catalog = _uiState.value.catalog ?: return CourseSearchResult(emptyList())
        return getCourseCatalog.search(CourseSession.Active, catalog, academicYear, query)
    }

    /** Lists [course], a course of another programme, in its year and checks it. Throws when Esse3 cannot be read. */
    suspend fun addCourse(course: OfferedCourse) {
        val career = career ?: return
        val catalog = _uiState.value.catalog?.takeIf { !it.outline } ?: return
        val added = getCourseCatalog.add(CourseSession.Active, career, catalog, course).find(course.activityCode) ?: return
        _uiState.update { latest ->
            val listed = latest.catalog
            if (latest.careerId != career.id || listed == null || listed.outline) latest
            else latest.copy(
                catalog = if (listed.find(added.activityCode) != null) listed else listed.copy(courses = listed.courses + added),
                draft = latest.draft.check(added.activityCode),
                saveError = null,
            )
        }
    }

    fun toggleCourse(activityCode: String) {
        _uiState.update { it.copy(draft = it.draft.toggle(activityCode), saveError = null) }
    }

    fun setSplit(activityCode: String, split: SplitChoice) {
        _uiState.update { it.copy(draft = it.draft.withSplit(activityCode, split), saveError = null) }
    }

    /** Saves the edited selection and reports it through [onSaved], which closes the sheet. */
    fun save(onSaved: () -> Unit) {
        val state = _uiState.value
        val accountId = state.accountId ?: return
        val careerId = state.careerId ?: return
        val selection = state.selection ?: return
        if (state.saving) return
        _uiState.update { it.copy(saving = true, saveError = null) }
        viewModelScope.launch {
            try {
                saveCourseSelection(accountId, careerId, selection)
                _uiState.update { it.copy(saving = false, saved = selection, opened = selection) }
                onSaved()
            } catch (e: CancellationException) {
                throw e
            } catch (e: Throwable) {
                _uiState.update { it.copy(saving = false, saveError = e) }
            }
        }
    }
}
