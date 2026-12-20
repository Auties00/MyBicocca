package it.attendance100.mybicocca.ui.component.setting

import androidx.compose.animation.core.animateDpAsState
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.selection.toggleable
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.TextLayoutResult
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import it.attendance100.mybicocca.core.os.rememberHapticManager
import it.attendance100.mybicocca.ui.component.search.LocalSearchSquiggleState
import it.attendance100.mybicocca.ui.component.search.drawTitleSearchSquiggle
import it.attendance100.mybicocca.ui.theme.BicoccaTheme

/**
 * A boolean setting as a full-width tile, like the system Settings app: the whole tile, edge to
 * edge, toggles it with a plain surface ripple, and the switch only shows the state. Tiles stack
 * with no gap between them; the 20 dp side inset is inside the tile.
 */
@Composable
fun SettingSwitchTile(
    title: String,
    subtitle: String?,
    checked: Boolean,
    onCheckedChange: (Boolean) -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
    forceHaptic: Boolean = false,
) {
    val haptic = rememberHapticManager()
    Row(
        modifier = modifier
            .fillMaxWidth()
            .toggleable(
                value = checked,
                enabled = enabled,
                role = Role.Switch,
                onValueChange = {
                    haptic.tap(force = forceHaptic)
                    onCheckedChange(it)
                },
            )
            .padding(horizontal = 20.dp, vertical = 12.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Column(modifier = Modifier.weight(1f)) {
            var titleLayout by remember { mutableStateOf<TextLayoutResult?>(null) }
            val squiggleActive = LocalSearchSquiggleState.current?.isVisible == true
            val squiggleGap by animateDpAsState(
                targetValue = if (squiggleActive) 4.dp else 0.dp,
                label = "settingSwitchTileSquiggleGap",
            )
            Text(
                text = title,
                style = MaterialTheme.typography.titleMedium,
                fontWeight = FontWeight.SemiBold,
                onTextLayout = { titleLayout = it },
                modifier = Modifier.drawTitleSearchSquiggle(titleLayout),
            )
            if (squiggleGap > 0.dp) Spacer(Modifier.height(squiggleGap))
            if (subtitle != null) {
                Text(
                    text = subtitle,
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
        }
        Spacer(Modifier.width(12.dp))
        Switch(checked = checked, onCheckedChange = null, enabled = enabled)
    }
}

@Preview(showBackground = true)
@Composable
private fun SettingSwitchTilePreview() {
    BicoccaTheme(dark = false) {
        Column {
            SettingSwitchTile("Schermo privato", "Nasconde l'app nelle app recenti", checked = true, onCheckedChange = {})
            SettingSwitchTile("Segnalazione arresti", "Invia i report degli arresti anomali", checked = false, onCheckedChange = {})
        }
    }
}
