package it.attendance100.mybicocca.ui.screen.calendar

import android.net.Uri
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.State
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.navigation3.runtime.EntryProviderScope
import androidx.navigation3.runtime.NavKey
import it.attendance100.mybicocca.R
import it.attendance100.mybicocca.core.state.valueOrNull
import it.attendance100.mybicocca.core.time.AppClock
import it.attendance100.mybicocca.domain.model.calendar.CalendarCatalog
import it.attendance100.mybicocca.domain.model.calendar.CalendarEvent
import it.attendance100.mybicocca.domain.model.calendar.CalendarEventId
import it.attendance100.mybicocca.domain.model.calendar.CalendarId
import it.attendance100.mybicocca.domain.model.calendar.CatalogCalendar
import it.attendance100.mybicocca.domain.model.calendar.ExportedFile
import it.attendance100.mybicocca.domain.model.calendar.SystemCalendar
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
import it.attendance100.mybicocca.ui.screen.calendar.subscreen.calendarExport.CalendarExportActions
import it.attendance100.mybicocca.ui.screen.calendar.subscreen.calendarExport.CalendarExportPage
import it.attendance100.mybicocca.ui.screen.calendar.subscreen.calendarExport.CalendarExportViewModel
import it.attendance100.mybicocca.ui.screen.calendar.subscreen.calendarExport.ExportNames
import it.attendance100.mybicocca.ui.screen.calendar.subscreen.calendarExport.calendarExportHeader
import it.attendance100.mybicocca.ui.screen.calendar.subscreen.calendarImport.CalendarImportActions
import it.attendance100.mybicocca.ui.screen.calendar.subscreen.calendarImport.CalendarImportPage
import it.attendance100.mybicocca.ui.screen.calendar.subscreen.calendarImport.CalendarImportViewModel
import it.attendance100.mybicocca.ui.screen.calendar.subscreen.calendarImport.calendarImportHeader
import it.attendance100.mybicocca.ui.screen.calendar.subscreen.calendars.CalendarEditorPage
import it.attendance100.mybicocca.ui.screen.calendar.subscreen.calendars.CalendarsPage
import it.attendance100.mybicocca.ui.screen.calendar.subscreen.calendars.CalendarsTestTags
import it.attendance100.mybicocca.ui.screen.calendar.subscreen.calendars.CalendarsViewModel
import it.attendance100.mybicocca.ui.screen.calendar.subscreen.calendars.FolderEditorPage
import it.attendance100.mybicocca.ui.screen.calendar.subscreen.calendars.calendarEditorHeader
import it.attendance100.mybicocca.ui.screen.calendar.subscreen.calendars.calendarsHeader
import it.attendance100.mybicocca.ui.screen.calendar.subscreen.calendars.displayName
import it.attendance100.mybicocca.ui.screen.calendar.subscreen.calendars.folderEditorHeader
import it.attendance100.mybicocca.ui.screen.calendar.subscreen.calendars.nameRes
import it.attendance100.mybicocca.ui.screen.calendar.subscreen.courseSpaces.CourseSpacePickerPage
import it.attendance100.mybicocca.ui.screen.calendar.subscreen.courseSpaces.courseSpacePickerHeader
import it.attendance100.mybicocca.ui.screen.calendar.subscreen.eventDetail.EventDetailPage
import it.attendance100.mybicocca.ui.screen.calendar.subscreen.eventDetail.UserEventActions
import it.attendance100.mybicocca.ui.screen.calendar.subscreen.eventDetail.eventDetailHeader
import it.attendance100.mybicocca.ui.screen.calendar.subscreen.eventEditor.EventEditorActions
import it.attendance100.mybicocca.ui.screen.calendar.subscreen.eventEditor.EventEditorPage
import it.attendance100.mybicocca.ui.screen.calendar.subscreen.eventEditor.EventEditorRequest
import it.attendance100.mybicocca.ui.screen.calendar.subscreen.eventEditor.EventEditorTestTags
import it.attendance100.mybicocca.ui.screen.calendar.subscreen.eventEditor.EventEditorViewModel
import it.attendance100.mybicocca.ui.screen.calendar.subscreen.eventEditor.EventScopePage
import it.attendance100.mybicocca.ui.screen.calendar.subscreen.eventEditor.SavedEvent
import it.attendance100.mybicocca.ui.screen.calendar.subscreen.eventEditor.eventEditorHeader
import it.attendance100.mybicocca.ui.screen.calendar.subscreen.eventEditor.eventScopeHeader
import it.attendance100.mybicocca.ui.screen.calendar.subscreen.manageCourses.ManageCoursesPage
import it.attendance100.mybicocca.ui.screen.calendar.subscreen.manageCourses.ManageCoursesViewModel
import it.attendance100.mybicocca.ui.screen.calendar.theme.LocalCalendarCatalog
import it.attendance100.mybicocca.ui.screen.calendar.theme.ProvideEventPalette
import kotlinx.coroutines.launch
import java.time.LocalDate

/**
 * The calendar's sheets: an event's detail, the e-learning space picker it can open,
 * "Gestisci corsi", backed by [manageCoursesViewModel], Calendari with its editors and
 * confirmations, backed by [calendarsViewModel], the editor of a personal event with the pages
 * that ask what an edit or a delete is for, backed by [eventEditorViewModel], and the import and
 * export of calendar files, backed by [calendarImportViewModel] and [calendarExportViewModel]. The detail and the
 * picker read the shell-scoped [calendarViewModel] the tab renders from. [examBookingTotals] holds
 * the seat totals per exam event; [onExamEventShown] lazily fetches the total of an exam once its
 * detail shows. [onCoursesSaved] fires as "Gestisci corsi" closes on a save, and [onMessage] reports
 * what happened to a personal event or a file: the shell shows them, since the sheet's own surface is gone
 * by then.
 */
fun EntryProviderScope<NavKey>.calendarSheetEntries(
    calendarViewModel: CalendarViewModel,
    manageCoursesViewModel: ManageCoursesViewModel,
    calendarsViewModel: CalendarsViewModel,
    eventEditorViewModel: EventEditorViewModel,
    calendarImportViewModel: CalendarImportViewModel,
    calendarExportViewModel: CalendarExportViewModel,
    examBookingTotals: State<Map<CalendarEventId, Int>>,
    onExamEventShown: (CalendarEvent.Exam) -> Unit,
    onCoursesSaved: () -> Unit,
    onMessage: (String) -> Unit,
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
        val userActions = (event as? CalendarEvent.UserEvent)?.let { user ->
            rememberUserEventActions(user, catalog, eventEditorViewModel, onMessage)
        }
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
                userActions = userActions,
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
    eventSheetEntries(calendarViewModel, eventEditorViewModel, onMessage)
    transferSheetEntries(calendarImportViewModel, calendarExportViewModel, onMessage)
}

/**
 * The actions of [event]'s detail: edit and delete when its calendar takes them, asking first
 * whether a repeating event changes on that day alone or as a series; duplicate; export as .ics.
 */
@Composable
private fun rememberUserEventActions(
    event: CalendarEvent.UserEvent,
    catalog: CalendarCatalog?,
    viewModel: EventEditorViewModel,
    onMessage: (String) -> Unit,
): UserEventActions {
    val navigator = requireAppNavigator()
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val exportFailed = stringResource(R.string.event_export_failed)
    val editable = (catalog?.get(event.calendarId) as? CatalogCalendar.User)?.isEditable == true
    return UserEventActions(
        onEdit = if (!editable) {
            null
        } else {
            {
                navigator.navigate(
                    if (event.recurring) {
                        SheetRoute.EventScope(event.id.value)
                    } else {
                        SheetRoute.EventEditor(rowId = event.rowId, occurrenceDate = event.occurrenceDate.toString())
                    },
                )
            }
        },
        onDuplicate = {
            navigator.navigate(SheetRoute.EventEditor(rowId = event.rowId, occurrenceDate = event.firstDate.toString(), duplicate = true))
        },
        onExport = {
            scope.launch {
                val file = viewModel.export(event)
                if (file == null || !shareCalendarFile(context, file)) onMessage(exportFailed)
            }
        },
        onDelete = if (!editable) null else ({ navigator.navigate(SheetRoute.EventScope(event.id.value, delete = true)) }),
    )
}

/** The event editor, the page asking what an edit or a delete is for, and the one before edits are lost. */
private fun EntryProviderScope<NavKey>.eventSheetEntries(
    calendarViewModel: CalendarViewModel,
    viewModel: EventEditorViewModel,
    onMessage: (String) -> Unit,
) {
    entry<SheetRoute.EventEditor>(
        metadata = sheetHeader<SheetRoute.EventEditor> {
            val navigator = requireAppNavigator()
            val editor by viewModel.editor.collectAsStateWithLifecycle()
            eventEditorHeader(
                state = rememberLastNonNull(editor),
                onBack = if (editor?.dirty == true) ({ navigator.navigate(SheetRoute.EventDiscard) }) else null,
            )
        },
    ) { route ->
        val navigator = requireAppNavigator()
        val self = checkNotNull(LocalDestination.current)
        val editor by viewModel.editor.collectAsStateWithLifecycle()
        val missing by viewModel.missing.collectAsStateWithLifecycle()
        val catalog by viewModel.catalog.collectAsStateWithLifecycle()
        val courses by viewModel.courses.collectAsStateWithLifecycle()
        LaunchedEffect(self.id) { viewModel.open(self.id, route.request(calendarViewModel.selectedDay.value)) }
        PopWhenMissing(loaded = missing == self.id || editor?.session == self.id, missing = missing == self.id)
        val state = editor?.takeIf { it.session == self.id }
        LeaveGuard(
            dirty = state?.dirty == true,
            saving = state?.saving == true,
            onAsk = { navigator.navigate(SheetRoute.EventDiscard) },
        )
        val personalName = stringResource(R.string.event_editor_personal)
        val onSaved = rememberEventSaved(calendarViewModel, onMessage)
        ProvideEventPalette(catalog = catalog) {
            EventEditorPage(
                state = state,
                calendars = catalog?.writable.orEmpty(),
                courses = courses,
                actions = EventEditorActions(
                    onTitleChange = viewModel::setTitle,
                    onCalendarChange = viewModel::setCalendar,
                    onAllDayChange = viewModel::setAllDay,
                    onStartChange = viewModel::setStart,
                    onEndChange = viewModel::setEnd,
                    onRepeatChange = viewModel::setRepeat,
                    onToggleWeekday = viewModel::toggleWeekday,
                    onEndsChange = viewModel::setEnds,
                    onUntilChange = viewModel::setUntil,
                    onCountChange = viewModel::setCount,
                    onCourseChange = viewModel::setCourse,
                    onLocationChange = viewModel::setLocation,
                    onNotesChange = viewModel::setNotes,
                    onSave = { viewModel.save(personalName) { onSaved(self.id, it) } },
                ),
            )
        }
    }
    entry<SheetRoute.EventScope>(
        metadata = sheetHeader<SheetRoute.EventScope> { route ->
            eventScopeHeader(rememberLastNonNull(liveEvent(calendarViewModel, route.eventId) as? CalendarEvent.UserEvent), route.delete)
        },
    ) { route ->
        val navigator = requireAppNavigator()
        val self = checkNotNull(LocalDestination.current)
        val monthEvents by calendarViewModel.allEvents.collectAsStateWithLifecycle()
        val live = liveEvent(calendarViewModel, route.eventId) as? CalendarEvent.UserEvent
        PopWhenMissing(loaded = monthEvents.valueOrNull() != null, missing = live == null, onlyAfterSeen = true)
        val event = rememberLastNonNull(live) ?: return@entry
        val popSelf = rememberPopSelf()
        val deleted = stringResource(R.string.event_deleted)
        val deleteFailed = stringResource(R.string.event_delete_failed)
        EventScopePage(
            event = event,
            delete = route.delete,
            onChoose = { onlyThis ->
                if (route.delete) {
                    viewModel.delete(
                        event = event,
                        onlyThis = onlyThis,
                        onDeleted = {
                            navigator.dismissSheetOf(self.id)
                            onMessage(deleted)
                        },
                        onFailed = { onMessage(deleteFailed) },
                    )
                } else {
                    // The editor takes this page's place over the event.
                    navigator.pop(self.id)
                    navigator.navigate(
                        SheetRoute.EventEditor(
                            rowId = if (onlyThis) event.rowId else event.seriesId,
                            occurrenceDate = event.occurrenceDate.toString(),
                            only = onlyThis,
                        ),
                    )
                }
            },
            onCancel = popSelf,
        )
    }
    entry<SheetRoute.EventDiscard>(
        metadata = sheetHeader<SheetRoute.EventDiscard> {
            val editor by viewModel.editor.collectAsStateWithLifecycle()
            SheetHeaderSpec(
                title = stringResource(R.string.calendars_discard_title),
                subtitle = editor?.initial?.title?.takeIf { it.isNotBlank() } ?: stringResource(R.string.event_editor_new),
            )
        },
    ) {
        val editor by viewModel.editor.collectAsStateWithLifecycle()
        val canSave = editor?.canSave == true
        val navigator = requireAppNavigator()
        val self = checkNotNull(LocalDestination.current)
        // The editor is found while this page shows, so a save started here still closes it.
        val editorId = remember(navigator, self) {
            val stack = navigator.entries
            stack.getOrNull(stack.indexOfFirst { it.id == self.id } - 1)?.takeIf { it.route is SheetRoute.EventEditor }?.id
        }
        val popEditor = rememberPopEditor()
        val popSelf = rememberPopSelf()
        val personalName = stringResource(R.string.event_editor_personal)
        val onSaved = rememberEventSaved(calendarViewModel, onMessage)
        // Only the two buttons leave this page: swiping the sheet away would drop the edits unasked.
        val control = LocalSheetDismissControl.current
        SideEffect { control?.confirmDismiss = { false } }
        SheetConfirmPage(
            body = stringResource(R.string.calendars_discard_body),
            onConfirm = popEditor,
            onKeep = {
                popSelf()
                if (canSave && editorId != null) viewModel.save(personalName) { onSaved(editorId, it) }
            },
            confirmLabel = stringResource(R.string.calendars_discard),
            keepLabel = stringResource(if (canSave) R.string.calendars_save else R.string.calendars_keep_editing),
            modifier = Modifier.testTag(EventEditorTestTags.CONFIRM_DISCARD),
        )
    }
}

/**
 * What follows a saved event: back to its detail when the editor was opened from it and the
 * occurrence kept its id; otherwise the sheet closes on the day the event is now, reopening the
 * detail of an edited one, and the shell reports the save.
 */
@Composable
private fun rememberEventSaved(calendarViewModel: CalendarViewModel, onMessage: (String) -> Unit): (String, SavedEvent) -> Unit {
    val navigator = requireAppNavigator()
    val created = stringResource(R.string.event_created)
    val updated = stringResource(R.string.event_updated)
    val latestMessage by rememberUpdatedState(onMessage)
    return remember(navigator, calendarViewModel, created, updated) {
        { editorId, saved ->
            val stack = navigator.entries
            val below = stack.getOrNull(stack.indexOfFirst { it.id == editorId } - 1)
            val detail = (below?.route as? SheetRoute.CalendarEvent)?.takeIf { it.eventId == saved.occurrenceId.value }
            if (!saved.created && detail != null) {
                // The detail shows the change itself.
                navigator.pop(editorId)
            } else {
                navigator.dismissSheetOf(editorId)
                calendarViewModel.selectDay(saved.date)
                if (!saved.created) calendarViewModel.openEventDetail(saved.occurrenceId)
                latestMessage(if (saved.created) created else updated)
            }
        }
    }
}

/** What the editor route opens on; a new event goes on [selectedDay] unless the route names a day. */
private fun SheetRoute.EventEditor.request(selectedDay: LocalDate): EventEditorRequest {
    fun parse(text: String?) = text?.let { runCatching { LocalDate.parse(it) }.getOrNull() }
    val occurrence = parse(occurrenceDate)
    return when {
        rowId != null && duplicate -> EventEditorRequest.Duplicate(rowId, occurrence ?: selectedDay)
        rowId != null -> EventEditorRequest.Edit(rowId, occurrence, only)
        else -> EventEditorRequest.New(parse(date) ?: selectedDay, startMinute)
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
        val picker = rememberLauncherForActivityResult(ActivityResultContracts.OpenMultipleDocuments()) { uris ->
            if (uris.isNotEmpty()) navigator.navigate(SheetRoute.CalendarImport(uris.map(Uri::toString)))
        }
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
                onImport = { picker.launch(CALENDAR_IMPORT_TYPES) },
                onExport = { navigator.navigate(SheetRoute.CalendarExport()) },
                onBackup = { navigator.navigate(SheetRoute.CalendarExport(backup = true)) },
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

/** The import of calendar files and the export of calendars, each a page of its own. */
private fun EntryProviderScope<NavKey>.transferSheetEntries(
    importViewModel: CalendarImportViewModel,
    exportViewModel: CalendarExportViewModel,
    onMessage: (String) -> Unit,
) {
    entry<SheetRoute.CalendarImport>(
        metadata = sheetHeader<SheetRoute.CalendarImport> {
            val state by importViewModel.state.collectAsStateWithLifecycle()
            calendarImportHeader(rememberLastNonNull(state))
        },
    ) { route ->
        val self = checkNotNull(LocalDestination.current)
        val state by importViewModel.state.collectAsStateWithLifecycle()
        val catalog by importViewModel.catalog.collectAsStateWithLifecycle()
        val context = LocalContext.current
        LaunchedEffect(self.id) { importViewModel.open(self.id, route.uris) }
        val current = state?.takeIf { it.session == self.id }
        LeaveGuard(dirty = false, saving = current?.importing == true, onAsk = {})
        val picker = rememberLauncherForActivityResult(ActivityResultContracts.OpenMultipleDocuments()) { uris ->
            importViewModel.add(uris.map(Uri::toString))
        }
        val close = rememberPopSelf()
        ProvideEventPalette(catalog = catalog) {
            CalendarImportPage(
                state = current,
                catalog = catalog,
                actions = CalendarImportActions(
                    onAddFiles = { picker.launch(CALENDAR_IMPORT_TYPES) },
                    onRemove = importViewModel::remove,
                    onTargetChange = importViewModel::setTarget,
                    onNameChange = importViewModel::setNewName,
                    onColorChange = importViewModel::setColor,
                    onFolderChange = importViewModel::setFolder,
                    onKeepDuplicatesChange = importViewModel::setKeepDuplicates,
                    onModeChange = importViewModel::setMode,
                    onApplySystemChange = importViewModel::setApplySystemSettings,
                    onImport = {
                        importViewModel.commit { imported ->
                            close()
                            onMessage(context.resources.getQuantityString(R.plurals.calendars_import_done, imported, imported))
                        }
                    },
                ),
            )
        }
    }
    entry<SheetRoute.CalendarExport>(
        metadata = sheetHeader<SheetRoute.CalendarExport> {
            val state by exportViewModel.state.collectAsStateWithLifecycle()
            val catalog by exportViewModel.catalog.collectAsStateWithLifecycle()
            calendarExportHeader(rememberLastNonNull(state), catalog)
        },
    ) { route ->
        val self = checkNotNull(LocalDestination.current)
        val state by exportViewModel.state.collectAsStateWithLifecycle()
        val catalog by exportViewModel.catalog.collectAsStateWithLifecycle()
        val context = LocalContext.current
        val scope = rememberCoroutineScope()
        LaunchedEffect(self.id) { exportViewModel.open(self.id, route.calendarIds.map(::CalendarId), route.backup) }
        val current = state?.takeIf { it.session == self.id }
        LeaveGuard(dirty = false, saving = current?.preparing == true, onAsk = {})
        val close = rememberPopSelf()
        val names = ExportNames(
            single = stringResource(R.string.calendars_export_single_name),
            system = SystemCalendar.entries.associateWith { stringResource(it.nameRes()) },
            examStart = stringResource(R.string.calendars_export_exam_start),
        )
        // Several files are saved one after the other, each where the student picks.
        var queue by remember { mutableStateOf(emptyList<ExportedFile>()) }
        var saved by remember { mutableIntStateOf(0) }
        val saver = rememberLauncherForActivityResult(CreateCalendarDocument()) { uri ->
            val file = queue.firstOrNull()
            if (uri == null || file == null) {
                queue = emptyList()
            } else {
                scope.launch {
                    if (saveCalendarFile(context, uri, file)) {
                        saved++
                        queue = queue.drop(1)
                    } else {
                        queue = emptyList()
                        exportViewModel.reportFailure()
                    }
                }
            }
        }
        LaunchedEffect(queue) {
            val next = queue.firstOrNull()
            if (next != null) {
                saver.launch(next)
            } else if (saved > 0) {
                val count = saved
                saved = 0
                close()
                onMessage(context.resources.getQuantityString(R.plurals.calendars_export_saved, count, count))
            }
        }
        ProvideEventPalette(catalog = catalog) {
            CalendarExportPage(
                state = current,
                catalog = catalog,
                today = LocalDate.now(AppClock.clock),
                actions = CalendarExportActions(
                    onFormatChange = exportViewModel::setFormat,
                    onToggle = exportViewModel::toggle,
                    onSingleChange = exportViewModel::setSingle,
                    onRangeChange = exportViewModel::setRange,
                    onSave = { exportViewModel.export(names) { files -> saved = 0; queue = files } },
                    onShare = {
                        exportViewModel.export(names) { files ->
                            scope.launch { if (shareCalendarFiles(context, files)) close() else exportViewModel.reportFailure() }
                        }
                    },
                ),
            )
        }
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
        val editor = parent?.takeIf {
            it.route is SheetRoute.CalendarEditor || it.route is SheetRoute.FolderEditor || it.route is SheetRoute.EventEditor
        }
        (editor ?: self).id
    }
    return remember(navigator, target) { { navigator.pop(target) } }
}
