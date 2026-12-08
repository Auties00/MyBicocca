package it.attendance100.mybicocca.ui.screen.calendar.subscreen.folderImport

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import dagger.hilt.android.lifecycle.HiltViewModel
import it.attendance100.mybicocca.core.time.AppClock
import it.attendance100.mybicocca.domain.model.account.AccountId
import it.attendance100.mybicocca.domain.model.calendar.CalendarEvent
import it.attendance100.mybicocca.domain.model.calendar.CalendarFolder
import it.attendance100.mybicocca.domain.model.calendar.FolderDefinition
import it.attendance100.mybicocca.domain.model.calendar.FolderKind
import it.attendance100.mybicocca.domain.model.calendar.FolderLinkCodec
import it.attendance100.mybicocca.domain.model.calendar.FolderLinkError
import it.attendance100.mybicocca.domain.model.calendar.FolderLinkResult
import it.attendance100.mybicocca.domain.repository.CalendarRepository
import it.attendance100.mybicocca.domain.repository.DeepLinkRepository
import it.attendance100.mybicocca.domain.repository.OfferedProgramme
import it.attendance100.mybicocca.domain.repository.ProgrammeOfferRepository
import it.attendance100.mybicocca.domain.usecase.account.ObserveActiveAccountUseCase
import it.attendance100.mybicocca.domain.usecase.calendar.ManageCalendarFoldersUseCase
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.async
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import java.time.DayOfWeek
import java.time.Instant
import java.time.LocalDate
import java.time.temporal.TemporalAdjusters
import javax.inject.Inject

/** How a course of a folder being imported sits with the student's week. */
sealed interface CourseFit {
    /** The student's calendar already has the course this week. */
    data object AlreadyThere : CourseFit

    /** One of its lessons this week overlaps [title], already in the calendar. */
    data class Overlaps(val title: String) : CourseFit
}

/**
 * The open preview of a folder link.
 *
 * @property error Why the link opens no folder; null when it does.
 * @property programme What the public offer says of the folder's programme, once read.
 * @property lessonSummary Per course, when this week's lessons fall: "Lun, Mer · U7".
 * @property fits Per course, how it sits with the student's week; computed once lessons are read.
 */
data class FolderImportState(
    val session: String,
    val link: String,
    val folder: FolderDefinition? = null,
    val error: FolderLinkError? = null,
    val name: String = "",
    val label: String = "",
    val programme: OfferedProgramme? = null,
    val lessonSummary: Map<String, String> = emptyMap(),
    val fits: Map<String, CourseFit> = emptyMap(),
    val adding: Boolean = false,
    val addError: Throwable? = null,
) {
    val canAdd: Boolean get() = folder != null && name.isNotBlank() && !adding
}

/**
 * Backs the preview of a folder opened from a link or a QR code: the folder decodes on the
 * device, then the public offer names its programme and this week's lessons of its courses are
 * read and laid against the student's own week. Adding it makes an imported folder, whose name
 * alone can change later.
 */
@HiltViewModel
class FolderImportViewModel @Inject constructor(
    private val observeActiveAccount: ObserveActiveAccountUseCase,
    private val programmes: ProgrammeOfferRepository,
    private val calendar: CalendarRepository,
    private val manageFolders: ManageCalendarFoldersUseCase,
    private val deepLinks: DeepLinkRepository,
) : ViewModel() {

    private val _state = MutableStateFlow<FolderImportState?>(null)
    val state: StateFlow<FolderImportState?> = _state.asStateFlow()

    /** A link opened from outside the app, waiting for the calendar to show it. */
    val pendingLink: Flow<String?> = deepLinks.observePendingFolderLink()

    fun consumePending() = deepLinks.consumeFolderLink()

    /**
     * Opens the preview [session] of [link]. [week] is what the student's calendar shows this week,
     * which the folder's lessons are laid against.
     */
    fun open(session: String, link: String, week: List<CalendarEvent>) {
        if (_state.value?.session == session) return
        when (val decoded = FolderLinkCodec.decode(link)) {
            is FolderLinkResult.Invalid -> _state.value = FolderImportState(session, link, error = decoded.error)
            is FolderLinkResult.Decoded -> {
                val folder = decoded.folder
                _state.value = FolderImportState(session, link, folder = folder, name = folder.name)
                viewModelScope.launch { readDetails(session, folder, week) }
            }
        }
    }

    private suspend fun readDetails(session: String, folder: FolderDefinition, week: List<CalendarEvent>) {
        val offered = viewModelScope.async { runCatching { programmes.programme(folder.academicYear, folder.programmeCode) }.getOrNull() }
        val accountId = observeActiveAccount().first()?.id ?: return
        val monday = LocalDate.now(AppClock.clock).with(TemporalAdjusters.previousOrSame(DayOfWeek.MONDAY))
        val lessons = try {
            calendar.previewLessons(preview(accountId, folder), monday, monday.plusDays(6))
        } catch (e: CancellationException) {
            throw e
        } catch (_: Exception) {
            emptyList()
        }
        val programme = offered.await()
        _state.update { current ->
            if (current?.session != session) current
            else current.copy(programme = programme, lessonSummary = summaries(lessons), fits = fits(folder, lessons, week))
        }
    }

    fun setName(name: String) = _state.update { it?.copy(name = name.take(FolderDefinition.NAME_MAX), addError = null) }

    fun setLabel(label: String) = _state.update { it?.copy(label = label.take(CalendarFolder.LABEL_MAX), addError = null) }

    /** Adds the folder and reports it through [onAdded]. */
    fun add(onAdded: () -> Unit) {
        val state = _state.value?.takeIf { it.canAdd } ?: return
        val folder = state.folder ?: return
        _state.value = state.copy(adding = true, addError = null)
        viewModelScope.launch {
            try {
                val accountId = observeActiveAccount().first()?.id ?: error("No active account")
                manageFolders.create(
                    accountId = accountId,
                    kind = FolderKind.IMPORTED,
                    definition = folder.copy(name = state.name.trim()),
                    programme = state.programme,
                    label = state.label,
                )
                _state.update { it?.copy(adding = false) }
                onAdded()
            } catch (e: CancellationException) {
                throw e
            } catch (e: Throwable) {
                _state.update { it?.copy(adding = false, addError = e) }
            }
        }
    }

    private fun preview(accountId: AccountId, folder: FolderDefinition): CalendarFolder {
        val now = Instant.now(AppClock.clock)
        return CalendarFolder(accountId, PREVIEW_ID, FolderKind.IMPORTED, folder, null, null, null, 0, now, now)
    }

    companion object {
        private const val PREVIEW_ID = "preview"

        /** The days of a course's lessons and where they are: "Lun, Mer · U7". */
        internal fun summaries(lessons: List<CalendarEvent.Lesson>): Map<String, String> =
            lessons.filter { it.activityCode != null }.groupBy { it.activityCode!! }.mapValues { (_, own) ->
                val days = own.map { it.date.dayOfWeek }.distinct().sorted().joinToString(", ") { dayLabel(it) }
                val places = own.mapNotNull { it.location?.building?.takeIf(String::isNotBlank) }.distinct().joinToString(", ")
                listOf(days, places).filter { it.isNotEmpty() }.joinToString(" · ")
            }

        /**
         * How each course sits with the student's [week]: already there when the week has an event
         * of the same course, else overlapping the first event one of its lessons runs into.
         */
        internal fun fits(folder: FolderDefinition, lessons: List<CalendarEvent.Lesson>, week: List<CalendarEvent>): Map<String, CourseFit> {
            val own = week.mapNotNullTo(HashSet()) { it.activityCode }
            val ids = week.mapTo(HashSet()) { it.id }
            return folder.courses.mapNotNull { course ->
                val code = course.activityCode
                if (code in own) return@mapNotNull code to CourseFit.AlreadyThere
                val clash = lessons.filter { it.activityCode == code && it.id !in ids }.firstNotNullOfOrNull { lesson ->
                    week.firstOrNull { other -> other.date == lesson.date && other.start < lesson.end && lesson.start < other.end }
                }
                clash?.let { code to CourseFit.Overlaps(it.title) }
            }.toMap()
        }

        private fun dayLabel(day: DayOfWeek): String = day.getDisplayName(java.time.format.TextStyle.SHORT, java.util.Locale.getDefault())
            .replaceFirstChar { it.uppercase() }
    }
}
