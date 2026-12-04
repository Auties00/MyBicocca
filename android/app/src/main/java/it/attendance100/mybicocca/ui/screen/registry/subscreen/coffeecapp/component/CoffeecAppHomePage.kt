package it.attendance100.mybicocca.ui.screen.registry.subscreen.coffeecapp.component

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.Logout
import androidx.compose.material.icons.outlined.CheckCircle
import androidx.compose.material.icons.outlined.ChevronRight
import androidx.compose.material.icons.outlined.Coffee
import androidx.compose.material.icons.outlined.ErrorOutline
import androidx.compose.material.icons.outlined.Nfc
import androidx.compose.material.icons.outlined.QrCodeScanner
import androidx.compose.material.icons.outlined.WarningAmber
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.LocalContentColor
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import it.attendance100.mybicocca.R
import it.attendance100.mybicocca.core.os.rememberHapticManager
import it.attendance100.mybicocca.ui.screen.registry.subscreen.coffeecapp.CoffeecAppHomeMessage
import it.attendance100.mybicocca.ui.screen.registry.subscreen.coffeecapp.CoffeecAppTestTags
import it.attendance100.mybicocca.ui.screen.registry.subscreen.coffeecapp.CoffeecAppUiState
import kotlinx.coroutines.delay

/** The Coffee cApp landing page: wallet, linked tag, and the two things the tag is for. */
@Composable
internal fun CoffeecAppHomePage(
    state: CoffeecAppUiState,
    onLinkTag: () -> Unit,
    onEmulate: () -> Unit,
    onDispenser: () -> Unit,
    onStopEmulation: () -> Unit,
    onRemoveTag: () -> Unit,
    onDismissMessage: () -> Unit,
    onLogout: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val scheme = MaterialTheme.colorScheme
    val haptic = rememberHapticManager()
    val context = LocalContext.current
    var showRemoveConfirm by remember { mutableStateOf(false) }
    val session = state.session

    LaunchedEffect(state.homeMessage) {
        if (state.homeMessage != null) {
            delay(2_800)
            onDismissMessage()
        }
    }

    Column(
        modifier = modifier
            .fillMaxWidth()
            .verticalScroll(rememberScrollState())
            .padding(start = 20.dp, end = 20.dp, bottom = 24.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        state.homeMessage?.let { message ->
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

        Surface(
            shape = RoundedCornerShape(28.dp),
            color = scheme.primaryContainer,
            contentColor = scheme.onPrimaryContainer,
            modifier = Modifier
                .fillMaxWidth()
                .testTag(CoffeecAppTestTags.HOME_BALANCE),
        ) {
            Column(modifier = Modifier.padding(20.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Surface(shape = CircleShape, color = scheme.primary.copy(alpha = 0.14f)) {
                        Icon(
                            Icons.Outlined.Coffee,
                            contentDescription = null,
                            modifier = Modifier.padding(8.dp).size(24.dp),
                        )
                    }
                    Spacer(Modifier.width(10.dp))
                    Text(
                        text = stringResource(R.string.coffeecapp_wallet_title),
                        style = MaterialTheme.typography.titleSmall,
                        fontWeight = FontWeight.SemiBold,
                    )
                }
                Spacer(Modifier.height(14.dp))
                Text(
                    text = session?.wallet?.let { coffeecAppPrice(it.totalBalanceMilliEuros) }
                        ?: stringResource(R.string.coffeecapp_wallet_unknown),
                    fontSize = 40.sp,
                    lineHeight = 44.sp,
                    fontWeight = FontWeight.Bold,
                )
            }
        }

        if (state.lowBalance) {
            Surface(
                shape = RoundedCornerShape(20.dp),
                color = scheme.errorContainer,
                contentColor = scheme.onErrorContainer,
                modifier = Modifier.fillMaxWidth(),
            ) {
                Column(modifier = Modifier.padding(start = 14.dp, end = 6.dp, top = 12.dp, bottom = 4.dp)) {
                    Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        Icon(Icons.Outlined.WarningAmber, contentDescription = null, modifier = Modifier.size(20.dp))
                        Text(
                            text = stringResource(R.string.coffeecapp_wallet_low),
                            style = MaterialTheme.typography.bodyMedium,
                        )
                    }
                    TextButton(
                        onClick = { haptic.tap(); openOfficialCoffeeApp(context) },
                        colors = ButtonDefaults.textButtonColors(
                            contentColor = LocalContentColor.current,
                        ),
                    ) { Text(stringResource(R.string.coffeecapp_open_official)) }
                }
            }
        }

        Surface(
            shape = RoundedCornerShape(24.dp),
            color = scheme.surfaceContainerHigh,
            modifier = Modifier
                .fillMaxWidth()
                .testTag(CoffeecAppTestTags.HOME_TAG),
        ) {
            Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Icon(
                        Icons.Outlined.Nfc,
                        contentDescription = null,
                        tint = scheme.primary,
                        modifier = Modifier.size(26.dp),
                    )
                    Spacer(Modifier.width(12.dp))
                    Column(modifier = Modifier.weight(1f)) {
                        Text(
                            text = stringResource(R.string.coffeecapp_tag_title),
                            style = MaterialTheme.typography.titleMedium,
                            fontWeight = FontWeight.SemiBold,
                        )
                        Text(
                            text = session?.tag?.displayUid
                                ?: stringResource(R.string.coffeecapp_tag_none),
                            style = MaterialTheme.typography.bodyMedium,
                            color = if (session?.tag != null) scheme.onSurface else scheme.onSurfaceVariant,
                        )
                    }
                }
                if (session?.tag == null) {
                    Text(
                        text = stringResource(R.string.coffeecapp_tag_none_body),
                        style = MaterialTheme.typography.bodySmall,
                        color = scheme.onSurfaceVariant,
                    )
                }
                Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                    TextButton(
                        onClick = {
                            haptic.tap()
                            onLinkTag()
                        },
                    ) {
                        Text(
                            stringResource(
                                if (session?.tag == null) R.string.coffeecapp_tag_link
                                else R.string.coffeecapp_tag_change,
                            ),
                        )
                    }
                    if (session?.tag != null) {
                        TextButton(
                            onClick = {
                                haptic.tap()
                                showRemoveConfirm = true
                            },
                        ) {
                            Text(stringResource(R.string.coffeecapp_tag_remove), color = scheme.error)
                        }
                    }
                }
            }
        }

        if (state.emulation.active) {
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
                        modifier = Modifier.weight(1f).padding(start = 8.dp),
                    )
                    TextButton(onClick = { haptic.tap(); onStopEmulation() }) {
                        Text(stringResource(R.string.coffeecapp_emulate_stop))
                    }
                }
            }
        }

        CoffeeActionRow(
            icon = Icons.Outlined.Nfc,
            title = stringResource(R.string.coffeecapp_action_emulate_title),
            body = stringResource(R.string.coffeecapp_action_emulate_body),
            tag = CoffeecAppTestTags.HOME_EMULATE,
            onClick = onEmulate,
        )
        CoffeeActionRow(
            icon = Icons.Outlined.QrCodeScanner,
            title = stringResource(R.string.coffeecapp_action_dispenser_title),
            body = stringResource(R.string.coffeecapp_action_dispenser_body),
            tag = CoffeecAppTestTags.HOME_DISPENSER,
            onClick = onDispenser,
        )

        HorizontalDivider(modifier = Modifier.padding(vertical = 4.dp))
        TextButton(
            onClick = { haptic.tap(); onLogout() },
            modifier = Modifier.fillMaxWidth(),
        ) {
            Icon(Icons.AutoMirrored.Outlined.Logout, contentDescription = null, modifier = Modifier.size(18.dp))
            Text(
                text = stringResource(R.string.coffeecapp_logout),
                modifier = Modifier.padding(start = 8.dp),
                color = scheme.error,
            )
        }
    }

    if (showRemoveConfirm) {
        AlertDialog(
            onDismissRequest = { showRemoveConfirm = false },
            icon = { Icon(Icons.Outlined.ErrorOutline, contentDescription = null) },
            title = { Text(stringResource(R.string.coffeecapp_tag_remove_title)) },
            text = { Text(stringResource(R.string.coffeecapp_tag_remove_body)) },
            confirmButton = {
                TextButton(
                    onClick = {
                        showRemoveConfirm = false
                        onRemoveTag()
                    },
                ) { Text(stringResource(R.string.coffeecapp_tag_remove), color = scheme.error) }
            },
            dismissButton = {
                TextButton(onClick = { showRemoveConfirm = false }) {
                    Text(stringResource(R.string.common_cancel))
                }
            },
        )
    }
}

@Composable
private fun CoffeeActionRow(
    icon: ImageVector,
    title: String,
    body: String,
    tag: String,
    onClick: () -> Unit,
) {
    val scheme = MaterialTheme.colorScheme
    val haptic = rememberHapticManager()
    Surface(
        onClick = { haptic.tap(); onClick() },
        shape = RoundedCornerShape(24.dp),
        color = scheme.surfaceContainerLow,
        modifier = Modifier
            .fillMaxWidth()
            .testTag(tag),
    ) {
        Row(
            modifier = Modifier.padding(16.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(14.dp),
        ) {
            Surface(
                shape = CircleShape,
                color = scheme.primaryContainer,
                contentColor = scheme.onPrimaryContainer,
            ) {
                Box(modifier = Modifier.padding(10.dp), contentAlignment = Alignment.Center) {
                    Icon(icon, contentDescription = null, modifier = Modifier.size(22.dp))
                }
            }
            Column(modifier = Modifier.weight(1f)) {
                Text(
                    text = title,
                    style = MaterialTheme.typography.titleMedium,
                    fontWeight = FontWeight.SemiBold,
                )
                Text(
                    text = body,
                    style = MaterialTheme.typography.bodySmall,
                    color = scheme.onSurfaceVariant,
                )
            }
            Icon(Icons.Outlined.ChevronRight, contentDescription = null, tint = scheme.onSurfaceVariant)
        }
    }
}

@Preview(name = "Coffee cApp home", widthDp = COFFEECAPP_PREVIEW_WIDTH, heightDp = 780)
@Composable
private fun CoffeecAppHomePreview() {
    CoffeecAppPreviewHost {
        CoffeecAppHomePage(
            state = CoffeecAppPreviewData.homeState,
            onLinkTag = {},
            onEmulate = {},
            onDispenser = {},
            onStopEmulation = {},
            onRemoveTag = {},
            onDismissMessage = {},
            onLogout = {},
        )
    }
}

@Preview(name = "Coffee cApp home, low balance", widthDp = COFFEECAPP_PREVIEW_WIDTH, heightDp = 780)
@Composable
private fun CoffeecAppHomeLowBalancePreview() {
    CoffeecAppPreviewHost(dark = true) {
        CoffeecAppHomePage(
            state = CoffeecAppPreviewData.lowBalanceState,
            onLinkTag = {},
            onEmulate = {},
            onDispenser = {},
            onStopEmulation = {},
            onRemoveTag = {},
            onDismissMessage = {},
            onLogout = {},
        )
    }
}
