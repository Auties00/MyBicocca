package it.attendance100.mybicocca.ui.screen.calendar.subscreen.manageCourses

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import dagger.hilt.android.lifecycle.HiltViewModel
import it.attendance100.mybicocca.domain.model.account.AccountId
import it.attendance100.mybicocca.domain.model.career.Career
import it.attendance100.mybicocca.domain.model.career.CareerId
import it.attendance100.mybicocca.domain.model.career.inDisplayOrder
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
 * Backs the calendar's "Gestisci corsi" sheet: the Courses screen of onboarding, reopened for one
 * of the account's careers. It loads nothing until the sheet opens. Then it lists the career's
 * courses as soon as the plan is read and, once their editions are, checks the saved selection, or
 * the default one for an account that never saved. Which splits have lessons comes last, from the
 * timetables, without holding the list back. Courses of other programmes can be searched and
 * added. Saving stores the edited selection, which the calendar picks up at once.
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

    /** The draft the list opened with or last saved, and whether a selection was ever saved. */
    private var baseline: CourseSelectionDraft? = null
    private var everSaved = false

    private var requested: CareerId? = null

    /**
     * Called as the sheet shows: starts over from what is saved for career [careerId], or for the
     * newest open career when none is named.
     */
    fun open(careerId: CareerId? = null) {
        requested = careerId
        load(force = false)
    }

    fun retry() = load(force = true)

    private fun load(force: Boolean) {
        loadJob?.cancel()
        loadJob = viewModelScope.launch {
            val account = observeActiveAccount().first()
            val careers = account?.academic?.careers.orEmpty()
            val career = careers.firstOrNull { it.id == requested } ?: careers.inDisplayOrder().firstOrNull()
            if (account == null || career == null) {
                _uiState.value = ManageCoursesUiState()
                return@launch
            }
            this@ManageCoursesViewModel.career = career
            baseline = null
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
                baseline = draft
                everSaved = saved != null
                // Compared in the form the draft saves, so an untouched list is not dirty.
                val opened = draft.toSelection(catalog)
                // The timetables say which splits have lessons. They are slower than Esse3, so
                // the list is usable while they load.
                val splits = catalog.splitsToLoad(draft.checked)
                _uiState.update {
                    it.copy(
                        loading = false,
                        catalog = catalog.awaitingSplits(splits),
                        draft = draft,
                        saved = opened.takeIf { everSaved },
                        opened = opened,
                    )
                }
                if (splits.isNotEmpty()) readSplits(career, catalog, splits)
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

    /**
     * Reads which splits of [activityCodes] have lessons and lists the courses with them. The
     * selections the draft is compared with are worked out again on the new list, so reading the
     * splits never makes an untouched list look edited. Failing leaves every split on offer.
     */
    private suspend fun readSplits(career: Career, catalog: CourseCatalog, activityCodes: Set<String>) {
        val loaded = try {
            getCourseCatalog.splits(CourseSession.Active, career, catalog, activityCodes)
        } catch (e: CancellationException) {
            throw e
        } catch (_: Throwable) {
            null
        }
        _uiState.update { latest ->
            val listed = latest.catalog
            if (latest.careerId != career.id || listed == null || listed.outline) return@update latest
            val marked = listed.withSplits(loaded, activityCodes)
            var draft = latest.draft
            // An account that never saved starts from the default, which follows the splits on offer.
            if (!everSaved && draft == baseline) {
                draft = CourseSelectionDraft.defaultOf(marked)
                baseline = draft
            }
            val opened = baseline?.toSelection(marked) ?: latest.opened
            latest.copy(catalog = marked, draft = draft, opened = opened, saved = opened.takeIf { everSaved })
        }
    }

    /**
     * Reads the splits of a course whose timetable was left for later: a passed one the student
     * checks, or whose split picker they open.
     */
    fun loadSplits(activityCode: String) {
        val career = career ?: return
        val catalog = _uiState.value.catalog?.takeIf { it.needsSplits(activityCode) } ?: return
        val asked = setOf(activityCode)
        _uiState.update { latest ->
            val listed = latest.catalog
            if (latest.careerId != career.id || listed == null) latest else latest.copy(catalog = listed.awaitingSplits(asked))
        }
        viewModelScope.launch { readSplits(career, catalog, asked) }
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
        loadSplits(added.activityCode)
    }

    fun toggleCourse(activityCode: String) {
        _uiState.update { it.copy(draft = it.draft.toggle(activityCode), saveError = null) }
        if (_uiState.value.draft.isChecked(activityCode)) loadSplits(activityCode)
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
                baseline = state.draft
                everSaved = true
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
