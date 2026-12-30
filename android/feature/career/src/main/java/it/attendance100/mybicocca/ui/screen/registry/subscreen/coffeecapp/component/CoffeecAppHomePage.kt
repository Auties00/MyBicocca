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
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.AccountBalanceWallet
import androidx.compose.material.icons.outlined.CheckCircle
import androidx.compose.material.icons.outlined.ChevronRight
import androidx.compose.material.icons.outlined.Close
import androidx.compose.material.icons.outlined.ErrorOutline
import androidx.compose.material.icons.outlined.Person
import androidx.compose.material.icons.outlined.WarningAmber
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.ripple
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.graphics.ColorFilter
import androidx.compose.ui.graphics.ColorMatrix
import androidx.compose.ui.graphics.Paint
import androidx.compose.ui.graphics.drawscope.drawIntoCanvas
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import it.attendance100.mybicocca.core.resources.R
import it.attendance100.mybicocca.core.os.rememberHapticManager
import it.attendance100.mybicocca.domain.model.account.LinkTrouble
import it.attendance100.mybicocca.domain.model.coffeecapp.CoffeecAppSession
import it.attendance100.mybicocca.ui.component.feedback.LinkAgainCard
import it.attendance100.mybicocca.ui.component.modal.sheetScrollClip
import it.attendance100.mybicocca.ui.component.shape.TopLeftCutRoundedCornerShape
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
    onTopUp: () -> Unit,
    onDismissMessage: (CoffeecAppHomeMessage) -> Unit,
    modifier: Modifier = Modifier,
    onLinkAgain: () -> Unit = {},
) {
    val tagLinked = state.session?.tag != null
    Column(
        modifier = modifier
            .fillMaxWidth()
            .padding(horizontal = 20.dp)
            .sheetScrollClip()
            .verticalScroll(rememberScrollState())
            .padding(bottom = 24.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        state.session?.linkTrouble?.let {
            LinkAgainCard(if (it == LinkTrouble.ENDED) R.string.coffeecapp_link_ended else R.string.link_unclear, onLinkAgain)
        }
        state.message?.let { CoffeecAppMessageBanner(message = it, onDismiss = onDismissMessage) }
        if (state.lowBalance) LowBalanceBanner()

        // Both cards are ways to pay at a dispenser, so they share one heading.
        Text(
            text = stringResource(R.string.coffeecapp_home_use_dispenser),
            style = MaterialTheme.typography.titleMedium,
            fontWeight = FontWeight.SemiBold,
            modifier = Modifier.padding(start = 4.dp, top = 4.dp),
        )
        Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            ActionCard(
                tag = CoffeecAppTestTags.HOME_DISPENSER,
                title = stringResource(R.string.coffeecapp_action_dispenser_title),
                body = stringResource(R.string.coffeecapp_action_dispenser_body),
                onClick = onDispenser,
                modifier = Modifier.weight(1f),
            ) {
                // A little smaller than the fob, which reads lighter at the same height.
                CoffeecAppQrScanArt(
                    modifier = it.graphicsLayer {
                        scaleX = QR_ART_SCALE
                        scaleY = QR_ART_SCALE
                    },
                )
            }
            // Emulating needs a linked tag, so without one this card links it first.
            ActionCard(
                tag = CoffeecAppTestTags.HOME_EMULATE,
                title = stringResource(
                    if (tagLinked) R.string.coffeecapp_action_emulate_title else R.string.coffeecapp_action_link_title,
                ),
                body = stringResource(
                    if (tagLinked) R.string.coffeecapp_action_emulate_body else R.string.coffeecapp_tag_none_body,
                ),
                onClick = if (tagLinked) onEmulate else onLinkTag,
                // Still tappable, to say why it is grey.
                greyed = tagLinked && state.emulationUnsupported,
                modifier = Modifier.weight(1f),
            ) { CoffeecAppFobArt(modifier = it.offset(y = (-16).dp)) }
        }

        TopUpRow(onClick = onTopUp)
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
    greyed: Boolean = false,
    obj: @Composable (Modifier) -> Unit,
) {
    val scheme = MaterialTheme.colorScheme
    val haptic = rememberHapticManager()
    val press = remember { MutableInteractionSource() }
    Box(
        modifier = modifier
            .height(ACTION_CARD_HEIGHT)
            .then(if (greyed) Modifier.greyedOut() else Modifier)
            .testTag(tag)
            .clickable(interactionSource = press, indication = null) { haptic.tap(); onClick() },
    ) {
        Surface(
            modifier = Modifier
                .fillMaxSize()
                .padding(top = ACTION_CARD_ART_OVERHANG),
            shape = TopLeftCutRoundedCornerShape(28.dp, cutHeight = (78.25 + 11).dp, cutWidth = (108 + 11).dp),
            color = scheme.primaryContainer,
        ) {
            Box(modifier = Modifier.fillMaxSize().indication(press, ripple()))
        }
        CoffeecAppDispenserArt(
            modifier = Modifier
                .align(Alignment.TopStart)
                .offset(x = (-6.5).dp)
                .height(ACTION_CARD_DISPENSER_HEIGHT),
        )
        obj(
            Modifier
                .align(Alignment.TopEnd)
                .padding(top = ACTION_CARD_OBJECT_TOP, end = 4.dp)
                .height(ACTION_CARD_OBJECT_HEIGHT)
                .offset(x = 20.dp, y = 20.dp),
        )
        // Above the art, so a title that wraps stays readable where the object reaches down.
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(top = ACTION_CARD_ART_OVERHANG)
                .padding(16.dp),
            verticalArrangement = Arrangement.Bottom,
        ) {
            Text(
                text = title,
                style = MaterialTheme.typography.titleMedium,
                fontWeight = FontWeight.Bold,
                color = scheme.onPrimaryContainer,
                maxLines = 2,
                overflow = TextOverflow.Ellipsis,
            )
            Spacer(Modifier.height(2.dp))
            Text(
                text = body,
                style = MaterialTheme.typography.bodySmall,
                color = scheme.onPrimaryContainer,
                maxLines = 3,
                overflow = TextOverflow.Ellipsis,
            )
        }
    }
}

/** Drained of colour and faded, for a card whose action this phone cannot do. */
private fun Modifier.greyedOut(): Modifier = drawWithContent {
    val paint = Paint().apply {
        colorFilter = ColorFilter.colorMatrix(ColorMatrix().apply { setToSaturation(0f) })
        alpha = 0.55f
    }
    drawIntoCanvas { canvas ->
        canvas.saveLayer(Rect(Offset.Zero, size), paint)
        drawContent()
        canvas.restore()
    }
}

/** Opens the native wallet top-up screen (saved cards + external payment providers). */
@Composable
private fun TopUpRow(onClick: () -> Unit) {
    val scheme = MaterialTheme.colorScheme
    val haptic = rememberHapticManager()
    Surface(
        modifier = Modifier.fillMaxWidth().testTag(CoffeecAppTestTags.HOME_TOP_UP),
        shape = RoundedCornerShape(22.dp),
        color = scheme.surfaceContainerHigh,
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .clickable { haptic.tap(); onClick() }
                .padding(horizontal = 14.dp, vertical = 12.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Surface(shape = RoundedCornerShape(14.dp), color = scheme.secondaryContainer, modifier = Modifier.size(42.dp)) {
                Box(contentAlignment = Alignment.Center) {
                    Icon(
                        Icons.Outlined.AccountBalanceWallet,
                        contentDescription = null,
                        tint = scheme.onSecondaryContainer,
                        modifier = Modifier.size(22.dp),
                    )
                }
            }
            Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text(
                    text = stringResource(R.string.coffeecapp_top_up_wallet_title),
                    style = MaterialTheme.typography.titleSmall,
                    fontWeight = FontWeight.SemiBold,
                )
                Text(
                    text = stringResource(R.string.coffeecapp_top_up_body),
                    style = MaterialTheme.typography.bodySmall,
                    color = scheme.onSurfaceVariant,
                )
            }
            Icon(
                Icons.Outlined.ChevronRight,
                contentDescription = null,
                tint = scheme.onSurfaceVariant,
            )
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

/** How a change went, for a few seconds; an unclear payment stays until it is dismissed. */
@Composable
internal fun CoffeecAppMessageBanner(message: CoffeecAppHomeMessage, onDismiss: (CoffeecAppHomeMessage) -> Unit) {
    val scheme = MaterialTheme.colorScheme
    val unclear = message == CoffeecAppHomeMessage.TopUpUnclear || message == CoffeecAppHomeMessage.PaymentUnclear
    LaunchedEffect(message) {
        if (unclear) return@LaunchedEffect
        delay(2_800)
        onDismiss(message)
    }
    val failed = unclear || message == CoffeecAppHomeMessage.TagRemoveFailed ||
        message == CoffeecAppHomeMessage.DeleteAccountFailed
    Surface(
        shape = RoundedCornerShape(24.dp),
        color = if (failed) scheme.errorContainer else scheme.secondaryContainer,
        contentColor = if (failed) scheme.onErrorContainer else scheme.onSecondaryContainer,
        modifier = Modifier
            .fillMaxWidth()
            .heightIn(min = 48.dp),
    ) {
        Row(
            modifier = Modifier.padding(horizontal = 18.dp, vertical = 10.dp),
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
                        CoffeecAppHomeMessage.ProfileSaved -> R.string.coffeecapp_profile_saved
                        CoffeecAppHomeMessage.EmailUpdated -> R.string.coffeecapp_email_updated
                        CoffeecAppHomeMessage.EmailVerificationSent -> R.string.coffeecapp_email_verification_sent
                        CoffeecAppHomeMessage.PhoneUpdated -> R.string.coffeecapp_phone_updated
                        CoffeecAppHomeMessage.PhoneVerificationSent -> R.string.coffeecapp_phone_verification_sent
                        CoffeecAppHomeMessage.PhoneVerified -> R.string.coffeecapp_phone_verified_msg
                        CoffeecAppHomeMessage.PasswordChanged -> R.string.coffeecapp_password_changed
                        CoffeecAppHomeMessage.CardAdded -> R.string.coffeecapp_payments_card_added
                        CoffeecAppHomeMessage.CardRemoved -> R.string.coffeecapp_payments_card_removed
                        CoffeecAppHomeMessage.TopUpCompleted -> R.string.coffeecapp_topup_success
                        CoffeecAppHomeMessage.TopUpUnclear -> R.string.coffeecapp_topup_unclear
                        CoffeecAppHomeMessage.PaymentUnclear -> R.string.coffeecapp_dispenser_payment_unclear_body
                        CoffeecAppHomeMessage.DeleteAccountFailed -> R.string.coffeecapp_delete_account_failed
                    },
                ),
                style = MaterialTheme.typography.bodyMedium,
                modifier = Modifier.weight(1f, fill = unclear),
            )
            if (unclear) {
                IconButton(onClick = { onDismiss(message) }) {
                    Icon(Icons.Outlined.Close, contentDescription = stringResource(R.string.common_close), modifier = Modifier.size(20.dp))
                }
            }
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

private val ACTION_CARD_HEIGHT = 328.dp
private val ACTION_CARD_ART_OVERHANG = 116.dp
private val ACTION_CARD_DISPENSER_HEIGHT = 232.dp
private val ACTION_CARD_OBJECT_TOP = 92.dp
private val ACTION_CARD_OBJECT_HEIGHT = 152.dp
private const val QR_ART_SCALE = 0.88f

@Preview(name = "CoffeecApp home", widthDp = COFFEECAPP_PREVIEW_WIDTH, heightDp = 560)
@Composable
private fun CoffeecAppHomePreview() {
    CoffeecAppPreviewHost {
        CoffeecAppHomePage(
            state = CoffeecAppPreviewData.homeState,
            onLinkTag = {},
            onEmulate = {},
            onDispenser = {},
            onTopUp = {},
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
            onTopUp = {},
            onDismissMessage = {},
        )
    }
}
