package it.attendance100.mybicocca.ui.screen.calendar.subscreen.calendarImport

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
import androidx.compose.material.icons.outlined.Archive
import androidx.compose.material.icons.outlined.ErrorOutline
import androidx.compose.material.icons.outlined.Event
import androidx.compose.material.icons.outlined.Info
import androidx.compose.material.icons.rounded.Add
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LoadingIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.RadioButton
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import it.attendance100.mybicocca.R
import it.attendance100.mybicocca.core.os.currentLocale
import it.attendance100.mybicocca.core.os.rememberHapticManager
import it.attendance100.mybicocca.domain.model.calendar.BundleImportMode
import it.attendance100.mybicocca.domain.model.calendar.BundlePreview
import it.attendance100.mybicocca.domain.model.calendar.BundlePurpose
import it.attendance100.mybicocca.domain.model.calendar.CalendarCatalog
import it.attendance100.mybicocca.domain.model.calendar.CalendarColorKey
import it.attendance100.mybicocca.domain.model.calendar.CalendarId
import it.attendance100.mybicocca.domain.model.calendar.ImportPlan
import it.attendance100.mybicocca.domain.model.calendar.ImportWarningCode
import it.attendance100.mybicocca.ui.component.button.ConnectedButtonPair
import it.attendance100.mybicocca.ui.component.button.PairButtonLabel
import it.attendance100.mybicocca.ui.component.directory.SegmentedIconChip
import it.attendance100.mybicocca.ui.component.directory.SegmentedTile
import it.attendance100.mybicocca.ui.component.modal.SheetHeaderSpec
import it.attendance100.mybicocca.ui.component.modal.SheetLoadingIndicator
import it.attendance100.mybicocca.ui.screen.calendar.subscreen.calendars.CalendarDot
import it.attendance100.mybicocca.ui.screen.calendar.subscreen.calendars.ColorSwatchPicker
import it.attendance100.mybicocca.ui.screen.calendar.subscreen.calendars.EditorSectionLabel
import it.attendance100.mybicocca.ui.screen.calendar.subscreen.calendars.displayName
import it.attendance100.mybicocca.ui.theme.LocalDarkTheme
import java.time.LocalDate
import java.time.ZoneId
import java.time.format.DateTimeFormatter

/** What the import page's controls do. */
class CalendarImportActions(
    val onAddFiles: () -> Unit = {},
    val onRemove: (String) -> Unit = {},
    val onTargetChange: (String, CalendarId?) -> Unit = { _, _ -> },
    val onNameChange: (String, String) -> Unit = { _, _ -> },
    val onColorChange: (String, CalendarColorKey?) -> Unit = { _, _ -> },
    val onFolderChange: (String, String?) -> Unit = { _, _ -> },
    val onKeepDuplicatesChange: (String, Boolean) -> Unit = { _, _ -> },
    val onModeChange: (String, BundleImportMode) -> Unit = { _, _ -> },
    val onApplySystemChange: (String, Boolean) -> Unit = { _, _ -> },
    val onImport: () -> Unit = {},
)

/**
 * The import of calendar files ([SheetRoute.CalendarImport]): each file picked with what importing
 * it would do, before anything is written. An iCalendar file shows how many events it adds and
 * updates, which it leaves out and why, and the calendar it goes into, a new one named and
 * coloured after the file unless a calendar was made from it before. A MyBicocca file shows what
 * it holds and, for a backup, whether it is restored or copied. Laid out as the calendar editor:
 * sections under headings, the figures in connected groups, the action at the bottom.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun CalendarImportPage(
    state: CalendarImportState?,
    catalog: CalendarCatalog?,
    actions: CalendarImportActions,
) {
    if (state == null || catalog == null) {
        SheetLoadingIndicator(label = stringResource(R.string.calendars_import_reading), modifier = Modifier.fillMaxWidth().heightIn(min = 220.dp))
        return
    }
    val enabled = !state.importing
    Column(modifier = Modifier.fillMaxWidth().testTag(CalendarImportTestTags.PAGE)) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .weight(1f, fill = false)
                .verticalScroll(rememberScrollState()),
        ) {
            if (state.files.isEmpty() && !state.reading) {
                Note(stringResource(R.string.calendars_import_hint), modifier = Modifier.padding(top = 4.dp, bottom = 8.dp))
            }
            state.files.forEachIndexed { index, file ->
                if (index > 0) Spacer(Modifier.height(20.dp))
                FileSection(file = file, catalog = catalog, enabled = enabled, actions = actions)
            }
            if (state.reading) {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(horizontal = 24.dp, vertical = 16.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(12.dp),
                ) {
                    @OptIn(ExperimentalMaterial3ExpressiveApi::class)
                    LoadingIndicator(modifier = Modifier.size(28.dp))
                    Text(
                        text = stringResource(R.string.calendars_import_reading),
                        style = MaterialTheme.typography.bodyMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
            }
            Spacer(Modifier.height(8.dp))
        }
        ImportActions(state = state, actions = actions)
    }
}

/** Header of the import: its title over how many files it holds. */
@Composable
fun calendarImportHeader(state: CalendarImportState?): SheetHeaderSpec = SheetHeaderSpec(
    title = stringResource(R.string.calendars_import_title),
    subtitle = state?.files?.size?.takeIf { it > 0 }?.let { pluralStringResource(R.plurals.calendars_import_files, it, it) }
        ?: stringResource(R.string.calendars_import_description),
)

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun FileSection(file: ImportFileState, catalog: CalendarCatalog, enabled: Boolean, actions: CalendarImportActions) {
    val problem = file.problem
    Column(modifier = Modifier.fillMaxWidth().testTag(CalendarImportTestTags.file(file.name))) {
        FileHeader(file = file, enabled = enabled, onRemove = { actions.onRemove(file.key) })
        when {
            problem != null -> ErrorNote(problem.text())
            file.content is ImportContent.Ics -> {
                val plan = file.plan
                if (plan == null) Loading() else IcsPreview(file, plan, catalog, enabled, actions)
            }
            file.content is ImportContent.Bundle -> {
                val bundle = file.bundle as? BundlePreview.Ready
                if (bundle == null) Loading() else BundlePreviewPart(file, bundle, enabled, actions)
            }
        }
    }
}

/** The file's name over what kind of file it is and the days it covers, with the button that drops it. */
@Composable
private fun FileHeader(file: ImportFileState, enabled: Boolean, onRemove: () -> Unit) {
    val scheme = MaterialTheme.colorScheme
    val haptic = rememberHapticManager()
    val problem = file.problem != null
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .padding(start = 16.dp, end = 8.dp, top = 4.dp, bottom = 4.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        SegmentedIconChip(
            icon = when {
                problem -> Icons.Outlined.ErrorOutline
                file.content is ImportContent.Bundle -> Icons.Outlined.Archive
                else -> Icons.Outlined.Event
            },
            container = if (problem) scheme.errorContainer else scheme.primaryContainer,
            onContainer = if (problem) scheme.onErrorContainer else scheme.onPrimaryContainer,
        )
        Spacer(Modifier.width(14.dp))
        Column(modifier = Modifier.weight(1f)) {
            Text(
                text = file.name,
                style = MaterialTheme.typography.titleMedium,
                fontWeight = FontWeight.SemiBold,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            listOfNotNull(file.kindLabel(), file.detail()).filter { it.isNotBlank() }.forEach { line ->
                Text(
                    text = line,
                    style = MaterialTheme.typography.bodySmall,
                    color = scheme.onSurfaceVariant,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
        }
        IconButton(
            onClick = { haptic.tap(); onRemove() },
            enabled = enabled,
            modifier = Modifier.testTag(CalendarImportTestTags.remove(file.name)),
        ) {
            Icon(
                imageVector = Icons.Rounded.Close,
                contentDescription = stringResource(R.string.calendars_import_remove, file.name),
                tint = scheme.onSurfaceVariant,
            )
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun IcsPreview(file: ImportFileState, plan: ImportPlan, catalog: CalendarCatalog, enabled: Boolean, actions: CalendarImportActions) {
    val haptic = rememberHapticManager()
    val listed = plan.inserts.isNotEmpty() || plan.updates.isNotEmpty() || plan.unchanged > 0 || plan.duplicates.isNotEmpty() || plan.stale > 0
    val skipped = listOf(
        stringResource(R.string.calendars_import_skip_duplicates) to plan.duplicates.size,
        stringResource(R.string.calendars_import_skip_university) to plan.skipped.systemEvents,
        stringResource(R.string.calendars_import_skip_cancelled) to plan.skipped.cancelled,
        stringResource(R.string.calendars_import_skip_older) to plan.stale,
        stringResource(R.string.calendars_import_skip_malformed) to plan.skipped.malformed,
        stringResource(R.string.calendars_import_skip_alarms) to plan.skipped.alarms,
        stringResource(R.string.calendars_import_skip_unsupported) to plan.skipped.unsupportedComponents,
    ).filter { it.second > 0 }
    if (listed) {
        Spacer(Modifier.height(8.dp))
        Figures(
            rows = listOfNotNull(
                stringResource(R.string.calendars_import_new) to plan.inserts.count { it.seriesId == null },
                plan.updates.count { it.seriesId == null }.takeIf { it > 0 }?.let { stringResource(R.string.calendars_import_updated) to it },
                plan.unchanged.takeIf { it > 0 }?.let { stringResource(R.string.calendars_import_unchanged) to it },
            ),
        )
    }
    if (skipped.isNotEmpty()) {
        EditorSectionLabel(stringResource(R.string.calendars_import_skipped))
        Figures(rows = skipped)
    }
    // Nothing in the file is the student's to import: lessons it repeats, reminders, to-dos.
    if (!listed) {
        Note(stringResource(R.string.calendars_import_no_events), modifier = Modifier.padding(top = if (skipped.isEmpty()) 8.dp else 12.dp))
        return
    }
    if (plan.duplicates.isNotEmpty() || file.keepDuplicates) {
        Spacer(Modifier.height(8.dp))
        SegmentedTile(
            isFirst = true,
            isLast = true,
            title = stringResource(R.string.calendars_import_keep_duplicates),
            subtitle = stringResource(R.string.calendars_import_keep_duplicates_description),
            onClick = { actions.onKeepDuplicatesChange(file.key, !file.keepDuplicates) },
            role = Role.Switch,
            enabled = enabled,
            trailing = {
                Switch(
                    checked = file.keepDuplicates,
                    onCheckedChange = { haptic.feather(); actions.onKeepDuplicatesChange(file.key, it) },
                    enabled = enabled,
                    modifier = Modifier.testTag(CalendarImportTestTags.KEEP_DUPLICATES),
                )
            },
            modifier = Modifier.padding(horizontal = 16.dp),
        )
    }
    val warnings = plan.warnings.map { it.code }.toSet()
    val lines = listOfNotNull(
        R.string.calendars_import_warn_truncated.takeIf { ImportWarningCode.TOO_MANY_EVENTS in warnings },
        R.string.calendars_import_warn_expanded.takeIf { ImportWarningCode.EXPANDED_RULE in warnings },
        R.string.calendars_import_warn_invalid_rule.takeIf { ImportWarningCode.INVALID_RULE in warnings },
        R.string.calendars_import_warn_time_zone.takeIf {
            ImportWarningCode.UNKNOWN_TIME_ZONE in warnings || ImportWarningCode.FLOATING_TIME in warnings
        },
    )
    if (lines.isNotEmpty()) {
        Spacer(Modifier.height(12.dp))
        lines.forEach { InfoNote(stringResource(it)) }
    }

    EditorSectionLabel(stringResource(R.string.calendars_import_target))
    FlowRow(
        modifier = Modifier.padding(horizontal = 24.dp),
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        FilterChip(
            selected = file.target == null,
            onClick = { haptic.tap(); actions.onTargetChange(file.key, null) },
            enabled = enabled,
            label = { Text(stringResource(R.string.calendars_import_target_new)) },
            leadingIcon = { Icon(Icons.Rounded.Add, contentDescription = null, modifier = Modifier.size(18.dp)) },
            modifier = Modifier.testTag(CalendarImportTestTags.TARGET_NEW),
        )
        catalog.writable.forEach { entry ->
            FilterChip(
                selected = file.target == entry.id,
                onClick = { haptic.tap(); actions.onTargetChange(file.key, entry.id) },
                enabled = enabled,
                label = { Text(entry.displayName()) },
                leadingIcon = { CalendarDot(entry) },
                modifier = Modifier.testTag(CalendarImportTestTags.target(entry.id)),
            )
        }
    }
    if (file.target == null) {
        Spacer(Modifier.height(12.dp))
        OutlinedTextField(
            value = file.newName,
            onValueChange = { actions.onNameChange(file.key, it) },
            enabled = enabled,
            singleLine = true,
            label = { Text(stringResource(R.string.calendars_import_name)) },
            placeholder = { Text(file.defaultName.ifBlank { stringResource(R.string.calendars_import_untitled) }) },
            shape = MaterialTheme.shapes.large,
            keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences, imeAction = ImeAction.Done),
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 16.dp)
                .testTag(CalendarImportTestTags.NAME_FIELD),
        )
        EditorSectionLabel(stringResource(R.string.calendars_editor_color))
        ColorSwatchPicker(
            selected = file.colorKey,
            defaultLabel = stringResource(R.string.calendars_course_colors),
            defaultSwatch = null,
            onSelect = { actions.onColorChange(file.key, it) },
            enabled = enabled,
            modifier = Modifier.padding(horizontal = 24.dp),
        )
        if (catalog.folders.isNotEmpty()) {
            EditorSectionLabel(stringResource(R.string.calendars_editor_folder))
            FlowRow(
                modifier = Modifier.padding(horizontal = 24.dp),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                FilterChip(
                    selected = file.folderId == null,
                    onClick = { haptic.tap(); actions.onFolderChange(file.key, null) },
                    enabled = enabled,
                    label = { Text(stringResource(R.string.calendars_editor_no_folder)) },
                )
                catalog.folders.forEach { folder ->
                    FilterChip(
                        selected = file.folderId == folder.id,
                        onClick = { haptic.tap(); actions.onFolderChange(file.key, folder.id) },
                        enabled = enabled,
                        label = { Text(folder.name) },
                    )
                }
            }
        }
    }
    if (!file.writes) {
        Note(stringResource(R.string.calendars_import_nothing), modifier = Modifier.padding(top = 12.dp))
    }
}

@Composable
private fun BundlePreviewPart(file: ImportFileState, bundle: BundlePreview.Ready, enabled: Boolean, actions: CalendarImportActions) {
    val haptic = rememberHapticManager()
    Spacer(Modifier.height(8.dp))
    Figures(
        rows = listOfNotNull(
            stringResource(R.string.calendars_import_events) to bundle.fileEvents,
            stringResource(R.string.calendars_import_changes) to bundle.events,
            bundle.unreadable.takeIf { it > 0 }?.let { stringResource(R.string.calendars_import_skip_invalid) to it },
        ),
    )
    if (bundle.purpose == BundlePurpose.BACKUP) {
        EditorSectionLabel(stringResource(R.string.calendars_import_mode))
        Column(
            modifier = Modifier.padding(horizontal = 16.dp),
            verticalArrangement = Arrangement.spacedBy(2.dp),
        ) {
            ModeOption(
                title = stringResource(R.string.calendars_import_mode_restore),
                subtitle = stringResource(R.string.calendars_import_mode_restore_description),
                selected = file.mode == BundleImportMode.RESTORE,
                isFirst = true,
                enabled = enabled,
                onClick = { actions.onModeChange(file.key, BundleImportMode.RESTORE) },
                modifier = Modifier.testTag(CalendarImportTestTags.MODE_RESTORE),
            )
            ModeOption(
                title = stringResource(R.string.calendars_import_mode_copy),
                subtitle = stringResource(R.string.calendars_import_mode_copy_description),
                selected = file.mode == BundleImportMode.COPY,
                isFirst = false,
                enabled = enabled,
                onClick = { actions.onModeChange(file.key, BundleImportMode.COPY) },
                modifier = Modifier.testTag(CalendarImportTestTags.MODE_COPY),
            )
        }
        AnimatedVisibility(visible = file.mode == BundleImportMode.RESTORE) {
            SegmentedTile(
                isFirst = true,
                isLast = true,
                title = stringResource(R.string.calendars_import_apply_system),
                subtitle = stringResource(R.string.calendars_import_apply_system_description),
                onClick = { actions.onApplySystemChange(file.key, !file.applySystemSettings) },
                role = Role.Switch,
                enabled = enabled,
                trailing = {
                    Switch(
                        checked = file.applySystemSettings,
                        onCheckedChange = { haptic.feather(); actions.onApplySystemChange(file.key, it) },
                        enabled = enabled,
                    )
                },
                modifier = Modifier.padding(start = 16.dp, end = 16.dp, top = 8.dp),
            )
        }
    } else {
        Spacer(Modifier.height(12.dp))
        InfoNote(stringResource(R.string.calendars_import_share_note))
    }
    if (!file.writes) {
        Note(stringResource(R.string.calendars_import_nothing), modifier = Modifier.padding(top = 12.dp))
    }
}

/** Labelled figures in one connected group. */
@Composable
private fun Figures(rows: List<Pair<String, Int>>) {
    Column(
        modifier = Modifier.padding(horizontal = 16.dp),
        verticalArrangement = Arrangement.spacedBy(2.dp),
    ) {
        rows.forEachIndexed { index, (label, value) ->
            SegmentedTile(
                isFirst = index == 0,
                isLast = index == rows.lastIndex,
                title = label,
                trailing = {
                    Text(
                        text = value.toString(),
                        style = MaterialTheme.typography.titleMedium,
                        fontWeight = FontWeight.SemiBold,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                },
            )
        }
    }
}

@Composable
private fun ModeOption(
    title: String,
    subtitle: String,
    selected: Boolean,
    isFirst: Boolean,
    enabled: Boolean,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
) {
    SegmentedTile(
        isFirst = isFirst,
        isLast = !isFirst,
        title = title,
        subtitle = subtitle,
        onClick = onClick,
        role = Role.RadioButton,
        enabled = enabled,
        trailing = { RadioButton(selected = selected, onClick = null, enabled = enabled) },
        modifier = modifier,
    )
}

/** The bottom bar: more files beside the import, in the brand colour, under the reason a last try failed. */
@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun ImportActions(state: CalendarImportState, actions: CalendarImportActions) {
    val scheme = MaterialTheme.colorScheme
    val brandFg = if (LocalDarkTheme.current) scheme.onPrimaryContainer else scheme.onPrimary
    Column(modifier = Modifier.fillMaxWidth()) {
        AnimatedVisibility(visible = state.failed) {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 24.dp)
                    .padding(top = 8.dp)
                    .semantics { liveRegion = LiveRegionMode.Polite },
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                Icon(Icons.Outlined.ErrorOutline, contentDescription = null, tint = scheme.error, modifier = Modifier.size(18.dp))
                Text(
                    text = stringResource(R.string.calendars_import_failed),
                    style = MaterialTheme.typography.labelLarge,
                    color = scheme.error,
                )
            }
        }
        ConnectedButtonPair(
            secondary = {
                PairButtonLabel(
                    stringResource(if (state.files.isEmpty()) R.string.calendars_import_choose else R.string.calendars_import_add_more),
                    Icons.Rounded.Add,
                )
            },
            onSecondary = actions.onAddFiles,
            secondaryEnabled = !state.importing && !state.reading,
            primary = {
                if (state.importing) {
                    LoadingIndicator(modifier = Modifier.size(24.dp), color = brandFg)
                } else {
                    Text(text = stringResource(R.string.calendars_import), fontWeight = FontWeight.SemiBold)
                }
            },
            onPrimary = actions.onImport,
            // Stays filled while importing, so the spinner does not sit on a dimmed button.
            primaryEnabled = state.ready || state.importing,
            modifier = Modifier
                .padding(start = 16.dp, end = 16.dp, top = 12.dp, bottom = 24.dp)
                .testTag(CalendarImportTestTags.ACTIONS),
        )
    }
}

@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun Loading() {
    Row(modifier = Modifier.fillMaxWidth().padding(vertical = 16.dp), horizontalArrangement = Arrangement.Center) {
        LoadingIndicator(modifier = Modifier.size(32.dp))
    }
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
        style = MaterialTheme.typography.bodyMedium,
        color = MaterialTheme.colorScheme.error,
        modifier = Modifier
            .padding(horizontal = 24.dp, vertical = 4.dp)
            .semantics { liveRegion = LiveRegionMode.Polite },
    )
}

/** A line of advice with the info glyph, as the hints of the other calendar sheets. */
@Composable
internal fun InfoNote(text: String, modifier: Modifier = Modifier) {
    Row(
        modifier = modifier
            .fillMaxWidth()
            .padding(horizontal = 24.dp, vertical = 3.dp),
        horizontalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Icon(
            imageVector = Icons.Outlined.Info,
            contentDescription = null,
            tint = MaterialTheme.colorScheme.onSurfaceVariant,
            modifier = Modifier.padding(top = 2.dp).size(16.dp),
        )
        Text(
            text = text,
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
    }
}

@Composable
private fun ImportProblem.text(): String = stringResource(
    when (this) {
        ImportProblem.TOO_LARGE -> R.string.calendars_import_problem_too_large
        ImportProblem.NOT_A_CALENDAR -> R.string.calendars_import_problem_not_calendar
        ImportProblem.UNSUPPORTED_VERSION -> R.string.calendars_import_problem_version
        ImportProblem.UNREADABLE -> R.string.calendars_import_problem_unreadable
    },
)

@Composable
private fun ImportFileState.kindLabel(): String? = when {
    problem != null -> null
    content is ImportContent.Ics -> stringResource(R.string.calendars_import_kind_ics)
    bundle !is BundlePreview.Ready -> null
    bundle.purpose == BundlePurpose.SHARE -> stringResource(R.string.calendars_import_kind_share)
    else -> backupDay()?.let { stringResource(R.string.calendars_import_kind_backup_of, mediumDate(it)) }
        ?: stringResource(R.string.calendars_import_kind_backup)
}

/** The days an iCalendar file covers, or the calendars a MyBicocca file holds. */
@Composable
private fun ImportFileState.detail(): String? {
    if (problem != null) return null
    plan?.let { plan ->
        val first = plan.firstDate ?: return null
        val last = plan.lastDate
        return when {
            last == null -> stringResource(R.string.calendars_import_period_open, mediumDate(first))
            first == last -> mediumDate(first)
            else -> stringResource(R.string.calendars_import_period_range, mediumDate(first), mediumDate(last))
        }
    }
    return (bundle as? BundlePreview.Ready)?.fileCalendarNames?.joinToString(", ")
}

private fun ImportFileState.backupDay(): LocalDate? =
    (bundle as? BundlePreview.Ready)?.exportedAt?.atZone(ROME)?.toLocalDate()

private val ROME: ZoneId = ZoneId.of("Europe/Rome")

@Composable
private fun mediumDate(date: LocalDate): String = date.format(DateTimeFormatter.ofPattern("d MMM yyyy", currentLocale()))
