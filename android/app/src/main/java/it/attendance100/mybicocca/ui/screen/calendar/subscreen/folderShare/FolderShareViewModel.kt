package it.attendance100.mybicocca.ui.screen.calendar.subscreen.folderShare

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import dagger.hilt.android.lifecycle.HiltViewModel
import it.attendance100.mybicocca.core.text.SnapshotText
import it.attendance100.mybicocca.domain.model.calendar.CalendarScope
import it.attendance100.mybicocca.domain.model.calendar.FolderCourse
import it.attendance100.mybicocca.domain.model.calendar.FolderDefinition
import it.attendance100.mybicocca.domain.model.calendar.FolderInclude
import it.attendance100.mybicocca.domain.model.calendar.FolderKind
import it.attendance100.mybicocca.domain.model.calendar.FolderLinkCodec
import it.attendance100.mybicocca.domain.model.calendar.FolderVisibility
import it.attendance100.mybicocca.domain.model.career.Career
import it.attendance100.mybicocca.domain.model.career.inDisplayOrder
import it.attendance100.mybicocca.domain.model.career.isOpen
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
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import javax.inject.Inject

/** Identifies a course within a specific shareable group (two careers may share an activity code). */
data class ShareCourseKey(
    val groupId: String,
    val activityCode: String,
)

/** Whether a shareable group comes from a degree career or a followed external programme. */
enum class ShareGroupKind { CAREER, PROGRAMME }

/** One shareable career or programme group whose courses can be toggled visible to the recipient. */
data class ShareCareerGroup(
    val id: String,
    val name: String,
    val open: Boolean,
    val academicYear: Int,
    val programmeCode: String,
    val courses: List<FolderCourse>,
    val kind: ShareGroupKind = ShareGroupKind.CAREER,
)

/**
 * The open share of an account or folder.
 *
 * @property title Display name of the account or folder being shared; null while loading.
 * @property groups Shareable groups (one per career for an account, one for a folder or career).
 * @property chosen The courses made visible to the recipient, keyed by group and activity code.
 * @property onCode Whether the second step, the link and its QR code, is showing.
 */
data class FolderShareState(
    val session: String,
    val scope: CalendarScope,
    val loading: Boolean = true,
    val error: Throwable? = null,
    val title: String? = null,
    val groups: List<ShareCareerGroup> = emptyList(),
    val chosen: Set<ShareCourseKey> = emptySet(),
    val exams: Boolean = true,
    val onCode: Boolean = false,
) {
    val totalCourses: Int get() = groups.sumOf { it.courses.size }

    val allKeys: Set<ShareCourseKey>
        get() = buildSet {
            groups.forEach { group ->
                group.courses.forEach { course -> add(ShareCourseKey(group.id, course.activityCode)) }
            }
        }

    /** The folder as the link carries it: the chosen courses across toggled groups, exam dates when asked. */
    val shared: FolderDefinition?
        get() {
            val name = title ?: return null
            val selectedPairs = groups.flatMap { group ->
                group.courses
                    .filter { ShareCourseKey(group.id, it.activityCode) in chosen }
                    .map { group to it }
            }
            if (selectedPairs.isEmpty()) return null
            val primary = selectedPairs.first().first
            val seen = HashSet<String>()
            val courses = selectedPairs.mapNotNull { (group, course) ->
                if (!seen.add(course.activityCode)) return@mapNotNull null
                val effectiveProgramme = course.programmeCode?.takeIf { it.isNotBlank() } ?: group.programmeCode
                course.copy(programmeCode = effectiveProgramme.takeIf { it.isNotBlank() && it != primary.programmeCode })
            }.take(FolderDefinition.COURSES_MAX)
            return FolderDefinition(
                name = name,
                academicYear = primary.academicYear,
                programmeCode = primary.programmeCode,
                include = FolderInclude(lessons = true, exams = exams),
                courses = courses,
            )
        }

    val link: String? get() = shared?.takeIf { it.courses.isNotEmpty() }?.let(FolderLinkCodec::encode)
}

/**
 * Backs sharing an account or folder in two steps: choosing what will be visible to the other
 * person (careers, individual courses, exam dates; lessons always), then the link and its QR code.
 * Only courses and the splits chosen leave the device: no student number, booking or grade.
 *
 * Sharing [CalendarScope.Account] loads every career of the active account in display order, with
 * open careers preselected and closed careers unchecked by default; sharing [CalendarScope.Folder]
 * shares that folder's courses directly.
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
                val loaded = loadShare(scope)
                _state.update { current ->
                    if (current?.session != session) current
                    else current.copy(
                        loading = false,
                        title = loaded?.title,
                        groups = loaded?.groups.orEmpty(),
                        chosen = loaded?.defaultChosen.orEmpty(),
                        exams = loaded?.exams ?: true,
                    )
                }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Throwable) {
                _state.update { current -> if (current?.session != session) current else current.copy(loading = false, error = e) }
            }
        }
    }

    private data class LoadedShare(
        val title: String,
        val groups: List<ShareCareerGroup>,
        val defaultChosen: Set<ShareCourseKey>,
        val exams: Boolean,
    )

    private suspend fun loadShare(scope: CalendarScope): LoadedShare? = when (scope) {
        is CalendarScope.Folder -> {
            val folder = observeCalendarTree().first().folders.firstOrNull { it.scope == scope }?.folder ?: return null
            val def = folder.definition
            val group = ShareCareerGroup(
                id = folder.id,
                name = folder.name,
                open = true,
                academicYear = def.academicYear,
                programmeCode = def.programmeCode,
                courses = def.courses,
            )
            LoadedShare(
                title = folder.name,
                groups = listOf(group),
                defaultChosen = group.courses.mapTo(LinkedHashSet()) { ShareCourseKey(group.id, it.activityCode) },
                exams = def.include.exams,
            )
        }
        is CalendarScope.Career -> {
            val account = observeActiveAccount().first() ?: error("No active account")
            val career = account.academic.careers.firstOrNull { it.id == scope.careerId } ?: error("No such career")
            val catalog = getCourseCatalog(CourseSession.Active, career)
            val selection = observeCourseSelection(account.id, career.id).first() ?: catalog.defaultSelection()
            val name = account.academic.careers.shortNames()[career.id] ?: career.description
            val folder = careerFolder(career, name, catalog, selection)
            val group = ShareCareerGroup(
                id = career.id.value.toString(),
                name = name,
                open = career.status.isOpen,
                academicYear = folder.academicYear,
                programmeCode = folder.programmeCode,
                courses = folder.courses,
            )
            LoadedShare(
                title = name,
                groups = listOf(group),
                defaultChosen = group.courses.mapTo(LinkedHashSet()) { ShareCourseKey(group.id, it.activityCode) },
                exams = true,
            )
        }
        CalendarScope.Account -> {
            val account = observeActiveAccount().first() ?: error("No active account")
            val careers = account.academic.careers.inDisplayOrder()
            val names = careers.shortNames()
            val results = coroutineScope {
                careers.map { career ->
                    async {
                        try {
                            val catalog = getCourseCatalog(CourseSession.Active, career)
                            val selection = observeCourseSelection(account.id, career.id).first() ?: catalog.defaultSelection()
                            val name = names[career.id] ?: career.description
                            val folder = careerFolder(career, name, catalog, selection)
                            Result.success(
                                ShareCareerGroup(
                                    id = career.id.value.toString(),
                                    name = name,
                                    open = career.status.isOpen,
                                    academicYear = folder.academicYear,
                                    programmeCode = folder.programmeCode,
                                    courses = folder.courses,
                                ),
                            )
                        } catch (e: CancellationException) {
                            throw e
                        } catch (e: Throwable) {
                            Result.failure(e)
                        }
                    }
                }.awaitAll()
            }
            val succeeded = results.mapNotNull { it.getOrNull() }
            if (succeeded.isEmpty()) {
                results.firstNotNullOfOrNull { it.exceptionOrNull() }?.let { throw it }
            }
            val tree = observeCalendarTree().first()
            val programmePairs = tree.folders
                .filter { it.folder.kind == FolderKind.PROGRAMME && it.folder.definition.courses.isNotEmpty() }
                .map { userFolder ->
                    val def = userFolder.folder.definition
                    val group = ShareCareerGroup(
                        id = "folder:${userFolder.folder.id}",
                        name = userFolder.folder.name,
                        open = true,
                        academicYear = def.academicYear,
                        programmeCode = def.programmeCode,
                        courses = def.courses,
                        kind = ShareGroupKind.PROGRAMME,
                    )
                    group to (userFolder.visibility != FolderVisibility.NONE)
                }
            val careerGroups = succeeded.filter { it.courses.isNotEmpty() }
            val allGroups = careerGroups + programmePairs.map { it.first }
            val defaultGroups = (careerGroups.filter { it.open } + programmePairs.filter { it.second }.map { it.first })
                .ifEmpty { allGroups }
            val defaultChosen = buildSet {
                defaultGroups.forEach { group ->
                    group.courses.forEach { course -> add(ShareCourseKey(group.id, course.activityCode)) }
                }
            }
            LoadedShare(
                title = account.displayName,
                groups = allGroups,
                defaultChosen = defaultChosen,
                exams = true,
            )
        }
    }

    fun toggleCourse(key: ShareCourseKey) = edit { state ->
        state.copy(chosen = if (key in state.chosen) state.chosen - key else state.chosen + key)
    }

    /** Toggles every course in [groupId] visible unless all are chosen already, then hides them. */
    fun toggleGroup(groupId: String) = edit { state ->
        val group = state.groups.firstOrNull { it.id == groupId } ?: return@edit state
        val keys = group.courses.mapTo(LinkedHashSet()) { ShareCourseKey(group.id, it.activityCode) }
        val allChosen = keys.isNotEmpty() && state.chosen.containsAll(keys)
        state.copy(chosen = if (allChosen) state.chosen - keys else state.chosen + keys)
    }

    /** Chooses every course across all groups, or none when every one is chosen already. */
    fun toggleAll() = edit { state ->
        val all = state.allKeys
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
