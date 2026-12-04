package it.attendance100.mybicocca.ui.screen.calendar

import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.State
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.navigation3.runtime.EntryProviderScope
import androidx.navigation3.runtime.NavKey
import it.attendance100.mybicocca.core.state.valueOrNull
import it.attendance100.mybicocca.domain.model.calendar.CalendarEvent
import it.attendance100.mybicocca.domain.model.calendar.CalendarEventId
import it.attendance100.mybicocca.domain.model.calendar.calendarId
import it.attendance100.mybicocca.domain.model.courseselection.CalendarCourseSpace
import it.attendance100.mybicocca.domain.model.courseselection.CalendarCourseSpaces
import it.attendance100.mybicocca.domain.model.elearning.course.EnrolledCourse
import it.attendance100.mybicocca.ui.component.modal.rememberLastNonNull
import it.attendance100.mybicocca.ui.navigation.AppNavigator
import it.attendance100.mybicocca.ui.navigation.LocalDestination
import it.attendance100.mybicocca.ui.navigation.PopWhenMissing
import it.attendance100.mybicocca.ui.navigation.rememberPopSelf
import it.attendance100.mybicocca.ui.navigation.requireAppNavigator
import it.attendance100.mybicocca.ui.navigation.route.AppRoute
import it.attendance100.mybicocca.ui.navigation.route.SheetRoute
import it.attendance100.mybicocca.ui.navigation.sheetHeader
import it.attendance100.mybicocca.ui.navigation.sheetHeaderInPage
import it.attendance100.mybicocca.ui.screen.calendar.subscreen.courseSpaces.CourseSpacePickerPage
import it.attendance100.mybicocca.ui.screen.calendar.subscreen.courseSpaces.courseSpacePickerHeader
import it.attendance100.mybicocca.ui.screen.calendar.subscreen.manageCourses.ManageCoursesPage
import it.attendance100.mybicocca.ui.screen.calendar.subscreen.manageCourses.ManageCoursesViewModel
import it.attendance100.mybicocca.ui.screen.calendar.subscreen.eventDetail.EventDetailPage
import it.attendance100.mybicocca.ui.screen.calendar.subscreen.eventDetail.eventDetailHeader
import it.attendance100.mybicocca.ui.screen.calendar.theme.LocalCalendarCatalog
import java.time.LocalDate

/**
 * The calendar's sheets: an event's detail, the e-learning space picker it can open, and
 * "Gestisci corsi", backed by [manageCoursesViewModel]. The first two read the shell-scoped
 * [calendarViewModel] the tab renders from. [examBookingTotals] holds the seat
 * totals per exam event; [onExamEventShown] lazily fetches the total of an exam once its detail
 * shows. [onCoursesSaved] fires as "Gestisci corsi" closes on a save: the shell reports it, since
 * the sheet's own surface is gone by then.
 */
fun EntryProviderScope<NavKey>.calendarSheetEntries(
    calendarViewModel: CalendarViewModel,
    manageCoursesViewModel: ManageCoursesViewModel,
    examBookingTotals: State<Map<CalendarEventId, Int>>,
    onExamEventShown: (CalendarEvent.Exam) -> Unit,
    onCoursesSaved: () -> Unit,
) {
    entry<SheetRoute.CalendarEvent>(
        metadata = sheetHeader<SheetRoute.CalendarEvent> { route ->
            eventDetailHeader(rememberLastNonNull(liveEvent(calendarViewModel, route.eventId)))
        },
    ) { route ->
        val navigator = requireAppNavigator()
        val monthEvents by calendarViewModel.allEvents.collectAsStateWithLifecycle()
        val courseSpaces by calendarViewModel.courseSpaces.collectAsStateWithLifecycle()
        val catalog by calendarViewModel.catalog.collectAsStateWithLifecycle()
        val liveEvent = liveEvent(calendarViewModel, route.eventId)
        PopWhenMissing(loaded = monthEvents.valueOrNull() != null, missing = liveEvent == null, onlyAfterSeen = true)
        // Keep showing the event while it closes (or while a sheet stacked above removed it, e.g.
        // a cancelled booking) instead of blanking the page.
        val event = rememberLastNonNull(liveEvent) ?: return@entry
        LaunchedEffect(event.id) { (event as? CalendarEvent.Exam)?.let(onExamEventShown) }
        val closeEvent = rememberPopSelf()
        CompositionLocalProvider(LocalCalendarCatalog provides catalog) {
            EventDetailPage(
                event = event,
                examTotalBookings = (event as? CalendarEvent.Exam)?.let { examBookingTotals.value[it.id] },
                elearningCourses = courseSpaces.coursesFor(event),
                onOpenCourse = { course ->
                    closeEvent()
                    navigator.navigate(AppRoute.CourseDetail(course.value))
                },
                onOpenAssignment = { assignmentId, courseId ->
                    closeEvent()
                    navigator.navigate(SheetRoute.AssignmentDetail(assignmentId, courseId))
                },
                onOpenReservation = navigator::openReservation,
                onShowCalendar = { calendarViewModel.showCalendar(it.calendarId) },
            )
        }
    }
    entry<SheetRoute.CourseSpacePicker>(
        metadata = sheetHeader<SheetRoute.CourseSpacePicker> { route ->
            val courseSpaces by calendarViewModel.courseSpaces.collectAsStateWithLifecycle()
            courseSpacePickerHeader(count = courseSpaces.spacesFor(route).size)
        },
    ) { route ->
        val navigator = requireAppNavigator()
        val self = checkNotNull(LocalDestination.current)
        val courseSpaces by calendarViewModel.courseSpaces.collectAsStateWithLifecycle()
        CourseSpacePickerPage(
            spaces = courseSpaces.spacesFor(route),
            onPick = { courseId ->
                // Leave the whole sheet the picker belongs to (the event sheet when it was opened
                // from there).
                navigator.dismissSheetOf(self.id)
                navigator.navigate(AppRoute.CourseDetail(courseId.value))
            },
        )
    }
    entry<SheetRoute.ManageCourses>(metadata = sheetHeaderInPage()) {
        val state by manageCoursesViewModel.uiState.collectAsStateWithLifecycle()
        val close = rememberPopSelf()
        LaunchedEffect(Unit) { manageCoursesViewModel.open() }
        ManageCoursesPage(
            state = state,
            onToggleCourse = manageCoursesViewModel::toggleCourse,
            onSplitChange = manageCoursesViewModel::setSplit,
            onRetry = manageCoursesViewModel::retry,
            onSearchCourses = manageCoursesViewModel::searchCourses,
            onAddCourse = manageCoursesViewModel::addCourse,
            onSplitsNeeded = manageCoursesViewModel::loadSplits,
            onSave = {
                manageCoursesViewModel.save(onSaved = {
                    close()
                    onCoursesSaved()
                })
            },
            onDiscard = close,
        )
    }
}

/** The e-learning courses [event] can open, best first; empty for an event with no course. */
internal fun CalendarCourseSpaces.coursesFor(event: CalendarEvent): List<EnrolledCourse> =
    event.activityCode?.let { spacesFor(it, event.date) }.orEmpty().map { it.course }

/** The spaces a picker route asks for; empty when its date does not parse. */
private fun CalendarCourseSpaces.spacesFor(route: SheetRoute.CourseSpacePicker): List<CalendarCourseSpace> =
    runCatching { LocalDate.parse(route.date) }.getOrNull()?.let { spacesFor(route.activityCode, it) }.orEmpty()

/**
 * "Vai alla prenotazione" on a calendar event: the sheet managing the booking (appelli,
 * appuntamenti, biblioteca) opens STACKED over whatever is showing, so dismissing it lands back
 * on the event.
 */
fun AppNavigator.openReservation(event: CalendarEvent) {
    when (event) {
        is CalendarEvent.Exam -> navigate(SheetRoute.Appelli)
        is CalendarEvent.Appointment -> navigate(SheetRoute.Appointments)
        is CalendarEvent.LibraryReservation -> navigate(SheetRoute.Library)
        else -> Unit
    }
}

/**
 * The event [eventId] from the month list, or from the selected day's list, hidden calendars
 * included: an event found through search opens even when its calendar is hidden.
 */
@Composable
private fun liveEvent(calendarViewModel: CalendarViewModel, eventId: String): CalendarEvent? {
    val monthEvents by calendarViewModel.allEvents.collectAsStateWithLifecycle()
    val dayEvents by calendarViewModel.allDayEvents.collectAsStateWithLifecycle()
    return remember(monthEvents, dayEvents, eventId) { calendarViewModel.liveEvent(CalendarEventId(eventId)) }
}
