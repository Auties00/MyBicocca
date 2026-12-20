package it.attendance100.mybicocca.ui.screen.calendar.subscreen.followProgramme

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import dagger.hilt.android.lifecycle.HiltViewModel
import it.attendance100.mybicocca.core.text.SnapshotText
import it.attendance100.mybicocca.core.time.AppClock
import it.attendance100.mybicocca.domain.model.calendar.ExternalCalendarCourse
import it.attendance100.mybicocca.domain.model.calendar.ExternalCalendarDefinition
import it.attendance100.mybicocca.domain.model.calendar.ExternalCalendarInclude
import it.attendance100.mybicocca.domain.model.calendar.ExternalCalendarKind
import it.attendance100.mybicocca.domain.model.courseselection.CourseCatalog
import it.attendance100.mybicocca.domain.model.courseselection.CourseSelectionDraft
import it.attendance100.mybicocca.domain.model.courseselection.SplitChoice
import it.attendance100.mybicocca.domain.model.courseselection.academicYearOf
import it.attendance100.mybicocca.domain.repository.OfferedProgramme
import it.attendance100.mybicocca.domain.repository.ProgrammeOfferRepository
import it.attendance100.mybicocca.domain.usecase.account.ObserveActiveAccountUseCase
import it.attendance100.mybicocca.domain.usecase.calendar.ManageExternalCalendarsUseCase
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import java.time.LocalDate
import javax.inject.Inject

/**
 * The programme calendar being configured.
 *
 * @property programmes The programmes offered in [academicYear]; null while they load.
 * @property programme The programme picked; null while the student is still picking.
 * @property catalog Its courses, null while they load.
 */
data class FollowProgrammeState(
    val session: String,
    val academicYear: Int,
    val years: List<Int>,
    val programmes: List<OfferedProgramme>? = null,
    val programmesError: Throwable? = null,
    val query: String = "",
    val programme: OfferedProgramme? = null,
    val catalog: CourseCatalog? = null,
    val catalogLoading: Boolean = false,
    val catalogError: Throwable? = null,
    val draft: CourseSelectionDraft = CourseSelectionDraft(),
    val lessons: Boolean = true,
    val exams: Boolean = true,
    val name: String = "",
    val creating: Boolean = false,
    val createError: Throwable? = null,
) {
    /** The programmes whose name or code holds every word of [query]. */
    val matching: List<OfferedProgramme>
        get() {
            val words = query.trim().lowercase().split(' ').filter { it.isNotEmpty() }
            return programmes.orEmpty().filter { programme ->
                val text = "${programme.name} ${programme.code}".lowercase()
                words.all { it in text }
            }
        }

    val selectedCount: Int get() = catalog?.let { catalog -> draft.checked.count { catalog.find(it) != null } } ?: 0

    val canCreate: Boolean
        get() = !creating && programme != null && selectedCount in 1..ExternalCalendarDefinition.COURSES_MAX &&
            (lessons || exams) && name.isNotBlank()
}

/**
 * Backs "Segui un corso di studi": an external calendar of another programme's courses. The
 * student picks the academic year, the programme among the ones the public offer lists, then the
 * courses from the programme's catalog with the same list and split pickers as "Gestisci corsi",
 * and whether the calendar shows lessons, exam dates or both.
 */
@HiltViewModel
class FollowProgrammeViewModel @Inject constructor(
    private val observeActiveAccount: ObserveActiveAccountUseCase,
    private val programmes: ProgrammeOfferRepository,
    private val manageCalendars: ManageExternalCalendarsUseCase,
) : ViewModel() {

    private val _state = MutableStateFlow<FollowProgrammeState?>(null)
    val state: StateFlow<FollowProgrammeState?> = _state.asStateFlow()

    private var programmesJob: Job? = null
    private var catalogJob: Job? = null

    /** Opens the page [session]; the session already open keeps its choices. */
    fun open(session: String) {
        if (_state.value?.session == session) return
        val current = academicYearOf(LocalDate.now(AppClock.clock))
        _state.value = FollowProgrammeState(session = session, academicYear = current, years = listOf(current, current + 1))
        loadProgrammes()
    }

    fun setYear(year: Int) {
        val state = _state.value ?: return
        if (state.academicYear == year) return
        _state.value = state.copy(academicYear = year, programmes = null, programmesError = null)
        loadProgrammes()
    }

    fun setQuery(query: String) = _state.update { it?.copy(query = query) }

    fun retryProgrammes() = loadProgrammes()

    private fun loadProgrammes() {
        val state = _state.value ?: return
        programmesJob?.cancel()
        programmesJob = viewModelScope.launch {
            val result = runCatching { programmes.programmes(state.academicYear) }
            _state.update { current ->
                if (current?.session != state.session || current.academicYear != state.academicYear) current
                else current.copy(programmes = result.getOrNull(), programmesError = result.exceptionOrNull())
            }
        }
    }

    /** Picks [programme] and reads its courses. */
    fun pickProgramme(programme: OfferedProgramme) {
        val state = _state.value ?: return
        _state.value = state.copy(
            programme = programme,
            catalog = null,
            catalogError = null,
            catalogLoading = true,
            draft = CourseSelectionDraft(),
            name = programme.name,
        )
        loadCatalog()
    }

    /** Back to the programmes, forgetting the courses picked. */
    fun clearProgramme() {
        catalogJob?.cancel()
        _state.update { it?.copy(programme = null, catalog = null, catalogLoading = false, catalogError = null) }
    }

    fun retryCatalog() = loadCatalog()

    private fun loadCatalog() {
        val state = _state.value ?: return
        val programme = state.programme ?: return
        catalogJob?.cancel()
        catalogJob = viewModelScope.launch {
            _state.update { it?.copy(catalogLoading = true, catalogError = null) }
            try {
                val catalog = programmes.catalog(programme, state.academicYear)
                _state.update { current ->
                    if (current?.programme != programme) current
                    else current.copy(catalog = catalog, catalogLoading = false)
                }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Throwable) {
                _state.update { current -> if (current?.programme != programme) current else current.copy(catalogLoading = false, catalogError = e) }
            }
        }
    }

    /** Reads which splits of [activityCode] have lessons, when its picker opens. */
    fun loadSplits(activityCode: String) {
        val state = _state.value ?: return
        val programme = state.programme ?: return
        val catalog = state.catalog?.takeIf { it.needsSplits(activityCode) } ?: return
        val asked = setOf(activityCode)
        _state.update { it?.copy(catalog = catalog.awaitingSplits(asked)) }
        viewModelScope.launch {
            val loaded = programmes.splits(programme, catalog, asked)
            _state.update { current ->
                val listed = current?.catalog
                if (current?.programme != programme || listed == null) current else current.copy(catalog = listed.withSplits(loaded, asked))
            }
        }
    }

    fun toggleCourse(activityCode: String) {
        _state.update { it?.copy(draft = it.draft.toggle(activityCode)) }
        if (_state.value?.draft?.isChecked(activityCode) == true) loadSplits(activityCode)
    }

    fun setSplit(activityCode: String, split: SplitChoice) = _state.update { it?.copy(draft = it.draft.withSplit(activityCode, split)) }

    fun setLessons(lessons: Boolean) = _state.update { it?.copy(lessons = lessons) }

    fun setExams(exams: Boolean) = _state.update { it?.copy(exams = exams) }

    fun setName(name: String) = _state.update { it?.copy(name = name.take(ExternalCalendarDefinition.NAME_MAX)) }

    /** Saves the followed programme calendar and reports it through [onCreated]. */
    fun create(onCreated: () -> Unit) {
        val state = _state.value?.takeIf { it.canCreate } ?: return
        val programme = state.programme ?: return
        val catalog = state.catalog ?: return
        _state.value = state.copy(creating = true, createError = null)
        viewModelScope.launch {
            try {
                val accountId = observeActiveAccount().first()?.id ?: error("No active account")
                manageCalendars.create(accountId, ExternalCalendarKind.PROGRAMME, definitionOf(state, programme, catalog), programme)
                _state.update { it?.copy(creating = false) }
                onCreated()
            } catch (e: CancellationException) {
                throw e
            } catch (e: Throwable) {
                _state.update { it?.copy(creating = false, createError = e) }
            }
        }
    }

    companion object {
        /** The calendar definition the choices make: the checked courses in list order, each with its split. */
        internal fun definitionOf(state: FollowProgrammeState, programme: OfferedProgramme, catalog: CourseCatalog): ExternalCalendarDefinition {
            val selection = state.draft.toSelection(catalog)
            return ExternalCalendarDefinition(
                name = state.name.trim(),
                academicYear = state.academicYear,
                programmeCode = programme.code,
                include = ExternalCalendarInclude(lessons = state.lessons, exams = state.exams),
                courses = selection.courses.mapNotNull { selected ->
                    val course = catalog.find(selected.activityCode)?.course ?: return@mapNotNull null
                    ExternalCalendarCourse(
                        activityCode = course.activityCode,
                        name = SnapshotText.name(course.name),
                        offerYear = state.academicYear,
                        courseYear = course.courseYear.coerceAtLeast(0),
                        programmeCode = course.programmeCode?.takeIf { it != programme.code },
                        stream = selected.split.stream,
                        exerciseGroup = selected.split.exerciseGroup,
                        labGroup = selected.split.labGroup,
                    )
                },
            )
        }
    }
}
