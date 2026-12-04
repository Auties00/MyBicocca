package it.attendance100.mybicocca.ui.screen.calendar.subscreen.calendarExport

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.ErrorOutline
import androidx.compose.material.icons.outlined.FileDownload
import androidx.compose.material.icons.outlined.Info
import androidx.compose.material.icons.outlined.Lock
import androidx.compose.material.icons.outlined.Share
import androidx.compose.material3.Checkbox
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.Icon
import androidx.compose.material3.LoadingIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.RadioButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import it.attendance100.mybicocca.R
import it.attendance100.mybicocca.core.os.currentLocale
import it.attendance100.mybicocca.domain.model.calendar.CalendarCatalog
import it.attendance100.mybicocca.domain.model.calendar.CalendarId
import it.attendance100.mybicocca.domain.model.calendar.CatalogCalendar
import it.attendance100.mybicocca.domain.model.calendar.SnapshotRange
import it.attendance100.mybicocca.ui.component.button.ConnectedButtonPair
import it.attendance100.mybicocca.ui.component.button.PairButtonLabel
import it.attendance100.mybicocca.ui.component.directory.SegmentedTile
import it.attendance100.mybicocca.ui.component.modal.SheetHeaderSpec
import it.attendance100.mybicocca.ui.component.modal.SheetLoadingIndicator
import it.attendance100.mybicocca.ui.screen.calendar.subscreen.calendars.CalendarChip
import it.attendance100.mybicocca.ui.screen.calendar.subscreen.calendars.EditorSectionLabel
import it.attendance100.mybicocca.ui.screen.calendar.subscreen.calendars.displayName
import it.attendance100.mybicocca.ui.theme.LocalDarkTheme
import java.time.LocalDate
import java.time.format.DateTimeFormatter

/** What the export page's controls do. */
class CalendarExportActions(
    val onFormatChange: (ExportFormat) -> Unit = {},
    val onToggle: (CalendarId) -> Unit = {},
    val onSingleChange: (Boolean) -> Unit = {},
    val onRangeChange: (SnapshotRange) -> Unit = {},
    val onSave: () -> Unit = {},
    val onShare: () -> Unit = {},
)

/**
 * The export of calendars ([SheetRoute.CalendarExport]): the format, the calendars it covers with
 * the stretch of days of a lessons and exams snapshot, and whether several calendars go in one
 * file. Laid out as the calendar editor, the choices in connected groups under section headings.
 * The file is saved where the student picks or handed to another app.
 */
@Composable
fun CalendarExportPage(
    state: CalendarExportState?,
    catalog: CalendarCatalog?,
    today: LocalDate,
    actions: CalendarExportActions,
) {
    if (state == null || catalog == null) {
        SheetLoadingIndicator(label = stringResource(R.string.calendars_export_title), modifier = Modifier.fillMaxWidth().heightIn(min = 220.dp))
        return
    }
    val enabled = !state.preparing
    val choices = CalendarExportViewModel.choices(catalog, state.format)
    val chosen = CalendarExportViewModel.chosen(state, catalog)
    val snapshot = state.format == ExportFormat.ICS && chosen.any { it is CatalogCalendar.System }
    val personal = state.format == ExportFormat.BACKUP || chosen.any { it is CatalogCalendar.User }
    Column(modifier = Modifier.fillMaxWidth().testTag(CalendarExportTestTags.PAGE)) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .weight(1f, fill = false)
                .verticalScroll(rememberScrollState()),
        ) {
            EditorSectionLabel(stringResource(R.string.calendars_export_format))
            Options(
                options = ExportFormat.entries.map { format ->
                    Option(format.titleRes(), format.descriptionRes(), state.format == format, CalendarExportTestTags.format(format)) {
                        actions.onFormatChange(format)
                    }
                },
                enabled = enabled,
            )

            if (state.format != ExportFormat.BACKUP) {
                val university = choices.filterIsInstance<CatalogCalendar.System>()
                val own = choices.filterIsInstance<CatalogCalendar.User>()
                if (university.isNotEmpty()) {
                    EditorSectionLabel(stringResource(R.string.calendars_university))
                    CalendarChecks(university, state, enabled, actions.onToggle)
                }
                EditorSectionLabel(
                    stringResource(if (state.format == ExportFormat.ICS) R.string.calendars_other else R.string.calendars_import_calendars),
                )
                if (own.isEmpty()) {
                    Note(stringResource(if (state.format == ExportFormat.SHARE) R.string.calendars_export_no_own else R.string.calendars_own_empty))
                } else {
                    CalendarChecks(own, state, enabled, actions.onToggle)
                }
            }

            if (snapshot) {
                EditorSectionLabel(stringResource(R.string.calendars_export_range))
                Options(
                    options = SnapshotRange.entries.map { range ->
                        val until = shortDate(range.datesFrom(today).endInclusive)
                        Option(range.labelRes(), null, state.range == range, CalendarExportTestTags.range(range), titleArgument = until) {
                            actions.onRangeChange(range)
                        }
                    },
                    enabled = enabled,
                )
                Spacer(Modifier.height(12.dp))
                NoteLine(Icons.Outlined.Info, stringResource(R.string.calendars_export_snapshot_note))
                NoteLine(Icons.Outlined.Info, stringResource(R.string.calendars_export_google_hint))
            }

            if (state.format == ExportFormat.ICS && chosen.size > 1) {
                EditorSectionLabel(stringResource(R.string.calendars_export_layout))
                Options(
                    options = listOf(
                        Option(
                            R.string.calendars_export_layout_separate,
                            R.string.calendars_export_layout_separate_description,
                            !state.single,
                            CalendarExportTestTags.SEPARATE,
                        ) { actions.onSingleChange(false) },
                        Option(
                            R.string.calendars_export_layout_single,
                            R.string.calendars_export_layout_single_description,
                            state.single,
                            CalendarExportTestTags.SINGLE,
                        ) { actions.onSingleChange(true) },
                    ),
                    enabled = enabled,
                )
            }

            if (personal) {
                Spacer(Modifier.height(16.dp))
                NoteLine(Icons.Outlined.Lock, stringResource(R.string.calendars_export_privacy))
            }
            val partial = state.partial?.takeIf { it.key == state.key }
            if (partial != null && state.failedMonths.isNotEmpty()) {
                val locale = currentLocale()
                val months = state.failedMonths.joinToString(", ") { it.format(DateTimeFormatter.ofPattern("MMMM yyyy", locale)) }
                Spacer(Modifier.height(12.dp))
                Warning(
                    title = stringResource(R.string.calendars_export_partial_title),
                    body = stringResource(R.string.calendars_export_partial_months, months),
                )
            }
            Spacer(Modifier.height(8.dp))
        }
        ExportActions(
            state = state,
            canExport = state.format == ExportFormat.BACKUP || chosen.isNotEmpty(),
            actions = actions,
        )
    }
}

/** Header of the export: its title over what it covers. */
@Composable
fun calendarExportHeader(state: CalendarExportState?, catalog: CalendarCatalog?): SheetHeaderSpec {
    val chosen = if (state != null && catalog != null) CalendarExportViewModel.chosen(state, catalog).size else null
    return SheetHeaderSpec(
        title = stringResource(R.string.calendars_export_title),
        subtitle = when {
            state?.format == ExportFormat.BACKUP -> stringResource(R.string.calendars_export_all)
            chosen == null -> stringResource(R.string.calendars_export_description)
            else -> pluralStringResource(R.plurals.calendars_export_selected, chosen, chosen)
        },
    )
}

private class Option(
    val titleRes: Int,
    val descriptionRes: Int?,
    val selected: Boolean,
    val tag: String,
    val titleArgument: String? = null,
    val onClick: () -> Unit,
)

/** A choice of one, as radio rows in a connected group. */
@Composable
private fun Options(options: List<Option>, enabled: Boolean) {
    Column(
        modifier = Modifier.padding(horizontal = 16.dp),
        verticalArrangement = Arrangement.spacedBy(2.dp),
    ) {
        options.forEachIndexed { index, option ->
            SegmentedTile(
                isFirst = index == 0,
                isLast = index == options.lastIndex,
                title = option.titleArgument?.let { stringResource(option.titleRes, it) } ?: stringResource(option.titleRes),
                subtitle = option.descriptionRes?.let { stringResource(it) },
                onClick = option.onClick,
                role = Role.RadioButton,
                enabled = enabled,
                trailing = { RadioButton(selected = option.selected, onClick = null, enabled = enabled) },
                modifier = Modifier.testTag(option.tag),
            )
        }
    }
}

/** The calendars to export, each with its chip and a check; lessons and exams say they are a copy of today. */
@Composable
private fun CalendarChecks(entries: List<CatalogCalendar>, state: CalendarExportState, enabled: Boolean, onToggle: (CalendarId) -> Unit) {
    Column(
        modifier = Modifier.padding(horizontal = 16.dp),
        verticalArrangement = Arrangement.spacedBy(2.dp),
    ) {
        entries.forEachIndexed { index, entry ->
            val count = state.eventCounts[entry.id]
            SegmentedTile(
                isFirst = index == 0,
                isLast = index == entries.lastIndex,
                title = entry.displayName(),
                subtitle = when {
                    entry is CatalogCalendar.System -> stringResource(R.string.calendars_export_snapshot_row)
                    count != null -> pluralStringResource(R.plurals.calendars_export_event_count, count, count)
                    else -> null
                },
                onClick = { onToggle(entry.id) },
                role = Role.Checkbox,
                enabled = enabled,
                leading = { CalendarChip(entry, size = 40.dp) },
                trailing = { Checkbox(checked = entry.id in state.selected, onCheckedChange = null, enabled = enabled) },
                modifier = Modifier.testTag(CalendarExportTestTags.calendar(entry.id)),
            )
        }
    }
}

/** The bottom bar: save beside share, in the brand colour, under the reason a last try failed. */
@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun ExportActions(state: CalendarExportState, canExport: Boolean, actions: CalendarExportActions) {
    val scheme = MaterialTheme.colorScheme
    val brandFg = if (LocalDarkTheme.current) scheme.onPrimaryContainer else scheme.onPrimary
    val partial = state.partial?.key == state.key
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
                    text = stringResource(R.string.calendars_export_failed),
                    style = MaterialTheme.typography.labelLarge,
                    color = scheme.error,
                )
            }
        }
        ConnectedButtonPair(
            secondary = { PairButtonLabel(stringResource(R.string.calendars_export_save), Icons.Outlined.FileDownload) },
            onSecondary = actions.onSave,
            secondaryEnabled = canExport && !state.preparing,
            primary = {
                if (state.preparing) {
                    LoadingIndicator(modifier = Modifier.size(24.dp), color = brandFg)
                } else {
                    PairButtonLabel(
                        stringResource(if (partial) R.string.calendars_export_anyway else R.string.calendars_export_share),
                        Icons.Outlined.Share,
                    )
                }
            },
            onPrimary = actions.onShare,
            // Stays filled while the files are made, so the spinner does not sit on a dimmed button.
            primaryEnabled = canExport || state.preparing,
            modifier = Modifier
                .padding(start = 16.dp, end = 16.dp, top = 12.dp, bottom = 24.dp)
                .testTag(CalendarExportTestTags.ACTIONS),
        )
    }
}

/** A line of advice with its glyph. */
@Composable
private fun NoteLine(icon: ImageVector, text: String, tint: Color = MaterialTheme.colorScheme.onSurfaceVariant) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .padding(horizontal = 24.dp, vertical = 3.dp),
        horizontalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Icon(imageVector = icon, contentDescription = null, tint = tint, modifier = Modifier.padding(top = 2.dp).size(16.dp))
        Text(text = text, style = MaterialTheme.typography.bodySmall, color = tint)
    }
}

/** What could not be loaded, said before the files go out without it. */
@Composable
private fun Warning(title: String, body: String) {
    val scheme = MaterialTheme.colorScheme
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .padding(horizontal = 24.dp)
            .semantics { liveRegion = LiveRegionMode.Polite },
        horizontalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Icon(Icons.Outlined.ErrorOutline, contentDescription = null, tint = scheme.error, modifier = Modifier.padding(top = 2.dp).size(18.dp))
        Column {
            Text(text = title, style = MaterialTheme.typography.labelLarge, fontWeight = FontWeight.SemiBold, color = scheme.error)
            Text(text = body, style = MaterialTheme.typography.bodySmall, color = scheme.onSurfaceVariant)
        }
    }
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

private fun ExportFormat.titleRes(): Int = when (this) {
    ExportFormat.ICS -> R.string.calendars_export_format_ics
    ExportFormat.SHARE -> R.string.calendars_export_format_share
    ExportFormat.BACKUP -> R.string.calendars_export_format_backup
}

private fun ExportFormat.descriptionRes(): Int = when (this) {
    ExportFormat.ICS -> R.string.calendars_export_format_ics_description
    ExportFormat.SHARE -> R.string.calendars_export_format_share_description
    ExportFormat.BACKUP -> R.string.calendars_export_format_backup_description
}

private fun SnapshotRange.labelRes(): Int = when (this) {
    SnapshotRange.SEMESTER -> R.string.calendars_export_range_semester
    SnapshotRange.THREE_MONTHS -> R.string.calendars_export_range_three
    SnapshotRange.SIX_MONTHS -> R.string.calendars_export_range_six
}

@Composable
private fun shortDate(date: LocalDate): String = date.format(DateTimeFormatter.ofPattern("d MMMM", currentLocale()))
