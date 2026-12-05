package it.attendance100.mybicocca.ui.screen.calendar.subscreen.calendars

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.expandVertically
import androidx.compose.animation.shrinkVertically
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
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
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.CreateNewFolder
import androidx.compose.material.icons.outlined.Delete
import androidx.compose.material.icons.outlined.DriveFileRenameOutline
import androidx.compose.material.icons.outlined.EditCalendar
import androidx.compose.material.icons.outlined.Folder
import androidx.compose.material.icons.outlined.IosShare
import androidx.compose.material.icons.outlined.Link
import androidx.compose.material.icons.outlined.MoreVert
import androidx.compose.material.icons.outlined.QrCodeScanner
import androidx.compose.material.icons.outlined.Share
import androidx.compose.material.icons.rounded.ChevronRight
import androidx.compose.material.icons.rounded.ExpandMore
import androidx.compose.material.icons.rounded.Remove
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.graphics.vector.ImageVector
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
import androidx.compose.ui.unit.dp
import it.attendance100.mybicocca.R
import it.attendance100.mybicocca.core.os.rememberHapticManager
import it.attendance100.mybicocca.domain.model.calendar.AccountFolder
import it.attendance100.mybicocca.domain.model.calendar.CalendarFolderNode
import it.attendance100.mybicocca.domain.model.calendar.CalendarId
import it.attendance100.mybicocca.domain.model.calendar.CalendarLayer
import it.attendance100.mybicocca.domain.model.calendar.CalendarScope
import it.attendance100.mybicocca.domain.model.calendar.CalendarTree
import it.attendance100.mybicocca.domain.model.calendar.CareerFolder
import it.attendance100.mybicocca.domain.model.calendar.EventSource
import it.attendance100.mybicocca.domain.model.calendar.FolderKind
import it.attendance100.mybicocca.domain.model.calendar.FolderVisibility
import it.attendance100.mybicocca.domain.model.calendar.UserFolder
import it.attendance100.mybicocca.domain.model.career.CareerId
import it.attendance100.mybicocca.ui.component.button.ConnectedButtonPair
import it.attendance100.mybicocca.ui.component.button.PairButtonLabel
import it.attendance100.mybicocca.ui.component.modal.SheetHeaderSpec
import it.attendance100.mybicocca.ui.component.modal.SheetLoadingIndicator

/** What the rows of Calendari do. */
class CalendarsActions(
    val onToggleAccount: () -> Unit,
    val onToggleFolder: (CalendarFolderNode) -> Unit,
    val onSetVisible: (CalendarLayer, Boolean) -> Unit,
    val onSetCollapsed: (CalendarScope, Boolean) -> Unit,
    val onOpenLayer: (CalendarLayer) -> Unit,
    val onManageCourses: (CareerId) -> Unit,
    val onShare: (CalendarScope) -> Unit,
    val onExport: (List<CalendarId>) -> Unit,
    val onRename: (String) -> Unit,
    val onDelete: (String) -> Unit,
    val onNewFolder: () -> Unit,
    val onImport: () -> Unit,
)

/**
 * The Calendari sheet ([SheetRoute.Calendars]): the account's folder, with a folder per career
 * holding its lessons, bookings and deadlines, and the account's own appointments, library seats
 * and the deadlines no career claims; then the folders the student added, another programme's or
 * a friend's. Every source has its switch, every folder one for all its sources, which shows them
 * unless all show already and marks with a dash a folder only partly shown. A closed career's
 * folder starts folded away and hidden. Tapping a source picks its colour. A folder's menu shares
 * it, exports it, and for the student's own renames or removes it. "Nuova cartella" adds another
 * programme's courses, "Importa" reads a folder's QR code or link.
 */
@Composable
fun CalendarsPage(
    tree: CalendarTree?,
    lessonCounts: Map<CareerId, Int>,
    actions: CalendarsActions,
) {
    Column(modifier = Modifier.fillMaxWidth()) {
        if (tree == null) {
            SheetLoadingIndicator(
                label = stringResource(R.string.common_loading),
                modifier = Modifier
                    .fillMaxWidth()
                    .heightIn(min = 220.dp),
            )
        } else {
            LazyColumn(
                modifier = Modifier
                    .fillMaxWidth()
                    .weight(1f, fill = false)
                    .heightIn(min = 220.dp, max = 600.dp)
                    .testTag(CalendarsTestTags.LIST),
                contentPadding = PaddingValues(start = 16.dp, end = 16.dp, bottom = 8.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                item(key = "account", contentType = "account") {
                    AccountCard(account = tree.account, lessonCounts = lessonCounts, actions = actions)
                }
                items(tree.folders, key = { "folder-${it.folder.id}" }, contentType = { "folder" }) { folder ->
                    UserFolderCard(folder = folder, actions = actions)
                }
                item(key = "export", contentType = "export") {
                    ExportTile(onClick = { actions.onExport(emptyList()) })
                }
            }
        }
        ConnectedButtonPair(
            secondary = { PairButtonLabel(stringResource(R.string.calendars_import), Icons.Outlined.QrCodeScanner) },
            onSecondary = actions.onImport,
            primary = { PairButtonLabel(stringResource(R.string.calendars_new_folder), Icons.Outlined.CreateNewFolder) },
            onPrimary = actions.onNewFolder,
            secondaryEnabled = tree != null,
            primaryEnabled = tree != null,
            modifier = Modifier
                .padding(start = 16.dp, end = 16.dp, top = 12.dp, bottom = 24.dp)
                .testTag(CalendarsTestTags.ACTIONS),
        )
    }
}

/**
 * Header of Calendari: the title over how many folders there are, picked out in the brand colour,
 * and how many sources are hidden.
 */
@Composable
fun calendarsHeader(tree: CalendarTree?): SheetHeaderSpec {
    val scheme = MaterialTheme.colorScheme
    return SheetHeaderSpec(
        title = stringResource(R.string.calendars_title),
        subtitle = if (tree == null) {
            stringResource(R.string.calendars_subtitle_loading)
        } else {
            val total = tree.account.careers.size + tree.folders.size + 1
            val hidden = tree.hiddenCount
            val count = pluralStringResource(R.plurals.calendars_folders_count, total, total)
            val hiddenLabel = if (hidden > 0) pluralStringResource(R.plurals.calendars_hidden_count, hidden, hidden) else null
            buildAnnotatedString {
                withStyle(SpanStyle(color = scheme.primary, fontWeight = FontWeight.Bold)) { append(count) }
                if (hiddenLabel != null) append(" · $hiddenLabel")
            }
        },
    )
}

/** The account's folder: who it is, its careers' folders, then its own sources. */
@Composable
private fun AccountCard(account: AccountFolder, lessonCounts: Map<CareerId, Int>, actions: CalendarsActions) {
    val scheme = MaterialTheme.colorScheme
    FolderSurface(modifier = Modifier.testTag(CalendarsTestTags.ACCOUNT)) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(start = 16.dp, end = 12.dp, top = 14.dp, bottom = 10.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Box(
                modifier = Modifier
                    .size(40.dp)
                    .background(scheme.primaryContainer, CircleShape),
                contentAlignment = Alignment.Center,
            ) {
                Text(
                    text = initialsOf(account.name),
                    style = MaterialTheme.typography.titleSmall,
                    fontWeight = FontWeight.Bold,
                    color = scheme.onPrimaryContainer,
                )
            }
            Spacer(Modifier.width(14.dp))
            Column(modifier = Modifier.weight(1f)) {
                Text(
                    text = account.name,
                    style = MaterialTheme.typography.titleMedium,
                    fontWeight = FontWeight.SemiBold,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.semantics { heading() },
                )
                Text(
                    text = stringResource(R.string.calendars_account_subtitle),
                    style = MaterialTheme.typography.bodySmall,
                    color = scheme.onSurfaceVariant,
                )
            }
            VisibilitySwitch(
                visibility = account.totalVisibility,
                description = stringResource(R.string.calendars_folder_visibility, account.name),
                onToggle = actions.onToggleAccount,
                modifier = Modifier.testTag(CalendarsTestTags.ACCOUNT_SWITCH),
            )
        }
        account.careers.forEach { career ->
            CareerSection(career = career, lessonCount = lessonCounts[career.career.id], actions = actions)
        }
        val otherDeadlines = account.layers.filter { it.source != EventSource.DEADLINE || account.showsOtherDeadlines }
        if (otherDeadlines.isNotEmpty()) {
            Spacer(Modifier.size(4.dp))
            otherDeadlines.forEach { layer ->
                LayerRow(
                    layer = layer,
                    title = if (layer.source == EventSource.DEADLINE) stringResource(R.string.calendars_other_deadlines) else layer.displayName(),
                    subtitle = accountLayerSubtitle(layer.source),
                    actions = actions,
                    indent = 0,
                )
            }
        }
        Spacer(Modifier.size(8.dp))
    }
}

/** A career's folder inside the account's: name and state, its sources when unfolded. */
@Composable
private fun CareerSection(career: CareerFolder, lessonCount: Int?, actions: CalendarsActions) {
    val stateLabel = stringResource(if (career.open) R.string.career_state_active else R.string.career_state_inactive)
    val shown = career.layers.count { it.visible }
    val summary = if (career.collapsed) {
        "$stateLabel · " + stringResource(R.string.calendars_visible_count, shown, career.layers.size)
    } else {
        stateLabel
    }
    FolderHeader(
        node = career,
        title = career.name,
        subtitle = summary,
        leading = null,
        menu = listOf(
            MenuItem(Icons.Outlined.Share, stringResource(R.string.calendars_share)) { actions.onShare(career.scope) },
            MenuItem(Icons.Outlined.EditCalendar, stringResource(R.string.manage_courses_title)) { actions.onManageCourses(career.career.id) },
            MenuItem(Icons.Outlined.IosShare, stringResource(R.string.calendars_export)) { actions.onExport(career.layers.map { it.id }) },
        ),
        actions = actions,
        dimmed = !career.open,
    )
    AnimatedVisibility(visible = !career.collapsed, enter = expandVertically(), exit = shrinkVertically()) {
        Column {
            career.layers.forEach { layer ->
                LayerRow(
                    layer = layer,
                    title = layer.displayName(),
                    subtitle = when (layer.source) {
                        EventSource.LESSON -> lessonsSubtitle(lessonCount, layer)
                        EventSource.EXAM -> stringResource(R.string.calendars_exams_booked)
                        else -> stringResource(R.string.calendars_deadlines_career)
                    },
                    actions = actions,
                    indent = 1,
                    trailingAction = if (layer.source == EventSource.LESSON) {
                        { actions.onManageCourses(career.career.id) }
                    } else {
                        null
                    },
                )
            }
        }
    }
}

/** A folder the student added: its name, where it came from, its sources when unfolded. */
@Composable
private fun UserFolderCard(folder: UserFolder, actions: CalendarsActions) {
    val definition = folder.folder.definition
    val imported = folder.folder.kind == FolderKind.IMPORTED
    val programme = folder.folder.programmeName ?: definition.programmeCode
    FolderSurface(modifier = Modifier.testTag(CalendarsTestTags.folder(folder.folder.id))) {
        Spacer(Modifier.size(6.dp))
        FolderHeader(
            node = folder,
            title = folder.folder.name,
            subtitle = stringResource(if (imported) R.string.calendars_folder_imported else R.string.calendars_folder_programme),
            leading = if (imported) Icons.Outlined.Link else Icons.Outlined.Folder,
            menu = listOf(
                MenuItem(Icons.Outlined.Share, stringResource(R.string.calendars_share)) { actions.onShare(folder.scope) },
                MenuItem(Icons.Outlined.DriveFileRenameOutline, stringResource(R.string.calendars_rename)) { actions.onRename(folder.folder.id) },
                MenuItem(Icons.Outlined.IosShare, stringResource(R.string.calendars_export)) { actions.onExport(folder.layers.map { it.id }) },
                MenuItem(Icons.Outlined.Delete, stringResource(R.string.calendars_delete_folder), destructive = true) { actions.onDelete(folder.folder.id) },
            ),
            actions = actions,
            dimmed = false,
        )
        AnimatedVisibility(visible = !folder.collapsed, enter = expandVertically(), exit = shrinkVertically()) {
            Column {
                folder.layers.forEach { layer ->
                    val count = definition.courses.size
                    LayerRow(
                        layer = layer,
                        title = if (layer.source == EventSource.EXAM) stringResource(R.string.calendars_exam_dates) else layer.displayName(),
                        subtitle = if (layer.source == EventSource.EXAM) {
                            stringResource(R.string.calendars_exam_dates_subtitle)
                        } else {
                            pluralStringResource(R.plurals.calendars_courses_count, count, count) + " · " + programme
                        },
                        actions = actions,
                        indent = 1,
                    )
                }
            }
        }
        Spacer(Modifier.size(8.dp))
    }
}

@Composable
private fun FolderSurface(modifier: Modifier = Modifier, content: @Composable () -> Unit) {
    Surface(
        color = MaterialTheme.colorScheme.surfaceContainer,
        contentColor = MaterialTheme.colorScheme.onSurface,
        shape = RoundedCornerShape(24.dp),
        modifier = modifier.fillMaxWidth(),
    ) {
        Column { content() }
    }
}

private class MenuItem(val icon: ImageVector, val label: String, val destructive: Boolean = false, val onClick: () -> Unit)

/**
 * A folder's heading: the chevron folding it, its name over a second line, its menu and the
 * switch of all its sources, which marks with a dash a folder only partly shown.
 */
@Composable
private fun FolderHeader(
    node: CalendarFolderNode,
    title: String,
    subtitle: String,
    leading: ImageVector?,
    menu: List<MenuItem>,
    actions: CalendarsActions,
    dimmed: Boolean,
) {
    val scheme = MaterialTheme.colorScheme
    val haptic = rememberHapticManager()
    val chevron by animateFloatAsState(if (node.collapsed) -90f else 0f, label = "folder_chevron")
    val foldLabel = stringResource(if (node.collapsed) R.string.calendars_folder_expand else R.string.calendars_folder_collapse, title)
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clickable(onClickLabel = foldLabel) { haptic.tap(); actions.onSetCollapsed(node.scope, !node.collapsed) }
            .padding(start = 12.dp, end = 12.dp, top = 6.dp, bottom = 6.dp)
            .testTag(CalendarsTestTags.folderHeader(node.scope)),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Icon(
            imageVector = Icons.Rounded.ExpandMore,
            contentDescription = null,
            tint = scheme.onSurfaceVariant,
            modifier = Modifier
                .size(22.dp)
                .rotate(chevron),
        )
        Spacer(Modifier.width(8.dp))
        if (leading != null) {
            Box(
                modifier = Modifier
                    .size(36.dp)
                    .background(scheme.secondaryContainer, RoundedCornerShape(12.dp)),
                contentAlignment = Alignment.Center,
            ) {
                Icon(leading, contentDescription = null, tint = scheme.onSecondaryContainer, modifier = Modifier.size(20.dp))
            }
            Spacer(Modifier.width(12.dp))
        }
        Column(
            modifier = Modifier
                .weight(1f)
                .alpha(if (dimmed) 0.72f else 1f),
        ) {
            Text(
                text = title,
                style = MaterialTheme.typography.titleSmall,
                fontWeight = FontWeight.SemiBold,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.semantics { heading() },
            )
            Text(
                text = subtitle,
                style = MaterialTheme.typography.bodySmall,
                color = scheme.onSurfaceVariant,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
        FolderMenu(title = title, items = menu, scope = node.scope)
        VisibilitySwitch(
            visibility = node.visibility,
            description = stringResource(R.string.calendars_folder_visibility, title),
            onToggle = { actions.onToggleFolder(node) },
            modifier = Modifier.testTag(CalendarsTestTags.folderSwitch(node.scope)),
        )
    }
}

@Composable
private fun FolderMenu(title: String, items: List<MenuItem>, scope: CalendarScope) {
    val haptic = rememberHapticManager()
    val scheme = MaterialTheme.colorScheme
    var expanded by remember { mutableStateOf(false) }
    Box {
        IconButton(
            onClick = { haptic.tap(); expanded = true },
            modifier = Modifier.testTag(CalendarsTestTags.folderMenu(scope)),
        ) {
            Icon(
                imageVector = Icons.Outlined.MoreVert,
                contentDescription = stringResource(R.string.calendars_folder_menu, title),
                tint = scheme.onSurfaceVariant,
            )
        }
        DropdownMenu(expanded = expanded, onDismissRequest = { expanded = false }) {
            items.forEach { item ->
                val tint = if (item.destructive) scheme.error else scheme.onSurface
                DropdownMenuItem(
                    text = { Text(item.label, color = tint) },
                    onClick = { haptic.tap(); expanded = false; item.onClick() },
                    leadingIcon = { Icon(item.icon, contentDescription = null, tint = if (item.destructive) scheme.error else scheme.onSurfaceVariant) },
                )
            }
        }
    }
}

/** One source: its chip in its colour, its name over what it holds, and its switch. */
@Composable
private fun LayerRow(
    layer: CalendarLayer,
    title: String,
    subtitle: String,
    actions: CalendarsActions,
    indent: Int,
    trailingAction: (() -> Unit)? = null,
) {
    val scheme = MaterialTheme.colorScheme
    val haptic = rememberHapticManager()
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clickable { haptic.tap(); actions.onOpenLayer(layer) }
            .padding(start = 16.dp + 26.dp * indent, end = 12.dp, top = 8.dp, bottom = 8.dp)
            .testTag(CalendarsTestTags.calendar(layer.id)),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        CalendarChip(layer = layer, size = 36.dp)
        Spacer(Modifier.width(12.dp))
        Column(modifier = Modifier.weight(1f)) {
            Text(
                text = title,
                style = MaterialTheme.typography.bodyLarge,
                fontWeight = FontWeight.Medium,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            Text(
                text = subtitle,
                style = MaterialTheme.typography.bodySmall,
                color = scheme.onSurfaceVariant,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
        if (trailingAction != null) {
            IconButton(onClick = { haptic.tap(); trailingAction() }, modifier = Modifier.testTag(CalendarsTestTags.MANAGE_COURSES)) {
                Icon(Icons.Outlined.EditCalendar, contentDescription = stringResource(R.string.manage_courses_title), tint = scheme.onSurfaceVariant)
            }
        }
        Spacer(Modifier.width(4.dp))
        val description = title
        Switch(
            checked = layer.visible,
            onCheckedChange = { haptic.feather(); actions.onSetVisible(layer, it) },
            modifier = Modifier
                .semantics { contentDescription = description }
                .testTag(CalendarsTestTags.calendarSwitch(layer.id)),
        )
    }
}

/** The switch of a whole folder: on unless all of it is hidden, with a dash when only part shows. */
@Composable
private fun VisibilitySwitch(
    visibility: FolderVisibility,
    description: String,
    onToggle: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val haptic = rememberHapticManager()
    Switch(
        checked = visibility != FolderVisibility.NONE,
        onCheckedChange = { haptic.feather(); onToggle() },
        thumbContent = if (visibility == FolderVisibility.SOME) {
            { Icon(Icons.Rounded.Remove, contentDescription = null, modifier = Modifier.size(SwitchDefaults.IconSize)) }
        } else {
            null
        },
        modifier = modifier.semantics { contentDescription = description },
    )
}

@Composable
private fun ExportTile(onClick: () -> Unit) {
    val scheme = MaterialTheme.colorScheme
    val haptic = rememberHapticManager()
    Surface(
        onClick = { haptic.tap(); onClick() },
        color = scheme.surfaceContainer,
        shape = RoundedCornerShape(24.dp),
        modifier = Modifier
            .fillMaxWidth()
            .testTag(CalendarsTestTags.EXPORT),
    ) {
        Row(
            modifier = Modifier.padding(horizontal = 16.dp, vertical = 14.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Box(
                modifier = Modifier
                    .size(36.dp)
                    .background(scheme.primaryContainer, RoundedCornerShape(12.dp)),
                contentAlignment = Alignment.Center,
            ) {
                Icon(Icons.Outlined.IosShare, contentDescription = null, tint = scheme.onPrimaryContainer, modifier = Modifier.size(20.dp))
            }
            Spacer(Modifier.width(12.dp))
            Column(modifier = Modifier.weight(1f)) {
                Text(stringResource(R.string.calendars_export), style = MaterialTheme.typography.bodyLarge, fontWeight = FontWeight.Medium)
                Text(stringResource(R.string.calendars_export_description), style = MaterialTheme.typography.bodySmall, color = scheme.onSurfaceVariant)
            }
            Icon(Icons.Rounded.ChevronRight, contentDescription = null, tint = scheme.onSurfaceVariant)
        }
    }
}

@Composable
private fun lessonsSubtitle(count: Int?, layer: CalendarLayer): String {
    val colours = if (layer.colorKey == null) stringResource(R.string.calendars_course_colors) else null
    val courses = count?.let { pluralStringResource(R.plurals.calendars_courses_count, it, it) }
    return listOfNotNull(courses, colours).joinToString(" · ").ifEmpty { stringResource(R.string.calendars_course_colors) }
}

@Composable
private fun accountLayerSubtitle(source: EventSource): String = stringResource(
    when (source) {
        EventSource.APPOINTMENT -> R.string.calendars_appointments_account
        EventSource.LIBRARY -> R.string.calendars_library_account
        else -> R.string.calendars_other_deadlines_subtitle
    },
)

private fun initialsOf(name: String): String =
    name.split(' ').filter { it.isNotBlank() }.take(2).joinToString("") { it.take(1).uppercase() }.ifEmpty { "?" }
