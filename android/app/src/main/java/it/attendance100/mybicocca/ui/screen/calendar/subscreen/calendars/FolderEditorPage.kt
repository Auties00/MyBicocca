package it.attendance100.mybicocca.ui.screen.calendar.subscreen.calendars

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import it.attendance100.mybicocca.R
import it.attendance100.mybicocca.core.os.rememberHapticManager
import it.attendance100.mybicocca.domain.model.calendar.CalendarCatalog
import it.attendance100.mybicocca.domain.model.calendar.CalendarFolder
import it.attendance100.mybicocca.domain.model.calendar.CalendarId
import it.attendance100.mybicocca.domain.model.calendar.CatalogCalendar
import it.attendance100.mybicocca.ui.component.button.MorphKnob
import it.attendance100.mybicocca.ui.component.directory.segmentedShape
import it.attendance100.mybicocca.ui.component.modal.SheetHeaderSpec
import it.attendance100.mybicocca.ui.component.modal.SheetLoadingIndicator

/**
 * A folder's page in the Calendari sheet ([SheetRoute.FolderEditor]): its name and which calendars
 * it holds, checked off the whole list. A calendar sits in one folder at most, so checking one
 * filed elsewhere moves it here. Deleting the folder keeps its calendars.
 */
@Composable
fun FolderEditorPage(
    state: FolderEditorState?,
    catalog: CalendarCatalog?,
    onNameChange: (String) -> Unit,
    onToggleMember: (CalendarId) -> Unit,
    onDelete: () -> Unit,
    onSave: () -> Unit,
) {
    if (state == null || catalog == null) {
        SheetLoadingIndicator(
            label = stringResource(R.string.calendars_subtitle_loading),
            modifier = Modifier.fillMaxWidth().heightIn(min = 220.dp),
        )
        return
    }
    val foldersById = catalog.folders.associateBy { it.id }
    Column(modifier = Modifier.fillMaxWidth().testTag(CalendarsTestTags.FOLDER_EDITOR)) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .weight(1f, fill = false)
                .verticalScroll(rememberScrollState()),
        ) {
            NameField(
                value = state.draft.name,
                problem = state.nameProblem.takeIf { state.draft.name != state.initial.name },
                enabled = !state.saving,
                onValueChange = onNameChange,
            )
            EditorSectionLabel(stringResource(R.string.calendars_folder_members))
            catalog.calendars.forEachIndexed { index, entry ->
                val elsewhere = entry.settings.folderId
                    ?.takeIf { it != state.folderId }
                    ?.let { foldersById[it] }
                MemberTile(
                    entry = entry,
                    checked = entry.id in state.draft.members,
                    elsewhere = elsewhere,
                    enabled = !state.saving,
                    isFirst = index == 0,
                    isLast = index == catalog.calendars.lastIndex,
                    onToggle = { onToggleMember(entry.id) },
                    modifier = Modifier
                        .padding(horizontal = 16.dp)
                        .padding(bottom = if (index == catalog.calendars.lastIndex) 0.dp else 2.dp),
                )
            }
            Text(
                text = stringResource(R.string.calendars_folder_members_hint),
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.padding(start = 24.dp, end = 24.dp, top = 10.dp),
            )
            Spacer(Modifier.height(8.dp))
        }
        EditorActions(
            saveLabel = stringResource(if (state.isNew) R.string.calendars_create_folder else R.string.calendars_save),
            deleteLabel = stringResource(R.string.calendars_delete_folder),
            canSave = state.canSave,
            saving = state.saving,
            saveError = state.saveError,
            onSave = onSave,
            onDelete = onDelete.takeIf { !state.isNew },
        )
    }
}

/** Header of a folder's page: its name over how many calendars it holds. */
@Composable
fun folderEditorHeader(folder: CalendarFolder?, members: Int, onBack: (() -> Unit)?): SheetHeaderSpec =
    if (folder == null) {
        SheetHeaderSpec(
            title = stringResource(R.string.calendars_new_folder),
            subtitle = stringResource(R.string.calendars_new_folder_subtitle),
            onBack = onBack,
        )
    } else {
        SheetHeaderSpec(
            title = folder.name,
            subtitle = pluralStringResource(R.plurals.calendars_count, members, members),
            onBack = onBack,
        )
    }

/** One calendar to check into the folder, saying which folder it would leave. */
@Composable
private fun MemberTile(
    entry: CatalogCalendar,
    checked: Boolean,
    elsewhere: CalendarFolder?,
    enabled: Boolean,
    isFirst: Boolean,
    isLast: Boolean,
    onToggle: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val scheme = MaterialTheme.colorScheme
    val haptic = rememberHapticManager()
    Surface(
        color = scheme.surfaceContainer,
        contentColor = scheme.onSurface,
        shape = segmentedShape(isFirst = isFirst, isLast = isLast),
        modifier = modifier.fillMaxWidth(),
    ) {
        Row(
            modifier = Modifier
                .toggleable(
                    value = checked,
                    enabled = enabled,
                    role = Role.Checkbox,
                    onValueChange = { haptic.feather(); onToggle() },
                )
                .heightIn(min = 64.dp)
                .padding(start = 12.dp, end = 14.dp, top = 10.dp, bottom = 10.dp)
                .testTag(CalendarsTestTags.member(entry.id)),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            MorphKnob(checked = checked)
            Spacer(Modifier.width(14.dp))
            Column(modifier = Modifier.weight(1f)) {
                Text(
                    text = entry.displayName(),
                    style = MaterialTheme.typography.titleMedium,
                    fontWeight = FontWeight.SemiBold,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
                if (elsewhere != null) {
                    Text(
                        text = stringResource(R.string.calendars_folder_now_in, elsewhere.name),
                        style = MaterialTheme.typography.bodySmall,
                        color = scheme.onSurfaceVariant,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
            }
            Spacer(Modifier.width(8.dp))
            CalendarChip(entry, size = 36.dp)
        }
    }
}
