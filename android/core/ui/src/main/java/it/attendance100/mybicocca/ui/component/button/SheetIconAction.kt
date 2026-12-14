package it.attendance100.mybicocca.ui.component.button

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilledIconButton
import androidx.compose.material3.FilledTonalIconButton
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButtonDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.PlainTooltip
import androidx.compose.material3.Text
import androidx.compose.material3.TooltipAnchorPosition
import androidx.compose.material3.TooltipBox
import androidx.compose.material3.TooltipDefaults
import androidx.compose.material3.rememberTooltipState
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.unit.dp
import it.attendance100.mybicocca.core.os.rememberHapticManager
import it.attendance100.mybicocca.ui.theme.LocalDarkTheme

/**
 * A round, icon-only action in a sheet header's trailing slot. [label] is both its content
 * description and the tooltip a long press shows. [brand] fills it with the brand colour, for the
 * sheet's main action (Prenota, Rileva presenza); otherwise it is tonal.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun SheetIconAction(
    icon: ImageVector,
    label: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
    brand: Boolean = false,
) {
    val haptic = rememberHapticManager()
    val scheme = MaterialTheme.colorScheme
    val dark = LocalDarkTheme.current
    TooltipBox(
        positionProvider = TooltipDefaults.rememberTooltipPositionProvider(TooltipAnchorPosition.Below),
        tooltip = { PlainTooltip { Text(label) } },
        state = rememberTooltipState(),
        modifier = modifier,
    ) {
        val content: @Composable () -> Unit = {
            Icon(imageVector = icon, contentDescription = label, modifier = Modifier.size(22.dp))
        }
        val click = { haptic.tap(); onClick() }
        if (brand) {
            FilledIconButton(
                onClick = click,
                enabled = enabled,
                colors = IconButtonDefaults.filledIconButtonColors(
                    containerColor = if (dark) scheme.primaryContainer else scheme.primary,
                    contentColor = if (dark) scheme.onPrimaryContainer else scheme.onPrimary,
                ),
                modifier = Modifier.size(48.dp),
                content = content,
            )
        } else {
            FilledTonalIconButton(
                onClick = click,
                enabled = enabled,
                colors = IconButtonDefaults.filledTonalIconButtonColors(
                    containerColor = scheme.surfaceContainerHighest,
                    contentColor = scheme.onSurface,
                ),
                modifier = Modifier.size(48.dp),
                content = content,
            )
        }
    }
}

/**
 * The trailing slot of a sheet header holding [SheetIconAction]s (a drop-down filter first, then
 * the action, at most two): their circles line up with the 16dp edge of the sheet's cards.
 */
@Composable
fun SheetHeaderActions(content: @Composable RowScope.() -> Unit) {
    Row(
        modifier = Modifier.padding(end = 4.dp),
        horizontalArrangement = Arrangement.spacedBy(8.dp),
        verticalAlignment = Alignment.CenterVertically,
        content = content,
    )
}
