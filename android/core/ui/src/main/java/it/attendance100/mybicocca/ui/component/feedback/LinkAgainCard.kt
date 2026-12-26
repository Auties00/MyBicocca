package it.attendance100.mybicocca.ui.component.feedback

import androidx.annotation.StringRes
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Link
import androidx.compose.material3.Button
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import it.attendance100.mybicocca.core.os.rememberHapticManager
import it.attendance100.mybicocca.core.resources.R

const val LINK_AGAIN_CARD_TAG = "link_again_card"

/** On top of a linked service's page when it no longer updates: why, and the way to link it again. */
@Composable
fun LinkAgainCard(@StringRes text: Int, onLinkAgain: () -> Unit, modifier: Modifier = Modifier) {
    val scheme = MaterialTheme.colorScheme
    val haptic = rememberHapticManager()
    Surface(
        shape = RoundedCornerShape(20.dp),
        color = scheme.secondaryContainer,
        contentColor = scheme.onSecondaryContainer,
        modifier = modifier
            .fillMaxWidth()
            .testTag(LINK_AGAIN_CARD_TAG),
    ) {
        Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                Icon(Icons.Outlined.Link, contentDescription = null, modifier = Modifier.size(22.dp))
                Text(text = stringResource(text), style = MaterialTheme.typography.bodyMedium, modifier = Modifier.weight(1f))
            }
            Button(
                onClick = {
                    haptic.tap()
                    onLinkAgain()
                },
                modifier = Modifier.align(Alignment.End),
            ) {
                Text(stringResource(R.string.link_again_action))
            }
        }
    }
}
