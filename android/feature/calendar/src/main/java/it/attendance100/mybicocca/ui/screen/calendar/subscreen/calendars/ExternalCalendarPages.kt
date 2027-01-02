package it.attendance100.mybicocca.ui.screen.calendar.subscreen.calendars

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.unit.dp
import it.attendance100.mybicocca.core.resources.R
import it.attendance100.mybicocca.core.os.rememberHapticManager
import it.attendance100.mybicocca.domain.model.calendar.CalendarColorKey
import it.attendance100.mybicocca.domain.model.calendar.CalendarLayer
import it.attendance100.mybicocca.domain.model.calendar.ExternalCalendar
import it.attendance100.mybicocca.domain.model.calendar.ExternalCalendarDefinition
import it.attendance100.mybicocca.domain.model.calendar.SystemCalendar
import it.attendance100.mybicocca.ui.component.input.accentFieldColors
import it.attendance100.mybicocca.ui.component.modal.SheetHeaderSpec
import it.attendance100.mybicocca.ui.screen.calendar.theme.LocalEventPalette
import it.attendance100.mybicocca.ui.theme.accentText

/** Header of a source's page: the source over the calendar group it is in. */
@Composable
fun layerEditorHeader(layer: CalendarLayer?, groupName: String?): SheetHeaderSpec = SheetHeaderSpec(
    title = layer?.displayName() ?: stringResource(R.string.calendars_title),
    subtitle = groupName,
)

/**
 * A source's colour, picked from the pool or left to its default: the course colours for lessons,
 * the feed's own swatch otherwise. Exams keep their red.
 */
@Composable
fun LayerEditorPage(
    layer: CalendarLayer,
    onColorChange: (CalendarColorKey?) -> Unit,
) {
    val palette = LocalEventPalette.current
    val recolorable = SystemCalendar.of(layer.source).recolorable
    Column(
        modifier = Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(horizontal = 24.dp)
            .padding(bottom = 32.dp)
            .testTag(CalendarsTestTags.LAYER_EDITOR),
    ) {
        Text(
            text = stringResource(R.string.calendars_editor_color),
            style = MaterialTheme.typography.titleSmall,
            color = MaterialTheme.colorScheme.accentText(),
        )
        Spacer(Modifier.height(12.dp))
        if (recolorable) {
            ColorSwatchPicker(
                selected = layer.colorKey,
                defaultLabel = stringResource(
                    if (SystemCalendar.of(layer.source).hashesCourses) R.string.calendars_course_colors else R.string.calendars_color_default,
                ),
                defaultSwatch = palette.defaultSwatchOf(layer.source),
                onSelect = onColorChange,
            )
        } else {
            Text(
                text = stringResource(R.string.calendars_editor_exam_color),
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
    }
}

/** An external calendar's name (and optional relationship label for imported calendars), saved below. */
@Composable
fun ExternalCalendarRenamePage(
    name: String,
    label: String? = null,
    showLabel: Boolean = false,
    onSave: (String, String?) -> Unit,
) {
    val haptic = rememberHapticManager()
    var draft by rememberSaveable(name) { mutableStateOf(name) }
    var draftLabel by rememberSaveable(label) { mutableStateOf(label.orEmpty()) }
    val problem = nameProblem(draft)
    val normalizedLabel = draftLabel.trim().takeIf { it.isNotEmpty() }
    val changed = draft.trim() != name || (showLabel && normalizedLabel != label)
    Column(
        modifier = Modifier
            .fillMaxSize()
            .padding(horizontal = 24.dp)
            .padding(bottom = 24.dp),
    ) {
        Column(
            modifier = Modifier
                .weight(1f)
                .fillMaxWidth()
                .verticalScroll(rememberScrollState()),
        ) {
            OutlinedTextField(
                value = draft,
                onValueChange = { draft = it.take(ExternalCalendarDefinition.NAME_MAX + 20) },
                label = { Text(stringResource(R.string.calendars_editor_name)) },
                singleLine = true,
                isError = problem == NameProblem.TooLong,
                supportingText = when (problem) {
                    NameProblem.TooLong -> ({ Text(stringResource(R.string.calendars_editor_name_too_long, ExternalCalendarDefinition.NAME_MAX)) })
                    else -> null
                },
                keyboardOptions = KeyboardOptions(
                    capitalization = KeyboardCapitalization.Words,
                    imeAction = if (showLabel) ImeAction.Next else ImeAction.Done,
                ),
                modifier = Modifier
                    .fillMaxWidth()
                    .testTag(CalendarsTestTags.NAME_FIELD),
                colors = accentFieldColors(),
            )
            if (showLabel) {
                Spacer(Modifier.height(12.dp))
                OutlinedTextField(
                    value = draftLabel,
                    onValueChange = { draftLabel = it.take(ExternalCalendar.LABEL_MAX) },
                    label = { Text(stringResource(R.string.calendars_editor_label)) },
                    placeholder = { Text(stringResource(R.string.calendars_editor_label_placeholder)) },
                    singleLine = true,
                    keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences, imeAction = ImeAction.Done),
                    modifier = Modifier
                        .fillMaxWidth()
                        .testTag(CalendarsTestTags.LABEL_FIELD),
                    colors = accentFieldColors(),
                )
            }
        }
        Spacer(Modifier.height(16.dp))
        Button(
            onClick = { haptic.tap(); onSave(draft.trim(), normalizedLabel) },
            enabled = problem == null && changed,
            modifier = Modifier
                .fillMaxWidth()
                .height(52.dp)
                .testTag(CalendarsTestTags.SAVE),
        ) {
            Text(stringResource(R.string.calendars_save))
        }
    }
}
