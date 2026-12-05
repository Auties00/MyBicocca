package it.attendance100.mybicocca.ui.screen.calendar.subscreen.folderShare

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import dagger.hilt.android.lifecycle.HiltViewModel
import it.attendance100.mybicocca.core.text.SnapshotText
import it.attendance100.mybicocca.domain.model.calendar.CalendarScope
import it.attendance100.mybicocca.domain.model.calendar.FolderCourse
import it.attendance100.mybicocca.domain.model.calendar.FolderDefinition
import it.attendance100.mybicocca.domain.model.calendar.FolderInclude
import it.attendance100.mybicocca.domain.model.calendar.FolderLinkCodec
import it.attendance100.mybicocca.domain.model.career.Career
import it.attendance100.mybicocca.domain.model.career.shortNames
import it.attendance100.mybicocca.domain.model.courseselection.CourseCatalog
import it.attendance100.mybicocca.domain.model.courseselection.CourseSelection
import it.attendance100.mybicocca.domain.model.courseselection.CourseSession
import it.attendance100.mybicocca.domain.model.courseselection.defaultSelection
import it.attendance100.mybicocca.domain.usecase.account.ObserveActiveAccountUseCase
import it.attendance100.mybicocca.domain.usecase.calendar.ObserveCalendarTreeUseCase
import it.attendance100.mybicocca.domain.usecase.courseselection.GetCourseCatalogUseCase
import it.attendance100.mybicocca.domain.usecase.courseselection.ObserveCourseSelectionUseCase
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
 * The open share of a folder.
 *
 * @property folder Everything the folder could share; null while it loads.
 * @property chosen The courses that go in, by code.
 * @property onCode Whether the second step, the link and its QR code, is showing.
 */
data class FolderShareState(
    val session: String,
    val scope: CalendarScope,
    val loading: Boolean = true,
    val error: Throwable? = null,
    val folder: FolderDefinition? = null,
    val chosen: Set<String> = emptySet(),
    val exams: Boolean = true,
    val onCode: Boolean = false,
) {
    /** The folder as the link carries it: the chosen courses, exam dates when asked. */
    val shared: FolderDefinition?
        get() = folder?.copy(
            include = FolderInclude(lessons = true, exams = exams),
            courses = folder.courses.filter { it.activityCode in chosen },
        )

    val link: String? get() = shared?.takeIf { it.courses.isNotEmpty() }?.let(FolderLinkCodec::encode)
}

/**
 * Backs the share of a folder in two steps: what goes in (which courses, whether exam dates do;
 * lessons always), then the link and its QR code. Only courses and the splits chosen leave the
 * device: no student number, booking or grade.
 *
 * A career's folder shares its course selection, read with the career's catalog for the names,
 * years and programmes; a shared course takes along the logistic units of its host, which the
 * person opening the link could not find otherwise. A folder of the student's shares itself.
 */
@HiltViewModel
class FolderShareViewModel @Inject constructor(
    private val observeActiveAccount: ObserveActiveAccountUseCase,
    private val observeCalendarTree: ObserveCalendarTreeUseCase,
    private val getCourseCatalog: GetCourseCatalogUseCase,
    private val observeCourseSelection: ObserveCourseSelectionUseCase,
) : ViewModel() {

    private val _state = MutableStateFlow<FolderShareState?>(null)
    val state: StateFlow<FolderShareState?> = _state.asStateFlow()

    private var loadJob: Job? = null

    /** Opens the share page [session] on [scope]; the session already open keeps its choices. */
    fun open(session: String, scope: CalendarScope) {
        if (_state.value?.session == session) return
        _state.value = FolderShareState(session, scope)
        load(session, scope)
    }

    fun retry() {
        val state = _state.value ?: return
        _state.value = state.copy(loading = true, error = null)
        load(state.session, state.scope)
    }

    private fun load(session: String, scope: CalendarScope) {
        loadJob?.cancel()
        loadJob = viewModelScope.launch {
            try {
                val folder = folderOf(scope)
                _state.update { current ->
                    if (current?.session != session) current
                    else current.copy(
                        loading = false,
                        folder = folder,
                        chosen = folder?.courses?.mapTo(LinkedHashSet()) { it.activityCode }.orEmpty(),
                        exams = folder?.include?.exams ?: true,
                    )
                }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Throwable) {
                _state.update { current -> if (current?.session != session) current else current.copy(loading = false, error = e) }
            }
        }
    }

    private suspend fun folderOf(scope: CalendarScope): FolderDefinition? = when (scope) {
        is CalendarScope.Folder -> observeCalendarTree().first().folders.firstOrNull { it.scope == scope }?.folder?.definition
        is CalendarScope.Career -> {
            val account = observeActiveAccount().first() ?: error("No active account")
            val career = account.academic.careers.firstOrNull { it.id == scope.careerId } ?: error("No such career")
            val catalog = getCourseCatalog(CourseSession.Active, career)
            val selection = observeCourseSelection(account.id, career.id).first() ?: catalog.defaultSelection()
            careerFolder(career, account.academic.careers.shortNames()[career.id] ?: career.description, catalog, selection)
        }
        CalendarScope.Account -> null
    }

    fun toggleCourse(activityCode: String) = edit { state ->
        state.copy(chosen = if (activityCode in state.chosen) state.chosen - activityCode else state.chosen + activityCode)
    }

    /** Chooses every course, or none when every one is chosen already. */
    fun toggleAll() = edit { state ->
        val all = state.folder?.courses?.mapTo(LinkedHashSet()) { it.activityCode }.orEmpty()
        state.copy(chosen = if (state.chosen.containsAll(all)) emptySet() else all)
    }

    fun setExams(exams: Boolean) = edit { it.copy(exams = exams) }

    fun showCode(shown: Boolean) = edit { state -> state.copy(onCode = shown && state.link != null) }

    private fun edit(change: (FolderShareState) -> FolderShareState) {
        _state.update { it?.let(change) }
    }

    companion object {
        /**
         * The folder a career's selection makes, for [catalog]'s academic year. A course is offered
         * this year when its catalog lists this year's edition, else in the year the student was
         * offered it.
         */
        fun careerFolder(career: Career, name: String, catalog: CourseCatalog, selection: CourseSelection): FolderDefinition {
            val year = catalog.currentAcademicYear
            val programme = career.easyStaffProgramCode.orEmpty()
            val courses = selection.courses.mapNotNull { selected ->
                val listed = catalog.find(selected.activityCode)
                val course = listed?.course
                val edition = listed?.shownEdition(year)
                val courseProgramme = course?.programmeCode ?: selected.added?.programmeCode
                FolderCourse(
                    activityCode = selected.activityCode,
                    name = SnapshotText.name(course?.name ?: selected.added?.name ?: return@mapNotNull null),
                    offerYear = edition?.academicYear ?: course?.offerYear ?: selected.added?.offerYear ?: year,
                    courseYear = course?.courseYear?.coerceAtLeast(0) ?: 0,
                    programmeCode = courseProgramme?.takeIf { it.isNotBlank() && it != programme },
                    stream = selected.split.stream,
                    exerciseGroup = selected.split.exerciseGroup,
                    labGroup = selected.split.labGroup,
                    unitIds = edition?.partitions.orEmpty()
                        .filter { partition -> partition.master?.activityCode.let { it != null && it != selected.activityCode } }
                        .map { it.activityLogId }
                        .filter { it > 0 }
                        .distinct()
                        .sorted(),
                )
            }.take(FolderDefinition.COURSES_MAX)
            return FolderDefinition(
                name = name,
                academicYear = year,
                programmeCode = programme,
                include = FolderInclude(lessons = true, exams = true),
                courses = courses,
            )
        }
    }
}
