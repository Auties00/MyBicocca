package it.attendance100.mybicocca.ui.screen.calendar

import androidx.activity.compose.BackHandler
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.State
import androidx.compose.runtime.getValue
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.navigation3.runtime.EntryProviderScope
import androidx.navigation3.runtime.NavKey
import it.attendance100.mybicocca.R
import it.attendance100.mybicocca.core.state.valueOrNull
import it.attendance100.mybicocca.domain.model.calendar.CalendarEvent
import it.attendance100.mybicocca.domain.model.calendar.CalendarEventId
import it.attendance100.mybicocca.domain.model.calendar.CalendarId
import it.attendance100.mybicocca.domain.model.calendar.calendarId
import it.attendance100.mybicocca.domain.model.courseselection.CalendarCourseSpace
import it.attendance100.mybicocca.domain.model.courseselection.CalendarCourseSpaces
import it.attendance100.mybicocca.domain.model.elearning.course.EnrolledCourse
import it.attendance100.mybicocca.ui.component.modal.LocalSheetDismissControl
import it.attendance100.mybicocca.ui.component.modal.SheetConfirmPage
import it.attendance100.mybicocca.ui.component.modal.SheetHeaderSpec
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
import it.attendance100.mybicocca.ui.screen.calendar.subscreen.calendars.CalendarEditorPage
import it.attendance100.mybicocca.ui.screen.calendar.subscreen.calendars.CalendarsPage
import it.attendance100.mybicocca.ui.screen.calendar.subscreen.calendars.CalendarsTestTags
import it.attendance100.mybicocca.ui.screen.calendar.subscreen.calendars.CalendarsViewModel
import it.attendance100.mybicocca.ui.screen.calendar.subscreen.calendars.FolderEditorPage
import it.attendance100.mybicocca.ui.screen.calendar.subscreen.calendars.calendarEditorHeader
import it.attendance100.mybicocca.ui.screen.calendar.subscreen.calendars.calendarsHeader
import it.attendance100.mybicocca.ui.screen.calendar.subscreen.calendars.displayName
import it.attendance100.mybicocca.ui.screen.calendar.subscreen.calendars.folderEditorHeader
import it.attendance100.mybicocca.ui.screen.calendar.subscreen.courseSpaces.CourseSpacePickerPage
import it.attendance100.mybicocca.ui.screen.calendar.subscreen.courseSpaces.courseSpacePickerHeader
import it.attendance100.mybicocca.ui.screen.calendar.subscreen.manageCourses.ManageCoursesPage
import it.attendance100.mybicocca.ui.screen.calendar.subscreen.manageCourses.ManageCoursesViewModel
import it.attendance100.mybicocca.ui.screen.calendar.subscreen.eventDetail.EventDetailPage
import it.attendance100.mybicocca.ui.screen.calendar.subscreen.eventDetail.eventDetailHeader
import it.attendance100.mybicocca.ui.screen.calendar.theme.LocalCalendarCatalog
import it.attendance100.mybicocca.ui.screen.calendar.theme.ProvideEventPalette
import java.time.LocalDate

/**
 * The calendar's sheets: an event's detail, the e-learning space picker it can open,
 * "Gestisci corsi", backed by [manageCoursesViewModel], and Calendari with its editors and
 * confirmations, backed by [calendarsViewModel]. The first two read the shell-scoped
 * [calendarViewModel] the tab renders from. [examBookingTotals] holds the seat
 * totals per exam event; [onExamEventShown] lazily fetches the total of an exam once its detail
 * shows. [onCoursesSaved] fires as "Gestisci corsi" closes on a save: the shell reports it, since
 * the sheet's own surface is gone by then.
 */
fun EntryProviderScope<NavKey>.calendarSheetEntries(
    calendarViewModel: CalendarViewModel,
    manageCoursesViewModel: ManageCoursesViewModel,
    calendarsViewModel: CalendarsViewModel,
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
    calendarsSheetEntries(calendarsViewModel)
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

/** Calendari: the list, the calendar and folder editors, and the pages that ask before deleting or discarding. */
private fun EntryProviderScope<NavKey>.calendarsSheetEntries(viewModel: CalendarsViewModel) {
    entry<SheetRoute.Calendars>(
        metadata = sheetHeader<SheetRoute.Calendars> {
            val catalog by viewModel.catalog.collectAsStateWithLifecycle()
            calendarsHeader(catalog)
        },
    ) {
        val navigator = requireAppNavigator()
        val catalog by viewModel.catalog.collectAsStateWithLifecycle()
        val sections by viewModel.sections.collectAsStateWithLifecycle()
        ProvideEventPalette(catalog = catalog) {
            CalendarsPage(
                sections = sections,
                onSetVisible = viewModel::setVisible,
                onToggleFolder = viewModel::toggleFolder,
                onSetCollapsed = viewModel::setCollapsed,
                onOpenCalendar = { navigator.navigate(SheetRoute.CalendarEditor(calendarId = it.value)) },
                onOpenFolder = { navigator.navigate(SheetRoute.FolderEditor(folderId = it)) },
                onManageCourses = { navigator.navigate(SheetRoute.ManageCourses) },
                onNewCalendar = { navigator.navigate(SheetRoute.CalendarEditor()) },
                onNewFolder = { navigator.navigate(SheetRoute.FolderEditor()) },
            )
        }
    }
    entry<SheetRoute.CalendarEditor>(
        metadata = sheetHeader<SheetRoute.CalendarEditor> { route ->
            val navigator = requireAppNavigator()
            val catalog by viewModel.catalog.collectAsStateWithLifecycle()
            val editor by viewModel.calendarEditor.collectAsStateWithLifecycle()
            val entry = rememberLastNonNull(route.calendarId?.let { catalog?.get(CalendarId(it)) })
            calendarEditorHeader(
                entry = entry,
                isNew = route.calendarId == null,
                onBack = if (editor?.dirty == true) ({ navigator.navigate(SheetRoute.CalendarsDiscard()) }) else null,
            )
        },
    ) { route ->
        val navigator = requireAppNavigator()
        val self = checkNotNull(LocalDestination.current)
        val catalog by viewModel.catalog.collectAsStateWithLifecycle()
        val editor by viewModel.calendarEditor.collectAsStateWithLifecycle()
        val calendarId = route.calendarId?.let(::CalendarId)
        LaunchedEffect(self.id) { viewModel.openCalendarEditor(self.id, calendarId, route.folderId) }
        val entry = calendarId?.let { catalog?.get(it) }
        PopWhenMissing(loaded = catalog != null, missing = calendarId != null && entry == null)
        val state = editor?.takeIf { it.session == self.id }
        LeaveGuard(
            dirty = state?.dirty == true,
            saving = state?.saving == true,
            onAsk = { navigator.navigate(SheetRoute.CalendarsDiscard()) },
        )
        val close = rememberPopSelf()
        ProvideEventPalette(catalog = catalog) {
            CalendarEditorPage(
                state = state,
                entry = rememberLastNonNull(entry),
                folders = catalog?.folders.orEmpty(),
                onNameChange = viewModel::setCalendarName,
                onColorChange = viewModel::setCalendarColor,
                onFolderChange = viewModel::setCalendarFolder,
                onManageCourses = { navigator.navigate(SheetRoute.ManageCourses) },
                onDelete = { route.calendarId?.let { navigator.navigate(SheetRoute.CalendarDelete(it)) } },
                onSave = { viewModel.saveCalendar(onSaved = close) },
            )
        }
    }
    entry<SheetRoute.FolderEditor>(
        metadata = sheetHeader<SheetRoute.FolderEditor> { route ->
            val navigator = requireAppNavigator()
            val catalog by viewModel.catalog.collectAsStateWithLifecycle()
            val editor by viewModel.folderEditor.collectAsStateWithLifecycle()
            val folder = rememberLastNonNull(route.folderId?.let { id -> catalog?.folders?.firstOrNull { it.id == id } })
            folderEditorHeader(
                folder = folder,
                members = route.folderId?.let { catalog?.calendarsIn(it)?.size } ?: 0,
                onBack = if (editor?.dirty == true) ({ navigator.navigate(SheetRoute.CalendarsDiscard(folder = true)) }) else null,
            )
        },
    ) { route ->
        val navigator = requireAppNavigator()
        val self = checkNotNull(LocalDestination.current)
        val catalog by viewModel.catalog.collectAsStateWithLifecycle()
        val editor by viewModel.folderEditor.collectAsStateWithLifecycle()
        LaunchedEffect(self.id) { viewModel.openFolderEditor(self.id, route.folderId) }
        PopWhenMissing(
            loaded = catalog != null,
            missing = route.folderId != null && catalog?.folders?.none { it.id == route.folderId } == true,
        )
        val state = editor?.takeIf { it.session == self.id }
        LeaveGuard(
            dirty = state?.dirty == true,
            saving = state?.saving == true,
            onAsk = { navigator.navigate(SheetRoute.CalendarsDiscard(folder = true)) },
        )
        val close = rememberPopSelf()
        ProvideEventPalette(catalog = catalog) {
            FolderEditorPage(
                state = state,
                catalog = catalog,
                onNameChange = viewModel::setFolderName,
                onToggleMember = viewModel::toggleMember,
                onDelete = { (state?.folderId ?: route.folderId)?.let { navigator.navigate(SheetRoute.FolderDelete(it)) } },
                onSave = { viewModel.saveFolder(onSaved = close) },
            )
        }
    }
    entry<SheetRoute.CalendarDelete>(
        metadata = sheetHeader<SheetRoute.CalendarDelete> { route ->
            val catalog by viewModel.catalog.collectAsStateWithLifecycle()
            SheetHeaderSpec(
                title = stringResource(R.string.calendars_delete_title),
                subtitle = rememberLastNonNull(catalog?.get(CalendarId(route.calendarId))?.displayName()),
            )
        },
    ) { route ->
        val calendarId = CalendarId(route.calendarId)
        val catalog by viewModel.catalog.collectAsStateWithLifecycle()
        PopWhenMissing(loaded = catalog != null, missing = catalog?.get(calendarId) == null)
        val count by produceState<Int?>(null, calendarId) { value = viewModel.eventCount(calendarId) }
        val popEditor = rememberPopEditor()
        SheetConfirmPage(
            body = count?.takeIf { it > 0 }
                ?.let { pluralStringResource(R.plurals.calendars_delete_body, it, it) }
                ?: stringResource(R.string.calendars_delete_body_empty),
            onConfirm = { viewModel.deleteCalendar(calendarId, onDeleted = popEditor) },
            onKeep = rememberPopSelf(),
            confirmLabel = stringResource(R.string.calendars_delete_calendar),
            modifier = Modifier.testTag(CalendarsTestTags.CONFIRM_DELETE),
        )
    }
    entry<SheetRoute.FolderDelete>(
        metadata = sheetHeader<SheetRoute.FolderDelete> { route ->
            val catalog by viewModel.catalog.collectAsStateWithLifecycle()
            SheetHeaderSpec(
                title = stringResource(R.string.calendars_folder_delete_title),
                subtitle = rememberLastNonNull(catalog?.folders?.firstOrNull { it.id == route.folderId }?.name),
            )
        },
    ) { route ->
        val catalog by viewModel.catalog.collectAsStateWithLifecycle()
        PopWhenMissing(loaded = catalog != null, missing = catalog?.folders?.none { it.id == route.folderId } == true)
        val popEditor = rememberPopEditor()
        SheetConfirmPage(
            body = stringResource(R.string.calendars_folder_delete_body),
            onConfirm = { viewModel.deleteFolder(route.folderId, onDeleted = popEditor) },
            onKeep = rememberPopSelf(),
            confirmLabel = stringResource(R.string.calendars_delete_folder),
            modifier = Modifier.testTag(CalendarsTestTags.CONFIRM_DELETE),
        )
    }
    entry<SheetRoute.CalendarsDiscard>(
        metadata = sheetHeader<SheetRoute.CalendarsDiscard> { route ->
            val catalog by viewModel.catalog.collectAsStateWithLifecycle()
            val calendarEditor by viewModel.calendarEditor.collectAsStateWithLifecycle()
            val folderEditor by viewModel.folderEditor.collectAsStateWithLifecycle()
            SheetHeaderSpec(
                title = stringResource(R.string.calendars_discard_title),
                subtitle = if (route.folder) {
                    folderEditor?.initial?.name?.takeIf { it.isNotBlank() } ?: stringResource(R.string.calendars_new_folder)
                } else {
                    calendarEditor?.calendarId?.let { catalog?.get(it)?.displayName() } ?: stringResource(R.string.calendars_new_calendar)
                },
            )
        },
    ) { route ->
        val calendarEditor by viewModel.calendarEditor.collectAsStateWithLifecycle()
        val folderEditor by viewModel.folderEditor.collectAsStateWithLifecycle()
        val canSave = if (route.folder) folderEditor?.canSave == true else calendarEditor?.canSave == true
        val popEditor = rememberPopEditor()
        val popSelf = rememberPopSelf()
        // Only the two buttons leave this page: swiping the sheet away would drop the edits unasked.
        val control = LocalSheetDismissControl.current
        SideEffect { control?.confirmDismiss = { false } }
        SheetConfirmPage(
            body = stringResource(R.string.calendars_discard_body),
            onConfirm = popEditor,
            onKeep = {
                popSelf()
                // A save that goes through closes the editor too; a failed one is reported there.
                if (canSave) {
                    if (route.folder) viewModel.saveFolder(onSaved = popEditor) else viewModel.saveCalendar(onSaved = popEditor)
                }
            },
            confirmLabel = stringResource(R.string.calendars_discard),
            keepLabel = stringResource(if (canSave) R.string.calendars_save else R.string.calendars_keep_editing),
            modifier = Modifier.testTag(CalendarsTestTags.CONFIRM_DISCARD),
        )
    }
}

/**
 * Asks before an editor with unsaved edits is left, by back or by closing the sheet, through
 * [onAsk]; keeps the sheet in place while a save runs.
 */
@Composable
private fun LeaveGuard(dirty: Boolean, saving: Boolean, onAsk: () -> Unit) {
    val control = LocalSheetDismissControl.current
    val latestDirty by rememberUpdatedState(dirty)
    val latestSaving by rememberUpdatedState(saving)
    val latestAsk by rememberUpdatedState(onAsk)
    val confirmDismiss = remember {
        {
            when {
                latestSaving -> false
                latestDirty -> { latestAsk(); false }
                else -> true
            }
        }
    }
    SideEffect {
        control?.gesturesEnabled = !saving
        control?.confirmDismiss = confirmDismiss
    }
    BackHandler(enabled = dirty || saving) { if (!saving) onAsk() }
}

/**
 * Leaves a confirmation page together with the editor it was opened over, back to the list; just
 * the page when it does not sit on an editor. The editor is found while the page shows, so this
 * still closes it once the page itself has gone (a save started from the page ends after it).
 */
@Composable
private fun rememberPopEditor(): () -> Unit {
    val navigator = requireAppNavigator()
    val self = checkNotNull(LocalDestination.current)
    val target = remember(navigator, self) {
        val stack = navigator.entries
        val parent = stack.getOrNull(stack.indexOfFirst { it.id == self.id } - 1)
        val editor = parent?.takeIf { it.route is SheetRoute.CalendarEditor || it.route is SheetRoute.FolderEditor }
        (editor ?: self).id
    }
    return remember(navigator, target) { { navigator.pop(target) } }
}
