package it.attendance100.mybicocca.ui.screen.calendar.subscreen.eventDetail

import android.content.Intent
import android.net.Uri
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.Assignment
import androidx.compose.material.icons.automirrored.outlined.Notes
import androidx.compose.material.icons.filled.Navigation
import androidx.compose.material.icons.filled.School
import androidx.compose.material.icons.outlined.CalendarToday
import androidx.compose.material.icons.outlined.Chair
import androidx.compose.material.icons.outlined.ConfirmationNumber
import androidx.compose.material.icons.outlined.ContentCopy
import androidx.compose.material.icons.outlined.Delete
import androidx.compose.material.icons.outlined.Edit
import androidx.compose.material.icons.outlined.EventBusy
import androidx.compose.material.icons.outlined.IosShare
import androidx.compose.material.icons.outlined.Link
import androidx.compose.material.icons.outlined.LocationOn
import androidx.compose.material.icons.outlined.MoreVert
import androidx.compose.material.icons.outlined.Person
import androidx.compose.material.icons.outlined.Schedule
import androidx.compose.material.icons.outlined.School
import androidx.compose.material.icons.outlined.VisibilityOff
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.ButtonGroupDefaults
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.FilledTonalIconButton
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButtonDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.ReadOnlyComposable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.core.net.toUri
import it.attendance100.mybicocca.R
import it.attendance100.mybicocca.core.os.currentLocale
import it.attendance100.mybicocca.core.os.rememberHapticManager
import it.attendance100.mybicocca.domain.model.calendar.CalendarEvent
import it.attendance100.mybicocca.domain.model.calendar.CatalogCalendar
import it.attendance100.mybicocca.domain.model.calendar.EventStatus
import it.attendance100.mybicocca.domain.model.calendar.calendarId
import it.attendance100.mybicocca.domain.model.calendar.isAllDay
import it.attendance100.mybicocca.domain.model.elearning.course.CourseId
import it.attendance100.mybicocca.domain.model.elearning.course.EnrolledCourse
import it.attendance100.mybicocca.ui.component.modal.SheetHeaderSpec
import it.attendance100.mybicocca.ui.screen.calendar.CalendarTestTags
import it.attendance100.mybicocca.ui.screen.calendar.ext.durationMinutes
import it.attendance100.mybicocca.ui.screen.calendar.ext.formatHm
import it.attendance100.mybicocca.ui.screen.calendar.ext.formatTimeRange
import it.attendance100.mybicocca.ui.screen.calendar.ext.isPointInTime
import it.attendance100.mybicocca.ui.screen.calendar.ext.locationLine
import it.attendance100.mybicocca.ui.screen.calendar.ext.peopleLine
import it.attendance100.mybicocca.ui.navigation.LocalAppNavigator
import it.attendance100.mybicocca.ui.navigation.route.SheetRoute
import it.attendance100.mybicocca.ui.screen.calendar.theme.LocalCalendarCatalog
import it.attendance100.mybicocca.ui.theme.LocalDarkTheme
import java.time.LocalDate
import java.time.LocalTime
import java.time.format.DateTimeFormatter

/**
 * Pinned header of the calendar event sheet ([SheetRoute.CalendarEvent]): the event title over its
 * kind label, led by an error-tinted "Evento annullato" when the event is cancelled. [event] is
 * null while the event is still loading.
 */
@Composable
fun eventDetailHeader(event: CalendarEvent?): SheetHeaderSpec {
    if (event == null) {
        return SheetHeaderSpec(title = stringResource(R.string.event_detail_title_fallback), subtitle = null)
    }
    val kind = activityLabel(event)
    val cancelled = event.status == EventStatus.CANCELLED
    val cancelledLabel = stringResource(R.string.event_detail_cancelled)
    val error = MaterialTheme.colorScheme.error
    return SheetHeaderSpec(
        title = event.title.ifBlank { kind },
        subtitle = if (cancelled) {
            buildAnnotatedString {
                withStyle(SpanStyle(color = error, fontWeight = FontWeight.SemiBold)) { append(cancelledLabel) }
                append(" · ")
                append(kind)
            }
        } else {
            kind
        },
    )
}

/**
 * The calendar event sheet page ([SheetRoute.CalendarEvent]): [EventDetailContent] under the
 * sheet's pinned header ([eventDetailHeader]), scrolling internally when the content outgrows the
 * screen. A course with several e-learning spaces pushes the space picker
 * ([SheetRoute.CourseSpacePicker]) as a page of this sheet.
 */
@Composable
fun EventDetailPage(
    event: CalendarEvent,
    elearningCourses: List<EnrolledCourse>,
    onOpenCourse: (CourseId) -> Unit,
    onOpenAssignment: (assignmentId: Int, courseId: Int) -> Unit,
    onOpenReservation: (CalendarEvent) -> Unit,
    /** Total students booked on the exam's call, joined from the live bookable list; null when unknown. */
    examTotalBookings: Int? = null,
    /** Shows the event's calendar again, when the student opened an event of a hidden one. */
    onShowCalendar: (CalendarEvent) -> Unit = {},
    /** What the student can do with an event of their own; null leaves it read-only. */
    userActions: UserEventActions? = null,
) {
    val navigator = LocalAppNavigator.current
    EventDetailContent(
        event = event,
        elearningCourses = elearningCourses,
        onOpenCourse = onOpenCourse,
        onPickCourseSpace = { picked ->
            picked.activityCode?.let { navigator?.navigate(SheetRoute.CourseSpacePicker(it, picked.date.toString())) }
        },
        onOpenAssignment = onOpenAssignment,
        onOpenReservation = onOpenReservation,
        onShowCalendar = onShowCalendar,
        userActions = userActions,
        examTotalBookings = examTotalBookings,
        topSpacing = 4.dp,
        modifier = Modifier
            .fillMaxWidth()
            .heightIn(max = 720.dp)
            .padding(horizontal = 24.dp)
            .padding(bottom = 24.dp)
            .verticalScroll(rememberScrollState()),
    )
}

/**
 * Event body shared by the detail sheet and the agenda's inline expansion: a segmented
 * group of icon info rows — time with a duration suffix, place, teacher, plus
 * kind-specific rows such as the exam booking, its cancellation window or the library
 * seat — followed by the action area. The rows are materialized up front so the first and
 * last know to cap the group's outer corners.
 *
 * The primary action follows the event kind: deadlines open the assignment;
 * reservation-backed events — booked exams, appointments, library seats — lead to their
 * managing sheet, where the booking can be inspected or cancelled; lessons open their
 * e-learning course when one matches, with the map demoted to the secondary slot. A
 * single matching e-learning space opens through [onOpenCourse]; several hand the event to
 * [onPickCourseSpace]. Locations open externally through geo: URIs. The student's own events
 * add their course, calendar and notes to the rows and offer the map, their link and their
 * course, the last two of those that apply. With [userActions] "Modifica" takes the primary slot
 * and a menu beside the buttons holds the rest: the actions left without room, Duplica, Esporta
 * .ics and Elimina.
 *
 * An event whose calendar the student hid (opened from search or a link) leads with a
 * "Calendario nascosto" card whose "Mostra" calls [onShowCalendar].
 */
@Composable
fun EventDetailContent(
    event: CalendarEvent,
    elearningCourses: List<EnrolledCourse>,
    onOpenCourse: (CourseId) -> Unit,
    onPickCourseSpace: (CalendarEvent) -> Unit,
    onOpenAssignment: (assignmentId: Int, courseId: Int) -> Unit,
    onOpenReservation: (CalendarEvent) -> Unit,
    modifier: Modifier = Modifier,
    onShowCalendar: (CalendarEvent) -> Unit = {},
    userActions: UserEventActions? = null,
    /** Total students booked on the exam's call, joined from the live bookable list; null when unknown. */
    examTotalBookings: Int? = null,
    /** Gap above the info rows, separating them from whatever heads the body. */
    topSpacing: Dp = 24.dp,
) {
    val context = LocalContext.current
    val catalog = LocalCalendarCatalog.current
    val hidden = catalog?.isVisible(event.calendarId) == false
    val calendarName = (catalog?.get(event.calendarId) as? CatalogCalendar.User)?.calendar?.name

    Column(modifier = modifier.testTag(CalendarTestTags.EVENT_CONTENT)) {
        Spacer(Modifier.height(topSpacing))

        if (hidden) {
            HiddenCalendarCard(onShow = { onShowCalendar(event) })
            Spacer(Modifier.height(12.dp))
        }

        val rows = buildList {
            add(
                Triple(
                    Icons.Outlined.Schedule,
                    stringResource(R.string.event_detail_time_label),
                    orarioValue(event)
                )
            )
            event.locationLine().takeIf { it.isNotBlank() }?.let {
                add(
                    Triple(
                        Icons.Outlined.LocationOn,
                        stringResource(R.string.event_detail_location_label),
                        it
                    )
                )
            }
            event.peopleLine().takeIf { it.isNotBlank() }?.let {
                add(
                    Triple(
                        Icons.Outlined.Person,
                        stringResource(R.string.event_detail_teacher_label),
                        it
                    )
                )
            }
            if (event is CalendarEvent.Exam) {
                bookingLine(event, examTotalBookings)?.let {
                    add(
                        Triple(
                            Icons.Outlined.ConfirmationNumber,
                            stringResource(R.string.event_detail_booking_label),
                            it
                        )
                    )
                }
                event.cancellableUntil?.let {
                    add(
                        Triple(
                            Icons.Outlined.EventBusy,
                            stringResource(R.string.event_detail_cancellable_label),
                            stringResource(
                                R.string.event_detail_cancellable_until,
                                it.formatDate()
                            )
                        )
                    )
                }
            }
            if (event is CalendarEvent.LibraryReservation) {
                add(
                    Triple(
                        Icons.Outlined.Chair,
                        stringResource(R.string.event_detail_seat_label),
                        event.seatName
                    )
                )
            }
            if (event is CalendarEvent.UserEvent) {
                event.courseName?.takeIf { it.isNotBlank() }?.let {
                    add(Triple(Icons.Outlined.School, stringResource(R.string.event_detail_course_label), it))
                }
                calendarName?.let {
                    add(Triple(Icons.Outlined.CalendarToday, stringResource(R.string.event_detail_calendar_label), it))
                }
                event.notes?.takeIf { it.isNotBlank() }?.let {
                    add(Triple(Icons.AutoMirrored.Outlined.Notes, stringResource(R.string.event_detail_notes_label), it))
                }
            }
        }
        Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
            rows.forEachIndexed { index, (icon, label, value) ->
                IconRowCard(
                    icon = icon,
                    label = label,
                    value = value,
                    isFirst = index == 0,
                    isLast = index == rows.lastIndex,
                )
            }
        }

        val openMap: (() -> Unit)? = event.locationLine().takeIf { it.isNotBlank() }?.let { label ->
            {
                val url = event.location?.mapsUrl
                    ?.let { mapsUrlToGeoUri(it, label) }
                    ?: "geo:0,0?q=${Uri.encode(label)}"
                context.openExternal(url)
            }
        }
        // Only links a browser opens: a link typed or imported as anything else is just text.
        val openLink: (() -> Unit)? = (event as? CalendarEvent.UserEvent)?.url
            ?.takeIf { it.startsWith("https://", ignoreCase = true) || it.startsWith("http://", ignoreCase = true) }
            ?.let { url -> { context.openExternal(url) } }
        val openCourse: (() -> Unit)? = elearningCourses.takeIf { it.isNotEmpty() }?.let { courses ->
            {
                courses.singleOrNull()?.let { onOpenCourse(it.id) } ?: onPickCourseSpace(event)
            }
        }

        val userOffered = if (event is CalendarEvent.UserEvent) {
            listOfNotNull(
                openMap?.let { EventAction(Icons.Default.Navigation, stringResource(R.string.event_detail_maps), it) },
                openLink?.let { EventAction(Icons.Outlined.Link, stringResource(R.string.event_detail_open_link), it) },
                openCourse?.let { EventAction(Icons.Default.School, stringResource(R.string.event_detail_open_course), it) },
            )
        } else {
            emptyList()
        }

        val goToReservation = EventAction(
            icon = Icons.Outlined.ConfirmationNumber,
            label = stringResource(R.string.event_detail_go_to_reservation),
            onClick = { onOpenReservation(event) },
        )
        val (primary, secondary) = when (event) {
            is CalendarEvent.AssignmentDeadline -> EventAction(
                icon = Icons.AutoMirrored.Outlined.Assignment,
                label = stringResource(R.string.event_detail_open_assignment),
                onClick = { onOpenAssignment(event.assignmentId, event.courseId) },
            ) to null
            is CalendarEvent.Exam,
            is CalendarEvent.LibraryReservation,
            -> goToReservation to null
            is CalendarEvent.Appointment ->
                goToReservation to openMap?.let {
                    EventAction(
                        Icons.Default.Navigation,
                        stringResource(R.string.event_detail_maps),
                        it
                    )
                }
            is CalendarEvent.Lesson -> {
                val map = openMap?.let {
                    EventAction(
                        Icons.Default.Navigation,
                        stringResource(R.string.event_detail_maps),
                        it
                    )
                }
                val course = openCourse?.let {
                    EventAction(
                        Icons.Default.School,
                        stringResource(R.string.event_detail_open_course),
                        it
                    )
                }
                if (course != null) course to map else map to null
            }
            is CalendarEvent.UserEvent -> {
                val edit = userActions?.onEdit?.let { EventAction(Icons.Outlined.Edit, stringResource(R.string.event_detail_edit), it) }
                if (edit != null) edit to userOffered.lastOrNull() else userOffered.lastOrNull() to userOffered.getOrNull(userOffered.size - 2)
            }
        }
        val more = if (event is CalendarEvent.UserEvent && userActions != null) {
            val shown = setOfNotNull(primary, secondary)
            buildList {
                userOffered.filterNot { it in shown }.forEach { add(MenuAction(it.icon, it.label, it.onClick)) }
                add(MenuAction(Icons.Outlined.ContentCopy, stringResource(R.string.event_detail_duplicate), userActions.onDuplicate))
                add(MenuAction(Icons.Outlined.IosShare, stringResource(R.string.event_detail_export), userActions.onExport))
                userActions.onDelete?.let { add(MenuAction(Icons.Outlined.Delete, stringResource(R.string.event_detail_delete), it, destructive = true)) }
            }
        } else {
            emptyList()
        }
        if (primary != null || more.isNotEmpty()) {
            Spacer(Modifier.height(24.dp))
            Row(verticalAlignment = Alignment.CenterVertically) {
                if (primary != null) {
                    Box(modifier = Modifier.weight(1f)) {
                        ActionRow(primary = primary, secondary = secondary, balanced = more.isNotEmpty())
                    }
                }
                if (more.isNotEmpty()) {
                    if (primary != null) Spacer(Modifier.width(6.dp))
                    MoreActions(more)
                }
            }
        }
    }
}

/**
 * What the student can do with one of their own events from its detail.
 *
 * @property onEdit Null when its calendar is read-only.
 * @property onDelete Null when its calendar is read-only.
 */
class UserEventActions(
    val onEdit: (() -> Unit)?,
    val onDuplicate: () -> Unit,
    val onExport: () -> Unit,
    val onDelete: (() -> Unit)?,
)

private data class MenuAction(
    val icon: ImageVector,
    val label: String,
    val onClick: () -> Unit,
    val destructive: Boolean = false,
)

/** The menu beside the action buttons, as a tonal round button of their height. */
@Composable
private fun MoreActions(actions: List<MenuAction>) {
    val haptic = rememberHapticManager()
    val scheme = MaterialTheme.colorScheme
    var expanded by remember { mutableStateOf(false) }
    Box {
        FilledTonalIconButton(
            onClick = { haptic.tap(); expanded = true },
            colors = IconButtonDefaults.filledTonalIconButtonColors(
                containerColor = scheme.surfaceContainerHighest,
                contentColor = scheme.onSurface,
            ),
            modifier = Modifier
                .size(56.dp)
                .testTag(CalendarTestTags.EVENT_MORE_ACTIONS),
        ) {
            Icon(Icons.Outlined.MoreVert, contentDescription = stringResource(R.string.event_detail_more))
        }
        DropdownMenu(expanded = expanded, onDismissRequest = { expanded = false }) {
            actions.forEach { action ->
                val tint = if (action.destructive) scheme.error else scheme.onSurface
                DropdownMenuItem(
                    text = { Text(action.label, color = tint) },
                    onClick = { haptic.tap(); expanded = false; action.onClick() },
                    leadingIcon = { Icon(action.icon, contentDescription = null, tint = if (action.destructive) scheme.error else scheme.onSurfaceVariant) },
                )
            }
        }
    }
}

/** Opens [url] in an external handler, swallowing resolution failures. */
private fun android.content.Context.openExternal(url: String) {
    runCatching {
        startActivity(
            Intent(Intent.ACTION_VIEW, url.toUri())
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
        )
    }
}

/**
 * Leads the detail of an event whose calendar is hidden, so the student knows why it is missing
 * from the calendar, with a "Mostra" that shows the calendar again. Drawn as a standalone info
 * row, its icon tile and corners matching the rows below.
 */
@Composable
private fun HiddenCalendarCard(onShow: () -> Unit) {
    val haptic = rememberHapticManager()
    val scheme = MaterialTheme.colorScheme
    Surface(
        modifier = Modifier
            .fillMaxWidth()
            .testTag(CalendarTestTags.EVENT_HIDDEN_CALENDAR),
        shape = RoundedCornerShape(28.dp),
        color = scheme.surfaceContainer,
    ) {
        Row(
            modifier = Modifier.padding(start = 14.dp, top = 14.dp, bottom = 14.dp, end = 8.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(16.dp),
        ) {
            Surface(
                shape = RoundedCornerShape(14.dp),
                color = scheme.surfaceContainerHigh,
                modifier = Modifier.size(44.dp),
            ) {
                Box(contentAlignment = Alignment.Center) {
                    Icon(
                        imageVector = Icons.Outlined.VisibilityOff,
                        contentDescription = null,
                        tint = scheme.onSurfaceVariant,
                        modifier = Modifier.size(22.dp),
                    )
                }
            }
            Text(
                text = stringResource(R.string.event_detail_hidden_calendar),
                style = MaterialTheme.typography.bodyLarge,
                color = scheme.onSurface,
                modifier = Modifier.weight(1f),
            )
            TextButton(onClick = { haptic.tap(); onShow() }) {
                Text(stringResource(R.string.event_detail_show_calendar), fontWeight = FontWeight.SemiBold)
            }
        }
    }
}

/**
 * One info row in the list flavor of the segmented M3E group language the map sheets use:
 * 28dp corners cap the group's outer edges, 6dp where rows touch, an icon tile leading a
 * label-over-value column.
 */
@Composable
private fun IconRowCard(icon: ImageVector, label: String, value: String, isFirst: Boolean, isLast: Boolean) {
    val scheme = MaterialTheme.colorScheme
    val shape = RoundedCornerShape(
        topStart = if (isFirst) 28.dp else 6.dp,
        topEnd = if (isFirst) 28.dp else 6.dp,
        bottomStart = if (isLast) 28.dp else 6.dp,
        bottomEnd = if (isLast) 28.dp else 6.dp,
    )
    Surface(
        modifier = Modifier.fillMaxWidth(),
        shape = shape,
        color = scheme.surfaceContainer,
    ) {
        Row(
            modifier = Modifier.padding(14.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(16.dp),
        ) {
            Surface(
                shape = RoundedCornerShape(14.dp),
                color = scheme.surfaceContainerHigh,
                tonalElevation = 0.dp,
                modifier = Modifier.size(44.dp),
            ) {
                Box(contentAlignment = Alignment.Center) {
                    Icon(
                        imageVector = icon,
                        contentDescription = null,
                        tint = scheme.onSurfaceVariant,
                        modifier = Modifier.size(22.dp),
                    )
                }
            }
            Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text(
                    text = label,
                    style = MaterialTheme.typography.labelSmall,
                    color = scheme.onSurfaceVariant,
                    fontWeight = FontWeight.SemiBold,
                )
                Text(
                    text = value,
                    style = MaterialTheme.typography.bodyLarge,
                    color = scheme.onSurface,
                )
            }
        }
    }
}

private data class EventAction(
    val icon: ImageVector,
    val label: String,
    val onClick: () -> Unit,
)

/**
 * Bottom action area: the kind-specific primary action fills the trailing brand slot of a
 * connected button group, with the optional secondary as its tonal leading half. Alone,
 * the primary spans the row as a single filled button. [balanced] halves the row evenly, with
 * tighter padding, for when a menu button sits beside it.
 */
@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun ActionRow(primary: EventAction, secondary: EventAction?, balanced: Boolean = false) {
    val haptic = rememberHapticManager()
    val scheme = MaterialTheme.colorScheme
    val dark = LocalDarkTheme.current
    val primaryBg = if (dark) scheme.primaryContainer else scheme.primary
    val primaryFg = if (dark) scheme.onPrimaryContainer else scheme.onPrimary

    if (secondary == null) {
        Button(
            onClick = { haptic.tap(); primary.onClick() },
            modifier = Modifier
                .fillMaxWidth()
                .height(56.dp)
                .testTag(CalendarTestTags.EVENT_PRIMARY_ACTION),
            colors = ButtonDefaults.buttonColors(
                containerColor = primaryBg,
                contentColor = primaryFg,
            ),
        ) {
            Icon(
                imageVector = primary.icon,
                contentDescription = null,
                modifier = Modifier.size(20.dp),
            )
            Spacer(Modifier.width(8.dp))
            Text(primary.label, fontWeight = FontWeight.SemiBold)
        }
        return
    }

    Row(
        modifier = Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.spacedBy(4.dp),
    ) {
        val padding = if (balanced) PaddingValues(horizontal = 12.dp) else ButtonDefaults.ContentPadding
        FilledTonalButton(
            onClick = { haptic.tap(); secondary.onClick() },
            modifier = Modifier
                .weight(1f)
                .height(56.dp)
                .testTag(CalendarTestTags.EVENT_SECONDARY_ACTION),
            shape = ButtonGroupDefaults.connectedLeadingButtonShape,
            colors = ButtonDefaults.filledTonalButtonColors(
                containerColor = scheme.surfaceContainerHighest,
                contentColor = scheme.onSurface,
            ),
            contentPadding = padding,
        ) {
            Icon(
                imageVector = secondary.icon,
                contentDescription = null,
                modifier = Modifier.size(20.dp),
            )
            Spacer(Modifier.width(8.dp))
            Text(secondary.label, fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
        Button(
            onClick = { haptic.tap(); primary.onClick() },
            modifier = Modifier
                .weight(if (balanced) 1f else 1.4f)
                .height(56.dp)
                .testTag(CalendarTestTags.EVENT_PRIMARY_ACTION),
            shape = ButtonGroupDefaults.connectedTrailingButtonShape,
            colors = ButtonDefaults.buttonColors(
                containerColor = primaryBg,
                contentColor = primaryFg,
            ),
            contentPadding = padding,
        ) {
            Icon(
                imageVector = primary.icon,
                contentDescription = null,
                modifier = Modifier.size(20.dp),
            )
            Spacer(Modifier.width(8.dp))
            Text(primary.label, fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
    }
}

@Composable
private fun activityLabel(event: CalendarEvent): String = when (event) {
    is CalendarEvent.Lesson -> stringResource(R.string.event_detail_type_lesson)
    is CalendarEvent.Exam -> {
        val type = event.examTypeLabel?.takeIf { it.isNotBlank() }
        if (type != null) stringResource(
            R.string.event_detail_type_exam_with_type,
            type
        ) else stringResource(R.string.event_detail_type_exam)
    }

    is CalendarEvent.AssignmentDeadline -> stringResource(R.string.event_detail_type_assignment_deadline)
    is CalendarEvent.Appointment ->
        event.serviceGroup?.takeIf { it.isNotBlank() }
            ?.let { stringResource(R.string.event_detail_type_appointment_with_group, it) }
            ?: stringResource(R.string.event_detail_type_appointment)

    is CalendarEvent.LibraryReservation -> stringResource(R.string.event_detail_type_library_reservation)
    is CalendarEvent.UserEvent -> stringResource(
        if (event.recurring) R.string.event_detail_type_user_recurring else R.string.event_detail_type_user,
    )
}

@Composable
/**
 * Time-row value: "Entro le HH:MM" for point-in-time events, the range plus a compact duration
 * suffix otherwise. The student's own events say "Tutto il giorno", give a point in time as just
 * its time, and give one over several days by its first and last day: "Ven 4 dic, 19:00 – Sab 5
 * dic, 02:00".
 */
private fun orarioValue(event: CalendarEvent): String {
    if (event is CalendarEvent.UserEvent) {
        if (event.firstDate != event.lastDate) {
            val format = DateTimeFormatter.ofPattern("EEE d MMM", currentLocale())
            fun end(date: LocalDate, time: LocalTime?): String {
                val day = date.format(format).replaceFirstChar { it.uppercase() }
                return if (time == null) day else "$day, ${time.formatHm()}"
            }
            return "${end(event.firstDate, event.startTime)} – ${end(event.lastDate, event.endTime)}"
        }
        if (event.isAllDay) return stringResource(R.string.calendar_all_day)
        if (event.isPointInTime) return event.formatTimeRange()
    }
    if (event.isPointInTime) return stringResource(
        R.string.event_detail_instant_time,
        event.formatTimeRange()
    )
    val durMin = event.durationMinutes()
    val durLabel = when {
        durMin == 0 -> stringResource(R.string.event_detail_duration_instant)
        durMin < 60 -> stringResource(R.string.event_detail_duration_minutes, durMin)
        durMin % 60 == 0 -> stringResource(R.string.event_detail_duration_hours, durMin / 60)
        else -> stringResource(
            R.string.event_detail_duration_hours_minutes,
            durMin / 60,
            durMin % 60
        )
    }
    return stringResource(R.string.event_detail_duration_format, event.formatTimeRange(), durLabel)
}

@Composable
/** Booking-row value composed from whichever facts the exam carries (position with the call's total when known, booking date); null when it has none. */
private fun bookingLine(event: CalendarEvent.Exam, totalBookings: Int?): String? {
    val position = event.bookingPosition?.let { p ->
        totalBookings?.takeIf { it >= p }
            ?.let { stringResource(R.string.event_detail_booking_position_of_total, p, it) }
            ?: stringResource(R.string.event_detail_booking_position, p)
    }
    val booked = event.bookedAt?.let {
        stringResource(
            R.string.event_detail_booking_date,
            it.toLocalDate().formatDate()
        )
    }
    val line = listOfNotNull(position, booked).joinToString(" · ")
    return line.takeIf { it.isNotBlank() }?.replaceFirstChar { it.uppercase() }
}

private val DateFormat: DateTimeFormatter
    @Composable
    @ReadOnlyComposable
    get() = DateTimeFormatter.ofPattern("d MMMM", currentLocale())

@Composable
@ReadOnlyComposable
private fun LocalDate.formatDate(): String = format(DateFormat)

private val MapsEmbedCoordRegex = Regex("!2d(-?\\d+\\.?\\d*)!3d(-?\\d+\\.?\\d*)")

/**
 * Translates a Google Maps embed URL into a labeled geo: URI by extracting its !2d/!3d
 * coordinate pair; URLs without embedded coordinates pass through unchanged.
 */
private fun mapsUrlToGeoUri(rawUrl: String, label: String?): String {
    val match = MapsEmbedCoordRegex.find(rawUrl) ?: return rawUrl
    val lng = match.groupValues[1]
    val lat = match.groupValues[2]
    val labelPart = label?.takeIf { it.isNotBlank() }?.let { "(${Uri.encode(it)})" }.orEmpty()
    return "geo:$lat,$lng?q=$lat,$lng$labelPart"
}
