package it.attendance100.mybicocca.ui.screen.account.subscreen.accountSwitcher.component

import android.content.res.Configuration
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.ArrowUpward
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import it.attendance100.mybicocca.R
import it.attendance100.mybicocca.core.os.rememberHapticManager
import it.attendance100.mybicocca.ui.screen.account.subscreen.accountSwitcher.AccountSwitcherTestTags
import it.attendance100.mybicocca.ui.theme.BicoccaTheme
import it.attendance100.mybicocca.ui.theme.PreviewBgLowest

/**
 * The wide up-arrow button atop the add-account sign-in that returns to the roster. The roster's
 * add-account tile morphs into it through [morphModifier]; [arrowModifier] fades the arrow in.
 */
@Composable
fun AddAccountExitButton(
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
    morphModifier: Modifier = Modifier,
    arrowModifier: Modifier = Modifier,
) {
    val haptic = rememberHapticManager()
    val scheme = MaterialTheme.colorScheme
    OutlinedButton(
        onClick = { haptic.tap(); onClick() },
        enabled = enabled,
        shape = CircleShape,
        colors = ButtonDefaults.outlinedButtonColors(contentColor = scheme.onSurface),
        border = BorderStroke(1.dp, scheme.outlineVariant),
        modifier = modifier
            .then(morphModifier)
            .fillMaxWidth()
            .height(48.dp)
            .testTag(AccountSwitcherTestTags.ADD_ACCOUNT_EXIT),
    ) {
        Icon(
            imageVector = Icons.Rounded.ArrowUpward,
            contentDescription = stringResource(R.string.onboarding_close),
            modifier = arrowModifier,
        )
    }
}

/** The two ends of the morph: the exit button and the tile it grows from. */
@Composable
private fun MorphEndsPreviewContent(dark: Boolean) {
    BicoccaTheme(dark = dark) {
        Column(Modifier.padding(16.dp)) {
            AddAccountExitButton(onClick = {})
            AddAccountCard(onClick = {}, modifier = Modifier.padding(top = 16.dp))
        }
    }
}

@Preview(showBackground = true)
@Composable
private fun AddAccountExitButtonPreview() = MorphEndsPreviewContent(dark = false)

@Preview(showBackground = true, uiMode = Configuration.UI_MODE_NIGHT_YES, backgroundColor = PreviewBgLowest)
@Composable
private fun AddAccountExitButtonDarkPreview() = MorphEndsPreviewContent(dark = true)
