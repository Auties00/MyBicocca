package it.attendance100.mybicocca.ui.screen.registry.subscreen.coffeecapp.component

import androidx.compose.foundation.clickable
import androidx.compose.foundation.indication
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.OpenInNew
import androidx.compose.material.icons.outlined.CheckCircle
import androidx.compose.material.icons.outlined.ErrorOutline
import androidx.compose.material.icons.outlined.Nfc
import androidx.compose.material.icons.outlined.Person
import androidx.compose.material.icons.outlined.WarningAmber
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.ripple
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import it.attendance100.mybicocca.R
import it.attendance100.mybicocca.core.os.rememberHapticManager
import it.attendance100.mybicocca.domain.model.coffeecapp.CoffeecAppSession
import it.attendance100.mybicocca.ui.screen.registry.subscreen.coffeecapp.CoffeecAppHomeMessage
import it.attendance100.mybicocca.ui.screen.registry.subscreen.coffeecapp.CoffeecAppTestTags
import it.attendance100.mybicocca.ui.screen.registry.subscreen.coffeecapp.CoffeecAppUiState
import kotlinx.coroutines.delay

/**
 * Landing page of the CoffeecApp sheet, laid out like the canteen's: two big cards for the two
 * ways to pay at a dispenser, each with the dispenser and its own object overflowing the card's
 * top. The account, the linked tag and sign-out live behind the header's account button.
 */
@Composable
internal fun CoffeecAppHomePage(
    state: CoffeecAppUiState,
    onLinkTag: () -> Unit,
    onEmulate: () -> Unit,
    onDispenser: () -> Unit,
    onStopEmulation: () -> Unit,
    onDismissMessage: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val tagLinked = state.session?.tag != null
    Column(
        modifier = modifier
            .fillMaxWidth()
            .verticalScroll(rememberScrollState())
            .padding(start = 20.dp, end = 20.dp, bottom = 24.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        state.homeMessage?.let { CoffeecAppMessageBanner(message = it, onDismiss = onDismissMessage) }
        if (state.lowBalance) LowBalanceBanner()
        if (state.emulation.active) EmulationActiveBanner(onStop = onStopEmulation)

        Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            ActionCard(
                tag = CoffeecAppTestTags.HOME_DISPENSER,
                title = stringResource(R.string.coffeecapp_action_dispenser_title),
                body = stringResource(R.string.coffeecapp_action_dispenser_body),
                onClick = onDispenser,
                modifier = Modifier.weight(1f),
            ) { CoffeecAppQrStickerArt(modifier = it) }
            // Emulating needs a linked tag, so without one this card links it first.
            ActionCard(
                tag = CoffeecAppTestTags.HOME_EMULATE,
                title = stringResource(
                    if (tagLinked) R.string.coffeecapp_action_emulate_title else R.string.coffeecapp_tag_link,
                ),
                body = stringResource(
                    if (tagLinked) R.string.coffeecapp_action_emulate_body else R.string.coffeecapp_tag_none_body,
                ),
                onClick = if (tagLinked) onEmulate else onLinkTag,
                modifier = Modifier.weight(1f),
            ) { CoffeecAppFobArt(modifier = it) }
        }

        TopUpRow()
    }
}

/**
 * A tall card whose artwork overflows its top edge, like the canteen's: the dispenser on the left
 * and the card's own object in front of it on the right. The artwork answers the tap too.
 */
@Composable
private fun ActionCard(
    tag: String,
    title: String,
    body: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    obj: @Composable (Modifier) -> Unit,
) {
    val scheme = MaterialTheme.colorScheme
    val haptic = rememberHapticManager()
    val press = remember { MutableInteractionSource() }
    Box(
        modifier = modifier
            .height(ACTION_CARD_HEIGHT)
            .testTag(tag)
            .clickable(interactionSource = press, indication = null) { haptic.tap(); onClick() },
    ) {
        Surface(
            modifier = Modifier
                .fillMaxSize()
                .padding(top = ACTION_CARD_ART_OVERHANG),
            shape = RoundedCornerShape(28.dp),
            color = scheme.primaryContainer,
            contentColor = scheme.onPrimaryContainer,
        ) {
            Column(
                modifier = Modifier
                    .fillMaxSize()
                    .indication(press, ripple())
                    .padding(16.dp),
                verticalArrangement = Arrangement.Bottom,
            ) {
                Text(
                    text = title,
                    style = MaterialTheme.typography.titleMedium,
                    fontWeight = FontWeight.Bold,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                )
                Spacer(Modifier.height(2.dp))
                Text(
                    text = body,
                    style = MaterialTheme.typography.bodySmall,
                    maxLines = 3,
                    overflow = TextOverflow.Ellipsis,
                )
            }
        }
        CoffeecAppDispenserArt(
            modifier = Modifier
                .align(Alignment.TopStart)
                .offset(x = (-6).dp)
                .height(ACTION_CARD_DISPENSER_HEIGHT),
        )
        obj(
            Modifier
                .align(Alignment.TopEnd)
                .padding(top = ACTION_CARD_OBJECT_TOP, end = 4.dp)
                .height(ACTION_CARD_OBJECT_HEIGHT),
        )
    }
}

/** Topping up happens in the official app: MyBicocca never handles payments. */
@Composable
private fun TopUpRow() {
    val scheme = MaterialTheme.colorScheme
    val haptic = rememberHapticManager()
    val context = LocalContext.current
    Surface(
        modifier = Modifier.fillMaxWidth(),
        shape = RoundedCornerShape(22.dp),
        color = scheme.surfaceContainerHigh,
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .clickable { haptic.tap(); openOfficialCoffeeApp(context) }
                .padding(horizontal = 14.dp, vertical = 12.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Surface(shape = RoundedCornerShape(14.dp), color = scheme.secondaryContainer, modifier = Modifier.size(42.dp)) {
                Box(contentAlignment = Alignment.Center) {
                    Icon(
                        Icons.AutoMirrored.Outlined.OpenInNew,
                        contentDescription = null,
                        tint = scheme.onSecondaryContainer,
                        modifier = Modifier.size(22.dp),
                    )
                }
            }
            Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text(
                    text = stringResource(R.string.coffeecapp_open_official),
                    style = MaterialTheme.typography.titleSmall,
                    fontWeight = FontWeight.SemiBold,
                )
                Text(
                    text = stringResource(R.string.coffeecapp_top_up_body),
                    style = MaterialTheme.typography.bodySmall,
                    color = scheme.onSurfaceVariant,
                )
            }
        }
    }
}

@Composable
private fun LowBalanceBanner() {
    val scheme = MaterialTheme.colorScheme
    Surface(
        shape = RoundedCornerShape(20.dp),
        color = scheme.errorContainer,
        contentColor = scheme.onErrorContainer,
        modifier = Modifier.fillMaxWidth(),
    ) {
        Row(
            modifier = Modifier.padding(horizontal = 14.dp, vertical = 12.dp),
            horizontalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            Icon(Icons.Outlined.WarningAmber, contentDescription = null, modifier = Modifier.size(20.dp))
            Text(text = stringResource(R.string.coffeecapp_wallet_low), style = MaterialTheme.typography.bodyMedium)
        }
    }
}

@Composable
private fun EmulationActiveBanner(onStop: () -> Unit) {
    val scheme = MaterialTheme.colorScheme
    val haptic = rememberHapticManager()
    Surface(
        shape = RoundedCornerShape(20.dp),
        color = scheme.tertiaryContainer,
        contentColor = scheme.onTertiaryContainer,
        modifier = Modifier.fillMaxWidth(),
    ) {
        Row(
            modifier = Modifier.padding(start = 14.dp, end = 6.dp, top = 6.dp, bottom = 6.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Icon(Icons.Outlined.Nfc, contentDescription = null, modifier = Modifier.size(20.dp))
            Text(
                text = stringResource(R.string.coffeecapp_emulate_active),
                style = MaterialTheme.typography.bodyMedium,
                fontWeight = FontWeight.SemiBold,
                modifier = Modifier
                    .weight(1f)
                    .padding(start = 8.dp),
            )
            TextButton(onClick = { haptic.tap(); onStop() }) {
                Text(stringResource(R.string.coffeecapp_emulate_stop))
            }
        }
    }
}

/** The outcome of a tag change, shown for a few seconds on the page that started it. */
@Composable
internal fun CoffeecAppMessageBanner(message: CoffeecAppHomeMessage, onDismiss: () -> Unit) {
    val scheme = MaterialTheme.colorScheme
    LaunchedEffect(message) {
        delay(2_800)
        onDismiss()
    }
    val failed = message == CoffeecAppHomeMessage.TagRemoveFailed
    Surface(
        shape = RoundedCornerShape(18.dp),
        color = if (failed) scheme.errorContainer else scheme.secondaryContainer,
        contentColor = if (failed) scheme.onErrorContainer else scheme.onSecondaryContainer,
        modifier = Modifier.fillMaxWidth(),
    ) {
        Row(
            modifier = Modifier.padding(horizontal = 14.dp, vertical = 10.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            Icon(
                if (failed) Icons.Outlined.ErrorOutline else Icons.Outlined.CheckCircle,
                contentDescription = null,
                modifier = Modifier.size(18.dp),
            )
            Text(
                text = stringResource(
                    when (message) {
                        CoffeecAppHomeMessage.TagLinked -> R.string.coffeecapp_tag_linked
                        CoffeecAppHomeMessage.TagRemoved -> R.string.coffeecapp_tag_removed
                        CoffeecAppHomeMessage.TagRemoveFailed -> R.string.coffeecapp_tag_remove_failed
                    },
                ),
                style = MaterialTheme.typography.bodyMedium,
            )
        }
    }
}

/** Header action of the home page: the account holder's initials, or a person while unknown. */
@Composable
internal fun CoffeecAppAccountAction(session: CoffeecAppSession?, onOpenAccount: () -> Unit) {
    val scheme = MaterialTheme.colorScheme
    val haptic = rememberHapticManager()
    val label = stringResource(R.string.coffeecapp_account_title)
    val initials = session?.initials()
    Surface(
        shape = CircleShape,
        color = scheme.primaryContainer,
        modifier = Modifier
            .padding(end = 12.dp)
            .size(42.dp)
            .testTag(CoffeecAppTestTags.ACCOUNT_BUTTON)
            .clickable { haptic.tap(); onOpenAccount() },
    ) {
        Box(contentAlignment = Alignment.Center, modifier = Modifier.semantics { contentDescription = label }) {
            if (initials != null) {
                Text(
                    text = initials,
                    style = MaterialTheme.typography.titleSmall,
                    fontWeight = FontWeight.Bold,
                    color = scheme.onPrimaryContainer,
                )
            } else {
                Icon(Icons.Outlined.Person, contentDescription = null, tint = scheme.onPrimaryContainer, modifier = Modifier.size(22.dp))
            }
        }
    }
}

/** Two letters from the account holder's name or username, or null when CoffeecApp shared neither. */
internal fun CoffeecAppSession.initials(): String? {
    val words = (name ?: username)?.split(' ', '.', '_', '-')?.filter { it.isNotBlank() }.orEmpty()
    return when {
        words.size >= 2 -> "${words[0].first().uppercaseChar()}${words[1].first().uppercaseChar()}"
        words.size == 1 -> words[0].first().uppercaseChar().toString()
        else -> null
    }
}

private val ACTION_CARD_HEIGHT = 348.dp
private val ACTION_CARD_ART_OVERHANG = 116.dp
private val ACTION_CARD_DISPENSER_HEIGHT = 232.dp
private val ACTION_CARD_OBJECT_TOP = 92.dp
private val ACTION_CARD_OBJECT_HEIGHT = 112.dp

@Preview(name = "CoffeecApp home", widthDp = COFFEECAPP_PREVIEW_WIDTH, heightDp = 560)
@Composable
private fun CoffeecAppHomePreview() {
    CoffeecAppPreviewHost {
        CoffeecAppHomePage(
            state = CoffeecAppPreviewData.homeState,
            onLinkTag = {},
            onEmulate = {},
            onDispenser = {},
            onStopEmulation = {},
            onDismissMessage = {},
        )
    }
}

@Preview(name = "CoffeecApp home, dark, low balance, no tag", widthDp = COFFEECAPP_PREVIEW_WIDTH, heightDp = 640)
@Composable
private fun CoffeecAppHomeLowBalancePreview() {
    CoffeecAppPreviewHost(dark = true) {
        CoffeecAppHomePage(
            state = CoffeecAppPreviewData.lowBalanceState.let { it.copy(session = it.session?.copy(tag = null)) },
            onLinkTag = {},
            onEmulate = {},
            onDispenser = {},
            onStopEmulation = {},
            onDismissMessage = {},
        )
    }
}
