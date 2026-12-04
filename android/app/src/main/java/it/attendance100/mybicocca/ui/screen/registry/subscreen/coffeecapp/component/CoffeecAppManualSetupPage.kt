package it.attendance100.mybicocca.ui.screen.registry.subscreen.coffeecapp.component

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.os.Build
import androidx.compose.foundation.Image
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Check
import androidx.compose.material.icons.outlined.ContentCopy
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.Icon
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
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import it.attendance100.mybicocca.R
import it.attendance100.mybicocca.core.adb.AdbGrantState
import it.attendance100.mybicocca.core.os.rememberHapticManager
import kotlinx.coroutines.delay

@Composable
internal fun CoffeecAppManualSetupPage(
    onBack: () -> Unit,
    onWireless: () -> Unit,
    onDone: () -> Unit,
) {
    val context = LocalContext.current
    val grantState by AdbGrantState.state.collectAsStateWithLifecycle()
    val granted = grantState.isPermissionGranted || AdbGrantState.isPermissionGranted(context)
    CoffeecAppFullscreenSetupDialog(
        onDismiss = { if (granted) onDone() else onBack() },
    ) {
        CoffeecAppManualSetupContent(
            onBack = { if (granted) onDone() else onBack() },
            onWireless = onWireless,
            onDone = onDone,
        )
    }
}

@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
internal fun CoffeecAppManualSetupContent(
    onBack: () -> Unit,
    onWireless: () -> Unit,
    onDone: () -> Unit,
    previewGranted: Boolean? = null,
) {
    val context = LocalContext.current
    val scheme = MaterialTheme.colorScheme
    val haptic = rememberHapticManager()
    var granted by remember {
        mutableStateOf(previewGranted ?: AdbGrantState.isPermissionGranted(context))
    }
    var checkAttempted by remember { mutableStateOf(false) }
    var copied by remember { mutableStateOf(false) }
    val command = remember(context.packageName) {
        "adb shell pm grant ${context.packageName} android.permission.WRITE_SECURE_SETTINGS"
    }
    val clipboard = remember(context) {
        context.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
    }
    val isPreview = previewGranted != null

    LaunchedEffect(Unit) {
        if (!isPreview) AdbGrantState.refreshPermission(context)
    }
    LaunchedEffect(copied) {
        if (copied) {
            delay(1_800)
            copied = false
        }
    }
    val lifecycle = LocalLifecycleOwner.current.lifecycle
    DisposableEffect(lifecycle) {
        val observer = LifecycleEventObserver { _, event ->
            if (event == Lifecycle.Event.ON_RESUME && !isPreview) {
                AdbGrantState.refreshPermission(context)
                granted = AdbGrantState.isPermissionGranted(context)
            }
        }
        lifecycle.addObserver(observer)
        onDispose { lifecycle.removeObserver(observer) }
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .navigationBarsPadding(),
    ) {
        CoffeecAppSetupTopBar(
            title = stringResource(R.string.coffeecapp_setup_manual_title),
            onBack = onBack,
        )
        if (granted) {
            CoffeecAppSetupSuccessBody(onDone = onDone, modifier = Modifier.weight(1f))
        } else {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .weight(1f)
                    .verticalScroll(rememberScrollState())
                    .padding(start = 20.dp, end = 20.dp, bottom = 24.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                Text(
                    text = stringResource(R.string.coffeecapp_setup_manual_intro),
                    style = MaterialTheme.typography.bodyMedium,
                    color = scheme.onSurfaceVariant,
                )
                Image(
                    painter = painterResource(R.drawable.coffeecapp_setup_computer),
                    contentDescription = null,
                    modifier = Modifier
                        .align(Alignment.CenterHorizontally)
                        .size(150.dp),
                )

                ManualStepCard(number = 1, title = stringResource(R.string.coffeecapp_setup_manual_step_connect_title)) {
                    Text(
                        text = stringResource(R.string.coffeecapp_setup_manual_step_connect_body),
                        style = MaterialTheme.typography.bodyMedium,
                    )
                }

                ManualStepCard(number = 2, title = stringResource(R.string.coffeecapp_setup_manual_step_run_title)) {
                    Text(
                        text = stringResource(R.string.coffeecapp_setup_manual_step_run_body),
                        style = MaterialTheme.typography.bodyMedium,
                    )
                    Surface(
                        shape = RoundedCornerShape(18.dp),
                        color = scheme.surfaceContainerHighest,
                        modifier = Modifier.fillMaxWidth(),
                    ) {
                        Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                            SelectionContainer {
                                Box(
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .horizontalScroll(rememberScrollState()),
                                ) {
                                    Text(
                                        text = command,
                                        style = MaterialTheme.typography.bodySmall,
                                        fontFamily = FontFamily.Monospace,
                                        softWrap = false,
                                    )
                                }
                            }
                            TextButton(
                                onClick = {
                                    haptic.tap()
                                    clipboard.setPrimaryClip(
                                        ClipData.newPlainText("MyBicocca adb command", command),
                                    )
                                    copied = true
                                },
                            ) {
                                Icon(
                                    imageVector = if (copied) Icons.Outlined.Check else Icons.Outlined.ContentCopy,
                                    contentDescription = null,
                                    modifier = Modifier.size(18.dp),
                                )
                                Text(
                                    text = stringResource(
                                        if (copied) R.string.coffeecapp_setup_copied
                                        else R.string.coffeecapp_setup_copy_command,
                                    ),
                                    modifier = Modifier.padding(start = 6.dp),
                                )
                            }
                        }
                    }
                    Text(
                        text = stringResource(R.string.coffeecapp_setup_manual_command_note),
                        style = MaterialTheme.typography.bodySmall,
                        color = scheme.onSurfaceVariant,
                    )
                }

                ManualStepCard(number = 3, title = stringResource(R.string.coffeecapp_setup_manual_step_check_title)) {
                    Text(
                        text = stringResource(R.string.coffeecapp_setup_manual_step_check_body),
                        style = MaterialTheme.typography.bodyMedium,
                    )
                    Button(
                        onClick = {
                            haptic.tap()
                            AdbGrantState.refreshPermission(context)
                            granted = AdbGrantState.isPermissionGranted(context)
                            checkAttempted = true
                        },
                        shapes = ButtonDefaults.shapes(),
                        modifier = Modifier
                            .fillMaxWidth()
                            .heightIn(min = ButtonDefaults.MediumContainerHeight),
                    ) { Text(stringResource(R.string.coffeecapp_setup_check_again)) }
                    if (checkAttempted && !granted) {
                        Text(
                            text = stringResource(R.string.coffeecapp_setup_manual_not_yet),
                            style = MaterialTheme.typography.bodySmall,
                            color = scheme.error,
                        )
                    }
                }

                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                    TextButton(
                        onClick = {
                            haptic.tap()
                            onWireless()
                        },
                        modifier = Modifier.fillMaxWidth(),
                    ) {
                        Text(stringResource(R.string.coffeecapp_setup_use_wireless))
                    }
                }
            }
        }
    }
}

@Composable
private fun ManualStepCard(
    number: Int,
    title: String,
    content: @Composable ColumnScope.() -> Unit,
) {
    val scheme = MaterialTheme.colorScheme
    Surface(
        shape = RoundedCornerShape(26.dp),
        color = scheme.surfaceContainerHigh,
        modifier = Modifier.fillMaxWidth(),
    ) {
        Column(
            modifier = Modifier.padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                Surface(
                    shape = CircleShape,
                    color = scheme.primaryContainer,
                    contentColor = scheme.onPrimaryContainer,
                ) {
                    Box(modifier = Modifier.size(34.dp), contentAlignment = Alignment.Center) {
                        Text(
                            text = number.toString(),
                            style = MaterialTheme.typography.labelLarge,
                            fontWeight = FontWeight.Bold,
                        )
                    }
                }
                Text(
                    text = title,
                    style = MaterialTheme.typography.titleMedium,
                    fontWeight = FontWeight.SemiBold,
                )
            }
            content()
        }
    }
}

@Preview(name = "Coffee cApp manual setup", widthDp = COFFEECAPP_PREVIEW_WIDTH, heightDp = 900)
@Composable
private fun CoffeecAppManualSetupPreview() {
    CoffeecAppPreviewHost {
        CoffeecAppManualSetupContent(
            onBack = {},
            onWireless = {},
            onDone = {},
            previewGranted = false,
        )
    }
}

@Preview(name = "Coffee cApp manual setup, ready", widthDp = COFFEECAPP_PREVIEW_WIDTH, heightDp = 780)
@Composable
private fun CoffeecAppManualSetupReadyPreview() {
    CoffeecAppPreviewHost {
        CoffeecAppManualSetupContent(
            onBack = {},
            onWireless = {},
            onDone = {},
            previewGranted = true,
        )
    }
}
