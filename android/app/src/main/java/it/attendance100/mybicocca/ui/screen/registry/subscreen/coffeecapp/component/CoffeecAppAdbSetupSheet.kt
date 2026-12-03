package it.attendance100.mybicocca.ui.screen.registry.subscreen.coffeecapp.component

import android.Manifest
import android.content.Context
import android.os.Build
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.CheckCircle
import androidx.compose.material.icons.outlined.ErrorOutline
import androidx.compose.material.icons.outlined.Notifications
import androidx.compose.material.icons.outlined.Security
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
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
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import it.attendance100.mybicocca.R
import it.attendance100.mybicocca.core.adb.AdbGrantController
import it.attendance100.mybicocca.core.adb.AdbGrantPhase
import it.attendance100.mybicocca.core.adb.AdbGrantState
import it.attendance100.mybicocca.core.os.rememberHapticManager
import it.attendance100.mybicocca.data.notification.NotificationPermissions
import it.attendance100.mybicocca.ui.component.modal.ModalSheetController
import it.attendance100.mybicocca.ui.component.modal.PredictiveModalBottomSheet
import it.attendance100.mybicocca.ui.screen.registry.subscreen.coffeecapp.CoffeecAppTestTags

/**
 * The technical half of NFC emulation setup: same-device Wireless Debugging, a one-time
 * WRITE_SECURE_SETTINGS grant, and the pairing code typed into a notification while Settings
 * stays in front. Shown only after the user opts in, never on the onboarding surface itself.
 */
@Composable
internal fun CoffeecAppAdbSetupSheet(
    onDismiss: () -> Unit,
) {
    val context = LocalContext.current
    val controller = remember { ModalSheetController() }
    PredictiveModalBottomSheet(
        onDismiss = {
            AdbGrantController.stop(context)
            onDismiss()
        },
        controller = controller,
    ) {
        CoffeecAppAdbSetupContent(onDismiss = onDismiss)
    }
}

@Composable
internal fun CoffeecAppAdbSetupContent(
    onDismiss: () -> Unit,
) {
    val context = LocalContext.current
    val scheme = MaterialTheme.colorScheme
    val haptic = rememberHapticManager()
    val grantState by AdbGrantState.state.collectAsStateWithLifecycle()
    val lifecycle = LocalLifecycleOwner.current.lifecycle
    val notificationPermissions = remember(context) { NotificationPermissions(context) }
    var notificationsGranted by remember { mutableStateOf(notificationPermissions.hasPostPermission()) }
    var showManualCode by remember { mutableStateOf(false) }
    var manualError by remember { mutableStateOf(false) }
    var pendingStart by remember { mutableStateOf(false) }

    LaunchedEffect(Unit) { AdbGrantState.refreshPermission(context) }
    DisposableEffect(lifecycle) {
        val observer = LifecycleEventObserver { _, event ->
            if (event == Lifecycle.Event.ON_RESUME) {
                AdbGrantState.refreshPermission(context)
                notificationsGranted = notificationPermissions.hasPostPermission()
            }
        }
        lifecycle.addObserver(observer)
        onDispose { lifecycle.removeObserver(observer) }
    }

    val notificationLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.RequestPermission(),
    ) { granted ->
        notificationsGranted = granted
        if (pendingStart) {
            pendingStart = false
            AdbGrantController.start(context)
            AdbGrantController.openDeveloperOptions(context)
        }
    }

    fun startPairing() {
        notificationsGranted = notificationPermissions.hasPostPermission()
        if (!notificationsGranted && Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            pendingStart = true
            notificationLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
        } else {
            AdbGrantController.start(context)
            AdbGrantController.openDeveloperOptions(context)
        }
    }

    val granted = grantState.isPermissionGranted || AdbGrantState.isPermissionGranted(context)
    val phase = if (granted) AdbGrantPhase.GRANTED else grantState.phase

    Column(
        modifier = Modifier
            .fillMaxWidth()
            .verticalScroll(rememberScrollState())
            .navigationBarsPadding()
            .imePadding()
            .padding(start = 24.dp, end = 24.dp, bottom = 24.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        Text(
            text = stringResource(R.string.coffeecapp_setup_title),
            style = MaterialTheme.typography.titleLargeEmphasized,
            fontWeight = FontWeight.Bold,
        )
        Text(
            text = stringResource(R.string.coffeecapp_setup_intro),
            style = MaterialTheme.typography.bodyMedium,
            color = scheme.onSurfaceVariant,
        )

        Surface(
            shape = RoundedCornerShape(20.dp),
            color = scheme.tertiaryContainer,
            contentColor = scheme.onTertiaryContainer,
            modifier = Modifier.fillMaxWidth(),
        ) {
            Row(
                modifier = Modifier.padding(14.dp),
                horizontalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                Icon(Icons.Outlined.Security, contentDescription = null, modifier = Modifier.size(20.dp))
                Text(
                    text = stringResource(R.string.coffeecapp_setup_warning),
                    style = MaterialTheme.typography.bodySmall,
                )
            }
        }

        if (granted) {
            Surface(
                shape = RoundedCornerShape(20.dp),
                color = scheme.secondaryContainer,
                contentColor = scheme.onSecondaryContainer,
                modifier = Modifier.fillMaxWidth(),
            ) {
                Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Icon(Icons.Outlined.CheckCircle, contentDescription = null, modifier = Modifier.size(22.dp))
                        Text(
                            text = stringResource(R.string.coffeecapp_setup_granted),
                            style = MaterialTheme.typography.titleMedium,
                            fontWeight = FontWeight.SemiBold,
                            modifier = Modifier.padding(start = 8.dp),
                        )
                    }
                    Text(
                        text = stringResource(R.string.coffeecapp_setup_granted_body),
                        style = MaterialTheme.typography.bodySmall,
                    )
                }
            }
            Button(
                onClick = {
                    haptic.tap()
                    onDismiss()
                },
                shapes = ButtonDefaults.shapes(),
                modifier = Modifier
                    .fillMaxWidth()
                    .heightIn(min = ButtonDefaults.MediumContainerHeight),
            ) { Text(stringResource(R.string.coffeecapp_setup_done)) }
            return@Column
        }

        if (!notificationsGranted && Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            Surface(
                shape = RoundedCornerShape(18.dp),
                color = scheme.errorContainer,
                contentColor = scheme.onErrorContainer,
                modifier = Modifier.fillMaxWidth(),
            ) {
                Row(
                    modifier = Modifier.padding(start = 14.dp, end = 6.dp, top = 6.dp, bottom = 6.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Icon(Icons.Outlined.Notifications, contentDescription = null, modifier = Modifier.size(20.dp))
                    Text(
                        text = stringResource(R.string.coffeecapp_setup_notifications),
                        style = MaterialTheme.typography.bodySmall,
                        modifier = Modifier.weight(1f).padding(horizontal = 10.dp),
                    )
                    TextButton(onClick = {
                        pendingStart = false
                        notificationLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
                    }) { Text(stringResource(R.string.coffeecapp_setup_enable_notifications)) }
                }
            }
        }

        SetupStep(1, stringResource(R.string.coffeecapp_setup_step_1))
        SetupStep(2, stringResource(R.string.coffeecapp_setup_step_2))
        SetupStep(3, stringResource(R.string.coffeecapp_setup_step_3))

        when (phase) {
            AdbGrantPhase.IDLE -> {
                Button(
                    onClick = { haptic.tap(); startPairing() },
                    shapes = ButtonDefaults.shapes(),
                    modifier = Modifier
                        .fillMaxWidth()
                        .heightIn(min = ButtonDefaults.MediumContainerHeight)
                        .testTag(CoffeecAppTestTags.ADB_START),
                ) { Text(stringResource(R.string.coffeecapp_setup_start)) }
            }

            AdbGrantPhase.SEARCHING, AdbGrantPhase.PORT_FOUND -> {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(10.dp),
                ) {
                    CircularProgressIndicator(modifier = Modifier.size(20.dp), strokeWidth = 2.dp)
                    Text(
                        text = if (phase == AdbGrantPhase.SEARCHING) {
                            stringResource(R.string.coffeecapp_setup_waiting_port)
                        } else {
                            stringResource(R.string.coffeecapp_setup_port_found, grantState.discoveredPort ?: 0)
                        },
                        style = MaterialTheme.typography.bodyMedium,
                    )
                }
                TextButton(onClick = {
                    haptic.tap()
                    AdbGrantController.openDeveloperOptions(context)
                }) { Text(stringResource(R.string.coffeecapp_setup_open_dev)) }
                if (phase == AdbGrantPhase.PORT_FOUND) {
                    TextButton(onClick = { showManualCode = true }) {
                        Text(stringResource(R.string.coffeecapp_setup_enter_code))
                    }
                }
                TextButton(onClick = {
                    haptic.tap()
                    AdbGrantController.stop(context)
                }) { Text(stringResource(R.string.coffeecapp_setup_stop)) }
            }

            AdbGrantPhase.PAIRING -> {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(10.dp),
                ) {
                    CircularProgressIndicator(modifier = Modifier.size(20.dp), strokeWidth = 2.dp)
                    Text(
                        text = stringResource(R.string.coffeecapp_setup_pairing),
                        style = MaterialTheme.typography.bodyMedium,
                    )
                }
            }

            AdbGrantPhase.ERROR -> {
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
                        Icon(Icons.Outlined.ErrorOutline, contentDescription = null, modifier = Modifier.size(20.dp))
                        Text(
                            text = grantState.message.ifBlank { stringResource(R.string.coffeecapp_setup_failed) },
                            style = MaterialTheme.typography.bodySmall,
                        )
                    }
                }
                Button(
                    onClick = { haptic.tap(); startPairing() },
                    shapes = ButtonDefaults.shapes(),
                    modifier = Modifier
                        .fillMaxWidth()
                        .heightIn(min = ButtonDefaults.MediumContainerHeight),
                ) { Text(stringResource(R.string.coffeecapp_setup_retry)) }
                if (grantState.discoveredPort != null) {
                    TextButton(onClick = { showManualCode = true }) {
                        Text(stringResource(R.string.coffeecapp_setup_enter_code))
                    }
                }
            }

            AdbGrantPhase.GRANTED -> Unit
        }

        Text(
            text = stringResource(R.string.coffeecapp_setup_nfc_note),
            style = MaterialTheme.typography.bodySmall,
            color = scheme.onSurfaceVariant,
        )
        TextButton(
            onClick = {
                haptic.tap()
                AdbGrantController.stop(context)
                onDismiss()
            },
        ) { Text(stringResource(R.string.coffeecapp_setup_close)) }
    }

    if (showManualCode) {
        PairingCodeDialog(
            error = manualError,
            onDismiss = { showManualCode = false },
            onSubmit = { code ->
                manualError = !AdbGrantController.submitPairingCode(context, code)
                if (!manualError) showManualCode = false
            },
        )
    }
}

@Composable
private fun SetupStep(number: Int, text: String) {
    val scheme = MaterialTheme.colorScheme
    Row(verticalAlignment = Alignment.CenterVertically) {
        Surface(
            shape = RoundedCornerShape(10.dp),
            color = scheme.primaryContainer,
            contentColor = scheme.onPrimaryContainer,
        ) {
            Text(
                text = number.toString(),
                style = MaterialTheme.typography.labelLarge,
                fontWeight = FontWeight.Bold,
                modifier = Modifier.padding(horizontal = 9.dp, vertical = 4.dp),
            )
        }
        Text(
            text = text,
            style = MaterialTheme.typography.bodyMedium,
            modifier = Modifier.padding(start = 12.dp),
        )
    }
}

@Composable
private fun PairingCodeDialog(
    error: Boolean,
    onDismiss: () -> Unit,
    onSubmit: (String) -> Unit,
) {
    var code by remember { mutableStateOf("") }
    val focusRequester = remember { FocusRequester() }
    LaunchedEffect(Unit) { focusRequester.requestFocus() }
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(stringResource(R.string.coffeecapp_setup_code_label)) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Text(stringResource(R.string.coffeecapp_setup_step_3))
                OutlinedTextField(
                    value = code,
                    onValueChange = { code = it.filter(Char::isDigit).take(6) },
                    singleLine = true,
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number, imeAction = ImeAction.Done),
                    keyboardActions = KeyboardActions(onDone = { if (code.length == 6) onSubmit(code) }),
                    label = { Text(stringResource(R.string.coffeecapp_setup_code_label)) },
                    modifier = Modifier
                        .fillMaxWidth()
                        .focusRequester(focusRequester),
                )
                if (error) {
                    Text(
                        text = stringResource(R.string.coffeecapp_adb_invalid_code),
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.error,
                    )
                }
            }
        },
        confirmButton = {
            TextButton(enabled = code.length == 6, onClick = { onSubmit(code) }) {
                Text(stringResource(R.string.coffeecapp_setup_submit_code))
            }
        },
        dismissButton = {
            TextButton(onClick = onDismiss) { Text(stringResource(R.string.common_cancel)) }
        },
    )
}
