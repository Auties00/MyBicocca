package it.attendance100.mybicocca.ui.screen.registry.subscreen.coffeecapp.component

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.wrapContentHeight
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Add
import androidx.compose.material.icons.outlined.DeleteOutline
import androidx.compose.material.icons.outlined.CreditCard
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import it.attendance100.mybicocca.ui.component.button.ConnectedButtonPairDefaults
import it.attendance100.mybicocca.core.os.rememberHapticManager
import it.attendance100.mybicocca.core.resources.R
import it.attendance100.mybicocca.domain.model.coffeecapp.CoffeecAppCard
import it.attendance100.mybicocca.ui.component.button.TextButton
import it.attendance100.mybicocca.ui.component.directory.SegmentedIconChip
import it.attendance100.mybicocca.ui.component.directory.SegmentedTile
import it.attendance100.mybicocca.ui.component.modal.sheetScrollClip
import it.attendance100.mybicocca.ui.screen.registry.subscreen.coffeecapp.CoffeecAppHomeMessage
import it.attendance100.mybicocca.ui.screen.registry.subscreen.coffeecapp.CoffeecAppTestTags
import it.attendance100.mybicocca.ui.screen.registry.subscreen.coffeecapp.CoffeecAppUiState

/** The expiry as "Expires MM/YY"; BitX sends it as an ISO date-time. */
@Composable
internal fun CoffeecAppCard.expiryLabel(): String? {
    val raw = expiration?.takeIf { it.isNotBlank() } ?: return null
    val monthYear = ISO_EXPIRY.find(raw)?.let { "${it.groupValues[2]}/${it.groupValues[1].takeLast(2)}" } ?: raw
    return stringResource(R.string.coffeecapp_payments_card_expires, monthYear)
}

private val ISO_EXPIRY = Regex("""^(\d{4})-(\d{2})-""")

/**
 * Sits at the top of a scrolling sheet page, so it has the clip's 24dp corners and is at least twice
 * that tall: the clip and its own shape then coincide, a pill on one line.
 */
@Composable
internal fun CoffeecAppPaymentErrorBanner(error: String) {
    Surface(
        shape = RoundedCornerShape(24.dp),
        color = MaterialTheme.colorScheme.errorContainer,
        contentColor = MaterialTheme.colorScheme.onErrorContainer,
        modifier = Modifier
            .fillMaxWidth()
            .heightIn(min = 48.dp),
    ) {
        Text(
            text = error,
            style = MaterialTheme.typography.bodyMedium,
            modifier = Modifier
                .wrapContentHeight()
                .padding(horizontal = 18.dp, vertical = 10.dp),
        )
    }
}

/** Saved credit/debit cards management: inspect saved cards, add via BitX hosted WebView, or remove. */
@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
internal fun CoffeecAppPaymentMethodsPage(
    state: CoffeecAppUiState,
    onAddCard: () -> Unit,
    onRemoveCard: (CoffeecAppCard) -> Unit,
    onDismissMessage: (CoffeecAppHomeMessage) -> Unit,
    modifier: Modifier = Modifier,
) {
    val scheme = MaterialTheme.colorScheme
    val haptic = rememberHapticManager()
    val cards = state.session?.cards.orEmpty()
    var cardToRemove by remember { mutableStateOf<CoffeecAppCard?>(null) }

    Column(
        modifier = modifier
            .fillMaxWidth()
            .padding(horizontal = 20.dp)
            .sheetScrollClip()
            .verticalScroll(rememberScrollState())
            .padding(bottom = 24.dp)
            .testTag(CoffeecAppTestTags.PAYMENTS_PAGE),
        verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        state.message?.let { CoffeecAppMessageBanner(message = it, onDismiss = onDismissMessage) }
        state.paymentError?.let { CoffeecAppPaymentErrorBanner(it) }

        if (cards.isEmpty()) {
            Surface(
                shape = RoundedCornerShape(24.dp),
                color = scheme.surfaceContainer,
                modifier = Modifier.fillMaxWidth(),
            ) {
                Column(
                    modifier = Modifier.padding(20.dp),
                    verticalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    Text(
                        text = stringResource(R.string.coffeecapp_payments_no_card),
                        style = MaterialTheme.typography.titleMedium,
                        fontWeight = FontWeight.SemiBold,
                    )
                    Text(
                        text = stringResource(R.string.coffeecapp_payments_no_card_body),
                        style = MaterialTheme.typography.bodyMedium,
                        color = scheme.onSurfaceVariant,
                    )
                }
            }
        } else {
            Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                cards.forEachIndexed { index, card ->
                    val subtitle = listOfNotNull(card.brand, card.expiryLabel()).joinToString(" · ").ifBlank { null }
                    SegmentedTile(
                        isFirst = index == 0,
                        isLast = index == cards.lastIndex,
                        title = card.maskedNumber,
                        subtitle = subtitle,
                        leading = {
                            SegmentedIconChip(
                                icon = Icons.Outlined.CreditCard,
                                container = scheme.secondaryContainer,
                                onContainer = scheme.onSecondaryContainer,
                                size = 40.dp,
                                cornerRadius = 12.dp,
                                iconSize = 20.dp,
                            )
                        },
                        trailing = {
                            IconButton(
                                onClick = { haptic.tap(); cardToRemove = card },
                                enabled = !state.paymentBusy,
                            ) {
                                Icon(
                                    imageVector = Icons.Outlined.DeleteOutline,
                                    contentDescription = stringResource(R.string.coffeecapp_payments_remove_card),
                                    tint = scheme.error,
                                )
                            }
                        },
                    )
                }
            }
        }

        Button(
            colors = ConnectedButtonPairDefaults.primaryColors(),
            onClick = { haptic.tap(); onAddCard() },
            enabled = !state.paymentBusy,
            shapes = ButtonDefaults.shapes(),
            modifier = Modifier
                .fillMaxWidth()
                .heightIn(min = ButtonDefaults.MediumContainerHeight)
                .testTag(CoffeecAppTestTags.PAYMENTS_ADD_CARD),
            contentPadding = ButtonDefaults.MediumContentPadding,
        ) {
            if (state.paymentBusy) {
                CircularProgressIndicator(
                    modifier = Modifier.size(18.dp),
                    strokeWidth = 2.dp,
                    color = scheme.onPrimary,
                )
                Spacer(Modifier.width(10.dp))
            } else {
                Icon(Icons.Outlined.Add, contentDescription = null, modifier = Modifier.size(20.dp))
                Spacer(Modifier.width(8.dp))
            }
            Text(
                text = stringResource(R.string.coffeecapp_payments_add_card),
                style = MaterialTheme.typography.titleMediumEmphasized,
            )
        }
        Spacer(Modifier.height(4.dp))
    }

    cardToRemove?.let { target ->
        AlertDialog(
            onDismissRequest = { cardToRemove = null },
            title = { Text(stringResource(R.string.coffeecapp_payments_remove_card_title)) },
            text = { Text(stringResource(R.string.coffeecapp_payments_remove_card_body, target.maskedNumber)) },
            confirmButton = {
                TextButton(
                    onClick = {
                        cardToRemove = null
                        onRemoveCard(target)
                    },
                ) { Text(stringResource(R.string.coffeecapp_payments_remove_card)) }
            },
            dismissButton = {
                TextButton(onClick = { cardToRemove = null }) {
                    Text(stringResource(R.string.common_cancel))
                }
            },
        )
    }
}

@Preview(widthDp = 360)
@Composable
private fun CoffeecAppPaymentErrorBannerPreview() {
    MaterialTheme {
        CoffeecAppPaymentErrorBanner(stringResource(R.string.coffeecapp_payments_add_card_unavailable))
    }
}
