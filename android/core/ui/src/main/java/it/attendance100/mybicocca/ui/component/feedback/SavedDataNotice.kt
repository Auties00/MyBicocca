package it.attendance100.mybicocca.ui.component.feedback

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.CloudOff
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import it.attendance100.mybicocca.core.resources.R
import it.attendance100.mybicocca.domain.model.sync.SavedData
import it.attendance100.mybicocca.domain.model.sync.SavedDataShown
import it.attendance100.mybicocca.ui.component.time.relativeTimeLabel
import it.attendance100.mybicocca.ui.theme.LocalIsOnline
import it.attendance100.mybicocca.core.text.asString

/** The kinds of data that are shown from the phone because their last read failed. */
val LocalSavedDataShown = compositionLocalOf<Map<SavedData, SavedDataShown>> { emptyMap() }

/**
 * Above a list that comes from the phone: how old it is, and that the service doesn't answer when
 * that is the reason. Without a network the app-wide band says so already.
 */
@Composable
fun SavedDataNotice(kind: SavedData, modifier: Modifier = Modifier) {
    val shown = LocalSavedDataShown.current[kind] ?: return
    val serviceDown = shown.noAnswer && LocalIsOnline.current
    val readAt = shown.readAt
    if (readAt == null && !serviceDown) return
    val color = MaterialTheme.colorScheme.onSurfaceVariant
    Row(
        modifier = modifier
            .fillMaxWidth()
            .padding(horizontal = 24.dp, vertical = 8.dp),
        horizontalArrangement = Arrangement.spacedBy(10.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Icon(Icons.Outlined.CloudOff, contentDescription = null, tint = color, modifier = Modifier.size(18.dp))
        Column {
            if (serviceDown) {
                Text(text = stringResource(R.string.service_unavailable), style = MaterialTheme.typography.bodySmall, color = color)
            }
            if (readAt != null) {
                Text(
                    text = stringResource(R.string.saved_data_updated, relativeTimeLabel(readAt).asString()),
                    style = MaterialTheme.typography.bodySmall,
                    color = color,
                )
            }
        }
    }
}
