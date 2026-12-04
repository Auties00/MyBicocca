package it.attendance100.mybicocca.ui.screen.registry.subscreen.coffeecapp.component

import android.content.Intent
import android.provider.Settings
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.CheckCircle
import androidx.compose.material.icons.outlined.Nfc
import androidx.compose.material.icons.outlined.WarningAmber
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.LocalContentColor
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import it.attendance100.mybicocca.R
import it.attendance100.mybicocca.core.adb.AdbGrantState
import it.attendance100.mybicocca.core.nfc.NfcUidEmulator
import it.attendance100.mybicocca.core.os.rememberHapticManager
import it.attendance100.mybicocca.ui.screen.registry.subscreen.coffeecapp.CoffeecAppEmulationError
import it.attendance100.mybicocca.ui.screen.registry.subscreen.coffeecapp.CoffeecAppTestTags
import it.attendance100.mybicocca.ui.screen.registry.subscreen.coffeecapp.CoffeecAppUiState

/** The emulated tag's screen: permission, NFC state and the start/stop toggle. */
@Composable
internal fun CoffeecAppEmulatorPage(
    state: CoffeecAppUiState,
    onStart: () -> Unit,
    onStop: () -> Unit,
    onSetup: () -> Unit,
    onLinkTag: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val context = LocalContext.current
    val scheme = MaterialTheme.colorScheme
    val haptic = rememberHapticManager()
    val grantState by AdbGrantState.state.collectAsStateWithLifecycle()
    val emulator = remember(context) { NfcUidEmulator(context) }
    var nfcEnabled by remember { mutableStateOf(emulator.isNfcEnabled()) }
    var supported by remember { mutableStateOf(emulator.isSupported()) }
    var showSetup by remember { mutableStateOf(false) }

    val lifecycle = LocalLifecycleOwner.current.lifecycle
    LaunchedEffect(Unit) {
        AdbGrantState.refreshPermission(context)
        nfcEnabled = emulator.isNfcEnabled()
        supported = emulator.isSupported()
    }
    DisposableEffect(lifecycle) {
        val observer = LifecycleEventObserver { _, event ->
            if (event == Lifecycle.Event.ON_RESUME) {
                AdbGrantState.refreshPermission(context)
                nfcEnabled = emulator.isNfcEnabled()
                supported = emulator.isSupported()
            }
        }
        lifecycle.addObserver(observer)
        onDispose { lifecycle.removeObserver(observer) }
    }

    val tag = state.session?.tag
    val permissionGranted = grantState.isPermissionGranted || AdbGrantState.isPermissionGranted(context)

    Column(
        modifier = modifier
            .fillMaxWidth()
            .verticalScroll(rememberScrollState())
            .padding(start = 24.dp, end = 24.dp, bottom = 24.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        Text(
            text = stringResource(R.string.coffeecapp_emulate_body),
            style = MaterialTheme.typography.bodyMedium,
            color = scheme.onSurfaceVariant,
        )

        if (tag == null) {
            WarningCard(
                text = stringResource(R.string.coffeecapp_emulate_no_tag),
                action = stringResource(R.string.coffeecapp_tag_link),
                onAction = onLinkTag,
            )
            return@Column
        }

        Surface(
            shape = RoundedCornerShape(28.dp),
            color = if (state.emulation.active) scheme.tertiaryContainer else scheme.surfaceContainerHigh,
            contentColor = if (state.emulation.active) scheme.onTertiaryContainer else scheme.onSurface,
            modifier = Modifier.fillMaxWidth(),
        ) {
            Column(
                modifier = Modifier.padding(20.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Surface(shape = CircleShape, color = scheme.primary.copy(alpha = 0.14f)) {
                        Icon(
                            Icons.Outlined.Nfc,
                            contentDescription = null,
                            modifier = Modifier.padding(10.dp).size(26.dp),
                        )
                    }
                    Column(modifier = Modifier.padding(start = 12.dp)) {
                        Text(
                            text = tag.displayUid,
                            style = MaterialTheme.typography.titleMedium,
                            fontWeight = FontWeight.Bold,
                        )
                        Text(
                            text = stringResource(
                                if (state.emulation.active) R.string.coffeecapp_emulate_active
                                else R.string.coffeecapp_emulate_inactive,
                            ),
                            style = MaterialTheme.typography.bodySmall,
                        )
                    }
                }
                if (state.emulation.active) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Icon(Icons.Outlined.CheckCircle, contentDescription = null, modifier = Modifier.size(18.dp))
                        Text(
                            text = stringResource(R.string.coffeecapp_emulate_active),
                            style = MaterialTheme.typography.bodyMedium,
                            modifier = Modifier.padding(start = 8.dp),
                        )
                    }
                }
            }
        }

        state.emulation.error?.let { error ->
            WarningCard(
                text = stringResource(
                    when (error) {
                        CoffeecAppEmulationError.NoTag -> R.string.coffeecapp_emulate_no_tag
                        CoffeecAppEmulationError.PermissionMissing -> R.string.coffeecapp_emulate_permission
                        CoffeecAppEmulationError.NfcOff -> R.string.coffeecapp_emulate_nfc_off
                        CoffeecAppEmulationError.Unsupported -> R.string.coffeecapp_emulate_unsupported
                        CoffeecAppEmulationError.Failed -> R.string.coffeecapp_emulate_error
                    },
                ),
                action = when (error) {
                    CoffeecAppEmulationError.PermissionMissing -> stringResource(R.string.coffeecapp_emulate_setup)
                    CoffeecAppEmulationError.NfcOff -> null
                    else -> null
                },
                onAction = when (error) {
                    CoffeecAppEmulationError.PermissionMissing -> onSetup
                    else -> null
                },
            )
        }

        if (!permissionGranted) {
            WarningCard(
                text = stringResource(R.string.coffeecapp_emulate_permission),
                action = stringResource(R.string.coffeecapp_emulate_setup),
                onAction = { showSetup = true },
                actionTag = CoffeecAppTestTags.EMULATE_SETUP,
            )
        }

        if (!nfcEnabled) {
            WarningCard(
                text = stringResource(R.string.coffeecapp_emulate_nfc_off),
                action = stringResource(R.string.coffeecapp_open_settings),
                onAction = {
                    runCatching {
                        context.startActivity(Intent(Settings.ACTION_NFC_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
                    }
                },
            )
        }

        if (!supported && nfcEnabled) {
            WarningCard(text = stringResource(R.string.coffeecapp_emulate_unsupported))
        }

        if (state.emulation.active) {
            Button(
                onClick = { haptic.tap(); onStop() },
                shapes = ButtonDefaults.shapes(),
                modifier = Modifier
                    .fillMaxWidth()
                    .heightIn(min = ButtonDefaults.MediumContainerHeight)
                    .testTag(CoffeecAppTestTags.EMULATE_STOP),
                contentPadding = ButtonDefaults.MediumContentPadding,
            ) {
                Text(stringResource(R.string.coffeecapp_emulate_stop))
            }
        } else {
            Button(
                onClick = { haptic.tap(); onStart() },
                enabled = permissionGranted && nfcEnabled && supported && !state.emulation.starting,
                shapes = ButtonDefaults.shapes(),
                modifier = Modifier
                    .fillMaxWidth()
                    .heightIn(min = ButtonDefaults.MediumContainerHeight)
                    .testTag(CoffeecAppTestTags.EMULATE_START),
                contentPadding = ButtonDefaults.MediumContentPadding,
            ) {
                Text(
                    stringResource(
                        if (state.emulation.starting) R.string.common_loading
                        else R.string.coffeecapp_emulate_start,
                    ),
                )
            }
        }

        Text(
            text = stringResource(R.string.coffeecapp_setup_nfc_note),
            style = MaterialTheme.typography.bodySmall,
            color = scheme.onSurfaceVariant,
        )
    }

    if (showSetup) {
        CoffeecAppAdbSetupSheet(onDismiss = { showSetup = false })
    }
}

@Composable
private fun WarningCard(
    text: String,
    action: String? = null,
    onAction: (() -> Unit)? = null,
    actionTag: String? = null,
) {
    val scheme = MaterialTheme.colorScheme
    Surface(
        shape = RoundedCornerShape(20.dp),
        color = scheme.errorContainer,
        contentColor = scheme.onErrorContainer,
        modifier = Modifier.fillMaxWidth(),
    ) {
        Row(
            modifier = Modifier.padding(start = 14.dp, end = 6.dp, top = 8.dp, bottom = 8.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Icon(Icons.Outlined.WarningAmber, contentDescription = null, modifier = Modifier.size(20.dp))
            Text(
                text = text,
                style = MaterialTheme.typography.bodyMedium,
                modifier = Modifier.weight(1f).padding(horizontal = 10.dp),
            )
            if (action != null && onAction != null) {
                TextButton(
                    onClick = onAction,
                    colors = ButtonDefaults.textButtonColors(contentColor = LocalContentColor.current),
                    modifier = actionTag?.let { Modifier.testTag(it) } ?: Modifier,
                ) { Text(action) }
            }
        }
    }
}

@Preview(name = "Coffee cApp emulator", widthDp = COFFEECAPP_PREVIEW_WIDTH, heightDp = 640)
@Composable
private fun CoffeecAppEmulatorPreview() {
    CoffeecAppPreviewHost {
        CoffeecAppEmulatorPage(
            state = CoffeecAppPreviewData.homeState,
            onStart = {},
            onStop = {},
            onSetup = {},
            onLinkTag = {},
        )
    }
}
