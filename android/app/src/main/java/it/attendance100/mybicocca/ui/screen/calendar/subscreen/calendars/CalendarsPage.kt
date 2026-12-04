package it.attendance100.mybicocca.ui.screen.calendar.subscreen.calendars

import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Backup
import androidx.compose.material.icons.outlined.CreateNewFolder
import androidx.compose.material.icons.outlined.EditCalendar
import androidx.compose.material.icons.outlined.Edit
import androidx.compose.material.icons.outlined.FileDownload
import androidx.compose.material.icons.outlined.IosShare
import androidx.compose.material.icons.rounded.Add
import androidx.compose.material.icons.rounded.ChevronRight
import androidx.compose.material.icons.rounded.ExpandMore
import androidx.compose.material.icons.rounded.Remove
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import it.attendance100.mybicocca.R
import it.attendance100.mybicocca.core.os.rememberHapticManager
import it.attendance100.mybicocca.domain.model.account.AccountId
import it.attendance100.mybicocca.domain.model.calendar.CalendarCatalog
import it.attendance100.mybicocca.domain.model.calendar.CalendarColorKey
import it.attendance100.mybicocca.domain.model.calendar.CalendarFolder
import it.attendance100.mybicocca.domain.model.calendar.CalendarId
import it.attendance100.mybicocca.domain.model.calendar.CalendarKind
import it.attendance100.mybicocca.domain.model.calendar.CalendarSettings
import it.attendance100.mybicocca.domain.model.calendar.CatalogCalendar
import it.attendance100.mybicocca.domain.model.calendar.FolderVisibility
import it.attendance100.mybicocca.domain.model.calendar.SystemCalendar
import it.attendance100.mybicocca.domain.model.calendar.UserCalendar
import it.attendance100.mybicocca.ui.component.button.ConnectedButtonPair
import it.attendance100.mybicocca.ui.component.button.PairButtonLabel
import it.attendance100.mybicocca.ui.component.directory.SegmentedIconChip
import it.attendance100.mybicocca.ui.component.directory.SegmentedTile
import it.attendance100.mybicocca.ui.component.directory.segmentedShape
import it.attendance100.mybicocca.ui.component.modal.SheetHeaderSpec
import it.attendance100.mybicocca.ui.component.modal.SheetLoadingIndicator
import it.attendance100.mybicocca.ui.screen.calendar.theme.ProvideEventPalette
import it.attendance100.mybicocca.ui.theme.BicoccaTheme
import java.time.Instant

/**
 * The Calendari sheet ([SheetRoute.Calendars]): every calendar of the account in its section, the
 * university's first, then the student's folders, then their calendars in no folder. A calendar's
 * switch shows or hides its events at once; a folder's switch does so for all of its calendars,
 * showing them unless all already show. Tapping a calendar or a folder opens its editor. The
 * lessons' row also opens "Gestisci corsi", which used to sit in the top bar. The list ends with
 * the import of calendar files and the export of calendars, a backup included.
 */
@Composable
fun CalendarsPage(
    sections: List<CalendarSection>?,
    onSetVisible: (CalendarId, Boolean) -> Unit,
    onToggleFolder: (String) -> Unit,
    onSetCollapsed: (String, Boolean) -> Unit,
    onOpenCalendar: (CalendarId) -> Unit,
    onOpenFolder: (String) -> Unit,
    onManageCourses: () -> Unit,
    onNewCalendar: () -> Unit,
    onNewFolder: () -> Unit,
    onImport: () -> Unit = {},
    onExport: () -> Unit = {},
    onBackup: () -> Unit = {},
) {
    val containerColor = MaterialTheme.colorScheme.surfaceContainerLow
    Column(modifier = Modifier.fillMaxWidth()) {
        if (sections == null) {
            SheetLoadingIndicator(
                label = stringResource(R.string.calendars_subtitle_loading),
                modifier = Modifier
                    .fillMaxWidth()
                    .heightIn(min = 220.dp),
            )
        } else {
            LazyColumn(
                modifier = Modifier
                    .fillMaxWidth()
                    .weight(1f, fill = false)
                    .heightIn(min = 220.dp, max = 560.dp)
                    .testTag(CalendarsTestTags.LIST),
                contentPadding = PaddingValues(bottom = 8.dp),
            ) {
                sections.forEach { section ->
                    calendarSection(
                        section = section,
                        containerColor = containerColor,
                        onSetVisible = onSetVisible,
                        onToggleFolder = onToggleFolder,
                        onSetCollapsed = onSetCollapsed,
                        onOpenCalendar = onOpenCalendar,
                        onOpenFolder = onOpenFolder,
                        onManageCourses = onManageCourses,
                        onNewCalendar = onNewCalendar,
                    )
                }
                transferSection(containerColor = containerColor, onImport = onImport, onExport = onExport, onBackup = onBackup)
            }
        }
        ConnectedButtonPair(
            secondary = { PairButtonLabel(stringResource(R.string.calendars_new_folder), Icons.Outlined.CreateNewFolder) },
            onSecondary = onNewFolder,
            primary = { PairButtonLabel(stringResource(R.string.calendars_new_calendar), Icons.Rounded.Add) },
            onPrimary = onNewCalendar,
            secondaryEnabled = sections != null,
            primaryEnabled = sections != null,
            modifier = Modifier
                .padding(start = 16.dp, end = 16.dp, top = 12.dp, bottom = 24.dp)
                .testTag(CalendarsTestTags.ACTIONS),
        )
    }
}

/**
 * Header of the list: the title over how many calendars there are, picked out in the brand colour,
 * and how many of them are hidden. Until they are read it says what the sheet is for.
 */
@Composable
fun calendarsHeader(catalog: CalendarCatalog?): SheetHeaderSpec {
    val scheme = MaterialTheme.colorScheme
    return SheetHeaderSpec(
        title = stringResource(R.string.calendars_title),
        subtitle = if (catalog == null) {
            stringResource(R.string.calendars_subtitle_loading)
        } else {
            val total = catalog.calendars.size
            val hidden = catalog.hiddenIds.size
            val count = pluralStringResource(R.plurals.calendars_count, total, total)
            val hiddenLabel = if (hidden > 0) pluralStringResource(R.plurals.calendars_hidden_count, hidden, hidden) else null
            buildAnnotatedString {
                withStyle(SpanStyle(color = scheme.primary, fontWeight = FontWeight.Bold)) { append(count) }
                if (hiddenLabel != null) append(" · $hiddenLabel")
            }
        },
    )
}

@OptIn(ExperimentalFoundationApi::class)
private fun LazyListScope.calendarSection(
    section: CalendarSection,
    containerColor: Color,
    onSetVisible: (CalendarId, Boolean) -> Unit,
    onToggleFolder: (String) -> Unit,
    onSetCollapsed: (String, Boolean) -> Unit,
    onOpenCalendar: (CalendarId) -> Unit,
    onOpenFolder: (String) -> Unit,
    onManageCourses: () -> Unit,
    onNewCalendar: () -> Unit,
) {
    stickyHeader(key = "header-${section.key}", contentType = "header") {
        when (section) {
            is CalendarSection.University -> SectionHeader(stringResource(R.string.calendars_university), containerColor)
            is CalendarSection.Other -> SectionHeader(stringResource(R.string.calendars_other), containerColor)
            is CalendarSection.Folder -> FolderHeader(
                section = section,
                containerColor = containerColor,
                onToggle = { onToggleFolder(section.folder.id) },
                onSetCollapsed = { onSetCollapsed(section.folder.id, it) },
                onEdit = { onOpenFolder(section.folder.id) },
            )
        }
    }
    if ((section as? CalendarSection.Folder)?.folder?.collapsed == true) return
    if (section.calendars.isEmpty()) {
        item(key = "empty-${section.key}", contentType = "empty") {
            EmptyTile(
                text = stringResource(if (section is CalendarSection.Folder) R.string.calendars_folder_empty else R.string.calendars_own_empty),
                onClick = if (section is CalendarSection.Folder) ({ onOpenFolder(section.folder.id) }) else onNewCalendar,
                modifier = Modifier
                    .animateItem()
                    .padding(horizontal = 16.dp)
                    .testTag(if (section is CalendarSection.Folder) CalendarsTestTags.folder(section.folder.id) + "_empty" else CalendarsTestTags.OWN_EMPTY),
            )
        }
        return
    }
    itemsIndexed(
        items = section.calendars,
        key = { _, entry -> "calendar-${entry.id.value}" },
        contentType = { _, _ -> "calendar" },
    ) { index, entry ->
        CalendarTile(
            entry = entry,
            isFirst = index == 0,
            isLast = index == section.calendars.lastIndex,
            onSetVisible = { onSetVisible(entry.id, it) },
            onOpen = { onOpenCalendar(entry.id) },
            onManageCourses = onManageCourses.takeIf { (entry as? CatalogCalendar.System)?.calendar == SystemCalendar.LESSONS },
            modifier = Modifier
                .animateItem()
                .padding(horizontal = 16.dp)
                .padding(bottom = if (index == section.calendars.lastIndex) 0.dp else 2.dp),
        )
    }
}

/** Import and export, at the end of the list: files in, files out, and a backup of everything. */
@OptIn(ExperimentalFoundationApi::class)
private fun LazyListScope.transferSection(
    containerColor: Color,
    onImport: () -> Unit,
    onExport: () -> Unit,
    onBackup: () -> Unit,
) {
    stickyHeader(key = "header-transfer", contentType = "header") {
        SectionHeader(stringResource(R.string.calendars_transfer_title), containerColor)
    }
    val rows = listOf(
        Triple(Icons.Outlined.FileDownload, R.string.calendars_import to R.string.calendars_import_description, onImport),
        Triple(Icons.Outlined.IosShare, R.string.calendars_export to R.string.calendars_export_description, onExport),
        Triple(Icons.Outlined.Backup, R.string.calendars_export_backup to R.string.calendars_export_backup_description, onBackup),
    )
    itemsIndexed(items = rows, key = { index, _ -> "transfer-$index" }, contentType = { _, _ -> "transfer" }) { index, (icon, texts, onClick) ->
        SegmentedTile(
            isFirst = index == 0,
            isLast = index == rows.lastIndex,
            title = stringResource(texts.first),
            subtitle = stringResource(texts.second),
            onClick = onClick,
            leading = {
                SegmentedIconChip(
                    icon = icon,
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
                .animateItem()
                .padding(horizontal = 16.dp)
                .padding(bottom = if (index == rows.lastIndex) 0.dp else 2.dp)
                .testTag(CalendarsTestTags.transfer(index)),
        )
    }
}

/** A fixed section's heading, in the style of the course years of "Gestisci corsi". */
@Composable
private fun SectionHeader(title: String, containerColor: Color, modifier: Modifier = Modifier) {
    Row(
        modifier = modifier
            .fillMaxWidth()
            .background(containerColor)
            .heightIn(min = 52.dp)
            .padding(start = 24.dp, end = 12.dp, top = 4.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(
            text = title,
            style = MaterialTheme.typography.titleSmall,
            fontWeight = FontWeight.SemiBold,
            color = MaterialTheme.colorScheme.primary,
            modifier = Modifier.semantics { heading() },
        )
    }
}

/**
 * A folder's heading: its name and how many calendars it holds, tapped to fold it away; the edit
 * button; and the switch of the whole folder, which marks with a dash a folder only partly shown.
 */
@Composable
private fun FolderHeader(
    section: CalendarSection.Folder,
    containerColor: Color,
    onToggle: () -> Unit,
    onSetCollapsed: (Boolean) -> Unit,
    onEdit: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val scheme = MaterialTheme.colorScheme
    val haptic = rememberHapticManager()
    val folder = section.folder
    val collapsed = folder.collapsed
    val chevron by animateFloatAsState(if (collapsed) -90f else 0f, label = "folder_chevron")
    val foldLabel = stringResource(if (collapsed) R.string.calendars_folder_expand else R.string.calendars_folder_collapse, folder.name)
    Row(
        modifier = modifier
            .fillMaxWidth()
            .background(containerColor)
            .heightIn(min = 52.dp)
            .padding(start = 12.dp, end = 30.dp, top = 4.dp)
            .testTag(CalendarsTestTags.folder(folder.id)),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Row(
            modifier = Modifier
                .weight(1f)
                .clickable(onClickLabel = foldLabel) { haptic.tap(); onSetCollapsed(!collapsed) }
                .padding(start = 12.dp, top = 8.dp, bottom = 8.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(
                text = folder.name,
                style = MaterialTheme.typography.titleSmall,
                fontWeight = FontWeight.SemiBold,
                color = scheme.primary,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier
                    .weight(1f, fill = false)
                    .semantics { heading() },
            )
            Spacer(Modifier.width(8.dp))
            Text(
                text = pluralStringResource(R.plurals.calendars_count, section.calendars.size, section.calendars.size),
                style = MaterialTheme.typography.labelMedium,
                color = scheme.onSurfaceVariant,
            )
            Icon(
                imageVector = Icons.Rounded.ExpandMore,
                contentDescription = null,
                tint = scheme.onSurfaceVariant,
                modifier = Modifier
                    .padding(start = 4.dp)
                    .size(20.dp)
                    .rotate(chevron),
            )
        }
        IconButton(
            onClick = { haptic.tap(); onEdit() },
            modifier = Modifier.testTag(CalendarsTestTags.folderEdit(folder.id)),
        ) {
            Icon(
                imageVector = Icons.Outlined.Edit,
                contentDescription = stringResource(R.string.calendars_folder_edit, folder.name),
                tint = scheme.onSurfaceVariant,
                modifier = Modifier.size(20.dp),
            )
        }
        if (section.calendars.isNotEmpty()) {
            val description = stringResource(R.string.calendars_folder_visibility, folder.name)
            Switch(
                checked = section.visibility != FolderVisibility.NONE,
                onCheckedChange = { haptic.feather(); onToggle() },
                thumbContent = if (section.visibility == FolderVisibility.SOME) {
                    { Icon(Icons.Rounded.Remove, contentDescription = null, modifier = Modifier.size(SwitchDefaults.IconSize)) }
                } else {
                    null
                },
                modifier = Modifier
                    .padding(start = 4.dp)
                    .semantics { contentDescription = description }
                    .testTag(CalendarsTestTags.folderSwitch(folder.id)),
            )
        }
    }
}

/**
 * One calendar: its chip in its colour, its name over how it is coloured or where it came from,
 * and its switch. The lessons' row also carries the "Gestisci corsi" button.
 */
@Composable
private fun CalendarTile(
    entry: CatalogCalendar,
    isFirst: Boolean,
    isLast: Boolean,
    onSetVisible: (Boolean) -> Unit,
    onOpen: () -> Unit,
    onManageCourses: (() -> Unit)?,
    modifier: Modifier = Modifier,
) {
    val scheme = MaterialTheme.colorScheme
    val haptic = rememberHapticManager()
    val name = entry.displayName()
    Surface(
        onClick = { haptic.tap(); onOpen() },
        color = scheme.surfaceContainer,
        contentColor = scheme.onSurface,
        shape = segmentedShape(isFirst = isFirst, isLast = isLast),
        modifier = modifier
            .fillMaxWidth()
            .testTag(CalendarsTestTags.calendar(entry.id)),
    ) {
        Row(
            modifier = Modifier
                .heightIn(min = 68.dp)
                .padding(start = 12.dp, end = 14.dp, top = 12.dp, bottom = 12.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            CalendarChip(entry)
            Spacer(Modifier.width(14.dp))
            Column(modifier = Modifier.weight(1f)) {
                Text(
                    text = name,
                    style = MaterialTheme.typography.titleMedium,
                    fontWeight = FontWeight.SemiBold,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
                entry.subtitle()?.let { subtitle ->
                    Text(
                        text = subtitle,
                        style = MaterialTheme.typography.bodySmall,
                        color = scheme.onSurfaceVariant,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
            }
            if (onManageCourses != null) {
                IconButton(
                    onClick = { haptic.tap(); onManageCourses() },
                    modifier = Modifier.testTag(CalendarsTestTags.MANAGE_COURSES),
                ) {
                    Icon(
                        imageVector = Icons.Outlined.EditCalendar,
                        contentDescription = stringResource(R.string.manage_courses_title),
                        tint = scheme.onSurfaceVariant,
                    )
                }
            }
            Spacer(Modifier.width(6.dp))
            Switch(
                checked = entry.visible,
                onCheckedChange = { haptic.feather(); onSetVisible(it) },
                modifier = Modifier
                    .semantics { contentDescription = name }
                    .testTag(CalendarsTestTags.calendarSwitch(entry.id)),
            )
        }
    }
}

/** The line under a calendar's name: lessons coloured per course, a file it was imported from, a read-only calendar. */
@Composable
private fun CatalogCalendar.subtitle(): String? = when {
    this is CatalogCalendar.System && calendar == SystemCalendar.LESSONS && colorKey == null ->
        stringResource(R.string.calendars_course_colors)
    this is CatalogCalendar.User && calendar.origin?.fileName != null ->
        stringResource(R.string.calendars_imported_from, calendar.origin?.fileName.orEmpty())
    this is CatalogCalendar.User && !isEditable -> stringResource(R.string.calendars_read_only)
    else -> null
}

/** A tile standing in for a section with nothing in it yet, leading to where to add something. */
@Composable
private fun EmptyTile(text: String, onClick: () -> Unit, modifier: Modifier = Modifier) {
    val scheme = MaterialTheme.colorScheme
    val haptic = rememberHapticManager()
    Surface(
        onClick = { haptic.tap(); onClick() },
        color = scheme.surfaceContainer,
        contentColor = scheme.onSurfaceVariant,
        shape = segmentedShape(isFirst = true, isLast = true),
        modifier = modifier.fillMaxWidth(),
    ) {
        Text(
            text = text,
            style = MaterialTheme.typography.bodyMedium,
            color = scheme.onSurfaceVariant,
            modifier = Modifier.padding(horizontal = 20.dp, vertical = 18.dp),
        )
    }
}

@Preview(showBackground = true, widthDp = 390, heightDp = 760)
@Composable
private fun CalendarsPagePreview() {
    val account = AccountId("preview")
    val now = Instant.EPOCH
    val folder = CalendarFolder(account, "f1", "Personale", 0, false, now, now, null)
    val gym = UserCalendar(account, CalendarId("u2"), CalendarKind.LOCAL, "Palestra", null, null, null, now, now, null)
    val study = UserCalendar(account, CalendarId("u1"), CalendarKind.LOCAL, "Studio", null, null, null, now, now, null)
    val catalog = CalendarCatalog.resolve(
        accountId = account,
        calendars = listOf(study, gym),
        settings = listOf(
            CalendarSettings(account, gym.id, CalendarColorKey.GREEN, folderId = folder.id),
            CalendarSettings(account, SystemCalendar.LIBRARY.id, visible = false, sortOrder = 4),
        ),
        folders = listOf(folder),
    )
    BicoccaTheme(dark = false) {
        ProvideEventPalette(dark = false) {
            CalendarsPage(
                sections = calendarSections(catalog),
                onSetVisible = { _, _ -> },
                onToggleFolder = {},
                onSetCollapsed = { _, _ -> },
                onOpenCalendar = {},
                onOpenFolder = {},
                onManageCourses = {},
                onNewCalendar = {},
                onNewFolder = {},
            )
        }
    }
}
