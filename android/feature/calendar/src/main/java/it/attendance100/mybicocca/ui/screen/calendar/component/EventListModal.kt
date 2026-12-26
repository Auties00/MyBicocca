package it.attendance100.mybicocca.ui.screen.calendar.component

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.relocation.BringIntoViewRequester
import androidx.compose.foundation.relocation.bringIntoViewRequester
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.CalendarToday
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.key
import androidx.compose.ui.semantics.dismiss
import kotlinx.coroutines.delay
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalLocale
import androidx.compose.ui.platform.LocalWindowInfo
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.paneTitle
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import it.attendance100.mybicocca.core.resources.R
import it.attendance100.mybicocca.domain.model.calendar.CalendarEvent
import it.attendance100.mybicocca.domain.model.calendar.EventStatus
import it.attendance100.mybicocca.domain.model.calendar.isAllDay
import it.attendance100.mybicocca.ui.component.modal.PredictiveModalBottomSheet
import it.attendance100.mybicocca.ui.component.modal.SheetHeaderSpec
import it.attendance100.mybicocca.ui.component.modal.SheetHeight
import it.attendance100.mybicocca.ui.component.modal.SheetPage
import it.attendance100.mybicocca.ui.component.modal.fillSheetPage
import it.attendance100.mybicocca.ui.component.modal.sheetBodyWeight
import it.attendance100.mybicocca.ui.component.modal.sheetScrollClip
import it.attendance100.mybicocca.ui.screen.calendar.ext.formatHm
import it.attendance100.mybicocca.ui.screen.calendar.ext.formatTimeRange
import it.attendance100.mybicocca.ui.screen.calendar.ext.isInProgress
import it.attendance100.mybicocca.ui.screen.calendar.ext.isPointInTime
import it.attendance100.mybicocca.ui.screen.calendar.ext.locationLine
import it.attendance100.mybicocca.ui.screen.calendar.state.spanOf
import it.attendance100.mybicocca.ui.screen.calendar.subscreen.monthAgenda.AgendaRow
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.format.DateTimeFormatter
import java.util.Locale
import kotlinx.coroutines.launch

/** Below this window width (Material's compact width class) the list is a bottom sheet, a dialog above. */
private val CompactWidthLimit = 600.dp

private val DialogMaxWidth = 420.dp
private val DialogMaxHeight = 800.dp
private val DialogMargin = 24.dp

/**
 * The list a stack's "+N" (or any card of that stack) opens, shared with the web app: a header with
 * a real title and subtitle ("12 impegni" over "Lunedì 26 ottobre · 08:30–10:30"), as Scadenze's
 * sheet header has, then the pile's events in one list of the day agenda's rows (colour bar,
 * title, time, place, chevron), in time order, rounded as one group as the agenda rounds it.
 *
 * On a compact window (narrower than 600dp) it is a page of the app's modal bottom sheet
 * ([PredictiveModalBottomSheet], with the app's sheet header), on wider ones a centred dialog at
 * most 420dp wide whose list scrolls inside. Neither has a close button: they close on a scrim tap,
 * on back, and the sheet also by dragging down; TalkBack gets a "Chiudi" dismiss action on either.
 * The window announces [title] with [subtitle] as its pane title. Under "Remove animations" Compose
 * skips the sheet's slide, as it does every animation.
 *
 * Pressing a row expands the event in place, exactly as the month agenda does (its [AgendaRow]:
 * the full event detail unfolds under the row, the chevron flips, one row open at a time), with
 * [actions] for what the details link to; a row that opens scrolls fully into view above the footer.
 * [onOpenDay], when given, adds the "Apri giorno" action.
 * [onDismiss] runs once the list has closed by back, scrim or drag, as the app's other sheets close.
 */
@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
fun EventListModal(
    title: String,
    subtitle: String,
    events: List<CalendarEvent>,
    actions: EventDetailActions,
    onDismiss: () -> Unit,
    onOpenDay: (() -> Unit)? = null,
) {
    val density = LocalDensity.current
    val windowWidth = with(density) { LocalWindowInfo.current.containerSize.width.toDp() }
    val scheme = MaterialTheme.colorScheme
    val pane = "$title, $subtitle"
    val closeLabel = stringResource(R.string.common_close)
    val chrome = Modifier.semantics {
        paneTitle = pane
        dismiss(label = closeLabel) { onDismiss(); true }
    }
    if (windowWidth < CompactWidthLimit) {
        PredictiveModalBottomSheet(
            onDismiss = onDismiss,
            height = SheetHeight.WrapContent,
        ) {
            SheetPage(
                header = SheetHeaderSpec(title = title, subtitle = subtitle, showBack = false),
                modifier = chrome,
            ) {
                Column(modifier = Modifier.fillSheetPage()) {
                    EventRows(
                        events = events,
                        aboveFooter = onOpenDay != null,
                        actions = actions,
                        modifier = Modifier.sheetBodyWeight(this),
                    )
                    if (onOpenDay != null) {
                        OpenDayButton(onClick = onOpenDay)
                    }
                }
            }
        }
    } else {
        Dialog(
            onDismissRequest = onDismiss,
            properties = DialogProperties(usePlatformDefaultWidth = false),
        ) {
            Surface(
                modifier = Modifier
                    .padding(DialogMargin)
                    .widthIn(max = DialogMaxWidth)
                    .heightIn(max = DialogMaxHeight)
                    .then(chrome),
                shape = MaterialTheme.shapes.extraLarge,
                color = scheme.surfaceContainerLow,
            ) {
                Column(modifier = Modifier.fillMaxWidth()) {
                    // The sheet header's texts, without a close button: it closes on the scrim and on back.
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(start = 24.dp, end = 24.dp, top = 24.dp, bottom = 12.dp),
                        verticalAlignment = Alignment.Top,
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text(
                                text = title,
                                style = MaterialTheme.typography.titleLargeEmphasized,
                                fontWeight = FontWeight.SemiBold,
                                color = scheme.onSurface,
                                modifier = Modifier.semantics { heading() },
                            )
                            Text(
                                text = subtitle,
                                style = MaterialTheme.typography.bodyMedium,
                                color = scheme.onSurfaceVariant,
                            )
                        }
                    }
                    EventRows(
                        events = events,
                        aboveFooter = onOpenDay != null,
                        actions = actions,
                        modifier = Modifier.weight(1f, fill = false),
                    )
                    if (onOpenDay != null) {
                        OpenDayButton(onClick = onOpenDay)
                    }
                }
            }
        }
    }
}

/**
 * The body: one plain list of the month agenda's rows ([AgendaRow]) in the pile's order, grouped as
 * the agenda groups them, each expanding its event in place, one at a time, as there. Laid out as
 * the calendar's other list sheets with a pinned footer (Calendari, Condividi calendario): 16dp
 * side margins, the scrolling area clipped with rounded edges ([sheetScrollClip]) so rows visibly
 * pass under its bottom edge, above the footer, instead of under the button; 4dp above the first
 * row and 8dp below the last, or the sheet's 24dp bottom inset when there is no footer. A row that
 * expands is kept fully in view as it grows.
 */
@Composable
private fun EventRows(
    events: List<CalendarEvent>,
    aboveFooter: Boolean,
    actions: EventDetailActions,
    modifier: Modifier = Modifier,
) {
    var expandedId by rememberSaveable { mutableStateOf<String?>(null) }
    Column(
        modifier = modifier
            .fillMaxWidth()
            .padding(start = 16.dp, end = 16.dp, bottom = if (aboveFooter) 0.dp else 24.dp)
            .sheetScrollClip(aboveFooter = aboveFooter)
            .verticalScroll(rememberScrollState())
            .padding(top = 4.dp, bottom = 8.dp),
        verticalArrangement = Arrangement.spacedBy(2.dp),
    ) {
        events.forEachIndexed { index, event -> key(event.id) {
            val expanded = expandedId == event.id.value
            val requester = remember { BringIntoViewRequester() }
            val scope = rememberCoroutineScope()
            // Only while the row unfolds: later growth (course data arriving) leaves the scroll alone.
            var opening by remember { mutableStateOf(false) }
            LaunchedEffect(opening) {
                if (opening) {
                    delay(RowOpeningMillis)
                    opening = false
                }
            }
            Box(
                modifier = Modifier
                    .bringIntoViewRequester(requester)
                    .onSizeChanged { if (opening) scope.launch { requester.bringIntoView() } },
            ) {
                AgendaRow(
                    event = event,
                    isFirst = index == 0,
                    isLast = index == events.lastIndex,
                    isInlineExpanded = expanded,
                    elearningCourses = actions.elearningCoursesFor(event),
                    examTotalBookings = (event as? CalendarEvent.Exam)?.let { actions.examBookingTotals[it.id] },
                    onOpenCourse = actions.onOpenCourse,
                    onPickCourseSpace = actions.onPickCourseSpace,
                    onOpenAssignment = actions.onOpenAssignment,
                    onOpenReservation = actions.onOpenReservation,
                    onClick = {
                        expandedId = if (expanded) null else event.id.value
                        opening = !expanded
                        if (!expanded) (event as? CalendarEvent.Exam)?.let(actions.onExamEventShown)
                    },
                )
            }
        } }
    }
}

/** How long an opening row's unfolding is followed by the scroll. */
private const val RowOpeningMillis = 600L

/**
 * "Apri giorno": the calendar event sheet's [CalendarSheetActionButton], pinned below the list as
 * the calendar's other list sheets pin their footer action (16dp sides, 12dp above, the sheet's
 * 24dp bottom inset), on the phone sheet and the wide dialog alike.
 */
@Composable
private fun OpenDayButton(onClick: () -> Unit) {
    CalendarSheetActionButton(
        text = stringResource(R.string.calendar_list_open_day),
        icon = Icons.Outlined.CalendarToday,
        onClick = onClick,
        modifier = Modifier
            .fillMaxWidth()
            .padding(start = 16.dp, end = 16.dp, top = 12.dp, bottom = 24.dp),
    )
}

/** "Tutto il giorno", "Entro le 23:59" for a point in time, else "08:30–10:30". */
@Composable
private fun eventTimeText(event: CalendarEvent): String = when {
    event.isAllDay -> stringResource(R.string.calendar_all_day)
    event.isPointInTime -> stringResource(R.string.event_detail_instant_time, event.start.formatHm())
    else -> event.formatTimeRange()
}

/**
 * An event's spoken name in a stack's group label: [Annullato,] title, kind, time ("Tutto il
 * giorno", "Entro le 23:59" or the range), place, [In corso].
 */
@Composable
internal fun eventAccessibleName(event: CalendarEvent, now: LocalDateTime): String =
    listOfNotNull(
        if (event.status == EventStatus.CANCELLED) stringResource(R.string.calendar_cancelled_flag) else null,
        event.title,
        event.activityLabelShort(),
        eventTimeText(event),
        event.locationLine().takeIf { it.isNotBlank() },
        if (event.isInProgress(now)) stringResource(R.string.calendar_in_progress) else null,
    ).joinToString(", ")

/**
 * The subtitle of a stack's list: "Lunedì 26 ottobre · 08:30–10:30" ("Monday 26 October ·
 * 08:30–10:30"), [day] in full then the real time [events] cover, a single time when they all fall
 * on one minute.
 */
@Composable
internal fun stackListSubtitle(day: LocalDate, events: List<CalendarEvent>): String {
    val span = spanOf(events)
    val range = when {
        span == null -> ""
        span.first == span.last -> clockTime(span.first)
        else -> "${clockTime(span.first)}–${clockTime(span.last)}"
    }
    val locale = LocalLocale.current.platformLocale
    return stringResource(R.string.calendar_stack_subtitle, longDayLabel(day, locale), range)
}

/** The app ships Italian and English only; anything else falls back to Italian, as its strings do. */
private fun formatLocale(locale: Locale): Locale =
    if (locale.language == Locale.ENGLISH.language) Locale.UK else Locale.ITALIAN

/**
 * "Lunedì 26 ottobre" / "Monday 26 October": weekday, day and month in full, the first letter
 * capitalised as it starts the line, as the web's list subtitle.
 */
fun longDayLabel(day: LocalDate, locale: Locale): String {
    val format = formatLocale(locale)
    return DateTimeFormatter.ofPattern("EEEE d MMMM", format).format(day)
        .replaceFirstChar { it.titlecase(format) }
}

/** "HH:MM" of a minute of the day; midnight at the end of the day reads 00:00, as on the web. */
fun clockTime(minute: Int): String = "%02d:%02d".format((minute / 60) % 24, minute % 60)
