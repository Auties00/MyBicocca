package it.attendance100.mybicocca.ui.screen.calendar.subscreen.eventEditor

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.RadioButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.unit.dp
import it.attendance100.mybicocca.R
import it.attendance100.mybicocca.domain.model.calendar.CalendarEvent
import it.attendance100.mybicocca.ui.component.button.ConnectedButtonPair
import it.attendance100.mybicocca.ui.component.button.PairButtonLabel
import it.attendance100.mybicocca.ui.component.directory.SegmentedTile
import it.attendance100.mybicocca.ui.component.modal.SheetConfirmPage
import it.attendance100.mybicocca.ui.component.modal.SheetHeaderSpec

/**
 * Over a personal event's detail ([SheetRoute.EventScope]): whether an edit, or with [delete] a
 * deletion, is for [event]'s occurrence alone ("Solo questo") or for its whole series ("Tutta la
 * serie"). An event that does not repeat only confirms the deletion. As in the other confirmations
 * the deletion is never the emphasized button: going back is.
 */
@Composable
fun EventScopePage(
    event: CalendarEvent.UserEvent,
    delete: Boolean,
    onChoose: (onlyThis: Boolean) -> Unit,
    onCancel: () -> Unit,
) {
    if (!event.recurring) {
        SheetConfirmPage(
            body = stringResource(R.string.event_scope_delete_body),
            onConfirm = { onChoose(false) },
            onKeep = onCancel,
            confirmLabel = stringResource(R.string.event_delete_confirm),
            modifier = Modifier.testTag(EventEditorTestTags.SCOPE),
        )
        return
    }
    var onlyThis by rememberSaveable { mutableStateOf(true) }
    Column(modifier = Modifier.fillMaxWidth().testTag(EventEditorTestTags.SCOPE)) {
        Text(
            text = stringResource(if (delete) R.string.event_scope_delete_body_recurring else R.string.event_scope_edit_body),
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            modifier = Modifier.padding(horizontal = 24.dp),
        )
        Column(
            modifier = Modifier.padding(start = 16.dp, end = 16.dp, top = 16.dp),
            verticalArrangement = Arrangement.spacedBy(2.dp),
        ) {
            ScopeOption(
                title = stringResource(R.string.event_scope_only),
                subtitle = longDate(event.occurrenceDate).replaceFirstChar { it.uppercase() },
                selected = onlyThis,
                isFirst = true,
                onClick = { onlyThis = true },
                modifier = Modifier.testTag(EventEditorTestTags.SCOPE_ONLY),
            )
            ScopeOption(
                title = stringResource(R.string.event_scope_all),
                subtitle = stringResource(R.string.event_scope_all_description),
                selected = !onlyThis,
                isFirst = false,
                onClick = { onlyThis = false },
                modifier = Modifier.testTag(EventEditorTestTags.SCOPE_ALL),
            )
        }
        val barModifier = Modifier.padding(start = 16.dp, end = 16.dp, top = 20.dp, bottom = 24.dp)
        if (delete) {
            ConnectedButtonPair(
                secondary = { PairButtonLabel(stringResource(R.string.event_delete_confirm)) },
                onSecondary = { onChoose(onlyThis) },
                primary = { PairButtonLabel(stringResource(R.string.common_cancel)) },
                onPrimary = onCancel,
                modifier = barModifier,
            )
        } else {
            ConnectedButtonPair(
                secondary = { PairButtonLabel(stringResource(R.string.common_cancel)) },
                onSecondary = onCancel,
                primary = { PairButtonLabel(stringResource(R.string.event_scope_continue)) },
                onPrimary = { onChoose(onlyThis) },
                modifier = barModifier,
            )
        }
    }
}

/** Header of the scope page: the question over the event's title. */
@Composable
fun eventScopeHeader(event: CalendarEvent.UserEvent?, delete: Boolean): SheetHeaderSpec = SheetHeaderSpec(
    title = stringResource(if (delete) R.string.event_scope_delete_title else R.string.event_scope_edit_title),
    subtitle = event?.title,
)

@Composable
private fun ScopeOption(
    title: String,
    subtitle: String,
    selected: Boolean,
    isFirst: Boolean,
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
        trailing = { RadioButton(selected = selected, onClick = null) },
        modifier = modifier,
    )
}
