package it.attendance100.mybicocca.ui.screen.registry.subscreen.coffeecapp.component

import android.content.Context
import android.content.Intent
import android.provider.Settings
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Bluetooth
import androidx.compose.material.icons.outlined.CheckCircle
import androidx.compose.material.icons.outlined.Coffee
import androidx.compose.material.icons.outlined.ErrorOutline
import androidx.compose.material.icons.outlined.QrCodeScanner
import androidx.compose.material.icons.outlined.WarningAmber
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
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
import androidx.core.net.toUri
import it.attendance100.mybicocca.R
import it.attendance100.mybicocca.core.os.rememberHapticManager
import it.attendance100.mybicocca.domain.model.coffeecapp.CoffeecAppTransactionStatus
import it.attendance100.mybicocca.domain.model.coffeecapp.OfflineDispensePhase
import it.attendance100.mybicocca.domain.model.coffeecapp.OfflineDispenserQr
import it.attendance100.mybicocca.domain.model.coffeecapp.formatMilliEuros
import it.attendance100.mybicocca.ui.screen.registry.subscreen.attendance.subscreen.rilevaPresenza.component.QrScannerScreen
import it.attendance100.mybicocca.ui.screen.registry.subscreen.coffeecapp.CoffeecAppDispenserError
import it.attendance100.mybicocca.ui.screen.registry.subscreen.coffeecapp.CoffeecAppDispenserState
import it.attendance100.mybicocca.ui.screen.registry.subscreen.coffeecapp.CoffeecAppPage
import it.attendance100.mybicocca.ui.screen.registry.subscreen.coffeecapp.CoffeecAppTestTags
import it.attendance100.mybicocca.ui.screen.registry.subscreen.coffeecapp.CoffeecAppUiState

/** Connect to an online machine by sticker, or run the offline BLE handshake from its JSON QR. */
@Composable
internal fun CoffeecAppDispenserPage(
    state: CoffeecAppUiState,
    onCode: (String) -> Unit,
    onClose: () -> Unit,
    onRetry: () -> Unit,
    requiredBluetoothPermissions: () -> List<String>,
    hasBluetoothPermissions: () -> Boolean,
    isBluetoothEnabled: () -> Boolean,
    onBluetoothPermissionMissing: () -> Unit,
    onBluetoothDisabled: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val context = LocalContext.current
    val scheme = MaterialTheme.colorScheme
    val haptic = rememberHapticManager()
    var showQr by remember { mutableStateOf(false) }
    var pendingOfflineCode by remember { mutableStateOf<String?>(null) }

    val permissionLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.RequestMultiplePermissions(),
    ) { result ->
        val pending = pendingOfflineCode
        pendingOfflineCode = null
        if (result.values.all { it }) {
            if (pending != null) {
                if (isBluetoothEnabled()) onCode(pending) else onBluetoothDisabled()
            }
        } else {
            onBluetoothPermissionMissing()
        }
    }

    fun handleScan(raw: String) {
        val trimmed = raw.trim()
        val offline = OfflineDispenserQr.parse(trimmed) != null
        if (offline && !hasBluetoothPermissions()) {
            pendingOfflineCode = trimmed
            permissionLauncher.launch(requiredBluetoothPermissions().toTypedArray())
            return
        }
        if (offline && !isBluetoothEnabled()) {
            onBluetoothDisabled()
            return
        }
        onCode(trimmed)
    }

    Column(
        modifier = modifier
            .fillMaxWidth()
            .verticalScroll(rememberScrollState())
            .padding(start = 20.dp, end = 20.dp, bottom = 24.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        if (state.lowBalance) {
            DispenserWarning(stringResource(R.string.coffeecapp_dispenser_low_balance))
        }

        when (val dispenser = state.dispenser) {
            CoffeecAppDispenserState.Idle -> {
                Text(
                    text = stringResource(R.string.coffeecapp_dispenser_body),
                    style = MaterialTheme.typography.bodyMedium,
                    color = scheme.onSurfaceVariant,
                )
                ScanButton(onScan = { showQr = true })
            }

            CoffeecAppDispenserState.Opening -> {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(12.dp),
                ) {
                    CircularProgressIndicator(modifier = Modifier.size(22.dp), strokeWidth = 2.dp)
                    Text(
                        text = stringResource(R.string.coffeecapp_dispenser_initializing),
                        style = MaterialTheme.typography.bodyMedium,
                    )
                }
            }

            is CoffeecAppDispenserState.Online -> {
                if (dispenser.status == CoffeecAppTransactionStatus.OPEN) {
                    ConnectedCard()
                    Text(
                        text = stringResource(R.string.coffeecapp_dispenser_connected),
                        style = MaterialTheme.typography.bodyMedium,
                    )
                    Button(
                        onClick = { haptic.tap(); onClose() },
                        shapes = ButtonDefaults.shapes(),
                        modifier = Modifier
                            .fillMaxWidth()
                            .heightIn(min = ButtonDefaults.MediumContainerHeight)
                            .testTag(CoffeecAppTestTags.DISPENSER_CLOSE),
                    ) { Text(stringResource(R.string.coffeecapp_dispenser_close)) }
                } else {
                    Text(
                        text = stringResource(R.string.coffeecapp_dispenser_status_closed),
                        style = MaterialTheme.typography.bodyMedium,
                    )
                    Text(
                        text = dispenser.status.name,
                        style = MaterialTheme.typography.labelLarge,
                        color = scheme.onSurfaceVariant,
                    )
                    ScanButton(onScan = { showQr = true }, onRetry = onClose)
                }
            }

            is CoffeecAppDispenserState.Offline -> {
                OfflineProgress(dispenser)
                if (dispenser.done) {
                    ConnectedCard()
                    Text(
                        text = stringResource(R.string.coffeecapp_dispenser_offline_done),
                        style = MaterialTheme.typography.bodyMedium,
                    )
                }
            }

            is CoffeecAppDispenserState.Error -> {
                DispenserError(
                    error = dispenser,
                    onScan = { showQr = true },
                    onRetry = onRetry,
                    onGrantBluetooth = {
                        permissionLauncher.launch(requiredBluetoothPermissions().toTypedArray())
                    },
                )
            }
        }

        if (state.dispenser is CoffeecAppDispenserState.Idle ||
            state.dispenser is CoffeecAppDispenserState.Error
        ) {
            Text(
                text = stringResource(R.string.coffeecapp_dispenser_body),
                style = MaterialTheme.typography.bodySmall,
                color = scheme.onSurfaceVariant,
            )
        }
    }

    if (showQr) {
        QrScannerScreen(
            onResult = { raw ->
                showQr = false
                handleScan(raw)
            },
            onClose = { showQr = false },
            hint = stringResource(R.string.coffeecapp_dispenser_scan_hint),
            manualDescription = stringResource(R.string.coffeecapp_dispenser_body),
            manualLabel = stringResource(R.string.coffeecapp_dispenser_title),
        )
    }
}

@Composable
private fun ScanButton(onScan: () -> Unit, onRetry: (() -> Unit)? = null) {
    val haptic = rememberHapticManager()
    Button(
        onClick = { haptic.tap(); onRetry?.invoke(); onScan() },
        shapes = ButtonDefaults.shapes(),
        modifier = Modifier
            .fillMaxWidth()
            .heightIn(min = ButtonDefaults.MediumContainerHeight)
            .testTag(CoffeecAppTestTags.DISPENSER_SCAN),
        contentPadding = ButtonDefaults.MediumContentPadding,
    ) {
        Icon(Icons.Outlined.QrCodeScanner, contentDescription = null, modifier = Modifier.size(20.dp))
        Text(
            text = stringResource(R.string.coffeecapp_dispenser_scan),
            modifier = Modifier.padding(start = 8.dp),
        )
    }
}

@Composable
private fun ConnectedCard() {
    val scheme = MaterialTheme.colorScheme
    Surface(
        shape = RoundedCornerShape(24.dp),
        color = scheme.tertiaryContainer,
        contentColor = scheme.onTertiaryContainer,
        modifier = Modifier.fillMaxWidth(),
    ) {
        Row(
            modifier = Modifier.padding(16.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Surface(shape = CircleShape, color = scheme.tertiary.copy(alpha = 0.16f)) {
                Icon(
                    Icons.Outlined.CheckCircle,
                    contentDescription = null,
                    modifier = Modifier.padding(10.dp).size(24.dp),
                )
            }
            Text(
                text = stringResource(R.string.coffeecapp_dispenser_connected),
                style = MaterialTheme.typography.bodyMedium,
                fontWeight = FontWeight.SemiBold,
            )
        }
    }
}

@Composable
private fun OfflineProgress(dispenser: CoffeecAppDispenserState.Offline) {
    val scheme = MaterialTheme.colorScheme
    val steps = listOf(
        OfflineDispensePhase.SCANNING to R.string.coffeecapp_dispenser_offline_scanning,
        OfflineDispensePhase.CONNECTING to R.string.coffeecapp_dispenser_offline_connecting,
        OfflineDispensePhase.NEGOTIATING to R.string.coffeecapp_dispenser_offline_connecting,
        OfflineDispensePhase.RECORDING_TRANSACTION to R.string.coffeecapp_dispenser_offline_recording,
        OfflineDispensePhase.AUTHORIZING to R.string.coffeecapp_dispenser_offline_authorizing,
        OfflineDispensePhase.DONE to R.string.coffeecapp_dispenser_offline_done,
    )
    Surface(
        shape = RoundedCornerShape(24.dp),
        color = scheme.surfaceContainerHigh,
        modifier = Modifier.fillMaxWidth(),
    ) {
        Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Text(
                text = stringResource(R.string.coffeecapp_dispenser_offline),
                style = MaterialTheme.typography.titleSmall,
                fontWeight = FontWeight.SemiBold,
            )
            Text(
                text = dispenser.qr.machineName.ifBlank { dispenser.qr.machineId },
                style = MaterialTheme.typography.bodyMedium,
            )
            Text(
                text = "€ ${formatMilliEuros(dispenser.qr.amountMilliEuros)}",
                style = MaterialTheme.typography.titleMedium,
                fontWeight = FontWeight.Bold,
            )
            steps.forEach { (phase, label) ->
                val reached = dispenser.phase.ordinal >= phase.ordinal || (phase == OfflineDispensePhase.NEGOTIATING && dispenser.phase.ordinal >= OfflineDispensePhase.CONNECTING.ordinal)
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Box(
                        modifier = Modifier.size(18.dp),
                        contentAlignment = Alignment.Center,
                    ) {
                        if (dispenser.phase == phase && !dispenser.done) {
                            CircularProgressIndicator(modifier = Modifier.size(16.dp), strokeWidth = 2.dp)
                        } else {
                            Icon(
                                Icons.Outlined.CheckCircle,
                                contentDescription = null,
                                tint = if (reached) scheme.primary else scheme.onSurfaceVariant.copy(alpha = 0.4f),
                                modifier = Modifier.size(16.dp),
                            )
                        }
                    }
                    Text(
                        text = stringResource(label),
                        style = MaterialTheme.typography.bodySmall,
                        color = if (reached) scheme.onSurface else scheme.onSurfaceVariant,
                        modifier = Modifier.padding(start = 10.dp),
                    )
                }
            }
        }
    }
}

@Composable
private fun DispenserError(
    error: CoffeecAppDispenserState.Error,
    onScan: () -> Unit,
    onRetry: () -> Unit,
    onGrantBluetooth: () -> Unit,
) {
    val context = LocalContext.current
    val scheme = MaterialTheme.colorScheme
    val title = stringResource(
        when (error.kind) {
            CoffeecAppDispenserError.InvalidQr -> R.string.coffeecapp_dispenser_invalid_qr
            CoffeecAppDispenserError.BillQr -> R.string.coffeecapp_dispenser_bill_qr
            CoffeecAppDispenserError.LowBalance -> R.string.coffeecapp_dispenser_low_balance
            CoffeecAppDispenserError.MachineRejected,
            CoffeecAppDispenserError.OfflineFailed,
            CoffeecAppDispenserError.Generic,
            -> R.string.coffeecapp_dispenser_open_failed

            CoffeecAppDispenserError.BluetoothPermission -> R.string.coffeecapp_dispenser_bluetooth_permission
            CoffeecAppDispenserError.BluetoothOff -> R.string.coffeecapp_dispenser_bluetooth_off
        },
    )
    Surface(
        shape = RoundedCornerShape(20.dp),
        color = scheme.errorContainer,
        contentColor = scheme.onErrorContainer,
        modifier = Modifier.fillMaxWidth(),
    ) {
        Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                Icon(
                    if (error.kind == CoffeecAppDispenserError.LowBalance) Icons.Outlined.WarningAmber
                    else Icons.Outlined.ErrorOutline,
                    contentDescription = null,
                    modifier = Modifier.size(20.dp),
                )
                Text(text = title, style = MaterialTheme.typography.bodyMedium)
            }
            error.detail?.takeIf { it != title }?.let {
                Text(text = it, style = MaterialTheme.typography.bodySmall)
            }
            when (error.kind) {
                CoffeecAppDispenserError.LowBalance -> TextButton(onClick = { openOfficialCoffeeApp(context) }) {
                    Text(stringResource(R.string.coffeecapp_open_official))
                }

                CoffeecAppDispenserError.BluetoothPermission -> TextButton(onClick = onGrantBluetooth) {
                    Text(stringResource(R.string.coffeecapp_grant_permission))
                }

                CoffeecAppDispenserError.BluetoothOff -> TextButton(onClick = {
                    runCatching {
                        context.startActivity(Intent(Settings.ACTION_BLUETOOTH_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
                    }
                }) { Text(stringResource(R.string.coffeecapp_open_settings)) }

                CoffeecAppDispenserError.BillQr,
                CoffeecAppDispenserError.InvalidQr,
                CoffeecAppDispenserError.MachineRejected,
                CoffeecAppDispenserError.OfflineFailed,
                CoffeecAppDispenserError.Generic,
                -> TextButton(onClick = { onRetry(); onScan() }) {
                    Text(stringResource(R.string.coffeecapp_dispenser_scan))
                }
            }
        }
    }
}

@Composable
private fun DispenserWarning(text: String) {
    val scheme = MaterialTheme.colorScheme
    Surface(
        shape = RoundedCornerShape(18.dp),
        color = scheme.errorContainer,
        contentColor = scheme.onErrorContainer,
        modifier = Modifier.fillMaxWidth(),
    ) {
        Row(
            modifier = Modifier.padding(14.dp),
            horizontalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            Icon(Icons.Outlined.WarningAmber, contentDescription = null, modifier = Modifier.size(20.dp))
            Text(text = text, style = MaterialTheme.typography.bodyMedium)
        }
    }
}

private fun openOfficialCoffeeApp(context: Context) {
    val launch = context.packageManager.getLaunchIntentForPackage(OFFICIAL_PACKAGE)
    if (launch != null) {
        context.startActivity(launch)
    } else {
        runCatching {
            context.startActivity(
                Intent(Intent.ACTION_VIEW, "market://details?id=$OFFICIAL_PACKAGE".toUri())
                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
            )
        }.onFailure {
            runCatching {
                context.startActivity(
                    Intent(Intent.ACTION_VIEW, "https://play.google.com/store/apps/details?id=$OFFICIAL_PACKAGE".toUri())
                        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
                )
            }
        }
    }
}

private const val OFFICIAL_PACKAGE = "com.yourvoice.ccApp"

@Preview(name = "Coffee cApp dispenser", widthDp = COFFEECAPP_PREVIEW_WIDTH, heightDp = 640)
@Composable
private fun CoffeecAppDispenserPreview() {
    CoffeecAppPreviewHost {
        CoffeecAppDispenserPage(
            state = CoffeecAppPreviewData.homeState.copy(
                pages = listOf(CoffeecAppPage.Home, CoffeecAppPage.Dispenser),
            ),
            onCode = {},
            onClose = {},
            onRetry = {},
            requiredBluetoothPermissions = { emptyList() },
            hasBluetoothPermissions = { true },
            isBluetoothEnabled = { true },
            onBluetoothPermissionMissing = {},
            onBluetoothDisabled = {},
        )
    }
}
