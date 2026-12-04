package it.attendance100.mybicocca.ui.screen.calendar.subscreen.eventEditor

import android.text.format.DateFormat
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.DatePicker
import androidx.compose.material3.DatePickerDialog
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TimePicker
import androidx.compose.material3.rememberDatePickerState
import androidx.compose.material3.rememberTimePickerState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import it.attendance100.mybicocca.R
import it.attendance100.mybicocca.core.os.currentLocale
import it.attendance100.mybicocca.core.os.rememberHapticManager
import it.attendance100.mybicocca.domain.model.calendar.CalendarId
import it.attendance100.mybicocca.domain.model.calendar.CatalogCalendar
import it.attendance100.mybicocca.domain.model.calendar.CourseLink
import it.attendance100.mybicocca.ui.component.directory.SegmentedTile
import it.attendance100.mybicocca.ui.component.modal.SheetHeaderSpec
import it.attendance100.mybicocca.ui.component.modal.SheetLoadingIndicator
import it.attendance100.mybicocca.ui.screen.calendar.subscreen.calendars.CalendarDot
import it.attendance100.mybicocca.ui.screen.calendar.subscreen.calendars.EditorActions
import it.attendance100.mybicocca.ui.screen.calendar.subscreen.calendars.EditorSectionLabel
import it.attendance100.mybicocca.ui.screen.calendar.subscreen.calendars.displayName
import it.attendance100.mybicocca.ui.theme.LocalDarkTheme
import java.time.DayOfWeek
import java.time.Instant
import java.time.LocalDate
import java.time.LocalTime
import java.time.ZoneOffset
import java.time.format.DateTimeFormatter
import java.time.format.TextStyle

/** What the event editor's fields do; each one edits the draft. */
class EventEditorActions(
    val onTitleChange: (String) -> Unit = {},
    val onCalendarChange: (CalendarId) -> Unit = {},
    val onAllDayChange: (Boolean) -> Unit = {},
    val onStartChange: (LocalDate, LocalTime) -> Unit = { _, _ -> },
    val onEndChange: (LocalDate, LocalTime) -> Unit = { _, _ -> },
    val onRepeatChange: (RepeatPreset) -> Unit = {},
    val onToggleWeekday: (DayOfWeek) -> Unit = {},
    val onEndsChange: (RepeatEnd) -> Unit = {},
    val onUntilChange: (LocalDate) -> Unit = {},
    val onCountChange: (String) -> Unit = {},
    val onCourseChange: (CourseLink?) -> Unit = {},
    val onLocationChange: (String) -> Unit = {},
    val onNotesChange: (String) -> Unit = {},
    val onSave: () -> Unit = {},
)

/**
 * The editor of a personal event ([SheetRoute.EventEditor]): its title and calendar, when it
 * happens, how it repeats, the course it is about, where, and notes. Laid out as the calendar
 * editor is: fields and chips under section headings, the times in a connected group, Save at
 * the bottom in the brand colour.
 *
 * One occurrence of a series edited on its own keeps the series' calendar and does not repeat, so
 * those parts are left out. [calendars] are the student's calendars events can go in; with none,
 * saving creates "Personale".
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun EventEditorPage(
    state: EventEditorState?,
    calendars: List<CatalogCalendar.User>,
    courses: List<CourseLink>,
    actions: EventEditorActions,
) {
    if (state == null) {
        SheetLoadingIndicator(label = stringResource(R.string.common_loading), modifier = Modifier.fillMaxWidth().heightIn(min = 220.dp))
        return
    }
    val form = state.form
    val problems = state.problems
    val enabled = !state.saving
    val haptic = rememberHapticManager()
    Column(modifier = Modifier.fillMaxWidth().testTag(EventEditorTestTags.EDITOR)) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .weight(1f, fill = false)
                .verticalScroll(rememberScrollState()),
        ) {
            OutlinedTextField(
                value = form.title,
                onValueChange = actions.onTitleChange,
                enabled = enabled,
                singleLine = true,
                isError = problems.title != null && form.title != state.initial.title,
                label = { Text(stringResource(R.string.event_editor_title)) },
                supportingText = problems.title?.takeIf { form.title != state.initial.title }?.let {
                    {
                        Text(
                            when (it) {
                                TitleProblem.Required -> stringResource(R.string.event_editor_title_required)
                                TitleProblem.TooLong -> stringResource(R.string.calendars_editor_name_too_long, EVENT_TITLE_MAX)
                            },
                        )
                    }
                },
                shape = MaterialTheme.shapes.large,
                keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences, imeAction = ImeAction.Next),
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 16.dp)
                    .padding(top = 4.dp)
                    .testTag(EventEditorTestTags.TITLE_FIELD),
            )

            EditorSectionLabel(stringResource(R.string.event_editor_calendar))
            if (state.onlyOccurrence) {
                Note(stringResource(R.string.event_editor_only_calendar))
            } else {
                FlowRow(
                    modifier = Modifier.padding(horizontal = 24.dp),
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    if (calendars.isEmpty()) {
                        FilterChip(
                            selected = true,
                            onClick = {},
                            enabled = enabled,
                            label = { Text(stringResource(R.string.event_editor_personal_new)) },
                            modifier = Modifier.testTag(EventEditorTestTags.PERSONAL_NEW),
                        )
                    }
                    calendars.forEach { entry ->
                        FilterChip(
                            selected = form.calendarId == entry.id,
                            onClick = { haptic.tap(); actions.onCalendarChange(entry.id) },
                            enabled = enabled,
                            label = { Text(entry.displayName()) },
                            leadingIcon = { CalendarDot(entry) },
                            modifier = Modifier.testTag(EventEditorTestTags.calendar(entry.id)),
                        )
                    }
                }
            }

            EditorSectionLabel(stringResource(R.string.event_editor_when))
            WhenGroup(state = state, enabled = enabled, actions = actions)

            if (!state.onlyOccurrence) {
                EditorSectionLabel(stringResource(R.string.event_editor_repeat))
                RepeatPart(form = form, problems = problems, enabled = enabled, actions = actions)
            }

            EditorSectionLabel(stringResource(R.string.event_editor_course))
            FlowRow(
                modifier = Modifier.padding(horizontal = 24.dp),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                FilterChip(
                    selected = form.course == null,
                    onClick = { haptic.tap(); actions.onCourseChange(null) },
                    enabled = enabled,
                    label = { Text(stringResource(R.string.event_editor_no_course)) },
                    modifier = Modifier.testTag(EventEditorTestTags.NO_COURSE),
                )
                // The linked course stays offered even when it is no longer in the selection.
                val linked = form.course?.takeIf { course -> courses.none { it.activityCode == course.activityCode } }
                val offered = listOfNotNull(linked) + courses
                offered.forEach { course ->
                    FilterChip(
                        selected = form.course?.activityCode == course.activityCode,
                        onClick = { haptic.tap(); actions.onCourseChange(course) },
                        enabled = enabled,
                        label = { Text(course.name) },
                        modifier = Modifier.testTag(EventEditorTestTags.course(course.activityCode)),
                    )
                }
            }
            Note(stringResource(R.string.event_editor_course_hint), modifier = Modifier.padding(top = 4.dp))

            Spacer(Modifier.height(12.dp))
            OutlinedTextField(
                value = form.location,
                onValueChange = actions.onLocationChange,
                enabled = enabled,
                singleLine = true,
                label = { Text(stringResource(R.string.event_editor_location)) },
                shape = MaterialTheme.shapes.large,
                keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences, imeAction = ImeAction.Next),
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 16.dp)
                    .testTag(EventEditorTestTags.LOCATION),
            )
            Spacer(Modifier.height(8.dp))
            OutlinedTextField(
                value = form.notes,
                onValueChange = actions.onNotesChange,
                enabled = enabled,
                minLines = 3,
                maxLines = 8,
                label = { Text(stringResource(R.string.event_editor_notes)) },
                shape = MaterialTheme.shapes.large,
                keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences),
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 16.dp)
                    .testTag(EventEditorTestTags.NOTES),
            )
            Spacer(Modifier.height(8.dp))
        }
        EditorActions(
            saveLabel = stringResource(if (state.isNew) R.string.event_editor_create else R.string.calendars_save),
            deleteLabel = "",
            canSave = state.canSave,
            saving = state.saving,
            saveError = state.saveError,
            onSave = actions.onSave,
            onDelete = null,
        )
    }
}

/**
 * Header of the editor: what it does, over the day of a new event or of a copy, the series or the
 * one occurrence being changed.
 */
@Composable
fun eventEditorHeader(state: EventEditorState?, onBack: (() -> Unit)?): SheetHeaderSpec {
    val target = state?.target
    val title = stringResource(
        when {
            state?.duplicate == true -> R.string.event_editor_duplicate
            target == null || target == EditTarget.New -> R.string.event_editor_new
            else -> R.string.event_editor_edit
        },
    )
    val subtitle = when {
        state == null -> null
        target is EditTarget.Occurrence -> stringResource(R.string.event_editor_only_on, longDate(target.slotDate))
        target is EditTarget.Series && target.row.isRecurring -> stringResource(R.string.event_editor_whole_series)
        else -> longDate(state.form.startDate).replaceFirstChar { it.uppercase() }
    }
    return SheetHeaderSpec(title = title, subtitle = subtitle, onBack = onBack)
}

/** All day, then the start and the end, each a day and a time, in one connected group. */
@Composable
private fun WhenGroup(state: EventEditorState, enabled: Boolean, actions: EventEditorActions) {
    val form = state.form
    val haptic = rememberHapticManager()
    Column(
        modifier = Modifier.padding(horizontal = 16.dp),
        verticalArrangement = Arrangement.spacedBy(2.dp),
    ) {
        SegmentedTile(
            isFirst = true,
            isLast = false,
            title = stringResource(R.string.calendar_all_day),
            onClick = { actions.onAllDayChange(!form.allDay) },
            role = Role.Switch,
            enabled = enabled,
            trailing = {
                Switch(
                    checked = form.allDay,
                    onCheckedChange = { haptic.feather(); actions.onAllDayChange(it) },
                    enabled = enabled,
                    modifier = Modifier.testTag(EventEditorTestTags.ALL_DAY),
                )
            },
        )
        MomentTile(
            label = stringResource(R.string.event_editor_start),
            date = form.startDate,
            time = form.startTime.takeUnless { form.allDay },
            isLast = false,
            enabled = enabled,
            dateTag = EventEditorTestTags.START_DATE,
            timeTag = EventEditorTestTags.START_TIME,
            onChange = actions.onStartChange,
            fallbackTime = form.startTime,
        )
        MomentTile(
            label = stringResource(R.string.event_editor_end),
            date = form.endDate,
            time = form.endTime.takeUnless { form.allDay },
            isLast = true,
            enabled = enabled,
            dateTag = EventEditorTestTags.END_DATE,
            timeTag = EventEditorTestTags.END_TIME,
            onChange = actions.onEndChange,
            fallbackTime = form.endTime,
        )
    }
    AnimatedVisibility(visible = state.problems.endBeforeStart) {
        ErrorNote(stringResource(R.string.event_editor_end_before_start))
    }
}

/** One end of the event: its label, then the day and, unless all-day, the time, each opening a picker. */
@Composable
private fun MomentTile(
    label: String,
    date: LocalDate,
    time: LocalTime?,
    isLast: Boolean,
    enabled: Boolean,
    dateTag: String,
    timeTag: String,
    fallbackTime: LocalTime,
    onChange: (LocalDate, LocalTime) -> Unit,
) {
    var pickingDate by rememberSaveable { mutableStateOf(false) }
    var pickingTime by rememberSaveable { mutableStateOf(false) }
    SegmentedTile(
        isFirst = false,
        isLast = isLast,
        title = label,
        enabled = enabled,
        trailing = {
            Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                PickerPill(text = shortDate(date), enabled = enabled, onClick = { pickingDate = true }, modifier = Modifier.testTag(dateTag))
                if (time != null) {
                    PickerPill(text = time.text(), enabled = enabled, onClick = { pickingTime = true }, modifier = Modifier.testTag(timeTag))
                }
            }
        },
    )
    if (pickingDate) {
        DateDialog(initial = date, onDismiss = { pickingDate = false }) { picked ->
            pickingDate = false
            onChange(picked, time ?: fallbackTime)
        }
    }
    if (pickingTime && time != null) {
        TimeDialog(initial = time, onDismiss = { pickingTime = false }) { picked ->
            pickingTime = false
            onChange(date, picked)
        }
    }
}

/** How the event repeats: the presets, the weekdays of a weekly one, and when it stops. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun RepeatPart(form: EventForm, problems: EventProblems, enabled: Boolean, actions: EventEditorActions) {
    val haptic = rememberHapticManager()
    val presets = RepeatPreset.entries.filter { it != RepeatPreset.CUSTOM || form.custom != null }
    FlowRow(
        modifier = Modifier.padding(horizontal = 24.dp),
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        presets.forEach { preset ->
            FilterChip(
                selected = form.repeat == preset,
                onClick = { haptic.tap(); actions.onRepeatChange(preset) },
                enabled = enabled,
                label = { Text(stringResource(preset.labelRes())) },
                modifier = Modifier.testTag(EventEditorTestTags.repeat(preset)),
            )
        }
    }
    if (form.repeat == RepeatPreset.NONE) return

    if (form.repeat == RepeatPreset.WEEKLY || form.repeat == RepeatPreset.BIWEEKLY) {
        SubLabel(stringResource(R.string.event_editor_weekdays))
        WeekdayPicker(selected = form.weekdays + form.startDate.dayOfWeek, enabled = enabled, onToggle = actions.onToggleWeekday)
    }

    SubLabel(stringResource(R.string.event_editor_repeat_end))
    FlowRow(
        modifier = Modifier.padding(horizontal = 24.dp),
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        RepeatEnd.entries.forEach { end ->
            FilterChip(
                selected = form.ends == end,
                onClick = { haptic.tap(); actions.onEndsChange(end) },
                enabled = enabled,
                label = { Text(stringResource(end.labelRes())) },
                modifier = Modifier.testTag(EventEditorTestTags.repeatEnd(end)),
            )
        }
    }
    when (form.ends) {
        RepeatEnd.NEVER -> Unit
        RepeatEnd.UNTIL -> {
            var picking by rememberSaveable { mutableStateOf(false) }
            Spacer(Modifier.height(8.dp))
            SegmentedTile(
                isFirst = true,
                isLast = true,
                title = stringResource(R.string.event_editor_until),
                enabled = enabled,
                trailing = {
                    PickerPill(
                        text = shortDate(form.until),
                        enabled = enabled,
                        onClick = { picking = true },
                        modifier = Modifier.testTag(EventEditorTestTags.UNTIL),
                    )
                },
                modifier = Modifier.padding(horizontal = 16.dp),
            )
            AnimatedVisibility(visible = problems.untilBeforeStart) {
                ErrorNote(stringResource(R.string.event_editor_until_before_start))
            }
            if (picking) {
                DateDialog(initial = form.until, onDismiss = { picking = false }) {
                    picking = false
                    actions.onUntilChange(it)
                }
            }
        }
        RepeatEnd.COUNT -> {
            Spacer(Modifier.height(8.dp))
            OutlinedTextField(
                value = form.count,
                onValueChange = actions.onCountChange,
                enabled = enabled,
                singleLine = true,
                isError = problems.countInvalid,
                label = { Text(stringResource(R.string.event_editor_count)) },
                supportingText = if (problems.countInvalid) {
                    { Text(stringResource(R.string.event_editor_count_invalid, EVENT_COUNT_MAX)) }
                } else {
                    null
                },
                shape = MaterialTheme.shapes.large,
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number, imeAction = ImeAction.Done),
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 16.dp)
                    .testTag(EventEditorTestTags.COUNT),
            )
        }
    }
}

/** The seven days of the week as round toggles, Monday first, in the brand colour when picked. */
@Composable
private fun WeekdayPicker(selected: Set<DayOfWeek>, enabled: Boolean, onToggle: (DayOfWeek) -> Unit) {
    val scheme = MaterialTheme.colorScheme
    val dark = LocalDarkTheme.current
    val brandBg = if (dark) scheme.primaryContainer else scheme.primary
    val brandFg = if (dark) scheme.onPrimaryContainer else scheme.onPrimary
    val locale = currentLocale()
    val haptic = rememberHapticManager()
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .padding(horizontal = 24.dp),
        horizontalArrangement = Arrangement.SpaceBetween,
    ) {
        DayOfWeek.entries.forEach { day ->
            val on = day in selected
            val name = day.getDisplayName(TextStyle.FULL_STANDALONE, locale)
            Box(
                modifier = Modifier
                    .size(40.dp)
                    .clip(CircleShape)
                    .background(if (on) brandBg else scheme.surfaceContainerHighest)
                    .toggleable(value = on, enabled = enabled, role = Role.Checkbox) { haptic.tap(); onToggle(day) }
                    .semantics { contentDescription = name },
                contentAlignment = Alignment.Center,
            ) {
                Text(
                    text = day.getDisplayName(TextStyle.NARROW_STANDALONE, locale).uppercase(locale),
                    style = MaterialTheme.typography.labelLarge,
                    fontWeight = FontWeight.SemiBold,
                    color = if (on) brandFg else scheme.onSurfaceVariant,
                )
            }
        }
    }
}

/** A day or a time shown as a tonal pill that opens its picker. */
@Composable
private fun PickerPill(text: String, enabled: Boolean, onClick: () -> Unit, modifier: Modifier = Modifier) {
    val haptic = rememberHapticManager()
    Surface(
        onClick = { haptic.tap(); onClick() },
        enabled = enabled,
        shape = CircleShape,
        color = MaterialTheme.colorScheme.surfaceContainerHighest,
        contentColor = MaterialTheme.colorScheme.onSurface,
        modifier = modifier,
    ) {
        Text(
            text = text,
            style = MaterialTheme.typography.labelLarge,
            fontWeight = FontWeight.SemiBold,
            modifier = Modifier.padding(horizontal = 14.dp, vertical = 10.dp),
        )
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun DateDialog(initial: LocalDate, onDismiss: () -> Unit, onConfirm: (LocalDate) -> Unit) {
    val haptic = rememberHapticManager()
    // The picker counts days in UTC milliseconds.
    val state = rememberDatePickerState(initialSelectedDateMillis = initial.atStartOfDay(ZoneOffset.UTC).toInstant().toEpochMilli())
    DatePickerDialog(
        onDismissRequest = onDismiss,
        confirmButton = {
            TextButton(onClick = {
                haptic.tap()
                state.selectedDateMillis?.let { onConfirm(Instant.ofEpochMilli(it).atZone(ZoneOffset.UTC).toLocalDate()) } ?: onDismiss()
            }) { Text(stringResource(R.string.common_confirm)) }
        },
        dismissButton = {
            TextButton(onClick = { haptic.tap(); onDismiss() }) { Text(stringResource(R.string.common_cancel)) }
        },
    ) {
        DatePicker(state = state)
    }
}

/** Picks a time, in the phone's 12 or 24 hour clock, as the canteen reminder does. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun TimeDialog(initial: LocalTime, onDismiss: () -> Unit, onConfirm: (LocalTime) -> Unit) {
    val context = LocalContext.current
    val state = rememberTimePickerState(
        initialHour = initial.hour,
        initialMinute = initial.minute,
        is24Hour = DateFormat.is24HourFormat(context),
    )
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(stringResource(R.string.event_editor_pick_time)) },
        text = { TimePicker(state = state) },
        confirmButton = {
            TextButton(onClick = { onConfirm(LocalTime.of(state.hour, state.minute)) }) { Text(stringResource(R.string.common_confirm)) }
        },
        dismissButton = {
            TextButton(onClick = onDismiss) { Text(stringResource(R.string.common_cancel)) }
        },
    )
}

@Composable
private fun SubLabel(text: String) {
    Text(
        text = text,
        style = MaterialTheme.typography.labelLarge,
        color = MaterialTheme.colorScheme.onSurfaceVariant,
        modifier = Modifier.padding(start = 24.dp, end = 24.dp, top = 14.dp, bottom = 8.dp),
    )
}

@Composable
private fun Note(text: String, modifier: Modifier = Modifier) {
    Text(
        text = text,
        style = MaterialTheme.typography.bodyMedium,
        color = MaterialTheme.colorScheme.onSurfaceVariant,
        modifier = modifier.padding(horizontal = 24.dp),
    )
}

@Composable
private fun ErrorNote(text: String) {
    Text(
        text = text,
        style = MaterialTheme.typography.bodySmall,
        color = MaterialTheme.colorScheme.error,
        modifier = Modifier.padding(start = 32.dp, end = 24.dp, top = 6.dp),
    )
}

private fun RepeatPreset.labelRes(): Int = when (this) {
    RepeatPreset.NONE -> R.string.event_repeat_none
    RepeatPreset.DAILY -> R.string.event_repeat_daily
    RepeatPreset.WEEKLY -> R.string.event_repeat_weekly
    RepeatPreset.BIWEEKLY -> R.string.event_repeat_biweekly
    RepeatPreset.MONTHLY -> R.string.event_repeat_monthly
    RepeatPreset.YEARLY -> R.string.event_repeat_yearly
    RepeatPreset.CUSTOM -> R.string.event_repeat_custom
}

private fun RepeatEnd.labelRes(): Int = when (this) {
    RepeatEnd.NEVER -> R.string.event_repeat_end_never
    RepeatEnd.UNTIL -> R.string.event_repeat_end_until
    RepeatEnd.COUNT -> R.string.event_repeat_end_count
}

@Composable
private fun shortDate(date: LocalDate): String =
    date.format(DateTimeFormatter.ofPattern("EEE d MMM", currentLocale())).replaceFirstChar { it.uppercase() }

/** "giovedì 18 giugno", for the header and the scope page. */
@Composable
internal fun longDate(date: LocalDate): String = date.format(DateTimeFormatter.ofPattern("EEEE d MMMM", currentLocale()))

private fun LocalTime.text(): String = "%02d:%02d".format(hour, minute)
