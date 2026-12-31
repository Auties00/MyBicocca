package it.attendance100.mybicocca.ui.screen.registry.subscreen.coffeecapp.component

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.OpenInNew
import androidx.compose.material.icons.outlined.AccountBalanceWallet
import androidx.compose.material.icons.outlined.Add
import androidx.compose.material.icons.outlined.CreditCard
import androidx.compose.material.icons.outlined.Payments
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import it.attendance100.mybicocca.ui.component.button.ConnectedButtonPairDefaults
import it.attendance100.mybicocca.core.os.rememberHapticManager
import it.attendance100.mybicocca.core.resources.R
import it.attendance100.mybicocca.domain.model.coffeecapp.COFFEECAPP_PRESET_TOPUP_MILLI_EUROS
import it.attendance100.mybicocca.domain.model.coffeecapp.CoffeecAppCard
import it.attendance100.mybicocca.domain.model.coffeecapp.CoffeecAppPaymentSystem
import it.attendance100.mybicocca.domain.model.coffeecapp.CoffeecAppUnclear
import it.attendance100.mybicocca.ui.component.button.TextButton
import it.attendance100.mybicocca.ui.component.directory.SegmentedIconChip
import it.attendance100.mybicocca.ui.component.directory.SegmentedTile
import it.attendance100.mybicocca.ui.component.input.accentFieldColors
import it.attendance100.mybicocca.ui.component.modal.sheetScrollClip
import it.attendance100.mybicocca.ui.screen.registry.subscreen.coffeecapp.CoffeecAppHomeMessage
import it.attendance100.mybicocca.ui.screen.registry.subscreen.coffeecapp.CoffeecAppTestTags
import it.attendance100.mybicocca.ui.screen.registry.subscreen.coffeecapp.CoffeecAppUiState
import java.math.BigDecimal
import kotlinx.coroutines.launch

/**
 * Wallet top-up screen: recharge directly with a saved credit card (preset chips + custom amount,
 * handling 3DS automatically when required), add a new card, or pay through an external payment
 * provider (PayPal, Satispay, Google Pay, etc.).
 */
@OptIn(ExperimentalMaterial3ExpressiveApi::class, ExperimentalLayoutApi::class)
@Composable
internal fun CoffeecAppTopUpPage(
    state: CoffeecAppUiState,
    onLoadPaymentSystems: () -> Unit,
    onAddCard: () -> Unit,
    onManageCards: () -> Unit,
    onRechargeWithCard: (CoffeecAppCard, Long) -> Unit,
    onOpenPaymentSystem: (CoffeecAppPaymentSystem) -> Unit,
    onDismissMessage: (CoffeecAppHomeMessage) -> Unit,
    modifier: Modifier = Modifier,
) {
    val scheme = MaterialTheme.colorScheme
    val haptic = rememberHapticManager()
    val session = state.session
    val cards = session?.cards.orEmpty()
    var selectedCardId by rememberSaveable { mutableStateOf<String?>(null) }
    val selectedCard = cards.firstOrNull { it.id == selectedCardId } ?: cards.firstOrNull()
    var selectedPresetMilliEuros by rememberSaveable { mutableStateOf<Long?>(COFFEECAPP_PRESET_TOPUP_MILLI_EUROS.first()) }
    var customAmountText by rememberSaveable { mutableStateOf("") }

    val resolvedMilliEuros: Long? = remember(selectedPresetMilliEuros, customAmountText) {
        if (customAmountText.isNotBlank()) {
            parseEuroAmountToMilliEuros(customAmountText)
        } else {
            selectedPresetMilliEuros
        }
    }

    LaunchedEffect(Unit) { onLoadPaymentSystems() }

    // The page is left at its button, far below the note that the money may have gone out already.
    val scroll = rememberScrollState()
    val scope = rememberCoroutineScope()
    val untold = state.isUntold(CoffeecAppUnclear.Kind.TopUp)
    LaunchedEffect(untold) { if (untold) scroll.animateScrollTo(0) }

    Column(
        modifier = modifier
            .fillMaxWidth()
            .padding(horizontal = 20.dp)
            .sheetScrollClip()
            .verticalScroll(scroll)
            .padding(bottom = 24.dp)
            .testTag(CoffeecAppTestTags.TOPUP_PAGE),
        verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        state.message?.let { CoffeecAppMessageBanner(message = it, onDismiss = onDismissMessage) }
        state.paymentError?.let { CoffeecAppPaymentErrorBanner(it) }

        // Current balance hero card
        Surface(
            shape = RoundedCornerShape(24.dp),
            color = scheme.primaryContainer,
            contentColor = scheme.onPrimaryContainer,
            modifier = Modifier.fillMaxWidth(),
        ) {
            Row(
                modifier = Modifier.padding(horizontal = 20.dp, vertical = 18.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(14.dp),
            ) {
                Surface(
                    shape = RoundedCornerShape(16.dp),
                    color = scheme.primary.copy(alpha = 0.16f),
                    modifier = Modifier.size(46.dp),
                ) {
                    Box(contentAlignment = Alignment.Center) {
                        Icon(Icons.Outlined.AccountBalanceWallet, contentDescription = null)
                    }
                }
                Column(modifier = Modifier.weight(1f)) {
                    Text(
                        text = stringResource(R.string.coffeecapp_wallet_title),
                        style = MaterialTheme.typography.labelLarge,
                        color = scheme.onPrimaryContainer.copy(alpha = 0.8f),
                    )
                    Text(
                        text = session?.wallet?.let { coffeecAppPrice(it.totalBalanceMilliEuros) }
                            ?: stringResource(R.string.coffeecapp_wallet_unknown),
                        style = MaterialTheme.typography.headlineMedium,
                        fontWeight = FontWeight.Bold,
                    )
                }
            }
        }

        // Card recharge section
        Row(
            modifier = Modifier.fillMaxWidth().padding(start = 8.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween,
        ) {
            Text(
                text = stringResource(R.string.coffeecapp_topup_card_section),
                style = MaterialTheme.typography.labelLarge,
                color = scheme.onSurfaceVariant,
            )
            if (cards.isNotEmpty()) {
                TextButton(
                    onClick = { haptic.tap(); onManageCards() },
                    modifier = Modifier.testTag(CoffeecAppTestTags.TOPUP_MANAGE_CARDS),
                ) {
                    Text(stringResource(R.string.coffeecapp_payments_manage))
                }
            }
        }

        if (selectedCard == null) {
            Surface(
                shape = RoundedCornerShape(24.dp),
                color = scheme.surfaceContainer,
                modifier = Modifier.fillMaxWidth(),
            ) {
                Column(
                    modifier = Modifier.padding(20.dp),
                    verticalArrangement = Arrangement.spacedBy(10.dp),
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
                    FilledTonalButton(
                        onClick = { haptic.tap(); onAddCard() },
                        enabled = !state.paymentBusy,
                        shapes = ButtonDefaults.shapes(),
                        modifier = Modifier
                            .fillMaxWidth()
                            .testTag(CoffeecAppTestTags.PAYMENTS_ADD_CARD),
                    ) {
                        if (state.paymentBusy) {
                            CircularProgressIndicator(modifier = Modifier.size(18.dp), strokeWidth = 2.dp)
                            Spacer(Modifier.width(8.dp))
                        } else {
                            Icon(Icons.Outlined.Add, contentDescription = null, modifier = Modifier.size(18.dp))
                            Spacer(Modifier.width(8.dp))
                        }
                        Text(stringResource(R.string.coffeecapp_payments_add_card))
                    }
                }
            }
        } else {
            Surface(
                shape = RoundedCornerShape(24.dp),
                color = scheme.surfaceContainer,
                modifier = Modifier.fillMaxWidth(),
            ) {
                Column(
                    modifier = Modifier.padding(18.dp),
                    verticalArrangement = Arrangement.spacedBy(12.dp),
                ) {
                    // Saved card summary (or selectable chips when multiple cards exist)
                    if (cards.size == 1) {
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(12.dp),
                        ) {
                            SegmentedIconChip(
                                icon = Icons.Outlined.CreditCard,
                                container = scheme.secondaryContainer,
                                onContainer = scheme.onSecondaryContainer,
                                size = 40.dp,
                                cornerRadius = 12.dp,
                                iconSize = 20.dp,
                            )
                            Column(modifier = Modifier.weight(1f)) {
                                Text(
                                    text = selectedCard.maskedNumber,
                                    style = MaterialTheme.typography.titleSmall,
                                    fontWeight = FontWeight.SemiBold,
                                )
                                val meta = listOfNotNull(selectedCard.brand, selectedCard.expiryLabel()).joinToString(" · ")
                                if (meta.isNotBlank()) {
                                    Text(
                                        text = meta,
                                        style = MaterialTheme.typography.bodySmall,
                                        color = scheme.onSurfaceVariant,
                                    )
                                }
                            }
                        }
                    } else {
                        FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            cards.forEach { card ->
                                FilterChip(
                                    selected = card.id == selectedCard.id,
                                    onClick = { haptic.tap(); selectedCardId = card.id },
                                    label = { Text("•••• ${card.lastFour}") },
                                    leadingIcon = {
                                        Icon(Icons.Outlined.CreditCard, contentDescription = null, modifier = Modifier.size(16.dp))
                                    },
                                )
                            }
                        }
                    }

                    Text(
                        text = stringResource(R.string.coffeecapp_topup_amount_label),
                        style = MaterialTheme.typography.labelLarge,
                        color = scheme.onSurfaceVariant,
                    )

                    FlowRow(
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                        verticalArrangement = Arrangement.spacedBy(4.dp),
                    ) {
                        COFFEECAPP_PRESET_TOPUP_MILLI_EUROS.forEach { amountMilli ->
                            val selected = customAmountText.isBlank() && selectedPresetMilliEuros == amountMilli
                            FilterChip(
                                selected = selected,
                                enabled = !state.paymentBusy,
                                onClick = {
                                    haptic.tap()
                                    selectedPresetMilliEuros = amountMilli
                                    customAmountText = ""
                                },
                                label = { Text(coffeecAppPrice(amountMilli, dropWholeCents = true), fontWeight = FontWeight.SemiBold) },
                            )
                        }
                    }

                    OutlinedTextField(
                        value = customAmountText,
                        onValueChange = { input ->
                            val filtered = input.filter { it.isDigit() || it == '.' || it == ',' }
                            customAmountText = filtered
                            if (filtered.isNotBlank()) selectedPresetMilliEuros = null
                        },
                        enabled = !state.paymentBusy,
                        singleLine = true,
                        label = { Text(stringResource(R.string.coffeecapp_topup_custom_amount)) },
                        prefix = { Text("€ ") },
                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                        shape = RoundedCornerShape(18.dp),
                        modifier = Modifier.fillMaxWidth(),
                        colors = accentFieldColors(),
                    )

                    val amountToCharge = resolvedMilliEuros
                    Button(
                        colors = ConnectedButtonPairDefaults.primaryColors(),
                        onClick = {
                            if (amountToCharge != null) {
                                haptic.tap()
                                onRechargeWithCard(selectedCard, amountToCharge)
                            }
                        },
                        enabled = !state.paymentBusy && !untold && amountToCharge != null && amountToCharge >= 1_000L,
                        shapes = ButtonDefaults.shapes(),
                        modifier = Modifier
                            .fillMaxWidth()
                            .heightIn(min = ButtonDefaults.MediumContainerHeight)
                            .testTag(CoffeecAppTestTags.TOPUP_CONFIRM),
                        contentPadding = ButtonDefaults.MediumContentPadding,
                    ) {
                        if (state.paymentBusy) {
                            CircularProgressIndicator(
                                modifier = Modifier.size(18.dp),
                                strokeWidth = 2.dp,
                                color = scheme.onPrimary,
                            )
                            Spacer(Modifier.width(10.dp))
                        }
                        Text(
                            text = if (amountToCharge != null) {
                                stringResource(R.string.coffeecapp_topup_confirm_action, coffeecAppPrice(amountToCharge))
                            } else {
                                stringResource(R.string.coffeecapp_top_up)
                            },
                            style = MaterialTheme.typography.titleMediumEmphasized,
                        )
                    }
                }
            }
        }

        // External payment systems section (PayPal, Satispay, Google Pay, etc.)
        Text(
            text = stringResource(R.string.coffeecapp_topup_other_methods),
            style = MaterialTheme.typography.labelLarge,
            color = scheme.onSurfaceVariant,
            modifier = Modifier.padding(start = 8.dp, top = 4.dp),
        )

        when {
            state.paymentSystemsLoading -> {
                Box(
                    modifier = Modifier.fillMaxWidth().padding(vertical = 16.dp),
                    contentAlignment = Alignment.Center,
                ) {
                    CircularProgressIndicator(modifier = Modifier.size(28.dp), strokeWidth = 2.5.dp)
                }
            }

            state.paymentSystems.isEmpty() -> {
                Text(
                    text = stringResource(R.string.coffeecapp_topup_other_methods_empty),
                    style = MaterialTheme.typography.bodySmall,
                    color = scheme.onSurfaceVariant,
                    modifier = Modifier.padding(horizontal = 8.dp),
                )
            }

            else -> {
                Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                    state.paymentSystems.forEachIndexed { index, system ->
                        SegmentedTile(
                            isFirst = index == 0,
                            isLast = index == state.paymentSystems.lastIndex,
                            title = system.displayName,
                            subtitle = stringResource(R.string.coffeecapp_topup_external_subtitle),
                            onClick = {
                                haptic.tap()
                                if (untold) scope.launch { scroll.animateScrollTo(0) } else onOpenPaymentSystem(system)
                            },
                            leading = {
                                SegmentedIconChip(
                                    icon = Icons.Outlined.Payments,
                                    container = scheme.surfaceContainerHighest,
                                    onContainer = scheme.onSurfaceVariant,
                                    size = 40.dp,
                                    cornerRadius = 12.dp,
                                    iconSize = 20.dp,
                                )
                            },
                            trailing = {
                                Icon(
                                    imageVector = Icons.AutoMirrored.Outlined.OpenInNew,
                                    contentDescription = null,
                                    tint = scheme.onSurfaceVariant,
                                )
                            },
                        )
                    }
                }
            }
        }

        Spacer(Modifier.height(4.dp))
    }
}

internal fun parseEuroAmountToMilliEuros(raw: String): Long? {
    val normalized = raw.trim().replace(',', '.')
    if (normalized.isBlank()) return null
    val decimal = runCatching { BigDecimal(normalized) }.getOrNull() ?: return null
    if (decimal < BigDecimal.ONE || decimal > BigDecimal(500)) return null
    return decimal.movePointRight(3).toLong()
}
