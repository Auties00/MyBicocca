package it.attendance100.mybicocca.ui.screen.calendar.subscreen.calendarImport

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import dagger.hilt.android.lifecycle.HiltViewModel
import it.attendance100.mybicocca.core.time.AppClock
import it.attendance100.mybicocca.domain.model.account.AccountId
import it.attendance100.mybicocca.domain.model.calendar.CalendarEvent
import it.attendance100.mybicocca.domain.model.calendar.CalendarLinkError
import it.attendance100.mybicocca.domain.model.calendar.CalendarLinkResult
import it.attendance100.mybicocca.domain.model.calendar.ExternalCalendar
import it.attendance100.mybicocca.domain.model.calendar.ExternalCalendarDefinition
import it.attendance100.mybicocca.domain.model.calendar.ExternalCalendarKind
import it.attendance100.mybicocca.domain.model.calendar.ExternalCalendarLinkCodec
import it.attendance100.mybicocca.domain.repository.CalendarRepository
import it.attendance100.mybicocca.domain.repository.DeepLinkRepository
import it.attendance100.mybicocca.domain.repository.OfferedProgramme
import it.attendance100.mybicocca.domain.repository.ProgrammeOfferRepository
import it.attendance100.mybicocca.domain.usecase.account.ObserveActiveAccountUseCase
import it.attendance100.mybicocca.domain.usecase.calendar.ManageExternalCalendarsUseCase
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

/** How a course of a shared calendar being imported sits with the student's week. */
sealed interface CourseFit {
    /** The student's calendar already has the course this week. */
    data object AlreadyThere : CourseFit

    /** One of its lessons this week overlaps [title], already in the calendar. */
    data class Overlaps(val title: String) : CourseFit
}

/**
 * The open preview of a shared calendar link.
 *
 * @property error Why the link opens no calendar; null when it does.
 * @property programme What the public offer says of the calendar's programme, once read.
 * @property lessonSummary Per course, when this week's lessons fall: "Lun, Mer · U7".
 * @property fits Per course, how it sits with the student's week; computed once lessons are read.
 */
data class CalendarImportState(
    val session: String,
    val link: String,
    val calendar: ExternalCalendarDefinition? = null,
    val error: CalendarLinkError? = null,
    val name: String = "",
    val label: String = "",
    val programme: OfferedProgramme? = null,
    val lessonSummary: Map<String, String> = emptyMap(),
    val fits: Map<String, CourseFit> = emptyMap(),
    val adding: Boolean = false,
    val addError: Throwable? = null,
) {
    val canAdd: Boolean get() = calendar != null && name.isNotBlank() && !adding
}

/**
 * Backs the preview of a shared calendar opened from a link or a QR code: the calendar decodes on
 * the device, then the public offer names its programme and this week's lessons of its courses are
 * read and laid against the student's own week. Adding it makes an imported calendar, whose name
 * and label can change later.
 */
@HiltViewModel
class CalendarImportViewModel @Inject constructor(
    private val observeActiveAccount: ObserveActiveAccountUseCase,
    private val programmes: ProgrammeOfferRepository,
    private val calendar: CalendarRepository,
    private val manageCalendars: ManageExternalCalendarsUseCase,
    private val deepLinks: DeepLinkRepository,
) : ViewModel() {

    private val _state = MutableStateFlow<CalendarImportState?>(null)
    val state: StateFlow<CalendarImportState?> = _state.asStateFlow()

    private val _pendingQrScanRequest = MutableStateFlow(false)

    /**
     * One-shot signal armed by guided search ([requestOpenQrScannerFromSearch]) and consumed once
     * [SheetRoute.CalendarImportLink] opens so the QR scanner launches immediately.
     */
    val pendingQrScanRequest: StateFlow<Boolean> = _pendingQrScanRequest.asStateFlow()

    /** A link opened from outside the app, waiting for the calendar to show it. */
    val pendingLink: Flow<String?> = deepLinks.observePendingCalendarLink()

    fun consumePending() = deepLinks.consumeCalendarLink()

    /** Requests that the import-link sheet launch its QR scanner automatically when displayed. */
    fun requestOpenQrScannerFromSearch() {
        _pendingQrScanRequest.value = true
    }

    /** Clears the pending QR scanner launch request once handled by the sheet. */
    fun consumeQrScannerRequest() {
        _pendingQrScanRequest.value = false
    }

    /**
     * Opens the preview [session] of [link]. [week] is what the student's calendar shows this week,
     * which the imported calendar's lessons are laid against.
     */
    fun open(session: String, link: String, week: List<CalendarEvent>) {
        if (_state.value?.session == session) return
        when (val decoded = ExternalCalendarLinkCodec.decode(link)) {
            is CalendarLinkResult.Invalid -> _state.value = CalendarImportState(session, link, error = decoded.error)
            is CalendarLinkResult.Decoded -> {
                val definition = decoded.calendar
                _state.value = CalendarImportState(session, link, calendar = definition, name = definition.name)
                viewModelScope.launch { readDetails(session, definition, week) }
            }
        }
    }

    private suspend fun readDetails(session: String, definition: ExternalCalendarDefinition, week: List<CalendarEvent>) {
        val offered = viewModelScope.async { runCatching { programmes.programme(definition.academicYear, definition.programmeCode) }.getOrNull() }
        val accountId = observeActiveAccount().first()?.id ?: return
        val monday = LocalDate.now(AppClock.clock).with(TemporalAdjusters.previousOrSame(DayOfWeek.MONDAY))
        val lessons = try {
            calendar.previewLessons(preview(accountId, definition), monday, monday.plusDays(6))
        } catch (e: CancellationException) {
            throw e
        } catch (_: Exception) {
            emptyList()
        }
        val programme = offered.await()
        _state.update { current ->
            if (current?.session != session) current
            else current.copy(programme = programme, lessonSummary = summaries(lessons), fits = fits(definition, lessons, week))
        }
    }

    fun setName(name: String) = _state.update { it?.copy(name = name.take(ExternalCalendarDefinition.NAME_MAX), addError = null) }

    fun setLabel(label: String) = _state.update { it?.copy(label = label.take(ExternalCalendar.LABEL_MAX), addError = null) }

    /** Adds the calendar and reports it through [onAdded]. */
    fun add(onAdded: () -> Unit) {
        val state = _state.value?.takeIf { it.canAdd } ?: return
        val definition = state.calendar ?: return
        _state.value = state.copy(adding = true, addError = null)
        viewModelScope.launch {
            try {
                val accountId = observeActiveAccount().first()?.id ?: error("No active account")
                manageCalendars.create(
                    accountId = accountId,
                    kind = ExternalCalendarKind.IMPORTED,
                    definition = definition.copy(name = state.name.trim()),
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

    private fun preview(accountId: AccountId, definition: ExternalCalendarDefinition): ExternalCalendar {
        val now = Instant.now(AppClock.clock)
        return ExternalCalendar(accountId, PREVIEW_ID, ExternalCalendarKind.IMPORTED, definition, null, null, null, 0, now, now)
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
        internal fun fits(definition: ExternalCalendarDefinition, lessons: List<CalendarEvent.Lesson>, week: List<CalendarEvent>): Map<String, CourseFit> {
            val own = week.mapNotNullTo(HashSet()) { it.activityCode }
            val ids = week.mapTo(HashSet()) { it.id }
            return definition.courses.mapNotNull { course ->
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
