package it.attendance100.mybicocca.ui.screen.calendar.subscreen.calendars

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.foundation.layout.Arrangement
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
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Delete
import androidx.compose.material.icons.outlined.EditCalendar
import androidx.compose.material.icons.outlined.ErrorOutline
import androidx.compose.material.icons.rounded.ChevronRight
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.LoadingIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.unit.dp
import it.attendance100.mybicocca.R
import it.attendance100.mybicocca.core.os.rememberHapticManager
import it.attendance100.mybicocca.domain.model.calendar.CalendarColorKey
import it.attendance100.mybicocca.domain.model.calendar.CalendarFolder
import it.attendance100.mybicocca.domain.model.calendar.CatalogCalendar
import it.attendance100.mybicocca.domain.model.calendar.SystemCalendar
import it.attendance100.mybicocca.ui.component.button.ConnectedButtonPair
import it.attendance100.mybicocca.ui.component.button.ConnectedButtonPairDefaults
import it.attendance100.mybicocca.ui.component.button.PairButtonLabel
import it.attendance100.mybicocca.ui.component.directory.SegmentedIconChip
import it.attendance100.mybicocca.ui.component.directory.SegmentedTile
import it.attendance100.mybicocca.ui.component.modal.SheetHeaderSpec
import it.attendance100.mybicocca.ui.component.modal.SheetLoadingIndicator
import it.attendance100.mybicocca.ui.screen.calendar.theme.LocalEventPalette
import it.attendance100.mybicocca.ui.theme.LocalDarkTheme

/**
 * A calendar's page in the Calendari sheet ([SheetRoute.CalendarEditor]): the name of a calendar of
 * the student's, the colour and the folder of any. A university calendar keeps its name, says it
 * fills itself, and the lessons' one leads to "Gestisci corsi". Exams stay red.
 *
 * Edits stay in a draft until saved; the delete button sits beside Save on a calendar that can be
 * deleted. [entry] is null while creating one.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun CalendarEditorPage(
    state: CalendarEditorState?,
    entry: CatalogCalendar?,
    folders: List<CalendarFolder>,
    onNameChange: (String) -> Unit,
    onColorChange: (CalendarColorKey?) -> Unit,
    onFolderChange: (String?) -> Unit,
    onManageCourses: () -> Unit,
    onDelete: () -> Unit,
    onSave: () -> Unit,
) {
    if (state == null) {
        SheetLoadingIndicator(label = stringResource(R.string.calendars_subtitle_loading), modifier = Modifier.fillMaxWidth().heightIn(min = 220.dp))
        return
    }
    val system = (entry as? CatalogCalendar.System)?.calendar
    val haptic = rememberHapticManager()
    Column(modifier = Modifier.fillMaxWidth().testTag(CalendarsTestTags.EDITOR)) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .weight(1f, fill = false)
                .verticalScroll(rememberScrollState()),
        ) {
            if (system != null) {
                Note(stringResource(R.string.calendars_editor_system))
            } else {
                // A read-only calendar of the student's, of a kind a newer app wrote, shows its name as it is.
                NameField(
                    value = state.draft.name,
                    problem = state.nameProblem.takeIf { state.draft.name != state.initial.name },
                    enabled = !state.saving && state.nameEditable,
                    onValueChange = onNameChange,
                )
            }

            EditorSectionLabel(stringResource(R.string.calendars_editor_color))
            if (state.recolorable) {
                ColorSwatchPicker(
                    selected = state.draft.colorKey,
                    defaultLabel = stringResource(
                        if (system == null || system == SystemCalendar.LESSONS) R.string.calendars_course_colors
                        else R.string.calendars_color_default,
                    ),
                    defaultSwatch = LocalEventPalette.current.defaultSwatchOf(system),
                    onSelect = onColorChange,
                    enabled = !state.saving,
                    modifier = Modifier.padding(horizontal = 24.dp),
                )
            } else {
                Note(stringResource(R.string.calendars_editor_exam_color))
            }

            EditorSectionLabel(stringResource(R.string.calendars_editor_folder))
            FlowRow(
                modifier = Modifier.padding(horizontal = 24.dp),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                FolderChip(
                    label = stringResource(R.string.calendars_editor_no_folder),
                    selected = state.draft.folderId == null,
                    enabled = !state.saving,
                    onClick = { haptic.tap(); onFolderChange(null) },
                    modifier = Modifier.testTag(CalendarsTestTags.folderOption(null)),
                )
                folders.forEach { folder ->
                    FolderChip(
                        label = folder.name,
                        selected = state.draft.folderId == folder.id,
                        enabled = !state.saving,
                        onClick = { haptic.tap(); onFolderChange(folder.id) },
                        modifier = Modifier.testTag(CalendarsTestTags.folderOption(folder.id)),
                    )
                }
            }

            if (system == SystemCalendar.LESSONS) {
                Spacer(Modifier.height(16.dp))
                SegmentedTile(
                    isFirst = true,
                    isLast = true,
                    title = stringResource(R.string.manage_courses_title),
                    subtitle = stringResource(R.string.calendars_manage_courses_subtitle),
                    onClick = onManageCourses,
                    leading = {
                        SegmentedIconChip(
                            icon = Icons.Outlined.EditCalendar,
                            container = MaterialTheme.colorScheme.primaryContainer,
                            onContainer = MaterialTheme.colorScheme.onPrimaryContainer,
                        )
                    },
                    trailing = {
                        Spacer(Modifier.width(6.dp))
                        Icon(
                            imageVector = Icons.Rounded.ChevronRight,
                            contentDescription = null,
                            tint = MaterialTheme.colorScheme.onSurfaceVariant.copy(alpha = 0.7f),
                            modifier = Modifier.size(22.dp),
                        )
                    },
                    modifier = Modifier
                        .padding(horizontal = 16.dp)
                        .testTag(CalendarsTestTags.MANAGE_COURSES),
                )
            }
            Spacer(Modifier.height(8.dp))
        }
        EditorActions(
            saveLabel = stringResource(if (state.isNew) R.string.calendars_create_calendar else R.string.calendars_save),
            deleteLabel = stringResource(R.string.calendars_delete_calendar),
            canSave = state.canSave,
            saving = state.saving,
            saveError = state.saveError,
            onSave = onSave,
            onDelete = onDelete.takeIf { !state.isNew && entry is CatalogCalendar.User && entry.isEditable },
        )
    }
}

/** Header of a calendar's page: its name over what kind of calendar it is. */
@Composable
fun calendarEditorHeader(entry: CatalogCalendar?, isNew: Boolean, onBack: (() -> Unit)?): SheetHeaderSpec = when {
    isNew || entry == null -> SheetHeaderSpec(
        title = stringResource(R.string.calendars_new_calendar),
        subtitle = stringResource(R.string.calendars_new_calendar_subtitle),
        onBack = onBack,
    )
    else -> SheetHeaderSpec(
        title = entry.displayName(),
        subtitle = stringResource(
            when {
                entry is CatalogCalendar.System -> R.string.calendars_kind_university
                !entry.isEditable -> R.string.calendars_read_only
                else -> R.string.calendars_kind_personal
            },
        ),
        onBack = onBack,
    )
}

@Composable
internal fun NameField(
    value: String,
    problem: NameProblem?,
    enabled: Boolean,
    onValueChange: (String) -> Unit,
) {
    OutlinedTextField(
        value = value,
        onValueChange = onValueChange,
        enabled = enabled,
        singleLine = true,
        isError = problem != null,
        label = { Text(stringResource(R.string.calendars_editor_name)) },
        supportingText = problem?.let {
            {
                Text(
                    when (it) {
                        NameProblem.Required -> stringResource(R.string.calendars_editor_name_required)
                        NameProblem.TooLong -> stringResource(R.string.calendars_editor_name_too_long, CALENDAR_NAME_MAX)
                    },
                )
            }
        },
        shape = MaterialTheme.shapes.large,
        keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences, imeAction = ImeAction.Done),
        modifier = Modifier
            .fillMaxWidth()
            .padding(horizontal = 16.dp)
            .padding(top = 4.dp)
            .testTag(CalendarsTestTags.NAME_FIELD),
    )
}

/** A part's heading inside an editor, in the style of the sheet's section headings. */
@Composable
internal fun EditorSectionLabel(text: String) {
    Text(
        text = text,
        style = MaterialTheme.typography.titleSmall,
        fontWeight = FontWeight.SemiBold,
        color = MaterialTheme.colorScheme.primary,
        modifier = Modifier
            .padding(start = 24.dp, end = 24.dp, top = 20.dp, bottom = 10.dp)
            .semantics { heading() },
    )
}

@Composable
private fun Note(text: String) {
    Text(
        text = text,
        style = MaterialTheme.typography.bodyMedium,
        color = MaterialTheme.colorScheme.onSurfaceVariant,
        modifier = Modifier.padding(horizontal = 24.dp),
    )
}

@Composable
private fun FolderChip(label: String, selected: Boolean, enabled: Boolean, onClick: () -> Unit, modifier: Modifier = Modifier) {
    FilterChip(
        selected = selected,
        onClick = onClick,
        enabled = enabled,
        label = { Text(label) },
        modifier = modifier,
    )
}

/**
 * The editor's bottom bar: Save in the brand colour, with Delete joined to it on an item that can
 * be deleted, under the reason the last save failed when one did. Saving is local, so it does not
 * wait for the network.
 */
@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
internal fun EditorActions(
    saveLabel: String,
    deleteLabel: String,
    canSave: Boolean,
    saving: Boolean,
    saveError: Throwable?,
    onSave: () -> Unit,
    onDelete: (() -> Unit)?,
) {
    val scheme = MaterialTheme.colorScheme
    val dark = LocalDarkTheme.current
    val brandFg = if (dark) scheme.onPrimaryContainer else scheme.onPrimary
    val haptic = rememberHapticManager()
    Column(modifier = Modifier.fillMaxWidth()) {
        AnimatedVisibility(visible = saveError != null) {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 24.dp)
                    .padding(top = 8.dp)
                    .semantics { liveRegion = LiveRegionMode.Polite }
                    .testTag(CalendarsTestTags.SAVE_ERROR),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                Icon(Icons.Outlined.ErrorOutline, contentDescription = null, tint = scheme.error, modifier = Modifier.size(18.dp))
                Text(
                    text = stringResource(R.string.calendars_save_failed),
                    style = MaterialTheme.typography.labelLarge,
                    color = scheme.error,
                )
            }
        }
        val saveContent: @Composable () -> Unit = {
            if (saving) {
                LoadingIndicator(modifier = Modifier.size(24.dp), color = brandFg)
            } else {
                Text(text = saveLabel, fontWeight = FontWeight.SemiBold)
            }
        }
        val barModifier = Modifier.padding(start = 16.dp, end = 16.dp, top = 12.dp, bottom = 24.dp)
        if (onDelete != null) {
            ConnectedButtonPair(
                secondary = { PairButtonLabel(deleteLabel, Icons.Outlined.Delete) },
                onSecondary = onDelete,
                secondaryEnabled = !saving,
                secondaryColors = ConnectedButtonPairDefaults.destructiveColors(),
                primary = { saveContent() },
                onPrimary = onSave,
                // Stays filled while saving, so the spinner does not sit on a dimmed button.
                primaryEnabled = canSave || saving,
                modifier = barModifier,
            )
        } else {
            Button(
                onClick = { haptic.tap(); onSave() },
                enabled = canSave || saving,
                shapes = ButtonDefaults.shapes(),
                colors = ConnectedButtonPairDefaults.primaryColors(),
                modifier = barModifier
                    .fillMaxWidth()
                    .height(56.dp)
                    .testTag(CalendarsTestTags.SAVE),
            ) { saveContent() }
        }
    }
}
