package it.attendance100.mybicocca.ui.screen.account.subscreen.accountSwitcher.component

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import it.attendance100.mybicocca.ui.theme.BicoccaTheme
import it.attendance100.mybicocca.ui.theme.PreviewBgLowest
import it.attendance100.mybicocca.core.os.rememberHapticManager
import it.attendance100.mybicocca.R

private val CardShape = RoundedCornerShape(28.dp)

/**
 * "Aggiungi un altro account" tile closing the roster: a plus glyph on a primary-container
 * disc beside the label. The fill matches the bottom sheet's own background
 * (`surfaceContainerLow`) with an `outlineVariant` stroke, so the tile is visually
 * identical to an inactive account tile — they form one "outlined slot" family below the
 * filled active card.
 *
 * Opening the sign-in morphs the tile into the sign-in's exit button: [morphModifier] carries the
 * shared bounds, while [glyphModifier] and [labelModifier] let the plus disc shrink away and the
 * label fade.
 */
@Composable
fun AddAccountCard(
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    morphModifier: Modifier = Modifier,
    glyphModifier: Modifier = Modifier,
    labelModifier: Modifier = Modifier,
) {
    val haptic = rememberHapticManager()
    val scheme = MaterialTheme.colorScheme
    Surface(
        onClick = { haptic.tap(); onClick() },
        shape = CardShape,
        color = scheme.surfaceContainerLow,
        border = BorderStroke(width = 1.dp, color = scheme.outlineVariant),
        modifier = modifier
            .then(morphModifier)
            .fillMaxWidth(),
    ) {
        Row(
            modifier = Modifier.padding(horizontal = 16.dp, vertical = 16.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(14.dp),
        ) {
            Box(
                modifier = glyphModifier
                    .size(48.dp)
                    .clip(CircleShape)
                    .background(scheme.primaryContainer),
                contentAlignment = Alignment.Center,
            ) {
                Icon(
                    imageVector = Icons.Default.Add,
                    contentDescription = null,
                    tint = scheme.onPrimaryContainer,
                )
            }
            Text(
                text = stringResource(R.string.account_switcher_add_account),
                style = MaterialTheme.typography.titleMedium,
                fontWeight = FontWeight.Medium,
                color = scheme.onSurface,
                modifier = labelModifier,
            )
        }
    }
}

@Preview(showBackground = true)
@Composable
private fun AddAccountCardPreview() {
    BicoccaTheme(dark = false) { AddAccountCard(onClick = {}) }
}

@Preview(showBackground = true, uiMode = android.content.res.Configuration.UI_MODE_NIGHT_YES, backgroundColor = PreviewBgLowest)
@Composable
private fun AddAccountCardDarkPreview() {
    BicoccaTheme(dark = true) { AddAccountCard(onClick = {}) }
}
