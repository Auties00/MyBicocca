package it.attendance100.mybicocca.ui.screen.registry.subscreen.coffeecapp.component

import android.os.Build
import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.ArrowBack
import androidx.compose.material.icons.automirrored.outlined.ArrowForward
import androidx.compose.material.icons.outlined.ChevronRight
import androidx.compose.material.icons.outlined.Shield
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import it.attendance100.mybicocca.R
import it.attendance100.mybicocca.core.adb.AdbGrantController
import it.attendance100.mybicocca.core.adb.AdbGrantPhase
import it.attendance100.mybicocca.core.adb.AdbGrantState
import it.attendance100.mybicocca.core.os.rememberHapticManager
import it.attendance100.mybicocca.ui.component.modal.ModalSheetController
import it.attendance100.mybicocca.ui.component.modal.PredictiveModalBottomSheet

internal enum class CoffeecAppSetupMode { Wireless, Manual }

/**
 * The one-time NFC-emulation authorisation. A small sheet first offers the two ways to grant it;
 * picking one opens that flow fullscreen. The system permission, the tag and the emulation UI stay
 * separate: this flow only exists to make the grant as short as possible.
 */
@Composable
internal fun CoffeecAppAdbSetupSheet(
    onDismiss: () -> Unit,
) {
    val context = LocalContext.current
    var mode by rememberSaveable { mutableStateOf<CoffeecAppSetupMode?>(null) }
    var showChooser by rememberSaveable { mutableStateOf(true) }

    fun stopPairing() {
        val phase = AdbGrantState.state.value.phase
        if (phase == AdbGrantPhase.SEARCHING ||
            phase == AdbGrantPhase.PORT_FOUND ||
            phase == AdbGrantPhase.PAIRING
        ) {
            AdbGrantController.stop(context)
        }
    }

    DisposableEffect(Unit) {
        onDispose { stopPairing() }
    }

    if (showChooser) {
        CoffeecAppSetupChooserSheet(
            onDismiss = {
                showChooser = false
                onDismiss()
            },
            onWireless = { mode = CoffeecAppSetupMode.Wireless },
            onManual = { mode = CoffeecAppSetupMode.Manual },
        )
    }

    when (mode) {
        CoffeecAppSetupMode.Wireless -> CoffeecAppWirelessSetupPage(
            onBack = {
                stopPairing()
                mode = null
            },
            onDone = {
                showChooser = false
                mode = null
                onDismiss()
            },
        )

        CoffeecAppSetupMode.Manual -> CoffeecAppManualSetupPage(
            onBack = { mode = null },
            onWireless = { mode = CoffeecAppSetupMode.Wireless },
            onDone = {
                showChooser = false
                mode = null
                onDismiss()
            },
        )

        null -> Unit
    }
}

@Composable
internal fun CoffeecAppFullscreenSetupDialog(
    onDismiss: () -> Unit,
    content: @Composable () -> Unit,
) {
    Dialog(
        onDismissRequest = onDismiss,
        properties = DialogProperties(
            usePlatformDefaultWidth = false,
            decorFitsSystemWindows = false,
        ),
    ) {
        Surface(
            modifier = Modifier.fillMaxSize(),
            color = MaterialTheme.colorScheme.background,
            content = content,
        )
    }
}

@Composable
internal fun CoffeecAppSetupTopBar(
    title: String,
    onBack: () -> Unit,
) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .statusBarsPadding()
            .padding(horizontal = 6.dp, vertical = 4.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        IconButton(onClick = onBack) {
            Icon(
                Icons.AutoMirrored.Outlined.ArrowBack,
                contentDescription = stringResource(R.string.common_back),
            )
        }
        Text(
            text = title,
            style = MaterialTheme.typography.titleLargeEmphasized,
            fontWeight = FontWeight.Bold,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
            modifier = Modifier.weight(1f),
        )
    }
}

@Composable
private fun CoffeecAppSetupChooserSheet(
    onDismiss: () -> Unit,
    onWireless: () -> Unit,
    onManual: () -> Unit,
) {
    val controller = remember { ModalSheetController() }
    val haptic = rememberHapticManager()
    PredictiveModalBottomSheet(
        onDismiss = onDismiss,
        controller = controller,
    ) {
        CoffeecAppSetupChooserContent(
            onWireless = {
                haptic.tap()
                onWireless()
            },
            onManual = {
                haptic.tap()
                onManual()
            },
            onDismiss = onDismiss,
        )
    }
}

@Composable
internal fun CoffeecAppSetupChooserContent(
    onWireless: () -> Unit,
    onManual: () -> Unit,
    onDismiss: () -> Unit,
) {
    val scheme = MaterialTheme.colorScheme
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .verticalScroll(rememberScrollState())
            .navigationBarsPadding()
            .padding(start = 20.dp, end = 20.dp, bottom = 20.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Text(
            text = stringResource(R.string.coffeecapp_setup_title),
            style = MaterialTheme.typography.titleLargeEmphasized,
            fontWeight = FontWeight.Bold,
        )
        Text(
            text = stringResource(R.string.coffeecapp_setup_choose_body),
            style = MaterialTheme.typography.bodyMedium,
            color = scheme.onSurfaceVariant,
        )
        Spacer(Modifier.height(2.dp))

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            WirelessSetupCard(onClick = onWireless)
        } else {
            Surface(
                shape = RoundedCornerShape(20.dp),
                color = scheme.errorContainer,
                contentColor = scheme.onErrorContainer,
                modifier = Modifier.fillMaxWidth(),
            ) {
                Row(
                    modifier = Modifier.padding(14.dp),
                    horizontalArrangement = Arrangement.spacedBy(10.dp),
                ) {
                    Icon(
                        Icons.Outlined.Shield,
                        contentDescription = null,
                        modifier = Modifier.size(20.dp),
                    )
                    Text(
                        text = stringResource(R.string.coffeecapp_setup_wireless_requires_android11),
                        style = MaterialTheme.typography.bodySmall,
                    )
                }
            }
        }
        ManualSetupCard(onClick = onManual)

        Row(
            modifier = Modifier.padding(top = 2.dp),
            verticalAlignment = Alignment.Top,
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            Icon(
                Icons.Outlined.Shield,
                contentDescription = null,
                tint = scheme.onSurfaceVariant,
                modifier = Modifier.size(16.dp),
            )
            Text(
                text = stringResource(R.string.coffeecapp_setup_warning),
                style = MaterialTheme.typography.bodySmall,
                color = scheme.onSurfaceVariant,
            )
        }
        TextButton(onClick = onDismiss) {
            Text(stringResource(R.string.coffeecapp_setup_not_now))
        }
    }
}

@Composable
private fun WirelessSetupCard(onClick: () -> Unit) {
    val scheme = MaterialTheme.colorScheme
    Surface(
        onClick = onClick,
        shape = RoundedCornerShape(30.dp),
        color = scheme.primaryContainer,
        contentColor = scheme.onPrimaryContainer,
        modifier = Modifier.fillMaxWidth(),
    ) {
        Row(
            modifier = Modifier.padding(18.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Column(
                modifier = Modifier.weight(1f),
                verticalArrangement = Arrangement.spacedBy(7.dp),
            ) {
                Surface(
                    shape = CircleShape,
                    color = scheme.primary,
                    contentColor = scheme.onPrimary,
                ) {
                    Text(
                        text = stringResource(R.string.coffeecapp_setup_recommended),
                        style = MaterialTheme.typography.labelMedium,
                        modifier = Modifier.padding(horizontal = 10.dp, vertical = 3.dp),
                    )
                }
                Text(
                    text = stringResource(R.string.coffeecapp_setup_wireless_card_title),
                    style = MaterialTheme.typography.titleLargeEmphasized,
                    fontWeight = FontWeight.Bold,
                )
                Text(
                    text = stringResource(R.string.coffeecapp_setup_wireless_card_body),
                    style = MaterialTheme.typography.bodyMedium,
                    color = scheme.onPrimaryContainer.copy(alpha = 0.78f),
                )
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(
                        text = stringResource(R.string.coffeecapp_setup_wireless_card_action),
                        style = MaterialTheme.typography.labelLarge,
                        fontWeight = FontWeight.SemiBold,
                    )
                    Icon(
                        Icons.AutoMirrored.Outlined.ArrowForward,
                        contentDescription = null,
                        modifier = Modifier.padding(start = 6.dp).size(18.dp),
                    )
                }
            }
            Image(
                painter = painterResource(R.drawable.coffeecapp_setup_wireless),
                contentDescription = null,
                modifier = Modifier.size(104.dp),
            )
        }
    }
}

@Composable
private fun ManualSetupCard(onClick: () -> Unit) {
    val scheme = MaterialTheme.colorScheme
    Surface(
        onClick = onClick,
        shape = RoundedCornerShape(24.dp),
        color = scheme.surfaceContainerHigh,
        contentColor = scheme.onSurface,
        modifier = Modifier.fillMaxWidth(),
    ) {
        Row(
            modifier = Modifier.padding(14.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Image(
                painter = painterResource(R.drawable.coffeecapp_setup_computer),
                contentDescription = null,
                modifier = Modifier.size(58.dp),
            )
            Column(modifier = Modifier.weight(1f)) {
                Text(
                    text = stringResource(R.string.coffeecapp_setup_manual_card_title),
                    style = MaterialTheme.typography.titleMedium,
                    fontWeight = FontWeight.SemiBold,
                )
                Text(
                    text = stringResource(R.string.coffeecapp_setup_manual_card_body),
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

@Preview(name = "Coffee cApp setup chooser", widthDp = COFFEECAPP_PREVIEW_WIDTH, heightDp = 640)
@Composable
private fun CoffeecAppSetupChooserPreview() {
    CoffeecAppPreviewHost {
        CoffeecAppSetupChooserContent(
            onWireless = {},
            onManual = {},
            onDismiss = {},
        )
    }
}

@Preview(name = "Coffee cApp setup chooser, dark", widthDp = COFFEECAPP_PREVIEW_WIDTH, heightDp = 640)
@Composable
private fun CoffeecAppSetupChooserDarkPreview() {
    CoffeecAppPreviewHost(dark = true) {
        CoffeecAppSetupChooserContent(
            onWireless = {},
            onManual = {},
            onDismiss = {},
        )
    }
}
