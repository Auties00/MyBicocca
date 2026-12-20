package it.attendance100.mybicocca.ui.screen.calendar

import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.State
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.navigation3.runtime.EntryProviderScope
import androidx.navigation3.runtime.NavKey
import it.attendance100.mybicocca.core.resources.R
import it.attendance100.mybicocca.core.state.valueOrNull
import it.attendance100.mybicocca.core.time.AppClock
import it.attendance100.mybicocca.domain.model.calendar.AccountCalendarGroup
import it.attendance100.mybicocca.domain.model.calendar.CalendarEvent
import it.attendance100.mybicocca.domain.model.calendar.CalendarEventId
import it.attendance100.mybicocca.domain.model.calendar.CalendarId
import it.attendance100.mybicocca.domain.model.calendar.CalendarScope
import it.attendance100.mybicocca.domain.model.calendar.CareerCalendarGroup
import it.attendance100.mybicocca.domain.model.calendar.EventSource
import it.attendance100.mybicocca.domain.model.calendar.ExportedFile
import it.attendance100.mybicocca.domain.model.calendar.ExternalCalendarKind
import it.attendance100.mybicocca.domain.model.calendar.ExternalCalendarLinkCodec
import it.attendance100.mybicocca.domain.model.calendar.ExternalCalendarNode
import it.attendance100.mybicocca.domain.model.calendar.SystemCalendar
import it.attendance100.mybicocca.domain.model.career.CareerId
import it.attendance100.mybicocca.domain.model.courseselection.CalendarCourseSpace
import it.attendance100.mybicocca.domain.model.elearning.course.EnrolledCourse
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
import it.attendance100.mybicocca.ui.component.modal.SheetHeight
import it.attendance100.mybicocca.ui.navigation.sheetHeight
import it.attendance100.mybicocca.ui.screen.calendar.ext.weekStartFor
import it.attendance100.mybicocca.ui.screen.calendar.subscreen.calendarExport.CalendarExportActions
import it.attendance100.mybicocca.ui.screen.calendar.subscreen.calendarExport.CalendarExportPage
import it.attendance100.mybicocca.ui.screen.calendar.subscreen.calendarExport.CalendarExportViewModel
import it.attendance100.mybicocca.ui.screen.calendar.subscreen.calendarExport.CreateCalendarDocument
import it.attendance100.mybicocca.ui.screen.calendar.subscreen.calendarExport.ExportNames
import it.attendance100.mybicocca.ui.screen.calendar.subscreen.calendarExport.calendarExportHeader
import it.attendance100.mybicocca.ui.screen.calendar.subscreen.calendarExport.saveCalendarFile
import it.attendance100.mybicocca.ui.screen.calendar.subscreen.calendarImport.CalendarImportPage
import it.attendance100.mybicocca.ui.screen.calendar.subscreen.calendarImport.CalendarImportViewModel
import it.attendance100.mybicocca.ui.screen.calendar.subscreen.calendarImport.calendarImportHeader
import it.attendance100.mybicocca.ui.screen.calendar.subscreen.calendarShare.CalendarSharePage
import it.attendance100.mybicocca.ui.screen.calendar.subscreen.calendarShare.CalendarShareViewModel
import it.attendance100.mybicocca.ui.screen.calendar.subscreen.calendarShare.calendarShareHeader
import it.attendance100.mybicocca.ui.screen.calendar.subscreen.calendars.CalendarsActions
import it.attendance100.mybicocca.ui.screen.calendar.subscreen.calendars.CalendarsAddPage
import it.attendance100.mybicocca.ui.screen.calendar.subscreen.calendars.CalendarsPage
import it.attendance100.mybicocca.ui.screen.calendar.subscreen.calendars.CalendarsTestTags
import it.attendance100.mybicocca.ui.screen.calendar.subscreen.calendars.CalendarsViewModel
import it.attendance100.mybicocca.ui.screen.calendar.subscreen.calendars.ExternalCalendarRenamePage
import it.attendance100.mybicocca.ui.screen.calendar.subscreen.calendars.LayerEditorPage
import it.attendance100.mybicocca.ui.screen.calendar.subscreen.calendars.calendarsAddHeader
import it.attendance100.mybicocca.ui.screen.calendar.subscreen.calendars.calendarsHeader
import it.attendance100.mybicocca.ui.screen.calendar.subscreen.calendars.layerEditorHeader
import it.attendance100.mybicocca.ui.screen.calendar.subscreen.calendars.nameRes
import it.attendance100.mybicocca.ui.screen.calendar.subscreen.courseSpaces.CourseSpacePickerPage
import it.attendance100.mybicocca.ui.screen.calendar.subscreen.courseSpaces.courseSpacePickerHeader
import it.attendance100.mybicocca.ui.screen.calendar.subscreen.eventDetail.EventDetailPage
import it.attendance100.mybicocca.ui.screen.calendar.subscreen.eventDetail.eventDetailHeader
import it.attendance100.mybicocca.ui.screen.calendar.subscreen.followProgramme.FollowProgrammeActions
import it.attendance100.mybicocca.ui.screen.calendar.subscreen.followProgramme.FollowProgrammePage
import it.attendance100.mybicocca.ui.screen.calendar.subscreen.followProgramme.FollowProgrammeViewModel
import it.attendance100.mybicocca.ui.screen.calendar.subscreen.followProgramme.followProgrammeHeader
import it.attendance100.mybicocca.ui.screen.calendar.subscreen.manageCourses.ManageCoursesPage
import it.attendance100.mybicocca.ui.screen.calendar.subscreen.manageCourses.ManageCoursesViewModel
import it.attendance100.mybicocca.ui.screen.calendar.theme.ProvideEventPalette
import it.attendance100.mybicocca.ui.screen.calendar.subscreen.calendarImport.CalendarQrScannerScreen
import kotlinx.coroutines.launch
import java.time.LocalDate
import androidx.activity.compose.BackHandler
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.SideEffect
import it.attendance100.mybicocca.domain.model.calendar.CalendarGroupVisibility
import it.attendance100.mybicocca.ui.component.modal.LocalSheetDismissControl
import it.attendance100.mybicocca.ui.screen.calendar.subscreen.calendars.CalendarDetailActions
import it.attendance100.mybicocca.ui.screen.calendar.subscreen.calendars.CalendarDetailPage
import it.attendance100.mybicocca.ui.screen.calendar.subscreen.calendars.CalendarUnit
import it.attendance100.mybicocca.ui.screen.calendar.subscreen.calendars.calendarDetailHeader
import it.attendance100.mybicocca.ui.screen.calendar.subscreen.calendars.exportIds
import it.attendance100.mybicocca.ui.screen.calendar.subscreen.calendars.unit
import androidx.activity.result.contract.ActivityResultContracts
import it.attendance100.mybicocca.ui.screen.calendar.subscreen.calendarExport.calendarShareIntent
import it.attendance100.mybicocca.ui.screen.calendar.subscreen.calendarImport.CalendarImportLinkPage
import it.attendance100.mybicocca.ui.screen.calendar.subscreen.calendarImport.calendarImportLinkHeader

/** The view models behind the calendar's sheets, one per sheet family. */
class CalendarSheetModels(
    val calendar: CalendarViewModel,
    val manageCourses: ManageCoursesViewModel,
    val calendars: CalendarsViewModel,
    val export: CalendarExportViewModel,
    val share: CalendarShareViewModel,
    val import: CalendarImportViewModel,
    val followProgramme: FollowProgrammeViewModel,
)

/**
 * The calendar's sheets: an event's detail, the e-learning space picker it can open, "Gestisci
 * corsi", Calendari with its pages (a source's colour, an external calendar's name, share, import
 * preview, "Segui un corso di studi", export). The detail and the picker read the shell-scoped
 * calendar view model the tab renders from. [examBookingTotals] holds the seat totals per exam
 * event; [onExamEventShown] lazily fetches the total of an exam once its detail shows.
 * [onCoursesSaved] fires as "Gestisci corsi" closes on a save, and [onMessage] reports what
 * happened: the shell shows it, since the sheet's own surface is gone by then.
 */
fun EntryProviderScope<NavKey>.calendarSheetEntries(
    models: CalendarSheetModels,
    examBookingTotals: State<Map<CalendarEventId, Int>>,
    onExamEventShown: (CalendarEvent.Exam) -> Unit,
    onCoursesSaved: () -> Unit,
    onMessage: (String) -> Unit,
) {
    val calendarViewModel = models.calendar
    entry<SheetRoute.CalendarEvent>(
        metadata = sheetHeader<SheetRoute.CalendarEvent> { route ->
            eventDetailHeader(rememberLastNonNull(liveEvent(calendarViewModel, route.eventId)))
        } + sheetHeight(SheetHeight.WrapContent),
    ) { route ->
        val navigator = requireAppNavigator()
        val monthEvents by calendarViewModel.allEvents.collectAsStateWithLifecycle()
        val courseSpaces by calendarViewModel.courseSpaces.collectAsStateWithLifecycle()
        val tree by calendarViewModel.tree.collectAsStateWithLifecycle()
        val liveEvent = liveEvent(calendarViewModel, route.eventId)
        PopWhenMissing(loaded = monthEvents.valueOrNull() != null, missing = liveEvent == null, onlyAfterSeen = true)
        // Keep showing the event while it closes (or while a sheet stacked above removed it, e.g.
        // a cancelled booking) instead of blanking the page.
        val event = rememberLastNonNull(liveEvent) ?: return@entry
        LaunchedEffect(event.id) { (event as? CalendarEvent.Exam)?.let(onExamEventShown) }
        val closeEvent = rememberPopSelf()
        ProvideEventPalette(tree = tree) {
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
                onShowCalendar = { calendarViewModel.showCalendar(it.calendarIdOf()) },
            )
        }
    }
    entry<SheetRoute.CourseSpacePicker>(
        metadata = sheetHeader<SheetRoute.CourseSpacePicker> { route ->
            val courseSpaces by calendarViewModel.courseSpaces.collectAsStateWithLifecycle()
            courseSpacePickerHeader(count = courseSpaces.spacesFor(route).size)
        } + sheetHeight(SheetHeight.WrapContent),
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
    entry<SheetRoute.ManageCourses>(metadata = sheetHeaderInPage() + sheetHeight(SheetHeight.FullScreen)) { route ->
        val viewModel = models.manageCourses
        val state by viewModel.uiState.collectAsStateWithLifecycle()
        val close = rememberPopSelf()
        LaunchedEffect(route.careerId) { viewModel.open(route.careerId?.let(::CareerId)) }
        ManageCoursesPage(
            state = state,
            onToggleCourse = viewModel::toggleCourse,
            onSplitChange = viewModel::setSplit,
            onRetry = viewModel::retry,
            onSearchCourses = viewModel::searchCourses,
            onAddCourse = viewModel::addCourse,
            onSplitsNeeded = viewModel::loadSplits,
            onSave = {
                viewModel.save(onSaved = {
                    close()
                    onCoursesSaved()
                })
            },
            onDiscard = close,
        )
    }
    calendarsSheetEntries(models, onMessage)
    externalCalendarSheetEntries(models, onMessage)
    exportSheetEntry(models.export, onMessage)
}

/** The e-learning courses [event] can open, best first; empty for an event with no course. */
internal fun CalendarCourseSpacesByCareer.coursesFor(event: CalendarEvent): List<EnrolledCourse> =
    event.activityCode?.let { spacesFor(event.scope, it, event.date) }.orEmpty().map { it.course }

/** The spaces a picker route asks for; empty when its date does not parse. */
private fun CalendarCourseSpacesByCareer.spacesFor(route: SheetRoute.CourseSpacePicker): List<CalendarCourseSpace> =
    runCatching { LocalDate.parse(route.date) }.getOrNull()?.let { spacesFor(null, route.activityCode, it) }.orEmpty()

private fun CalendarEvent.calendarIdOf(): CalendarId = CalendarId.of(scope, source)

/**
 * "Vai alla prenotazione" on a calendar event: the sheet managing the booking (appelli,
 * appuntamenti, biblioteca, mensa) opens STACKED over whatever is showing, so dismissing it lands back
 * on the event.
 */
fun AppNavigator.openReservation(event: CalendarEvent) {
    when (event) {
        is CalendarEvent.Exam -> navigate(SheetRoute.Appelli)
        is CalendarEvent.Appointment -> navigate(SheetRoute.Appointments)
        is CalendarEvent.LibraryReservation -> navigate(SheetRoute.Library)
        is CalendarEvent.MensaOrder -> navigate(SheetRoute.Mensa)
        else -> Unit
    }
}

/**
 * The event [eventId] from the month list, or from the selected day's list, hidden sources
 * included: an event found through search opens even when its source is hidden.
 */
@Composable
private fun liveEvent(calendarViewModel: CalendarViewModel, eventId: String): CalendarEvent? {
    val monthEvents by calendarViewModel.allEvents.collectAsStateWithLifecycle()
    val dayEvents by calendarViewModel.allDayEvents.collectAsStateWithLifecycle()
    return remember(monthEvents, dayEvents, eventId) { calendarViewModel.liveEvent(CalendarEventId(eventId)) }
}

/** Calendari: the account/shared calendar pager, the "+" add chooser, a source's colour, rename and removal. */
private fun EntryProviderScope<NavKey>.calendarsSheetEntries(models: CalendarSheetModels, onMessage: (String) -> Unit) {
    val viewModel = models.calendars
    entry<SheetRoute.Calendars>(
        metadata = sheetHeader<SheetRoute.Calendars> {
            val navigator = requireAppNavigator()
            val tree by viewModel.tree.collectAsStateWithLifecycle()
            calendarsHeader(
                tree = tree,
                onAdd = { navigator.navigate(SheetRoute.CalendarsAdd) },
                onExport = { navigator.navigate(SheetRoute.CalendarExport()) },
                onImport = { navigator.navigate(SheetRoute.CalendarImportLink) },
            )
        } + sheetHeight(SheetHeight.WrapContent),
    ) {
        val navigator = requireAppNavigator()
        val tree by viewModel.tree.collectAsStateWithLifecycle()
        val lessonCounts by viewModel.lessonCounts.collectAsStateWithLifecycle()
        ProvideEventPalette(tree = tree) {
            CalendarsPage(
                tree = tree,
                lessonCounts = lessonCounts,
                onAdd = { navigator.navigate(SheetRoute.CalendarsAdd) },
                actions = CalendarsActions(
                    onOpen = { navigator.navigate(SheetRoute.CalendarDetail(it.key)) },
                    onToggle = { viewModel.setVisible(it.layers.map { layer -> layer.id }, it.visibility != CalendarGroupVisibility.ALL) },
                ),
            )
        }
    }
    entry<SheetRoute.CalendarDetail>(
        metadata = sheetHeader<SheetRoute.CalendarDetail> { route ->
            val navigator = requireAppNavigator()
            val tree by viewModel.tree.collectAsStateWithLifecycle()
            val draft by viewModel.draft.collectAsStateWithLifecycle()
            val unit = rememberLastNonNull(tree?.unit(route.key))
            calendarDetailHeader(
                unit = unit,
                editing = draft?.key == route.key,
                onEdit = { unit?.let(viewModel::startEdit) },
                onCancel = viewModel::cancelEdit,
            )
        },
    ) { route ->
        val navigator = requireAppNavigator()
        val tree by viewModel.tree.collectAsStateWithLifecycle()
        val draft by viewModel.draft.collectAsStateWithLifecycle()
        val lessonCounts by viewModel.lessonCounts.collectAsStateWithLifecycle()
        PopWhenMissing(loaded = tree != null, missing = tree?.unit(route.key) == null, onlyAfterSeen = true)
        val unit = rememberLastNonNull(tree?.unit(route.key)) ?: return@entry
        val ids = remember(unit.key, unit.layers.map { it.id }) { unit.layers.mapTo(HashSet()) { it.id } }
        val upcoming by remember(ids) { viewModel.upcoming(ids) }.collectAsStateWithLifecycle(initialValue = null)
        val control = LocalSheetDismissControl.current
        val editing = draft?.key == route.key
        // Back while editing leaves edit mode instead of the page.
        BackHandler(enabled = editing) { viewModel.cancelEdit() }
        DisposableEffect(route.key) { onDispose { if (viewModel.draft.value?.key == route.key) viewModel.cancelEdit() } }
        SideEffect { control?.gesturesEnabled = !editing }
        ProvideEventPalette(tree = tree) {
            CalendarDetailPage(
                unit = unit,
                upcoming = upcoming,
                courseCount = (unit as? CalendarUnit.Career)?.let { lessonCounts[it.group.career.id] },
                draft = draft?.takeIf { editing },
                actions = CalendarDetailActions(
                    onToggle = { viewModel.setVisible(unit.layers.map { it.id }, unit.visibility != CalendarGroupVisibility.ALL) },
                    onSetVisible = { layer, visible -> viewModel.setVisible(listOf(layer.id), visible) },
                    onOpenEvent = { navigator.navigate(SheetRoute.CalendarEvent(it.id.value)) },
                    onManageCourses = {
                        (unit as? CalendarUnit.Career)?.let { navigator.navigate(SheetRoute.ManageCourses(it.group.career.id.value)) }
                    },
                    onShareWithFriends = {
                        // A career is shared from the account's share page, which offers all its careers' courses.
                        val scope = if (unit is CalendarUnit.External) unit.node.scope else CalendarScope.Account
                        navigator.navigate(SheetRoute.CalendarShare(scope.key))
                    },
                    onRemove = {
                        (unit as? CalendarUnit.External)?.let {
                            viewModel.cancelEdit()
                            navigator.navigate(SheetRoute.CalendarDelete(it.node.calendar.id))
                        }
                    },
                    onDraftChange = viewModel::editDraft,
                    onSave = { viewModel.saveEdit(unit) },
                ),
            )
        }
    }
    entry<SheetRoute.CalendarsAdd>(
        metadata = sheetHeader<SheetRoute.CalendarsAdd> { calendarsAddHeader() },
    ) {
        val navigator = requireAppNavigator()
        var scanning by rememberSaveable { mutableStateOf(false) }
        val invalidLink = stringResource(R.string.calendar_import_error_malformed)
        CalendarsAddPage(
            onFollowProgramme = { navigator.navigate(SheetRoute.FollowProgramme) },
            onImport = { scanning = true },
        )
        if (scanning) {
            CalendarQrScannerScreen(
                onResult = { raw ->
                    scanning = false
                    if (ExternalCalendarLinkCodec.isCalendarLink(raw)) navigator.navigate(SheetRoute.CalendarImport(raw.trim())) else onMessage(invalidLink)
                },
                onClose = { scanning = false },
            )
        }
    }
    entry<SheetRoute.CalendarImportLink>(
        metadata = sheetHeader<SheetRoute.CalendarImportLink> { calendarImportLinkHeader() },
    ) {
        val navigator = requireAppNavigator()
        var scanning by rememberSaveable { mutableStateOf(false) }
        val pendingQrScan by models.import.pendingQrScanRequest.collectAsStateWithLifecycle()
        LaunchedEffect(pendingQrScan) {
            if (pendingQrScan) {
                models.import.consumeQrScannerRequest()
                scanning = true
            }
        }
        val invalidLink = stringResource(R.string.calendar_import_error_malformed)
        CalendarImportLinkPage(
            onOpen = { navigator.navigate(SheetRoute.CalendarImport(it)) },
            onScan = { scanning = true },
        )
        if (scanning) {
            CalendarQrScannerScreen(
                onResult = { raw ->
                    scanning = false
                    if (ExternalCalendarLinkCodec.isCalendarLink(raw)) navigator.navigate(SheetRoute.CalendarImport(raw.trim())) else onMessage(invalidLink)
                },
                onClose = { scanning = false },
            )
        }
    }
    entry<SheetRoute.CalendarLayer>(
        metadata = sheetHeader<SheetRoute.CalendarLayer> { route ->
            val tree by viewModel.tree.collectAsStateWithLifecycle()
            val id = CalendarId(route.calendarId)
            val layer = rememberLastNonNull(tree?.get(id))
            val groupName = id.scope?.let { scope ->
                when (val node = tree?.group(scope)) {
                    is CareerCalendarGroup -> node.name
                    is ExternalCalendarNode -> node.calendar.name
                    is AccountCalendarGroup -> node.name
                    null -> null
                }
            }
            layerEditorHeader(layer, groupName)
        },
    ) { route ->
        val tree by viewModel.tree.collectAsStateWithLifecycle()
        val id = CalendarId(route.calendarId)
        PopWhenMissing(loaded = tree != null, missing = tree?.get(id) == null)
        val layer = rememberLastNonNull(tree?.get(id)) ?: return@entry
        ProvideEventPalette(tree = tree) {
            LayerEditorPage(layer = layer, onColorChange = { viewModel.setColor(id, it) })
        }
    }
    entry<SheetRoute.CalendarRename>(
        metadata = sheetHeader<SheetRoute.CalendarRename> { route ->
            val tree by viewModel.tree.collectAsStateWithLifecycle()
            val calendar = rememberLastNonNull(tree?.externalCalendars?.firstOrNull { it.calendar.id == route.calendarId }?.calendar)
            SheetHeaderSpec(
                title = stringResource(
                    if (calendar?.kind == ExternalCalendarKind.IMPORTED) R.string.calendars_edit_details else R.string.calendars_rename,
                ),
                subtitle = calendar?.name,
            )
        },
    ) { route ->
        val tree by viewModel.tree.collectAsStateWithLifecycle()
        val calendar = tree?.externalCalendars?.firstOrNull { it.calendar.id == route.calendarId }?.calendar
        PopWhenMissing(loaded = tree != null, missing = calendar == null)
        val close = rememberPopSelf()
        val kept = rememberLastNonNull(calendar) ?: return@entry
        ExternalCalendarRenamePage(
            name = kept.name,
            label = kept.label,
            showLabel = kept.kind == ExternalCalendarKind.IMPORTED,
            onSave = { name, label -> viewModel.renameCalendar(route.calendarId, name, label); close() },
        )
    }
    entry<SheetRoute.CalendarDelete>(
        metadata = sheetHeader<SheetRoute.CalendarDelete> { route ->
            val tree by viewModel.tree.collectAsStateWithLifecycle()
            SheetHeaderSpec(
                title = stringResource(R.string.calendars_delete_title),
                subtitle = rememberLastNonNull(tree?.externalCalendars?.firstOrNull { it.calendar.id == route.calendarId }?.calendar?.name),
            )
        },
    ) { route ->
        val tree by viewModel.tree.collectAsStateWithLifecycle()
        PopWhenMissing(loaded = tree != null, missing = tree?.externalCalendars?.none { it.calendar.id == route.calendarId } == true, onlyAfterSeen = true)
        val close = rememberPopSelf()
        SheetConfirmPage(
            body = stringResource(R.string.calendars_delete_body),
            onConfirm = { viewModel.deleteCalendar(route.calendarId, onDeleted = {}); close() },
            onKeep = close,
            confirmLabel = stringResource(R.string.calendars_remove),
            modifier = Modifier.testTag(CalendarsTestTags.CONFIRM_DELETE),
        )
    }
}

/** Sharing a calendar, previewing one opened from a link, and following another programme. */
private fun EntryProviderScope<NavKey>.externalCalendarSheetEntries(models: CalendarSheetModels, onMessage: (String) -> Unit) {
    entry<SheetRoute.CalendarShare>(
        metadata = sheetHeader<SheetRoute.CalendarShare> {
            val state by models.share.state.collectAsStateWithLifecycle()
            val current = rememberLastNonNull(state)
            calendarShareHeader(current).copy(onBack = if (current?.onCode == true) ({ models.share.showCode(false) }) else null)
        },
    ) { route ->
        val self = checkNotNull(LocalDestination.current)
        val state by models.share.state.collectAsStateWithLifecycle()
        val scope = CalendarScope.parse(route.scope)
        LaunchedEffect(self.id) { scope?.let { models.share.open(self.id, it) } }
        val copied = stringResource(R.string.calendar_share_copied)
        CalendarSharePage(
            state = state?.takeIf { it.session == self.id },
            onToggleCourse = models.share::toggleCourse,
            onToggleGroup = models.share::toggleGroup,
            onToggleAll = models.share::toggleAll,
            onExamsChange = models.share::setExams,
            onNext = { models.share.showCode(true) },
            onRetry = models.share::retry,
            onCopied = { onMessage(copied) },
        )
    }
    entry<SheetRoute.CalendarImport>(
        metadata = sheetHeader<SheetRoute.CalendarImport> {
            val state by models.import.state.collectAsStateWithLifecycle()
            calendarImportHeader(rememberLastNonNull(state))
        } + sheetHeight(SheetHeight.WrapContent),
    ) { route ->
        val navigator = requireAppNavigator()
        val self = checkNotNull(LocalDestination.current)
        val state by models.import.state.collectAsStateWithLifecycle()
        val eventsByDay by models.calendar.eventsByDay.collectAsStateWithLifecycle()
        LaunchedEffect(self.id) {
            val monday = weekStartFor(LocalDate.now(AppClock.clock))
            val week = (0L..6L).flatMap { eventsByDay[monday.plusDays(it)].orEmpty() }
            models.import.open(self.id, route.link, week)
        }
        val close = rememberPopSelf()
        val added = stringResource(R.string.calendar_import_added)
        CalendarImportPage(
            state = state?.takeIf { it.session == self.id },
            onNameChange = models.import::setName,
            onLabelChange = models.import::setLabel,
            onAdd = { models.import.add { navigator.popPastCalendarsAdd(self.id); onMessage(added) } },
            onCancel = close,
        )
    }
    entry<SheetRoute.FollowProgramme>(
        metadata = sheetHeader<SheetRoute.FollowProgramme> {
            val state by models.followProgramme.state.collectAsStateWithLifecycle()
            val current = rememberLastNonNull(state)
            followProgrammeHeader(current).copy(onBack = if (current?.programme != null) ({ models.followProgramme.clearProgramme() }) else null)
        },
    ) {
        val navigator = requireAppNavigator()
        val self = checkNotNull(LocalDestination.current)
        val viewModel = models.followProgramme
        val state by viewModel.state.collectAsStateWithLifecycle()
        LaunchedEffect(self.id) { viewModel.open(self.id) }
        val created = stringResource(R.string.follow_programme_created)
        FollowProgrammePage(
            state = state?.takeIf { it.session == self.id },
            actions = FollowProgrammeActions(
                onYear = viewModel::setYear,
                onQuery = viewModel::setQuery,
                onRetryProgrammes = viewModel::retryProgrammes,
                onPickProgramme = viewModel::pickProgramme,
                onToggleCourse = viewModel::toggleCourse,
                onSplitChange = viewModel::setSplit,
                onSplitsNeeded = viewModel::loadSplits,
                onRetryCatalog = viewModel::retryCatalog,
                onLessons = viewModel::setLessons,
                onExams = viewModel::setExams,
                onName = viewModel::setName,
                onCreate = { viewModel.create { navigator.popPastCalendarsAdd(self.id); onMessage(created) } },
            ),
        )
    }
}

/**
 * Leaves [selfId] and, when it was opened through [SheetRoute.CalendarsAdd], pops the chooser too
 * so completing an add/import flow returns straight to [SheetRoute.Calendars].
 */
private fun AppNavigator.popPastCalendarsAdd(selfId: String) {
    val stack = entries
    val index = stack.indexOfFirst { it.id == selfId }
    if (index > 0 && (stack[index - 1].route == SheetRoute.CalendarsAdd || stack[index - 1].route == SheetRoute.CalendarImportLink)) {
        pop(stack[index - 1].id)
    } else {
        pop(selfId)
    }
}

/** The export of the calendar as `.ics` files. */
private fun EntryProviderScope<NavKey>.exportSheetEntry(exportViewModel: CalendarExportViewModel, onMessage: (String) -> Unit) {
    entry<SheetRoute.CalendarExport>(
        metadata = sheetHeader<SheetRoute.CalendarExport> {
            val state by exportViewModel.state.collectAsStateWithLifecycle()
            val tree by exportViewModel.tree.collectAsStateWithLifecycle()
            calendarExportHeader(rememberLastNonNull(state), tree)
        },
    ) { route ->
        val self = checkNotNull(LocalDestination.current)
        val state by exportViewModel.state.collectAsStateWithLifecycle()
        val tree by exportViewModel.tree.collectAsStateWithLifecycle()
        val context = LocalContext.current
        val scope = rememberCoroutineScope()
        LaunchedEffect(self.id) { exportViewModel.open(self.id, route.calendarIds.map(::CalendarId)) }
        val current = state?.takeIf { it.session == self.id }
        val close = rememberPopSelf()
        val names = ExportNames(
            single = stringResource(R.string.calendars_export_single_name),
            sources = EventSource.entries.associateWith { stringResource(SystemCalendar.of(it).nameRes()) },
            examStart = stringResource(R.string.calendars_export_exam_start),
        )
        // The sheet stays up behind the system share sheet and closes once that one is gone.
        val sharer = rememberLauncherForActivityResult(ActivityResultContracts.StartActivityForResult()) { close() }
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
        ProvideEventPalette(tree = tree) {
            CalendarExportPage(
                state = current,
                tree = tree,
                today = LocalDate.now(AppClock.clock),
                actions = CalendarExportActions(
                    onToggle = exportViewModel::toggle,
                    onSingleChange = exportViewModel::setSingle,
                    onRangeChange = exportViewModel::setRange,
                    onSave = { exportViewModel.export(names) { files -> saved = 0; queue = files } },
                    onShare = {
                        exportViewModel.export(names) { files ->
                            scope.launch {
                                val intent = calendarShareIntent(context, files)
                                if (intent == null || runCatching { sharer.launch(intent) }.isFailure) exportViewModel.reportFailure()
                            }
                        }
                    },
                ),
            )
        }
    }
}
